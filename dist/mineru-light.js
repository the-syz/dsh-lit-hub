// dsh-lit-hub — MinerU Agent 轻量解析（免 Token、免登录）
//
// 官方接口：https://mineru.net/api/v1/agent
//   POST /parse/file            （JSON 申请签名上传地址）
//   PUT  <file_url>             （裸二进制上传，不要带 Content-Type）
//   GET  /parse/<task_id>       （轮询；done 后给 markdown_url）
//
// 限制：单文件 ≤ 10MB、≤ 20 页，仅输出 Markdown（不含图片、不含表格/公式结构）。
// 超过限制的 PDF 在本地用 pdf-lib 按页切片（同时满足页数与体积上限），逐块串行
// 解析后按顺序合并；任何一块失败都不会写入半截缓存。缓存直接落在文献旁：
//   <stem>.txt（纯文本）、<stem>.pages.json（分块级页码偏移）、<stem>.mineru.md（原始 Markdown）、
//   <stem>.mineru-light.json（本次轻量解析的元信息）。
// 全文索引、元数据 OCR 都会读这些缓存，因此只解析一次即可复用。
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { PDFDocument } from 'pdf-lib';
import { readLocalConfig, writeLocalConfig } from './config.js';
import { writeAtomic } from './fsutil.js';

export const LIGHT_BASE_URL = 'https://mineru.net/api/v1/agent';
export const LIGHT_MAX_BYTES = 10 * 1024 * 1024;
export const LIGHT_SAFE_BYTES = 9 * 1024 * 1024;
export const LIGHT_MAX_PAGES = 20;

export class LightError extends Error {
  constructor(message, code = 'LIGHT_ERROR') {
    super(message);
    this.name = 'LightError';
    this.code = code;
  }
}

// ── 开关（存在本机 local.json，不写进同步盘）─────────────────────────────────
export function readLightConfig() {
  const c = readLocalConfig();
  const v = c && typeof c.mineruLight === 'object' && c.mineruLight ? c.mineruLight : null;
  return { enabled: !!(v && v.enabled === true) };
}

export function isLightEnabled() {
  return readLightConfig().enabled;
}

export function setLightEnabled(enabled) {
  writeLocalConfig({ mineruLight: { enabled: !!enabled } });
  return readLightConfig();
}

// ── 进度（给状态总览 / 索引清单展示）────────────────────────────────────────
const progress = { active: false, root: null, topic: null, stem: null, chunk: 0, chunks: 0, state: '' };

export function getLightProgress() {
  if (!progress.active) return null;
  return { topic: progress.topic, stem: progress.stem, chunk: progress.chunk, chunks: progress.chunks, state: progress.state };
}

function stateLabel(state) {
  switch (state) {
    case 'waiting-file':
    case 'uploading': return '等待服务端读取';
    case 'pending': return '排队中';
    case 'running': return '识别中';
    case 'converting': return '整理结果';
    case 'done': return '下载结果';
    default: return state || '处理中';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms || 0)));
}

function errMsg(err) {
  return String((err && err.message) || err || '未知错误');
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  return undefined;
}

function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function resolveOptions(overrides = {}) {
  const env = process.env;
  return {
    fetchImpl: overrides.fetchImpl || globalThis.fetch,
    baseUrl: String(overrides.baseUrl || env.LIT_HUB_MINERU_LIGHT_BASE || LIGHT_BASE_URL).replace(/\/+$/, ''),
    pollIntervalMs: overrides.pollIntervalMs ?? numeric(env.LIT_HUB_MINERU_LIGHT_POLL_MS) ?? 2500,
    jobTimeoutMs: overrides.jobTimeoutMs ?? numeric(env.LIT_HUB_MINERU_LIGHT_JOB_TIMEOUT_MS) ?? 15 * 60 * 1000,
    requestTimeoutMs: overrides.requestTimeoutMs ?? 60000,
    retryDelayMs: overrides.retryDelayMs ?? numeric(env.LIT_HUB_MINERU_LIGHT_RETRY_MS) ?? 4000,
    maxSubmitAttempts: overrides.maxSubmitAttempts ?? 3,
    language: overrides.language || 'ch',
    isOcr: overrides.isOcr !== false,
    onState: overrides.onState,
    force: overrides.force === true,
  };
}

// ── 按页 / 按体积切片 ────────────────────────────────────────────────────────
// 很多扫描版 PDF 带空用户密码的 RC4/AES 加密（只限制修改、不限制阅读）。
// pdf-lib 在 ignoreEncryption 下能读到页数，但复制页面时不会解密，产出的分块是坏的。
// 切片前用 qpdf-wasm 按空密码解密；qpdf 的单实例文件系统不是并发安全的，所以串行调用。
let qpdfInstancePromise = null;
let qpdfChain = Promise.resolve();

async function getQpdf() {
  if (!qpdfInstancePromise) {
    qpdfInstancePromise = (async () => {
      const require = createRequire(import.meta.url);
      const entry = require.resolve('@neslinesli93/qpdf-wasm');
      const createQpdf = require('@neslinesli93/qpdf-wasm');
      const factory = createQpdf && createQpdf.default ? createQpdf.default : createQpdf;
      return factory({ locateFile: (file) => join(dirname(entry), file), noInitialRun: true });
    })().catch((err) => {
      qpdfInstancePromise = null;
      throw new LightError('PDF 解密组件加载失败：' + errMsg(err), 'DECRYPT_UNAVAILABLE');
    });
  }
  return qpdfInstancePromise;
}

async function decryptPdfBytes(bytes) {
  const task = qpdfChain.then(async () => {
    let qpdf;
    try {
      qpdf = await getQpdf();
    } catch (err) {
      if (err instanceof LightError) throw err;
      throw new LightError('PDF 解密组件加载失败：' + errMsg(err), 'DECRYPT_UNAVAILABLE');
    }
    const input = '/lit-hub-input.pdf';
    const output = '/lit-hub-output.pdf';
    const cleanup = () => {
      for (const name of [input, output]) {
        try { if (qpdf.FS && typeof qpdf.FS.unlink === 'function') qpdf.FS.unlink(name); } catch { /* ignore */ }
      }
    };
    cleanup();
    try {
      qpdf.FS.writeFile(input, bytes);
      let rc;
      const savedExitCode = process.exitCode;
      try {
        rc = qpdf.callMain(['--decrypt', '--', input, output]);
      } catch (err) {
        throw new LightError('这个 PDF 已加密，需要打开密码或无法解密：' + errMsg(err), 'PDF_PASSWORD');
      } finally {
        // Emscripten 在 qpdf 退出（例如需要密码返回 2）时会设置 process.exitCode；
        // 这里是宿主进程内的一次工具调用，不能让一次失败的解密污染整个 DSH 进程的退出码。
        process.exitCode = savedExitCode;
      }
      if (rc !== 0) {
        throw new LightError('这个 PDF 已加密，需要打开密码或无法解密', 'PDF_PASSWORD');
      }
      const out = qpdf.FS.readFile(output);
      if (!out || out.length < 8) throw new LightError('PDF 解密没有产生有效文件', 'PDF_PASSWORD');
      return out instanceof Uint8Array ? out : new Uint8Array(out);
    } catch (err) {
      if (err instanceof LightError) throw err;
      throw new LightError('PDF 解密失败：' + errMsg(err), 'PDF_PASSWORD');
    } finally {
      cleanup();
    }
  });
  qpdfChain = task.catch(() => {});
  return task;
}

async function copyPagesBytes(src, indices) {
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  for (const page of copied) out.addPage(page);
  return out.save({ useObjectStreams: true, addDefaultPage: false });
}

async function sliceIndices(src, indices, safeBytes, maxBytes) {
  const bytes = await copyPagesBytes(src, indices);
  if (bytes.length <= safeBytes) return [{ bytes, indices }];
  if (indices.length === 1) {
    if (bytes.length <= maxBytes) return [{ bytes, indices }];
    throw new LightError(
      `第 ${indices[0] + 1} 页单独就超过 ${Math.round(maxBytes / 1024 / 1024)}MB，轻量接口无法上传；请改用 MinerU 精准解析或本地解析`,
      'PAGE_TOO_LARGE',
    );
  }
  // 保序二分：先递归左半再右半，页序不会乱
  const mid = Math.ceil(indices.length / 2);
  const left = await sliceIndices(src, indices.slice(0, mid), safeBytes, maxBytes);
  const right = await sliceIndices(src, indices.slice(mid), safeBytes, maxBytes);
  return left.concat(right);
}

/**
 * 把一个 PDF 切成满足轻量接口限制的分块。
 * 返回 [{ bytes: Uint8Array, pageStart, pageEnd, pages }]，pageStart/pageEnd 从 1 起。
 * 合规的小文件直接原样返回（不重写、不损失结构）。
 */
export async function splitPdfForLight(input, opts = {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length) throw new LightError('PDF 文件是空的', 'EMPTY');
  const maxPages = opts.maxPages || LIGHT_MAX_PAGES;
  const safeBytes = opts.safeBytes || LIGHT_SAFE_BYTES;
  const maxBytes = opts.maxBytes || LIGHT_MAX_BYTES;
  let src;
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  } catch (err) {
    throw new LightError('无法读取这个 PDF（可能加密或损坏），不能使用轻量解析：' + errMsg(err), 'PDF_UNREADABLE');
  }
  let workingBytes = bytes;
  if (src.isEncrypted) {
    // 只读权限的扫描件很常见：qpdf 按空密码解开，后续按限制切片/上传的都是解密后的副本，原文件不动。
    try {
      workingBytes = await decryptPdfBytes(bytes);
      src = await PDFDocument.load(workingBytes, { updateMetadata: false, ignoreEncryption: true });
    } catch (err) {
      if (err instanceof LightError) throw err;
      throw new LightError('PDF 解密失败，无法使用轻量解析：' + errMsg(err), 'PDF_PASSWORD');
    }
    if (src.isEncrypted) throw new LightError('PDF 解密后仍处于加密状态，无法使用轻量解析', 'PDF_PASSWORD');
  }
  const totalPages = src.getPageCount();
  if (!totalPages) throw new LightError('这个 PDF 没有任何页面', 'EMPTY');
  if (totalPages <= maxPages && workingBytes.length <= safeBytes) {
    return [{ bytes: workingBytes, pageStart: 1, pageEnd: totalPages, pages: totalPages }];
  }
  const chunks = [];
  for (let start = 0; start < totalPages; start += maxPages) {
    const indices = [];
    for (let i = start; i < Math.min(start + maxPages, totalPages); i += 1) indices.push(i);
    const parts = await sliceIndices(src, indices, safeBytes, maxBytes);
    for (const p of parts) {
      chunks.push({ bytes: p.bytes, pageStart: p.indices[0] + 1, pageEnd: p.indices[p.indices.length - 1] + 1, pages: p.indices.length });
    }
  }
  return chunks;
}

// ── HTTP ────────────────────────────────────────────────────────────────────
function apiError(code, msg) {
  const suffix = msg ? '：' + msg : '';
  if (code === -30001 || code === '-30001') return new LightError('文件超过轻量接口 10MB 上限' + suffix, 'FILE_TOO_LARGE');
  if (code === -30002 || code === '-30002') return new LightError('轻量接口不支持这种文件类型' + suffix, 'UNSUPPORTED');
  if (code === -30003 || code === '-30003') return new LightError('分块仍超过轻量接口 20 页上限' + suffix, 'PAGE_LIMIT');
  if (code === -30004 || code === '-30004') return new LightError('轻量接口请求参数有误' + suffix, 'BAD_REQUEST');
  const tag = code === undefined || code === null ? '未知' : String(code);
  return new LightError(`MinerU 轻量接口返回错误（${tag}）${suffix}`, 'API_ERROR');
}

async function readJsonSafe(resp) {
  try {
    const text = await resp.text();
    return { text, json: JSON.parse(text) };
  } catch {
    return { text: '', json: null };
  }
}

function retryAfterMs(resp, fallback) {
  try {
    const raw = resp && resp.headers && typeof resp.headers.get === 'function' ? resp.headers.get('retry-after') : null;
    if (raw) {
      const sec = Number(raw);
      if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 60000);
    }
  } catch { /* ignore */ }
  return fallback;
}

/** 提交请求：网络错误 / 429 / 5xx 自动退避重试，其余状态码原样返回。 */
async function submitWithRetry(url, init, opts) {
  const fetchImpl = opts.fetchImpl;
  let lastErr = null;
  for (let attempt = 1; attempt <= opts.maxSubmitAttempts; attempt += 1) {
    let resp;
    try {
      resp = await fetchImpl(url, { ...init, signal: timeoutSignal(opts.requestTimeoutMs) });
    } catch (err) {
      lastErr = new LightError('连接 MinerU 轻量接口失败（请检查网络或代理后重试）：' + errMsg(err), 'NETWORK');
      if (attempt < opts.maxSubmitAttempts) { await sleep(opts.retryDelayMs * attempt); continue; }
      throw lastErr;
    }
    if (resp.status === 429) {
      lastErr = new LightError('MinerU 轻量接口触发频率限制（HTTP 429），请稍后再试', 'RATE_LIMIT');
      if (attempt < opts.maxSubmitAttempts) {
        const wait = retryAfterMs(resp, opts.retryDelayMs * attempt);
        try { if (resp.body && typeof resp.body.cancel === 'function') await resp.body.cancel(); } catch { /* ignore */ }
        await sleep(wait);
        continue;
      }
      throw lastErr;
    }
    if (resp.status >= 500) {
      lastErr = new LightError(`MinerU 轻量接口暂时不可用（HTTP ${resp.status}），请稍后再试`, 'SERVER');
      if (attempt < opts.maxSubmitAttempts) { await sleep(opts.retryDelayMs * attempt); continue; }
      throw lastErr;
    }
    return resp;
  }
  throw lastErr || new LightError('提交轻量解析任务失败', 'SUBMIT_FAILED');
}

async function downloadMarkdown(url, opts) {
  let lastErr = null;
  for (let attempt = 1; attempt <= opts.maxSubmitAttempts; attempt += 1) {
    let resp;
    try {
      resp = await opts.fetchImpl(url, { method: 'GET', signal: timeoutSignal(opts.requestTimeoutMs) });
    } catch (err) {
      lastErr = new LightError('下载 MinerU 解析结果失败：' + errMsg(err), 'DOWNLOAD_FAILED');
      if (attempt < opts.maxSubmitAttempts) { await sleep(opts.retryDelayMs * attempt); continue; }
      throw lastErr;
    }
    if (resp.status === 429 || resp.status >= 500) {
      lastErr = new LightError(`下载 MinerU 解析结果失败（HTTP ${resp.status}）`, 'DOWNLOAD_FAILED');
      if (attempt < opts.maxSubmitAttempts) { await sleep(opts.retryDelayMs * attempt); continue; }
      throw lastErr;
    }
    if (!resp.ok) throw new LightError(`下载 MinerU 解析结果失败（HTTP ${resp.status}）`, 'DOWNLOAD_FAILED');
    let text = '';
    try { text = await resp.text(); } catch (err) { throw new LightError('读取 MinerU 解析结果失败：' + errMsg(err), 'DOWNLOAD_FAILED'); }
    if (!text || !text.trim()) throw new LightError('MinerU 轻量接口返回了空的 Markdown', 'EMPTY_RESULT');
    return text;
  }
  throw lastErr || new LightError('下载 MinerU 解析结果失败', 'DOWNLOAD_FAILED');
}

/**
 * 解析一个已符合限制的 PDF 分块：申请上传 → PUT 上传 → 轮询 → 下载 Markdown。
 * opts 同 resolveOptions；返回 { markdown, taskId }。
 */
export async function parseChunkLight(bytes, fileName, rawOpts = {}) {
  const opts = resolveOptions(rawOpts);
  if (typeof opts.fetchImpl !== 'function') throw new LightError('当前环境不支持网络请求（缺少 fetch）', 'NO_FETCH');
  const base = opts.baseUrl;
  // 1) 申请签名上传地址
  const submitResp = await submitWithRetry(base + '/parse/file', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      file_name: fileName || 'document.pdf',
      language: opts.language,
      is_ocr: opts.isOcr,
      enable_table: false,
      enable_formula: false,
    }),
  }, opts);
  const submitted = await readJsonSafe(submitResp);
  if (!submitResp.ok) {
    throw apiError(submitted.json && submitted.json.code, (submitted.json && submitted.json.msg) || `HTTP ${submitResp.status}`);
  }
  const sj = submitted.json;
  if (!sj || sj.code !== 0) throw apiError(sj && sj.code, sj && sj.msg);
  const taskId = sj.data && sj.data.task_id;
  const fileUrl = sj.data && sj.data.file_url;
  if (!taskId || !fileUrl) throw new LightError('MinerU 轻量接口没有返回 task_id / file_url', 'BAD_RESPONSE');

  // 2) 上传分块：按官方要求不要带 Content-Type
  let up;
  try {
    up = await opts.fetchImpl(fileUrl, { method: 'PUT', body: bytes, signal: timeoutSignal(opts.requestTimeoutMs) });
  } catch (err) {
    throw new LightError('上传分块到 MinerU 失败（请检查网络后重试）：' + errMsg(err), 'UPLOAD_FAILED');
  }
  try { if (up.body && typeof up.body.cancel === 'function') await up.body.cancel(); } catch { /* ignore */ }
  if (!up.ok) throw new LightError(`上传分块到 MinerU 失败（HTTP ${up.status}）`, 'UPLOAD_FAILED');
  if (typeof opts.onState === 'function') { try { opts.onState('uploading'); } catch { /* ignore */ } }

  // 3) 轮询任务状态
  const started = Date.now();
  let netErrors = 0;
  for (;;) {
    if (Date.now() - started > opts.jobTimeoutMs) {
      throw new LightError(`轻量解析超时（第 ${Math.max(1, Math.round(opts.jobTimeoutMs / 1000))} 秒内没完成），请稍后重试`, 'TIMEOUT');
    }
    let resp;
    try {
      resp = await opts.fetchImpl(base + '/parse/' + encodeURIComponent(taskId), { method: 'GET', signal: timeoutSignal(opts.requestTimeoutMs) });
    } catch (err) {
      netErrors += 1;
      if (netErrors >= 5) throw new LightError('查询 MinerU 解析进度失败（请检查网络后重试）：' + errMsg(err), 'NETWORK');
      await sleep(opts.pollIntervalMs);
      continue;
    }
    if (resp.status === 429) {
      if (resp.body && typeof resp.body.cancel === 'function') { try { await resp.body.cancel(); } catch { /* ignore */ } }
      await sleep(retryAfterMs(resp, opts.retryDelayMs));
      continue;
    }
    const parsed = await readJsonSafe(resp);
    if (!resp.ok) {
      if (resp.status >= 500) { await sleep(opts.pollIntervalMs); continue; }
      throw apiError(parsed.json && parsed.json.code, (parsed.json && parsed.json.msg) || `HTTP ${resp.status}`);
    }
    const j = parsed.json;
    if (!j || typeof j !== 'object') {
      netErrors += 1;
      if (netErrors >= 5) throw new LightError('MinerU 轻量接口返回了无法识别的响应', 'BAD_RESPONSE');
      await sleep(opts.pollIntervalMs);
      continue;
    }
    if (j.code !== 0) throw apiError(j.code, j.msg);
    netErrors = 0;
    const data = j.data || {};
    const state = String(data.state || '');
    if (typeof opts.onState === 'function') { try { opts.onState(state); } catch { /* ignore */ } }
    if (state === 'failed') throw apiError(data.err_code, data.err_msg || '解析失败');
    if (state === 'done') {
      const mdUrl = data.markdown_url;
      if (!mdUrl) throw new LightError('MinerU 轻量解析完成但没有返回 Markdown 地址', 'BAD_RESPONSE');
      const markdown = await downloadMarkdown(mdUrl, opts);
      return { markdown, taskId };
    }
    // waiting-file / uploading / pending / running / converting 等都继续等
    await sleep(opts.pollIntervalMs);
  }
}

// ── Markdown → 纯文本 / 缓存写入 ────────────────────────────────────────────
function plainTextOfMarkdown(md) {
  return String(md || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '')
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[ \t]*\|[ \t]*/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readJsonFile(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

let chain = Promise.resolve();
function serialized(task) {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

/**
 * 用 MinerU 轻量接口解析一篇 PDF，并把结果写入文献旁的缓存文件。
 * paper 可以是 scanLibrary 的文献对象（含 name），也可以是 stem / 文件名。
 * 返回 { text, spans, chars, pages, chunks, cached, source: 'mineru-light' }。
 */
export function extractLightPaper(root, topic, paper, rawOptions = {}) {
  const rawName = typeof paper === 'string'
    ? (paper.toLowerCase().endsWith('.pdf') ? paper : paper + '.pdf')
    : String((paper && (paper.name || (paper.stem && paper.stem + '.pdf'))) || '');
  const name = rawName;
  const stem = name.replace(/\.pdf$/i, '');
  const opts = resolveOptions(rawOptions);
  return serialized(async () => {
    const dir = join(root, topic);
    const txtPath = join(dir, stem + '.txt');
    const pagesPath = join(dir, stem + '.pages.json');
    const mdPath = join(dir, stem + '.mineru.md');
    const infoPath = join(dir, stem + '.mineru-light.json');

    // 已有完整缓存：直接复用（除非 force）
    if (!opts.force && existsSync(txtPath)) {
      try {
        const text = readFileSync(txtPath, 'utf8');
        if (text && text.trim()) {
          const pg = readJsonFile(pagesPath, null);
          const spans = pg && Array.isArray(pg.pages) ? pg.pages : [];
          const info = readJsonFile(infoPath, null);
          return {
            text, spans, chars: text.length,
            pages: pg && Number.isFinite(pg.pageCount) ? pg.pageCount : spans.length,
            chunks: Array.isArray(info && info.chunks) ? info.chunks.length : spans.length,
            cached: true, source: 'mineru-light',
          };
        }
      } catch { /* 缓存损坏则重新解析 */ }
    }

    const pdfPath = join(dir, name);
    let bytes;
    try {
      const st = statSync(pdfPath);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size > 400 * 1024 * 1024) throw new LightError('PDF 超过 400MB，暂不支持轻量解析，请改用本地或精准解析', 'TOO_LARGE');
      bytes = readFileSync(pdfPath);
    } catch (err) {
      if (err instanceof LightError) throw err;
      throw new LightError('找不到或读不出 PDF 文件：' + name, 'PDF_MISSING');
    }

    progress.active = true;
    progress.root = root;
    progress.topic = topic;
    progress.stem = stem;
    progress.chunks = 0;
    progress.chunk = 0;
    progress.state = '准备中';
    try {
      const chunks = await splitPdfForLight(bytes);
      progress.chunks = chunks.length;
      const marks = [];
      for (let i = 0; i < chunks.length; i += 1) {
        const c = chunks[i];
        progress.chunk = i + 1;
        progress.state = '提交中';
        const fileName = `part-${i + 1}-pages-${c.pageStart}-${c.pageEnd}.pdf`;
        let md;
        try {
          const r = await parseChunkLight(c.bytes, fileName, {
            ...opts,
            onState: (state) => { progress.state = stateLabel(state); },
          });
          md = r.markdown;
        } catch (err) {
          const where = chunks.length > 1 ? `第 ${c.pageStart}-${c.pageEnd} 页：` : '';
          if (err instanceof LightError) throw new LightError(where + err.message, err.code);
          throw new LightError(where + errMsg(err), 'LIGHT_ERROR');
        }
        marks.push({ pageStart: c.pageStart, pageEnd: c.pageEnd, markdown: String(md || '').trim() });
      }

      const totalPages = chunks[chunks.length - 1].pageEnd;
      const mdParts = marks.map((m) => `<!-- MinerU 轻量解析 · 第 ${m.pageStart}-${m.pageEnd} 页 -->\n\n${m.markdown}`);
      const mdCombined = mdParts.join('\n\n');
      let text = '';
      const spans = [];
      for (const m of marks) {
        const plain = plainTextOfMarkdown(m.markdown);
        if (!plain) continue;
        if (text) text += '\n\n';
        const start = text.length;
        text += plain;
        spans.push({ page: m.pageStart, start, end: text.length });
      }
      if (!text.trim()) throw new LightError('轻量解析结果没有可用的文字', 'EMPTY_RESULT');
      const createdAt = new Date().toISOString();
      const info = {
        v: 1,
        engine: 'mineru.net/api/v1/agent',
        createdAt,
        totalPages,
        chunks: marks.map((m) => ({ pageStart: m.pageStart, pageEnd: m.pageEnd, chars: m.markdown.length })),
        chars: text.length,
      };
      // 先写辅助文件，.txt 最后写：.txt 是全文索引读缓存的提交标记
      writeAtomic(pagesPath, JSON.stringify({ pageCount: totalPages, pages: spans }, null, 2));
      writeAtomic(infoPath, JSON.stringify(info, null, 2));
      writeAtomic(txtPath, text);
      writeAtomic(mdPath, mdCombined);
      return { text, spans, chars: text.length, pages: totalPages, chunks: chunks.length, cached: false, source: 'mineru-light' };
    } finally {
      progress.active = false;
      progress.root = null;
      progress.topic = null;
      progress.stem = null;
      progress.chunk = 0;
      progress.chunks = 0;
      progress.state = '';
    }
  });
}
