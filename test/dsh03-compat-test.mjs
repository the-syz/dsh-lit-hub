// DSH 0.3 兼容自测：WebServer route 声明 auth:'required'，且旧 API connection.requestRejection 缺失时不会崩。
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-dsh03-'));

const { registerRoutes } = await import('../dist/host.js');

function makeRoute(connection) {
  const routes = [];
  const ctx = {
    webServer: { register: (r) => { routes.push(r); return () => {}; } },
    connection,
    effect: (fn) => fn(),
  };
  registerRoutes(ctx, {});
  return routes[0];
}

function call(route, peer) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status) { this.status = status; },
      end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: Buffer.concat(chunks).toString() }); },
    };
    const req = {
      method: 'GET',
      url: '/lit-hub/api/state',
      headers: { host: '127.0.0.1:61278' },
      [Symbol.asyncIterator]() { return { next: async () => ({ done: true }) }; },
    };
    route.handler(req, res, peer);
  });
}

let pass = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  pass += 1;
  console.log('ok   ' + name);
}

// 0.2.x：route 上多出的 auth 字段被忽略（route-test 已覆盖正常请求）；0.3：显式 required
const legacy = makeRoute({ requestRejection: () => undefined });
ok('route auth is required', legacy.auth === 'required');
ok('0.2.x requestRejection still honored (200)', (await call(legacy, undefined)).status === 200);

// 0.3：connection 服务存在但没有 requestRejection
const modern = makeRoute({});
ok('0.3 handler is a function', typeof modern.handler === 'function');
const denied = await call(modern, undefined);
ok('0.3 missing peer is rejected with 401', denied.status === 401);
const allowed = await call(modern, { id: 'live-peer' });
ok('0.3 live peer passes through (200)', allowed.status === 200);

console.log(`\n${pass} checks passed`);
