// 总览「元数据」「全文索引」卡片的两张逐篇清单接口：
// 用临时库 + 假的 req/res 走一遍 registerRoutes，验证计数与分组同状态总览口径一致。
import { registerRoutes } from '../dist/host.js';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let failed = 0;
function ok(cond, msg) {
  if (cond) console.log('ok - ' + msg);
  else { failed += 1; console.error('FAIL - ' + msg); }
}

function makeCtx() {
  const routes = [];
  return {
    ctx: {
      webServer: { register: (r) => { routes.push(r); return () => {}; } },
      connection: { requestRejection: () => undefined },
      effect: (fn) => fn(),
    },
    routes,
  };
}

function call(route, method, path, body) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers; },
      end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') }); },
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
}

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-dshhome-'));
const { ctx, routes } = makeCtx();
registerRoutes(ctx, {});
const route = routes[0];

const root = mkdtempSync(join(tmpdir(), 'lit-hub-issues-'));
const topic = '传热';
mkdirSync(join(root, topic), { recursive: true });
const meta = (ident) => JSON.stringify({
  schema_version: 1,
  identity: { sha256: 'a'.repeat(64), ...ident },
  archive: { archive_no: 'x', topic, category: '传热' },
  provenance: { managed_by: 'lit-hub', source: 'test' },
});
writeFileSync(join(root, topic, '1-good.pdf'), 'x');
writeFileSync(join(root, topic, '1-good.meta.json'), meta({ title: 'Good', authors: ['A'], year: 2020, venue: 'J', doi: '10.1/x' }));
writeFileSync(join(root, topic, '2-incomplete.pdf'), 'x');
writeFileSync(join(root, topic, '2-incomplete.meta.json'), meta({ title: 'Incomplete' }));
writeFileSync(join(root, topic, '3-nometa.pdf'), 'x');
writeFileSync(join(root, topic, '4-skip.pdf'), 'x');
writeFileSync(join(root, topic, '4-skip.meta.json'), meta({ title: 'Skip', meta_skip: true }));

// 索引文件：1 篇已收录、1 篇未收录（无文字层），2 篇还没有记录
mkdirSync(join(root, '.hub', 'fulltext'), { recursive: true });
writeFileSync(join(root, '.hub', 'fulltext', 'docs.json'), JSON.stringify({
  v: 1,
  built_at: new Date().toISOString(),
  docs: [
    { key: 'k1', topic, stem: '1-good', name: '1-good.pdf', no: '1', title: 'Good', failed: false, reason: null, source: 'pdf', pages: 3, chars: 100 },
    { key: 'k2', topic, stem: '2-incomplete', name: '2-incomplete.pdf', no: '2', title: 'Incomplete', failed: true, reason: 'no-text', source: 'failed', pages: 0, chars: 0 },
  ],
}));
writeFileSync(join(root, '.hub', 'fulltext', 'status.json'), JSON.stringify({ total: 2, done: 2, chars: 100, tokens: 10 }));

const adopted = await call(route, 'POST', '/api/adopt', { path: root, force: true });
ok(adopted.status === 200, '临时库纳入成功');

// 1) 元数据逐篇清单
const m = await call(route, 'GET', '/api/library/meta-issues');
ok(m.status === 200 && m.body.ok === true, '元数据清单返回 200');
ok(m.body.total === 4, '元数据清单总数 = 4 篇 PDF');
ok(m.body.counts.missing === 1 && m.body.counts.incomplete === 1 && m.body.counts.skipped === 1 && m.body.counts.ok === 1,
  '元数据计数：缺 1 / 不全 1 / 已跳过 1 / 完整 1');
const missGroup = m.body.groups.find((g) => g.key === 'missing');
ok(!!missGroup && missGroup.items.length === 1 && missGroup.items[0].name === '3-nometa.pdf', '缺基础记录的文献单独成组');
const incomp = m.body.groups.find((g) => g.items.some((it) => it.name === '2-incomplete.pdf'));
ok(!!incomp && !incomp.items.some((it) => it.name === '1-good.pdf' || it.name === '4-skip.pdf'), '待补组只含作者/年份不全的文献');
ok(m.body.groups.reduce((n, g) => n + g.count, 0) === m.body.counts.missing + m.body.counts.incomplete, '分组计数之和 = 缺 + 不全');
ok(Array.isArray(m.body.skipped) && m.body.skipped.length === 1 && m.body.skipped[0].name === '4-skip.pdf'
  && m.body.skipped[0].topic === topic && m.body.skipped[0].title === 'Skip', '已跳过文献带主题/文件名/标题独立返回，供清单折叠展示');
ok(m.body.groups.every((g) => !g.items.some((it) => it.name === '4-skip.pdf')), '已跳过文献不进入待补分组，只通过 skipped 展示');

// 2) 全文索引逐篇清单
const f = await call(route, 'GET', '/api/fulltext/issues');
ok(f.status === 200 && f.body.ok === true, '全文索引清单返回 200');
ok(f.body.total === 4 && f.body.indexed === 1 && f.body.failed === 1 && f.body.todo === 2, '索引计数：已建 1 / 未收录 1 / 未建 2');
const failGroup = f.body.groups.find((g) => g.key === 'failed');
ok(!!failGroup && failGroup.label === '未收录' && failGroup.items.length === 1 && failGroup.items[0].name === '2-incomplete.pdf', '未收录单独成组');
ok(!!failGroup && /扫描件/.test(failGroup.items[0].reason || ''), '未收录附上可读的失败原因');
const todoGroup = f.body.groups.find((g) => g.key === 'todo');
ok(!!todoGroup && todoGroup.items.length === 2 && todoGroup.items.some((it) => it.name === '3-nometa.pdf') && todoGroup.items.some((it) => it.name === '4-skip.pdf'), '没进索引的文献都列在未建组');
ok(f.body.groups.reduce((n, g) => n + g.count, 0) === f.body.failed + f.body.todo, '索引分组计数之和 = 未收录 + 未建');
ok(f.body.built === true && f.body.building === false && f.body.chars === 100, '带回任务状态供面板展示');

if (failed) {
  console.error(`\n${failed} 项清单接口自测失败`);
  process.exitCode = 1;
} else {
  console.log('\n清单接口自测全部通过');
}
