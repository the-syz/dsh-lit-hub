// dsh-lit-hub — 本地全文索引（P11）
//
// 和 metadata 检索（search.js）分层：
//   search.js    → 标题/作者/编号/DOI/标签/拼音，读 meta，毫秒级
//   fulltext.js  → 跨全库搜正文：抽取文本（缓存到 .hub/fulltext/text）→ 倒排索引（tokens.json）
//                  → 查询时先用倒排筛候选，再在候选篇正文里做短语匹配，给页码 + 片段。
//
// 首次建索引会逐篇抽取 PDF 文字层（扫描件无文字层会记为失败，不做 OCR）；之后只对
// 新增/变化（sha256 不同）的文献重抽，倒排从文本缓存重建（几秒）。
import { existsSync, readFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { hubDir, listTopicDirs, listPapers } from './library.js';
import { extractPages } from './parse.js';
import { writeAtomic } from './fsutil.js';
import { expandQuery, loadGlossary } from './glossary.js';

const DOCS_FILE = 'docs.json';
const TOKENS_FILE = 'tokens.json';
const STATUS_FILE = 'status.json';
const TEXT_DIR = 'text';
const MAX_PDF_PAGES = 500;
const CJK = /[\u3400-\u9fff]/;
const CJK_RUN = /[\u3400-\u9fff]+/g;
const MAX_SNIPPET = 140;

export function ftDir(root) {
  return join(hubDir(root), 'fulltext');
}

export function isFulltextBuilt(root) {
  return !!root && existsSync(join(ftDir(root), DOCS_FILE));
}

function docKey(topic, stem) {
  return createHash('sha1').update(topic + '/' + stem, 'utf8').digest('hex').slice(0, 16);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// ── 分词：中文按 bigram，英文/数字按整词 ────────────────────────────────────
export function tokensOfText(text) {
  const out = new Set();
  if (!text) return out;
  const lower = String(text).toLowerCase();
  // 英文/数字词（>=2）
  const words = lower.match(/[a-z0-9]{2,}/g);
  if (words) for (const w of words) out.add('w:' + w);
  // 中文 bigram（单个字的 run 不做索引，查询时走全表校验）
  const runs = lower.match(CJK_RUN);
  if (runs) {
    for (const run of runs) {
      if (run.length === 1) continue;
      for (let i = 0; i + 1 < run.length; i += 1) out.add('c:' + run.slice(i, i + 2));
    }
  }
  return out;
}

/** 查询短语 → RegExp（多词允许空白/连字符分隔，中文允许空白）。 */
export function queryRegex(term) {
  const segs = String(term || '').match(/[\u3400-\u9fff]+|[A-Za-z0-9]+/g);
  if (!segs || !segs.length) return null;
  let pat = '';
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const cjk = CJK.test(seg);
    if (i > 0) {
      const prevCjk = CJK.test(segs[i - 1]);
      pat += (cjk || prevCjk) ? '\\s*' : '[\\s\\-]+';
    }
    pat += cjk
      ? seg.split('').map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')
      : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  try {
    return new RegExp(pat, 'gi');
  } catch {
    return null;
  }
}

function requiredTokens(term) {
  const out = [];
  const lower = String(term || '').toLowerCase();
  for (const w of (lower.match(/[a-z0-9]{2,}/g) || [])) out.push('w:' + w);
  for (const run of (lower.match(CJK_RUN) || [])) {
    if (run.length < 2) continue;
    for (let i = 0; i + 1 < run.length; i += 1) out.push('c:' + run.slice(i, i + 2));
  }
  return out;
}

// ── 文本来源 ──────────────────────────────────────────────────────────────────
function readExistingText(dir, stem) {
  // 1) 伴读/转录缓存的 <stem>.txt（+ .pages.json 页码偏移）
  const txt = join(dir, stem + '.txt');
  if (existsSync(txt)) {
    try {
      const text = readFileSync(txt, 'utf8');
      let spans = [];
      try {
        const raw = JSON.parse(readFileSync(join(dir, stem + '.pages.json'), 'utf8'));
        if (raw && Array.isArray(raw.pages)) spans = raw.pages;
      } catch { /* 没有页码表：整篇算第 1 页 */ }
      if (text && text.trim()) return { text, spans, source: 'transcript', reason: null };
    } catch { /* fall through */ }
  }
  // 2) MinerU 富产物 <stem>.mineru.md（无页码）
  const md = join(dir, stem + '.mineru.md');
  if (existsSync(md)) {
    try {
      const text = readFileSync(md, 'utf8');
      if (text && text.trim()) return { text, spans: [], source: 'mineru', reason: null };
    } catch { /* fall through */ }
  }
  return null;
}

async function extractDoc(root, topic, paper) {
  const dir = join(root, topic);
  const stem = paper.name.replace(/\.pdf$/i, '');
  const cached = readExistingText(dir, stem);
  if (cached) return cached;
  const pdf = join(dir, paper.name);
  const r = await extractPages(pdf, MAX_PDF_PAGES);
  if (!r.pages || !r.pages.length) {
    return { text: '', spans: [], source: 'pdf', reason: r.reason || 'no-text' };
  }
  let text = '';
  const spans = [];
  for (let i = 0; i < r.pages.length; i += 1) {
    const t = r.pages[i];
    if (!t) continue;
    if (text) text += '\n\n';
    const start = text.length;
    text += t;
    spans.push({ page: i + 1, start, end: text.length });
  }
  return { text, spans, source: 'pdf', reason: null };
}

// ── 构建 ──────────────────────────────────────────────────────────────────────
const building = new Set();

export function isFulltextBuilding(root) {
  return building.has(root);
}

/** 启动时/改库后：只在索引已建过时做增量更新，未建不主动抽全文。 */
export function refreshFulltextIfBuilt(root) {
  if (!root || !isFulltextBuilt(root) || building.has(root)) return;
  buildFulltextIndex(root).catch(() => {});
}

export async function buildFulltextIndex(root, options = {}) {
  if (!root) throw new Error('没有文献库');
  if (building.has(root)) return fulltextStatus(root);
  building.add(root);
  const started = Date.now();
  const dir = ftDir(root);
  const textDir = join(dir, TEXT_DIR);
  mkdirSync(textDir, { recursive: true });
  const old = readJson(join(dir, DOCS_FILE), null);
  const oldByKey = new Map(((old && old.docs) || []).map((d) => [d.key, d]));

  const papers = [];
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) papers.push({ topic, ...p });
  }
  const total = papers.length;
  let done = 0;
  let reused = 0;
  let extracted = 0;
  const failed = [];

  const writeStatus = () => {
    try {
      writeAtomic(join(dir, STATUS_FILE), JSON.stringify({
        building: true,
        started_at: new Date(started).toISOString(),
        done,
        total,
        failed: failed.slice(0, 20),
        failedCount: failed.length,
      }));
    } catch { /* status is best-effort */ }
  };
  writeStatus();

  const results = new Array(total);
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const i = cursor;
      cursor += 1;
      if (i >= total) return;
      const p = papers[i];
      const stem = p.name.replace(/\.pdf$/i, '');
      const key = docKey(p.topic, stem);
      const textFile = join(textDir, key + '.json');
      let sha = null;
      try {
        sha = createHash('sha256').update(readFileSync(join(root, p.topic, p.name))).digest('hex');
      } catch { /* 读不到算失败 */ }
      const prev = oldByKey.get(key);
      let entry = null;
      if (!options.force && prev && sha && prev.sha256 === sha && existsSync(textFile)) {
        entry = readJson(textFile, null);
        if (entry) reused += 1;
      }
      if (!entry) {
        try {
          const ex = await extractDoc(root, p.topic, p);
          entry = { text: ex.text || '', spans: ex.spans || [], source: ex.source || 'pdf', reason: ex.reason || null };
          writeAtomic(textFile, JSON.stringify(entry));
          extracted += 1;
        } catch (err) {
          entry = { text: '', spans: [], source: 'failed', reason: String((err && err.message) || err) };
        }
      }
      const text = entry.text || '';
      const ok = !!text.trim();
      if (!ok) failed.push({ topic: p.topic, name: p.name, reason: entry.reason || 'no-text' });
      results[i] = {
        key,
        topic: p.topic,
        name: p.name,
        stem,
        no: p.no === null || p.no === undefined ? null : String(p.no),
        title: p.title || stem,
        sha256: sha || '',
        pages: (entry.spans || []).length,
        chars: text.length,
        source: entry.source || '',
        failed: !ok,
        _text: text,
      };
      done += 1;
      if (done % 2 === 0 || done === total) writeStatus();
    }
  };

  try {
    const n = Math.min(3, Math.max(1, total));
    await Promise.all(Array.from({ length: n }, () => worker()));

    // 倒排：token → 文档下标数组
    const postings = new Map();
    let totalChars = 0;
    const docs = [];
    for (let idx = 0; idx < results.length; idx += 1) {
      const r = results[idx];
      if (!r) continue;
      const text = r._text || '';
      totalChars += text.length;
      delete r._text;
      const di = docs.push(r) - 1;
      const seen = tokensOfText(text);
      for (const tok of seen) {
        let arr = postings.get(tok);
        if (!arr) {
          arr = [];
          postings.set(tok, arr);
        }
        arr.push(di);
      }
    }
    const tokenObj = Object.create(null);
    for (const [k, v] of postings) tokenObj[k] = v;

    writeAtomic(join(dir, DOCS_FILE), JSON.stringify({ v: 1, built_at: new Date().toISOString(), docs }));
    writeAtomic(join(dir, TOKENS_FILE), JSON.stringify(tokenObj));

    const status = {
      building: false,
      built_at: new Date().toISOString(),
      done: docs.length,
      total,
      docs: docs.length,
      chars: totalChars,
      tokens: postings.size,
      extracted,
      reused,
      failed: failed.slice(0, 20),
      failedCount: failed.length,
      took_ms: Date.now() - started,
    };
    writeAtomic(join(dir, STATUS_FILE), JSON.stringify(status));
    memoryCache.delete(root);
    return status;
  } finally {
    building.delete(root);
  }
}

// ── 状态 ─────────────────────────────────────────────────────────────────────
export function fulltextStatus(root) {
  if (!root) return { built: false, building: false, docs: 0, total: 0, done: 0, chars: 0, tokens: 0 };
  const dir = ftDir(root);
  const st = readJson(join(dir, STATUS_FILE), null) || {};
  const docs = readJson(join(dir, DOCS_FILE), null);
  const list = docs && Array.isArray(docs.docs) ? docs.docs : [];
  return {
    built: list.length > 0,
    building: building.has(root),
    docs: list.length,
    total: st.total ?? list.length,
    done: building.has(root) ? (st.done ?? 0) : list.length,
    chars: st.chars ?? 0,
    tokens: st.tokens ?? 0,
    built_at: (docs && docs.built_at) || st.built_at || null,
    failedCount: st.failedCount ?? 0,
    failed: (st.failed || []).slice(0, 10),
    took_ms: st.took_ms ?? null,
  };
}

// ── 读取与检索 ───────────────────────────────────────────────────────────────
const memoryCache = new Map(); // root → { stamp, docs, tokens, texts: Map }

function loadIndex(root) {
  const dir = ftDir(root);
  let stamp = null;
  try {
    stamp = statSync(join(dir, DOCS_FILE)).mtimeMs + ':' + statSync(join(dir, TOKENS_FILE)).mtimeMs;
  } catch {
    return null;
  }
  const hit = memoryCache.get(root);
  if (hit && hit.stamp === stamp) return hit;
  let docs = null;
  let tokens = null;
  try {
    docs = JSON.parse(readFileSync(join(dir, DOCS_FILE), 'utf8')).docs || [];
    tokens = JSON.parse(readFileSync(join(dir, TOKENS_FILE), 'utf8')) || {};
  } catch {
    return null;
  }
  const entry = { stamp, docs, tokens, texts: new Map(), dir };
  memoryCache.set(root, entry);
  return entry;
}

function loadDocText(index, doc) {
  const hit = index.texts.get(doc.key);
  if (hit) return hit;
  const data = readJson(join(index.dir, TEXT_DIR, doc.key + '.json'), null);
  if (!data) return null;
  index.texts.set(doc.key, data);
  return data;
}

function pageAt(spans, offset) {
  if (!spans || !spans.length) return 1;
  let lo = 0;
  let hi = spans.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid].start <= offset) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return spans[ans] && spans[ans].page ? spans[ans].page : 1;
}

function makeSnippet(text, index, matchLen) {
  const radius = 55;
  let s = Math.max(0, index - radius);
  let e = Math.min(text.length, index + matchLen + radius);
  // 尽量不截断英文单词
  while (s > 0 && /[A-Za-z0-9]/.test(text[s - 1]) && /[A-Za-z0-9]/.test(text[s])) s -= 1;
  while (e < text.length && /[A-Za-z0-9]/.test(text[e - 1]) && /[A-Za-z0-9]/.test(text[e])) e += 1;
  let out = text.slice(s, e).replace(/\s+/g, ' ').trim();
  if (s > 0) out = '…' + out;
  if (e < text.length) out += '…';
  return out.slice(0, MAX_SNIPPET + 2);
}

/**
 * 跨库全文检索。
 * @returns {{built:boolean, total:number, items:Array, query:string, took:number, built_at:string|null}}
 */
export function searchFulltext(root, options = {}) {
  const started = Date.now();
  const limit = Math.max(1, Math.min(50, Number(options.limit) || 10));
  const q = typeof options.q === 'string' ? options.q.trim() : '';
  if (!q) {
    return { built: isFulltextBuilt(root), total: 0, items: [], query: '', took: Date.now() - started, built_at: null };
  }
  const index = loadIndex(root);
  if (!index || !index.docs.length) {
    return { built: false, total: 0, items: [], query: q, took: Date.now() - started, built_at: null };
  }
  const glossary = loadGlossary(root);
  const termGroups = [];
  for (const tg of expandQuery(q, glossary).slice(0, 8)) {
    const alts = tg.alts
      .map((alt) => ({ text: alt, re: queryRegex(alt), tokens: requiredTokens(alt) }))
      .filter((a) => a.re);
    if (alts.length) termGroups.push({ term: tg.term, alts });
  }
  if (!termGroups.length) {
    return { built: true, total: 0, items: [], query: q, took: Date.now() - started, built_at: null };
  }

  // 候选：每个查询词在任意一个等价词下命中（union），不同查询词之间取交集
  const docsForTokens = (tokens) => {
    if (!tokens.length) return null; // 单字等没有倒排键：不约束候选
    let docs = null;
    for (const tok of tokens) {
      const arr = index.tokens[tok];
      if (!arr || !arr.length) return [];
      if (!docs) docs = arr.slice();
      else {
        const set = new Set(docs);
        docs = arr.filter((d) => set.has(d));
      }
      if (!docs.length) return [];
    }
    return docs;
  };
  let candidateSet = null; // null = 全部文档
  let impossible = false;
  for (const tg of termGroups) {
    const union = new Set();
    let allDocs = false;
    for (const alt of tg.alts) {
      const arr = docsForTokens(alt.tokens);
      if (arr === null) { allDocs = true; break; }
      for (const d of arr) union.add(d);
    }
    if (allDocs) continue;
    if (!union.size) { impossible = true; break; }
    if (!candidateSet) candidateSet = union;
    else {
      for (const d of [...candidateSet]) if (!union.has(d)) candidateSet.delete(d);
      if (!candidateSet.size) { impossible = true; break; }
    }
  }
  if (impossible) {
    return { built: true, total: 0, items: [], query: q, took: Date.now() - started, built_at: null };
  }
  const candidates = candidateSet ? [...candidateSet] : index.docs.map((_d, i) => i);

  const topicFilter = options.topic || null;
  const hits = [];
  for (const idx of candidates) {
    const doc = index.docs[idx];
    if (!doc || doc.failed || (topicFilter && doc.topic !== topicFilter)) continue;
    const data = loadDocText(index, doc);
    const text = data && data.text;
    if (!text) continue;
    let all = true;
    let score = 0;
    let firstHit = null;
    const matched = [];
    const perTerm = [];
    for (const tg of termGroups) {
      let countSum = 0;
      let hitAlt = null;
      const occ = []; // 该概念组在文中的出现位置（最多 20 个，用于找最紧凑的窗口）
      for (const alt of tg.alts) {
        alt.re.lastIndex = 0;
        let count = 0;
        for (;;) {
          const r = alt.re.exec(text);
          if (!r) break;
          count += 1;
          if (occ.length < 20) occ.push({ index: r.index, length: r[0].length, term: alt.text });
          if (r[0].length === 0) alt.re.lastIndex += 1;
          if (count >= 200) break;
        }
        if (!count) continue;
        if (!hitAlt) hitAlt = alt.text;
        countSum += count;
      }
      if (!occ.length) {
        all = false;
        break;
      }
      occ.sort((a, b) => a.index - b.index);
      perTerm.push(occ);
      matched.push(hitAlt || tg.term);
      score += 10 + Math.min(20, Math.log2(1 + countSum) * 4);
    }
    if (!all) continue;
    // 找覆盖所有概念组的最紧凑窗口（多概念查询时片段落在同一段话里）
    if (perTerm.length === 1) {
      firstHit = perTerm[0][0];
    } else {
      let bestSpan = null;
      // 以每个概念组的每个出现位置为左端，找包含所有组的最短区间
      for (let ti = 0; ti < perTerm.length; ti += 1) {
        for (const left of perTerm[ti]) {
          let minEnd = left.index + left.length;
          let ok = true;
          let start = { index: left.index, length: left.length };
          for (let tj = 0; tj < perTerm.length; tj += 1) {
            if (tj === ti) continue;
            let next = null;
            for (const o of perTerm[tj]) {
              if (o.index + o.length >= left.index) { next = o; break; }
            }
            if (!next) { ok = false; break; }
            const end = next.index + next.length;
            if (next.index < start.index) start = next;
            if (end > minEnd) minEnd = end;
          }
          if (!ok) continue;
          if (!bestSpan || minEnd - left.index < bestSpan.end - bestSpan.start) {
            bestSpan = { start: left.index, end: minEnd, hit: start };
          }
        }
      }
      firstHit = bestSpan ? bestSpan.hit : perTerm[0][0];
    }
    // 标题也命中的加分（原词或等价词）
    const title = (doc.title || '').toLowerCase();
    if (termGroups.some((tg) => tg.alts.some((a) => title.includes(String(a.text).toLowerCase())))) score += 8;
    const page = pageAt(data.spans || [], firstHit.index);
    const snippet = makeSnippet(text, firstHit.index, firstHit.length);
    hits.push({
      topic: doc.topic,
      name: doc.stem,
      fileName: doc.name,
      no: doc.no,
      title: doc.title,
      page,
      snippet,
      matchedTerms: matched,
      score: Math.round(score * 10) / 10,
    });
  }
  hits.sort((a, b) => b.score - a.score || String(a.no || '').localeCompare(String(b.no || '')));
  return {
    built: true,
    total: hits.length,
    items: hits.slice(0, limit),
    query: q,
    took: Date.now() - started,
    built_at: null,
  };
}

/** 测试/维护用：清掉内存缓存。 */
export function invalidateFulltext(root) {
  if (root) memoryCache.delete(root);
  else memoryCache.clear();
}

/** 给界面/工具的状态摘要（describe 用）。 */
export function fulltextBrief(root) {
  const st = fulltextStatus(root);
  return {
    built: st.built,
    building: st.building,
    docs: st.docs,
    total: st.total,
    done: st.done,
    failedCount: st.failedCount,
  };
}

export { docKey };
