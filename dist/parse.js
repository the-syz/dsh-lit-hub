// dsh-lit-hub — metadata parsing for newly registered papers.
//
// Two cheap, deterministic sources, in order:
//   1. the PDF's own first pages (pdfjs text layer) → DOI → Crossref record
//   2. the file name (cleaned) when there is no usable text or no DOI
// No LLM here: this layer must stay fast, offline-tolerant and reproducible.
// Abstracts/tags (which need the whole paper) belong to a later pass.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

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

/** 项目自带的 CMap 与标准字体，供 Node 侧 PDF.js 读取中文 CFF 字体和内嵌 CMap。 */
function pdfAssetDir(name) {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '..', 'vendor', 'paper-reader', 'reader', 'vendor', name) + '/';
}

/** 整篇逐页抽文本（全文索引用）；返回每页一段文字。 */
export async function extractPages(file, maxPages = 500) {
  const pdfjs = await loadPdfjs();
  if (!pdfjs) return { pages: [], total: 0, reason: 'pdfjs-unavailable' };
  let doc = null;
  try {
    const data = new Uint8Array(readFileSync(file));
    const loadingTask = pdfjs.getDocument({
      data, isEvalSupported: false, disableFontFace: true, useSystemFonts: true,
      cMapUrl: pdfAssetDir('cmaps'), cMapPacked: true, standardFontDataUrl: pdfAssetDir('standard_fonts'),
    });
    doc = await loadingTask.promise;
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
      headers: { accept: 'application/json', 'user-agent': 'dsh-lit-hub/1.4.3 (mailto:noreply@example.com)' },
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
      headers: { accept: 'application/json', 'user-agent': 'dsh-lit-hub/1.4.3 (mailto:noreply@example.com)' },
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

// ── 版式题名识别 ──────────────────────────────────────────────────────
// 下载来的 PDF 往往带期刊页眉、学位论文封面、arXiv 侧标或出版商声明。只按
// “第一行像标题的文字”取会把这些噪声当成题名；这里改为读取首页文字块的
// 字号与坐标：先还原视觉行，再在可信的文字块里选题名字号最大的连续块。

const TITLE_JUNK_LINE = [
  /^(research|review|original|short|full|technical)\s+(article|paper|review|report|communication|note)s?\b/i,
  /^(article|review|letter|communication|preprint|paper|manuscript|open\s+access|not\s+peer[\s-]*reviewed(?:\s+version)?|accepted\s+manuscript|published(?:\s+online)?|received|accepted|revised|available\s+online)\b/i,
  /^(abstract|summary|keywords?|introduction|contents?|table of contents|摘要|关键词|引言|目录)\b/i,
  /^(doi|https?:|www\.|issn|e-issn|isbn|http:|arxiv:|pii:|udc|分类号|中图分类号|文献标识码|文章编号|收稿日期|网络首发日期|出版日期|引用格式|基金项目)/i,
  /^(copyright|©|all rights reserved|creative commons|this article|this is an open access article)/i,
  /journal homepage|contents lists available|view article online|accepted manuscript|not peer-reviewed|preprints?\.org|available online at/i,
  /including instructions for authors|publication details|please scroll down|terms and conditions|to cite this article|downloaded (by|via)|publisher:|informa ltd|taylor\s*&\s*francis|royal society of chemistry|this article was downloaded/i,
  /^(ihtc|imece|asme|paper no\.?|session|track|proceedings of)\b/i,
  /^\d+\s*[–-]\s*\d+$/,
  /^(vol\.?|volume|issue|no\.?|pages?|pp\.?)\s*\d/i,
  /^(received|accepted|revised|published|online)\s*[:：]/i,
  /^\s*\[J(?:\/OL)?\]|https?:\/\/|link\.cnki\.net/i,
  /^pioneer paper|^research paper$|^research article$|^original article$/i,
  /^(《[^》]+》)?网络首发(论文|日期)?$|^增强出版$|^附录$/,
  /^page\s+\d+(\s+of\s+\d+)?$/i,
];
const TITLE_JUNK_PATTERNS = [
  /redacted\s*for\s*privacy/i,
  /^untitled\b/i,
  /^title\s+of\s+(the\s+)?paper$/i,
  /^microsoft\s+word\b/i,
  /^classification\s*[:：]?\s*密\s*级/i,
  /^ＵＤＣ|^UDC[:：\s]/i,
  /^[A-Z]{2,}\d*[-–][A-Za-z0-9-]+(?:\s+\d+)?$/,
];
const TITLE_JOURNAL_RE = /^(international\s+(journal|communications?|review|conference)|journal\s+of\b|water\s+research|chemical\s+engineering\s+(research|science|journal|transactions|&\s*technology)|engineering\s+(failure\s+analysis|fracture\s+mechanics)|applied\s+(mathematical\s+modelling|thermal\s+engineering|sciences?)|expert\s+systems(\s+with\s+applications)?|energy\s+and\s+ai|petroleum\s+science|materials\s+chemistry\s+[abc]|renewable\s+and\s+sustainable\s+energy\s+reviews|process\s+safety\s+and\s+environmental\s+protection|computers?\s*&\s*chemical\s+engineering|computer\s+methods\s+in\s+applied\s+mechanics|thermal\s+science\s+and\s+engineering\s+progress|case\s+studies\s+in\s+thermal\s+engineering|annals\s+of\s+nuclear\s+energy|nuclear\s+engineering\s+and\s+design|review\s+of\s+scientific\s+instruments|化工学报|cisc?\s*journal|工业技术经济|中国电机工程学报|工程热物理学报|制冷学报|电子科技大学|西南交通大学|哈尔滨工程大学)/i;
const TITLE_JOURNAL_EXACT_RE = /^(energy|fuel|materials?|sensors?|processes|buildings?|energies|coatings?|applied\s+sciences|applied\s+energy|desalination|powder\s+technology|thermal\s+engineering|corrosion(?:\s+reviews)?|heat\s+transfer(?:\s+engineering)?|experimental\s+heat\s+transfer|water(?:\s+research)?|american\s+chemical\s+society|energy\s+reviews?|energy\s+generation,?\s+transport,?\s+storage,?\s+and\s+conversion)$/i;
const TITLE_LABELS_RE = /^(?:题\s*目|题\s*名|论文题目|论文题名|title|paper\s+title)\s*[:：]\s*/i;

function titleBaseText(raw) {
  let s = String(raw || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\u00ad/g, '')
    .replace(/[\uE000-\uF8FF]/g, '');
  try { s = s.normalize('NFKC'); } catch { /* keep original */ }
  s = s
    .replace(/[‐‑‒–—−]/g, (c) => (c === '–' || c === '−' ? '–' : '—'))
    .replace(/\s+/g, ' ')
    .trim();
  // 中文排版有时把每个字拆成一个文字块；只去掉汉字之间的多余空格。
  let prev;
  do { prev = s; s = s.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1'); } while (s !== prev);
  return s
    .replace(/\s+([,.;:!?%\])}])/g, '$1')
    .replace(/\s+([、，。；：！？）》】」』])/g, '$1')
    .replace(/([(\[{（《【「『])\s+/g, '$1')
    .replace(/\s*([–—])\s*/g, (m, d) => (d === '–' ? '–' : ' — '))
    .replace(/(?:\s*—)+/g, ' — ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleClean(raw) {
  let s = titleBaseText(String(raw || '').replace(/<\/?[^>]+>/g, ' '));
  s = s.replace(TITLE_LABELS_RE, '').trim();
  s = s
    .replace(/([A-Za-z])\s*[—–]\s*(?=[A-Za-z])/g, '$1-')
    .replace(/([A-Za-z])\s+-\s+(?=[A-Za-z])/g, '$1-')
    .replace(/\bpac\s+kaging\b/gi, 'packaging');
  // 有些 PDF 把首字母做成大号首字下沉，合成一行后留下 “U NDERSTANDING”。
  if (/^[A-Z] [A-Z][A-Z\s,&:;–—-]{5,}$/.test(s) && !/^[AI] /.test(s)) s = s.replace(/^([A-Z]) /, '$1');
  s = s.replace(/\s*[-‐‑–—]\s*$/, '').replace(/[.;,]+$/, '').trim();
  return s;
}

function titleLooksLikeJournalOrHeader(s) {
  const t = titleBaseText(s);
  if (!t) return true;
  if (TITLE_JOURNAL_EXACT_RE.test(t)) return true;
  if (TITLE_JOURNAL_RE.test(t) && t.length <= 100) return true;
  // 单栏页眉里的期刊全称通常没有句末标点且带卷期/出版信息
  if (/\b(vol\.?|volume|issue|no\.?)\s*\d+/i.test(t) && /\b(20\d{2}|19\d{2})\b/.test(t)) return true;
  if (/\b(journal|transactions|proceedings|letters)\b/i.test(t) && /\b(of|on|in)\b/i.test(t) && t.length <= 90) return true;
  return false;
}

/** 是否为题名区里不应混进来的元件（刊名、作者单位、收稿声明、页码等）。 */
function titleNoiseLine(rawText) {
  const t = titleBaseText(rawText);
  if (!t) return 'empty';
  if (TITLE_JUNK_LINE.some((re) => re.test(t))) return 'junk';
  if (TITLE_JUNK_PATTERNS.some((re) => re.test(t))) return 'junk';
  if (titleLooksLikeJournalOrHeader(t)) return 'journal';
  const compact = t.replace(/\s+/g, '');
  if (/^[\d\s.,;:()\[\]+\-–—_/]+$/.test(t)) return 'number';
  if (/^[\u3400-\u9fff\s]{3,22}(大学|学院|研究所|研究院|研究生院)$/.test(t)) return 'institution';
  if (/^(master'?s?|doctoral|bachelor'?s?|graduate)\s+(thesis|dissertation)/i.test(t)) return 'degree';
  if (/^(硕士学位论文|博士学位论文|研究生学位论文|本科毕业论文|毕业论文|学位论文)$/.test(compact)) return 'degree';
  if (/^(学位申请人|学科专业|指导教师|指导老师|答辩日期|申请学位级别|论文主审人|研究方向|姓名|学号|专业|导师|作者|作者姓名|姓名[:：]|作者[:：])/.test(t)) return 'author';
  if (/^(硕士学位|博士|工学硕士|工学博士|管理学博士|理学博士|专业学位)/.test(t)) return 'degree';
  if (/^(硕士|博士)?研究生\s*[:：]|^(学科\s*[、,，]?\s*专业|指导教师|导师|姓名|学号)\s*[:：]?/.test(t)) return 'author';
  if (/^[A-Za-z]\)\s/.test(t)) return 'junk';
  // 不在版式行上猜测作者：旧规则会把 “Energy and … / Comparative … and …” 等正常英文题名误杀。
  if (/@/.test(t) || /(?:\b(?:Corresponding|Correspondence|E-?mail)\b)/i.test(t)) return 'author';
  if (t.length > 240) return 'long';
  return null;
}

function metaTitleUsable(raw) {
  let t = titleBaseText(String(raw || '').replace(/<\/?[^>]+>/g, ' '));
  // 部分期刊把题名同时写进 Info 和 XMP，getMetadata 会合成两份；去掉整段重复。
  for (let i = 0; i < 3; i += 1) {
    const n = t.length;
    let halved = false;
    for (let h = Math.floor(n / 2); h >= 20; h -= 1) {
      const a = t.slice(0, h).trim();
      const b = t.slice(h).trim();
      if (a && a === b) { t = a; halved = true; break; }
    }
    if (!halved) break;
  }
  // 元数据里常见的排印连字符（Data — Driven / multi - strategy）归一成普通连字符。
  t = t
    .replace(/([A-Za-z])\s*[—–]\s*(?=[A-Z][a-z])/g, '$1-')
    .replace(/([A-Za-z])\s+-\s+(?=[A-Z])/g, '$1-')
    .replace(/^microsoft\s+word\s*[-–—]\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[.;,]+$/, '')
    .trim();
  if (!t || t.length < 6 || t.length > 300) return null;
  if (TITLE_JUNK_PATTERNS.some((re) => re.test(t))) return null;
  if (TITLE_JOURNAL_EXACT_RE.test(t)) return null;
  if (TITLE_JOURNAL_RE.test(t) && t.length <= 100) return null;
  if (/^(分类号|密级|中图分类号|UDC|PII\s*:|ISSN|E-ISSN|DOI\s*:|Received|Accepted|Published|Revised|Reviewers?)/i.test(t) && t.length < 80 && !/[A-Za-z]{4,}\s+[A-Za-z]{4,}/.test(t)) return null;
  if (/^分类号\s*[:：]|^中图分类号\s*[:：]|^密\s*级\s*[:：]/.test(t) && t.length < 80) return null;
  if (/^(proceedings|abstract|contents?)\s+of\b/i.test(t) || /\d+\.\.\d+\s*$/.test(t) || /^[a-z]{2,}-\d{4,}/i.test(t) || /^acs_|^PII\b/i.test(t)) return null;
  if (/open access proceedings|journal of physics:\s*conference series/i.test(t)) return null;
  if (/^(corrosion|energy|heat transfer|water|fuel|materials|applied sciences|sensors)\s+reviews?$/i.test(t)) return null;
  if (/…|\.\.\./.test(t) && t.length < 120) return null;
  if (/\b(journal|transactions|proceedings|letters)\b/i.test(t) && /\b(of|on|in)\b/i.test(t) && t.length <= 90) return null;
  if (/^(untitled|no\s+title|title|unknown|manuscript|document\s*\d*|paper\s*\d*|article\s*\d*|main|download|\d+|[A-Z]{1,3})$/i.test(t)) return null;
  if (/\.(docx?|dvi|tex|indd)$/i.test(t) || /^[a-z]:\\/i.test(t)) return null;
  if (/^(10\.\d{4,9}|doi:|https?:|www\.)/i.test(t)) return null;
  const words = t.split(/\s+/).filter(Boolean);
  const cjk = (t.match(/[\u3400-\u9fff]/g) || []).length;
  if (words.length < 2 && cjk < 6) return null;
  if (!/[a-zA-Z\u3400-\u9fff]{3}/.test(t)) return null;
  if (/^[\d\s.,;:()\[\]+\-–—_/]+$/.test(t)) return null;
  return t;
}

function rowsFromPdfItems(items) {
  const parts = [];
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it.str !== 'string') continue;
    const s = it.str.replace(/[\uE000-\uF8FF]/g, '').replace(/\u00a0/g, ' ').trim();
    if (!s) continue;
    const tr = Array.isArray(it.transform) ? it.transform : [];
    const size = Math.abs(Number(tr[3]) || Number(it.height) || 0);
    if (!(size >= 2.5)) continue;
    parts.push({ s, x: Number(tr[4]) || 0, y: Number(tr[5]) || 0, size, w: Number(it.width) || 0 });
  }
  parts.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const p of parts) {
    let row = rows.find((r) => Math.abs(r.y - p.y) <= Math.max(1.4, Math.min(2.6, p.size * 0.2)));
    if (!row) {
      row = { y: p.y, items: [] };
      rows.push(row);
    }
    row.items.push(p);
  }
  rows.sort((a, b) => b.y - a.y);
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    const text = titleBaseText(row.items.map((p) => p.s).join(' '));
    let total = 0;
    let weighted = 0;
    for (const p of row.items) {
      const n = Math.max(1, p.s.replace(/\s/g, '').length);
      total += n;
      weighted += n * p.size;
    }
    row.text = text;
    row.size = total ? weighted / total : row.items[0].size;
  }
  return rows.filter((r) => r.text);
}

function blocksFromRows(rows) {
  const blocks = [];
  // 上标符号（如题名末尾的 *, †, T）常被 PDF 单独排成一个 8pt 小行，不能让它把题名块截断。
  const markers = rows.filter((r) => r.text.length <= 2 && r.size < 10);
  for (const row of rows) {
    if (markers.includes(row)) continue;
    const last = blocks[blocks.length - 1];
    const contiguous = last
      && Math.abs(last.size - row.size) <= Math.max(0.25, Math.min(last.size, row.size) * 0.025)
      && (last.lastY - row.y) <= Math.max(12, Math.max(last.size, row.size) * 1.9);
    if (contiguous) {
      last.rows.push(row);
      last.lastY = row.y;
      last.size = last.rows.reduce((a, r) => a + r.size, 0) / last.rows.length;
    } else {
      blocks.push({ rows: [row], size: row.size, firstY: row.y, lastY: row.y });
    }
  }
  return blocks;
}

function joinTitleRows(rows) {
  let out = '';
  for (const row of rows) {
    let s = row.text.trim();
    if (!s) continue;
    if (!out) out = s;
    else if (/[A-Za-z]-$/.test(out)) out = out + s;
    else if (/[A-Za-z]\s+-\s*$/.test(out)) out = out.replace(/\s+-\s*$/, '-') + s;
    else out += ' ' + s.replace(/^[-–—]\s*/, (m) => m).trim();
  }
  return titleClean(out);
}

function titleBlockTextUsable(text) {
  const t = titleClean(text);
  if (!t || t.length < 6 || t.length > 280) return false;
  if (TITLE_JUNK_PATTERNS.some((re) => re.test(t))) return false;
  if (/^[\d\s.,;:()\[\]+\-–—_/]+$/.test(t)) return false;
  const cjk = (t.match(/[\u3400-\u9fff]/g) || []).length;
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length < 2 && cjk < 6) return false;
  if (!/[A-Za-z\u3400-\u9fff]{3}/.test(t)) return false;
  // 明显是正文句子的行（含句号/分号、英文整句、OCR 粘连的两个小写词碎片）
  if (/[。；;]/.test(t)) return false;
  if (words.length > 16 && /[.;]$/.test(t)) return false;
  if (/^[a-z][a-z'’-]*\s+[a-z][a-z'’-]*\s*$/.test(t) && t.length < 40) return false;
  if (/^(this|these|the|in this|we |our |their |such |for |with |however|although)\b/i.test(t) && words.length > 10) return false;
  if (/^(et al\b|figure|fig\.|table|scheme|appendix|references|acknowledg|nomenclature|chapter\s+\d)/i.test(t)) return false;
  return true;
}

function similarTitle(a, b) {
  const norm = (s) => titleBaseText(s).toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').split(/\s+/).filter((w) => w.length > 1);
  const A = new Set(norm(a));
  const B = new Set(norm(b));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit += 1;
  return hit / Math.min(A.size, B.size);
}

/**
 * 从 PDF 首页的字体版式 + 文档元数据里识别题名，返回
 * { title, source: 'layout'|'metadata'|'text'|null, confidence: 'high'|'medium'|'low', metadata, candidates }。
 * 优先用清理后的 XMP/Info 题名（真实库中比版式可靠得多）；元数据缺失或明显是脏值时，
 * 再从首页字体版式识别。不联网、不调用 LLM。
 */
export async function extractPaperTitle(file, { text = '' } = {}) {
  const out = { title: null, source: null, confidence: 'low', metadata: null, candidates: [] };
  let metaTitle = null;
  try {
    const pdfjs = await loadPdfjs();
    if (pdfjs) {
      let loadingTask = null;
      try {
        const data = new Uint8Array(readFileSync(file));
        loadingTask = pdfjs.getDocument({
          data, isEvalSupported: false, disableFontFace: true, useSystemFonts: true,
          cMapUrl: pdfAssetDir('cmaps'), cMapPacked: true, standardFontDataUrl: pdfAssetDir('standard_fonts'),
        });
        const doc = await loadingTask.promise;
        try {
          const meta = await doc.getMetadata();
          const xmp = meta?.metadata?.get?.('dc:title');
          const rawMeta = Array.isArray(xmp) ? xmp.join(' ') : (xmp && typeof xmp === 'object' && typeof xmp.get === 'function' ? xmp.get('x') : xmp) || meta?.info?.Title || '';
          out.metadataRaw = typeof rawMeta === 'string' ? rawMeta.trim() : '';
          // 有些会议 PDF 不写出版年份到正文/DOI，只留下创建日期；记录原始值供元数据补齐兜底（不用于新题名判断）。
          const rawCreated = meta?.info?.CreationDate
            || (meta?.metadata?.get?.('xmp:CreateDate'))
            || '';
          out.createdAt = typeof rawCreated === 'string' ? rawCreated.trim() : (rawCreated ? String(rawCreated) : '');
          metaTitle = metaTitleUsable(out.metadataRaw);
          out.metadata = metaTitle;
        } catch { /* 元数据读取失败不影响版式识别 */ }
        if (metaTitle) {
          out.title = metaTitle;
          out.source = 'metadata';
          out.confidence = 'high';
          return out;
        }

        const analyzePage = async (pageNumber) => {
          const page = await doc.getPage(pageNumber);
          const content = await page.getTextContent();
          const rows = rowsFromPdfItems(content.items);
          try { page.cleanup(); } catch { /* ignore */ }
          // 学位论文声明/数据集等前置页不是题名页，继续往后找真正的封面或摘要页。
          const head = rows.slice(0, 4).map((r) => r.text).join(' ');
          if (rows.length >= 3 && /(?:学位论文(?:原创性声明|使用授权声明|数据集)|独创性声明)/.test(head)) {
            return { rows, candidates: [] };
          }

          // 正文基准字号：取字数贡献大的行，避免拿标题自己的字号当基准。
          // 稀疏的学位论文封面/扉页没有 >=18 字的行，退一步用 >=12 字的行估计基准字号。
          const collectSizes = (minLen) => {
            const out = [];
            for (const r of rows) {
              const n = r.text.replace(/\s/g, '').length;
              if (n >= minLen) for (let i = 0; i < Math.min(n, 120); i += 1) out.push(r.size);
            }
            return out.sort((a, b) => a - b);
          };
          let charSizes = collectSizes(18);
          if (!charSizes.length) charSizes = collectSizes(12);
          const bodySize = charSizes.length ? charSizes[Math.floor(charSizes.length * 0.5)] : 0;

          const blocks = blocksFromRows(rows);
          const candidates = [];
          for (let bi = 0; bi < blocks.length; bi += 1) {
            const b = blocks[bi];
            const noiseKinds = b.rows.map((r) => titleNoiseLine(r.text));
            const degreePage = noiseKinds.includes('degree');
            // 同一文字块里常混着“Research Article / 硕士学位论文 / 作者：…”与真正的题名：
            // 只剔除噪声行，保留其余行；不能因为一行噪声丢掉整块题名。
            let titleRows = b.rows.filter((r, i) => !noiseKinds[i] || TITLE_LABELS_RE.test(titleBaseText(r.text)));
            if (!titleRows.length) continue;
            const labelIndex = titleRows.findIndex((r) => TITLE_LABELS_RE.test(titleBaseText(r.text)));
            if (labelIndex > 0) titleRows = titleRows.slice(labelIndex);
            const candidate = joinTitleRows(titleRows);
            if (!titleBlockTextUsable(candidate)) continue;
            const words = candidate.split(/\s+/).length;
            const cjk = (candidate.match(/[\u3400-\u9fff]/g) || []).length;
            if (words < 2 && cjk < 6) continue;
            const labeled = labelIndex >= 0;
            const ratio = bodySize > 0 ? b.size / bodySize : 0;
            const overlapMeta = metaTitle ? similarTitle(candidate, metaTitle) : 0;
            const high = labeled || degreePage || ratio >= 1.18 || overlapMeta >= 0.7;
            const medium = ratio >= 1.06 || (titleRows.length >= 2 && b.size >= 11) || /\b(title|review|analysis|study|model|method|heat|energy|fault|corrosion|prediction|learning|networks?)\b/i.test(candidate);
            const lastRow = titleRows[titleRows.length - 1];
            candidates.push({ text: candidate, size: b.size, y: titleRows[0].y, lastY: lastRow.y, high, medium, ratio, overlapMeta, labeled, blockIndex: bi });
          }
          return { rows, candidates };
        };

        const choose = (res) => {
          if (!res.candidates.length) return null;
          const sorted = [...res.candidates].sort((a, b) => b.size - a.size || b.overlapMeta - a.overlapMeta || b.y - a.y);
          return sorted.find((c) => c.high) || sorted.find((c) => c.medium) || null;
        };

        const first = await analyzePage(1);
        let picked = first;
        let best = choose(first);
        // 出版商封面页（如 RSC Accepted Manuscript）真正的题名在下一页；
        // 扫描封面/学位论文前置页的题名可能在更后面（实测有第 7 页摘要页才出现）。
        if (doc.numPages > 1 && (!best || !best.high)) {
          const tryPage2Only = first.rows.length >= 5 && best;
          const lastPage = tryPage2Only ? 2 : Math.min(doc.numPages, 8);
          for (let pn = 2; pn <= lastPage; pn += 1) {
            try {
              const next = await analyzePage(pn);
              const nb = choose(next);
              if (nb && (nb.high || !best)) { picked = next; best = nb; }
              first.candidates.push(...next.candidates);
              if (best && best.high) break;
            } catch { /* try next page */ }
          }
        }
        out.candidates = first.candidates.map(({ text: candidate, size, y, ratio, labeled }) => ({ text: candidate, size: Math.round(size * 10) / 10, y: Math.round(y * 10) / 10, ratio: Math.round(ratio * 100) / 100, labeled }));
        if (best) {
          let title = best.text;
          // 换行题名偶尔因行距较宽被拆成多块；有的续行只是一个单词（如 exchangers），
          // 单行块会被题名候选过滤掉，所以这里直接看原始行而不是候选列表。
          // 只接紧随主块之后、同字号、同文种、语法上明显未结束的行；遇到作者行（字号不同）立刻停止。
          {
            const following = picked.rows
              .filter((r) => r.y < best.lastY - 1)
              .slice()
              .sort((a, b) => b.y - a.y);
            let lastY = best.lastY;
            let joined = title;
            for (const row of following) {
              const nextText = String(row.text || '').trim();
              const sameSize = Math.abs(row.size - best.size) <= Math.max(0.25, Math.min(row.size, best.size) * 0.025);
              const gap = lastY - row.y;
              const sameScript = /^[\u3400-\u9fff]/.test(nextText) === /^[\u3400-\u9fff]/.test(best.text);
              const continues = /^[a-z]/.test(nextText)
                || /[、,，:：\-–—/&]$/.test(joined)
                || (/\b(?:of|for|and|the|in|on|with|by|from|to|a|an)$/i.test(joined));
              if (!sameSize || row.size < best.size * 0.97) break;
              if (!(sameScript && gap >= 0 && gap <= Math.max(32, best.size * 2.4) && continues && !titleNoiseLine(nextText))) break;
              joined = titleClean(joined + ' ' + nextText);
              lastY = row.lastY || row.y;
            }
            if (joined !== title) title = joined;
          }
          // 换行题名偶尔因两行字号略有差异被分成两个块（如中文主标题+续行）。只把紧邻、同文种、高可信的前一块接回来。
          const bestIdx = picked.candidates.indexOf(best);
          const prev = bestIdx > 0 ? picked.candidates[bestIdx - 1] : null;
          if (prev && prev.high && best.high && prev.blockIndex < best.blockIndex) {
            const minSize = Math.min(prev.size, best.size);
            const maxSize = Math.max(prev.size, best.size);
            const gap = prev.lastY - best.y;
            const prevCjk = /^[\u3400-\u9fff]/.test(prev.text);
            const bestCjk = /^[\u3400-\u9fff]/.test(best.text);
            const continues = /[、,，:：\-–—/&]$/.test(prev.text) || /^[a-z]/.test(best.text) || prevCjk;
            if (prevCjk === bestCjk && maxSize / Math.max(0.1, minSize) <= 1.25 && gap >= 0 && gap <= Math.max(24, maxSize * 1.6) && continues) {
              const sep = prevCjk || /\u3400-\u9fff/.test(prev.text.slice(-1)) ? '' : ' ';
              title = titleClean(prev.text + sep + title);
            }
          }
          // 主标题后的副标题（字号略小、紧随其下），只接受明显副标题或足够长的中文副标题，避免拼上作者行。
          if (!best.labeled) {
            const nextRow = picked.rows.find((r) => r.y < best.lastY - 1);
            if (nextRow && nextRow.size >= best.size * 0.5 && nextRow.size < best.size * 0.98) {
              const gap = best.lastY - nextRow.y;
              if (gap <= Math.max(18, best.size * 1.55) && !titleNoiseLine(nextRow.text)) {
                const sub = joinTitleRows([nextRow]);
                const subCjk = (sub.match(/[\u3400-\u9fff]/g) || []).length;
                const looksSub = /^[—–-]|^\s*基于|^\s*Learning\b|^:/.test(nextRow.text) || /—/.test(nextRow.text);
                const authorish = /,| and |&|大学|学院|研究所|导师|author|email/i.test(sub) || /@/.test(sub);
                const sameScript = /^[\u3400-\u9fff]|^[—–-]/.test(sub) === /^[\u3400-\u9fff]|^[—–-]/.test(title);
                if (titleBlockTextUsable(sub) && !authorish && sameScript && (looksSub || subCjk >= 8)) {
                  if (/^[—–-]/.test(sub)) title = title + ' ' + sub.replace(/^[—–-]+\s*/, '— ');
                  else if (/^[\u3400-\u9fff]/.test(title) && /^[\u3400-\u9fff]/.test(sub)) title = title.replace(/[:：]\s*$/, '') + '：' + sub;
                  else title = title.replace(/[:：]\s*$/, '') + ': ' + sub;
                }
              }
            }
          }
          out.title = titleClean(title);
          out.source = 'layout';
          out.confidence = best.high ? 'high' : 'medium';
          return out;
        }
      } finally {
        if (loadingTask) { try { await loadingTask.destroy(); } catch { /* ignore */ } }
      }
    }
  } catch { /* 版式不可读时回退元数据/纯文本 */ }

  if (metaTitle) {
    out.title = metaTitle;
    out.source = 'metadata';
    out.confidence = 'medium';
    return out;
  }
  const fallback = titleClean(titleFromText(text) || '');
  if (fallback && titleBlockTextUsable(fallback)) {
    out.title = fallback;
    out.source = 'text';
    out.confidence = 'low';
    return out;
  }
  return out;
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
