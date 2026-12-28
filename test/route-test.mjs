// 路由自测：用假的 req/res 走一遍 registerRoutes 的 handler。
// 只验证 host.js 的分发/返回，不涉及浏览器。
import { registerRoutes } from '../dist/host.js';

function makeCtx(connection) {
  const routes = [];
  return {
    ctx: {
      webServer: { register: (r) => { routes.push(r); return () => {} } },
      connection,
      effect: (fn) => { const d = fn(); return d },
    },
    routes,
  };
}

function call(route, method, path, body) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end(buf) { chunks.push(buf ?? ''); resolve({ status: this.status, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') }) },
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

// 测试全程使用临时的 DSH_HOME：绝不读写真实的 ~/.dsh/lit-hub/local.json。
// （dshHome() 每次调用时才读环境变量，所以在任何请求之前设置即可。）
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-dshhome-'));

const { ctx, routes } = makeCtx({ requestRejection: () => undefined });
registerRoutes(ctx, {});
const route = routes[0];

// 用临时库，别碰真实文献库
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const root = mkdtempSync(join(tmpdir(), 'lit-hub-route-'));
mkdirSync(join(root, '换热器设计与强化传热'), { recursive: true });
writeFileSync(join(root, '换热器设计与强化传热', '1-a.pdf'), 'x');
writeFileSync(join(root, '换热器设计与强化传热', '1-a.meta.json'), JSON.stringify({
  schema_version: 1,
  identity: { title: 'a', sha256: 'y'.repeat(64) },
  archive: { archive_no: '1', topic: '换热器设计与强化传热', category: '传热', local_path: join(root, '换热器设计与强化传热', '1-a.pdf') },
  provenance: { managed_by: 'lit-hub', source: 'p0-migration' },
}));
const steps = [
  ['GET', '/api/state'],
  ['POST', '/api/preflight', { path: root }],
  ['POST', '/api/preflight', { path: 'E:/nope/xyz' }],
  ['POST', '/api/adopt', { path: 'E:/nope/xyz' }],
  ['POST', '/api/adopt', { path: root, force: true }],
  ['POST', '/api/platforms', { reference: 'bibtex' }],
  ['GET', '/api/state'],
  ['POST', '/api/taxonomy/suggest', {}],
  ['GET', '/api/library/ai-models'],
  ['GET', '/api/organize/state'],
  ['POST', '/api/organize/onboarded', { value: true }],
  ['POST', '/api/organize/probe', { path: root }],
  ['GET', '/api/organize/job'],
  ['GET', '/api/organize/plan'],
  ['GET', '/api/library/meta-plan'],
  ['GET', '/api/library/meta-issues'],
  ['POST', '/api/library/meta-skip', { topic: '换热器设计', name: '1-a.pdf', skip: true }],
  ['POST', '/api/library/meta-fields', { topic: '换热器设计', name: '1-a.pdf', fields: { authors: '张三, 李四', year: '2020' } }],
  ['POST', '/api/library/meta-skip-group', { group: 'nonpaper' }],
  ['POST', '/api/library/meta-batch', { action: 'skip', items: [{ topic: '换热器设计', name: '1-a.pdf' }] }],
  ['POST', '/api/library/meta-batch', { action: 'unskip', items: [{ topic: '换热器设计', name: '1-a.pdf' }] }],
  ['POST', '/api/library/meta-batch', { action: 'ai', items: [{ topic: '换热器设计', name: '1-a.pdf' }] }],
  ['POST', '/api/library/meta-batch', { action: 'nope', items: [{ topic: 'x', name: 'y.pdf' }] }],
  ['POST', '/api/library/meta-ai-one', { topic: '换热器设计', name: '1-a.pdf' }],
  ['GET', '/api/cite/preview?limit=2'],
  ['GET', '/api/cite/preview?format=ris&limit=1'],
  ['POST', '/api/zotero/attach-missing'],
  ['GET', '/api/storage'],
  ['POST', '/api/cleanup', { dryRun: true }],
  ['GET', '/api/cite/state'],
  ['POST', '/api/cite/remove', {}],
  ['POST', '/api/cite/build', {}],
    ['GET', '/api/search?q=1-a'],
  ['GET', '/api/search?q='],
  ['GET', '/api/search?q=zzz&limit=1'],
  ['POST', '/api/taxonomy', { enabled: true, categories: [{ name: '热科学', topics: ['换热器设计与强化传热'] }], topicKeywords: { '换热器设计与强化传热': ['cfd'] } }],
  ['POST', '/api/topic/rename', { from: '换热器设计与强化传热', to: '换热器设计' }],
  ['POST', '/api/topic/rename', { from: '不存在', to: 'x' }],
  ['GET', '/api/inbox'],
  ['POST', '/api/inbox/ignore', { names: [] }],
  ['POST', '/api/inbox/register', { items: [] }],
  ['GET', '/api/paper?topic=换热器设计&name=1-a.pdf'],
  ['GET', '/api/paper?topic=换热器设计&name=不存在.pdf'],
  ['POST', '/api/paper/move', { topic: '换热器设计', name: '1-a.pdf', to: '不存在的专题' }],
  ['GET', '/api/settings/ima'],
  ['GET', '/api/ima/job'],
  ['GET', '/api/ima/kbs'],
  ['GET', '/api/ima/issues'],
  ['POST', '/api/ima/mark', { rows: [] }],
  ['POST', '/api/ima/mark', {}],
  ['GET', '/api/platform/issues?platform=zotero'],
  ['GET', '/api/platform/issues?platform=ima'],
  ['POST', '/api/platform/sync', { platform: 'ima' }],
  ['POST', '/api/platform/sync', { platform: 'zotero', items: [{ topic: '不存在', name: 'x.pdf' }] }],
  // 决定接口：跳过 → 重新排队 → 缺参数报错
  ['POST', '/api/paper/decide', { topic: '换热器设计', name: '1-a.pdf', platform: 'zotero', decision: 'skip' }],
  ['GET', '/api/platform/issues?platform=zotero'],
  ['POST', '/api/paper/decide', { topic: '换热器设计', name: '1-a.pdf', platform: 'zotero', decision: 'retry' }],
  ['GET', '/api/paper/session?topic=换热器设计&name=1-a.pdf'],
  ['GET', '/api/reader-info'],
  ['GET', '/api/reader-settings'],
  ['GET', '/api/platforms'],
  ['POST', '/api/platforms', { reference: 'zotero' }],
  ['POST', '/api/platforms', { knowledge: { ima: true } }],
  ['POST', '/api/platforms', { index: false }],
  ['GET', '/api/platforms'],
  ['POST', '/api/paper/decide', { topic: '换热器设计', name: '1-a.pdf', decision: '' }],
  ['GET', '/api/settings/obsidian'],
  ['GET', '/api/obsidian/vaults'],
  ['POST', '/api/settings/obsidian', { vaultPath: 'E:/nope/not-a-vault' }],
  ['POST', '/api/obsidian/rebuild', {}],
  ['POST', '/api/obsidian/open', { topic: '换热器设计', name: '1-a.pdf' }],
  ['GET', '/api/platform/issues?platform=obsidian'],
  ['GET', '/api/fulltext/status'],
  ['GET', '/api/fulltext/issues'],
  ['GET', '/api/search/fulltext?q=test'],
  ['POST', '/api/fulltext/build', { force: true }],
  ['GET', '/api/settings/endnote'],
  ['POST', '/api/settings/endnote', { libraryPath: 'E:/x/not-enl.pdf' }],
  ['POST', '/api/settings/endnote', { xmlPath: '' }],
  ['POST', '/api/endnote/export-ris', {}],
  ['GET', '/api/endnote/search?q=a'],
  ['POST', '/api/endnote/import-xml', {}],
];
for (const [m, p, b] of steps) {
  const r = await call(route, m, p, b);
  const body = r.body;
  // 会话 id 必须与伴读（vendored）同一套：dpr-<base64url(topic/name)>
  // 划词提问走的是伴读自己的 /api/ask，它用同样的公式算 sessionId；两边不一致就会各聊各的。
  // 平台模型：describe() 的 platforms 必须是数组（旧版是 {reference, knowledge} 对象）
  if (body.platforms !== undefined) {
    const okShape = Array.isArray(body.platforms) && body.platformState && typeof body.platformState.referenceType === 'string'
    console.log('PLATFORMS_SHAPE', okShape ? 'ok' : 'FAIL', okShape ? '' : JSON.stringify(body.platforms))
    if (!okShape) process.exitCode = 1
  }
  if (body.requirements !== undefined) {
    const q = body.requirements
    const okReq = q && typeof q.library === 'boolean' && typeof q.zotero === 'boolean' && typeof q.ima === 'boolean'
      && typeof q.metaPending === 'number' && typeof q.needZotero === 'boolean' && typeof q.needIma === 'boolean'
    console.log('REQUIREMENTS_SHAPE', okReq ? 'ok' : 'FAIL', okReq ? '' : JSON.stringify(q))
    if (!okReq) process.exitCode = 1
  }
  if (body.cite && body.cite.built) {
    const okBuilt = body.cite.total >= 1 && Boolean(body.cite.bibPath)
    console.log('CITE_ON_SWITCH', okBuilt ? 'ok' : 'FAIL', body.cite.total)
    if (!okBuilt) process.exitCode = 1
  }
  if (body.prefix !== undefined) {
    const want = 'dpr-' + Buffer.from('换热器设计/1-a.pdf', 'utf8').toString('base64url');
    const ok = body.prefix === want;
    console.log('SESSION_ID_PARITY', ok ? 'ok' : 'FAIL', body.prefix === want ? '' : body.prefix + ' != ' + want);
    if (!ok) process.exitCode = 1;
  }
  const brief = body.library
    ? { status: body.status, root: body.libraryRoot, total: body.library.total, cats: body.library.categories.map((c) => c.name + ':' + c.count) }
    : body.items ? { inbox: body.items.length }
    : body.results ? { results: body.results.length }
    : body.report
      ? { report: { exists: body.report.exists, papers: body.report.papers, topics: body.report.topics, looksLikeLibrary: body.report.looksLikeLibrary } }
      : body;
  console.log(m, p, '→', r.status, JSON.stringify(brief).slice(0, 300));
}

