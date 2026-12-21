// 引导式建库：探测 / 聚类 / 出方案 / 执行 / 撤销
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  UNFILED_TOPIC,
  applyPlan,
  clusterItems,
  detectLayout,
  organizeLogPath,
  proposePlan,
  readPlan,
  undoPlan,
  writePlan,
} from '../dist/organize.js';
import { readTaxonomyConfig, readMeta } from '../dist/library.js';

let pass = 0;
const ok = (cond, label) => {
  if (!cond) throw new Error('FAIL ' + label);
  pass += 1;
};

function makeFlat(items) {
  const root = mkdtempSync(join(tmpdir(), 'org-flat-'));
  for (const [name, title] of items) {
    writeFileSync(join(root, name), '%PDF-1.4 ' + title);
  }
  return root;
}

const titles = [
  ['1-Example study of flow in a channel.pdf', 'Example study of flow in a generic channel'],
  ['2-Numerical simulation of flow fields.pdf', 'Numerical simulation of flow fields in a channel'],
  ['3-Experimental study of particle deposition.pdf', 'Experimental study of particle deposition in a pipe'],
  ['4-Deposit cleaning in plate apparatus.pdf', 'Deposit cleaning in plate apparatus'],
  ['5-Example crystallization study.pdf', 'Example crystallization study of a model compound'],
  ['6-Failure analysis of a model component.pdf', 'Failure analysis of a model component in a test unit'],
  ['7-Physics-informed neural network.pdf', 'Physics-informed neural network for a model system'],
  ['8-Machine learning fault diagnosis.pdf', 'Machine learning based fault diagnosis of a test rig'],
  ['9-Deep learning prediction of deposit growth.pdf', 'Deep learning prediction of deposit growth'],
  ['10-Condition monitoring using vibration.pdf', 'Condition monitoring of a test rig using vibration signals'],
];

// 1) 探测：平铺 10 篇、无专题
const root = makeFlat(titles);
let layout = detectLayout(root);
ok(layout.exists && layout.hasTopics === false, 'layout: 无专题');
ok(layout.flatCount === 10 && layout.needsOrganize === true, 'layout: 平铺 10 篇');
ok(layout.totalPdfs === 10, 'layout: 总数');

// 2) 聚类：至少 2 组、覆盖全部
const items = layout.flatPdfs.map((n) => ({ name: n, title: n.replace(/\.pdf$/i, '') }));
const clusters = clusterItems(items);
ok(clusters.length >= 2, 'cluster: 至少 2 组');
ok(clusters.reduce((a, c) => a + c.idxs.length, 0) === items.length, 'cluster: 覆盖全部');

// 3) 出方案（无 llm → heuristic 起名）
const plan = await proposePlan(root, { mode: 'flat' });
ok(plan.items.length === 10, 'plan: 10 条');
ok(plan.groups.length === clusters.length, 'plan: 分组数一致');
ok(plan.named_by === 'heuristic', 'plan: 来源 heuristic');
ok(plan.items.every((it) => it.from === 'flat' && it.group && it.suggest), 'plan: 每行有 group/suggest');
ok(readPlan(root) !== null, 'plan: 已落盘');

// 4) 改分组名后执行
const groups = plan.groups.map((g, i) => ({ id: g.id, name: i === 0 ? '换热与流动' : g.name }));
const res = applyPlan(root, { groups });
ok(res.ok === true && res.moved === 10, 'apply: 移动 10 篇');
ok(res.failed.length === 0, 'apply: 无失败');
const dirs = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
ok(dirs.includes('换热与流动'), 'apply: 建了分组目录');
ok(readdirSync(root).filter((n) => n.endsWith('.pdf')).length === 0, 'apply: 根目录已清空');
ok(dirs.some((d) => dirs.length > 1 && d !== '换热与流动'), 'apply: 其它分组目录也在');

// 5) 分类配置被写入
const cfg = readTaxonomyConfig(root);
const allTopics = cfg.categories.flatMap((c) => c.topics);
ok(allTopics.includes('换热与流动'), 'taxonomy: 新专题已登记');
ok(Array.isArray(cfg.topicKeywords['换热与流动']) && cfg.topicKeywords['换热与流动'].length > 0, 'taxonomy: 关键词已生成');

// 6) 日志与撤销
ok(existsSync(organizeLogPath(root)), 'log: 已写');
const beforeUndo = readdirSync(root).filter((n) => n.endsWith('.pdf')).length;
const undo = undoPlan(root);
ok(undo.ok === true && undo.restored === 10, 'undo: 搬回 10 篇');
ok(readdirSync(root).filter((n) => n.endsWith('.pdf')).length === 10, 'undo: 根目录恢复');
ok(readFileSync(organizeLogPath(root), 'utf8').trim() === '', 'undo: 日志已清空该批');
ok(beforeUndo === 0, 'undo: 前置状态正确');

// 7) 「全部放进未分类」：单组执行
const root2 = makeFlat(titles.slice(0, 3));
const p2 = { version: 1, mode: 'flat', groups: [{ id: 'all', name: UNFILED_TOPIC, keywords: [] }], items: detectLayout(root2).flatPdfs.map((n) => ({ name: n, title: n, from: 'flat', group: 'all', suggest: UNFILED_TOPIC })) };
writePlan(root2, p2);
const r2 = applyPlan(root2, {});
ok(r2.moved === 3, 'unfiled: 移动 3 篇');
ok(existsSync(join(root2, UNFILED_TOPIC)), 'unfiled: 建了未分类目录');

// 8) 带 meta 的移动：topic/local_path 跟着改
const root3 = makeFlat([['1-Physics informed neural network.pdf', 'Physics informed neural network']]);
writeFileSync(join(root3, '1-Physics informed neural network.meta.json'), JSON.stringify({ schema_version: 1, identity: { title: 'Physics informed neural network' }, archive: { topic: '', archive_no: '1' }, sync: {} }, null, 2));
const p3 = { version: 1, mode: 'flat', groups: [{ id: 'g1', name: '机器学习', keywords: ['pinn'] }], items: [{ name: '1-Physics informed neural network.pdf', title: 'Physics informed neural network', from: 'flat', group: 'g1', suggest: '机器学习' }] };
writePlan(root3, p3);
const r3 = applyPlan(root3, {});
ok(r3.moved === 1, 'meta: 移动成功');
const m3 = readMeta(root3, '机器学习', '1-Physics informed neural network.pdf');
ok(m3 && m3.archive.topic === '机器学习' && m3.archive.local_path === '机器学习/1-Physics informed neural network.pdf', 'meta: topic/local_path 已更新');
ok(!existsSync(join(root3, '1-Physics informed neural network.meta.json')), 'meta: 旧文件已清');

console.log(`organize-test: ${pass} checks passed`);
