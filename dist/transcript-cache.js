// dsh-lit-hub — 全文索引与伴读共享的转录缓存约定。
//
// 标准 sidecar 由伴读（vendor/paper-reader/dist/transcribe.js）读写：
//   <stem>.txt            清洗后的正文（最后写入，作为可用提交标记）
//   <stem>.pages.json     { pageCount, pages: [{ page, start, end }] }
//   <stem>.transcript.json 来源与完整性元信息
//
// 全文索引成功抽取本地 PDF 文字层且覆盖全部页面时，也按这套约定落盘，
// 让阅读器、伴读检索和并排对话直接命中同一份缓存，不再重新抽 PDF 或重新 OCR。
// 本模块只用 fs / path / crypto，供 dist/fulltext.js 与内置阅读器共用。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeAtomic } from './fsutil.js';

export const INDEX_TRANSCRIPT_ORIGIN = 'dsh-lit-hub/fulltext';
export const MAX_TRANSCRIPT_PAGES = 500;
export const MIN_READER_TRANSCRIPT_BYTES = 1000;

export function sha256Text(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

export function docKey(topic, stem) {
  return createHash('sha1').update(topic + '/' + stem, 'utf8').digest('hex').slice(0, 16);
}

function samePath(a, b) {
  const x = resolve(a);
  const y = resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/** 校验并规范化页码区间；必须覆盖整篇正文（start 从 0 到 text.length），页号严格递增。 */
export function normalizeTranscriptSpans(spans, textLength, pageCount) {
  if (!Number.isInteger(textLength) || textLength <= 0) return null;
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_TRANSCRIPT_PAGES) return null;
  if (!Array.isArray(spans) || !spans.length) return null;
  const out = [];
  let lastPage = 0;
  for (const s of spans) {
    if (!s || !Number.isInteger(s.page) || s.page < 1 || s.page > pageCount) return null;
    if (s.page <= lastPage) return null;
    if (!Number.isInteger(s.start) || !Number.isInteger(s.end)) return null;
    if (s.start < 0 || s.end <= s.start || s.end > textLength) return null;
    if (!out.length && s.start !== 0) return null;
    if (out.length && s.start < out[out.length - 1].end) return null;
    out.push({ page: s.page, start: s.start, end: s.end });
    lastPage = s.page;
  }
  if (out[out.length - 1].end !== textLength) return null;
  return out;
}

/** 该 .transcript.json 是否是全文索引自己写出的、且正文未被外部改写的缓存。 */
export function isIndexGeneratedTranscriptMeta(meta, text) {
  if (!meta || typeof meta !== 'object' || meta.origin !== INDEX_TRANSCRIPT_ORIGIN || meta.producer !== 'pdfjs') return false;
  const t = meta.text;
  if (!t || typeof t.sha256 !== 'string') return false;
  if (typeof text !== 'string') return false;
  if (Buffer.byteLength(text, 'utf8') !== t.bytes) return false;
  return sha256Text(text) === t.sha256;
}

/**
 * 把全文索引抽到的本地 PDF 文字写成伴读标准缓存。
 * 只接受非空且超过伴读门槛、覆盖全部页面并通过页码区间校验的文本；否则不落盘。
 * 写盘顺序：pages.json → transcript.json → txt（txt 最后写入，作为提交标记）。
 */
export function publishIndexTranscript(ref, { text, spans, pageCount, createdAt } = {}) {
  if (!ref || typeof ref.txtPath !== 'string' || typeof ref.pagesPath !== 'string' || typeof ref.transcriptPath !== 'string') return null;
  if (typeof text !== 'string' || !text.trim()) return null;
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes <= MIN_READER_TRANSCRIPT_BYTES) return null;
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_TRANSCRIPT_PAGES) return null;
  const cleanSpans = normalizeTranscriptSpans(spans, text.length, pageCount);
  if (!cleanSpans) return null;
  const meta = {
    v: 1,
    producer: 'pdfjs',
    createdAt: createdAt || new Date().toISOString(),
    origin: INDEX_TRANSCRIPT_ORIGIN,
    text: { bytes, chars: text.length, pageCount, sha256: sha256Text(text) },
  };
  const pages = { pageCount, pages: cleanSpans };
  writeAtomic(ref.pagesPath, JSON.stringify(pages, null, 2));
  writeAtomic(ref.transcriptPath, JSON.stringify(meta, null, 2));
  writeAtomic(ref.txtPath, text);
  return { text, pages: cleanSpans, pageCount, meta };
}

/**
 * 阅读器在 sidecar 缺失时，从本库全文索引中找回可复用的完整本地 PDF 转录。
 * 必须同时满足：同一路径/篇目、PDF 哈希未变、索引来源是本地 pdf 文字层、
 * 非失败、正文非空且超过门槛、页码区间完整；旧缓存没有 complete 标志时由调用方
 * 再用 PDF 实际页数校验完整性（本函数返回 complete:false 表示“旧缓存，需核对”）。
 */
export function findIndexTranscriptForRef(ref) {
  try {
    if (!ref || !ref.dataDir || !ref.pdfPath || typeof ref.topic !== 'string' || typeof ref.name !== 'string') return null;
    const dataDir = resolve(ref.dataDir);
    const pdfPath = resolve(ref.pdfPath);
    const key = docKey(ref.topic, ref.name);
    const ftDir = join(dataDir, '.hub', 'fulltext');
    const docsRaw = JSON.parse(readFileSync(join(ftDir, 'docs.json'), 'utf8'));
    const docs = Array.isArray(docsRaw && docsRaw.docs) ? docsRaw.docs : [];
    const doc = docs.find((d) => d && d.key === key && d.topic === ref.topic && d.stem === ref.name);
    if (!doc || doc.failed || doc.reason || doc.source !== 'pdf') return null;
    if (typeof doc.name !== 'string' || typeof doc.sha256 !== 'string' || !doc.sha256) return null;
    // 兼容两种文献布局：专题目录下平铺 <topic>/<name>.pdf，以及论文目录 <topic>/<stem>/<name>.pdf。
    const flatPath = join(dataDir, doc.topic, doc.name);
    const folderStem = typeof doc.stem === 'string' && doc.stem ? doc.stem : doc.name.replace(/\.pdf$/i, '');
    const folderPath = join(dataDir, doc.topic, folderStem, doc.name);
    if (!samePath(flatPath, pdfPath) && !samePath(folderPath, pdfPath)) return null;
    if (!existsSync(pdfPath) || !statSync(pdfPath).isFile()) return null;
    const currentSha = createHash('sha256').update(readFileSync(pdfPath)).digest('hex');
    if (currentSha !== doc.sha256) return null;
    const entry = JSON.parse(readFileSync(join(ftDir, 'text', key + '.json'), 'utf8'));
    if (!entry || entry.source !== 'pdf' || entry.reason || typeof entry.text !== 'string') return null;
    const text = entry.text;
    if (!text.trim() || Buffer.byteLength(text, 'utf8') <= MIN_READER_TRANSCRIPT_BYTES) return null;
    if (entry.complete === false) return null;
    let complete = false;
    let pageCount = null;
    let limitPages = MAX_TRANSCRIPT_PAGES;
    if (entry.complete === true) {
      if (!Number.isInteger(entry.pageCount) || entry.pageCount < 1 || entry.pageCount > MAX_TRANSCRIPT_PAGES) return null;
      complete = true;
      pageCount = entry.pageCount;
      limitPages = pageCount;
    }
    const spans = normalizeTranscriptSpans(entry.spans, text.length, limitPages);
    if (!spans) return null;
    return {
      key,
      text,
      spans,
      complete,
      pageCount,
      doc: { key: doc.key, topic: doc.topic, name: doc.name, stem: doc.stem, source: doc.source, sha256: doc.sha256 },
    };
  } catch {
    return null;
  }
}
