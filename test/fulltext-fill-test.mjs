// 「补齐索引」只处理缺失 / 变化 / 上次失败的篇目；已有有效缓存的文献直接复用，不重抽。
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFulltextIndex, fulltextStatus, searchFulltext, ftDir } from '../dist/fulltext.js';

const DSH = mkdtempSync(join(tmpdir(), 'lit-hub-fill-home-'));
process.env.DSH_HOME = DSH;
const topic = '换热器设计与强化传热';
const root = mkdtempSync(join(tmpdir(), 'lit-hub-fill-'));
const dir = join(root, topic);
mkdirSync(dir, { recursive: true });

let seq = 0;
function addPaper(stem, text, stamp = 'v1') {
  // 内容里带上版本，便于模拟「PDF 变了」；sha 只看 PDF 字节。
  writeFileSync(join(dir, stem + '.pdf'), `%PDF-1.4 fill-test ${stem} ${stamp}\n`, 'utf8');
  if (text !== null) writeFileSync(join(dir, stem + '.txt'), text, 'utf8');
  seq += 1;
  return stem;
}

const A = '10-Heat Exchanger alpha';
const B = '11-Heat Exchanger beta';
const C = '12-Fouling gamma';
addPaper(A, 'Alpha paper about heat exchanger design and pressure drop.');
addPaper(B, 'Beta paper about heat exchanger tubes.');
addPaper(C, 'Gamma paper about fouling prediction.');

// 1) 首次建立：没有旧索引，三篇都要处理。
const first = await buildFulltextIndex(root);
assert.equal(first.mode, 'build');
assert.equal(first.candidates, 3);
assert.equal(first.extracted, 3);
assert.equal(first.reused, 0);
assert.equal(first.docs, 3);
assert.equal(first.done, 3);
assert.equal(first.total, 3);
assert.equal(fulltextStatus(root).mode, 'build');
assert.equal(fulltextStatus(root).lightEnabled, false);

// 2) 无变化时点「补齐」：只读缓存、一篇都不重抽；即使论文旁的 .txt 被删了也应复用已建缓存。
rmSync(join(dir, A + '.txt'));
const noop = await buildFulltextIndex(root);
assert.equal(noop.mode, 'fill', '补齐模式标记为 fill');
assert.equal(noop.candidates, 0, '没有缺失/变化/失败时待处理为 0');
assert.equal(noop.extracted, 0, '已有有效缓存的文献不重抽');
assert.equal(noop.reused, 3);
assert.equal(noop.failedCount, 0);
assert.equal(noop.docs, 3);
assert.equal(noop.total, 3, '完成后 total 恢复为全库篇数');
assert.equal(noop.done, 3);
const statusAfter = JSON.parse(readFileSync(join(ftDir(root), 'status.json'), 'utf8'));
assert.equal(statusAfter.building, false);
assert.equal(statusAfter.candidates, 0);
assert.equal(statusAfter.total, 3);
assert.ok(searchFulltext(root, { q: 'alpha' }).total >= 1, '复用缓存后索引仍可检索');

// 3) 新增一篇：只抽取新增的那一篇。
addPaper('13-New arrival', 'Delta paper discusses compact heat exchanger.');
const plusOne = await buildFulltextIndex(root);
assert.equal(plusOne.candidates, 1);
assert.equal(plusOne.extracted, 1);
assert.equal(plusOne.reused, 3);
assert.equal(plusOne.docs, 4);
assert.ok(searchFulltext(root, { q: 'delta' }).total >= 1);

// 4) 一篇 PDF 内容变化：只重抽变化的那一篇。
addPaper(C, 'Gamma revised edition about fouling and oxidation.', 'v2');
const changed = await buildFulltextIndex(root);
assert.equal(changed.candidates, 1, '只处理内容变化的篇目');
assert.equal(changed.extracted, 1);
assert.equal(changed.reused, 3);
assert.equal(changed.docs, 4);
assert.ok(searchFulltext(root, { q: 'oxidation' }).total >= 1, '变化篇目的新文字进入索引');
assert.equal(searchFulltext(root, { q: 'fouling prediction' }).total, 0, '旧文字被替换');

// 5) 新增扫描件（无文字层）：本地抽不到记为未收录；自动刷新默认不重复重试，显式补齐才重试。
addPaper('14-Scanned paper', null);
const scan = await buildFulltextIndex(root);
assert.equal(scan.candidates, 1);
assert.equal(scan.failedCount, 1);
assert.equal(scan.docs, 5);
const auto = await buildFulltextIndex(root, { retryFailed: false });
assert.equal(auto.candidates, 0, 'retryFailed:false 不把已知失败篇目算进待处理');
assert.equal(auto.extracted, 0);
assert.equal(auto.failedCount, 1, '已知失败仍保留在未收录统计里');
assert.equal(auto.docs, 5);
const retry = await buildFulltextIndex(root);
assert.equal(retry.candidates, 1, '手动补齐时重试上次失败的篇目');
assert.equal(retry.extracted, 1);
assert.equal(retry.failedCount, 1);
assert.equal(retry.docs, 5);
assert.equal(retry.total, 5);

console.log('fulltext-fill-test: all passed');
