// dsh-lit-hub — 中英术语互译表（跨语言检索用）
//
// 文献库里中文论文搜中文、英文论文搜英文是天然分开的；这里维护一组"等价术语"，
// 查询时把中文词展开成英文同义词组（反之亦然），这样搜「物理引导」也能命中
// 英文正文里的 physics-guided / physics-informed。
//
// 用户可追加：<库>/.hub/glossary.json = { "groups": [["中文", "english", ...], ...] }
// 追加的组与内置组合并；同组里任意一个词出现，就会用组里其他词去替代匹配。

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hubDir } from './library.js';

export const DEFAULT_GROUPS = [
  // 物理信息 / 机器学习
  ['物理引导', '物理信息', '物理约束', '物理知识', 'physics-guided', 'physics-informed', 'physics-constrained', 'physics-based', 'physics informed', 'physics guided', 'pinn', 'pinns'],
  ['机器学习', 'machine learning'],
  ['深度学习', 'deep learning'],
  ['神经网络', 'neural network', 'neural networks'],
  ['卷积神经网络', 'convolutional neural network', 'convolutional neural networks', 'cnn'],
  ['循环神经网络', 'recurrent neural network', 'recurrent neural networks', 'rnn', 'lstm', 'gru'],
  ['强化学习', 'reinforcement learning'],
  ['迁移学习', 'transfer learning'],
  ['监督学习', 'supervised learning'],
  ['无监督', 'unsupervised'],
  ['集成学习', 'ensemble learning'],
  ['特征提取', 'feature extraction'],
  ['主成分分析', 'principal component analysis', 'pca'],
  ['支持向量机', 'support vector machine', 'support vector machines', 'svm'],
  ['随机森林', 'random forest'],
  ['决策树', 'decision tree', 'decision trees'],
  ['聚类', 'clustering'],
  ['回归', 'regression'],
  ['分类', 'classification'],
  ['人工智能', 'artificial intelligence', 'ai'],
  ['数据驱动', 'data-driven', 'data driven'],
  ['数字孪生', 'digital twin'],
  ['模糊推理', 'fuzzy inference'],
  ['模糊神经网络', 'fuzzy neural network'],
  ['粒子群', 'particle swarm', 'pso'],
  ['遗传算法', 'genetic algorithm', 'genetic algorithms', 'ga'],
  ['卡尔曼滤波', 'kalman filter'],
  ['状态估计', 'state estimation'],

  // 故障诊断 / 监测
  ['故障诊断', 'fault diagnosis', 'fault detection', 'failure diagnosis', 'fault identification'],
  ['故障检测', 'fault detection', 'anomaly detection'],
  ['状态监测', 'condition monitoring'],
  ['异常检测', 'anomaly detection'],
  ['预测性维护', 'predictive maintenance'],
  ['剩余寿命', 'remaining useful life', 'rul'],
  ['健康管理', 'health management', 'prognostics and health management', 'phm'],
  ['寿命预测', 'life prediction', 'lifetime prediction'],
  ['振动信号', 'vibration signal', 'vibration signals'],
  ['故障分类', 'fault classification'],
  ['预警', 'early warning'],
  ['泄漏', 'leakage', 'leak'],
  ['破裂', 'rupture', 'burst'],

  // 传热 / 换热器
  ['换热器', 'heat exchanger', 'heat exchangers'],
  ['管壳式换热器', 'shell and tube heat exchanger', 'shell-and-tube heat exchanger', 'shell and tube'],
  ['板式换热器', 'plate heat exchanger'],
  ['换热网络', 'heat exchanger network'],
  ['传热', 'heat transfer'],
  ['强化传热', 'heat transfer enhancement', 'enhanced heat transfer'],
  ['传热系数', 'heat transfer coefficient'],
  ['温度分布', 'temperature distribution'],
  ['温度场', 'temperature field'],
  ['流场', 'flow field'],
  ['压力场', 'pressure field'],
  ['速度场', 'velocity field'],
  ['压力降', 'pressure drop'],
  ['压降', 'pressure drop'],
  ['热阻', 'thermal resistance'],
  ['热力学', 'thermodynamics'],
  ['对流', 'convection'],
  ['导热', 'conduction', 'heat conduction'],
  ['辐射', 'radiation'],
  ['沸腾', 'boiling'],
  ['冷凝', 'condensation', 'condensing'],
  ['蒸发', 'evaporation'],
  ['纳米流体', 'nanofluid', 'nanofluids'],
  ['湍流', 'turbulence', 'turbulent'],
  ['层流', 'laminar'],
  ['雷诺数', 'reynolds number'],
  ['努塞尔数', 'nusselt number'],
  ['折流板', 'baffle', 'baffles'],
  ['管束', 'tube bundle', 'tube bundles'],
  ['冷凝器', 'condenser'],
  ['蒸发器', 'evaporator'],
  ['热管', 'heat pipe'],
  ['反应器', 'reactor'],

  // 污垢 / 结垢 / 结晶
  ['污垢', 'fouling'],
  ['结垢', 'fouling', 'scaling'],
  ['结焦', 'coking'],
  ['垢层', 'fouling layer'],
  ['清洁', 'cleaning'],
  ['灰污', 'ash fouling'],
  ['结晶', 'crystallization', 'crystallisation', 'crystal'],
  ['铵盐', 'ammonium salt', 'ammonium salts', 'ammonium chloride', 'nh4cl'],
  ['溶解度', 'solubility'],
  ['沉积', 'deposition'],
  ['腐蚀', 'corrosion'],
  ['腐蚀失效', 'corrosion failure'],
  ['腐蚀疲劳', 'corrosion fatigue'],
  ['疲劳', 'fatigue'],
  ['裂纹', 'crack', 'cracks'],

  // 数值 / 实验
  ['数值模拟', 'numerical simulation', 'numerical simulations', 'numerical modeling', 'numerical modelling'],
  ['计算流体力学', 'computational fluid dynamics', 'cfd'],
  ['数值计算', 'numerical calculation', 'numerical computation'],
  ['有限元', 'finite element', 'fem'],
  ['有限体积', 'finite volume'],
  ['分子动力学', 'molecular dynamics'],
  ['优化', 'optimization', 'optimisation'],
  ['遗传算法', 'genetic algorithm', 'genetic algorithms', 'ga'],
  ['网格', 'mesh', 'grid'],
  ['收敛', 'convergence'],
  ['无量纲', 'dimensionless'],
  ['雷诺数', 'reynolds number'],
  ['实验研究', 'experimental study', 'experimental investigation'],
  ['实验数据', 'experimental data'],
  ['实验', 'experiment', 'experimental'],
  ['测量', 'measurement', 'measurements'],
  ['可视化', 'visualization', 'visualisation'],
  ['预测模型', 'prediction model', 'prediction models'],
  ['预测', 'prediction', 'predictive'],

  // 化工 / 过程设备
  ['加氢', 'hydrogenation'],
  ['加氢装置', 'hydrogenation unit', 'hydrotreating unit'],
  ['重整装置', 'reforming unit'],
  ['柴油', 'diesel'],
  ['原油', 'crude oil'],
  ['天然气', 'natural gas'],
  ['压力容器', 'pressure vessel'],
  ['阀门', 'valve', 'valves'],
  ['安全阀', 'safety valve', 'relief valve'],
  ['管道', 'pipeline', 'piping'],
  ['两相流', 'two-phase flow', 'two phase flow'],
  ['气液两相', 'gas-liquid two-phase', 'vapor-liquid'],
  ['热工', 'thermal engineering'],
  ['质量传递', 'mass transfer'],
  ['传递过程', 'transport process'],
  ['能量管理', 'energy management'],
  ['余热', 'waste heat', 'waste heat recovery'],
  ['节能', 'energy saving', 'energy saving'],
];

function normPhrase(p) {
  return String(p || '')
    .toLowerCase()
    .replace(/[‐‑‒–—_\\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 用户手写的词表：<库>/.hub/glossary.json = { groups: [[...], ...] } */
export function userGlossaryGroups(root) {
  const out = [];
  if (!root) return out;
  const file = join(hubDir(root), 'glossary.json');
  if (existsSync(file)) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      const extra = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.groups) ? raw.groups : []);
      for (const g of extra) {
        if (Array.isArray(g) && g.length) out.push(g.filter((x) => typeof x === 'string' && x.trim()));
      }
    } catch { /* 忽略坏文件 */ }
  }
  return out;
}

/** 模型自动生成的词表：<库>/.hub/glossary-auto.json */
function autoGlossaryGroups(root) {
  const out = [];
  if (!root) return out;
  const file = join(hubDir(root), 'glossary-auto.json');
  if (existsSync(file)) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      const extra = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.groups) ? raw.groups : []);
      for (const g of extra) {
        if (Array.isArray(g) && g.length) out.push(g.filter((x) => typeof x === 'string' && x.trim()));
      }
    } catch { /* 忽略坏文件 */ }
  }
  return out;
}

/** 合并内置 + 用户词表 + 模型自动词表；返回 { groups } */
export function loadGlossary(root) {
  const groups = DEFAULT_GROUPS.map((g) => g.filter(Boolean));
  if (root) {
    for (const g of userGlossaryGroups(root)) if (g.length) groups.push(g);
    for (const g of autoGlossaryGroups(root)) if (g.length) groups.push(g);
  }
  return { groups };
}

function containsPhrase(hay, phrase) {
  if (!phrase) return false;
  if (CJK_TEST(phrase)) return hay.includes(phrase);
  // 英文按词边界匹配，避免 "ml" 误命中 "html"
  const re = new RegExp('(^|[^a-z0-9])' + phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])');
  return re.test(hay);
}

function CJK_TEST(s) {
  return /[\u3400-\u9fff]/.test(String(s || ''));
}

/**
 * 把一个查询词展开成等价词列表（第一个恒为原词）。
 * @returns {string[]}
 */
export function expandTerm(term, glossary) {
  const original = String(term || '').trim();
  const out = [];
  const seen = new Set();
  const add = (x) => {
    const v = String(x || '').trim();
    if (!v) return;
    const key = normPhrase(v);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(v);
  };
  add(original);
  const q = normPhrase(original);
  if (!q) return out;
  const gl = glossary || loadGlossary();
  const groups = (gl && gl.groups) || [];
  for (const group of groups) {
    const phrases = group.map((g) => normPhrase(g)).filter(Boolean);
    if (!phrases.length) continue;
    // 命中条件：查询词与组内某词完全相等，或查询词以整个词/中文片段包含它
    let hit = false;
    for (const p of phrases) {
      if (q === p) { hit = true; break; }
      // 查询词包含组内词（中文>=2字，英文>=3字符且按边界）
      const minLen = CJK_TEST(p) ? 2 : 3;
      if (p.length >= minLen && containsPhrase(q, p)) { hit = true; break; }
    }
    if (!hit) continue;
    for (const g of group) add(g);
  }
  return out;
}

/** 测试/调试用：清空缓存（当前不缓存，占位）。 */
function phraseRegex(p) {
  const segs = String(p || '').match(/[\u3400-\u9fff]+|[A-Za-z0-9]+/g);
  if (!segs || !segs.length) return null;
  let pat = '';
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const cjk = CJK_TEST(seg);
    if (i > 0) {
      const prevCjk = CJK_TEST(segs[i - 1]);
      pat += (cjk && prevCjk) ? '\\s*' : '[\\s\\-_]+';
    }
    pat += cjk
      ? seg.split('').map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')
      : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  const first = segs[0][0];
  const last = segs[segs.length - 1].slice(-1);
  const boundary = (ch) => /[A-Za-z0-9]/.test(ch);
  const head = boundary(first) ? '(?<![A-Za-z0-9])' : '';
  const tail = boundary(last) ? '(?![A-Za-z0-9])' : '';
  try {
    return new RegExp(head + pat + tail, 'gi');
  } catch {
    return null;
  }
}

/**
 * 把一个查询拆成若干"概念组"（组内是任意等价词，组间必须同时满足）：
 *   - 优先把查询里出现的中英术语表词（最长优先、不重叠）各自当作一个概念组；
 *   - 剩下的词再按空白拆开，逐个展开同义词；
 *   - 这样「结垢预测」→〔结垢/fouling/scaling〕AND〔预测/prediction〕，
 *     而「物理引导」→〔物理引导/physics-guided/physics-informed/...〕。
 * @returns {Array<{term:string, alts:string[]}>}
 */
export function expandQuery(query, glossary) {
  const gl = glossary || loadGlossary();
  const groups = (gl && gl.groups) || [];
  const text = String(query || '');
  if (!text.trim()) return [];

  // 候选短语（所有组的所有词），按词长降序
  const candidates = [];
  for (const g of groups) {
    const clean = g.map((x) => normPhrase(x)).filter(Boolean);
    if (!clean.length) continue;
    for (const p of clean) candidates.push({ group: g, norm: p });
  }
  candidates.sort((a, b) => b.norm.length - a.norm.length);

  const used = [];
  const picked = [];
  for (const c of candidates) {
    const re = phraseRegex(c.norm);
    if (!re) continue;
    // 找第一个不与已选区间重叠的匹配
    re.lastIndex = 0;
    for (;;) {
      const m = re.exec(text);
      if (!m) break;
      if (!m[0].length) { re.lastIndex += 1; continue; }
      const s = m.index;
      const e = s + m[0].length;
      if (used.some(([a, b]) => s < b && e > a)) continue;
      used.push([s, e]);
      picked.push({ start: s, end: e, group: c.group, text: m[0] });
      break;
    }
  }
  picked.sort((a, b) => a.start - b.start);

  const out = [];
  let cursor = 0;
  const pushWords = (segment) => {
    for (const w of segment.split(/[\s\-_]+/).filter(Boolean)) {
      const alts = expandTerm(w, gl);
      if (alts.length) out.push({ term: w, alts });
    }
  };
  for (const p of picked) {
    if (p.start > cursor) pushWords(text.slice(cursor, p.start));
    const alts = [];
    const seen = new Set();
    const add = (x) => {
      const v = String(x || '').trim();
      const k = normPhrase(v);
      if (!k || seen.has(k)) return;
      seen.add(k);
      alts.push(v);
    };
    add(p.text);
    for (const x of p.group) add(x);
    out.push({ term: p.text, alts });
    cursor = p.end;
  }
  if (cursor < text.length) pushWords(text.slice(cursor));
  return out;
}
