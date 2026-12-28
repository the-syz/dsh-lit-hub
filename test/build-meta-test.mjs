// 首页总览「建立元数据」一键任务 + 最小 meta / 孤儿 meta 路由的隔离测试。
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { registerRoutes } from '../dist/host.js';

let pass = 0;
const ok = (cond, label) => { if (!cond) throw new Error('FAIL ' + label); pass += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-build-home-'));
const routes = [];
// 测试不开模型：llm 服务为空时「建立」只跑规则阶段。
const ctx = {
  webServer: { register: (r) => { routes.push(r); return () => {} } },
  connection: { requestRejection: () => undefined },
  effect: (fn) => fn(),
  get: () => undefined,
};
registerRoutes(ctx, {});
const route = routes[0];
const call = (method, path, body) => new Promise((resolve) => {
  const chunks = [];
  const res = {
    headersSent: false,
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') }) },
  };
  const data = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')];
  let i = 0;
  const req = { method, url: '/lit-hub' + path, headers: { host: '127.0.0.1:61278' }, [Symbol.asyncIterator]() { return { next: async () => (i < data.length ? { value: data[i++], done: false } : { done: true }) } } };
  route.handler(req, res);
});

const root = mkdtempSync(join(tmpdir(), 'lit-hub-build-lib-'));
const topic = '专题甲';
mkdirSync(join(root, topic), { recursive: true });
for (const [no, author] of [['1', 'Author One'], ['2', 'Author Two']]) {
  writeFileSync(join(root, topic, `${no}-p${no}.pdf`), '%PDF-1.4 test');
  writeFileSync(join(root, topic, `${no}-p${no}.meta.json`), JSON.stringify({
    schema_version: 1,
    identity: { title: 'Paper ' + no, authors: [author], year: 2024, doi: '', sha256: String(no).repeat(64) },
    archive: { archive_no: no, topic, category: '默认', local_path: join(root, topic, `${no}-p${no}.pdf`) },
    provenance: { managed_by: 'lit-hub', source: 'p0-migration' },
  }));
}

const adopted = await call('POST', '/api/adopt', { path: root, force: true });
ok(adopted.status === 200, 'adopt temp library');

// ── 「建立元数据」：全是完整记录时规则阶段空跑即结束，不触网 ──
const built = await call('POST', '/api/library/build-meta', {});
ok(built.status === 200 && built.body.ok === true, 'build-meta accepted');
ok(built.body.job && built.body.job.stage === 'build' && built.body.job.running === true, 'job starts in build stage');
let job = null;
for (let i = 0; i < 100; i += 1) {
  const polled = await call('GET', '/api/library/backfill-job');
  job = polled.body.job;
  if (!job.running) break;
  await sleep(25);
}
ok(job && job.running === false, 'build job finishes');
ok(!job.error, 'build job has no error');
ok(job.result && job.result.stillMissing === 0, 'nothing left missing');
ok(Array.isArray(job.result.stages) && job.result.stages.length === 3, 'three rule stages ran');
ok(job.result.ai === null, 'AI stage skipped when no llm service');
const after = await call('GET', '/api/state');
ok(after.body.statusSummary.meta.ok === 2, 'summary still shows both complete');
ok(!after.body.jobs.some((j) => j.id === 'meta'), 'meta job no longer listed as running');

// ── 缺 meta 的 PDF：最小 meta 补建路由可用（此前 root 未定义会 400） ──
writeFileSync(join(root, topic, '3-p3.pdf'), '%PDF-1.4 test');
const filled = await call('POST', '/api/library/backfill-metas', {});
ok(filled.status === 200 && filled.body.ok === true, 'backfill-metas succeeds: ' + JSON.stringify(filled.body).slice(0, 300));
ok(filled.body.filled === 1 && existsSync(join(root, topic, '3-p3.meta.json')), 'minimal meta written');

// ── 孤儿 meta 清理路由可用 ──
writeFileSync(join(root, topic, '9-gone.meta.json'), JSON.stringify({ identity: { title: 'orphan' } }));
const cleaned = await call('POST', '/api/library/clean-orphans', {});
ok(cleaned.status === 200 && cleaned.body.ok === true, 'clean-orphans succeeds');
ok(cleaned.body.moved === 1 && !existsSync(join(root, topic, '9-gone.meta.json')), 'orphan meta moved out of topic');

console.log(`build-meta-test: ${pass} checks passed`);
