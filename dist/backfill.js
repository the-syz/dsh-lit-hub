// 元数据补齐：Zotero 优先 → 本地 PDF 抽 DOI → Crossref 标题检索
// 原则：只填空字段，绝不覆盖已有值；每一步都写 meta_source 以便以后复核。
import fs from 'node:fs';
import path from 'node:path';
import { join } from 'node:path';
import { eachPaper, readMeta, writeMeta, hubDir, assertInside } from './library.js';
import { getSecret } from './secrets.js';
import { crossref, extractText, findDoi } from './parse.js';
import { readLocalConfig } from './config.js';

const META_FIELDS = ['authors', 'year', 'venue', 'doi', 'volume', 'pages', 'abstract', 'tags'];
const YEAR_RE = /(1[6-9]|20)\d{2}/;

function has(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'string') return v.trim() !== '' && v.trim() !== 'N/A';
  return v !== undefined && v !== null;
}

/** 把 Zotero 里的空值/N/A/占位符统一成 null */
function cleanText(v) {
  const s = String(v || '').trim();
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return null;
  return s;
}

/** 一条记录还缺哪些字段 */
export function missingFields(meta) {
  const id = meta?.identity || {};
  const out = {};
  for (const f of META_FIELDS) {
    if (!has(id[f])) out[f] = true;
  }
  return out;
}

export function needsBackfill(meta) {
  const m = missingFields(meta);
  // 作者或年份缺任一，都值得再试一次（DOI/期刊/摘要属于加分项，不作为触发条件）
  return Boolean(m.authors || m.year);
}

/** Zotero item.data → 本地字段（可空值都是 null，方便合并） */
export function zoteroToFields(data) {
  if (!data) return {};
  const creators = Array.isArray(data.creators) ? data.creators : [];
  const authors = creators
    .map((c) => {
      const last = (c.lastName || '').trim();
      const first = (c.firstName || '').trim();
      if (last && first) return `${last}, ${first}`;
      if (last) return last;
      return (c.name || '').trim();
    })
    .filter(Boolean);
  const yearMatch = YEAR_RE.exec(String(data.date || ''));
  const tags = (Array.isArray(data.tags) ? data.tags : []).map((t) => String(t.tag || '').trim()).filter(Boolean);
  return {
    authors: authors.length ? authors : null,
    year: yearMatch ? Number(yearMatch[0]) : null,
    venue: cleanText(data.publicationTitle || data.bookTitle || data.proceedingsTitle || data.university || ''),
    doi: cleanText(data.DOI),
    volume: cleanText(data.volume),
    pages: cleanText(data.pages),
    abstract: cleanText(data.abstractNote),
    tags: tags.length ? tags : null,
  };
}

/** 只填空字段，返回 { meta, filled: [字段名], source } */
export function mergeFields(meta, fields, source) {
  const next = JSON.parse(JSON.stringify(meta || {}));
  next.identity = next.identity || {};
  const filled = [];
  for (const f of META_FIELDS) {
    if (has(next.identity[f])) continue;
    if (!has(fields[f])) continue;
    next.identity[f] = fields[f];
    filled.push(f);
  }
  if (filled.length) {
    next.identity.meta_source = [
      ...new Set([...(next.identity.meta_source || []), source]),
    ];
    next.identity.meta_filled_at = new Date().toISOString();
    next.provenance = next.provenance || {};
    next.provenance.meta_backfill = source;
  }
  return { meta: next, filled };
}

// ── 备份 ─────────────────────────────────────────────────────────────
export function backupMetas(root, stamp = new Date().toISOString().replace(/[:.]/g, '-')) {
  const dir = join(hubDir(root), 'backup-meta', stamp);
  assertInside(root, dir);
  let count = 0;
  for (const { topic, p } of eachPaper(root)) {
    if (!p.hasMeta) continue;
    const src = join(root, topic, p.name.replace(/\.pdf$/i, '') + '.meta.json');
    const dst = join(dir, topic, path.basename(src));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    count += 1;
  }
  return { dir, count };
}

export function countNeedBackfill(root) {
  let n = 0;
  for (const { topic, p } of eachPaper(root)) {
    const m = readMeta(root, topic, p.name);
    if (m && m.identity && m.identity.meta_skip) continue;
    if (m && needsBackfill(m)) n += 1;
  }
  return n;
}

// ── 第 1 档：Zotero ──────────────────────────────────────────────────
function zoteroCreds() {
  const apiKey = getSecret('zotero.apiKey') || process.env.ZOTERO_API_KEY || '';
  let userId = getSecret('zotero.userId') || process.env.ZOTERO_USER_ID || '';
  if (!userId) userId = readLocalConfig()?.zotero?.userId || '';
  return { apiKey, userId };
}

/** 批量取 Zotero 条目数据（每批 ≤50，1 req/s） */
async function fetchZoteroItems(keys) {
  const { apiKey, userId } = zoteroCreds();
  if (!apiKey || !userId) throw new Error('还没有配置 Zotero 凭证');
  const out = new Map();
  const list = [...new Set(keys.filter(Boolean))];
  for (let i = 0; i < list.length; i += 50) {
    const batch = list.slice(i, i + 50);
    const url = `https://api.zotero.org/users/${userId}/items?itemKey=${batch.join(',')}&limit=50`;
    const res = await fetch(url, {
      headers: { 'Zotero-API-Key': apiKey, 'Zotero-API-Version': '3' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Zotero ${res.status}：${(await res.text()).slice(0, 160)}`);
    const rows = await res.json();
    for (const it of Array.isArray(rows) ? rows : []) out.set(it.key, it.data || {});
    if (i + 50 < list.length) await new Promise((r) => setTimeout(r, 1000));
  }
  return out;
}

async function backfillFromZotero(root, { onProgress, wait } = {}) {
  const targets = [];
  for (const { topic, p } of eachPaper(root)) {
    const meta = readMeta(root, topic, p.name);
    const key = meta?.sync?.zotero?.key;
    if (!key) continue;
    if (!needsBackfill(meta)) continue;
    targets.push({ topic, name: p.name, key, meta });
  }
  if (!targets.length) return { stage: 'zotero', total: 0, updated: 0, filled: 0, fields: {} };

  const items = await fetchZoteroItems(targets.map((t) => t.key));
  let updated = 0;
  let filledCount = 0;
  const fields = {};
  const skipped = [];
  for (const t of targets) {
    if (wait) await wait();
    const data = items.get(t.key);
    if (!data) { skipped.push({ ...t, reason: 'Zotero 里取不到这条' }); continue; }
    const { meta, filled } = mergeFields(t.meta, zoteroToFields(data), 'zotero');
    if (filled.length) {
      writeMeta(root, t.topic, t.name, meta);
      updated += 1;
      filledCount += filled.length;
      for (const f of filled) fields[f] = (fields[f] || 0) + 1;
    }
    if (onProgress && (updated % 20 === 0)) onProgress({ updated, total: targets.length });
  }
  return { stage: 'zotero', total: targets.length, updated, filled: filledCount, fields, skipped: skipped.length };
}

// ── 第 2 档：本地 PDF 抽 DOI → Crossref ───────────────────────────────
async function backfillFromPdfDoi(root, { onProgress, wait } = {}) {
  const targets = [];
  for (const { topic, p } of eachPaper(root)) {
    const meta = readMeta(root, topic, p.name);
    if (!meta || !needsBackfill(meta)) continue;
    targets.push({ topic, name: p.name, meta });
  }
  let updated = 0;
  let tried = 0;
  const reasons = {};
  for (const t of targets) {
    if (wait) await wait();
    tried += 1;
    const file = join(root, t.topic, t.name);
    const text = await extractText(file, 2);
    let doi = text.text ? findDoi(text.text) : null;
    let record = null;
    if (doi) {
      record = await crossref(doi);
      // 截断的 DOI（如 10.11949/0438）会被 Crossref 判 404，这里自动放弃
      if (!record) { reasons['doi-not-found'] = (reasons['doi-not-found'] || 0) + 1; doi = null; }
    } else {
      reasons['no-doi'] = (reasons['no-doi'] || 0) + 1;
    }
    if (record) {
      const { meta, filled } = mergeFields(t.meta, {
        authors: record.authors || null,
        year: record.year || null,
        venue: record.venue || null,
        doi: record.doi || doi,
      }, 'pdf-doi');
      if (filled.length) {
        writeMeta(root, t.topic, t.name, meta);
        updated += 1;
      }
    }
    if (onProgress && tried % 20 === 0) onProgress({ tried, total: targets.length, updated });
    await new Promise((r) => setTimeout(r, 150));
  }
  return { stage: 'pdf-doi', total: targets.length, tried, updated, reasons };
}

// ── 第 3 档：Crossref 标题检索（打分双向覆盖）───────────────────────────
const STOP = new Set(['the', 'a', 'an', 'of', 'for', 'and', 'on', 'in', 'to', 'with', 'by', 'from', 'at', 'as', 'is', 'are', 'using', 'based', 'study', 'new']);
function tokens(s) {
  const text = String(s || '').toLowerCase();
  const out = [];
  // 拉丁词
  for (const w of text.replace(/[^a-z0-9]+/g, ' ').split(' ')) {
    if (w.length > 2 && !STOP.has(w)) out.push(w);
  }
  // 中文按 2-gram 切（整句当一个词会导致中文标题永远匹配不上）
  for (const run of text.match(/[一-鿿]+/g) || []) {
    if (run.length <= 2) { out.push(run); continue; }
    for (let i = 0; i + 2 <= run.length; i += 1) out.push(run.slice(i, i + 2));
  }
  return out;
}
/** 双向覆盖：查询词被标题覆盖的比例与标题词被查询覆盖的比例取平均 */
export function titleScore(query, title) {
  const A = new Set(tokens(query));
  const B = new Set(tokens(title));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit += 1;
  return (hit / A.size + hit / B.size) / 2;
}

async function backfillFromCrossrefTitle(root, { threshold = 0.6, limitRows = 3, onProgress, wait } = {}) {
  const targets = [];
  for (const { topic, p } of eachPaper(root)) {
    const meta = readMeta(root, topic, p.name);
    if (!meta || !needsBackfill(meta)) continue;
    const title = String(meta?.identity?.title || '').trim();
    if (title.length < 8) continue;
    targets.push({ topic, name: p.name, title, meta });
  }
  let updated = 0;
  const review = [];
  for (const t of targets) {
    if (wait) await wait();
    const url = 'https://api.crossref.org/works?rows=' + limitRows + '&select=DOI,title,author,issued,container-title&query.bibliographic=' + encodeURIComponent(t.title.slice(0, 200));
    let best = null;
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'dsh-lit-hub/1.0.1' }, signal: AbortSignal.timeout(15000) });
      if (res.ok) {
        const body = await res.json();
        for (const it of body?.message?.items || []) {
          const title = Array.isArray(it.title) ? it.title[0] : it.title;
          const s = titleScore(t.title, title);
          if (!best || s > best.score) best = { score: s, item: it, title };
        }
      }
    } catch { /* 网络问题当没找到 */ }
    if (best && best.score >= threshold) {
      const it = best.item;
      const authors = (it.author || []).map((a) => [a.family, a.given].filter(Boolean).join(', ')).filter(Boolean);
      const { meta, filled } = mergeFields(t.meta, {
        authors: authors.length ? authors : null,
        year: it.issued?.['date-parts']?.[0]?.[0] || null,
        venue: Array.isArray(it['container-title']) ? it['container-title'][0] : it['container-title'] || null,
        doi: it.DOI || null,
      }, 'crossref-title');
      if (filled.length) {
        writeMeta(root, t.topic, t.name, meta);
        updated += 1;
      }
    } else {
      review.push({ topic: t.topic, name: t.name, title: t.title, best: best ? Number(best.score.toFixed(2)) : 0, candidate: best?.title || '' });
    }
    if (onProgress && (updated + review.length) % 10 === 0) onProgress({ done: updated + review.length, total: targets.length, updated });
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { stage: 'crossref-title', total: targets.length, updated, review };
}

/** 一次跑完三档；stage 可指定 'zotero' | 'pdf' | 'crossref' | 'all' */
export async function runBackfill(root, { stage = 'all', onProgress, backup = true, wait } = {}) {
  const before = backup ? backupMetas(root) : null;
  const out = { backup: before, stages: [] };
  if (stage === 'all' || stage === 'zotero') out.stages.push(await backfillFromZotero(root, { onProgress, wait }));
  if (stage === 'all' || stage === 'pdf') out.stages.push(await backfillFromPdfDoi(root, { onProgress, wait }));
  if (stage === 'all' || stage === 'crossref') out.stages.push(await backfillFromCrossrefTitle(root, { onProgress, wait }));
  let need = 0;
  for (const { topic, p } of eachPaper(root)) {
    const m = readMeta(root, topic, p.name);
    if (m && needsBackfill(m)) need += 1;
  }
  out.stillMissing = need;
  return out;
}

// ── 手工导入（中文期刊/专利/学位论文没有可查的 API，只能人工填）──────────
/** 解析多行文本：每行 `编号 | 作者 | 年份 | 期刊 | DOI`（分隔符支持 | \t ，；作者用 , ; 、 分隔） */
export function parseManualRows(text) {
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line.split(/\s*[|\t]\s*/);
    if (cols.length < 2) continue;
    const no = String(cols[0] || '').replace(/^#/, '').trim();
    if (!/^\d{1,5}$/.test(no)) continue;
    const authorText = String(cols[1] || '').trim();
    if (!authorText) continue;
    const authors = authorText
      .split(/\s*[,;、，；]\s*/)
      .map((x) => x.trim())
      .filter(Boolean);
    const yearText = String(cols[2] || '').trim();
    const y = Number((/(1[6-9]|20)\d{2}/.exec(yearText) || [])[0]);
    rows.push({
      no,
      authors,
      year: Number.isFinite(y) && y > 0 ? y : null,
      venue: String(cols[3] || '').trim() || null,
      doi: String(cols[4] || '').trim() || null,
    });
  }
  return rows;
}

/** 按编号把手工行写进库；返回 {updated, filled, notFound:[编号]} */
export function applyManualMeta(root, text) {
  const rows = parseManualRows(text);
  const byNo = new Map();
  for (const { topic, p } of eachPaper(root)) {
    const no = String(p.no || '').replace(/^#/, '').trim();
    if (!no) continue;
    if (!byNo.has(no)) byNo.set(no, { topic, name: p.name });
  }
  let updated = 0;
  let filled = 0;
  const notFound = [];
  for (const r of rows) {
    const hit = byNo.get(r.no);
    if (!hit) { notFound.push(r.no); continue; }
    const meta = readMeta(root, hit.topic, hit.name);
    if (!meta) { notFound.push(r.no); continue; }
    const { meta: next, filled: fields } = mergeFields(meta, {
      authors: r.authors,
      year: r.year,
      venue: r.venue,
      doi: r.doi,
    }, 'manual');
    if (fields.length) {
      writeMeta(root, hit.topic, hit.name, next);
      updated += 1;
      filled += fields.length;
    }
  }
  return { parsed: rows.length, updated, filled, notFound };
}

/** 列出还缺作者/年份的文献，供界面生成「待补清单」模板 */
export function listNeedBackfill(root) {
  const out = [];
  for (const { topic, p } of eachPaper(root)) {
    const meta = readMeta(root, topic, p.name);
    if (!meta || !needsBackfill(meta)) continue;
    out.push({
      no: String(p.no || '').trim(),
      title: String(meta?.identity?.title || p.title || '').trim(),
      topic,
      name: p.name.replace(/\.pdf$/i, ''),
      hasAuthors: Boolean((meta?.identity?.authors || []).length),
      year: meta?.identity?.year || null,
    });
  }
  return out.sort((a, c) => (Number(a.no) || 1e9) - (Number(c.no) || 1e9));
}
