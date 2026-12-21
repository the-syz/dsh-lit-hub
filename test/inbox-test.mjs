import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { applyRegister, listInbox, planRegister, titleFromName, classifyTopic, nextArchiveNo } from '../dist/inbox.js';
import { scanLibrary, readTaxonomy, readTaxonomyConfig, writeTaxonomy } from '../dist/library.js';

function readTaxonomyConfigLite(dir) { try { return readTaxonomyConfig(dir) } catch { return { categories: [] } } }

const root = path.join(os.tmpdir(), 'lit-hub-inbox-test');
fs.rmSync(root, { recursive: true, force: true });
for (const t of ['换热器设计与强化传热', '机器学习与物理信息建模', '污垢与结垢']) fs.mkdirSync(path.join(root, t), { recursive: true });
fs.mkdirSync(path.join(root, '.hub'), { recursive: true });
fs.mkdirSync(path.join(root, '收件箱'), { recursive: true });
fs.writeFileSync(path.join(root, '.hub', 'taxonomy.json'), JSON.stringify({
  version: 2,
  enabled: true,
  categories: [{ name: '示例大类', topics: ['换热器设计与强化传热', '污垢与结垢', '机器学习与物理信息建模'] }],
  topicKeywords: {
    换热器设计与强化传热: ['heat transfer', 'baffle', 'shell', 'nanofluid', 'condenser', 'heat exchanger'],
    污垢与结垢: ['fouling', 'deposit'],
    机器学习与物理信息建模: ['physics-informed', 'neural network', 'machine learning', 'neural'],
  },
}));

const A = path.join(root, '换热器设计与强化传热', '1-Shell side heat transfer enhancement by baffles.pdf');
const B = path.join(root, '机器学习与物理信息建模', '2-Physics informed neural network for wall temperature.pdf');
fs.writeFileSync(A, 'pdf-A-' + 'x'.repeat(200));
fs.writeFileSync(B, 'pdf-B-' + 'y'.repeat(200));
for (const [topic, name] of [['换热器设计与强化传热', '1-Shell side heat transfer enhancement by baffles.pdf'], ['机器学习与物理信息建模', '2-Physics informed neural network for wall temperature.pdf']]) {
  fs.writeFileSync(path.join(root, topic, name.replace(/\.pdf$/, '.meta.json')), JSON.stringify({ identity: { sha256: 'seed-' + name } }));
}

// inbox contents: one new paper, one duplicate of A, one title with illegal chars
fs.writeFileSync(path.join(root, '收件箱', '47-Experimental study of fouling in plate heat exchanger.pdf'), 'new-1');
fs.writeFileSync(path.join(root, '收件箱', '9-Shell side heat transfer enhancement by baffles.pdf'), fs.readFileSync(A));
fs.writeFileSync(path.join(root, '收件箱', 'Nanofluid: a review?.pdf'), 'new-2');

console.log('--- titleFromName');
for (const n of ['47-Experimental study of fouling.pdf', '9-a_b-c.pdf', 'X:Y?.pdf']) console.log(' ', n, '→', titleFromName(n));

console.log('--- classifyTopic');
for (const t of ['Experimental study of fouling in plate heat exchanger', 'Nanofluid review of shell and tube condenser', 'Physics informed neural network']) console.log(' ', t, '→', classifyTopic(t, readTaxonomy(root)));

console.log('--- listInbox');
const inbox = listInbox(root);
console.log(inbox.map((i) => `${i.name} → ${i.suggestedTopic}`).join('\n'));

console.log('--- planRegister');
const plan = await planRegister(root, inbox.map((i) => ({ name: i.name })));
console.log(plan.map((r) => `${r.action} ${r.name} → ${r.target || ''} ${r.reason || ''}`).join('\n'));

console.log('--- classifyTopic（配置驱动 / 旧 map 兜底）')
{
  const cfg = readTaxonomyConfigLite(root)
  const cases = [
    ['heat transfer analysis in turbulent flow', cfg, '换热器设计与强化传热'],
    ['deposit and fouling behaviour', cfg, '污垢与结垢'],
    ['physics-informed neural network', cfg, '机器学习与物理信息建模'],
    ['研究污垢与结垢特性', { 其他: '其他', 污垢与结垢: '传热' }, '污垢与结垢'],
    ['completely unrelated topic', { 其他: '其他', 污垢与结垢: '传热' }, '其他'],
  ]
  for (const [text, tax, want] of cases) {
    const got = classifyTopic(text, tax)
    console.log('   ', JSON.stringify(text).slice(0, 46), '→', got)
    if (got !== want) { console.log('      FAIL want', want); process.exitCode = 1 }
  }
}

console.log('--- nextArchiveNo', nextArchiveNo(root));

console.log('--- applyRegister');
const results = await applyRegister(root, inbox.map((i) => ({ name: i.name })), { sync: false });
console.log(results.map((r) => `${r.action} ${r.name} → ${r.target || ''} ${r.reason || ''}`).join('\n'));

const lib = scanLibrary(root);
console.log('--- library after', lib.total, 'papers; topics:', lib.topics.map((t) => `${t.name}:${t.count}`).join(' '));
console.log('inbox left:', listInbox(root).length);
console.log('ingested:', fs.existsSync(path.join(root, '.hub', 'ingested')) ? fs.readdirSync(path.join(root, '.hub', 'ingested')) : 'none');

const firstOk = results.find((r) => r.action === 'registered');
const meta = JSON.parse(fs.readFileSync(path.join(root, firstOk.meta_path), 'utf8'));
console.log('--- meta', JSON.stringify(meta.archive));
console.log('meta sha ok:', /^[0-9a-f]{64}$/.test(meta.identity.sha256));
