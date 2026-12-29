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
import { extractLightPaper, isLightEnabled, getLightProgress } from './mineru-light.js';
import { docKey, isIndexGeneratedTranscriptMeta, publishIndexTranscript } from './transcript-cache.js';

export { docKey };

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
// 记录外部 sidecar（伴读/OCR 写出的 .txt 或 .mineru.md）的指纹：
// 索引成功后若伴读又生成了质量更好的 OCR 文本，下一次补齐/刷新能发现并改用它；
// 删除 sidecar 不影响已建索引（仍复用 .hub 缓存），避免把已有内容弄丢。
function sidecarSignature(dir, stem, kind) {
  const file = kind === 'md' ? '.mineru.md' : '.txt';
  try {
    const st = statSync(join(dir, stem + file));
    const text = readFileSync(join(dir, stem + file), 'utf8');
    if (!text || !text.trim()) return null;
    const sig = {
      kind: file.slice(1),
      size: st.size,
      mtimeMs: st.mtimeMs,
      sha1: createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 16),
    };
    if (kind !== 'md') {
      try {
        const pg = statSync(join(dir, stem + '.pages.json'));
        sig.pages = `${pg.size}:${pg.mtimeMs}`;
      } catch { /* 没有页码表 */ }
    }
    return sig;
  } catch {
    return null;
  }
}

function sameSidecar(a, b) {
  return JSON.stringify(a || null) === JSON.stringify(b || null);
}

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
      if (text && text.trim()) {
        // 全文索引自己按标准约定写出的 sidecar 不算外部 OCR 更新；
        // 正文被外部改写过（哈希不匹配）则照常按外部 transcript 读取。
        const meta = readJson(join(dir, stem + '.transcript.json'), null);
        if (!isIndexGeneratedTranscriptMeta(meta, text)) {
          // 轻量解析也会写同一套 .txt/.pages.json；旁边有它的元信息时标为 mineru-light 便于区分来源。
          const source = existsSync(join(dir, stem + '.mineru-light.json')) ? 'mineru-light' : 'transcript';
          return { text, spans, source, reason: null, sidecar: sidecarSignature(dir, stem, 'txt') };
        }
      }
    } catch { /* fall through */ }
  }
  // 2) MinerU 富产物 <stem>.mineru.md（无页码）
  const md = join(dir, stem + '.mineru.md');
  if (existsSync(md)) {
    try {
      const text = readFileSync(md, 'utf8');
      if (text && text.trim()) {
        return { text, spans: [], source: 'mineru', reason: null, sidecar: sidecarSignature(dir, stem, 'md') };
      }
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
  let r = null;
  let localFailure = null;
  try {
    r = await extractPages(pdf, MAX_PDF_PAGES);
  } catch (err) {
    localFailure = String((err && err.message) || err);
  }
  let text = '';
  const spans = [];
  if (r && r.pages && r.pages.length) {
    for (let i = 0; i < r.pages.length; i += 1) {
      const t = r.pages[i];
      if (!t) continue;
      if (text) text += '\n\n';
      const start = text.length;
      text += t;
      spans.push({ page: i + 1, start, end: text.length });
    }
  }
  if (text.trim()) {
    // 完整覆盖全部页面的本地 PDF 文字层，同时写成伴读标准缓存（.txt/.pages.json/.transcript.json）。
    // .minerU.md 等富产物不在这里动；失败、空文本、过短或只抽了部分页的内容绝不落盘。
    const totalPages = r && Number.isInteger(r.total) ? r.total : 0;
    const complete = !!(r && Array.isArray(r.pages) && totalPages > 0 && r.pages.length === totalPages);
    let sidecar = null;
    if (complete) {
      try {
        const published = publishIndexTranscript({
          txtPath: join(dir, stem + '.txt'),
          pagesPath: join(dir, stem + '.pages.json'),
          transcriptPath: join(dir, stem + '.transcript.json'),
        }, { text, spans, pageCount: totalPages });
        if (published) sidecar = sidecarSignature(dir, stem, 'txt');
      } catch { /* 写盘失败不阻断索引本身 */ }
    }
    return {
      text,
      spans,
      source: 'pdf',
      reason: null,
      sidecar,
      complete,
      pageCount: complete ? totalPages : null,
    };
  }
  // 本地抽不到文字（扫描件 / 加密 / 读不出）时，开着「MinerU 轻量解析」就自动转云端免费识别
  const localReason = localFailure || (r && r.reason) || 'no-text';
  if (isLightEnabled()) {
    try {
      const light = await extractLightPaper(root, topic, paper);
      if (light && light.text && light.text.trim()) {
        // 轻量 OCR 已把 sidecar 写到文献旁；记录其指纹，后续外部 OCR 更新时能感知。
        const fresh = readExistingText(dir, stem);
        return { text: light.text, spans: light.spans || [], source: 'mineru-light', reason: null, sidecar: fresh ? fresh.sidecar || null : null };
      }
      return { text: '', spans: [], source: 'pdf', reason: 'MinerU 轻量解析没有返回文字', sidecar: null };
    } catch (err) {
      return { text: '', spans: [], source: 'pdf', reason: String((err && err.message) || err) || localReason, sidecar: null };
    }
  }
  return { text, spans, source: 'pdf', reason: localReason, sidecar: null };
}

// ── 构建 ──────────────────────────────────────────────────────────────────────
const building = new Set();
const controls = new Map(); // root → { paused }

export function isFulltextBuilding(root) {
  return building.has(root);
}

export function isFulltextPaused(root) {
  const c = controls.get(root);
  return !!(c && c.paused);
}

/** 暂停/继续全文索引：只在构建进行中有意义，返回 null 表示当前没有构建任务。 */
export function setFulltextPaused(root, paused) {
  if (!root || !building.has(root)) return null;
  const c = controls.get(root) || { paused: false };
  c.paused = !!paused;
  controls.set(root, c);
  return c.paused;
}

/** 启动时/改库后：只在索引已建过时做增量更新，未建不主动抽全文。 */
export function refreshFulltextIfBuilt(root) {
  if (!root || !isFulltextBuilt(root) || building.has(root)) return;
  // 自动刷新不反复重试已知失败的扫描件（避免每次改库都重跑无文字层的 PDF）；
  // 用户点「补齐索引」时不带 retryFailed:false，会重试失败篇目（开启轻量解析后即可 OCR）。
  buildFulltextIndex(root, { retryFailed: false }).catch(() => {});
}

/**
 * 建立 / 补齐 / 重建全文索引。
 *   options.force === true       全量重建：每篇都重新抽取
 *   options.onlyKeys = Set<key>  只重抽指定文献，其余沿用旧结果
 *   默认（force 不为 true、无 onlyKeys）为「补齐 / 增量」：
 *     已成功且有缓存、PDF 未变化的文献直接复用（不重抽）；
 *     只有新增、内容变化、缺失或上次失败的文献进入本次抽取队列。
 *     options.retryFailed === false 时连带上次失败的也先跳过（自动刷新用）。
 * 进度（status.done / status.total）在构建期间只统计本次真正要处理的候选篇数，
 * 完成后 total 恢复为全库篇数，避免把「补齐 17 篇」误显示成重建 322 篇。
 */
export async function buildFulltextIndex(root, options = {}) {
  if (!root) throw new Error('没有文献库');
  if (building.has(root)) return fulltextStatus(root);
  building.add(root);
  controls.set(root, { paused: false });
  // 只重抽指定文献（设置里逐篇「重新解析」）：其它文献只复用旧缓存、不重新抽取。
  const onlyKeys = options.onlyKeys instanceof Set && options.onlyKeys.size ? options.onlyKeys : null;
  const force = options.force === true;
  const retryFailed = options.retryFailed !== false;
  const started = Date.now();
  const dir = ftDir(root);
  const textDir = join(dir, TEXT_DIR);
  mkdirSync(textDir, { recursive: true });
  const old = readJson(join(dir, DOCS_FILE), null);
  const oldByKey = new Map(((old && old.docs) || []).map((d) => [d.key, d]));
  const hadIndex = oldByKey.size > 0;
  const jobMode = onlyKeys ? 'retry' : (!hadIndex ? 'build' : (force ? 'rebuild' : 'fill'));

  const papers = [];
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) papers.push({ topic, ...p });
  }
  let done = 0;
  let reused = 0;
  let extracted = 0;
  const failed = [];
  const results = new Array(papers.length);
  const work = [];

  // 先分类：能直接复用的读缓存，只有候选进入 work 等待抽取。
  for (let i = 0; i < papers.length; i += 1) {
    const p = papers[i];
    const stem = p.name.replace(/\.pdf$/i, '');
    const key = docKey(p.topic, stem);
    const textFile = join(textDir, key + '.json');
    const prev = oldByKey.get(key);
    const selected = !!onlyKeys && onlyKeys.has(key);
    if (onlyKeys && !selected) {
      // 单篇重试：未点到的文献沿用旧结果（保持索引整体不变，不顺手重抽别篇）。
      if (prev) {
        const cached = readJson(textFile, null);
        const oldText = String((cached && cached.text) || '');
        results[i] = { ...prev, _text: oldText };
        if (oldText.trim() && !prev.failed) reused += 1;
        else failed.push({ topic: p.topic, name: p.name, reason: prev.reason || (cached && cached.reason) || 'no-text' });
      }
      continue;
    }
    let sha = null;
    try {
      sha = createHash('sha256').update(readFileSync(join(root, p.topic, p.name))).digest('hex');
    } catch { /* 读不到算失败 */ }
    // 只看文献旁已存在的 OCR/转录 sidecar（通常只有少数篇有，不存在时几乎零成本）。
    const sidecarNow = readExistingText(join(root, p.topic), stem);
    const curSidecar = sidecarNow ? sidecarNow.sidecar || null : null;
    const forceThis = force || selected;
    if (!forceThis && prev && sha && prev.sha256 === sha && existsSync(textFile)) {
      const cached = readJson(textFile, null);
      const oldText = String((cached && cached.text) || '');
      if (!prev.failed && oldText.trim()) {
        const hadSignature = !!prev.sidecar;
        const prevUsedSidecar = hadSignature || ['transcript', 'mineru', 'mineru-light'].includes(prev.source);
        const sidecarChanged = !!curSidecar && !sameSidecar(prev.sidecar || null, curSidecar);
        // 旧缓存没有 sidecar 字段但本来就是从 sidecar 建的：静默补记指纹，不重抽；
        // 原先从 PDF 文字层抽取、后来新出现/更新了 OCR sidecar：按新 OCR 重入索引。
        if (sidecarChanged && (hadSignature || !prevUsedSidecar)) {
          // 进入下面的 work 队列，从 sidecar 读取更新后的文字。
        } else {
          results[i] = { ...prev, _text: oldText, ...(sidecarChanged ? { sidecar: curSidecar } : {}) };
          reused += 1;
          continue;
        }
      }
      // 上次没抽到文字（扫描件 / 解析失败）：默认进入候选重试一次，
      // 这样刚做完 MinerU 识别的、或刚打开轻量解析的文献能被补进来。
      if (prev.failed) {
        // 伴读/外部 OCR 新写出了 sidecar：即使自动刷新不重试失败篇，也可以零网络成本直接收录。
        const sidecarChanged = !!curSidecar && !sameSidecar(prev.sidecar || null, curSidecar);
        if (!sidecarChanged && !retryFailed) {
          results[i] = { ...prev, _text: oldText };
          failed.push({ topic: p.topic, name: p.name, reason: prev.reason || (cached && cached.reason) || 'no-text' });
          continue;
        }
      }
    }
    work.push({ i, p, key, textFile, sha });
  }
  // 构建期间 total 只表示「本次要处理的篇数」，不再等于全库篇数。
  const total = work.length;

  const writeStatus = () => {
    try {
      writeAtomic(join(dir, STATUS_FILE), JSON.stringify({
        building: true,
        mode: jobMode,
        started_at: new Date(started).toISOString(),
        done,
        total,
        failed: failed.slice(0, 20),
        failedCount: failed.length,
      }));
    } catch { /* status is best-effort */ }
  };
  writeStatus();

  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const ctl = controls.get(root);
      if (ctl && ctl.paused) { await new Promise((r) => setTimeout(r, 200)); continue; }
      const w = cursor;
      cursor += 1;
      if (w >= work.length) return;
      const { i, p, key, textFile, sha } = work[w];
      const stem = p.name.replace(/\.pdf$/i, '');
      let entry;
      try {
        const ex = await extractDoc(root, p.topic, p);
        entry = { text: ex.text || '', spans: ex.spans || [], source: ex.source || 'pdf', reason: ex.reason || null, sidecar: ex.sidecar || null };
        if (typeof ex.complete === 'boolean') {
          entry.complete = ex.complete;
          if (Number.isInteger(ex.pageCount)) entry.pageCount = ex.pageCount;
        }
        writeAtomic(textFile, JSON.stringify(entry));
      } catch (err) {
        entry = { text: '', spans: [], source: 'failed', reason: String((err && err.message) || err), sidecar: null };
        try { writeAtomic(textFile, JSON.stringify(entry)); } catch { /* ignore */ }
      }
      extracted += 1;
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
        sidecar: entry.sidecar || null,
        ...(typeof entry.complete === 'boolean' ? { complete: entry.complete } : {}),
        ...(Number.isInteger(entry.pageCount) ? { pageCount: entry.pageCount } : {}),
        failed: !ok,
        reason: ok ? null : (entry.reason || 'no-text'),
        _text: text,
      };
      done += 1;
      if (done % 2 === 0 || done === total) writeStatus();
    }
  };

  try {
    const n = Math.min(3, Math.max(1, total));
    if (total > 0) await Promise.all(Array.from({ length: n }, () => worker()));

    // 倒排：token → 文档下标数组（复用篇直接读缓存文本，不再抽取）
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
      mode: jobMode,
      built_at: new Date().toISOString(),
      done: docs.length,
      total: papers.length || docs.length,
      candidates: total,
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
    controls.delete(root);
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
    paused: isFulltextPaused(root),
    mode: st.mode || null,
    docs: list.length,
    total: st.total ?? list.length,
    done: building.has(root) ? (st.done ?? 0) : list.length,
    chars: st.chars ?? 0,
    tokens: st.tokens ?? 0,
    built_at: (docs && docs.built_at) || st.built_at || null,
    failedCount: st.failedCount ?? 0,
    failed: (st.failed || []).slice(0, 10),
    took_ms: st.took_ms ?? null,
    lightEnabled: isLightEnabled(),
    light: getLightProgress(),
  };
}

/** 逐篇索引状态：key = `<topic>/<stem>` → { indexed, failed, reason, source, pages, chars }。没有记录即未建/未收录。 */
export function fulltextDocStates(root) {
  const out = new Map();
  if (!root) return out;
  const docs = readJson(join(ftDir(root), DOCS_FILE), null);
  for (const d of (docs && docs.docs) || []) {
    const key = d.topic + '/' + d.stem;
    const indexed = !d.failed && d.chars > 0;
    out.set(key, { indexed, failed: !!d.failed, reason: d.failed ? (d.reason || 'no-text') : null, source: d.source || '', pages: d.pages || 0, chars: d.chars || 0 });
  }
  return out;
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
