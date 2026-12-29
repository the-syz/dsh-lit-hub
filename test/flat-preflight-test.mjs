// 散装（未建专题）目录：预检计数、纳管校验与自动建库向导触发条件。
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-flat-dshhome-'));

const { preflight } = await import('../dist/library.js');
const { registerRoutes } = await import('../dist/host.js');

let pass = 0;
const ok = (cond, label) => {
  if (!cond) throw new Error('FAIL ' + label);
  pass += 1;
};

const flat = mkdtempSync(join(tmpdir(), 'lit-hub-flat-'));
for (const name of ['1-Flow in a channel.pdf', '2-Heat transfer study.pdf', '3-Deposit growth.pdf', '4-Fault diagnosis.pdf']) {
  writeFileSync(join(flat, name), '%PDF-1.4');
}
writeFileSync(join(flat, 'notes.txt'), 'not a paper');
writeFileSync(join(flat, '5-Translation-en.pdf'), '%PDF-1.4');

let r = preflight(flat);
ok(r.exists && r.isDir, 'preflight: 目录存在');
ok(r.topics === 0, 'preflight: 散装目录没有专题');
ok(r.papers === 4, 'preflight: 根目录 PDF 计入文献总数');
ok(r.flatPapers === 4, 'preflight: 散装 PDF 单独计数');
ok(r.missingMeta === 4, 'preflight: 散装 PDF 缺 meta 计数');
ok(r.looksLikeLibrary === true, 'preflight: 散装 PDF 目录可被纳管');
ok(r.sample.length === 3 && r.sample.includes('1-Flow in a channel.pdf'), 'preflight: 示例包含根目录文件');

// 专题下已有文献 + 根目录散装：两边都算，但散装数仅统计根目录。
mkdirSync(join(flat, 'Heat transfer'), { recursive: true });
writeFileSync(join(flat, 'Heat transfer', '1-a.pdf'), '%PDF-1.4');
writeFileSync(join(flat, 'Heat transfer', '1-a.meta.json'), '{}');
r = preflight(flat);
ok(r.topics === 1 && r.papers === 5 && r.flatPapers === 4 && r.missingMeta === 4, 'preflight: 专题 + 散装合并计数');

// 全新的散装目录：不点「仍然纳入」直接 POST /api/adopt 也应成功，并触发建库向导。
const fresh = mkdtempSync(join(tmpdir(), 'lit-hub-flat-fresh-'));
for (const name of ['1-Flow.pdf', '2-Heat.pdf', '3-Fouling.pdf']) writeFileSync(join(fresh, name), '%PDF-1.4');

const routes = [];
const ctx = {
  webServer: { register: (x) => { routes.push(x); return () => {}; } },
  connection: { requestRejection: () => undefined },
  effect: (fn) => { const d = fn(); return d; },
};
registerRoutes(ctx, {});
const route = routes[0];
function call(method, path, body) {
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

const bad = await call('POST', '/api/adopt', { path: join(fresh, 'nope') });
ok(bad.status === 400, 'adopt: 不存在的目录仍拒绝');

const pre = await call('POST', '/api/preflight', { path: fresh });
ok(pre.status === 200 && pre.body.report.papers === 3 && pre.body.report.flatPapers === 3, 'route preflight: 散装 3 篇');

const adopted = await call('POST', '/api/adopt', { path: fresh });
ok(adopted.status === 200, 'adopt: 散装目录无需 force 即可纳管');
ok(adopted.body.status === 'ready' && adopted.body.libraryRoot === fresh, 'adopt: 返回 ready 状态');
ok(adopted.body.organize && adopted.body.organize.flatCount === 3, 'adopt: organize 报告 3 篇散装');
ok(adopted.body.organize.needsOrganize === true && adopted.body.organize.needsInit === true, 'adopt: 自动建库向导条件成立');
ok(adopted.body.report.papers === 3 && adopted.body.report.flatPapers === 3, 'adopt: report 保留散装计数');

const state = await call('GET', '/api/organize/state');
ok(state.status === 200 && state.body.needsOrganize === true && state.body.flatCount === 3, 'organize/state 可进入平铺整理');

// 纳管后直接走一遍「散装 → 生成分组方案 → 确认应用」，文件应全部离开根目录。
const proposed = await call('POST', '/api/organize/propose', { mode: 'flat' });
ok(proposed.status === 200 && proposed.body.ok && proposed.body.started === true, 'organize/propose: 已启动');
let job = null;
for (let i = 0; i < 200; i += 1) {
  job = await call('GET', '/api/organize/job');
  if (!job.body.job?.running) break;
  await new Promise((resolve) => setTimeout(resolve, 50));
}
ok(job.status === 200 && job.body.job && job.body.job.running === false && !job.body.job.error, 'organize/job: 方案生成完成 ' + JSON.stringify(job.body && job.body.job));
const gotPlan = await call('GET', '/api/organize/plan');
const plan = gotPlan.body.plan;
ok(gotPlan.status === 200 && plan && plan.items.length === 3 && plan.groups.length >= 1, 'organize/plan: 3 篇全部分组');
ok(plan.items.every((it) => it.from === 'flat' && it.group), 'organize/plan: 每篇都有分组');
const applied = await call('POST', '/api/organize/apply', { groups: plan.groups.map((g) => ({ id: g.id, name: g.name })) });
ok(applied.status === 200 && applied.body.ok === true && applied.body.moved === 3, 'organize/apply: 成功移动 3 篇');
ok(applied.body.organize && applied.body.organize.flatCount === 0, 'organize/apply: 根目录已无散装');
ok(applied.body.library && applied.body.library.total === 3, 'organize/apply: 库内识别 3 篇');

console.log(`flat-preflight-test: ${pass} checks passed`);
