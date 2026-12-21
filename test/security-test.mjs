// 安全自测：路径穿越、请求体上限、Host 头校验、Obsidian 笔记目录校验。
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-sec-dsh-'));

const { readMeta, writeMeta } = await import('../dist/library.js');
const { resolvePaperFile, movePaper, deletePaper } = await import('../dist/paperops.js');
const { saveObsidianSettings, deepLink } = await import('../dist/obsidian.js');
const { registerRoutes } = await import('../dist/host.js');

let pass = 0;
let fail = 0;
function ok(name, fn) {
  try {
    fn();
    pass += 1;
    console.log('ok   ' + name);
  } catch (err) {
    fail += 1;
    console.log('FAIL ' + name + ' → ' + (err && err.message));
  }
}
async function okAsync(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log('ok   ' + name);
  } catch (err) {
    fail += 1;
    console.log('FAIL ' + name + ' → ' + (err && err.message));
  }
}

// ── 文献库路径校验 ────────────────────────────────────────────────────────
const base = mkdtempSync(join(tmpdir(), 'lit-hub-sec-'));
const root = join(base, 'library');
const outside = join(base, 'outside');
mkdirSync(join(root, 'T'), { recursive: true });
mkdirSync(outside, { recursive: true });
writeFileSync(join(root, 'T', '1-a.pdf'), 'pdf');
writeMeta(root, 'T', '1-a.pdf', { identity: { title: 'a' } });
writeFileSync(join(outside, 'secret.pdf'), 'secret');
writeFileSync(join(outside, 'secret.meta.json'), JSON.stringify({ identity: { title: 'secret' } }));

ok('readMeta 拒绝 .. 专题', () => {
  assert.equal(readMeta(root, '..', 'secret.pdf'), null);
});
ok('readMeta 拒绝子路径专题', () => {
  assert.equal(readMeta(root, 'T/../..', 'secret.pdf'), null);
});
ok('readMeta 拒绝文件名穿越', () => {
  assert.equal(readMeta(root, 'T', '../secret.pdf'), null);
});
ok('readMeta 正常可读', () => {
  assert.equal(readMeta(root, 'T', '1-a.pdf').identity.title, 'a');
});
ok('writeMeta 拒绝专题穿越', () => {
  assert.throws(() => writeMeta(root, '..', '1-a.pdf', {}));
});
ok('writeMeta 拒绝文件名穿越', () => {
  assert.throws(() => writeMeta(root, 'T', '../secret.pdf', {}));
});
ok('resolvePaperFile 拒绝专题穿越', () => {
  assert.equal(resolvePaperFile(root, '..', 'secret.pdf'), null);
  assert.equal(resolvePaperFile(root, '../outside', 'secret.pdf'), null);
});
ok('resolvePaperFile 正常可解析', () => {
  assert.equal(resolvePaperFile(root, 'T', '1-a'), '1-a.pdf');
});
ok('movePaper 拒绝目标专题穿越', () => {
  const r = movePaper(root, 'T', '1-a.pdf', '..');
  assert.equal(r.ok, false);
  assert.ok(existsSync(join(root, 'T', '1-a.pdf')));
});
ok('deletePaper 拒绝专题穿越', () => {
  const r = deletePaper(root, '..', 'secret.pdf');
  assert.equal(r.ok, false);
  assert.ok(existsSync(join(outside, 'secret.pdf')));
});

// ── Obsidian noteDir 校验 ─────────────────────────────────────────────────
ok('Obsidian 拒绝 noteDir 穿越', () => {
  assert.throws(() => saveObsidianSettings({ noteDir: '../escape' }));
});
ok('Obsidian 拒绝 noteDir 绝对路径', () => {
  assert.throws(() => saveObsidianSettings({ noteDir: 'C:/Windows' }));
});
ok('Obsidian 接受合法相对目录', () => {
  assert.equal(saveObsidianSettings({ noteDir: 'notes/sub' }).noteDir, 'notes/sub');
});
ok('deepLink 不受非法 noteDir 影响', () => {
  const uri = deepLink('/tmp/仓库', { noteDir: '../x' }, 'a.md');
  assert.ok(!uri.includes('..'));
  assert.ok(uri.includes(encodeURIComponent('文献笔记/a')));
});

// ── HTTP 层：请求体上限 / Host 头校验 / 路径穿越不出库 ─────────────────────
mkdirSync(join(process.env.DSH_HOME, 'lit-hub'), { recursive: true });
writeFileSync(join(process.env.DSH_HOME, 'lit-hub', 'local.json'), JSON.stringify({ libraryRoot: root }));

const routes = [];
const ctx = {
  webServer: { register: (r) => { routes.push(r); return () => {}; } },
  connection: { requestRejection: () => undefined },
  effect: (fn) => { const d = fn(); return d; },
};
registerRoutes(ctx, {});
const route = routes[0];

function call(method, path, { body, headers = { host: '127.0.0.1:61278' }, raw } = {}) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status, h) { this.status = status; this.headers = h; },
      end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') }); },
    };
    const data = raw !== undefined ? [Buffer.from(raw)] : body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')];
    const req = {
      method,
      url: '/lit-hub' + path,
      headers,
      socket: { localPort: 61278 },
      [Symbol.asyncIterator]() {
        let i = 0;
        return { next: async () => (i < data.length ? { value: data[i++], done: false } : { done: true }) };
      },
    };
    route.handler(req, res);
  });
}

await okAsync('超大 JSON 请求体被拒绝', async () => {
  const big = JSON.stringify({ x: 'a'.repeat(2 * 1024 * 1024 + 10) });
  const r = await call('POST', '/api/settings/obsidian', { raw: big });
  assert.notEqual(r.status, 200);
});
await okAsync('非法 Host 头回退到 127.0.0.1', async () => {
  const r = await call('GET', '/api/reader-url?topic=T&name=1-a.pdf', { headers: { host: 'evil.com/x' } });
  assert.equal(r.status, 200);
  assert.ok(r.body.url.startsWith('http://127.0.0.1'), r.body.url);
});
await okAsync('合法 Host 头被保留', async () => {
  const r = await call('GET', '/api/reader-url?topic=T&name=1-a.pdf', { headers: { host: '127.0.0.1:61278' } });
  assert.equal(r.status, 200);
  assert.ok(r.body.url.startsWith('http://127.0.0.1:61278/paper-reader/'), r.body.url);
});
await okAsync('open-external 路径穿越被拒（404）', async () => {
  const r = await call('POST', '/api/paper/open-external', { body: { topic: '..', name: 'secret.pdf' } });
  assert.equal(r.status, 404);
});
await okAsync('Obsidian 非法 noteDir 返回 400', async () => {
  const r = await call('POST', '/api/settings/obsidian', { body: { noteDir: '../escape' } });
  assert.equal(r.status, 400);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
