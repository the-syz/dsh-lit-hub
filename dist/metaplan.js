// 待补元数据的「三分类」清单 + 逐篇处理（OCR / AI / 手工 / 不用补）
import { join } from 'node:path';
import { statSync, existsSync } from 'node:fs';
import { listTopicDirs, listPapers, readMeta, writeMeta } from './library.js';
import { extractText } from './parse.js';
import { extractLightPaper, isLightEnabled } from './mineru-light.js';

const OCR_MIN_CHARS = 50;

const NON_PAPER = [
  /第\s*\d+\s*版/, /手册/, /handbook/i, /^\s*GB[\s\-_/]?T?/i, /国标/,
  /^chapter\b/i, /第\s*\d+\s*(章|节)/, /讲义|lecture|slides?/i, /使用手册|用户手册|操作手册/,
];

const probeCache = new Map();

function keyOf(topic, name) { return topic + '\u0000' + name; }

function looksNonPaper(title, meta) {
  const t = String(title || '');
  if (NON_PAPER.some((re) => re.test(t))) return '书名 / 手册 / 国标 / 章节片段，本身没有作者年份';
  return null;
}

/** 读首页文字量（带 mtime 缓存），用来判断是不是扫描件 */
async function textCharsOf(root, topic, name) {
  const file = join(root, topic, name);
  let stamp = 0;
  try { stamp = statSync(file).mtimeMs; } catch { return 0; }
  const key = keyOf(topic, name);
  const hit = probeCache.get(key);
  if (hit && hit.stamp === stamp) return hit.chars;
  let chars = 0;
  try {
    const r = await extractText(file, 2);
    chars = String(r.text || '').replace(/\s+/g, '').length;
  } catch { chars = 0; }
  probeCache.set(key, { stamp, chars });
  return chars;
}

function filled(meta) {
  const id = (meta && meta.identity) || {};
  return { authors: (id.authors || []).length > 0, year: Boolean(id.year), venue: Boolean(id.venue), doi: Boolean(id.doi) };
}

/** 待补清单：三类分组。A=需要 OCR（无文字层），B=不是论文（跳过即可），C=有文字可自动/手工补 */
export async function backfillPlan(root, { refresh = false } = {}) {
  if (refresh) probeCache.clear();
  const skipped = [];
  const lightOn = isLightEnabled();
  const groups = {
    ocr: { key: 'ocr', label: '需要 OCR 解析', hint: lightOn ? 'PDF 没有文字层：已开启 MinerU 轻量解析（免 Token），点「OCR 解析」会自动识别，再让 AI 抽字段' : 'PDF 没有文字层：可在「设置 → 阅读与伴读 → 扫描件解析」选择 MinerU 轻量解析（免 Token）或配置云端/本地 MinerU 后点「OCR 解析」，再让 AI 抽字段', items: [] },
    auto: { key: 'auto', label: '可以直接补', hint: '有文字层，AI 或手工都能填', items: [] },
    nonpaper: { key: 'nonpaper', label: '不是论文（建议标记「不用补」）', hint: '教材 / 手册 / 国标 / 章节片段 / 讲义，本来就没有作者年份', items: [] },
  };
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      if (!meta) continue;
      if (meta.identity && meta.identity.meta_skip) {
        skipped.push({ topic, name: paper.name, no: paper.no || String((meta.archive && meta.archive.archive_no) || ''), title: (meta.identity && meta.identity.title) || paper.title || paper.stem });
        continue;
      }
      const f = filled(meta);
      if (f.authors && f.year) continue;
      const title = (meta.identity && meta.identity.title) || paper.title || paper.stem;
      const chars = await textCharsOf(root, topic, paper.name);
      const item = {
        topic, name: paper.name, no: paper.no || String((meta.archive && meta.archive.archive_no) || ''),
        title, year: f.year ? meta.identity.year : null,
        hasAuthors: f.authors, hasVenue: f.venue, hasDoi: f.doi, chars,
        transcript: false,
      };
      item.transcript = existsSync(join(root, topic, paper.stem + '.txt'));
      const nonPaperReason = looksNonPaper(title, meta);
      if (nonPaperReason) { item.reason = nonPaperReason; groups.nonpaper.items.push(item); continue; }
      if (chars <= OCR_MIN_CHARS && !item.transcript) {
        item.reason = '首页取不到文字（扫描件）';
        groups.ocr.items.push(item);
      } else {
        item.reason = item.hasAuthors ? '缺年份' : '缺作者';
        groups.auto.items.push(item);
      }
    }
  }
  const order = (a, b) => (Number(String(a.no).replace(/\D/g, '') || 1e9) - Number(String(b.no).replace(/\D/g, '') || 1e9));
  groups.ocr.items.sort(order);
  groups.auto.items.sort(order);
  groups.nonpaper.items.sort(order);
  const total = groups.ocr.items.length + groups.auto.items.length + groups.nonpaper.items.length;
  return { total, skipped, groups: [groups.ocr, groups.auto, groups.nonpaper] };
}

/** 标记「不用补」/取消标记 */
export function setMetaSkip(root, topic, name, skip) {
  const meta = readMeta(root, topic, name);
  if (!meta) throw new Error('这篇没有 meta');
  meta.identity = meta.identity || {};
  if (skip) meta.identity.meta_skip = true; else delete meta.identity.meta_skip;
  writeMeta(root, topic, name, meta);
  return { ok: true, skip: Boolean(skip) };
}

/** 手工填一篇的字段（只填空，不覆盖已有值） */
export async function applyFields(root, topic, name, fields) {
  const meta = readMeta(root, topic, name);
  if (!meta) throw new Error('这篇没有 meta');
  const { mergeFields } = await import('./backfill.js');
  const clean = {};
  if (fields.authors) clean.authors = String(fields.authors).split(/[,;、，；]/).map((s) => s.trim()).filter(Boolean);
  if (fields.year) { const y = Number(fields.year); if (y >= 1500 && y <= 2100) clean.year = y; }
  if (fields.venue) clean.venue = String(fields.venue).trim();
  if (fields.doi) clean.doi = String(fields.doi).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  if (!Object.keys(clean).length) throw new Error('没有可写入的字段');
  const { meta: next, filled } = mergeFields(meta, clean, 'manual');
  writeMeta(root, topic, name, next);
  return { ok: true, filled: clean, filledFields: filled };
}

/** 用阅读器里已配置的 MinerU 把一篇扫描件解析成文字（复用 vendor/paper-reader） */
export async function ocrOne(root, topic, name, { force = false } = {}) {
  // 开了 MinerU 轻量解析（免 Token）就直接走官方免费接口，缓存落在文献旁，和全文索引共用
  if (isLightEnabled()) {
    const r = await extractLightPaper(root, topic, name, { force });
    probeCache.delete(keyOf(topic, name));
    return { ok: true, chars: r.chars || 0, pages: r.pages || 0, producer: r.source || 'mineru-light' };
  }
  const { resolvePaper } = await import('../vendor/paper-reader/dist/library.js');
  const { transcribePaper } = await import('../vendor/paper-reader/dist/transcribe.js');
  const { readMineruConfig, MINERU_DEFAULTS } = await import('../vendor/paper-reader/dist/mineru-config.js');
  const cfg = (await readMineruConfig()) ?? MINERU_DEFAULTS;
  const mode = cfg.mode || 'off';
  if (mode === 'off') throw new Error('阅读器里还没有配置 MinerU：设置 → 阅读器设置 → 扫描件解析');
  const source = mode === 'cloud' ? 'mineru-cloud' : 'mineru-local';
  const stem = name.replace(/\.pdf$/i, '');
  const ref = resolvePaper(root, { topic, name: stem });
  const r = await transcribePaper(ref, { source, force, mineru: { config: cfg, source: 'hub' } });
  probeCache.delete(keyOf(topic, name));
  return { ok: true, chars: r.chars || 0, pages: r.pageCount || 0, producer: r.producer || source };
}
