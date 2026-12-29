// dsh-lit-hub — inbox (收件箱) layer: turn loose PDFs into managed papers.
//
// Contract:
//   <root>/收件箱/*.pdf                     ← drop zone (never listed as a topic)
//   <root>/<专题>/<编号>-<标题>.pdf + .meta.json   ← registered result
//   <root>/.hub/ingested/<YYYY-MM-DD>/…      ← the original inbox file, moved here
//                                             after a successful copy (recoverable,
//                                             never duplicated inside the tree)
//
// Every write goes through assertInside(root, …): the plugin only ever touches
// the managed tree the user adopted.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, copyFileSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { assertInside, classify, hubDir, isPaperPDF, listPapers, listTopicDirs, readMeta, readTaxonomyConfig } from './library.js';
import { topicMap } from './taxonomy.js';
import { parsePaper } from './parse.js';
import { mergedIndex, syncOne } from './zotero.js';
import { resolveInboxDir } from './config.js';

export const INBOX_DIR = '收件箱';
export const RESERVED_TOPICS = new Set([INBOX_DIR]);

export function inboxDir(root) {
  return resolveInboxDir(root, INBOX_DIR);
}

export function ensureInbox(root) {
  const dir = inboxDir(root);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 兼容旧的「专题 → 大类」map 形式；真正的分类逻辑在 taxonomy.js，读的是用户自己的
 * .hub/taxonomy.json（关键词也来自那里）。这里**不内置任何领域关键词**：
 * 新装用户第一次入库时，分类完全取决于他自己配的词；没配就落到「其他」。
 */
export function classifyTopic(text, taxonomy) {
  if (taxonomy && Array.isArray(taxonomy.categories)) return classify(text, taxonomy);
  const known = taxonomy && typeof taxonomy === 'object' ? Object.keys(taxonomy) : [];
  const hay = String(text || '').replace(/[-_]/g, ' ');
  const hit = known.find((t) => t && t !== '其他' && hay.includes(t));
  return hit ?? '其他';
}

const FULLWIDTH = { '\\': '＼', '/': '／', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜' };

/** File name → a safe paper title: drop the extension and any leading archive number. */
export function titleFromName(name) {
  let t = String(name || '').replace(/\.(pdf|docx?|pptx?)$/i, '');
  t = t.replace(/^\d{1,4}\s*[-_.、\s]\s*/, '');
  t = t.replace(/[\\/:*?"<>|]/g, (c) => FULLWIDTH[c] ?? '-');
  t = t.replace(/\s+/g, ' ').trim();
  if (!t) t = 'untitled';
  return t.slice(0, 120);
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/** sha256 → {topic, name} for every managed paper that already carries a meta. */
export async function indexHashes(root) {
  const index = new Map();
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      const sha = meta?.identity?.sha256;
      if (sha) index.set(sha, { topic, name: paper.name, meta });
    }
  }
  return index;
}

/** sha256 -> name for every document sitting in the inbox. */
export async function inboxHashes(root) {
  const dir = inboxDir(root);
  const out = new Map();
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (!e.isFile()) continue;
    if (!/\.(pdf|docx?|pptx?)$/i.test(e.name)) continue;
    try {
      out.set(await sha256File(join(dir, e.name)), e.name);
    } catch {
      /* unreadable file: skip */
    }
  }
  return out;
}
/** Next archive number: max numeric number across the tree + 1, never reusing a taken slot. */
export function nextArchiveNo(root) {
  let max = 0;
  const taken = new Set();
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const key = String(paper.no ?? '').trim();
      if (!key) continue;
      taken.add(key);
      const n = Number(key);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  let n = max + 1;
  while (taken.has(String(n))) n += 1;
  return String(n);
}

/** Loose PDFs sitting in the inbox, with a suggested topic for each. */
export function listInbox(root) {
  const dir = inboxDir(root);
  const cfg = readTaxonomyConfig(root);
  const taxonomy = topicMap(cfg);
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    if (!/\.(pdf|docx?|pptx?)$/i.test(e.name)) continue;
    if (/\.pdf$/i.test(e.name) && !isPaperPDF(e.name)) continue;
    let size = 0;
    let mtime = 0;
    try {
      const st = statSync(join(dir, e.name));
      size = st.size;
      mtime = st.mtimeMs;
    } catch {
      /* raced with the user */
    }
    const title = titleFromName(e.name);
    out.push({ name: e.name, size, mtime, title, suggestedTopic: classifyTopic(title, cfg) });
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
}

/**
 * Dry-run plan for registering inbox files.
 * items: [{ name, topic?, title? }] — topic/title override the suggestion.
 */
export async function planRegister(root, items, options = {}) {
  const cfg = readTaxonomyConfig(root);
  const taxonomy = topicMap(cfg);
  const hashes = await indexHashes(root);
  const dir = inboxDir(root);
  const rows = [];
  const seenNow = new Map();
  let counter = Number(nextArchiveNo(root));
  for (const item of items) {
    const name = basename(String(item?.name || ''));
    const row = { name, action: 'register', topic: '', no: '', title: '', target: '', reason: '' };
    const src = join(dir, name);
    if (!name || !existsSync(src)) {
      rows.push({ ...row, action: 'skip', reason: '文件不存在' });
      continue;
    }
    let sha = '';
    try {
      sha = await sha256File(src);
    } catch (err) {
      rows.push({ ...row, action: 'skip', reason: '读不了：' + (err?.message || err) });
      continue;
    }
    if (seenNow.has(sha)) {
      rows.push({ ...row, action: 'skip', reason: `与本次的 ${seenNow.get(sha)} 内容相同` });
      continue;
    }
    if (hashes.has(sha)) {
      const hit = hashes.get(sha);
      rows.push({ ...row, action: 'skip', reason: `库里已有同一份（${hit.topic}/${hit.name}）` });
      continue;
    }
    const suggested = String(item?.title || titleFromName(name)).trim() || titleFromName(name);
    const parsed = options.parse === false ? null : await parsePaper({ file: src, fileName: name, taxonomy, classify: (hint) => classifyTopic(hint, cfg), suggestedTitle: suggested });
    const title = String(item?.title || parsed?.title || suggested).trim() || suggested;
    const topic = taxonomy[item?.topic] ? item.topic : (parsed?.topic && taxonomy[parsed.topic] ? parsed.topic : classifyTopic(title, cfg));
    while (hashes.has(String(counter)) || rows.some((r) => r.no === String(counter))) counter += 1;
    const no = String(counter);
    counter += 1;
    const finalTitle = title.replace(/[\\/:*?"<>|]/g, (c) => FULLWIDTH[c] ?? '-').slice(0, 120);
    const fileName = `${no}-${finalTitle}.pdf`;
    seenNow.set(sha, name);
    hashes.set(sha, { topic, name: fileName });
    rows.push({
      ...row,
      sha256: sha,
      topic,
      no,
      title: finalTitle,
      fileName,
      target: `${topic}/${fileName}`,
      size: statSync(src).size,
      doi: parsed?.doi ?? null,
      authors: parsed?.authors ?? [],
      year: parsed?.year ?? null,
      venue: parsed?.venue ?? null,
      parseSource: parsed?.source ?? null,
      textChars: parsed?.textChars ?? 0,
    });
  }
  return rows;
}

/** Execute rows produced by planRegister — no re-parse, the user may have edited title/topic. */
/** 下载器 sidecar 的原文快照（存进 meta，之后即使删掉 inbox/ingested 里的 .json 也不丢信息） */
function sidecarSnapshot(pdfPath) {
  try {
    const p = String(pdfPath || '').replace(/\.(pdf|docx?|pptx?)$/i, '.json');
    if (!existsSync(p)) return null;
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    const pick = {};
    for (const k of ['doi', 'title', 'authors', 'year', 'journal', 'venue', 'source', 'publication_version', 'landing_url', 'retrieved_at']) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') pick[k] = raw[k];
    }
    Object.keys(pick).forEach((k) => { if (typeof pick[k] === 'string' && pick[k].length > 400) pick[k] = pick[k].slice(0, 400); });
    return Object.keys(pick).length ? pick : null;
  } catch {
    return null;
  }
}

export async function applyPlan(root, rows, options = {}) {
  const date = new Date().toISOString().slice(0, 10);
  const ingested = join(hubDir(root), 'ingested', date);
  const cfg = readTaxonomyConfig(root);
  const taxonomy = topicMap(cfg);
  const results = [];
  const doSync = options.sync !== false;
  let syncIndex = null;
  let syncNote = null;
  if (doSync) {
    try {
      syncIndex = await mergedIndex(false);
      if (!syncIndex.items.length) {
        syncNote = 'Zotero 里没读到条目（检查凭证，或 Zotero 桌面版是否开着）';
        syncIndex = null;
      }
    } catch (err) {
      syncNote = String(err?.message || err);
    }
  }
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.action !== 'register') {
      results.push(row);
      continue;
    }
    const name = basename(String(row.name || ''));
    const src = join(inboxDir(root), name);
    if (!name || !existsSync(src)) {
      results.push({ ...row, action: 'skip', reason: '文件不存在' });
      continue;
    }
    let sha = String(row.sha256 || '');
    if (!sha) {
      try {
        sha = await sha256File(src);
      } catch (err) {
        results.push({ ...row, action: 'failed', reason: String(err?.message || err) });
        continue;
      }
    }
    const title = String(row.title || '').trim() || titleFromName(name);
    const finalTitle = title.replace(/[\\/:*?"<>|]/g, (c) => FULLWIDTH[c] ?? '-').slice(0, 120);
    const topic = taxonomy[row.topic] ? row.topic : classifyTopic(finalTitle, cfg);
    const fileName = row.no + '-' + finalTitle + '.pdf';
    const destDir = assertInside(root, join(root, topic));
    const dest = assertInside(root, join(destDir, fileName));
    try {
      mkdirSync(destDir, { recursive: true });
      if (existsSync(dest)) {
        results.push({ ...row, action: 'skip', reason: '目标文件已存在' });
        continue;
      }
      copyFileSync(src, dest);
      const meta = {
        schema_version: 1,
        identity: {
          sha256: sha,
          size: statSync(dest).size,
          title: finalTitle,
          title_original: titleFromName(name),
          doi: row.doi || null,
          authors: Array.isArray(row.authors) ? row.authors : [],
          year: row.year ?? null,
          venue: row.venue ?? null,
          parsed_from: row.parseSource || null,
        },
        archive: {
          archive_no: String(row.no),
          topic,
          category: taxonomy[topic] ?? '其他',
          local_path: topic + '/' + fileName,
          source_path: inboxDir(root).replace(/\\/g, '/') + '/' + name,
          added_at: new Date().toISOString(),
        },
        reading: { study: null },
        sync: { zotero: null, ima: null, obsidian: null },
        provenance: { managed_by: 'lit-hub', source: 'inbox', ...(sidecarSnapshot(src) ? { sidecar: sidecarSnapshot(src) } : {}) },
      };
      writeFileSync(join(destDir, fileName.replace(/\.pdf$/i, '.meta.json')), JSON.stringify(meta, null, 2) + '\n', 'utf8');
      let syncResult = null;
      if (doSync) {
        if (!syncIndex) {
          syncResult = { action: 'skipped', reason: syncNote || 'Zotero 没连上' };
        } else {
          try {
            syncResult = await syncOne(root, topic, fileName, syncIndex);
          } catch (err) {
            syncResult = { action: 'failed', error: String(err?.message || err) };
          }
        }
      }
      mkdirSync(ingested, { recursive: true });
      let moved = '';
      try {
        const dupName = existsSync(join(ingested, name)) ? Date.now() + '-' + name : name;
        renameSync(src, join(ingested, dupName));
        moved = join('.hub', 'ingested', date, dupName);
        // 下载器留下的同名 .json 元数据一起归档，别留在收件箱里变成孤儿
        try {
          const side = src.replace(/\.(pdf|docx?|pptx?)$/i, '.json');
          if (existsSync(side) && side !== src) {
            const sideName = dupName.replace(/\.(pdf|docx?|pptx?)$/i, '.json');
            renameSync(side, join(ingested, sideName));
          }
        } catch { /* ignore */ }
      } catch {
        moved = '';
      }
      results.push({
        ...row,
        action: 'registered',
        topic,
        title: finalTitle,
        no: String(row.no),
        fileName,
        target: topic + '/' + fileName,
        meta_path: topic + '/' + fileName.replace(/\.pdf$/i, '.meta.json'),
        archived_to: moved,
        sync: syncResult,
      });
    } catch (err) {
      results.push({ ...row, action: 'failed', reason: String(err?.message || err) });
    }
  }
  return results;
}

/** Execute a plan produced by planRegister (re-plans when items are passed instead). */
export async function applyRegister(root, items, options = {}) {
  return applyPlan(root, await planRegister(root, items), options);
}

/** Move inbox files into .hub/trash/<date>/ — recoverable, unlike a hard delete. */
export function deleteInbox(root, names) {
  const dir = inboxDir(root);
  const date = new Date().toISOString().slice(0, 10);
  const target = join(hubDir(root), 'trash', date);
  mkdirSync(target, { recursive: true });
  const done = [];
  for (const raw of names ?? []) {
    const name = basename(String(raw || ''));
    if (!name) continue;
    const src = join(dir, name);
    if (!existsSync(src)) continue;
    try {
      renameSync(src, join(target, existsSync(join(target, name)) ? `${Date.now()}-${name}` : name));
      done.push(name);
    } catch {
      /* another process may have taken it */
    }
  }
  return done;
}

export function ignoreInbox(root, names) {
  const dir = inboxDir(root);
  const date = new Date().toISOString().slice(0, 10);
  const target = join(hubDir(root), 'ignored', date);
  mkdirSync(target, { recursive: true });
  const done = [];
  for (const raw of names ?? []) {
    const name = basename(String(raw || ''));
    if (!name) continue;
    const src = join(dir, name);
    if (!existsSync(src)) continue;
    try {
      renameSync(src, join(target, existsSync(join(target, name)) ? `${Date.now()}-${name}` : name));
      done.push(name);
    } catch {
      /* ignore a file another process grabbed */
    }
  }
  return done;
}
