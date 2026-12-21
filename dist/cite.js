// 引用库：生成稳定的 BibTeX 引用键、导出 .bib / .ris
// 设计约定（design.md D16–D18 / §12.2）：
//   - .bib 既是「导出视图」，也可以作为本地引用库后端（EndNote/Zotero 直接导入）
//   - 引用键 = 作者 + 年 + 标题词 + 库内编号，例如 zhang2024ammonium296
//   - EndNote 走 RIS（官方承认 .bib 导入不稳），不写专有 .enl
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { listPapers, listTopicDirs, readMeta, writeMeta, hubDir, assertInside } from './library.js';
import { pinyinInitials } from './pinyin.js';
import { writeAtomic } from './fsutil.js';
import { readPlatformState } from './platforms.js';

const LATIN_TITLE_WORD = /[a-z][a-z0-9]{3,}/g;
const CJK = /[\u4e00-\u9fff]/;
const JUNK_PAREN = /[（(]\s*(z[- ]?library|zlib|电子书|download)\s*[)）]/gi;

/** 生成键之前先洗标题：书名网站括注、[J]/[D] 这类文献类型标记 */
export function cleanTitleForKey(title) {
  return String(title || '')
    .replace(JUNK_PAREN, ' ')
    .replace(/\[(?:J|D|M|C|R|P|N|S)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function has(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'string') return v.trim() !== '';
  return v !== undefined && v !== null;
}

function safeKey(s) {
  const key = String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!key) return '';
  return /^[0-9]/.test(key) ? 'l' + key : key;
}

/** 第一作者 -> 键里的作者段：拉丁取姓，中文取拼音声母 */
function authorPart(meta) {
  const list = Array.isArray(meta?.identity?.authors) ? meta.identity.authors : [];
  const first = String(list[0] || '').trim();
  if (!first) return 'lit';
  if (CJK.test(first)) return safeKey(pinyinInitials(first) || 'zh').slice(0, 8) || 'zh';
  const norm = first.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const last = norm.includes(',') ? norm.split(',')[0] : norm.trim().split(/\s+/).pop();
  return safeKey(last).slice(0, 24) || 'lit';
}

/** 标题里最长的英文词；没有英文时用标题的拼音声母（让中文条目也能各得其键） */
function wordPart(meta) {
  const title = cleanTitleForKey(meta?.identity?.title);
  const words = title.toLowerCase().match(LATIN_TITLE_WORD) || [];
  if (words.length) {
    words.sort((a, b) => b.length - a.length);
    return safeKey(words[0]).slice(0, 16) || 'zh';
  }
  if (CJK.test(title)) {
    const py = safeKey(pinyinInitials(title));
    if (py) return py.slice(0, 8);
  }
  return 'zh';
}

function yearPart(meta) {
  const y = Number(meta?.identity?.year);
  return Number.isFinite(y) && y > 1500 && y < 2100 ? String(y) : 'nd';
}

/** 生成引用键（不含去重后缀） */
function shortHash(text) {
  return createHash('sha1').update(String(text || '')).digest('hex').slice(0, 4);
}

function baseCiteKey(meta, no, seed) {
  const suffix = String(no == null ? '' : no).replace(/[^0-9a-zA-Z]/g, '');
  const tail = suffix || shortHash(seed || meta?.identity?.title || '');
  return `${authorPart(meta)}${yearPart(meta)}${wordPart(meta)}${tail}`;
}

/** 把一个字符串写成 BibTeX 安全值（花括号包住，内部脱掉不平衡的大括号） */
function bibValue(value) {
  let s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  let depth = 0;
  let out = '';
  for (const ch of s) {
    if (ch === '{') {
      depth += 1;
      out += ch;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        out += ch;
      }
    } else if (ch === '\\') {
      out += '\\textbackslash{}';
    } else {
      out += ch;
    }
  }
  out += '}'.repeat(depth);
  return '{' + out + '}';
}

function joinAuthors(list) {
  return (Array.isArray(list) ? list : [])
    .map((a) => String(a || '').trim())
    .filter(Boolean)
    .join(' and ');
}

/** 一条记录 -> BibTeX（缺失字段直接省略） */
export function toBibtex(entry) {
  const meta = entry.meta || {};
  const id = meta.identity || {};
  const lines = [`@article{${entry.key},`];
  const push = (name, value, wrap = true) => {
    if (!has(value)) return;
    lines.push(`  ${name} = ${wrap ? bibValue(value) : value},`);
  };
  push('title', cleanTitleForKey(id.title || entry.title) || id.title || entry.title);
  push('author', joinAuthors(id.authors));
  push('journal', id.venue);
  push('year', id.year);
  push('volume', id.volume);
  push('pages', id.pages);
  push('doi', id.doi);
  if (entry.relPath) push('file', entry.relPath);
  push('note', `lit-hub #${entry.no == null ? '-' : entry.no} · ${entry.topic}`);
  if (lines.length > 1 && lines[lines.length - 1].endsWith(',')) lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1);
  lines.push('}');
  return lines.join('\n');
}

/** 一条记录 -> RIS（EndNote 用这个最稳） */
export function toRis(entry) {
  const meta = entry.meta || {};
  const id = meta.identity || {};
  const out = ['TY  - JOUR'];
  for (const a of Array.isArray(id.authors) ? id.authors : []) {
    if (a) out.push(`AU  - ${String(a).trim()}`);
  }
  if (id.title || entry.title) out.push(`TI  - ${cleanTitleForKey(id.title || entry.title) || id.title || entry.title}`);
  if (id.venue) out.push(`JO  - ${id.venue}`);
  if (id.year) out.push(`PY  - ${id.year}`);
  if (id.volume) out.push(`VL  - ${id.volume}`);
  if (id.pages) {
    const parts = String(id.pages).split(/[-–—]/);
    if (parts[0]) out.push(`SP  - ${parts[0].trim()}`);
    if (parts[1]) out.push(`EP  - ${parts[1].trim()}`);
  }
  if (id.doi) out.push(`DO  - ${id.doi}`);
  out.push(`N1  - lit-hub #${entry.no == null ? '-' : entry.no}`);
  out.push('ER  - ');
  return out.join('\r\n') + '\r\n';
}

/** 遍历全库，收集条目；同时保证每条 meta 有稳定的 cite_key */
export function collectEntries(root, { assignKeys = false } = {}) {
  const entries = [];
  const used = new Set();
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) {
      const meta = readMeta(root, topic, p.name);
      if (!meta) continue;
      let key = String(meta.identity?.cite_key || '').trim();
      if (!key) {
        const base = baseCiteKey(meta, p.no, `${topic}/${p.name}`);
        key = base;
        let n = 2;
        while (used.has(key)) {
          key = `${base}-${n}`;
          n += 1;
        }
        if (assignKeys) {
          const next = JSON.parse(JSON.stringify(meta));
          next.identity = next.identity || {};
          next.identity.cite_key = key;
          writeMeta(root, topic, p.name, next);
        }
      } else {
        let n = 2;
        const base = key;
        while (used.has(key)) {
          key = `${base}-${n}`;
          n += 1;
        }
      }
      used.add(key);
      entries.push({
        topic,
        name: p.name,
        no: p.no == null ? (meta.archive && meta.archive.archive_no) || null : p.no,
        title: meta.identity?.title || p.title || p.name,
        relPath: `${topic}/${p.name}`,
        key,
        meta,
      });
    }
  }
  entries.sort((a, b) => {
    const na = a.no == null || a.no === '' ? Number.POSITIVE_INFINITY : Number(a.no);
    const nb = b.no == null || b.no === '' ? Number.POSITIVE_INFINITY : Number(b.no);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a.name).localeCompare(String(b.name), 'zh');
  });
  return entries;
}

export function buildBibtex(entries) {
  const header = [
    '% dsh-lit-hub 生成的 BibTeX 引用库',
    `% 条目数：${entries.length} · 生成时间：${new Date().toISOString()}`,
    '% 引用键规则：作者 + 年 + 标题词 + 库内编号（首次生成后写进 meta，改名不会变）',
    '',
  ].join('\n');
  return header + entries.map(toBibtex).join('\n\n') + '\n';
}

export function buildRis(entries) {
  return entries.map(toRis).join('');
}

export function citePaths(root) {
  return {
    bib: join(root, 'library.bib'),
    ris: join(root, 'library.ris'),
    backupDir: join(hubDir(root), 'backup-cite'),
  };
}

/** 覆盖前备份旧的 .bib / .ris */
function backupOld(root, stamp) {
  const { bib, ris, backupDir } = citePaths(root);
  const dir = join(backupDir, stamp);
  assertInside(root, dir);
  const saved = [];
  for (const [src, name] of [[bib, 'library.bib'], [ris, 'library.ris']]) {
    if (!existsSync(src)) continue;
    const text = readFileSync(src, 'utf8');
    writeAtomic(join(dir, name), text);
    saved.push(name);
  }
  return { dir, saved };
}

export function buildLibraryFiles(root, { stamp = new Date().toISOString().replace(/[:.]/g, '-') } = {}) {
  const entries = collectEntries(root, { assignKeys: true });
  const bib = buildBibtex(entries);
  const ris = buildRis(entries);
  const backup = backupOld(root, stamp);
  const { bib: bibPath, ris: risPath } = citePaths(root);
  writeAtomic(bibPath, bib);
  writeAtomic(risPath, ris);
  const withAuthors = entries.filter((e) => (e.meta.identity?.authors || []).length).length;
  return {
    total: entries.length,
    withAuthors,
    withoutAuthors: entries.length - withAuthors,
    withDoi: entries.filter((e) => e.meta.identity?.doi).length,
    bibPath,
    risPath,
    bytes: Buffer.byteLength(bib, 'utf8') + Buffer.byteLength(ris, 'utf8'),
    backup,
    sampleKeys: entries.slice(0, 8).map((e) => e.key),
  };
}

/** 只生成不落盘，用于预览 */
export function previewCite(root, { format = 'bibtex', limit = 5 } = {}) {
  const entries = collectEntries(root);
  const slice = entries.slice(0, Math.max(1, Number(limit) || 5));
  const text = format === 'ris' ? buildRis(slice) : buildBibtex(slice);
  return {
    total: entries.length,
    withoutAuthors: entries.filter((e) => !(e.meta.identity?.authors || []).length).length,
    keysAssigned: entries.filter((e) => e.meta.identity?.cite_key).length,
    preview: text,
  };
}

/** 给还没有 cite_key 的条目补键（幂等，不动已有键） */
export function assignCiteKeys(root) {
  const before = collectEntries(root);
  const missing = before.filter((e) => !e.meta.identity?.cite_key).length;
  collectEntries(root, { assignKeys: true });
  return { total: before.length, assigned: missing };
}

/** 引用文件的当前状态（给设置页与切换提示用） */
export function citeState(root) {
  if (!root) return { referenceType: 'none', hasBib: false, hasRis: false, bibBytes: 0, risBytes: 0, builtAt: null };
  const state = readPlatformState();
  const { bib, ris } = citePaths(root);
  const size = (p) => {
    try {
      return existsSync(p) ? { size: readFileSync(p).length, mtime: fsStat(p) } : null;
    } catch {
      return null;
    }
  };
  const b = size(bib);
  const r = size(ris);
  return {
    referenceType: state.referenceType,
    hasBib: !!b,
    hasRis: !!r,
    bibBytes: b ? b.size : 0,
    risBytes: r ? r.size : 0,
    builtAt: b && b.mtime ? new Date(b.mtime).toISOString() : null,
  };
}

function fsStat(p) {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return null;
  }
}

/** 删掉生成的引用文件：移到 .hub/trash 里，不直接 destroy */
export function removeCiteFiles(root, stamp = new Date().toISOString().slice(0, 10)) {
  const { bib, ris } = citePaths(root);
  const trash = join(hubDir(root), 'trash', stamp + '-cite');
  assertInside(root, trash);
  mkdirSync(trash, { recursive: true });
  const moved = [];
  for (const [src, name] of [[bib, 'library.bib'], [ris, 'library.ris']]) {
    if (!existsSync(src)) continue;
    renameSync(src, join(trash, name));
    moved.push(name);
  }
  return { moved, trash };
}

/** 只有「本地 BibTeX 被选为引用库」时才自动维护；库文件比最新的 meta 新就跳过 */
export async function refreshCiteIfNeeded(root, { force = false } = {}) {
  if (!root) return { skipped: 'no-root' };
  const state = readPlatformState();
  if (state.referenceType !== 'bibtex') return { skipped: 'not-bibtex' };
  const { bib } = citePaths(root);
  if (!force && existsSync(bib)) {
    const builtAt = fsStat(bib) || 0;
    let newest = 0;
    for (const topic of listTopicDirs(root)) {
      for (const p of listPapers(root, topic)) {
        const meta = readMeta(root, topic, p.name);
        if (!meta) continue;
        const t = fsStat(join(root, topic, p.name));
        if (t && t > newest) newest = t;
      }
    }
    if (builtAt >= newest) return { skipped: 'up-to-date' };
  }
  return { built: true, ...buildLibraryFiles(root) };
}
