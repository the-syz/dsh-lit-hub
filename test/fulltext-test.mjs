import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildFulltextIndex,
  fulltextStatus,
  invalidateFulltext,
  isFulltextBuilt,
  queryRegex,
  refreshFulltextIfBuilt,
  searchFulltext,
  tokensOfText,
  ftDir,
} from '../dist/fulltext.js';

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (err) {
    results.push(['fail', name + ' → ' + (err && err.message)]);
  }
}

function addTextPaper(root, topic, stem, text, pages) {
  const dir = join(root, topic);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, stem + '.pdf'), '%PDF-1.4 fake', 'utf8');
  writeFileSync(join(dir, stem + '.txt'), text, 'utf8');
  if (pages) writeFileSync(join(dir, stem + '.pages.json'), JSON.stringify({ pageCount: pages.length, pages }), 'utf8');
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'lit-hub-ft-'));
  const A = 'Example process modeling for a heat exchanger.\n\nSecond page describes fouling and pressure drop.';
  const cut = A.indexOf('\n\n');
  const spansA = [
    { page: 1, start: 0, end: cut },
    { page: 2, start: cut + 2, end: A.length },
  ];
  addTextPaper(root, '换热器设计与强化传热', '3-Example process modeling', A, spansA);
  const B = '第一页讲结垢。\n\n第二页讲结垢预测与 fouling and deposition prediction.';
  addTextPaper(root, '机器学习', '25-结垢预测 fouling prediction', B, [
    { page: 1, start: 0, end: 7 },
    { page: 2, start: 9, end: B.length },
  ]);
  // MinerU 产物（无页码）
  mkdirSync(join(root, '其他'), { recursive: true });
  writeFileSync(join(root, '其他', '40-Mineru only.pdf'), '%PDF-1.4 fake', 'utf8');
  writeFileSync(join(root, '其他', '40-Mineru only.mineru.md'), '# 标题\n\n这里讲机器学习在故障诊断中的应用。', 'utf8');
  return root;
}

await check('tokensOfText 中文 bigram + 英文词', () => {
  const t = tokensOfText('换热器 Heat-Exchanger Fault');
  assert.ok(t.has('c:换热'));
  assert.ok(t.has('c:热器'));
  assert.ok(t.has('w:heat'));
  assert.ok(t.has('w:exchanger'));
  assert.ok(t.has('w:fault'));
});

await check('queryRegex 处理空白与连字符', () => {
  const re = queryRegex('heat exchanger');
  assert.ok(re.test('Heat-Exchanger'));
  re.lastIndex = 0;
  assert.ok(re.test('heat   exchanger'));
  re.lastIndex = 0;
  assert.ok(!re.test('heatexchanger'));
  const zh = queryRegex('结垢预测');
  assert.ok(zh.test('结垢 预测'));
});

await check('未建索引时状态与检索', async () => {
  const root = fixture();
  assert.equal(isFulltextBuilt(root), false);
  assert.equal(fulltextStatus(root).built, false);
  const r = searchFulltext(root, { q: 'heat exchanger' });
  assert.equal(r.built, false);
  assert.equal(r.total, 0);
  // 未建过索引时 refresh 不主动抽
  refreshFulltextIfBuilt(root);
  assert.equal(existsSync(ftDir(root)), false);
});

await check('建索引：3 篇全部进索引并落盘', async () => {
  const root = fixture();
  const st = await buildFulltextIndex(root);
  assert.equal(st.building, false);
  assert.equal(st.docs, 3);
  assert.equal(st.failedCount, 0);
  assert.ok(st.chars > 50);
  assert.ok(st.tokens > 10);
  assert.ok(existsSync(join(ftDir(root), 'docs.json')));
  assert.ok(existsSync(join(ftDir(root), 'tokens.json')));
  const status = fulltextStatus(root);
  assert.equal(status.built, true);
  assert.equal(status.building, false);
  assert.equal(status.docs, 3);
});

await check('英文短语检索：命中 + 页码 + 片段 + 连字符', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  const r = searchFulltext(root, { q: 'heat exchanger' });
  assert.equal(r.built, true);
  assert.equal(r.total, 1);
  const it = r.items[0];
  assert.equal(it.topic, '换热器设计与强化传热');
  assert.ok(it.title.includes('Example process modeling'));
  assert.equal(it.page, 1);
  assert.ok(it.snippet.toLowerCase().includes('heat exchanger'));
  // 第 2 页
  const r2 = searchFulltext(root, { q: 'pressure drop' });
  assert.equal(r2.total, 1);
  assert.equal(r2.items[0].page, 2);
  const r3 = searchFulltext(root, { q: 'pressure drop' });
  assert.equal(r3.total, 1);
  assert.equal(r3.items[0].page, 2);
  assert.ok(existsSync(join(ftDir(root), 'text')));
});

await check('中文检索：命中第二篇，页码映射', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  const r = searchFulltext(root, { q: '结垢预测' });
  assert.equal(r.total, 1);
  assert.equal(r.items[0].page, 2);
  assert.equal(r.items[0].no, '25');
  assert.ok(r.items[0].snippet.includes('结垢'));
});

await check('多词 AND + 专题过滤', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  const both = searchFulltext(root, { q: 'fouling 换热器' });
  assert.equal(both.total, 1);
  assert.equal(both.items[0].no, '3');
  const inOther = searchFulltext(root, { q: 'fouling', topic: '机器学习' });
  assert.equal(inOther.total, 1);
  const inNone = searchFulltext(root, { q: 'fouling', topic: '其他' });
  assert.equal(inNone.total, 0);
});

await check('无命中的词返回空', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  const r = searchFulltext(root, { q: 'zzzzqqqq' });
  assert.equal(r.total, 0);
  assert.deepEqual(r.items, []);
});

await check('MinerU 文本也能搜到（页码默认 1）', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  const r = searchFulltext(root, { q: '故障诊断' });
  assert.equal(r.total, 1);
  assert.equal(r.items[0].no, '40');
  assert.equal(r.items[0].page, 1);
});

await check('增量：新增一篇后重建，只抽新篇', async () => {
  const root = fixture();
  const first = await buildFulltextIndex(root);
  assert.equal(first.extracted, 3);
  addTextPaper(root, '其他', '50-New paper', 'A brand new paper about nanofluid boiling.', [
    { page: 1, start: 0, end: 19 },
    { page: 2, start: 20, end: 45 },
  ]);
  const second = await buildFulltextIndex(root);
  assert.equal(second.docs, 4);
  assert.equal(second.extracted, 1);
  assert.equal(second.reused, 3);
  const r = searchFulltext(root, { q: 'nanofluid boiling' });
  assert.equal(r.total, 1);
  assert.equal(r.items[0].no, '50');
  assert.equal(r.items[0].page, 2);
});

await check('不可抽文本的 PDF 记为失败且不报错', async () => {
  const root = fixture();
  mkdirSync(join(root, '其他'), { recursive: true });
  writeFileSync(join(root, '其他', '60-broken.pdf'), 'not a pdf', 'utf8');
  const st = await buildFulltextIndex(root);
  assert.equal(st.docs, 4);
  assert.equal(st.failedCount, 1);
  assert.ok(st.failed[0].name.includes('60-broken'));
  const r = searchFulltext(root, { q: 'broken' });
  assert.equal(r.total, 0);
});

await check('refreshFulltextIfBuilt 在已建索引时做增量', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  addTextPaper(root, '其他', '70-Added after refresh', 'unique token xylophonequartz here.', [
    { page: 1, start: 0, end: 36 },
  ]);
  refreshFulltextIfBuilt(root);
  // 等后台构建结束
  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => setTimeout(r, 100));
    if (!fulltextStatus(root).building) break;
  }
  invalidateFulltext(root);
  const r = searchFulltext(root, { q: 'xylophonequartz' });
  assert.equal(r.total, 1);
  assert.equal(r.items[0].no, '70');
});

await check('重建 force 会重抽全部', async () => {
  const root = fixture();
  await buildFulltextIndex(root);
  const st = await buildFulltextIndex(root, { force: true });
  assert.equal(st.extracted, 3);
  assert.equal(st.reused, 0);
  const docs = JSON.parse(readFileSync(join(ftDir(root), 'docs.json'), 'utf8'));
  assert.equal(docs.docs.length, 3);
});

await check('跨语言：中文词命中英文正文（物理引导 → physics-guided）', async () => {
  const root = fixture();
  addTextPaper(root, '机器学习', '60-Physics guided PINN', 'This page presents a physics-guided neural network for heat exchanger fouling prediction.');
  addTextPaper(root, '机器学习', '61-中文物理引导', '本文提出物理引导的神经网络用于结垢预测。');
  await buildFulltextIndex(root);
  const zh = searchFulltext(root, { q: '物理引导' });
  assert.ok(zh.total >= 2, '物理引导应同时命中英文与中文两篇');
  const en = zh.items.find((it) => it.no === '60');
  assert.ok(en, '英文 physics-guided 应被中文「物理引导」命中');
  assert.equal(en.page, 1);
  assert.ok(/physics-guided/i.test(en.matchedTerms[0]), 'matchedTerms 应是实际命中的英文词（用于高亮）');
  const enQ = searchFulltext(root, { q: 'physics guided' });
  assert.ok(enQ.items.some((it) => it.no === '61'), '英文查询应命中中文「物理引导」');
});

await check('跨语言：用户词表 .hub/glossary.json 生效', async () => {
  const root = fixture();
  addTextPaper(root, '其他', '70-Custom term', 'This paper discusses quantum annealing optimization.');
  mkdirSync(join(root, '.hub'), { recursive: true });
  writeFileSync(join(root, '.hub', 'glossary.json'), JSON.stringify({ groups: [['量子退火', 'quantum annealing']] }), 'utf8');
  await buildFulltextIndex(root);
  const r = searchFulltext(root, { q: '量子退火' });
  assert.equal(r.total, 1);
  assert.equal(r.items[0].no, '70');
});

const failed = results.filter(([s]) => s !== 'ok');
for (const [s, name] of results) console.log(`${s === 'ok' ? 'PASS' : 'FAIL'} ${name}`);
if (failed.length) {
  console.error(`\n${failed.length} failed`);
  process.exitCode = 1;
} else {
  console.log(`\nfulltext-test: ${results.length} passed`);
}
