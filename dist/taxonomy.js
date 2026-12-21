// dsh-lit-hub — taxonomy model (pure): categories, topic→category mapping and
// the keyword rules that drive automatic classification.
//
// The on-disk shape (.hub/taxonomy.json) is:
//   {
//     "version": 2,
//     "enabled": true,                     // false → one flat group in the UI
//     "categories": [{ "name": "示例大类", "topics": ["示例专题", …] }, …],
//     "topicKeywords": { "示例专题": ["keyword", …] }
//   }
// version 1 (`{ version: 1, topics: { 专题: 大类 } }`) is migrated on read.

const FALLBACK_TOPIC = '其他';
export const FLAT_CATEGORY = '全部文献';

/**
 * 新库（还没有 .hub/taxonomy.json）的初始配置：不预设任何领域分类，
 * 直接把磁盘上已有的专题目录收进一个「全部文献」组，用户再自己拆。
 */
export function bootstrapConfig(dirs = []) {
  const topics = (Array.isArray(dirs) ? dirs : []).filter(Boolean);
  return {
    version: 2,
    enabled: true,
    categories: topics.length ? [{ name: FLAT_CATEGORY, topics: [...topics] }] : [],
    topicKeywords: {},
  };
}

/**
 * 空白配置：没有任何分类、没有任何关键词。真正的"首次配置"由
 * `bootstrapConfig(dirs)` 按磁盘目录生成；这个函数只作为
 * `normalizeConfig` 的底座，保证别人安装后看到的是自己的库，不是作者的库。
 */
export function defaultConfig() {
  return { version: 2, enabled: true, categories: [], topicKeywords: {} };
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Coerce whatever is on disk into a valid config, reconciling it with the topic
 * directories that actually exist (`dirs`). Unknown dirs go to a "其他"-ish
 * category; topics listed but missing on disk are dropped.
 */
export function normalizeConfig(raw, dirs) {
  const dirList = Array.isArray(dirs) && dirs.length ? dirs : null;
  const cfg = defaultConfig();

  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (typeof raw.enabled === 'boolean') cfg.enabled = raw.enabled;

    // v1: { version: 1, topics: { 专题: 大类 } }
    const v1 = raw.topics && typeof raw.topics === 'object' && !Array.isArray(raw.topics) ? raw.topics : null;
    if (v1) {
      const byName = new Map();
      for (const [topic, cat] of Object.entries(v1)) {
        const c = str(cat) || FALLBACK_TOPIC;
        if (!byName.has(c)) byName.set(c, []);
        byName.get(c).push(topic);
      }
      if (byName.size) cfg.categories = [...byName.entries()].map(([name, topics]) => ({ name, topics: [...topics] }));
    } else if (Array.isArray(raw.categories)) {
      const cats = raw.categories
        .filter((c) => c && typeof c === 'object' && str(c.name))
        .map((c) => ({
          name: str(c.name),
          topics: (Array.isArray(c.topics) ? c.topics : []).map(str).filter(Boolean),
        }));
      if (cats.length) cfg.categories = cats;
    }

    if (raw.topicKeywords && typeof raw.topicKeywords === 'object') {
      for (const [topic, list] of Object.entries(raw.topicKeywords)) {
        if (Array.isArray(list)) cfg.topicKeywords[topic] = list.map(str).filter(Boolean);
      }
    }
  }

  const mapped = new Map();
  for (const cat of cfg.categories) {
    for (const topic of cat.topics) {
      if (!mapped.has(topic)) mapped.set(topic, cat.name);
    }
  }

  // Topics on disk that the config does not know about.
  for (const dir of dirList ?? []) {
    if (mapped.has(dir)) continue;
    let target = cfg.categories.find((c) => c.name === FALLBACK_TOPIC) ?? cfg.categories[cfg.categories.length - 1];
    if (!target) {
      target = { name: FALLBACK_TOPIC, topics: [] };
      cfg.categories.push(target);
    }
    target.topics.push(dir);
    mapped.set(dir, target.name);
  }

  // Topics in the config that no longer exist on disk.
  if (dirList) {
    const alive = new Set(dirList);
    const dropped = [...mapped.keys()].filter((t) => !alive.has(t));
    if (dropped.length) {
      for (const cat of cfg.categories) cat.topics = cat.topics.filter((t) => alive.has(t));
      cfg.categories = cfg.categories.filter((c) => c.topics.length > 0);
    }
    for (const t of dropped) delete cfg.topicKeywords[t];
  }

  // Every topic needs a keyword list so auto-classification keeps working.
  for (const topic of mapped.keys()) {
    if (!Array.isArray(cfg.topicKeywords[topic])) cfg.topicKeywords[topic] = [];
  }

  // Categories that ended up empty are dropped, except when everything is empty.
  cfg.categories = cfg.categories.filter((c) => c.topics.length > 0);
  if (!cfg.categories.length) cfg.categories = [{ name: FALLBACK_TOPIC, topics: [...(dirList ?? [])] }];

  return cfg;
}

/** topic → category name */
export function topicMap(cfg) {
  const map = {};
  for (const cat of cfg.categories) for (const t of cat.topics) map[t] = cat.name;
  return map;
}

/** Ordered topic list, as the user arranged it. */
export function topicOrder(cfg) {
  const out = [];
  for (const cat of cfg.categories) for (const t of cat.topics) out.push(t);
  return out;
}

/** Set of topics the config knows about. */
/**
 * Guess a topic from free text (file name, parsed title) using the user's own
 * keyword lists. Hyphens/underscores are flattened first, otherwise
 * "heat-transfer" misses every rule that spells "heat transfer".
 */
export function classify(text, cfg) {
  const s = String(text || '').replace(/[-_]+/g, ' ');
  const order = topicOrder(cfg);
  if (s.trim()) {
    for (const topic of order) {
      const words = cfg.topicKeywords?.[topic];
      if (!Array.isArray(words) || !words.length) continue;
      for (const w of words) {
        if (!w) continue;
        let re;
        try {
          re = new RegExp(w, 'i');
        } catch {
          re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        }
        if (re.test(s)) return topic;
      }
    }
  }
  if (order.includes(FALLBACK_TOPIC)) return FALLBACK_TOPIC;
  if (order.includes('其他')) return '其他';
  return order[0] ?? FALLBACK_TOPIC;
}

/** Merge an old-style `{topic: category}` patch into a config. */
export function applyTopicMap(cfg, map) {
  for (const [topic, category] of Object.entries(map ?? {})) {
    const cat = str(category);
    if (!topic || !cat) continue;
    for (const c of cfg.categories) c.topics = c.topics.filter((t) => t !== topic);
    let target = cfg.categories.find((c) => c.name === cat);
    if (!target) {
      target = { name: cat, topics: [] };
      cfg.categories.push(target);
    }
    target.topics.push(topic);
  }
  cfg.categories = cfg.categories.filter((c) => c.topics.length > 0);
  return cfg;
}

// ── 关键词候选（离线统计，不调模型、不联网） ─────────────────────────────────
// 用途：新库第一次用、或某个专题新增一批文献后，从**标题**里提取高频词，
// 作为该专题的自动分类关键词候选，交给用户确认后保存。
const EN_STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'this', 'that', 'these', 'those', 'its', 'their',
  'study', 'studies', 'analysis', 'analyses', 'based', 'using', 'used', 'use', 'via', 'under',
  'between', 'among', 'through', 'over', 'after', 'before', 'during', 'toward', 'towards',
  'new', 'novel', 'recent', 'review', 'overview', 'survey', 'paper', 'article', 'approach',
  'approaches', 'method', 'methods', 'methodology', 'model', 'models', 'modeling', 'modelling',
  'result', 'results', 'case', 'cases', 'effect', 'effects', 'role', 'impact', 'influence',
  'towards', 'versus', 'vs', 'not', 'but', 'also', 'more', 'most', 'some', 'such', 'than',
  'can', 'may', 'will', 'would', 'should', 'could', 'has', 'have', 'been', 'was', 'were', 'are',
  'is', 'be', 'on', 'in', 'of', 'to', 'by', 'an', 'as', 'at', 'or', 'it', 'we', 'our',
]);
const ZH_EDGE = /^[的了与和在中之其及以对为把被从向到就都也还又很更最吗呢吧啊]/;
const ZH_STOP = new Set(['研究', '分析', '方法', '基于', '一种', '问题', '应用', '影响', '特性', '实验', '数值', '模拟', '的', '与', '和', '及', '在', '中']);

/**
 * 从一组标题里挑高频词。英文取长度 ≥3 的单词，中文取 2 字组合；
 * 只保留出现 ≥ minCount 次的，按频次排序后取前 max 个。
 */
export function keywordCandidates(titles, { max = 12, minCount = 2 } = {}) {
  const en = new Map();
  const zh = new Map();
  const bump = (map, t) => map.set(t, (map.get(t) ?? 0) + 1);
  for (const raw of Array.isArray(titles) ? titles : []) {
    const s = String(raw ?? '').toLowerCase();
    for (const w of s.match(/[a-z][a-z0-9-]{2,}/g) ?? []) {
      if (EN_STOP.has(w)) continue;
      bump(en, w);
      // 复数归一：exchangers → exchanger，让关键词在标题里更容易对上
      if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') && !/(sis|us|is)$/.test(w)) {
        const one = w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.slice(0, -1);
        if (!EN_STOP.has(one)) bump(en, one);
      }
    }
    // 中文按 2~4 字连续片段统计，再按「长词优先、被更长词包含则丢弃」去噪
    for (const run of s.match(/[\u4e00-\u9fff]+/g) ?? []) {
      for (let n = 4; n >= 2; n -= 1) {
        for (let i = 0; i + n <= run.length; i += 1) {
          const g = run.slice(i, i + n);
          if (ZH_EDGE.test(g) || ZH_STOP.has(g)) continue;
          bump(zh, g);
        }
      }
    }
  }
  const zhPicked = [];
  for (const [g, c] of [...zh].filter(([, c]) => c >= minCount).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)) {
    if (zhPicked.some((k) => k.includes(g) || g.includes(k))) continue;
    zhPicked.push(g);
  }
  const enPicked = [...en].filter(([, c]) => c >= minCount).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  const merged = [...enPicked];
  for (const g of zhPicked) if (!merged.includes(g)) merged.push(g);
  return merged.slice(0, max);
}