// 上传内容去重：库里已有 / 收件箱已有 / 新内容（含临时文件清理）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-upload-dedupe-'));
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-dshhome-'));

const lib = path.join(tmpRoot, 'library');
const topic = '换热器设计';
fs.mkdirSync(path.join(lib, topic), { recursive: true });
const known = Buffer.from('%PDF-1.4\n% dedupe fixture known paper\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const fresh = Buffer.from('%PDF-1.4\n% dedupe fixture fresh paper\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

fs.writeFileSync(path.join(lib, topic, '1-known.pdf'), known);
fs.writeFileSync(
  path.join(lib, topic, '1-known.meta.json'),
  JSON.stringify(
    {
      schema_version: 1,
      identity: { sha256: sha(known), size: known.length, title: 'known' },
      archive: { archive_no: '1', topic, local_path: topic + '/1-known.pdf' },
      reading: { study: null },
      sync: { zotero: null, ima: null, obsidian: null },
      provenance: { managed_by: 'lit-hub', source: 'test' },
    },
    null,
    2
  )
);
fs.mkdirSync(path.join(lib, '.hub'), { recursive: true });
fs.writeFileSync(
  path.join(lib, '.hub', 'taxonomy.json'),
  JSON.stringify({ version: 2, enabled: true, categories: [{ name: '全部文献', topics: [topic] }], topicKeywords: {} }, null, 2)
);

const { registerRoutes } = await import('../dist/host.js');
const routes = [];
const ctx = {
  webServer: { register: (r) => { routes.push(r); return () => {} } },
  connection: { requestRejection: () => undefined },
  effect: (fn) => fn(),
};
registerRoutes(ctx, { libraryRoot: lib });
const route = routes[0];

function call(method, p, { raw, query } = {}) {
  const url = '/lit-hub' + p + (query ? '?' + query : '');
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks.map((b) => Buffer.from(b))).toString() || '{}') }) },
    };
    const req = {
      method,
      url,
      headers: { host: '127.0.0.1:61278' },
      [Symbol.asyncIterator]() {
        const data = raw ? [raw] : [];
        let i = 0;
        return { next: async () => (i < data.length ? { value: data[i++], done: false } : { done: true }) };
      },
    };
    route.handler(req, res);
  });
}

let pass = 0;
let fail = 0;
function check(name, ok, extra) {
  if (ok) { pass += 1; console.log('  ✓', name); }
  else { fail += 1; console.log('  ✗', name, extra === undefined ? '' : JSON.stringify(extra)); }
}
const inboxPdfs = () => {
  try { return fs.readdirSync(path.join(lib, '收件箱')).filter((n) => n.toLowerCase().endsWith('.pdf')) } catch { return [] }
};

console.log('--- 库里已有同一份内容');
let r = await call('POST', '/api/inbox/upload', { raw: known, query: 'name=' + encodeURIComponent('再下一份.pdf') });
check('返回 duplicate 且 inLibrary=true', r.body.duplicate === true && r.body.inLibrary === true, r.body);
check('指出命中的库内文件名', r.body.of === '1-known.pdf', r.body.of);
check('收件箱没有留下副本', inboxPdfs().length === 0);

console.log('--- 新内容第一次上传');
r = await call('POST', '/api/inbox/upload', { raw: fresh, query: 'name=' + encodeURIComponent('新论文.pdf') });
check('正常入库', r.body.ok === true && !r.body.duplicate, r.body);
check('收件箱里有一份', inboxPdfs().length === 1, inboxPdfs());

console.log('--- 同一内容换名再传');
r = await call('POST', '/api/inbox/upload', { raw: fresh, query: 'name=' + encodeURIComponent('新论文-副本.pdf') });
check('返回 duplicate 且 inLibrary=false', r.body.duplicate === true && r.body.inLibrary === false, r.body);
check('指出收件箱里已有的那份', r.body.of === '新论文.pdf', r.body.of);
check('没有新增文件', inboxPdfs().length === 1, inboxPdfs());

console.log('--- 临时文件清理');
const leftovers = fs.readdirSync(path.join(lib, '收件箱')).filter((n) => n.startsWith('.upload-'));
check('没有残留 .upload-* 临时文件', leftovers.length === 0, leftovers);

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} upload-dedupe-test: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exitCode = 1;
