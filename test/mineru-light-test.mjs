// MinerU 免 Token 轻量解析自测：
// 1) 本地 PDF 按 20 页 / 体积上限保序切片，不调用网络；
// 2) 起一个本地 HTTP mock 模拟 mineru.net Agent 接口，验证提交、PUT 上传、轮询、下载、
//    429 重试、failed 错误映射、轮询超时与提交重试耗尽；
// 3) 多块解析合并写入缓存、缓存命中、force 重跑、开关落盘；
// 4) 全文索引对扫描件的回退：关着只失败、打开后「补齐索引」自动重试成功并可检索；
// 5) 设置接口 GET/POST 在 off / light / local 之间往返。
import http from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PDFDocument, StandardFonts } from 'pdf-lib';

let failed = 0;
function ok(cond, msg) {
  if (cond) console.log('ok - ' + msg);
  else { failed += 1; console.error('FAIL - ' + msg); }
}

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-light-home-'));
const {
  LIGHT_BASE_URL, LightError, readLightConfig, isLightEnabled, setLightEnabled, getLightProgress,
  splitPdfForLight, parseChunkLight, extractLightPaper,
} = await import('../dist/mineru-light.js');
const { registerRoutes } = await import('../dist/host.js');
const { buildFulltextIndex, fulltextStatus, searchFulltext } = await import('../dist/fulltext.js');

async function makePdf(pages, widthOf = (i) => 401 + i) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([widthOf(i), 600]);
  return doc.save({ useObjectStreams: true });
}
// 每页带不可压缩的随机文字，让单页体积接近真实扫描件，用来测按体积拆分
async function makeHeavyPdf(pages, charsPerPage = 40000) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const randomText = (seed, n) => {
    let s = seed >>> 0;
    let out = '';
    for (let i = 0; i < n; i += 1) { s = (s * 1664525 + 1013904223) >>> 0; out += alphabet[s % 62]; }
    return out;
  };
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([401 + i, 600]);
    page.drawText(randomText(1234 + i * 77, charsPerPage), { x: 5, y: 5, size: 4, font });
  }
  return doc.save({ useObjectStreams: true });
}
const reload = async (bytes) => PDFDocument.load(bytes);
async function widthsOf(bytes) {
  const d = await reload(bytes);
  return d.getPages().map((p) => Math.round(p.getWidth()));
}

// ── mock 服务 ────────────────────────────────────────────────────────────────
const tasks = new Map();
const log = { posts: [], puts: [], md: [] };
let seq = 0;
let origin = '';
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://localhost');
    const send = (status, obj, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
    };
    try {
      if (req.method === 'POST' && url.pathname === '/api/v1/agent/parse/file') {
        const body = JSON.parse(raw.toString('utf8') || '{}');
        log.posts.push({ body, contentType: req.headers['content-type'] || null });
        const same = (n) => log.posts.filter((p) => p.body.file_name === n).length;
        if (body.file_name === 'retry-once.pdf' && same('retry-once.pdf') === 1) {
          send(429, { code: -1, msg: 'slow down' }, { 'retry-after': '0' });
          return;
        }
        if (body.file_name === 'always-429.pdf') { send(429, { code: -1, msg: 'slow down' }); return; }
        seq += 1;
        const id = 't' + seq;
        const bad = body.file_name === 'bad-state.pdf';
        const mode = body.file_name === 'never-done.pdf' ? 'running' : 'ok';
        tasks.set(id, { failed: bad, mode, polls: 0, marker: null, pageCount: 0 });
        send(200, { code: 0, data: { task_id: id, file_url: `${origin}/upload/${id}` } });
        return;
      }
      const put = /^\/upload\/(t\d+)$/.exec(url.pathname);
      if (req.method === 'PUT' && put) {
        const task = tasks.get(put[1]);
        log.puts.push({ id: put[1], bytes: raw.length, contentType: req.headers['content-type'] || null });
        if (!task) { send(404, { code: -1, msg: 'no task' }); return; }
        const doc = await PDFDocument.load(raw);
        task.pageCount = doc.getPageCount();
        task.marker = Math.round(doc.getPages()[0].getWidth());
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: 0 }));
        return;
      }
      const poll = /^\/api\/v1\/agent\/parse\/(t\d+)$/.exec(url.pathname);
      if (req.method === 'GET' && poll) {
        const task = tasks.get(poll[1]);
        if (!task) { send(404, { code: -1, msg: 'no task' }); return; }
        task.polls += 1;
        if (task.failed) {
          send(200, { code: 0, data: { state: 'failed', err_code: -30003, err_msg: 'too many pages' } });
          return;
        }
        if (task.mode === 'running' || task.polls < 3) {
          send(200, { code: 0, data: { state: task.polls < 2 ? 'pending' : 'running' } });
          return;
        }
        send(200, { code: 0, data: { state: 'done', markdown_url: `${origin}/md/${poll[1]}` } });
        return;
      }
      const md = /^\/md\/(t\d+)$/.exec(url.pathname);
      if (req.method === 'GET' && md) {
        const task = tasks.get(md[1]);
        log.md.push(md[1]);
        const text = [
          `# Heading ${task.marker}`,
          '',
          `First **bold** word CHUNK-${task.marker} 换热器 fouling.`,
          '',
          '| col | val |',
          '| --- | --- |',
          '| a | b |',
          '',
          '- item one',
          '',
        ].join('\n');
        res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' });
        res.end(text);
        return;
      }
      send(404, { code: -1, msg: 'not found' });
    } catch (err) {
      send(500, { code: -1, msg: String(err && err.message) });
    }
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
origin = `http://127.0.0.1:${server.address().port}`;
const base = origin + '/api/v1/agent';

const fast = { baseUrl: base, pollIntervalMs: 5, retryDelayMs: 5, jobTimeoutMs: 3000, maxSubmitAttempts: 3 };
const codeOf = async (fn) => {
  try { await fn(); return null; } catch (err) { return err instanceof LightError ? err.code : 'NOT_LIGHT_ERROR'; }
};

try {
  ok(LIGHT_BASE_URL === 'https://mineru.net/api/v1/agent', '默认指向官方免 Token 轻量接口');

  // ── 1. 切片 ───────────────────────────────────────────────────────────────
  const pdf23 = await makePdf(23);
  const chunks = await splitPdfForLight(pdf23);
  ok(chunks.length === 2 && chunks[0].pageStart === 1 && chunks[0].pageEnd === 20 && chunks[1].pageStart === 21 && chunks[1].pageEnd === 23,
    '23 页按 20 页上限切成 1-20 / 21-23 两块');
  ok(chunks[0].pages === 20 && chunks[1].pages === 3 && chunks[0].bytes.length < pdf23.length && chunks[1].bytes.length < pdf23.length,
    '切出的分块页数正确且各自都是更小的独立 PDF');
  const w0 = await widthsOf(chunks[0].bytes);
  const w1 = await widthsOf(chunks[1].bytes);
  ok(w0.length === 20 && w0[0] === 401 && w0[19] === 420 && w1.length === 3 && w1[0] === 421 && w1[2] === 423,
    '分块保持原始页序，没有错页');

  const pdf3 = await makePdf(3);
  const small = await splitPdfForLight(pdf3);
  ok(small.length === 1 && small[0].pageStart === 1 && small[0].pageEnd === 3 && small[0].bytes.length === pdf3.length,
    '合规小文件原样返回，不重写');

  const six = await makeHeavyPdf(6);
  const oneByOne = await splitPdfForLight(six, { maxPages: 1 });
  ok(oneByOne.length === 6 && oneByOne.every((c) => c.pages === 1), 'maxPages=1 时逐页切出 6 块');
  const perPage = oneByOne[0].bytes.length;
  const safeBytes = Math.floor(perPage * 2.2);
  const maxBytes = Math.floor(perPage * 4.5);
  const bySize = await splitPdfForLight(six, { maxPages: 20, safeBytes, maxBytes });
  const sizeOrder = bySize.flatMap((c) => { const out = []; for (let p = c.pageStart; p <= c.pageEnd; p += 1) out.push(p); return out; });
  ok(bySize.length > 1 && bySize.every((c) => c.pages <= 20 && c.bytes.length <= maxBytes),
    '6 页小文件遇到体积上限也会拆成多块，每块体积不超过 maxBytes');
  ok(sizeOrder.join(',') === '1,2,3,4,5,6', '按体积拆分后页序仍连续完整');
  const badError = await (async () => {
    try { await splitPdfForLight(six, { safeBytes: 10, maxBytes: 20 }); return null; } catch (err) { return err; }
  })();
  ok(badError instanceof LightError && badError.code === 'PAGE_TOO_LARGE', '单页超过体积上限报 PAGE_TOO_LARGE');
  ok((await codeOf(() => splitPdfForLight(new Uint8Array([1, 2, 3, 4])))) === 'PDF_UNREADABLE', '损坏 PDF 报 PDF_UNREADABLE');
  ok((await codeOf(() => splitPdfForLight(new Uint8Array(0)))) === 'EMPTY', '空文件报 EMPTY');

  // ── 2. 单块解析：提交 / PUT / 轮询 / 下载 ─────────────────────────────────
  const beforePosts = log.posts.length;
  const pollStates = [];
  const r1 = await parseChunkLight(pdf3, 'basic.pdf', { ...fast, onState: (s) => pollStates.push(s) });
  ok(!!r1.taskId && r1.markdown.includes('CHUNK-401') && log.md.length === 1, '正常走完提交 → 上传 → 轮询 → 下载 Markdown');
  ok(pollStates.includes('running') && pollStates.includes('done'), 'onState 上报了轮询状态');
  const firstPost = log.posts[beforePosts];
  ok(firstPost.body.file_name === 'basic.pdf' && firstPost.body.language === 'ch' && firstPost.body.is_ocr === true
    && firstPost.body.enable_table === false && firstPost.body.enable_formula === false,
    '提交请求带文件名 / 语言 / OCR 开关，且关闭表格与公式识别');
  ok(firstPost.contentType === 'application/json', '申请上传地址时带 application/json');
  ok(log.puts[0].contentType === null, 'PUT 上传分块不带 Content-Type');
  ok(tasks.get(r1.taskId).polls === 3 && log.puts[0].bytes > 0, '轮询等到 done（pending → running → done）');

  const beforeRetry = log.posts.length;
  const r2 = await parseChunkLight(pdf3, 'retry-once.pdf', fast);
  ok(!!r2.taskId && log.posts.length - beforeRetry === 2, '提交遇到 429 自动重试一次后成功');
  const retryPost = log.posts[beforeRetry];
  ok(retryPost.body.file_name === 'retry-once.pdf', '重试复用同一份提交参数');

  const badState = await (async () => {
    try { await parseChunkLight(pdf3, 'bad-state.pdf', fast); return null; } catch (err) { return err; }
  })();
  ok(badState instanceof LightError && badState.code === 'PAGE_LIMIT' && /20 页/.test(badState.message), 'err_code -30003 映射为可读的 20 页上限错误');

  const timeoutCode = await codeOf(() => parseChunkLight(pdf3, 'never-done.pdf', { ...fast, pollIntervalMs: 10, jobTimeoutMs: 60 }));
  ok(timeoutCode === 'TIMEOUT', '任务一直 running 时按 jobTimeoutMs 超时');

  const rlBefore = log.posts.length;
  const rlCode = await codeOf(() => parseChunkLight(pdf3, 'always-429.pdf', { ...fast, maxSubmitAttempts: 2 }));
  ok(rlCode === 'RATE_LIMIT' && log.posts.length - rlBefore === 2, '429 重试次数耗尽后报 RATE_LIMIT');

  // ── 3. 多块合并 / 缓存 / 开关 ─────────────────────────────────────────────
  const root = mkdtempSync(join(tmpdir(), 'lit-hub-light-root-'));
  const topic = '传热';
  mkdirSync(join(root, topic), { recursive: true });
  const pdfName = '7-My Paper.pdf';
  writeFileSync(join(root, topic, pdfName), pdf23);
  setLightEnabled(true);
  ok(isLightEnabled() === true && readLightConfig().enabled === true, '轻量开关写入 local.json');

  const putsBefore = log.puts.length;
  const ex = await extractLightPaper(root, topic, { name: pdfName }, fast);
  ok(ex.cached === false && ex.chunks === 2 && ex.pages === 23 && ex.source === 'mineru-light' && ex.chars > 0, '23 页文献切成 2 块解析并按 23 页返回');
  const p1 = ex.text.indexOf('CHUNK-421');
  const p2 = ex.text.indexOf('CHUNK-401');
  ok(p1 >= 0 && p2 >= 0 && p2 < p1, '两块结果按 1-20 / 21-23 页序合并');
  ok(ex.text.includes('Heading 401') && ex.text.includes('Heading 421') && ex.text.includes('bold') && ex.text.includes('换热器') && ex.text.includes('item one'),
    'Markdown 转纯文本保留标题/正文/列表文字');
  ok(!ex.text.includes('**') && !ex.text.includes('| col |') && !/^#/m.test(ex.text), 'Markdown 标记与表格线被去掉');
  ok(ex.spans.length === 2 && ex.spans[0].page === 1 && ex.spans[0].start === 0 && ex.spans[1].page === 21 && ex.spans[1].start === ex.spans[0].end + 2
    && ex.text.slice(ex.spans[1].start, ex.spans[1].end).includes('CHUNK-421'), '页码偏移表指向各块的起始页');
  ok(getLightProgress() === null, '解析结束后进度清空');
  const newPuts = log.puts.slice(putsBefore);
  ok(newPuts.length === 2 && newPuts.every((p) => p.contentType === null), '两个分块分别上传且都不带 Content-Type');
  const upTasks = newPuts.map((p) => tasks.get(p.id));
  ok(upTasks.length === 2 && upTasks.every((t) => t && t.pageCount <= 20) && upTasks[0].marker === 401 && upTasks[1].marker === 421,
    '上传的两个分块分别是第 1 / 21 页开始，且都不超过 20 页');

  const dir = join(root, topic);
  for (const suffix of ['.txt', '.pages.json', '.mineru.md', '.mineru-light.json']) {
    ok(existsSync(join(dir, '7-My Paper' + suffix)), '写出缓存 ' + suffix);
  }
  ok(readFileSync(join(dir, '7-My Paper.txt'), 'utf8') === ex.text, '.txt 即合并后的全文文本');
  const pg = JSON.parse(readFileSync(join(dir, '7-My Paper.pages.json'), 'utf8'));
  ok(pg.pageCount === 23 && pg.pages.length === 2, '.pages.json 记录总页数与两块页码偏移');
  const info = JSON.parse(readFileSync(join(dir, '7-My Paper.mineru-light.json'), 'utf8'));
  ok(Array.isArray(info.chunks) && info.chunks.length === 2 && info.engine === 'mineru.net/api/v1/agent' && info.totalPages === 23,
    '.mineru-light.json 记录引擎/总页数/两块范围');
  const mdRaw = readFileSync(join(dir, '7-My Paper.mineru.md'), 'utf8');
  ok(mdRaw.indexOf('CHUNK-401') < mdRaw.indexOf('CHUNK-421') && mdRaw.includes('**bold**'), '.mineru.md 保留原始 Markdown 并按页序拼接');

  const putsAfter = log.puts.length;
  const cached = await extractLightPaper(root, topic, pdfName, fast);
  ok(cached.cached === true && cached.text === ex.text && log.puts.length === putsAfter, '再次解析命中缓存，不再请求网络');
  const forced = await extractLightPaper(root, topic, pdfName, { ...fast, force: true });
  ok(forced.cached === false && forced.text === ex.text && log.puts.length === putsAfter + 2, 'force:true 时重新上传两块');

  setLightEnabled(false);
  ok(isLightEnabled() === false && readLightConfig().enabled === false, '轻量开关可以关闭');
  ok(JSON.parse(readFileSync(join(process.env.DSH_HOME, 'lit-hub', 'local.json'), 'utf8')).mineruLight.enabled === false, '关闭状态落盘到 local.json');

  // ── 4. 全文索引对扫描件的回退与重试 ───────────────────────────────────────
  process.env.LIT_HUB_MINERU_LIGHT_BASE = base;
  process.env.LIT_HUB_MINERU_LIGHT_POLL_MS = '5';
  process.env.LIT_HUB_MINERU_LIGHT_RETRY_MS = '5';
  process.env.LIT_HUB_MINERU_LIGHT_JOB_TIMEOUT_MS = '3000';
  const root2 = mkdtempSync(join(tmpdir(), 'lit-hub-light-ft-'));
  mkdirSync(join(root2, topic), { recursive: true });
  const scanName = '8-Scanned Paper.pdf';
  writeFileSync(join(root2, topic, scanName), await makePdf(2));

  setLightEnabled(false);
  const putsBeforeOff = log.puts.length;
  const st1 = await buildFulltextIndex(root2, { force: true });
  ok(st1.failedCount === 1 && st1.docs === 1 && st1.chars === 0, '轻量关闭时：扫描件本地抽不到文字，记为未收录');
  ok(log.puts.length === putsBeforeOff, '轻量关闭时索引不访问 MinerU');

  setLightEnabled(true);
  const st2 = await buildFulltextIndex(root2, { force: false });
  ok(st2.failedCount === 0 && st2.docs === 1 && st2.chars > 0 && log.puts.length === putsBeforeOff + 1,
    '打开轻量后「补齐索引」不复用上次失败记录，自动重试成功');
  ok(st2.mode === 'fill' && st2.candidates === 1 && st2.extracted === 1 && st2.reused === 0 && st2.total === 1,
    '补齐只把上次失败的 1 篇算作候选并重新解析');
  const doc = fulltextStatus(root2);
  ok(doc.light === null && doc.failedCount === 0, '补建完成后状态里没有残留的轻量进度或失败');
  const search = searchFulltext(root2, { q: 'CHUNK-401' });
  ok(search.built === true && search.total >= 1 && search.items.some((it) => it.fileName === scanName), '轻量解析出的文字进入全文索引并可被检索');

  // ── 5. 设置接口往返 ───────────────────────────────────────────────────────
  const routes = [];
  registerRoutes({
    webServer: { register: (r) => { routes.push(r); return () => {}; } },
    connection: { requestRejection: () => undefined },
    effect: (fn) => fn(),
  }, {});
  const route = routes[0];
  const call = (method, path, body) => new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers; },
      end(buf) {
        chunks.push(buf ?? '');
        resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') });
      },
    };
    const req = {
      method,
      url: '/lit-hub' + path,
      headers: { host: '127.0.0.1:61278' },
      [Symbol.asyncIterator]() {
        const data = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')];
        let i = 0;
        return { next: async () => (i < data.length ? { value: data[i++], done: false } : { done: true }) };
      },
    };
    route.handler(req, res);
  });

  // 先回到 off 再测，避免受上面测试留下的状态影响
  await call('POST', '/api/reader-settings', { mineru: { mode: 'off' } });
  let g = await call('GET', '/api/reader-settings');
  let infoResp = await call('GET', '/api/reader-info');
  ok(g.status === 200 && g.body.mineru.mode === 'off' && infoResp.body.mineru.enabled === false && infoResp.body.mineru.mode === 'off',
    'reader-settings 默认 off，reader-info 显示未启用');

  const saved = await call('POST', '/api/reader-settings', { mineru: { mode: 'light' } });
  ok(saved.status === 200 && saved.body.ok === true && saved.body.mineru === 'saved', 'POST mode=light 保存成功');
  g = await call('GET', '/api/reader-settings');
  infoResp = await call('GET', '/api/reader-info');
  ok(g.body.mineru.mode === 'light' && infoResp.body.mineru.enabled === true && infoResp.body.mineru.mode === 'light' && isLightEnabled() === true,
    'GET 回显 light，reader-info 显示已启用且模式为 light');

  const localSaved = await call('POST', '/api/reader-settings', { mineru: { mode: 'local', localBaseUrl: 'http://127.0.0.1:8000' } });
  g = await call('GET', '/api/reader-settings');
  infoResp = await call('GET', '/api/reader-info');
  ok(localSaved.status === 200 && g.body.mineru.mode === 'local' && infoResp.body.mineru.enabled === true && infoResp.body.mineru.mode === 'local' && isLightEnabled() === false,
    '从 light 切到 local 会关闭轻量开关，并保留 local 配置');

  await call('POST', '/api/reader-settings', { mineru: { mode: 'light' } });
  g = await call('GET', '/api/reader-settings');
  ok(g.body.mineru.mode === 'light' && isLightEnabled() === true, '从 local 切回 light 也会生效');
  await call('POST', '/api/reader-settings', { mineru: { mode: 'off' } });
  g = await call('GET', '/api/reader-settings');
  infoResp = await call('GET', '/api/reader-info');
  ok(g.body.mineru.mode === 'off' && infoResp.body.mineru.enabled === false && isLightEnabled() === false, '切回 off 后轻量与精准解析都不启用');
} catch (err) {
  failed += 1;
  console.error('FAIL - 测试过程抛出异常：', err);
} finally {
  await new Promise((resolve) => server.close(resolve));
}

if (failed) {
  console.error(`\n${failed} 项 MinerU 轻量解析自测失败`);
  process.exitCode = 1;
} else {
  console.log('\nMinerU 轻量解析自测全部通过');
}
