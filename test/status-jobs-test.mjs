// 统一状态派生 + /api/state 状态字段 + 任务暂停接口的隔离测试（临时 DSH_HOME / 临时库）。
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { metaStateOf, indexStateOf, readStateOf, summarizeStates, indexReasonText, SYNC_PLATFORMS } from '../dist/status.js';
import { setFulltextPaused, fulltextDocStates } from '../dist/fulltext.js';
import { registerRoutes } from '../dist/host.js';

let pass = 0;
const ok = (cond, label) => { if (!cond) throw new Error('FAIL ' + label); pass += 1; };

// ── 纯函数：逐篇状态 ──
ok(metaStateOf({ hasMeta: false }).state === 'missing', 'no meta -> missing');
ok(metaStateOf({ hasMeta: true, metaSkipped: true }).state === 'skipped', 'meta skipped');
ok(metaStateOf({ hasMeta: true, metaMissing: true }).state === 'incomplete', 'meta incomplete');
ok(metaStateOf({ hasMeta: true, doi: '10.1/x' }).state === 'ok', 'meta ok with doi');
ok(indexStateOf(undefined, { built: false }).state === 'none', 'index none');
ok(indexStateOf(undefined, { built: true }).state === 'pending', 'built without doc -> pending');
ok(indexStateOf(undefined, { building: true }).state === 'pending', 'building without doc -> pending');
ok(indexStateOf({ indexed: true, pages: 3, chars: 100 }).state === 'indexed', 'indexed doc');
ok(indexStateOf({ failed: true, reason: 'no-text' }).state === 'failed', 'failed doc');
ok(indexStateOf({ failed: true, reason: 'no-text' }).detail.includes('扫描件'), 'failure reason is human readable');
ok(indexReasonText('encrypted').includes('密码'), 'encrypted reason');
ok(readStateOf({}).state === 'unread', 'no study -> unread');
const reading = readStateOf({ study: { planned: 5, done: 2, quizzes: 1 } });
ok(reading.state === 'reading' && reading.progress.done === 2 && reading.progress.total === 5, 'reading progress');
ok(readStateOf({ study: { planned: 5, done: 5, quizzes: 0 } }).state === 'done', 'finished plan -> done');
ok(readStateOf({ study: { planned: 0, done: 0, quizzes: 2, lastScore: 3, lastTotal: 5 } }).state === 'tested', 'quiz only -> tested');

const summary = summarizeStates({
  library: { topics: [{ name: 'T', papers: [
    { stem: '1', hasMeta: true, doi: '10.1/a', study: { planned: 2, done: 2, quizzes: 1 } },
    { stem: '2', hasMeta: true, metaSkipped: true },
    { stem: '3', hasMeta: false, study: { planned: 4, done: 1, quizzes: 0 } },
  ] }], syncStats: { zotero: { present: 2, ok: 2, failed: 0, pending: 1, skipped: 0 }, ima: { present: 1, ok: 1, failed: 1 } } },
  fulltext: { built: true },
  ftDocs: new Map([['T/1', { indexed: true, pages: 2, chars: 50 }], ['T/3', { failed: true, reason: 'no-text' }]]),
});
ok(summary.total === 3, 'summary total');
ok(summary.meta.ok === 1 && summary.meta.skipped === 1 && summary.meta.missing === 1, 'summary meta counts');
ok(summary.index.indexed === 1 && summary.index.failed === 1 && summary.index.todo === 1, 'summary index counts');
ok(!('read' in summary) && !('read' in summary.meta) && !('read' in summary.platforms), 'summary no longer counts reading progress');
ok(readStateOf({ study: { planned: 4, done: 1, quizzes: 0 } }).state === 'reading', 'per-paper readState still available for the menu');
ok(summary.platforms.zotero.done === 2 && summary.platforms.ima.failed === 1, 'summary platform counts');
ok(SYNC_PLATFORMS.join(',') === 'zotero,ima,obsidian', 'sync platform list');

// ── 路由：状态字段 + 暂停 ──
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-status-home-'));
const routes = [];
registerRoutes({ webServer: { register: (r) => { routes.push(r); return () => {} } }, connection: { requestRejection: () => undefined }, effect: (fn) => fn() }, {});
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

const root = mkdtempSync(join(tmpdir(), 'lit-hub-status-lib-'));
const topic = '专题甲';
mkdirSync(join(root, topic), { recursive: true });
writeFileSync(join(root, topic, '1-a.pdf'), '%PDF-1.4 test');
writeFileSync(join(root, topic, '1-a.meta.json'), JSON.stringify({
  schema_version: 1,
  identity: { title: 'Paper A', authors: ['Author One'], year: 2024, doi: '10.1000/a', sha256: 'a'.repeat(64) },
  archive: { archive_no: '1', topic, category: '默认', local_path: join(root, topic, '1-a.pdf') },
  provenance: { managed_by: 'lit-hub', source: 'p0-migration' },
}));
writeFileSync(join(root, topic, '1-a.study.json'), JSON.stringify({ plan: [{ title: 's1', status: 'done' }, { title: 's2', status: 'active' }], quizzes: [{ score: 2, total: 3 }] }));
writeFileSync(join(root, topic, '2-b.pdf'), '%PDF-1.4 test');

const adopted = await call('POST', '/api/adopt', { path: root, force: true });
ok(adopted.status === 200, 'adopt temp library');
const st = await call('GET', '/api/state');
ok(st.status === 200 && st.body.status === 'ready', 'state is ready after adopt');
ok(Array.isArray(st.body.jobs), 'state includes jobs array');
const ss = st.body.statusSummary;
ok(ss && ss.total === 2, 'state summary total');
ok(ss.meta.ok === 1 && ss.meta.missing === 1, 'state summary meta');
ok(!('read' in ss), 'state summary omits reading counts');
ok(ss.index.indexed === 0 && ss.index.todo === 2, 'state summary index');
const papers = st.body.library.topics[0].papers;
const p1 = papers.find((p) => p.stem === '1-a');
const p2 = papers.find((p) => p.stem === '2-b');
ok(p1 && p1.metaState && p1.metaState.state === 'ok', 'paper carries metaState');
ok(p1.indexState && p1.indexState.state === 'none', 'paper carries indexState');
ok(p1.readState && p1.readState.state === 'reading' && p1.readState.progress.done === 1, 'paper carries readState');
ok(p2 && p2.metaState.state === 'missing' && p2.readState.state === 'unread', 'second paper states');

const bad = await call('POST', '/api/jobs/pause', { id: 'whatever', paused: true });
ok(bad.status === 400 && bad.body.error, 'unknown job id rejected');
const idleFt = await call('POST', '/api/jobs/pause', { id: 'fulltext', paused: true });
ok(idleFt.status === 409, 'pausing idle fulltext rejected');
const idleMeta = await call('POST', '/api/jobs/pause', { id: 'meta', paused: true });
ok(idleMeta.status === 409, 'pausing idle meta job rejected');
ok(setFulltextPaused(root, true) === null, 'setFulltextPaused is null when not building');
ok(fulltextDocStates(root) instanceof Map, 'fulltextDocStates returns a Map');

console.log(`status-jobs-test: ${pass} checks passed`);
