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
import { baseNameTitle, extractPaperTitle, extractPages, titleFromText } from './parse.js';
import { cleanPaperTitleForFile } from './paperops.js';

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
  const docs = items.map((it) => tokensOf(`${it.title ?? ''} ${it.title ?? ''} ${it.venue ?? ''} ${it.content ?? ''}`));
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
  const snippets = idxs.slice(0, 2)
    .map((i) => String(items[i].content ?? '').replace(/\s+/g, ' ').trim().slice(0, 260))
    .filter(Boolean);
  return { count: idxs.length, titles: titles.slice(0, 6), snippets, keywords: keywordCandidates(titles, { max: 8, minCount: 2 }) };
}

/** 自动生成的专题名最多保留的字数（按字符计数，中文一字算一个）。 */
const TOPIC_NAME_MAX = 10;

/** 清洗模型生成的专题名：去掉路径/标签非法字符与首尾标点，并截短到 10 个字。 */
function shortTopicName(raw) {
  let s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/:*?"<>|`]/g, '')
    .replace(/[“”‘’"']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/^[\s\-–—_.、，,；;：:·]+|[\s\-–—_.、，,；;：:·]+$/g, '');
  return Array.from(s).slice(0, TOPIC_NAME_MAX).join('').trim();
}

/** 模型不可用时按关键词兜底起名，同样保证 10 字以内。 */
function heuristicGroupName(hint, index) {
  const ks = (Array.isArray(hint?.keywords) ? hint.keywords : []).filter(Boolean);
  const zh = ks.filter((k) => /[\u4e00-\u9fff]/.test(k));
  const pick = zh.length ? zh : ks;
  let name = pick[0] || '';
  if (pick[1] && Array.from(name + '·' + pick[1]).length <= TOPIC_NAME_MAX) name = name + '·' + pick[1];
  return shortTopicName(name) || `分组 ${index + 1}`;
}

/** 同一方案里专题名不能重复：先换本组另一个关键词，仍重复就加序号，且都不超过 10 字。 */
function uniqueGroupName(name, hint, used) {
  let nm = shortTopicName(name) || '分组';
  if (used.has(nm)) {
    const ks = (Array.isArray(hint?.keywords) ? hint.keywords : [])
      .map((k) => shortTopicName(k))
      .filter((k) => k && !used.has(k));
    const zh = ks.filter((k) => /[\u4e00-\u9fff]/.test(k));
    for (const k of (zh.length ? zh : ks)) {
      const cand = shortTopicName(nm + '·' + k);
      if (cand && cand !== nm && !used.has(cand)) { nm = cand; break; }
    }
  }
  let n = 2;
  while (used.has(nm)) {
    const suffix = ' ' + n;
    const head = Array.from(nm).slice(0, Math.max(1, TOPIC_NAME_MAX - suffix.length)).join('');
    nm = shortTopicName(head + suffix);
    n += 1;
  }
  used.add(nm);
  return nm;
}

/** 上一次保存的方案若成员与这次聚类完全一致且是模型起的名字，直接复用。 */
function reuseNames(root, items, clusters) {
  const prev = readPlan(root);
  if (!prev || prev.named_by !== 'llm' || !Array.isArray(prev.items) || !Array.isArray(prev.groups)) return null;
  if (prev.items.length !== items.length) return null;
  const keyOf = (it) => String(it.from || '') + '\u0000' + String(it.name || '');
  const prevGroupOf = new Map();
  for (const it of prev.items) prevGroupOf.set(keyOf(it), it.group);
  const prevGroup = new Map(prev.groups.map((g) => [g.id, g]));
  const out = new Map();
  for (let i = 0; i < clusters.length; i += 1) {
    const keys = clusters[i].idxs.map((idx) => keyOf(items[idx]));
    const gid = prevGroupOf.get(keys[0]);
    if (!gid) return null;
    if (!keys.every((k) => prevGroupOf.get(k) === gid)) return null;
    const old = prevGroup.get(gid);
    if (!old || !shortTopicName(old.name)) return null;
    if (old.count != null && Number(old.count) !== keys.length) return null;
    out.set(i, {
      name: old.name,
      keywords: Array.isArray(old.keywords) ? old.keywords : [],
      description: old.description || '',
    });
  }
  return out;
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

function archiveNoOf(name) {
  const m = String(name || '').match(/^(\d{1,6})(?:\s*[-_.、]\s*)?/);
  return m ? m[1] : '';
}

/** Suffix for files that belong to the same paper: `<stem>.txt`, `<stem>.meta.json`, `<stem>-en.pdf` … */
function sidecarSuffix(entry, stem) {
  if (!entry || !stem) return '';
  if (entry.startsWith(stem + '.')) return entry.slice(stem.length);
  const esc = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp('^' + esc + '-(en|zh|dual)\\.pdf$', 'i').test(entry)) return entry.slice(stem.length);
  return '';
}

/** Read the actual PDF (text/metrics or OCR), never trusting the download filename as the paper title. */
async function readPaperContent(root, topic, fullPath, fileName, { onOcr } = {}) {
  const fallback = baseNameTitle(fileName);
  const readCached = () => {
    try { return readFileSync(fullPath.replace(/\.pdf$/i, '.txt'), 'utf8').trim(); } catch { return ''; }
  };
  let content = '';
  let totalPages = 0;
  try {
    // 多读几页：有些学位论文前几页是扫描封面/原创性声明/数据集，摘要页才含有效内容与题名。
    const got = await extractPages(fullPath, 8);
    const rawPages = (got?.pages || []).map((p) => String(p || '').trim()).filter(Boolean);
    const meaningful = rawPages.filter((p) => p.length >= 80 && !/^(?:.{0,24}大学)?学位论文(?:原创性声明|使用授权声明|数据集)|^独创性声明|^学位论文原创性声明/.test(p.slice(0, 120)));
    // 正常论文：仍取最近的有效页面；前置页被过滤后，后面的摘要页自然进入聚类内容。
    content = (meaningful.length ? meaningful : rawPages).slice(0, 3).join('\n').trim();
    totalPages = Number(got?.total) || 0;
  } catch { /* unreadable PDF -> filename fallback below */ }
  if (content.length < 40) {
    const cached = readCached();
    if (cached.length > content.length) content = cached;
  }
  const titleOf = async (text) => {
    try { return await extractPaperTitle(fullPath, { text }); } catch { return {}; }
  };
  let info = await titleOf(content);
  // 扫描件/坏文字层：先在已配置 OCR 的情况下解析全文，再用识别出的正文定题名和聚类内容。
  if (totalPages > 0 && (content.length < 40 || !info.title || info.confidence === 'low' || info.source === 'text')) {
    try {
      if (typeof onOcr === 'function') onOcr(fileName);
      const { ocrOne } = await import('./metaplan.js');
      await ocrOne(root, topic, fileName, { force: false });
    } catch { /* OCR not configured or failed: keep readable text / filename fallback */ }
    const recognized = readCached();
    if (recognized.length > content.length) content = recognized;
    if (content) info = await titleOf(content);
  }
  let title = String(info?.title || '').trim();
  let source = info?.source || '';
  if (!title && content) {
    const fallbackText = titleFromText(content);
    if (fallbackText) { title = fallbackText; source = 'text'; }
  }
  if (!title) {
    return { content, title: fallback, extractedTitle: '', titleSource: 'filename' };
  }
  return {
    content,
    title,
    extractedTitle: title,
    titleSource: source === 'metadata' ? 'metadata' : 'content',
  };
}

/** 出方案：先读 PDF 内容定题名，再按内容聚类 →（可选）模型起名 → 规则优先、聚类兜底分派。 */
export async function proposePlan(root, options = {}) {
  const { llm = null, provider, model, effort, mode = 'flat', onProgress } = options;
  const report = (info) => {
    if (typeof onProgress !== 'function') return;
    try { onProgress(info); } catch { /* progress reporting is best-effort */ }
  };
  report({ stage: '扫描文献', percent: 3, detail: '正在读取目录…' });
  const layout = detectLayout(root);
  const cfg = readTaxonomyConfig(root);

  const items = [];
  const existingNos = new Set();
  let maxNo = 0;
  if (mode === 'flat') {
    for (const t of listTopicDirs(root)) {
      for (const p of listPapers(root, t)) {
        const no = String(p.no || '').trim();
        if (no) { existingNos.add(no); const n = Number(no); if (Number.isFinite(n) && n > maxNo) maxNo = n; }
      }
    }
  }
  if (mode === 'flat') {
    let done = 0;
    for (const name of layout.flatPdfs) {
      report({ stage: '阅读论文内容', percent: Math.min(20, 4 + Math.floor((done * 16) / Math.max(1, layout.flatPdfs.length))), detail: `正在读取第 ${done + 1}/${layout.flatPdfs.length} 篇：${name}` });
      const read = await readPaperContent(root, '', join(root, name), name, {
        onOcr: () => report({ stage: '识别扫描件内容', percent: Math.min(20, 4 + Math.floor((done * 16) / Math.max(1, layout.flatPdfs.length))), detail: `正在识别扫描件第 ${done + 1}/${layout.flatPdfs.length} 篇：${name}` }),
      });
      let no = archiveNoOf(name);
      const n = Number(no);
      if (no && Number.isFinite(n) && n > maxNo && !existingNos.has(no)) maxNo = n;
      if (!no || existingNos.has(no) || (Number.isFinite(n) && n < maxNo && existingNos.has(no))) {
        maxNo += 1;
        while (existingNos.has(String(maxNo))) maxNo += 1;
        no = String(maxNo).padStart(2, '0');
      }
      existingNos.add(no);
      items.push({
        name, title: read.title, original_title: baseNameTitle(name), content: read.content.slice(0, 8000),
        title_source: read.titleSource, no, from: 'flat',
      });
      done += 1;
    }
  } else {
    const total = Math.max(1, layout.totalPdfs || 1);
    let done = 0;
    for (const t of listTopicDirs(root)) {
      for (const p of listPapers(root, t)) {
        report({ stage: '阅读论文内容', percent: Math.min(20, 4 + Math.floor((done * 16) / total)), detail: `正在读取第 ${done + 1}/${total} 篇：${p.name}` });
        const m = readMeta(root, t, p.name) ?? {};
        const id = m.identity ?? {};
        const read = await readPaperContent(root, t, join(root, t, p.name), p.name, {
          onOcr: () => report({ stage: '识别扫描件内容', percent: Math.min(20, 4 + Math.floor((done * 16) / total)), detail: `正在识别扫描件第 ${done + 1}/${total} 篇：${p.name}` }),
        });
        const existingTitle = id.title || p.title || p.stem;
        const title = read.extractedTitle || existingTitle;
        items.push({
          topic: t, name: p.name, no: p.no, title, original_title: existingTitle, venue: id.venue,
          content: read.content.slice(0, 8000), title_source: read.titleSource === 'filename' ? (id.title ? 'metadata' : 'filename') : read.titleSource, from: 'library',
        });
        done += 1;
      }
    }
  }
  if (!items.length) {
    return writePlan(root, { version: 1, mode, created_at: new Date().toISOString(), groups: [], items: [], note: '没有需要处理的文献' });
  }

  report({ stage: '按主题聚类', percent: 22, detail: `正在按论文内容聚类 ${items.length} 篇文献…` });
  const clusters = clusterItems(items);
  const hints = clusters.map((c) => groupHints(items, c.idxs));
  report({ stage: '整理分组线索', percent: 26, detail: `找到 ${clusters.length} 个候选主题` });

  let named = null;
  let namingError = '';
  let namedReused = false;
  if (llm && typeof llm.stream === 'function') {
    try {
      named = await nameClusters(llm, {
        provider, model, effort, hints,
        onProgress: (p) => {
          const chars = Number(p && p.chars) || 0;
          report({
            stage: '模型给专题起名',
            percent: Math.min(84, 28 + Math.floor(chars / 40)),
            detail: `模型正在给 ${clusters.length} 个候选主题起名（第 ${(p && p.attempt) || 1} 次，已收到 ${chars} 字）`,
          });
        },
      });
      if (!(named instanceof Map) || named.size === 0) {
        named = null;
        namingError = '模型没有返回有效分组名';
      }
    } catch (err) {
      named = null;
      namingError = err && err.message ? err.message : String(err);
    }
  } else {
    namingError = llm ? 'Harness 的 llm 服务不可用' : '未传入模型服务';
  }
  // 模型这次没给出可用回复时，如果上一次方案（同一批成员）已经是模型起的名，
  // 就沿用那些名字，不因为一次请求失败把整套专题名降级成关键词。
  if (!named) {
    report({ stage: '按规则归类', percent: 60, detail: '按关键词规则与聚类结果归类…' });
    const prev = reuseNames(root, items, clusters);
    if (prev) {
      named = prev;
      namedReused = true;
    }
  }

  const usedNames = new Set();
  const groups = clusters.map((c, i) => {
    const hint = hints[i];
    const given = named?.get(i);
    const modelName = given ? shortTopicName(given.name) : '';
    return {
      id: `g${i + 1}`,
      name: uniqueGroupName(modelName || heuristicGroupName(hint, i), hint, usedNames),
      keywords: (given?.keywords?.length ? given.keywords : hint.keywords).slice(0, 8),
      description: given?.description || hint.titles[0] || '',
      members: c.idxs,
    };
  });

  const clusterOf = new Map();
  groups.forEach((g) => g.members.forEach((idx) => clusterOf.set(idx, g.id)));
  const known = cfg.categories.flatMap((c) => c.topics);
  report({ stage: '写入分类方案', percent: 95, detail: `正在生成 ${groups.length} 个专题 · ${items.length} 篇文献的方案…` });
  const planItems = items.map((it, idx) => {
    const text = [it.title, it.venue, String(it.content || '').slice(0, 1200)].filter(Boolean).join(' | ');
    const hit = classify(text, cfg);
    const byRule = hit && known.includes(hit) ? hit : null;
    const groupName = groups.find((g) => g.id === clusterOf.get(idx))?.name;
    const { content, ...rest } = it;
    return { ...rest, suggest: byRule || groupName || UNFILED_TOPIC, how: byRule ? 'rule' : 'cluster', group: clusterOf.get(idx) };
  });

  return writePlan(root, {
    version: 1,
    mode,
    created_at: new Date().toISOString(),
    layout: { hasTopics: layout.hasTopics, dirs: layout.dirs.map((d) => d.name), flat: layout.flatPdfs.length },
    groups: groups.map((g) => ({ id: g.id, name: g.name, keywords: g.keywords, description: g.description, count: g.members.length })),
    items: planItems,
    named_by: named ? 'llm' : 'heuristic',
    naming_error: namingError || undefined,
    reused_names: namedReused || undefined,
  });
}

/** 从 start 处的 `{` 找到配对的 `}`（跳过字符串里的括号与转义）；文本被截断时返回 -1。 */
function balancedEnd(s, start) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * 从模型回复里取 groups 数组：
 *  1) 优先找完整、可解析的 JSON 对象（容忍前后夹带说明文字 / 代码块）；
 *  2) 回复被截断或某处坏掉时，逐个抠出 groups 数组里已经完整的组对象，其余组走兜底命名。
 */
function groupsFromReply(text) {
  const raw = String(text || '');
  if (!raw.trim()) throw new Error('no json');
  for (let i = raw.indexOf('{'); i >= 0; i = raw.indexOf('{', i + 1)) {
    const end = balancedEnd(raw, i);
    if (end < 0) break;
    try {
      const obj = JSON.parse(raw.slice(i, end + 1));
      if (obj && Array.isArray(obj.groups)) return obj.groups;
    } catch {
      /* 继续找下一个起始括号 */
    }
  }
  const head = raw.search(/"?groups"?\s*:/);
  const open = head >= 0 ? raw.indexOf('[', head) : -1;
  if (open < 0) throw new Error('no json');
  const partial = [];
  let p = open + 1;
  let closed = false;
  while (p < raw.length) {
    while (p < raw.length && /[\s,]/.test(raw[p])) p += 1;
    if (p >= raw.length || raw[p] === ']') break;
    if (raw[p] !== '{') break;
    const end = balancedEnd(raw, p);
    if (end < 0) break;
    try {
      const g = JSON.parse(raw.slice(p, end + 1));
      if (g && typeof g === 'object') partial.push(g);
    } catch {
      break;
    }
    p = end + 1;
    while (p < raw.length && /\s/.test(raw[p])) p += 1;
    if (raw[p] === ']') { closed = true; break; }
    if (raw[p] === ',') p += 1;
  }
  if (!partial.length) {
    throw new Error(closed ? 'no groups' : '截断，未得到完整分组');
  }
  return partial;
}

function nameMapFromGroups(groups) {
  const out = new Map();
  for (const g of groups) {
    const idx = Number(g && g.index);
    if (!Number.isFinite(idx) || idx < 1) continue;
    const name = shortTopicName(g.name);
    if (!name) continue;
    out.set(idx - 1, {
      name,
      keywords: (Array.isArray(g.keywords) ? g.keywords : []).map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 8),
      description: String(g.description ?? '').slice(0, 120),
    });
  }
  return out;
}

async function nameClusters(llm, { provider, model, effort, hints, onProgress }) {
  const sys = 'You name research-topic clusters of academic papers. Reply with a single complete JSON object only, no markdown fence, no commentary.';
  const lines = hints
    .map((h, i) => `#${i + 1} (${h.count} papers)\nTitles (extracted from inside the PDFs)\n${h.titles.map((t) => `- ${t}`).join('\n')}`
      + (h.snippets?.length ? `\nOpening-text clues (for understanding the subject; ignore formatting noise):\n${h.snippets.map((s) => `- ${s}`).join('\n')}` : '')
      + `\ncandidate keywords: ${h.keywords.join(', ')}`)
    .join('\n\n');
  const user = `Clusters of papers from one researcher's library, obtained by reading each PDF's content:\n\n${lines}\n\n`
    + `There are exactly ${hints.length} clusters (#1..#${hints.length}). For EACH cluster give:
- name: a short, specific Chinese topic name (4-10 Chinese characters, never more than 10), distinct for every cluster; no generic words like "研究" or "论文". 
- keywords: 3-6 topic keywords (you may mix Chinese/English, lowercase).
- description: one short phrase in Chinese.
Keep the whole reply compact so it is never cut off. Output JSON only, exactly in this shape:
{"groups":[{"index":1,"name":"...","keywords":["..."],"description":"..."}]}`;
  const opts = {
    messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
    system: sys,
    temperature: 0.2,
    maxTokens: 3600,
  };
  if (provider) opts.provider = provider;
  if (model) opts.model = model;
  if (effort) opts.reasoningEffort = effort;

  let lastError = null;
  let partial = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let text = '';
    let failure = null;
    let lastReported = 0;
    const emitProgress = (force = false) => {
      if (typeof onProgress !== 'function') return;
      if (!force && text.length - lastReported < 60) return;
      lastReported = text.length;
      try { onProgress({ attempt, chars: text.length }); } catch { /* best-effort */ }
    };
    emitProgress(true);
    try {
      for await (const chunk of llm.stream(opts)) {
        if (!chunk || typeof chunk !== 'object') continue;
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
        // block-end 携带的是整段完整文本；已收到 text-delta 时不能再追加一遍，否则 JSON 会被拼成两份。
        else if (chunk.type === 'block-end' && chunk.block?.type === 'text' && !text) text = String(chunk.block.text || '');
        else if (chunk.type === 'finish' && chunk.reason?.kind === 'error') failure = chunk.reason.failure || {};
        emitProgress();
      }
    } catch (err) {
      failure = { message: err && err.message ? err.message : String(err) };
    }
    if (failure) {
      lastError = new Error(failure.message || failure.code || 'llm error');
      continue;
    }
    try {
      const map = nameMapFromGroups(groupsFromReply(text));
      if (!map.size) throw new Error('没有可用的分组名');
      if (map.size >= hints.length) return map;
      // 只捞到部分组：先留作兜底，再重试一次拿完整名单
      if (!partial || map.size > partial.size) partial = map;
      lastError = new Error(`模型起名回复不完整（第 ${attempt} 次，只得到 ${map.size}/${hints.length} 组，${text.length} 字符）`);
      continue;
    } catch (err) {
      lastError = new Error(`模型起名回复不可用（第 ${attempt} 次，${text.length} 字符）：${err && err.message ? err.message : err}`);
    }
  }
  if (partial) return partial;
  throw lastError || new Error('模型没有返回有效分组名');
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
    const paperTitle = cleanPaperTitleForFile(it.title || it.original_title || baseNameTitle(it.name));
    const archiveNo = String(it.no || archiveNoOf(it.name) || '').replace(/[^\w-]/g, '');
    const desiredStem = (archiveNo ? archiveNo + '-' : '') + paperTitle;
    let newName = desiredStem + '.pdf';
    const sameAsSource = (candidate) => srcDir === toDir && candidate.toLowerCase() === it.name.toLowerCase();
    if (existsSync(join(toDir, newName)) && !sameAsSource(newName)) newName = uniqueName(toDir, desiredStem, '.pdf');
    if (existsSync(join(toDir, newName)) && !sameAsSource(newName)) newName = uniqueName(toDir, stem, '.pdf');
    const dest = join(toDir, newName);
    const newStem = newName.replace(/\.pdf$/i, '');
    const oldMeta = join(srcDir, stem + '.meta.json');
    let m = {};
    if (existsSync(oldMeta)) {
      try { m = JSON.parse(readFileSync(oldMeta, 'utf8')) || {}; } catch { m = {}; }
    }
    try {
      if (!sameAsSource(newName)) renameSync(src, dest);
      // Carry the transcript/metadata sidecars to the new stem; they would otherwise be orphaned.
      let entries = [];
      try { entries = readdirSync(srcDir); } catch { entries = []; }
      for (const entry of entries) {
        if (entry === stem + '.meta.json') continue;
        const suffix = sidecarSuffix(entry, stem);
        if (!suffix) continue;
        const destSide = join(toDir, newStem + suffix);
        if (destSide === join(srcDir, entry)) continue;
        if (existsSync(destSide)) continue;
        try { renameSync(join(srcDir, entry), destSide); } catch { /* 附属文件失败不阻断 PDF 整理 */ }
      }
      m.schema_version = m.schema_version ?? 1;
      m.identity = m.identity ?? {};
      m.identity.title = it.title || m.identity.title || paperTitle;
      if (!m.identity.title_original) m.identity.title_original = it.original_title || m.identity.title;
      m.archive = m.archive ?? {};
      if (archiveNo) m.archive.archive_no = archiveNo;
      m.archive.topic = target;
      m.archive.local_path = `${target}/${newName}`;
      if (newName !== it.name) m.archive.renamed_from = it.name;
      m.archive.title_source = it.title_source || 'content';
      m.archive.moved_at = new Date().toISOString();
      writeMeta(root, target, newName, m);
      try {
        if (existsSync(oldMeta) && oldMeta !== join(toDir, newStem + '.meta.json')) unlinkSync(oldMeta);
      } catch {}
      log.push({ batch, at: new Date().toISOString(), from: it.from === 'flat' ? it.name : `${it.topic}/${it.name}`, to: `${target}/${newName}` });
      moved.push({ from: it.name, topic: target, name: newName, title: it.title, renamed: newName !== it.name, how: it.how, group: it.group });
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
  return { ok: true, batch, moved: moved.length, renamed: moved.filter((x) => x.renamed).length, failed, items: moved, undoHint: '可以点「撤销整理」搬回原位' };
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
      const toStem = toName.replace(/\.pdf$/i, '');
      const fromStem = fromName.replace(/\.pdf$/i, '');
      const srcTopicDir = join(root, toTopic);
      if (fromStem !== toStem) {
        let entries = [];
        try { entries = readdirSync(srcTopicDir); } catch { entries = []; }
        for (const entry of entries) {
          if (entry === toStem + '.meta.json') continue;
          const suffix = sidecarSuffix(entry, toStem);
          if (!suffix) continue;
          const destSide = join(dstDir, fromStem + suffix);
          if (destSide === join(srcTopicDir, entry) || existsSync(destSide)) continue;
          try { renameSync(join(srcTopicDir, entry), destSide); } catch { /* 附属文件失败不阻断撤销 */ }
        }
      }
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
