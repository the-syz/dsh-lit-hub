// AI 元数据补齐：解析、档位选择、只填空白字段、失败计数
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aiBackfill, buildPrompt, parseMetaReply, pickEffort } from '../dist/ai-meta.js';
import { readMeta } from '../dist/library.js';

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('  ok   ' + name); }
  else { fail += 1; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

console.log('pickEffort');
ok('空数组返回 undefined', pickEffort([]) === undefined);
ok('优先 off', pickEffort([{ id: 'high' }, { id: 'off' }, { id: 'low' }]) === 'off');
ok('没有精确档取包含 low', pickEffort(['high-2', 'low-2']) === 'low-2');
ok('都不认识取最后一项', pickEffort(['a', 'b']) === 'b');
ok('字符串数组也支持', pickEffort(['medium', 'minimal']) === 'minimal');

console.log('parseMetaReply');
ok('裸 JSON', JSON.stringify(parseMetaReply('{"authors":["Wang, Dong"],"year":2019,"venue":"Value Engineering","doi":"10.14018/j.cnki.cn13-1085/n.2019.04.036"}')) === JSON.stringify({ authors: ['Wang, Dong'], year: 2019, venue: 'Value Engineering', doi: '10.14018/j.cnki.cn13-1085/n.2019.04.036' }));
ok('代码块包裹', parseMetaReply('```json\n{"authors":["李思远"],"year":2007}\n```').authors[0] === '李思远');
ok('字符串作者拆分', parseMetaReply('{"authors":"张三, 李四"}').authors.length === 2);
ok('doi 去前缀', parseMetaReply('{"doi":"https://doi.org/10.1000/ABC."}').doi === '10.1000/ABC');
ok('非法 doi 丢弃', parseMetaReply('{"doi":"not-a-doi","year":2000}').doi === null);
ok('年份越界丢弃', parseMetaReply('{"year":999}') === null);
ok('null 字段说明', parseMetaReply('{"authors":null,"year":null,"venue":null,"doi":null}') === null);
ok('前缀废话也能抠出', parseMetaReply('结果如下：{"year":2020} 以上。').year === 2020);
ok('非 JSON 返回 null', parseMetaReply('没有找到元数据') === null);

console.log('buildPrompt');
const prompt = buildPrompt('14-管壳式换热器.pdf', 'x '.repeat(5000));
ok('带文件名', prompt.includes('14-管壳式换热器.pdf'));
ok('正文截断到 6000', prompt.length < 6200);

console.log('aiBackfill');
const root = mkdtempSync(join(tmpdir(), 'lit-hub-ai-'));
const topic = '传热';
mkdirSync(join(root, topic), { recursive: true });
function seed(no, meta) {
  const name = `${no}-paper.pdf`;
  writeFileSync(join(root, topic, name), Buffer.from('%PDF-1.4\n'));
  writeFileSync(join(root, topic, `${no}-paper.meta.json`), JSON.stringify(meta, null, 2));
  return name;
}
seed('1', { schema_version: 1, identity: { sha256: 'a'.repeat(64), size: 10, title: 'Paper One' }, archive: { archive_no: '1', topic, category: '传热', local_path: `${topic}/1-paper.pdf` } });
seed('2', { schema_version: 1, identity: { sha256: 'b'.repeat(64), size: 10, title: 'Paper Two', authors: ['已有, 作者'], year: 2001 }, archive: { archive_no: '2', topic, category: '传热', local_path: `${topic}/2-paper.pdf` } });

const replies = [
  '{"authors":["Wang, Dong","Wang, Tianhao"],"year":2019,"venue":"价值工程","doi":null}',
  '瞎编的一样东西',
];
let callIndex = 0;
const captured = [];
const llm = {
  stream(options) {
    captured.push(options);
    const text = replies[Math.min(callIndex, replies.length - 1)];
    callIndex += 1;
    return (async function* gen() {
      yield { type: 'block-start', index: 0, blockType: 'text' };
      yield { type: 'text-delta', index: 0, text };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  },
};
const extract = async () => ({ text: 'Example process modeling. Jane Doe, John Smith. 2020. '.repeat(3) });
const verify = async () => null;

const result = await aiBackfill(root, { llm, provider: 'deepseek-account', model: 'deepseek-flash', effort: 'off', extract, verify });
ok('只处理缺作者/年份的 1 篇', result.tried === 1, JSON.stringify(result));
ok('更新 1 篇', result.updated === 1);
ok('传了推理档', captured[0] && captured[0].reasoningEffort === 'off');
ok('消息结构是 text block', Array.isArray(captured[0].messages) && captured[0].messages[0].content[0].type === 'text');

const m1 = readMeta(root, topic, '1-paper.pdf');
ok('作者写入', Array.isArray(m1.identity.authors) && m1.identity.authors[0] === 'Wang, Dong');
ok('年份写入', m1.identity.year === 2019);
ok('来源记 ai', Array.isArray(m1.identity.meta_source) && m1.identity.meta_source.includes('ai'));
const m2 = readMeta(root, topic, '2-paper.pdf');
ok('已有作者不被覆盖', m2.identity.authors[0] === '已有, 作者');
ok('已有年份不动', m2.identity.year === 2001);

// 缺作者的第二篇（年份有、作者缺）→ 模型给垃圾 → 计失败且不写盘
seed('3', { schema_version: 1, identity: { sha256: 'c'.repeat(64), size: 10, title: 'Paper Three' }, archive: { archive_no: '3', topic, category: '传热', local_path: `${topic}/3-paper.pdf` } });
callIndex = 0;
const bad = { stream() { return (async function* g() { yield { type: 'text-delta', index: 0, text: '抱歉我不知道' }; })(); } };
const r2 = await aiBackfill(root, { llm: bad, provider: 'p', model: 'm', extract, verify });
ok('没有新字段算失败', r2.failed >= 1 && r2.updated === 0, JSON.stringify(r2));
const m3 = readMeta(root, topic, '3-paper.pdf');
ok('失败不写 meta', !m3.identity.authors);

// 首页取不到文字
const r3 = await aiBackfill(root, { llm, provider: 'p', model: 'm', extract: async () => ({ text: '' }), verify });
ok('扫描件计入 noText', r3.noText >= 1, JSON.stringify(r3));

// 有转录稿时优先用转录稿（扫描件靠它才有文字）
seed('4', { schema_version: 1, identity: { sha256: 'd'.repeat(64), size: 10, title: 'Paper Four' }, archive: { archive_no: '4', topic, category: '传热', local_path: `${topic}/4-paper.pdf` } });
writeFileSync(join(root, topic, '4-paper.txt'), '真实转录文本：作者写的是 Wang Dong 与 Wang Tianhao，发表于 2019 年价值工程。'.repeat(4));
let extractCalls = 0;
callIndex = 0;
const r4 = await aiBackfill(root, {
  llm,
  provider: 'p',
  model: 'm',
  extract: async () => { extractCalls += 1; return { text: '' }; },
  verify,
});
ok('只为没有转录稿的那篇抽 PDF', extractCalls === 1, 'calls=' + extractCalls);
ok('转录稿计入 fromTranscript', r4.fromTranscript >= 1, JSON.stringify(r4));
ok('转录稿也能补出字段', r4.updated >= 1, JSON.stringify(r4));

// llm 缺失
let threw = false;
try { await aiBackfill(root, { provider: 'p', model: 'm' }); } catch { threw = true; }
ok('没有 llm 时抛错', threw);

console.log(`\n${pass} pass / ${fail} fail`);
process.exitCode = fail ? 1 : 0;
