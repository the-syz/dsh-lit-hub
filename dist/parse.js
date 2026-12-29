// dsh-lit-hub — metadata parsing for newly registered papers.
//
// Two cheap, deterministic sources, in order:
//   1. the PDF's own first pages (pdfjs text layer) → DOI → Crossref record
//   2. the file name (cleaned) when there is no usable text or no DOI
// No LLM here: this layer must stay fast, offline-tolerant and reproducible.
// Abstracts/tags (which need the whole paper) belong to a later pass.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

let pdfjsPromise = null;

/** Candidate locations for pdfjs-dist: ours, the hoisted profile tree, then DSH_HOME. */
function pdfjsCandidates() {
  const rel = join('pdfjs-dist', 'legacy', 'build', 'pdf.mjs');
  const here = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const out = [
    join(here, '..', 'node_modules', rel),
    join(here, '..', '..', 'node_modules', rel),
    join(here, '..', '..', '..', 'node_modules', rel),
  ];
  const home = process.env.DSH_HOME || join(process.env.USERPROFILE || '', '.dsh');
  out.push(join(home, 'profiles', 'desktop', 'node_modules', rel));
  return out;
}

/** Load pdfjs-dist once, from wherever it is installed. */
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => {
      for (const candidate of pdfjsCandidates()) {
        if (existsSync(candidate)) return import(pathToFileURL(candidate).href);
      }
      return null;
    });
  }
  return pdfjsPromise;
}

/** 整篇逐页抽文本（全文索引用）；返回每页一段文字。 */
export async function extractPages(file, maxPages = 500) {
  const pdfjs = await loadPdfjs();
  if (!pdfjs) return { pages: [], total: 0, reason: 'pdfjs-unavailable' };
  let doc = null;
  try {
    const data = new Uint8Array(readFileSync(file));
    doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: true }).promise;
    const total = doc.numPages;
    const limit = Math.min(total, maxPages);
    const pages = [];
    for (let i = 1; i <= limit; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const parts = [];
      let line = '';
      for (const item of content.items) {
        if (!item || typeof item.str !== 'string') continue;
        line += item.str;
        if (item.hasEOL) {
          parts.push(line);
          line = '';
        } else if (item.str && !/\s$/.test(item.str)) {
          line += ' ';
        }
      }
      if (line) parts.push(line);
      pages.push(parts.join('\n').replace(/[ \t]+/g, ' ').trim());
      page.cleanup();
    }
    return { pages, total, reason: null };
  } catch (err) {
    return { pages: [], total: 0, reason: String(err?.message || err).slice(0, 200) };
  } finally {
    if (doc) {
      try { await doc.destroy(); } catch { /* ignore */ }
    }
  }
}

export async function extractText(file, maxPages = 2) {
  const r = await extractPages(file, maxPages);
  return { text: r.pages.join('\n\n').trim(), pages: r.total, reason: r.reason };
}

/** DOI in free text, or the `10.xxxx@…` form some downloaded files use as `/`. */
export function findDoi(text) {
  const s = String(text || '');
  const at = /10\.\d{4,9}@[^\s"'<>]+/.exec(s);
  if (at) return normalizeDoi(at[0].replace('@', '/'));
  const plain = /10\.\d{4,9}\/[^\s"'<>]+/.exec(s);
  if (plain) return normalizeDoi(plain[0]);
  return null;
}

function normalizeDoi(raw) {
  return raw
    .replace(/\.(pdf|docx?|pptx?)$/i, '')
    .replace(/[.,;:)\]]+$/, '')
    .trim();
}

const CROSSREF_TIMEOUT = 8000;

/** Crossref lookup by DOI. Returns null on any failure (offline, 404, timeout). */
export async function crossref(doi, fetchImpl = globalThis.fetch) {
  if (!doi || typeof fetchImpl !== 'function') return null;
  try {
    const url = 'https://api.crossref.org/works/' + encodeURIComponent(doi);
    const res = await fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': 'dsh-lit-hub/1.4.0 (mailto:noreply@example.com)' },
      signal: AbortSignal.timeout(CROSSREF_TIMEOUT),
    });
    if (!res.ok) return null;
    const body = await res.json();
    const m = body?.message;
    if (!m) return null;
    const title = Array.isArray(m.title) ? m.title[0] : m.title;
    const authors = (Array.isArray(m.author) ? m.author : [])
      .map((a) => [a.given, a.family].filter(Boolean).join(' ').trim())
      .filter(Boolean);
    const year = m.issued?.['date-parts']?.[0]?.[0] ?? null;
    const venue = Array.isArray(m['container-title']) ? m['container-title'][0] : m['container-title'] || null;
    return {
      doi: m.DOI || doi,
      title: typeof title === 'string' ? title.trim() : null,
      authors,
      year,
      venue: typeof venue === 'string' ? venue.trim() : null,
      type: m.type ?? null,
    };
  } catch {
    return null;
  }
}

const SIDECAR_SKIP = new Set(['meta', 'manifest']);

function splitAuthors(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(/[;；]/);
  return raw
    .map((x) => String(x || '').trim())
    .filter(Boolean)
    // 「Richard Schab」这种没有逗号的整名按原样保留（BibTeX 生成时会再拆）
    .slice(0, 40);
}

/**
 * 读取下载器（paper-fetch 之类）落在 PDF 旁边的同名 .json 元数据。
 * 这是最可靠的一档：DOI / 完整标题 / 作者 / 年份 / 期刊都是真实值，不用猜。
 */
export function readSidecar(file) {
  try {
    const stem = String(file || '').replace(/\.(pdf|docx?|pptx?)$/i, '');
    const p = stem + '.json';
    if (!existsSync(p)) return null;
    const data = JSON.parse(readFileSync(p, 'utf8'));
    if (!data || typeof data !== 'object') return null;
    const doi = normalizeDoi(data.doi || data.DOI || '');
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const year = Number(String(data.year || data.date || '').slice(0, 4));
    const venue = data.journal || data.venue || data.container || null;
    if (!title && !doi) return null;
    return {
      doi: doi || null,
      title: title || null,
      authors: splitAuthors(data.authors || data.author || []),
      year: Number.isFinite(year) && year >= 1500 && year <= 2100 ? year : null,
      venue: venue ? String(venue).trim() : null,
      publisher: data.source ? String(data.source).trim() : null,
    };
  } catch {
    return null;
  }
}

export function baseNameTitle(fileName) {
  let base = String(fileName || '').replace(/\.(pdf|docx?|pptx?)$/i, '');
  // 下载器命名：<doi 或出版方编号>__<标题>，取 __ 之后；一条文件名可能有多个 __
  const sep = base.lastIndexOf('__');
  if (sep > 0) base = base.slice(sep + 2);
  return base
    .replace(/^\d{1,4}\s*[-_.、\s]\s*/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FULLWIDTH = { '\\': '＼', '/': '／', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜' };

function safeTitle(text) {
  return String(text || '')
    .replace(/[\\/:*?"<>|]/g, (c) => FULLWIDTH[c] ?? '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/** Crossref bibliographic search — last resort when the file carries no usable DOI. */
async function crossrefSearch(query, fetchImpl = globalThis.fetch) {
  const q = String(query || '').trim();
  if (q.length < 12 || typeof fetchImpl !== 'function') return null;
  try {
    const url = 'https://api.crossref.org/works?rows=3&select=DOI,title,author,issued,container-title&query.bibliographic=' + encodeURIComponent(q);
    const res = await fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': 'dsh-lit-hub/1.4.0 (mailto:noreply@example.com)' },
      signal: AbortSignal.timeout(CROSSREF_TIMEOUT),
    });
    if (!res.ok) return null;
    const body = await res.json();
    const items = body?.message?.items;
    if (!Array.isArray(items) || !items.length) return null;
    const tokens = (text) => new Set(String(text || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff ]+/g, ' ').split(/\s+/).filter((w) => w.length > 3));
    const want = tokens(q);
    // 短标题（OCR 残缺）词太少，容易撞上不相关的条目 —— 宁可不认
    if (want.size < 4) return null;
    let best = null;
    let bestScore = 0;
    for (const m of items) {
      const title = Array.isArray(m.title) ? m.title[0] : m.title;
      if (!title) continue;
      const got = tokens(title);
      let hit = 0;
      for (const w of want) if (got.has(w)) hit += 1;
      const score = want.size ? hit / want.size : 0;
      if (hit < 4 || score < 0.75) continue;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    if (!best || bestScore < 0.75) return null;
    const title = Array.isArray(best.title) ? best.title[0] : best.title;
    return {
      doi: best.DOI || null,
      title: typeof title === 'string' ? title.trim() : null,
      authors: (Array.isArray(best.author) ? best.author : []).map((a) => [a.given, a.family].filter(Boolean).join(' ').trim()).filter(Boolean),
      year: best.issued?.['date-parts']?.[0]?.[0] ?? null,
      venue: Array.isArray(best['container-title']) ? best['container-title'][0] : best['container-title'] || null,
      type: best.type ?? null,
      matchScore: bestScore,
    };
  } catch {
    return null;
  }
}

const JUNK_TITLE = /^(download|untitled|scanned|document|paper|article|fulltext|main|1|test)$/i;
const JOURNALISH = /^(international communications|applied thermal engineering|journal of|chemical engineering|csee journal|scopus|浙江理工大学学报|energy|fuel|heat transfer)/i;

/** Is the file name itself useless as a title? */
function titleIsJunk(title) {
  const t = String(title || '').trim();
  if (!t || t.length < 8) return true;
  if (JUNK_TITLE.test(t)) return true;
  if (JOURNALISH.test(t)) return true;
  if (/^10\.\d{4,9}/.test(t)) return true;
  if (/^[\d\s.\-_@()]+$/.test(t)) return true;
  return false;
}

/** Best-effort title from the first lines of a PDF's first page. */
const OCR_FIX = [[/Var[>＞]or/gi, 'Vapor'], [/＞/g, ' ']];

function cleanTitle(t) {
  let out = String(t || '');
  for (const [re, to] of OCR_FIX) out = out.replace(re, to);
  return out.replace(/\s+/g, ' ').trim();
}

export function titleFromText(text) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 6 && l.length <= 220 && !/^[\d\s.,;:()\[\]-]+$/.test(l));
  const isAuthorLine = (l) =>
    /,$/.test(l) ||
    /^([A-Z]\.\s*)?[A-Z][a-z]+\s+(and|&)\s+([A-Z]\.\s*)?[A-Z][a-z]+,?$/.test(l) ||
    /^(university|department|institute|school of|faculty)/i.test(l);
  for (const line of lines.slice(0, 14)) {
    if (/^(abstract|keywords|introduction|received|accepted|available online|doi|©|copyright|摘要|关键词|中图分类号|文章编号)/i.test(line)) continue;
    if (JOURNALISH.test(line) && line.length < 90) continue;
    if (isAuthorLine(line)) continue;
    const cjk = (line.match(/[\u3400-\u9fff]/g) || []).length;
    const singleWordTitle = /^[A-Za-z][A-Za-z]{5,}$/.test(line);
    if (line.split(/\s+/).length < 3 && cjk < 6 && !singleWordTitle) continue;
    // 常见页眉/出版前声明，不是论文标题
    if (/^(research article|review article|original article|short communication|contents lists available|journal homepage|www\.)/i.test(line)) continue;
    return cleanTitle(line);
  }
  return null;
}
/**
 * Parse one inbox file into the fields the register step needs.
 * Returns { title, doi, authors, year, venue, topic, textChars, source } — never throws.
 */
export async function parsePaper({ file, fileName, taxonomy, classify, suggestedTitle }) {
  let text = '';
  let reason = null;
  try {
    const got = await extractText(file, 2);
    text = got.text || '';
    reason = got.reason;
  } catch (err) {
    reason = String(err?.message || err);
  }

  const sidecar = readSidecar(file);
  const sidecarDoi = sidecar?.doi || null;
  const doi = sidecarDoi || findDoi(text) || findDoi(fileName);
  let record = await crossref(doi);
  const textTitle = titleFromText(text);
  const nameTitle = baseNameTitle(fileName);

  // 有 sidecar：标题/作者/年份都以它为准，Crossref 只用来校正
  if (sidecar) {
    const title = record?.title || sidecar.title;
    const topicHintSide = [safeTitle(title || ''), record?.venue ?? sidecar.venue ?? ''].filter(Boolean).join(' | ');
    return {
      title: safeTitle(title || nameTitle),
      doi: record?.doi ?? sidecarDoi ?? doi ?? null,
      authors: record?.authors?.length ? record.authors : sidecar.authors,
      year: record?.year ?? sidecar.year ?? null,
      venue: record?.venue ?? sidecar.venue ?? null,
      topic: typeof classify === 'function' ? classify(topicHintSide, taxonomy) : null,
      textChars: text.length,
      source: record ? 'sidecar+crossref' : 'sidecar',
      reason,
      publisher: sidecar.publisher,
    };
  }

  if (!record) record = await crossrefSearch(!titleIsJunk(textTitle || '') ? textTitle : nameTitle);

  let title = record?.title || null;
  let source = record ? 'crossref' : null;

  if (!title) {
    const base = baseNameTitle(suggestedTitle || '') || nameTitle;
    // 文件名带中文注解（（…）前缀）时优先用 PDF 首页标题
    const annotated = /^[（(]/.test(nameTitle);
    const preferText = annotated && textTitle && !titleIsJunk(textTitle);
    if (preferText) {
      title = textTitle;
      source = 'pdf-text';
    } else if (!titleIsJunk(base)) {
      title = base;
      source = 'filename';
    } else if (textTitle && !titleIsJunk(textTitle)) {
      title = textTitle;
      source = 'pdf-text';
    } else {
      title = base;
      source = 'filename-raw';
    }
  }

  const cleanTitle = safeTitle(title);
  const topicHint = [cleanTitle, record?.venue ?? ''].filter(Boolean).join(' | ');
  const topic = typeof classify === 'function' ? classify(topicHint, taxonomy) : null;

  return {
    title: cleanTitle,
    doi: record?.doi ?? doi ?? null,
    authors: record?.authors ?? [],
    year: record?.year ?? null,
    venue: record?.venue ?? null,
    topic,
    textChars: text.length,
    source,
    reason,
  };
}
