// dsh-lit-hub — library layer: read-only scanning of the managed literature tree.
//
// The on-disk contract is deliberately the same one @ggboy123/dsh-paper-reader
// already uses, so both plugins can share one tree:
//   <root>/<专题>/<编号>-<标题>.pdf
//   <root>/<专题>/<编号>-<标题>.meta.json      (our sidecar; reader ignores it)
//   <root>/.hub/                               (our bookkeeping; dot-prefixed so the
//                                               reader's listTopics skips it)
// The reader does not recurse, so the 3 big categories never become directories:
// they live in `archive.category` inside each meta and in `.hub/taxonomy.json`.
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync, renameSync, unlinkSync, openSync, readSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, dirname, relative, isAbsolute } from 'node:path';
import { writeAtomic } from './fsutil.js';
import { resolveInboxDir } from './config.js';

import {
  FLAT_CATEGORY,
  applyTopicMap,
  bootstrapConfig,
  classify,
  defaultConfig,
  keywordCandidates,
  normalizeConfig,
  topicMap,
  topicOrder,
} from './taxonomy.js';

export { classify };
// 大类顺序由 .hub/taxonomy.json 决定，此处不再硬编码任何领域分类。

const VARIANT_SUFFIX = /-(en|zh|dual)$/i;

export function isPaperPDF(name) {
  if (!/\.pdf$/i.test(name)) return false;
  return !VARIANT_SUFFIX.test(name.slice(0, -4));
}

function parseNo(name) {
  const m = /^(\d{1,4})-(\D.*)$/.exec(name.replace(/\.pdf$/i, ''));
  return m ? { no: m[1], title: m[2].trim() } : { no: null, title: name.replace(/\.pdf$/i, '').trim() };
}

export function hubDir(root) {
  return join(root, '.hub');
}

function taxonomyPath(root) {
  return join(hubDir(root), 'taxonomy.json');
}

/** Raw JSON on disk (any version), or null. */
function readTaxonomyRaw(root) {
  try {
    const parsed = JSON.parse(readFileSync(taxonomyPath(root), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

let topicDirCache = { root: null, dirs: null };

/** Topic directories, cached briefly so scanLibrary does not readdir the root twice. */
function topicDirsFor(root) {
  if (topicDirCache.root === root && topicDirCache.dirs) return topicDirCache.dirs;
  let dirs = [];
  try {
    dirs = listTopicDirs(root);
  } catch {
    dirs = [];
  }
  topicDirCache = { root, dirs };
  return dirs;
}

/** Full taxonomy config, reconciled with the topic directories that exist. */
export function readTaxonomyConfig(root) {
  const raw = readTaxonomyRaw(root);
  const dirs = topicDirsFor(root);
  // 新库：不预设领域分类，按现有专题目录建「全部文献」；已配置的库照旧
  const seed = raw ?? (dirs.length ? bootstrapConfig(dirs) : defaultConfig());
  const cfg = normalizeConfig(seed, dirs);
  return cfg;
}

export function writeTaxonomyConfig(root, cfg) {
  const file = taxonomyPath(root);
  mkdirSync(dirname(file), { recursive: true });
  const clean = normalizeConfig(cfg, topicDirsFor(root));
  const text = JSON.stringify(clean, null, 2) + '\n';
  writeAtomic(file, text);
  topicDirCache = { root: null, dirs: null };
  return clean;
}

/** topic → category (the shape older callers use). */
export function readTaxonomy(root) {
  return topicMap(readTaxonomyConfig(root));
}

/** Legacy writer: merge a topic→category map into the full config. */
export function writeTaxonomy(root, map) {
  const cfg = applyTopicMap(readTaxonomyConfig(root), map);
  return writeTaxonomyConfig(root, cfg);
}

/** Validate a single topic name (no separators, traversal, hidden names or control chars). */
export function checkTopicSegment(topic) {
  const t = String(topic == null ? '' : topic).trim();
  if (!t || t.length > 120 || /[\\/:*?"<>|]/.test(t) || t.startsWith('.') || /[\x00-\x1f]/.test(t)) {
    const err = new Error('专题名不能为空，也不能包含 \\ / : * ? " < > |');
    err.code = 'invalid-topic';
    throw err;
  }
  return t;
}

/** Rename a topic directory and keep every meta + the taxonomy in sync. */
export function renameTopic(root, from, to) {
  const src = String(from || '').trim();
  const dst = String(to || '').trim();
  checkTopicSegment(src);
  checkTopicSegment(dst);
  if (src === dst) return readTaxonomyConfig(root);
  const fromDir = assertInside(root, join(root, src));
  const toDir = assertInside(root, join(root, dst));
  if (!existsSync(fromDir)) {
    const err = new Error('专题不存在：' + src);
    err.code = 'no-such-topic';
    throw err;
  }
  if (existsSync(toDir)) {
    const err = new Error('已经有同名专题：' + dst);
    err.code = 'topic-exists';
    throw err;
  }
  renameSync(fromDir, toDir);
  for (const paper of listPapers(root, dst)) {
    const meta = readMeta(root, dst, paper.name);
    if (!meta) continue;
    meta.archive = meta.archive ?? {};
    meta.archive.topic = dst;
    meta.archive.local_path = join(toDir, paper.name);
    const stem = paper.name.replace(/\.pdf$/i, '');
    writeFileSync(join(toDir, stem + '.meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  }
  const cfg = readTaxonomyConfig(root);
  for (const cat of cfg.categories) cat.topics = cat.topics.map((t) => (t === src ? dst : t));
  if (cfg.topicKeywords[src]) {
    cfg.topicKeywords[dst] = cfg.topicKeywords[src];
    delete cfg.topicKeywords[src];
  }
  topicDirCache = { root: null, dirs: null };
  return writeTaxonomyConfig(root, cfg);
}

export function assertInside(root, target) {
  const r = resolve(root);
  const t = resolve(target);
  const rel = relative(r, t);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    const err = new Error('路径不在文献库内');
    err.code = 'outside-library';
    throw err;
  }
  return t;
}

const RESERVED_TOPICS = new Set(['收件箱']);

export function listTopicDirs(root) {
  let inbox = '';
  try { inbox = resolve(String(resolveInboxDir(root) || '')); } catch { inbox = ''; }
  const samePath = (a, b) => a.toLowerCase() === b.toLowerCase();
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !RESERVED_TOPICS.has(e.name) && !(inbox && samePath(resolve(root, e.name), inbox)))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export function readMeta(root, topic, pdfName) {
  const name = String(pdfName == null ? '' : pdfName);
  if (!name || /[\\/]/.test(name)) return null;
  try {
    const dir = assertInside(root, join(root, String(topic || '')));
    const stem = name.replace(/\.pdf$/i, '');
    if (!stem || stem === '.' || stem === '..') return null;
    return JSON.parse(readFileSync(join(dir, stem + '.meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Rewrite a paper's sidecar meta atomically. */
export function writeMeta(root, topic, paperName, meta) {
  const name = String(paperName == null ? '' : paperName);
  if (!name || /[\\/]/.test(name)) {
    const err = new Error('非法的文件名');
    err.code = 'invalid-name';
    throw err;
  }
  const dir = assertInside(root, join(root, String(topic || '')));
  const stem = name.replace(/\.pdf$/i, '');
  const target = assertInside(dir, join(dir, stem + '.meta.json'));
  const text = JSON.stringify(meta, null, 2) + '\n';
  return writeAtomic(target, text);
}

/** 遍历库内所有专题下的 PDF：yield { topic, p }（不读 meta）。 */
export function* eachPaper(root) {
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) yield { topic, p };
  }
}

/** One topic's papers. Cheap: one readdir + one stat per PDF, meta read on demand. */
export function listPapers(root, topic) {
  const dir = assertInside(root, join(root, topic));
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const papers = [];
  for (const e of entries) {
    if (!e.isFile() || !isPaperPDF(e.name)) continue;
    const { no, title } = parseNo(e.name);
    let size = 0;
    try {
      size = statSync(join(dir, e.name)).size;
    } catch {
      /* ignore */
    }
    let mtime = 0;
    try {
      mtime = statSync(join(dir, e.name)).mtimeMs;
    } catch {
      /* ignore */
    }
    const meta = readMeta(root, topic, e.name);
    const identity = meta?.identity || {};
    const metaSkipped = !!identity.meta_skip;
    const metaMissing = meta ? (!metaSkipped && (!(Array.isArray(identity.authors) && identity.authors.length) || !identity.year)) : true;
    papers.push({
      name: e.name,
      stem: e.name.replace(/\.pdf$/i, ''),
      no: no ?? meta?.archive?.archive_no ?? null,
      title: meta?.identity?.title || title,
      size,
      hasMeta: !!meta,
      metaSkipped,
      metaMissing,
      category: meta?.archive?.category ?? null,
      addedAt: meta?.archive?.added_at || null,
      source: meta?.provenance?.source || null,
      mtime,
      doi: meta?.identity?.doi || null,
      // 伴读插件写的 <文献>.study.json → 列表上的「读到 x/y」
      study: studySummary(join(dir, e.name.replace(/\.pdf$/i, '.study.json'))),
      zotero: meta?.sync?.zotero?.status || null,
      ima: meta?.sync?.ima?.status || null,
      obsidian: meta?.sync?.obsidian?.status || null,
      // 用户已经做过决定（点过「跳过」）——面板上按「已决定」显示，不再当待办
      zoteroDecided: !!meta?.sync?.zotero?.decided_at,
      imaDecided: !!meta?.sync?.ima?.decided_at,
    });
  }
  papers.sort((a, b) => {
    const na = a.no === null ? Number.MAX_SAFE_INTEGER : Number(a.no);
    const nb = b.no === null ? Number.MAX_SAFE_INTEGER : Number(b.no);
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  return papers;
}

/**
 * Whole tree, grouped for the sidebar. Grouping follows the user's taxonomy
 * config: with `enabled: false` every topic collapses into one flat group so the
 * panel lists all papers together.
 */
/**
 * meta 文件在、对应 PDF 不在（改名 / 换号 / 手动删文件后的遗留）。
 * 这类文件不参与面板计数，但会一直躺在磁盘上；给用户一个"清理"入口。
 */
function listOrphanMetas(root) {
  const out = [];
  let dirs = [];
  try {
    dirs = listTopicDirs(root);
  } catch {
    return out;
  }
  for (const topic of dirs) {
    let names = [];
    try {
      names = readdirSync(join(root, topic));
    } catch {
      continue;
    }
    const stems = new Set(names.filter(isPaperPDF).map((n) => n.replace(/\.pdf$/i, '')));
    for (const n of names) {
      if (n.startsWith('.') || !/\.meta\.json$/i.test(n)) continue;
      const stem = n.replace(/\.meta\.json$/i, '');
      if (!stems.has(stem)) out.push({ topic, name: stem, meta: n });
    }
  }
  return out;
}

/** 把孤立 meta 移进 `.hub/trash/<日期>-orphan-meta/`，返回条数。 */
export function cleanOrphanMetas(root) {
  const orphans = listOrphanMetas(root);
  if (!orphans.length) return { moved: 0 };
  const stamp = new Date().toISOString().slice(0, 10);
  let moved = 0;
  for (const o of orphans) {
    const dstDir = join(hubDir(root), 'trash', stamp + '-orphan-meta', o.topic);
    try {
      mkdirSync(dstDir, { recursive: true });
      const src = join(root, o.topic, o.meta);
      assertInside(root, src);
      renameSync(src, join(dstDir, o.meta));
      moved += 1;
    } catch {
      // 单个失败不影响其它，下一次扫描还能看到它
    }
  }
  return { moved };
}

/**
 * 给"有 PDF、没 meta"的文献补一份最小 meta。
 * 使用场景（P7）：伴读插件自己往库里上传/放入了 PDF，hub 下次扫描应该能接管，
 * 而不是显示「缺 meta」。不联网、不读内容——只有 sha256 + 文件名推出的标题 + 专题 + 编号；
 * 摘要/标签/DOI 仍然按「按需生成」在用户点整理或伴读时补。
 */
export function backfillMissingMetas(root) {
  const cfg = readTaxonomyConfig(root);
  const tmap = topicMap(cfg);
  let filled = 0;
  for (const topic of listTopicDirs(root)) {
    let names = [];
    try {
      names = readdirSync(join(root, topic)).filter((f) => isPaperPDF(f));
    } catch {
      continue;
    }
    for (const name of names) {
      const metaFile = join(root, topic, name.replace(/\.pdf$/i, '') + '.meta.json');
      if (existsSync(metaFile)) continue;
      try {
        const full = join(root, topic, name);
        assertInside(root, full);
        const stem = name.replace(/\.pdf$/i, '');
        const m = /^(\d{1,4})-(\D.*)$/.exec(stem);
        writeMeta(root, topic, name, {
          schema_version: 1,
          identity: {
            sha256: sha256Of(full),
            size: statSync(full).size,
            title: m ? m[2] : stem,
            title_original: name,
            doi: null,
            authors: [],
            year: null,
            venue: null,
          },
          archive: {
            archive_no: m ? m[1] : null,
            category: tmap[topic] || null,
            topic,
            local_path: `${topic}/${name}`,
            source_path: null,
            added_at: new Date().toISOString(),
          },
          reading: { study: null },
          sync: { zotero: null, ima: null, obsidian: null },
          provenance: { managed_by: 'lit-hub', source: 'backfill' },
        });
        filled += 1;
      } catch {
        // 单篇失败不影响其它；下一次扫描还能看到它
      }
    }
  }
  return { filled };
}

function sha256Of(file) {
  const hash = createHash('sha256');
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

export function scanLibrary(root) {
  const cfg = readTaxonomyConfig(root);
  const taxonomy = topicMap(cfg);
  let dirs = [];
  try {
    dirs = listTopicDirs(root);
  } catch {
    dirs = [];
  }

  // Follow the user's ordering first, then append directories the config missed.
  const ordered = [];
  for (const cat of cfg.categories) for (const t of cat.topics) if (dirs.includes(t) && !ordered.includes(t)) ordered.push(t);
  for (const d of dirs) if (!ordered.includes(d)) ordered.push(d);

  const topics = ordered.map((name) => {
    const papers = listPapers(root, name);
    return {
      name,
      category: taxonomy[name] ?? FLAT_CATEGORY,
      count: papers.length,
      missingMeta: papers.filter((p) => !p.hasMeta).length,
      papers,
    };
  });

  let categories;
  if (cfg.enabled === false) {
    categories = [{ name: FLAT_CATEGORY, topics: topics.map((t) => t.name), count: topics.reduce((n, t) => n + t.count, 0) }];
  } else {
    const byCategory = new Map();
    for (const t of topics) {
      if (!byCategory.has(t.category)) byCategory.set(t.category, []);
      byCategory.get(t.category).push(t);
    }
    const order = cfg.categories.map((c) => c.name);
    const names = [...byCategory.keys()].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia === ib) return 0;
      if (ia < 0) return 1;
      if (ib < 0) return -1;
      return ia - ib;
    });
    categories = names.map((name) => {
      const list = byCategory.get(name);
      return { name, topics: list.map((t) => t.name), count: list.reduce((n, t) => n + t.count, 0) };
    });
  }

  const total = topics.reduce((n, t) => n + t.count, 0);

  const bucket = () => ({ ok: 0, decided: 0, duplicate: 0, skipped: 0, failed: 0, pending: 0, present: 0 });
  const syncStats = { zotero: bucket(), ima: bucket(), obsidian: bucket() };
  const classify = (status, decided) => {
    if (decided) return 'decided';
    if (!status) return 'pending';
    if (status === 'skipped-duplicate') return 'duplicate';
    if (String(status).startsWith('failed')) return 'failed';
    if (String(status).startsWith('skipped') || status === 'local-only') return 'skipped';
    return 'ok';
  };
  for (const t of topics) {
    for (const p of t.papers) {
      syncStats.zotero[classify(p.zotero, p.zoteroDecided)] += 1;
      syncStats.ima[classify(p.ima, p.imaDecided)] += 1;
      syncStats.obsidian[classify(p.obsidian)] += 1;
      // present = 平台上确实有这一篇（IMA 的 skipped-duplicate 也算已有）
      if (p.zotero === 'verified' || p.zotero === 'linked') syncStats.zotero.present += 1;
      if (p.ima === 'uploaded' || p.ima === 'skipped-duplicate') syncStats.ima.present += 1;
      if (p.obsidian === 'published' || p.obsidian === 'updated') syncStats.obsidian.present += 1;
    }
  }

  return {
    root,
    taxonomy,
    taxonomyConfig: cfg,
    topics,
    categories,
    total,
    missingMeta: topics.reduce((n, t) => n + t.missingMeta, 0),
    orphanMetas: listOrphanMetas(root).length,
    syncStats,
  };
}

/** Preflight report shown in the setup step before a directory is adopted. */
export function preflight(target) {
  const path = typeof target === 'string' ? target.trim() : '';
  const report = { path, exists: false, isDir: false, writable: false, hasHub: false, topics: 0, papers: 0, flatPapers: 0, missingMeta: 0, sample: [], looksLikeLibrary: false };
  if (!path) return report;
  try {
    const st = statSync(path);
    report.exists = true;
    report.isDir = st.isDirectory();
  } catch {
    return report;
  }
  if (!report.isDir) return report;
  try {
    readdirSync(path, { withFileTypes: true });
    report.writable = true;
  } catch {
    report.writable = false;
  }
  report.hasHub = existsSync(hubDir(path));
  let topics = [];
  try {
    topics = listTopicDirs(path);
  } catch {
    topics = [];
  }
  report.topics = topics.length;
  for (const t of topics) {
    const papers = listPapers(path, t);
    report.papers += papers.length;
    report.missingMeta += papers.filter((p) => !p.hasMeta).length;
    for (const p of papers) if (report.sample.length < 3) report.sample.push(`${t}/${p.name}`);
  }
  // 还没建专题、直接平铺在根目录的 PDF 也是库里的文献：计入总数与缺 meta，
  // 但不能当专题扫描结果，否则散装目录会显示 0 篇并被纳管校验拒绝。
  let rootEntries = [];
  try {
    rootEntries = readdirSync(path, { withFileTypes: true });
  } catch {
    rootEntries = [];
  }
  for (const e of rootEntries) {
    if (!e.isFile() || !isPaperPDF(e.name)) continue;
    report.flatPapers += 1;
    report.papers += 1;
    if (!existsSync(join(path, e.name.replace(/\.pdf$/i, '.meta.json')))) report.missingMeta += 1;
    if (report.sample.length < 3) report.sample.push(e.name);
  }
  report.looksLikeLibrary = report.papers > 0;
  return report;
}

/** `<文献>.study.json`（伴读插件写的）→ 列表要显示的一行摘要；没有就返回 null。 */
function studySummary(file) {
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(raw);
    const plan = Array.isArray(j.plan) ? j.plan : [];
    const quizzes = Array.isArray(j.quizzes) ? j.quizzes : [];
    const done = plan.filter((s) => s && s.status === 'done').length;
    const last = quizzes.length ? quizzes[quizzes.length - 1] : null;
    if (!plan.length && !quizzes.length) return null;
    const next = plan.find((s) => s && s.status !== 'done') ?? null;
    return {
      planned: plan.length,
      done,
      step: next ? next.title : null,
      quizzes: quizzes.length,
      lastScore: last && Number.isFinite(last.score) ? last.score : null,
      lastTotal: last && Number.isFinite(last.total) ? last.total : null,
    };
  } catch {
    return null;
  }
}

/**
 * 从每个专题的标题里提取高频词，作为自动分类关键词的**候选**（不落盘）。
 * 用户在前端点「从标题提取关键词」→ 合并进输入框 → 保存才生效。
 */
export function suggestKeywords(root) {
  const cfg = readTaxonomyConfig(root);
  const out = {};
  for (const topic of topicOrder(cfg)) {
    const titles = listPapers(root, topic).map((p) => p.title).filter(Boolean);
    if (!titles.length) {
      out[topic] = [];
      continue;
    }
    const have = new Set((cfg.topicKeywords[topic] ?? []).map((w) => String(w).toLowerCase()));
    out[topic] = keywordCandidates(titles, { max: 12 }).filter((w) => !have.has(w));
  }
  return out;
}


/**
 * 修复「PDF 被改名（Zotero 自动重命名链接文件 / 用户手动改名）」导致的 meta 孤儿：
 * 对每个缺 meta 的 PDF，按 sha256 找孤立 meta，把 meta 挪到新名字下并更新 local_path。
 * 不移动 PDF、不删内容，只重挂 sidecar。
 */
export function relinkMetas(root) {
  const pdfs = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      if (!readMeta(root, topic, paper.name)) pdfs.push({ topic, name: paper.name, stem: paper.stem });
    }
  }
  const orphans = [];
  for (const topic of listTopicDirs(root)) {
    let names = [];
    try { names = readdirSync(join(root, topic)); } catch { continue; }
    for (const f of names) {
      if (!f.endsWith('.meta.json')) continue;
      const stem = f.slice(0, -'.meta.json'.length);
      if (existsSync(join(root, topic, stem + '.pdf'))) continue;
      orphans.push({ topic, stem, file: join(root, topic, f) });
    }
  }
  const relinked = [];
  const unmatched = [];
  for (const pdf of pdfs) {
    let sha = null;
    try { sha = sha256Of(join(root, pdf.topic, pdf.name)); } catch { /* ignore */ }
    const hit = sha && orphans.find((o) => {
      try {
        const m = JSON.parse(readFileSync(o.file, 'utf8'));
        return m && m.identity && m.identity.sha256 === sha;
      } catch { return false; }
    });
    if (!hit) { unmatched.push({ topic: pdf.topic, name: pdf.name }); continue; }
    let meta;
    try { meta = JSON.parse(readFileSync(hit.file, 'utf8')); } catch { unmatched.push({ topic: pdf.topic, name: pdf.name }); continue; }
    meta.archive = meta.archive || {};
    if (meta.archive.local_path !== pdf.topic + '/' + pdf.name) {
      meta.archive.renamed_from = meta.archive.local_path || meta.archive.renamed_from || null;
    }
    meta.archive.topic = pdf.topic;
    meta.archive.local_path = pdf.topic + '/' + pdf.name;
    meta.archive.relinked_at = new Date().toISOString();
    writeMeta(root, pdf.topic, pdf.name, meta);
    try { unlinkSync(hit.file); } catch { /* 可能被占用，忽略 */ }
    relinked.push({ topic: pdf.topic, from: hit.stem, to: pdf.stem });
    const idx = orphans.indexOf(hit);
    if (idx >= 0) orphans.splice(idx, 1);
  }
  return { ok: true, relinked, unmatched, remainingOrphans: orphans.map((o) => o.topic + '/' + o.stem) };
}
