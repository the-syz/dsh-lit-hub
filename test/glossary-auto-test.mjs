import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  autoGlossaryPath,
  glossaryInfo,
  libraryTitles,
  mergeGlossaryGroups,
  normGlossaryTerm,
  parseGlossaryGroups,
  readAuto,
  refreshGlossary,
} from '../dist/glossary-auto.js';
import { loadGlossary } from '../dist/glossary.js';

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (err) {
    results.push(['fail', name + ' → ' + (err && err.message)]);
  }
}

function addPaper(root, topic, stem, title) {
  const dir = join(root, topic);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, stem + '.pdf'), '%PDF-1.4 fake', 'utf8');
  const no = (stem.match(/^\d+/) || ['0'])[0];
  writeFileSync(join(dir, stem + '.meta.json'), JSON.stringify({
    identity: { title, sha256: 'x'.repeat(64), size: 13 },
    archive: { topic, archive_no: no, added_at: new Date().toISOString() },
  }), 'utf8');
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'lit-hub-gloss-'));
  addPaper(root, '机器学习', '134-Physics-Guided Machine Learning', 'Physics-Guided Machine Learning for fouling prediction');
  addPaper(root, '换热器设计与强化传热', '25-结垢预测', '结垢预测方法研究');
  return root;
}

/** 可编程的假 llm：每次 stream 调用按脚本回复 */
function fakeLlm(responses) {
  const calls = [];
  return {
    calls,
    async *stream(options) {
      calls.push(options);
      const raw = responses.length > 1 ? responses.shift() : responses[0];
      yield { type: 'text-delta', text: raw };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
}

await check('normGlossaryTerm 归一横线与空白', () => {
  assert.equal(normGlossaryTerm('Physics–Guided  Model'), 'physics guided model');
  assert.equal(normGlossaryTerm(' 结垢 '), '结垢');
});

await check('parseGlossaryGroups：去代码围栏、对象/数组/对象项', () => {
  const a = parseGlossaryGroups('```json\n{"groups":[["物理引导","physics-guided","physics-informed"]]}\n```');
  assert.deepEqual(a, [['物理引导', 'physics-guided', 'physics-informed']]);
  const b = parseGlossaryGroups('{"glossary":[{"terms":["结垢","fouling"]}]}');
  assert.deepEqual(b, [['结垢', 'fouling']]);
  const c = parseGlossaryGroups('[["换热器","heat exchanger"]]');
  assert.deepEqual(c, [['换热器', 'heat exchanger']]);
  assert.deepEqual(parseGlossaryGroups('not json'), []);
  assert.deepEqual(parseGlossaryGroups('{"groups":[["only one"]]}'), []);
});

await check('parseGlossaryGroups：输出被截断时救回已写完的术语组', () => {
  const truncated = '{"groups":[["换热器","heat exchanger","heat exchangers"],["结垢","污垢","fouling","scaling"],["结晶污垢","crys';
  const got = parseGlossaryGroups(truncated);
  assert.deepEqual(got, [
    ['换热器', 'heat exchanger', 'heat exchangers'],
    ['结垢', '污垢', 'fouling', 'scaling'],
  ]);
  assert.deepEqual(parseGlossaryGroups('{"groups":[["only one"],["a","b"]'), [['a', 'b']]);
  assert.deepEqual(parseGlossaryGroups('{"groups":[["unfinished'), []);
});

await check('首次生成被 max-tokens 截断：仍保存完整组并留痕已覆盖标题', async () => {
  const root = fixture();
  const reply = '{"groups":[["空化","cavitation"],["旋涡","vortex"],["未写完","broken';
  const llm = fakeLlm([reply]);
  const r = await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(r.mode, 'build');
  assert.equal(r.calls, 1);
  assert.equal(r.pending, 0);
  assert.equal(llm.calls[0].maxTokens, 6000, '首次生成应给足输出预算');
  const auto = readAuto(root);
  assert.ok(auto && auto.groups.some((g) => g.includes('空化') && g.includes('cavitation')));
  assert.ok(auto.groups.some((g) => g.includes('旋涡') && g.includes('vortex')));
});

await check('自动词表使用最低推理档，避免思考耗尽 max-tokens', async () => {
  const hostSrc = readFileSync(new URL('../dist/host.js', import.meta.url), 'utf8');
  const start = hostSrc.indexOf('async function pickGlossaryModel(');
  const end = hostSrc.indexOf('\n/**', start);
  const fn = start >= 0 ? hostSrc.slice(start, end) : '';
  assert.ok(fn.includes('pickEffort('), '应查询模型可选推理档');
  assert.ok(!/effort\s*=\s*cur\.reasoningEffort/.test(fn), '不应继承会话里的高推理档');
  assert.ok(fn.includes('if (low) effort = low'), '应固定使用最低推理档');
});

await check('mergeGlossaryGroups：同义词传递合并 + 过滤被内置覆盖组', () => {
  const merged = mergeGlossaryGroups(
    [['physics informed neural network', 'pinn']],
    [['物理引导', 'physics-guided'], ['物理信息神经网络', 'physics informed neural network'], ['结垢', 'fouling']],
    [['物理引导', 'physics-guided', 'physics-informed', 'pinn']],
  );
  // 物理引导组被内置组完全覆盖 → 丢弃；pinn↔physics informed 连通组保留
  assert.ok(!merged.some((g) => g.includes('physics-guided')));
  assert.ok(merged.some((g) => g.includes('pinn') && g.includes('physics informed neural network')));
  assert.ok(merged.some((g) => g.includes('结垢') && g.includes('fouling')));
});

await check('首次：refreshGlossary 全库标题生成词库并落盘', async () => {
  const root = fixture();
  const llm = fakeLlm(['{"groups":[["空化","cavitation"],["旋涡","vortex","swirling"],["方法","method"]]}']);
  const r = await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat', force: false });
  assert.equal(r.mode, 'build');
  assert.equal(r.calls, 1);
  assert.ok(r.groups >= 2, '应保留 2 组新术语：' + JSON.stringify(r));
  assert.equal(r.pending, 0);
  const auto = readAuto(root);
  assert.ok(auto);
  assert.equal(auto.groups.length, r.groups);
  assert.ok(!auto.groups.some((g) => g.includes('method')), '泛词应被过滤');
  assert.equal(auto.seen.length, 2);
  assert.ok(llm.calls[0].system.includes('JSON'));
  assert.ok(llm.calls[0].messages[0].content[0].text.includes('Physics-Guided Machine Learning'));
  // loadGlossary 现在包含自动词表
  const g = loadGlossary(root);
  assert.ok(g.groups.some((x) => x.includes('cavitation')));
  const info = glossaryInfo(root);
  assert.equal(info.built, true);
  assert.equal(info.pending, 0);
});

await check('无新增标题：再次 refresh 不发请求', async () => {
  const root = fixture();
  const llm = fakeLlm(['{"groups":[["空化","cavitation"]]}']);
  await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  const r2 = await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(r2.calls, 0);
  assert.equal(r2.mode, 'none');
  assert.equal(llm.calls.length, 1);
});

await check('新文章入库：只把新增标题送给模型增量补组', async () => {
  const root = fixture();
  const llm = fakeLlm([
    '{"groups":[["空化","cavitation"]]}',
    '{"groups":[["颗粒沉积","particle deposition"],["空化","cavitation","cavitating"]]}',
  ]);
  await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  addPaper(root, '机器学习', '65-故障诊断', '基于深度学习的故障诊断方法');
  assert.equal(glossaryInfo(root).pending, 1);
  const r = await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(r.mode, 'update');
  assert.equal(r.calls, 1);
  assert.equal(r.pending, 0);
  const prompt = llm.calls[1].messages[0].content[0].text;
  assert.ok(prompt.includes('基于深度学习的故障诊断方法'));
  assert.ok(!prompt.includes('Physics-Guided Machine Learning'), '已有标题不应重复送');
  const g = loadGlossary(root);
  assert.ok(g.groups.some((x) => x.includes('particle deposition')));
  assert.ok(g.groups.some((x) => x.includes('cavitation')));
});

await check('模型返回坏内容：build 不落空文件标记、抛错可重试', async () => {
  const root = fixture();
  const llm = fakeLlm(['{}', '{"groups":[["旋涡","vortex"]]}']);
  await assert.rejects(() => refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' }), /术语组/);
  assert.equal(readAuto(root), null, '坏回复不能污染词表文件');
  const r = await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(r.mode, 'build');
  assert.ok(r.groups >= 1);
  assert.equal(r.pending, 0);
});

await check('llm 缺省字段：没有 provider/model 报错', async () => {
  const root = fixture();
  await assert.rejects(() => refreshGlossary(root, { llm: fakeLlm(['{}']), provider: '', model: '' }), /模型/);
});

await check('force=true 重新生成：会调用模型并合并', async () => {
  const root = fixture();
  const llm = fakeLlm([
    '{"groups":[["空化","cavitation"]]}',
    '{"groups":[["旋涡","vortex"]]}',
  ]);
  await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat' });
  const r = await refreshGlossary(root, { llm, provider: 'deepseek', model: 'deepseek-chat', force: true });
  assert.equal(r.mode, 'build');
  assert.equal(r.calls, 1);
  const g = loadGlossary(root);
  assert.ok(g.groups.some((x) => x.includes('cavitation')));
  assert.ok(g.groups.some((x) => x.includes('vortex')));
});

await check('libraryTitles 去重', () => {
  const root = fixture();
  addPaper(root, '其他', '99-dup', '结垢预测方法研究');
  const titles = libraryTitles(root);
  assert.equal(titles.filter((t) => t === '结垢预测方法研究').length, 1);
});

await check('autoGlossaryPath 在 .hub 下', () => {
  const root = fixture();
  assert.ok(autoGlossaryPath(root).endsWith(join('.hub', 'glossary-auto.json')));
  assert.ok(!readAuto(root));
});

const failed = results.filter(([s]) => s !== 'ok');
for (const [s, name] of results) console.log(`${s === 'ok' ? 'PASS' : 'FAIL'} ${name}`);
if (failed.length) {
  console.error(`\n${failed.length} failed`);
  process.exitCode = 1;
} else {
  console.log(`\nglossary-auto-test: ${results.length} passed`);
}
