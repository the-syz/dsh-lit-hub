// 拖拽上传路由自测：原始字节 → 收件箱（含同名改名、扩展名拦截）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerRoutes } from '../dist/host.js';

const root = path.join(os.tmpdir(), 'lit-hub-upload-test');
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(path.join(root, '污垢与结垢'), { recursive: true });
fs.mkdirSync(path.join(root, '.hub'), { recursive: true });
fs.writeFileSync(path.join(root, '污垢与结垢', '1-a.pdf'), 'x');

function call(route, method, p, { raw, query } = {}) {
  const url = '/lit-hub' + p + (query ? '?' + query : '');
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') }) },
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

const routes = [];
const ctx = {
  webServer: { register: (r) => { routes.push(r); return () => {} } },
  connection: { requestRejection: () => undefined },
  effect: (fn) => fn(),
};
registerRoutes(ctx, { libraryRoot: root });
const route = routes[0];

const pdf = Buffer.from('%PDF-1.4 fake body for upload test');
let r = await call(route, 'POST', '/api/inbox/upload', { raw: pdf, query: 'name=' + encodeURIComponent('新论文：传热与结垢.pdf') });
console.log('upload 1 →', r.status, JSON.stringify(r.body));

r = await call(route, 'POST', '/api/inbox/upload', { raw: pdf, query: 'name=' + encodeURIComponent('新论文：传热与结垢.pdf') });
console.log('upload 2 (same name) →', r.status, JSON.stringify(r.body));

r = await call(route, 'POST', '/api/inbox/upload', { raw: pdf, query: 'name=' + encodeURIComponent('恶意.exe') });
console.log('upload .exe →', r.status, JSON.stringify(r.body));

r = await call(route, 'POST', '/api/inbox/upload', { raw: pdf, query: 'name=' + encodeURIComponent('..\\..\\escape.pdf') });
console.log('upload path traversal →', r.status, JSON.stringify(r.body));

r = await call(route, 'GET', '/api/inbox');
console.log('inbox →', r.status, JSON.stringify(r.body.items.map((i) => i.name)));

const left = fs.readdirSync(path.join(root, '收件箱'));
console.log('files on disk:', left);
console.log('escaped outside?', fs.existsSync(path.join(os.tmpdir(), 'escape.pdf')));
