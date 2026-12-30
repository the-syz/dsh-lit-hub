// dsh-lit-hub — 自动术语表（跨语言检索用）
//
// 由 Harness 里的大模型根据库内论文标题生成中英等价术语组，存到
// <库>/.hub/glossary-auto.json；首次建全文索引时生成一次，之后每次有新论文入库
// 只把"新增标题"交给模型补组（增量，不重跑全库）。
//
// 文件结构：
//   { version:1, created_at, updated_at, model:{provider,model},
//     seen:[标题短哈希...], groups:[[中文, english, ...], ...] }
//
// 术语表只影响查询时的词扩展，改完立即生效，不需要重建全文索引。

import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { hubDir, listTopicDirs, listPapers } from './library.js';
import { DEFAULT_GROUPS, userGlossaryGroups } from './glossary.js';
import { writeAtomic } from './fsutil.js';

const AUTO_FILE = 'glossary-auto.json';
const MAX_BUILD_TITLES = 400;
const MAX_UPDATE_TITLES = 60;
const MAX_BUILD_GROUPS = 150;
const MAX_UPDATE_GROUPS = 60;
const MAX_AUTO_GROUPS = 400;
const MAX_GROUPS_PER_RUN = 4;

export function autoGlossaryPath(root) {
  return join(hubDir(root), AUTO_FILE);
}

export function normGlossaryTerm(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/[‐‑‒–—_\\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleNorm(t) {
  return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function titleHash(t) {
  return createHash('sha1').update(titleNorm(t), 'utf8').digest('hex').slice(0, 16);
}

function readAuto(root) {
  const file = autoGlossaryPath(root);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return null;
    return {
      version: 1,
      created_at: raw.created_at || raw.updated_at || null,
      updated_at: raw.updated_at || raw.created_at || null,
      model: raw.model && typeof raw.model === 'object' ? raw.model : null,
      seen: Array.isArray(raw.seen) ? raw.seen.filter((x) => typeof x === 'string') : [],
      groups: Array.isArray(raw.groups) ? raw.groups.filter((g) => Array.isArray(g) && g.length >= 2) : [],
    };
  } catch {
    return null;
  }
}

function writeAuto(root, data) {
  const file = autoGlossaryPath(root);
  mkdirSync(join(root, '.hub'), { recursive: true });
  const text = JSON.stringify(data, null, 2) + '\n';
  writeAtomic(file, text);
}

/** 全库论文标题（去重；只用 meta 里的 title，没有就用文件名标题） */
export function libraryTitles(root) {
  const out = [];
  const seen = new Set();
  if (!root) return out;
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) {
      const title = String(p.title || '').replace(/\s+/g, ' ').trim();
      const key = titleNorm(title);
      if (!title || seen.has(key)) continue;
      seen.add(key);
      out.push(title);
    }
  }
  return out;
}

/** 统计信息（给设置页状态行用） */
export function glossaryInfo(root) {
  const auto = root ? readAuto(root) : null;
  const titles = root ? libraryTitles(root) : [];
  const seen = new Set((auto && auto.seen) || []);
  const hashes = titles.map(titleHash);
  const pendingHashes = hashes.filter((h) => !seen.has(h));
  return {
    builtin: DEFAULT_GROUPS.length,
    custom: root ? userGlossaryGroups(root).length : 0,
    auto: auto ? auto.groups.length : 0,
    terms: auto ? auto.groups.reduce((n, g) => n + g.length, 0) : 0,
    built: !!auto,
    updated_at: auto ? auto.updated_at : null,
    model: auto ? auto.model : null,
    titles: titles.length,
    pending: auto ? pendingHashes.length : titles.length,
    pending_title_hashes: pendingHashes,
  };
}

/** 把模型返回的 JSON 文本解析成术语组 */
export function parseGlossaryGroups(reply) {
  let text = String(reply || '').trim();
  text = text.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { data = JSON.parse(text.slice(start, end + 1)); } catch { data = null; }
    }
  }
  if (!data) {
    // 退一步：如果模型输出了数组
    const s = text.indexOf('[');
    const e = text.lastIndexOf(']');
    if (s >= 0 && e > s) {
      try { data = { groups: JSON.parse(text.slice(s, e + 1)) }; } catch { data = null; }
    }
  }
  let raw = data ? (Array.isArray(data) ? data : (data.groups || data.glossary || data.terms || [])) : [];
  if (!data) {
    // 被 max-tokens 截断的回复：外层 JSON 不完整，但前面已经写完的
    // ["中文", "english", ...] 组仍是有效结果，尽量救回来。
    raw = [];
    const seenRaw = new Set();
    const pair = /\[(?:\s*"(?:[^"\\]|\\.)*"\s*(?:,\s*"(?:[^"\\]|\\.)*"\s*)*)\]/g;
    for (const m of text.matchAll(pair)) {
      if (seenRaw.has(m[0])) continue;
      try {
        const arr = JSON.parse(m[0]);
        if (Array.isArray(arr) && arr.length >= 1) { seenRaw.add(m[0]); raw.push(arr); }
      } catch { /* skip broken fragment */ }
    }
  }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    let arr = item;
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      arr = item.terms || item.words || item.synonyms || Object.values(item);
    }
    if (!Array.isArray(arr)) continue;
    const terms = [];
    const seen = new Set();
    for (const v of arr) {
      if (typeof v !== 'string') continue;
      const t = v.trim().replace(/\s+/g, ' ');
      if (!t || t.length > 60) continue;
      const k = normGlossaryTerm(t);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      terms.push(t);
      if (terms.length >= 12) break;
    }
    if (terms.length >= 2) out.push(terms);
    if (out.length >= 500) break;
  }
  return out;
}

const STOP_TERMS = new Set([
  '研究', '方法', '分析', '论文', '实验', '模型', '预测', '检测', '系统', '应用', '技术', '问题',
  'study', 'studies', 'method', 'methods', 'analysis', 'paper', 'experiment', 'experiments',
  'model', 'models', 'prediction', 'detection', 'system', 'systems', 'using', 'based', 'effect',
  'effects', 'performance', 'approach', 'approaches', 'technique', 'techniques', 'numerical',
  'experimental', 'investigation', 'research', 'review', 'overview', 'development', 'design',
]);

function cleanIncoming(groups) {
  const out = [];
  for (const g of groups || []) {
    if (!Array.isArray(g)) continue;
    const terms = [];
    const seen = new Set();
    for (const v of g) {
      if (typeof v !== 'string') continue;
      const t = v.trim().replace(/\s+/g, ' ');
      const k = normGlossaryTerm(t);
      if (!t || t.length > 60 || !k || seen.has(k) || STOP_TERMS.has(k)) continue;
      seen.add(k);
      terms.push(t);
    }
    if (terms.length >= 2) out.push(terms);
  }
  return out;
}

/**
 * 合并术语组：按"共享同一个规范化术语"做连通分量合并（同义词传递）；
 * 结果里完全被某一条内置/用户组覆盖的组分丢掉，避免文件里堆重复。
 */
export function mergeGlossaryGroups(existing, incoming, baseGroups) {
  const parent = new Map();
  const find = (x) => {
    let p = parent.get(x);
    if (p === undefined) { parent.set(x, x); return x; }
    if (p === x) return x;
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const addGroup = (g) => {
    const norms = [...new Set((g || []).map(normGlossaryTerm).filter(Boolean))];
    if (norms.length < 2) return;
    for (let i = 1; i < norms.length; i += 1) union(norms[0], norms[i]);
  };
  for (const g of existing || []) addGroup(g);
  for (const g of incoming || []) addGroup(g);

  // 记录每个术语的首次出现顺序，保持输出稳定
  const order = [];
  const orderSeen = new Set();
  for (const g of [...(existing || []), ...(incoming || [])]) {
    for (const v of g || []) {
      const n = normGlossaryTerm(v);
      if (n && !orderSeen.has(n)) { orderSeen.add(n); order.push(n); }
    }
  }
  const comps = new Map();
  for (const n of order) {
    const r = find(n);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(n);
  }
  const baseSets = (baseGroups || []).map((g) => new Set((g || []).map(normGlossaryTerm).filter(Boolean)));
  const out = [];
  for (const list of comps.values()) {
    if (list.length < 2) continue;
    const covered = baseSets.some((bs) => list.every((t) => bs.has(t)));
    if (covered) continue;
    // 太长的连通分量多半是泛词串联，截断保护
    if (list.length > 16) out.push(list.slice(0, 16));
    else out.push(list);
  }
  return out.slice(0, MAX_AUTO_GROUPS);
}

const SYSTEM_PROMPT = [
  '你是学术文献库的检索词表构建器。用户会给出论文标题列表（中英混合）。',
  '你的任务：找出标题里出现的专业术语，给出中文和英文的等价说法，用于跨语言检索。',
  '只输出一个 JSON 对象，不要解释、不要 Markdown 代码块。格式：',
  '{"groups":[["中文术语","english term","english synonym"]]}',
  '规则：',
  '1. 每组 2~6 个词，至少包含一个中文词和一个英文词（常见缩写如 PINN、CFD、LSTM 可单独作为一项）。',
  '2. 只收录标题中确实出现的概念及其中英对应说法，不要编造标题里没有的概念。',
  '3. 不要收录泛词（研究、方法、分析、实验、模型、预测、检测、study、method、analysis、model、prediction、detection 等）。',
  '4. 中文词用简体，英文用小写；一条概念只写一组，不要重复。',
].join('\n');

function buildPrompt(titles, existingGroups) {
  const list = titles.map((t, i) => `${i + 1}. ${t}`).join('\n');
  if (existingGroups && existingGroups.length) {
    return [
      `现有词表分组：${JSON.stringify(existingGroups)}`,
      '',
      `新增论文标题（${titles.length} 篇）：`,
      list,
      '',
      `请找出新增标题中现有词表没有覆盖、或现有组缺少的同义说法。只输出需要新增或补充的组，格式 {"groups":[...]}；没有就输出 {"groups":[]}。每组要求同系统提示，最多 ${MAX_UPDATE_GROUPS} 组。`,
    ].join('\n');
  }
  return [
    `下面是文献库中 ${titles.length} 篇论文的标题：`,
    list,
    '',
    `请生成中英等价术语组（最多 ${MAX_BUILD_GROUPS} 组，优先选跨标题反复出现、检索价值高的术语）。输出 {"groups":[...]}。`,
  ].join('\n');
}

async function askModel(llm, { provider, model, effort, prompt, maxTokens, signal }) {
  const options = {
    provider,
    model,
    temperature: 0,
    maxTokens: maxTokens || 2500,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
  };
  if (effort) options.reasoningEffort = effort;
  if (signal) options.signal = signal;
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let out = '';
    let failure = null;
    let finish = null;
    let chunks = 0;
    const types = new Set();
    try {
      for await (const chunk of llm.stream(options)) {
        if (!chunk || typeof chunk !== 'object') continue;
        chunks += 1;
        if (chunk.type) types.add(chunk.type);
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') out += chunk.text;
        else if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text' && !out) out = String(chunk.block.text || '');
        else if (chunk.type === 'finish') {
          finish = chunk.reason || chunk;
          if (chunk.reason && chunk.reason.kind === 'error') failure = chunk.reason.failure || {};
        }
      }
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    if (failure && !out) {
      lastErr = new Error(failure.message || failure.code || 'model call failed');
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    if (out.trim()) return out;
    lastErr = new Error('模型没有返回文本（chunks=' + chunks + '，类型=' + [...types].join(',') + '，结束=' + JSON.stringify(finish) + '）');
    if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
  }
  throw lastErr || new Error('模型调用失败');
}

/**
 * 生成 / 增量更新自动术语表。
 * - 还没有 glossary-auto.json（或 force=true）：用全库标题生成一次；
 * - 已存在：只把未 seen 的新增标题交给模型补充。
 * 返回 { ok, mode, groups, added, seen, pending, updated_at, model }。
 */
export async function refreshGlossary(root, options = {}) {
  const { llm, provider, model, effort, force, signal } = options;
  if (!root) throw new Error('还没有纳入文献库');
  if (!llm || typeof llm.stream !== 'function') throw new Error('Harness 的 llm 服务不可用');
  if (!provider || !model) throw new Error('还没有选择模型');

  let auto = readAuto(root);
  let titles = libraryTitles(root);
  const seen = new Set(auto ? auto.seen : []);
  const unhashed = () => titles.map((t) => ({ title: t, hash: titleHash(t) })).filter((x) => !seen.has(x.hash));

  let doFullBuild = force || !auto;
  let mode = doFullBuild ? 'build' : 'update';
  let groupsAfter = auto ? auto.groups : [];
  let calls = 0;
  let added = 0;
  let firstCall = true;

  const baseGroups = [...DEFAULT_GROUPS, ...userGlossaryGroups(root)];

  while (true) {
    if (calls >= MAX_GROUPS_PER_RUN) break;
    const pending = unhashed();
    if (!doFullBuild && !pending.length && !firstCall) break;
    if (!firstCall && !pending.length) break;

    let batchTitles;
    let existingForPrompt = null;
    let isBuild = doFullBuild && firstCall && (!auto || force);
    if (isBuild) {
      batchTitles = titles.slice(0, MAX_BUILD_TITLES);
      existingForPrompt = null;
    } else {
      if (!pending.length) break;
      if (groupsAfter.length) existingForPrompt = groupsAfter;
      batchTitles = pending.slice(0, MAX_UPDATE_TITLES).map((x) => x.title);
      // 若从未建过但标题极少，第一次仍算 build；否则 update
      isBuild = false;
    }
    if (!batchTitles.length) break;

    const prompt = buildPrompt(batchTitles, existingForPrompt);
    let reply;
    try {
      reply = await askModel(llm, { provider, model, effort, prompt, maxTokens: isBuild ? 6000 : 3000, signal });
    } catch (err) {
      if (firstCall) throw err;
      console.warn('[dsh-lit-hub] glossary update failed:', err && err.message);
      break;
    }
    const parsed = cleanIncoming(parseGlossaryGroups(reply));
    if (isBuild && !parsed.length && !groupsAfter.length) {
      throw new Error('模型没有返回可用的术语组（回复无法解析，可能被输出长度截断）；请稍后重新生成');
    }
    const merged = mergeGlossaryGroups(groupsAfter, parsed, baseGroups);
    added += Math.max(0, merged.length - groupsAfter.length);
    groupsAfter = merged;

    for (const t of batchTitles) seen.add(titleHash(t));
    const now = new Date().toISOString();
    const prev = auto || {};
    auto = {
      version: 1,
      created_at: prev.created_at || now,
      updated_at: now,
      model: { provider, model },
      // 若本次是"强制重建"，只把这次送过的标题算作已覆盖；其余留给后续增量
      seen: [...seen].sort(),
      groups: groupsAfter,
    };
    writeAuto(root, auto);
    calls += 1;
    firstCall = false;
    doFullBuild = false;
    // 强重建且标题超出单次上限时，剩余未覆盖标题交给后续增量
  }

  const remaining = unhashed().length;
  return {
    ok: true,
    mode: calls ? mode : 'none',
    groups: groupsAfter.length,
    added,
    calls,
    pending: remaining,
    updated_at: auto ? auto.updated_at : null,
    model: { provider, model },
  };
}

export { readAuto };
