// dsh-lit-hub — 库内检索（P8）
//
// 纯本地、只读 meta：编号 / 标题 / 作者 / DOI / 标签 / 摘要 / 拼音首字母，按权重打分。
// 不做全文语义检索（那是 P11 的索引与伴读的 search_paper 的活）。
//
// 设计约束：
//   - 321 篇量级，全部在内存里过滤，目标 < 50ms；
//   - 归一化必须一视同仁：全半角、大小写、-/_/空格互等、（→(、去 .pdf；
//   - 一个查询只返回最高分的那个字段，给界面显示"为什么匹配"。
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { listPapers, listTopicDirs, readMeta } from './library.js';
import { pinyinInitials } from './pinyin.js';
import { expandTerm, loadGlossary } from './glossary.js';

const WEIGHT = {
  no: 1000,
  titlePrefix: 800,
  title: 600,
  author: 400,
  doi: 300,
  meta: 250,
  initials: 200,
};

/** 全半角 + 大小写 + 分隔符归一。 */
export function normalize(input) {
  if (input === null || input === undefined) return '';
  let s = String(input);
  // 全角 → 半角（ASCII 区 + 全角空格）
  s = s.replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
  s = s.toLowerCase();
  s = s.replace(/[（]/g, '(').replace(/[）]/g, ')');
  s = s.replace(/[\-‐‑‒–—_\\/]+/g, ' ');
  s = s.replace(/\.pdf$/i, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/** 编号比较：'0288' / '#288' / '288' 都算同一个号。 */
export function normalizeNo(input) {
  const s = normalize(input).replace(/^#/, '').trim();
  if (!/^\d+$/.test(s)) return null;
  return String(parseInt(s, 10));
}

/** zh/ch/sh 松写成 z/c/s：搜 "zjw" 也能命中 张建伟(zhjw)。 */
export function looseLetters(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(z|c|s)h/g, '$1');
}

/** 首字母命中（连写串）：直接包含，或松写包含（zjw 命中 zhjw）。 */
export function initialHit(query, full, loose) {
  const q = String(query || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!q || !full) return false;
  if (full.includes(q)) return true;
  const ql = looseLetters(q);
  return !!(loose && ql && loose.includes(ql));
}

/** 姓名首字母命中：在包含的基础上，还允许同字母不同序（wgr ↔ wrg）。 */
export function initialHitName(query, full, loose) {
  if (initialHit(query, full, loose)) return true;
  const q = String(query || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (q.length < 3 || !full) return false;
  const pool = full.split('');
  for (const ch of q) {
    const i = pool.indexOf(ch);
    if (i < 0) return false;
    pool.splice(i, 1);
  }
  return true;
}

/** 拉丁词首字母（"dynamic modeling of heat exchanger" → "dmohe"）。中文部分交给 pinyin.js。 */
export function initialsOf(text) {
  const s = normalize(text);
  if (!s || /[\u4e00-\u9fff]/.test(s)) return '';
  return s
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !/^(a|an|the|of|for|and|to|in|on|by|with|from)$/.test(w))
    .map((w) => w[0])
    .join('');
}

const metaCache = new Map(); // key: 专题/文献 → { stamp, meta }

function metaFor(root, topic, paper) {
  const key = topic + '/' + paper.name;
  try {
    let stamp = 0;
    try {
      stamp = statSync(join(root, topic, paper.name.replace(/\.pdf$/i, '.meta.json'))).mtimeMs;
    } catch {
      stamp = 0;
    }
    const hit = metaCache.get(key);
    if (hit && hit.stamp === stamp) return hit.meta;
    const meta = readMeta(root, topic, paper.name);
    metaCache.set(key, { stamp, meta });
    return meta;
  } catch {
    return null;
  }
}

/** 把一篇文献摊平成参与匹配的字段。 */
export function indexEntry(root, topic, paper) {
  const meta = metaFor(root, topic, paper);
  const identity = (meta && meta.identity) || {};
  const metaAuthors = Array.isArray(identity.authors) ? identity.authors.filter(Boolean) : [];
  // 「标题_作者」/「标题-作者」式命名：尾部 2–4 个汉字当作作者，补 meta 缺作者的情况。
  const suffixAuthors = [];
  const titleGuess = identity.title || paper.title || paper.stem || '';
  for (const src of [titleGuess, String(paper.stem || '').replace(/^\d{1,4}[-_.]/, '')]) {
    const m = /[_＿]\s*([\u4e00-\u9fff]{2,4})\s*$/.exec(src || '');
    if (m && !suffixAuthors.includes(m[1])) suffixAuthors.push(m[1]);
  }
  const authors = metaAuthors.slice();
  for (const name of suffixAuthors) {
    if (!authors.includes(name)) authors.push(name);
  }
  const tags = Array.isArray(meta && meta.archive && meta.archive.tags) ? meta.archive.tags : [];
  const summary = (meta && (meta.summary || (meta.content && meta.content.summary))) || '';
  const title = (identity.title || paper.title || paper.stem || '').trim();
  return {
    no: paper.no || (identity.archive_no ?? null),
    topic,
    name: paper.name,
    stem: paper.stem,
    title,
    authors,
    year: identity.year || null,
    doi: identity.doi || '',
    tags,
    summary,
    size: paper.size || 0,
    zotero: paper.zotero || null,
    ima: paper.ima || null,
    study: paper.study || null,
    addedAt: paper.addedAt || null,
    mtime: paper.mtime || 0,
    // 预归一化
    nNo: normalizeNo(paper.no),
    nTitle: normalize(title),
    nAuthors: normalize(authors.join(' ; ')),
    nDoi: normalize(identity.doi || ''),
    nMeta: normalize([].concat(tags, summary).join(' ; ')),
    nInitialsLoose: looseLetters((pinyinInitials(title) + initialsOf(title))),
    nAuthorInitialsLoose: authors
      .map((a) => looseLetters(pinyinInitials(a) + initialsOf(a)))
      .filter(Boolean)
      .join('|'),
    nInitials: (pinyinInitials(title) + initialsOf(title)).toLowerCase().replace(/[^a-z0-9]/g, ''),
    nAuthorInitials: authors
      .map((a) => (pinyinInitials(a) + initialsOf(a)).toLowerCase().replace(/[^a-z0-9]/g, ''))
      .filter(Boolean)
      .join('|'),
  };
}

/** 给单条打分：返回 {score, field} 或 null。 */
function scoreEntry(entry, query) {
  const q = normalize(query);
  if (!q) return null;
  const qNo = normalizeNo(q);
  const tokens = q.split(' ').filter(Boolean);
  const longest = tokens.reduce((a, b) => (b.length > a.length ? b : a), '');

  if (qNo !== null && entry.nNo !== null && entry.nNo === qNo) return { score: WEIGHT.no, field: 'no' };
  if (entry.nTitle && entry.nTitle.startsWith(q)) return { score: WEIGHT.titlePrefix, field: 'title' };
  if (entry.nTitle && entry.nTitle.includes(q)) return { score: WEIGHT.title, field: 'title' };
  if (tokens.length > 1 && entry.nTitle && entry.nTitle.includes(longest)) {
    return { score: WEIGHT.title - 50, field: 'title' };
  }
  if (entry.nAuthors && entry.nAuthors.includes(q)) return { score: WEIGHT.author, field: 'authors' };
  if (entry.nDoi && entry.nDoi.includes(q)) return { score: WEIGHT.doi, field: 'doi' };
  if (entry.nMeta && entry.nMeta.includes(q)) return { score: WEIGHT.meta, field: 'meta' };
  // 跨语言：中文搜英文标题/摘要（如「物理引导」命中 Physics-Guided），反之亦然
  const extras = expandTerm(query, loadGlossary()).slice(1).filter((alt) => normalize(alt) !== q);
  if (extras.length) {
    for (const alt of extras) {
      const a = normalize(alt);
      if (!a) continue;
      if (entry.nTitle && entry.nTitle.startsWith(a)) return { score: WEIGHT.titlePrefix - 100, field: 'title' };
      if (entry.nTitle && entry.nTitle.includes(a)) return { score: WEIGHT.title - 50, field: 'title' };
    }
    for (const alt of extras) {
      const a = normalize(alt);
      if (a && entry.nMeta && entry.nMeta.includes(a)) return { score: WEIGHT.meta - 50, field: 'meta' };
    }
  }
  if (/^[a-z]{2,}$/.test(q)) {
    if (initialHit(q, entry.nInitials, entry.nInitialsLoose)) return { score: WEIGHT.initials, field: 'initials' };
    const names = String(entry.nAuthorInitials || '').split('|').filter(Boolean);
    const looseNames = String(entry.nAuthorInitialsLoose || '').split('|').filter(Boolean);
    for (let i = 0; i < names.length; i += 1) {
      if (initialHitName(q, names[i], looseNames[i])) {
        return { score: WEIGHT.initials - 20, field: 'authors' };
      }
    }
  }
  return null;
}

function cmp(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const na = a.item.no === null || a.item.no === undefined ? Infinity : Number(a.item.no);
  const nb = b.item.no === null || b.item.no === undefined ? Infinity : Number(b.item.no);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  return String(a.item.title).localeCompare(String(b.item.title), 'zh');
}

function shape(entry, match) {
  return {
    no: entry.no,
    topic: entry.topic,
    name: entry.name,
    title: entry.title,
    authors: entry.authors,
    year: entry.year,
    doi: entry.doi,
    tags: entry.tags,
    size: entry.size,
    zotero: entry.zotero,
    ima: entry.ima,
    study: entry.study,
    match,
  };
}

// ── 索引缓存 ────────────────────────────────────────────────────────────────
// listPapers 每篇都要读一次 meta，321 篇约 100ms；界面上是边打字边过滤，
// 所以把摊平后的 entries 缓存几秒。写入类操作（入库/改名/移动/同步）之后
// 最多 3 秒就能看到新结果，用户感知不到。
const INDEX_TTL_MS = 3000;
const indexCache = new Map(); // root → { at, entries }

function invalidateIndex(root) {
  if (root) indexCache.delete(root);
  else indexCache.clear();
}

export function buildEntries(root) {
  const cached = indexCache.get(root);
  const now = Date.now();
  if (cached && now - cached.at < INDEX_TTL_MS) return cached.entries;

  const entries = [];
  for (const topic of listTopicDirs(root)) {
    let papers = [];
    try {
      papers = listPapers(root, topic);
    } catch {
      continue;
    }
    for (const paper of papers) entries.push(indexEntry(root, topic, paper));
  }
  indexCache.set(root, { at: now, entries });
  return entries;
}

/**
 * 库内检索。空查询返回最近入库的 limit 篇。
 * @returns {{total:number, items:Array, query:string, took:number}}
 */
export function searchLibrary(root, options = {}) {
  const started = Date.now();
  const limit = Math.max(1, Math.min(200, Number(options.limit) || 20));
  const q = typeof options.q === 'string' ? options.q.trim() : '';
  if (options.refresh) invalidateIndex(root);

  let entries = buildEntries(root);
  if (options.topic) entries = entries.filter((e) => e.topic === options.topic);

  if (!q) {
    const items = entries
      .slice()
      .sort((a, b) => (Date.parse(b.addedAt) || b.mtime) - (Date.parse(a.addedAt) || a.mtime))
      .slice(0, limit)
      .map((e) => shape(e, { field: 'recent', score: 0 }));
    return { total: items.length, items, query: '', took: Date.now() - started };
  }

  const hits = [];
  for (const entry of entries) {
    const m = scoreEntry(entry, q);
    if (m) hits.push({ score: m.score, item: entry, field: m.field });
  }
  hits.sort(cmp);
  const items = hits.slice(0, limit).map((h) => shape(h.item, { field: h.field, score: h.score }));
  return { total: hits.length, items, query: q, took: Date.now() - started };
}

/** 给工具/界面用的一行文字。 */