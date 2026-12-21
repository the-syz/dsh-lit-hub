// 入库即同步 Zotero 的纯逻辑测试（不联网、不碰真实库）
import assert from 'node:assert/strict';
import { buildLinkedAttachmentItem } from '../dist/zotero.js';
import { isPaperLike, suggestMatchDeep, hintTokens } from '../dist/zotero.js';

const meta = (over) => ({ identity: { title: 'x', ...over } });

console.log('--- isPaperLike');
assert.equal(isPaperLike(meta({ doi: '10.1/abc' })), true, '有 DOI → 论文');
assert.equal(isPaperLike(meta({ parsed_from: 'crossref' })), true, 'Crossref 解析出来 → 论文');
assert.equal(isPaperLike(meta({ venue: 'AIChE Journal', year: 1955, authors: ['N. Zuber'] })), true, '期刊+年+作者 → 论文');
assert.equal(isPaperLike(meta({})), false, '什么都没有 → 不是论文');
assert.equal(isPaperLike(meta({ title: '冷凝器设计 chapter 3 分段计算' })), false, '章节 → 不是论文');
assert.equal(isPaperLike(meta({ title: '第 4 章 传热压降分段计算', year: 2020 })), false, '中文章节 → 不是论文');
console.log('ok');

console.log('--- hintTokens');
assert.deepEqual(hintTokens('Chen_2018_GradNorm_ICML'), ['chen', '2018', 'gradnorm', 'icml']);
assert.deepEqual(hintTokens('普通标题没有下划线'), []);
console.log('ok');

console.log('--- suggestMatchDeep');
const index = {
  items: [
    { key: 'N5SIWPEW', version: 3085, where: 'web', localOnly: false, title: 'GradNorm: Gradient Normalization for Adaptive Loss Balancing in Deep Multitask Networks', doi: '', sha256: [], year: '2018', authors: ['Chen'] },
    { key: 'ZABB5VT1', version: 0, where: 'local', localOnly: true, title: '加氢装置高压换热器的铵盐结晶研究', doi: '', sha256: [], year: '', authors: [] },
  ],
};

const byHint = suggestMatchDeep(meta({ title: 'Chen_2018_GradNorm_ICML', year: 2018 }), index);
assert.equal(byHint?.key, 'N5SIWPEW', '文件名式标题靠 年份+词 命中 GradNorm');
assert.equal(byHint.how, 'hint');
assert.equal(byHint.localOnly, false);

const byTitle = suggestMatchDeep(meta({ title: '加氢装置高压换热器的铵盐结晶研究' }), index);
assert.equal(byTitle?.key, 'ZABB5VT1');
assert.equal(byTitle.localOnly, true, '桌面版独有的条目要标 localOnly');

const none = suggestMatchDeep(meta({ title: 'An Improved Scheme for Determining Heat Transfer Correlations' }), index);
assert.equal(none, null, '对不上就返回 null，不硬凑');
console.log('ok');

console.log('\n全部通过');

// 附件：只挂链接，不复制文件
const att = buildLinkedAttachmentItem('ABCD1234', 'E:/文献库/专题/1-a.pdf');
const attOk = att.itemType === 'attachment' && att.linkMode === 'linked_file' && att.parentItem === 'ABCD1234' && att.path.endsWith('.pdf') && att.contentType === 'application/pdf';
console.log(attOk ? 'ok   linked_file 附件结构正确' : 'FAIL linked_file 附件结构');
if (!attOk) process.exitCode = 1;
