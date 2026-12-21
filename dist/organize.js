/**
 * 引导式建库：布局探测 → 聚类给方案 → 规则分派 → 确认后移动文件 → 可撤销。
 *
 * 原则：
 *   - 只出建议，不动文件；只有 apply 才 move，且写 .hub/organize-log.jsonl。
 *   - 已有专题结构的库不重排；判不出来的一律进「未分类」，不猜。
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import {
  assertInside,
  hubDir,
  isPaperPDF,
  listPapers,
  listTopicDirs,
  readMeta,
  readTaxonomyConfig,
  writeMeta,
  writeTaxonomyConfig,
} from './library.js';
import { classify, keywordCandidates } from './taxonomy.js';

export const UNFILED_TOPIC = '未分类';
const MAX_GROUPS = 7;

export function organizePlanPath(root) {
  return join(hubDir(root), 'organize-plan.json');
}

export function organizeLogPath(root) {
  return join(hubDir(root), 'organize-log.jsonl');
}

/** 目录长什么样：有几个专题、根目录散着几篇。 */
export function detectLayout(root) {
  const out = { root, exists: false, dirs: [], flatPdfs: [], hasTopics: false, totalPdfs: 0, flatCount: 0, needsOrganize: false };
  if (!root) return out;
  let entries = [];
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  out.exists = true;
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (e.isFile() && isPaperPDF(e.name)) out.flatPdfs.push(e.name);
  }
  let dirs = [];
  try {
    dirs = listTopicDirs(root);
  } catch {
    dirs = [];
  }
  for (const name of dirs) {
    let papers = [];
    try {
      papers = listPapers(root, name);
    } catch {
      papers = [];
    }
    if (!papers.length) continue; // 空目录不算结构
    out.dirs.push({ name, count: papers.length, sample: papers.slice(0, 3).map((p) => p.title) });
    out.totalPdfs += papers.length;
  }
  out.hasTopics = out.dirs.length > 0;
  out.totalPdfs += out.flatPdfs.length;
  out.flatCount = out.flatPdfs.length;
  out.needsOrganize = out.flatPdfs.length > 0;
  return out;
}

// ── 文本向量与聚类 ────────────────────────────────────────────────────

const STOP_EN = new Set(
  ('the of for and with on in to from by using based via under study analysis new its are is that this an as at be we our '
    + 'used can may also between their these those has have had not only such more most some than then when where which while '
    + 'approach method methods results effect effects case cases paper present presents presented').split(' '),
);

function tokensOf(text) {
  const s = String(text ?? '').toLowerCase();
  const out = [];
  for (const w of s.match(/[a-z][a-z0-9-]{2,}/g) ?? []) {
    if (!STOP_EN.has(w)) out.push(w);
  }
  const zh = s.replace(/[^\u4e00-\u9fff]+/g, '');
  for (let i = 0; i + 1 < zh.length; i += 1) out.push(zh.slice(i, i + 2));
  return out;
}

function vectorOf(tokens, df, n) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  const vec = new Map();
  for (const [t, c] of tf) {
    const idf = Math.log((n + 1) / ((df.get(t) ?? 0) + 1)) + 1;
    vec.set(t, (1 + Math.log(c)) * idf);
  }
  let norm = 0;
  for (const v of vec.values()) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  for (const [k, v] of vec) vec.set(k, v / norm);
  return vec;
}

function cosine(a, b) {
  let s = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const [k, v] of small) {
    const w = big.get(k);
    if (w) s += v * w;
  }
  return s;
}

function centroid(vectors) {
  const acc = new Map();
  for (const v of vectors) for (const [k, w] of v) acc.set(k, (acc.get(k) ?? 0) + w);
  let norm = 0;
  for (const w of acc.values()) norm += w * w;
  norm = Math.sqrt(norm) || 1;
  for (const [k, w] of acc) acc.set(k, w / norm);
  return acc;
}

/** k-means（余弦），返回按大小降序的 [{ idxs }]。 */
export function clusterItems(items, { maxGroups = MAX_GROUPS } = {}) {
  const docs = items.map((it) => tokensOf(`${it.title ?? ''} ${it.venue ?? ''}`));
  const n = docs.length;
  if (!n) return [];
  if (n <= 3) return [{ idxs: docs.map((_, i) => i) }];

  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const vecs = docs.map((d) => vectorOf(d, df, n));

  const k = Math.max(2, Math.min(maxGroups, Math.round(Math.sqrt(n / 2)) + 1, n));
  const cents = [vecs[0]];
  while (cents.length < k) {
    let best = 0;
    let bestD = -1;
    for (let i = 0; i < n; i += 1) {
      const sim = Math.max(...cents.map((c) => cosine(vecs[i], c)));
      if (1 - sim > bestD) {
        bestD = 1 - sim;
        best = i;
      }
    }
    if (bestD <= 0) break;
    cents.push(vecs[best]);
  }

  const assign = new Array(n).fill(0);
  for (let iter = 0; iter < 12; iter += 1) {
    let moved = 0;
    for (let i = 0; i < n; i += 1) {
      let bi = 0;
      let bs = -1;
      for (let c = 0; c < cents.length; c += 1) {
        const s = cosine(vecs[i], cents[c]);
        if (s > bs) {
          bs = s;
          bi = c;
        }
      }
      if (assign[i] !== bi) {
        assign[i] = bi;
        moved += 1;
      }
    }
    for (let c = 0; c < cents.length; c += 1) {
      const members = vecs.filter((_, i) => assign[i] === c);
      if (members.length) cents[c] = centroid(members);
    }
    if (!moved) break;
  }

  const buckets = new Map();
  assign.forEach((c, i) => {
    if (!buckets.has(c)) buckets.set(c, []);
    buckets.get(c).push(i);
  });
  return [...buckets.values()]
    .filter((idxs) => idxs.length > 0)
    .sort((a, b) => b.length - a.length)
    .map((idxs) => ({ idxs }));
}

function groupHints(items, idxs) {
  const titles = idxs.map((i) => items[i].title ?? '');
  return { count: idxs.length, titles: titles.slice(0, 6), keywords: keywordCandidates(titles, { max: 8, minCount: 2 }) };
}

export function readPlan(root) {
  try {
    return JSON.parse(readFileSync(organizePlanPath(root), 'utf8'));
  } catch {
    return null;
  }
}

export function writePlan(root, plan) {
  mkdirSync(hubDir(root), { recursive: true });
  writeFileSync(organizePlanPath(root), JSON.stringify(plan, null, 2) + '\n', 'utf8');
  return plan;
}

export function discardPlan(root) {
  try {
    rmSync(organizePlanPath(root), { force: true });
  } catch {}
  return { ok: true };
}

/** 出方案：聚类 →（可选）模型起名 → 关键词规则优先、聚类兜底分派。 */
export async function proposePlan(root, options = {}) {
  const { llm = null, provider, model, effort, mode = 'flat' } = options;
  const layout = detectLayout(root);
  const cfg = readTaxonomyConfig(root);

  const items = [];
  if (mode === 'flat') {
    for (const name of layout.flatPdfs) items.push({ name, title: name.replace(/\.pdf$/i, ''), from: 'flat' });
  } else {
    for (const t of listTopicDirs(root)) {
      for (const p of listPapers(root, t)) {
        const m = readMeta(root, t, p.name) ?? {};
        const id = m.identity ?? {};
        items.push({ topic: t, name: p.name, no: p.no, title: id.title || p.title || p.stem, venue: id.venue, from: 'library' });
      }
    }
  }
  if (!items.length) {
    return writePlan(root, { version: 1, mode, created_at: new Date().toISOString(), groups: [], items: [], note: '没有需要处理的文献' });
  }

  const clusters = clusterItems(items);
  const hints = clusters.map((c) => groupHints(items, c.idxs));

  let named = null;
  if (llm) {
    try {
      named = await nameClusters(llm, { provider, model, effort, hints });
    } catch {
      named = null;
    }
  }

  const groups = clusters.map((c, i) => {
    const hint = hints[i];
    const given = named?.get(i);
    return {
      id: `g${i + 1}`,
      name: given?.name || `分组 ${i + 1}`,
      keywords: (given?.keywords?.length ? given.keywords : hint.keywords).slice(0, 8),
      description: given?.description || hint.titles[0] || '',
      members: c.idxs,
    };
  });

  const clusterOf = new Map();
  groups.forEach((g) => g.members.forEach((idx) => clusterOf.set(idx, g.id)));
  const known = cfg.categories.flatMap((c) => c.topics);
  const planItems = items.map((it, idx) => {
    const text = [it.title, it.venue].filter(Boolean).join(' | ');
    const hit = classify(text, cfg);
    const byRule = hit && known.includes(hit) ? hit : null;
    const groupName = groups.find((g) => g.id === clusterOf.get(idx))?.name;
    return { ...it, suggest: byRule || groupName || UNFILED_TOPIC, how: byRule ? 'rule' : 'cluster', group: clusterOf.get(idx) };
  });

  return writePlan(root, {
    version: 1,
    mode,
    created_at: new Date().toISOString(),
    layout: { hasTopics: layout.hasTopics, dirs: layout.dirs.map((d) => d.name), flat: layout.flatPdfs.length },
    groups: groups.map((g) => ({ id: g.id, name: g.name, keywords: g.keywords, description: g.description, count: g.members.length })),
    items: planItems,
    named_by: named ? 'llm' : 'heuristic',
  });
}

async function nameClusters(llm, { provider, model, effort, hints }) {
  const sys = 'You group academic papers into research topics. Reply with JSON only.';
  const lines = hints
    .map((h, i) => `#${i + 1} (${h.count} papers)\n${h.titles.map((t) => `- ${t}`).join('\n')}\ncandidate keywords: ${h.keywords.join(', ')}`)
    .join('\n\n');
  const user = `Clusters of paper titles from one researcher's library:\n\n${lines}\n\n`
    + 'For each cluster give a short Chinese topic name (4-14 chars) a Chinese researcher would use, '
    + 'and 3-8 keywords (mixed Chinese/English, lowercase). '
    + 'Return JSON: {"groups":[{"index":1,"name":"...","keywords":["..."],"description":"..."}]}';
  const opts = {
    messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
    system: sys,
    temperature: 0.2,
    maxTokens: 1200,
    purpose: 'lit-hub-organize',
  };
  if (provider) opts.provider = provider;
  if (model) opts.model = model;
  if (effort) opts.reasoningEffort = effort;

  let text = '';
  for await (const chunk of llm.stream(opts)) {
    if (chunk.type === 'text-delta' && chunk.text) text += chunk.text;
    else if (chunk.type === 'block-end' && chunk.block?.type === 'text' && chunk.block.text) text += chunk.block.text;
    else if (chunk.type === 'finish' && chunk.reason?.kind === 'error') throw new Error(chunk.reason.failure?.message || 'llm error');
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no json');
  const parsed = JSON.parse(text.slice(start, end + 1));
  const out = new Map();
  for (const g of parsed.groups ?? []) {
    const idx = Number(g.index);
    if (!Number.isFinite(idx)) continue;
    out.set(idx - 1, {
      name: String(g.name ?? '').trim().slice(0, 20),
      keywords: (Array.isArray(g.keywords) ? g.keywords : []).map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 8),
      description: String(g.description ?? '').slice(0, 120),
    });
  }
  return out;
}

function uniqueName(dir, stem, ext) {
  let name = `${stem}${ext}`;
  let i = 2;
  while (existsSync(join(dir, name))) {
    name = `${stem}-${i}${ext}`;
    i += 1;
  }
  return name;
}

function safeTopicName(s) {
  return String(s ?? '').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 40) || UNFILED_TOPIC;
}

/** 执行方案：按 plan.items 的建议移动 PDF（连同 meta），更新分类配置，写整理日志。 */
export function applyPlan(root, { plan = null, groups = null } = {}) {
  const p = plan ?? readPlan(root);
  if (!p || !Array.isArray(p.items) || !p.items.length) return { ok: false, error: '没有可执行的方案' };

  const nameById = new Map();
  for (const g of groups ?? p.groups ?? []) nameById.set(g.id, safeTopicName(g.name));

  const batch = `b${Date.now()}`;
  const log = [];
  const moved = [];
  const failed = [];
  const touched = new Map();

  for (const it of p.items) {
    const target = safeTopicName(nameById.get(it.group) ?? it.suggest ?? UNFILED_TOPIC);
    const srcDir = it.from === 'flat' ? root : join(root, it.topic ?? '');
    const src = join(srcDir, it.name);
    if (!existsSync(src)) {
      failed.push({ name: it.name, reason: '文件已不存在' });
      continue;
    }
    const toDir = join(root, target);
    try {
      assertInside(root, toDir);
    } catch (err) {
      failed.push({ name: it.name, reason: err?.message ?? '越界' });
      continue;
    }
    mkdirSync(toDir, { recursive: true });
    const stem = it.name.replace(/\.pdf$/i, '');
    const newName = existsSync(join(toDir, it.name)) ? uniqueName(toDir, stem, '.pdf') : it.name;
    try {
      renameSync(src, join(toDir, newName));
      const oldMeta = join(srcDir, stem + '.meta.json');
      if (existsSync(oldMeta)) {
        let m = {};
        try {
          m = JSON.parse(readFileSync(oldMeta, 'utf8'));
        } catch {
          m = {};
        }
        m.archive = m.archive ?? {};
        m.archive.topic = target;
        m.archive.local_path = `${target}/${newName}`;
        m.archive.moved_at = new Date().toISOString();
        writeMeta(root, target, newName, m);
        try {
          unlinkSync(oldMeta);
        } catch {}
      }
      log.push({ batch, at: new Date().toISOString(), from: it.from === 'flat' ? it.name : `${it.topic}/${it.name}`, to: `${target}/${newName}` });
      moved.push({ from: it.name, topic: target, name: newName, how: it.how, group: it.group });
      if (!touched.has(target)) touched.set(target, []);
      touched.get(target).push(it.title || newName.replace(/\.pdf$/i, ''));
    } catch (err) {
      failed.push({ name: it.name, reason: err?.message ?? String(err) });
    }
  }

  if (log.length) {
    mkdirSync(hubDir(root), { recursive: true });
    appendFileSync(organizeLogPath(root), log.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
  }
  if (moved.length) updateTaxonomy(root, touched, p.groups ?? []);
  writePlan(root, { ...p, applied_at: new Date().toISOString(), applied: moved.length });
  return { ok: true, batch, moved: moved.length, failed, items: moved, undoHint: '可以点「撤销整理」搬回原位' };
}

/** 把新专题并入分类配置；已存在的专题只补关键词。 */
function updateTaxonomy(root, touched, groups) {
  const cfg = readTaxonomyConfig(root);
  const existing = new Map();
  for (const c of cfg.categories) for (const t of c.topics) existing.set(t, c.name);
  cfg.topicKeywords = cfg.topicKeywords ?? {};

  for (const [topic, titles] of touched) {
    const group = groups.find((g) => safeTopicName(g.name) === topic);
    const words = group?.keywords?.length ? group.keywords : keywordCandidates(titles, { max: 10, minCount: 2 });
    if (existing.has(topic)) {
      cfg.topicKeywords[topic] = [...new Set([...(cfg.topicKeywords[topic] ?? []), ...words])].slice(0, 12);
      continue;
    }
    let cat = cfg.categories.find((c) => c.name === UNFILED_TOPIC);
    if (!cat) {
      cat = { name: '文献', topics: [] };
      cfg.categories.push(cat);
    }
    cat.topics.push(topic);
    cfg.topicKeywords[topic] = [...new Set(words)].slice(0, 12);
  }
  writeTaxonomyConfig(root, cfg);
}

/** 撤销最近一批整理：按日志倒序把文件搬回原位。 */
export function undoPlan(root) {
  const file = organizeLogPath(root);
  if (!existsSync(file)) return { ok: false, error: '没有整理记录' };
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  if (!lines.length) return { ok: false, error: '没有整理记录' };
  const entries = lines.map((l) => JSON.parse(l));
  const batch = entries[entries.length - 1].batch;
  const last = entries.filter((e) => e.batch === batch);

  let restored = 0;
  const failed = [];
  for (const e of [...last].reverse()) {
    const [toTopic, toName] = splitRel(e.to);
    const [fromTopic, fromName] = splitRel(e.from);
    const src = join(root, toTopic, toName);
    const dstDir = fromTopic ? join(root, fromTopic) : root;
    if (!existsSync(src)) {
      failed.push({ from: e.to, reason: '目标文件已不存在' });
      continue;
    }
    mkdirSync(dstDir, { recursive: true });
    try {
      renameSync(src, join(dstDir, fromName));
      const srcMeta = join(root, toTopic, toName.replace(/\.pdf$/i, '') + '.meta.json');
      if (existsSync(srcMeta)) {
        const m = JSON.parse(readFileSync(srcMeta, 'utf8'));
        if (m.archive) {
          m.archive.topic = fromTopic || m.archive.topic;
          m.archive.local_path = fromTopic ? `${fromTopic}/${fromName}` : fromName;
        }
        writeMeta(root, fromTopic || toTopic, fromName, m);
        try {
          unlinkSync(srcMeta);
        } catch {}
      }
      restored += 1;
    } catch (err) {
      failed.push({ from: e.to, reason: err?.message ?? String(err) });
    }
  }
  const keep = entries.filter((e) => e.batch !== batch).map((e) => JSON.stringify(e));
  writeFileSync(file, keep.length ? keep.join('\n') + '\n' : '', 'utf8');
  return { ok: true, restored, failed };
}

function splitRel(rel) {
  const s = String(rel ?? '');
  const i = s.indexOf('/');
  if (i < 0) return ['', s];
  return [s.slice(0, i), s.slice(i + 1)];
}
