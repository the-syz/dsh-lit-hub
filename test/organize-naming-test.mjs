// 建库向导的模型起名：流式协议解析、短名截断、失败可观测
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { proposePlan } from '../dist/organize.js';

let pass = 0;
const ok = (cond, label) => {
  if (!cond) throw new Error('FAIL ' + label);
  pass += 1;
};

const titles = [
  '1-Heat exchanger fouling study.pdf',
  '2-Heat exchanger fouling performance.pdf',
  '3-Heat exchanger neural network fault diagnosis.pdf',
  '4-Heat exchanger machine learning fault diagnosis.pdf',
  '5-Corrosion prediction algorithm.pdf',
  '6-Corrosion optimization method.pdf',
  '7-Energy system forecast.pdf',
  '8-Energy system optimization.pdf',
];
const root = mkdtempSync(join(tmpdir(), 'org-naming-'));
for (const name of titles) writeFileSync(join(root, name), '%PDF-1.4 test');

function chunksOf(payload) {
  const text = JSON.stringify(payload);
  const mid = Math.floor(text.length / 2);
  return [
    { type: 'text-delta', text: text.slice(0, mid) },
    { type: 'text-delta', text: text.slice(mid) },
    // 真实 harness 在 text-delta 之后还会给一次完整 block-end，过去这里被重复追加导致 JSON 损坏
    { type: 'block-end', block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ];
}

function fakeLlm(chunks) {
  return {
    stream() {
      return (async function* () {
        for (const c of chunks) yield c;
      })();
    },
  };
}

const payload = {
  groups: Array.from({ length: 12 }, (_, i) => ({
    index: i + 1,
    name: i === 0 ? '换热器传热与污垢性能研究分析' : '换热设备智能故障诊断',
    keywords: ['heat', 'exchanger', 'fouling'],
    description: 'desc',
  })),
};

// 1) 文本增量 + block-end 完整文本同时存在：不能把 JSON 拼两份，模型名生效且截到 10 字
const plan = await proposePlan(root, { mode: 'flat', llm: fakeLlm(chunksOf(payload)), provider: 'test', model: 'fake' });
ok(plan.named_by === 'llm', 'llm naming wins when stream has text-delta and block-end');
ok(!plan.naming_error, 'successful naming has no error');
ok(plan.groups.length >= 2, 'test fixture forms multiple clusters');
ok(plan.groups.every((g) => Array.from(g.name).length <= 10 && g.name.length > 0), 'generated group names are 1..10 chars');
ok(Array.from(plan.groups[0].name).length === 10, 'long model names are truncated to 10 chars');
ok(!plan.groups.some((g) => /^分组 \d+$/.test(g.name)), 'llm naming does not fall back to placeholder names');

// 2) 只有 block-end（非流式适配器）也能拿到名字
const text = JSON.stringify({ groups: [{ index: 1, name: '能源系统', keywords: ['energy'], description: 'd' }] });
const plan2 = await proposePlan(root, {
  mode: 'flat',
  llm: fakeLlm([{ type: 'block-end', block: { type: 'text', text } }, { type: 'finish', reason: { kind: 'stop' } }]),
  provider: 'test',
  model: 'fake',
});
ok(plan2.named_by === 'llm' && plan2.groups.some((g) => g.name === '能源系统'), 'block-end-only stream works');

// 3) 模型失败时优雅回退，名字仍不超过 10 字，并记录失败原因
const badLlm = {
  stream() {
    return (async function* () {
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'model exploded' } } };
    })();
  },
};
// 用全新的目录（没有上一次的模型方案可复用），验证真正的回退路径
const rootFail = mkdtempSync(join(tmpdir(), 'org-fail-'));
for (const name of titles) writeFileSync(join(rootFail, name), '%PDF-1.4 test');
const plan3 = await proposePlan(rootFail, { mode: 'flat', llm: badLlm, provider: 'test', model: 'fake' });
ok(plan3.named_by === 'heuristic', 'failed naming marks heuristic');
ok(typeof plan3.naming_error === 'string' && plan3.naming_error.includes('model exploded'), 'failed naming records the reason');
ok(plan3.groups.every((g) => Array.from(g.name).length <= 10 && g.name.length > 0), 'heuristic names also stay within 10 chars');
ok(new Set(plan3.groups.map((g) => g.name)).size === plan3.groups.length, 'heuristic names are unique');

// 4) 同一次方案里模型给出重复名字：专题名去重且仍不超过 10 字
const dupPayload = {
  groups: [1, 2, 3].map((i) => ({ index: i, name: '换热器研究', keywords: ['heat', 'exchanger', 'fouling'], description: 'd' })),
};
const plan4 = await proposePlan(root, { mode: 'flat', llm: fakeLlm(chunksOf(dupPayload)), provider: 'test', model: 'fake' });
ok(plan4.named_by === 'llm', 'duplicate names still count as llm naming');
ok(new Set(plan4.groups.map((g) => g.name)).size === plan4.groups.length, 'duplicate model names are made unique');
ok(plan4.groups.every((g) => Array.from(g.name).length <= 10), 'deduplicated names stay within 10 chars');

// 5) 回复被截断（常见于推理吃掉输出额度）：第一次截断后自动重试，第二次完整即用模型名
const fullText = JSON.stringify({
  groups: [
    { index: 1, name: '流动传热强化', keywords: ['heat'], description: 'd' },
    { index: 2, name: '智能故障诊断', keywords: ['fault'], description: 'd' },
    { index: 3, name: '能源系统预测', keywords: ['energy'], description: 'd' },
  ],
});
const truncated = '{"groups":[{"index":1,"name":"流动传热强化","keywords":["heat"],"description":"d"},{"index":2,"name":"智能故';
let calls = 0;
const flakyLlm = {
  stream() {
    const body = calls === 0 ? truncated : fullText;
    calls += 1;
    return (async function* () {
      yield { type: 'text-delta', text: body.slice(0, 40) };
      yield { type: 'text-delta', text: body.slice(40) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  },
};
const plan5 = await proposePlan(root, { mode: 'flat', llm: flakyLlm, provider: 'test', model: 'fake' });
ok(calls === 2, 'truncated reply triggers exactly one retry');
ok(plan5.named_by === 'llm' && !plan5.naming_error, 'retry success yields llm names without error');
ok(plan5.groups.some((g) => g.name === '能源系统预测'), 'names from the successful retry are used');

// 6) 两次都截断：已完整的组先用模型名，其余走兜底，不整版降级
let salvageCalls = 0;
const alwaysTruncated = {
  stream() {
    salvageCalls += 1;
    return (async function* () {
      yield { type: 'text-delta', text: truncated };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  },
};
const plan6 = await proposePlan(root, { mode: 'flat', llm: alwaysTruncated, provider: 'test', model: 'fake' });
ok(salvageCalls === 2, 'partial salvage retries once, then keeps the best partial result');
ok(plan6.named_by === 'llm', 'salvaged complete groups count as model names');
ok(plan6.groups[0].name === '流动传热强化', 'first complete group keeps its model name');
ok(plan6.groups.length >= 2 && plan6.groups.every((g) => g.name.length > 0 && Array.from(g.name).length <= 10), 'remaining groups get short fallback names');

// 7) 上次方案是模型起名且成员完全相同：这次模型失败也沿用旧名，不降级成关键词名
const root2 = mkdtempSync(join(tmpdir(), 'org-reuse-'));
for (const name of titles) writeFileSync(join(root2, name), '%PDF-1.4 test');
const fullChunks = [
  { type: 'text-delta', text: fullText.slice(0, 100) },
  { type: 'text-delta', text: fullText.slice(100) },
  { type: 'block-end', block: { type: 'text', text: fullText } },
  { type: 'finish', reason: { kind: 'stop' } },
];
const first = await proposePlan(root2, { mode: 'flat', llm: fakeLlm(fullChunks), provider: 'test', model: 'fake' });
ok(first.named_by === 'llm' && first.groups.length >= 2, 'fresh root gets model names');
const second = await proposePlan(root2, { mode: 'flat', llm: badLlm, provider: 'test', model: 'fake' });
ok(second.named_by === 'llm' && second.reused_names === true, 'previous model names are reused when naming fails');
ok(JSON.stringify(second.groups.map((g) => g.name)) === JSON.stringify(first.groups.map((g) => g.name)), 'reused names match the previous plan');
ok(typeof second.naming_error === 'string' && second.naming_error.includes('model exploded'), 'reuse keeps the failure reason visible');

console.log(`organize-naming-test: ${pass} checks passed`);
