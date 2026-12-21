// dsh-lit-hub — EndNote 简单接口
//
// 按 skill（extra/reference-managers/endnote）的默认安全路线：
//   - 写入：只生成 RIS 导入文件，由 EndNote Desktop 导入；不直写 .enl（skill 标明实验性）
//   - 读取：解析 EndNote Desktop 导出的 XML（File → Export → XML），建本地索引用于检索 / 对账
//   - 状态：检查 .enl 与 .Data/sdb/sdb.eni 是否存在（来自 skill 的 _library_paths）
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { readLocalConfig, writeLocalConfig } from './config.js';
import { writeAtomic } from './fsutil.js';
import { buildRis, collectEntries } from './cite.js';
import { hubDir, listPapers, listTopicDirs, readMeta } from './library.js';

function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}

export function endnoteSettings() {
  const cfg = readLocalConfig() || {};
  const e = cfg.endnote && typeof cfg.endnote === 'object' ? cfg.endnote : {};
  return { libraryPath: str(e.libraryPath), xmlPath: str(e.xmlPath) };
}

export function saveEndnoteSettings(patch = {}) {
  const prev = endnoteSettings();
  const next = {
    libraryPath: typeof patch.libraryPath === 'string' ? patch.libraryPath.trim() : prev.libraryPath,
    xmlPath: typeof patch.xmlPath === 'string' ? patch.xmlPath.trim() : prev.xmlPath,
  };
  if (next.libraryPath && !/\.enl$/i.test(next.libraryPath)) {
    throw new Error('EndNote 库文件路径应以 .enl 结尾');
  }
  writeLocalConfig({ endnote: next });
  return next;
}

export function endnoteSdbPath(libraryPath) {
  const p = str(libraryPath);
  if (!p) return '';
  const abs = resolve(p);
  const stem = basename(abs, extname(abs));
  return join(dirname(abs), stem + '.Data', 'sdb', 'sdb.eni');
}

function fileInfo(p) {
  const path = str(p);
  if (!path) return { path: '', exists: false, size: 0, mtimeMs: 0 };
  try {
    const st = statSync(path);
    if (!st.isFile()) return { path, exists: false, size: 0, mtimeMs: 0 };
    return { path, exists: true, size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { path, exists: false, size: 0, mtimeMs: 0 };
  }
}

function endnoteIndexPath(root) {
  return join(hubDir(root), 'endnote', 'index.json');
}

function readEndnoteIndex(root) {
  try {
    const raw = JSON.parse(readFileSync(endnoteIndexPath(root), 'utf8'));
    if (!raw || typeof raw !== 'object') return { importedAt: null, source: '', count: 0, matched: 0, records: [] };
    return {
      importedAt: raw.importedAt || null,
      source: raw.source || '',
      count: Number(raw.count) || (Array.isArray(raw.records) ? raw.records.length : 0),
      matched: Number(raw.matched) || 0,
      records: Array.isArray(raw.records) ? raw.records : [],
    };
  } catch {
    return { importedAt: null, source: '', count: 0, matched: 0, records: [] };
  }
}

export function endnoteStatus(root) {
  const settings = endnoteSettings();
  const enl = fileInfo(settings.libraryPath);
  const sdb = settings.libraryPath ? fileInfo(endnoteSdbPath(settings.libraryPath)) : { path: '', exists: false, size: 0, mtimeMs: 0 };
  const xml = fileInfo(settings.xmlPath);
  const idx = root ? readEndnoteIndex(root) : { importedAt: null, source: '', count: 0, matched: 0 };
  const ris = fileInfo(root ? join(root, 'endnote-import.ris') : '');
  return {
    settings,
    library: { path: enl.path, exists: enl.exists, sdbPath: sdb.path, sdbExists: sdb.exists },
    xml: { path: xml.path, exists: xml.exists, size: xml.size, mtimeMs: xml.mtimeMs },
    index: {
      count: idx.count,
      matched: idx.matched,
      importedAt: idx.importedAt,
      source: idx.source,
      stale: !!(xml.exists && idx.importedAt && xml.mtimeMs > Date.parse(idx.importedAt)),
    },
    ris: { path: ris.path, exists: ris.exists, size: ris.size, mtimeMs: ris.mtimeMs },
  };
}

// ── EndNote XML 导出解析（只取常用字段；不依赖第三方 XML 库）──────────────────

function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function textOf(raw) {
  if (raw == null) return '';
  return decodeXml(String(raw).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function tag(block, name) {
  const re = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '>', 'i');
  const m = re.exec(block);
  return m ? textOf(m[1]) : '';
}

function allTags(block, name) {
  const re = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '>', 'gi');
  const out = [];
  let m;
  while ((m = re.exec(block))) {
    const t = textOf(m[1]);
    if (t) out.push(t);
  }
  return out;
}

export function parseEndnoteXml(xml) {
  const records = [];
  const re = /<record(?:\s[^>]*)?>([\s\S]*?)<\/record>/gi;
  let m;
  while ((m = re.exec(String(xml || '')))) {
    const block = m[1];
    const recNumber = Number(tag(block, 'rec-number')) || null;
    const refTypeRaw = /<ref-type([^>]*)>/i.exec(block);
    const refType = refTypeRaw ? ((/name="([^"]*)"/i.exec(refTypeRaw[1]) || [])[1] || '') : '';
    const titlesBlock = tag(block, 'titles');
    // titles 的内容需要保留内部结构，不能用 textOf（会丢子标签）
    const titlesInline = (/<titles(?:\s[^>]*)?>([\s\S]*?)<\/titles>/i.exec(block) || [])[1] || '';
    const title = tag(titlesInline, 'title');
    const journal = tag(titlesInline, 'secondary-title');
    const datesInline = (/<dates(?:\s[^>]*)?>([\s\S]*?)<\/dates>/i.exec(block) || [])[1] || '';
    const year = tag(datesInline, 'year');
    const pdfUrl = (/internal-pdf:\/\/([^<\s"]+)/i.exec(block) || [])[1] || '';
    const rec = {
      recNumber,
      refType,
      title: title || textOf(titlesBlock),
      authors: allTags(block, 'author'),
      year,
      journal,
      volume: tag(block, 'volume'),
      issue: tag(block, 'number'),
      pages: tag(block, 'pages'),
      doi: tag(block, 'electronic-resource-num'),
      keywords: allTags(block, 'keyword'),
      url: tag((/<urls(?:\s[^>]*)?>([\s\S]*?)<\/urls>/i.exec(block) || [])[1] || '', 'url'),
      pdf: pdfUrl ? decodeXml(pdfUrl.split('/').pop() || '') : '',
    };
    if (!rec.recNumber && !rec.title) continue;
    records.push(rec);
  }
  return records;
}

function normDoi(v) {
  return String(v || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/i, '');
}

function normTitle(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

function localLookup(root) {
  const byDoi = new Map();
  const byTitle = new Map();
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) {
      const meta = readMeta(root, topic, p.name);
      const title = (meta && meta.identity && meta.identity.title) || p.title || p.name;
      const doi = normDoi(meta && meta.identity && meta.identity.doi);
      const row = { topic, name: p.name, no: p.no == null ? (meta && meta.archive && meta.archive.archive_no) || null : p.no, title };
      if (doi && !byDoi.has(doi)) byDoi.set(doi, row);
      const nt = normTitle(title);
      if (nt.length >= 6 && !byTitle.has(nt)) byTitle.set(nt, row);
    }
  }
  return { byDoi, byTitle };
}

export function importEndnoteXml(root, xmlPath) {
  const settings = endnoteSettings();
  const path = str(xmlPath) || settings.xmlPath;
  if (!path) throw new Error('请先填写 EndNote XML 导出文件路径');
  const abs = resolve(path);
  if (!existsSync(abs)) throw new Error('找不到 EndNote XML 导出文件：' + abs);
  const text = readFileSync(abs, 'utf8');
  const records = parseEndnoteXml(text);
  const { byDoi, byTitle } = localLookup(root);
  let matched = 0;
  for (const r of records) {
    const d = normDoi(r.doi);
    const t = normTitle(r.title);
    const hit = (d && byDoi.get(d)) || (t.length >= 6 && byTitle.get(t)) || null;
    r.matched = hit || null;
    if (hit) matched += 1;
  }
  const index = {
    importedAt: new Date().toISOString(),
    source: abs,
    count: records.length,
    matched,
    records,
  };
  const file = endnoteIndexPath(root);
  writeAtomic(file, JSON.stringify(index, null, 2));
  return { ok: true, path: abs, count: records.length, matched, importedAt: index.importedAt };
}

export function searchEndnote(root, query, { limit = 50 } = {}) {
  const idx = readEndnoteIndex(root);
  const tokens = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const lim = Math.max(1, Math.min(200, Number(limit) || 50));
  let rows = idx.records;
  if (tokens.length) {
    rows = rows.filter((r) => {
      const hay = [
        r.title, (r.authors || []).join(' '), r.year, r.journal, r.doi, (r.keywords || []).join(' '), r.pages, r.volume, r.issue,
      ].join(' ').toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }
  return { total: rows.length, count: idx.count, matched: idx.matched, importedAt: idx.importedAt, items: rows.slice(0, lim) };
}

export function exportEndnoteRis(root, { path, items } = {}) {
  let entries = collectEntries(root, { assignKeys: false });
  if (Array.isArray(items) && items.length) {
    const wanted = new Set(items.filter((x) => x && x.topic && x.name).map((x) => x.topic + '/' + x.name));
    entries = entries.filter((e) => wanted.has(e.topic + '/' + e.name));
    if (!entries.length) throw new Error('选中的文献不在库里');
  }
  const target = path ? resolve(String(path)) : join(root, 'endnote-import.ris');
  const ris = buildRis(entries);
  writeAtomic(target, ris);
  return { ok: true, path: target, count: entries.length, bytes: Buffer.byteLength(ris, 'utf8') };
}
