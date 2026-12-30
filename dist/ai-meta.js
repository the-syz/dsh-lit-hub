// AI 补齐元数据：把每篇的首页文本交给 Harness 里的模型，抽作者/年份/期刊/DOI。
// 原则和 backfill.js 一致：只填空字段，来源记成 ai，绝不覆盖已有值。
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { listPapers, listTopicDirs, readMeta, writeMeta } from './library.js';
import { crossref, extractText } from './parse.js';
import { needsBackfill, mergeFields } from './backfill.js';

const AI_SYSTEM = [
  '你是文献元数据抽取器。用户给你一篇论文的文件名和首页文本。',
  '只输出一个 JSON 对象，不要解释、不要 Markdown 代码块。格式：',
  '{"authors":["姓, 名"],"year":1999,"venue":"期刊或会议名","doi":"10.xxxx/xxxx"}',
  '规则：',
  '1. 只写文本里确实出现的信息；不确定就写 null，绝不猜测。',
  '2. authors 用 "Last, First" 形式；中文姓名保留原文（如 "李思远"）。',
  '3. year 是四位数字；venue 是期刊/会议/出版社名，不要卷期页码。',
  '4. doi 只写形如 10.xxxx/yyyy 的字符串，没有就 null。',
].join('\n');

const EFFORT_ORDER = ['off', 'none', 'minimal', 'low', 'medium', 'high'];

/** 从模型声明的 reasoning.efforts 里挑最省的一档 */
export function pickEffort(efforts = []) {
  const ids = (efforts || [])
    .map((e) => (typeof e === 'string' ? e : e && e.id))
    .filter((v) => typeof v === 'string' && v);
  if (!ids.length) return undefined;
  for (const want of EFFORT_ORDER) {
    const hit = ids.find((id) => id.toLowerCase() === want);
    if (hit) return hit;
  }
  for (const want of EFFORT_ORDER) {
    const hit = ids.find((id) => id.toLowerCase().includes(want));
    if (hit) return hit;
  }
  return ids[ids.length - 1];
}

function cleanDoi(v) {
  let s = String(v || '').trim();
  if (!s || s === 'null' || s === 'N/A') return null;
  s = s.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  s = s.replace(/[.,;)\]]+$/, '');
  return /^10\.\d{4,9}\/\S+$/i.test(s) ? s : null;
}

function cleanAuthors(v) {
  let list = [];
  if (Array.isArray(v)) list = v;
  else if (typeof v === 'string' && v.trim()) list = v.split(/[;,、，；]| and /i);
  return list
    .map((a) => String(a == null ? '' : a).trim())
    .filter((a) => a && a !== 'null' && a !== 'N/A')
    .slice(0, 40);
}

/** 从模型回复里抠出 JSON 并规整成 meta 字段；失败返回 null */
export function parseMetaReply(reply) {
  if (!reply || typeof reply !== 'string') return null;
  let text = reply.trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  text = text.slice(start, end + 1);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const authors = cleanAuthors(data.authors);
  const yearNum = Number(typeof data.year === 'string' ? data.year.replace(/[^\d]/g, '') : data.year);
  const year = Number.isFinite(yearNum) && yearNum >= 1500 && yearNum <= 2100 ? yearNum : null;
  const venueRaw = String(data.venue == null ? '' : data.venue).trim();
  const venue = venueRaw && venueRaw !== 'null' && venueRaw !== 'N/A' ? venueRaw.slice(0, 200) : null;
  const doi = cleanDoi(data.doi);
  if (!authors.length && !year && !venue && !doi) return null;
  return { authors: authors.length ? authors : null, year, venue, doi };
}

/** 交给模型的提示词正文 */
export function buildPrompt(fileName, text) {
  const body = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 6000);
  return `文件名：${fileName || '(未知)'}\n\n首页文本：\n${body}\n\n请输出 JSON。`;
}

async function ask(llm, { provider, model, effort, fileName, text, signal }) {
  const options = {
    provider,
    model,
    temperature: 0,
    maxTokens: 800,
    system: AI_SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: buildPrompt(fileName, text) }] }],
  };
  if (effort) options.reasoningEffort = effort;
  if (signal) options.signal = signal;
  let out = '';
  let failure = null;
  for await (const chunk of llm.stream(options)) {
    if (!chunk || typeof chunk !== 'object') continue;
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') out += chunk.text;
    else if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text' && !out) out = String(chunk.block.text || '');
    else if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') failure = chunk.reason.failure || {};
  }
  if (failure) throw new Error(failure.message || failure.code || 'model call failed');
  return out;
}

/** 列出可用模型与推理档，供设置页下拉框 */
export async function aiModels(llm, defaults) {
  if (!llm || typeof llm.stream !== 'function') {
    return { ready: false, error: 'Harness 的 llm 服务不可用', providers: [], models: [], efforts: [] };
  }
  const providers = (llm.listProviders() || []).map((p) => ({ id: p.id, name: p.name || p.id }));
  const models = [];
  for (const p of providers) {
    try {
      const list = await llm.listModels(p.id);
      for (const m of list || []) models.push({ provider: p.id, model: m.id, name: m.name || m.id });
    } catch {
      /* 单个 provider 不可用就跳过 */
    }
  }
  let current = null;
  try {
    current = defaults && typeof defaults.currentSelection === 'function' ? defaults.currentSelection() : null;
  } catch {
    current = null;
  }
  const preferred =
    (current && models.find((m) => m.provider === current.provider && m.model === current.model)) ||
    models.find((m) => /flash|mini|lite/i.test(m.model)) ||
    models[0] ||
    null;
  let efforts = [];
  let defaultEffort;
  if (preferred) {
    try {
      const info = await llm.resolveModelInfo(preferred.provider, preferred.model);
      efforts = ((info && info.reasoning && info.reasoning.efforts) || []).map((e) => ({
        id: typeof e === 'string' ? e : e.id,
        name: (typeof e === 'object' && e && e.name) || (typeof e === 'string' ? e : e.id),
      }));
      defaultEffort = pickEffort(efforts);
    } catch {
      /* 模型元数据拿不到就不声明档位 */
    }
  }
  return { ready: models.length > 0, providers, models, current, preferred, efforts, defaultEffort };
}

/** 找一篇的本地文件路径 */
function fileOf(root, topic, name) {
  return join(root, topic, name);
}

/** 伴读已经转录过的话，优先用转录稿（扫描件靠它才有文字） */
function readTranscript(root, topic, name) {
  const stem = String(name || '').replace(/\.pdf$/i, '');
  for (const ext of ['.mineru.md', '.txt']) {
    try {
      const text = readFileSync(join(root, topic, stem + ext), 'utf8');
      if (text && text.trim().length > 40) return text.slice(0, 8000);
    } catch {
      /* 没有就试下一个 */
    }
  }
  return null;
}

/**
 * 对缺作者/年份的文献逐篇调模型抽元数据。
 * options: { llm, provider, model, effort, limit, onProgress, dryRun, signal,
 *            extract = extractText, verify = crossref }
 */
export async function aiBackfill(root, options = {}) {
  const {
    llm,
    provider,
    model,
    effort,
    limit = 200,
    onProgress,
    wait,
    dryRun = false,
    signal,
    extract = extractText,
    verify = crossref,
    only = null,
  } = options;
  if (!llm || typeof llm.stream !== 'function') throw new Error('Harness 的 llm 服务不可用');
  if (!provider || !model) throw new Error('还没有选择模型');

  const allowed = Array.isArray(only) && only.length
    ? new Set(only.map((o) => String(o.topic) + '\u0000' + String(o.name)))
    : null;
  const targets = [];
  for (const topic of listTopicDirs(root)) {
    for (const p of listPapers(root, topic)) {
      if (allowed && !allowed.has(topic + '\u0000' + p.name)) continue;
      const meta = readMeta(root, topic, p.name);
      if (!meta || !needsBackfill(meta)) continue;
      targets.push({ topic, name: p.name, meta, title: p.title, no: p.no });
    }
  }
  const slice = targets.slice(0, Math.max(1, Number(limit) || 200));
  let tried = 0;
  let updated = 0;
  let failed = 0;
  let noText = 0;
  let fromTranscript = 0;
  const failures = [];
  const updatedItems = [];

  for (const t of slice) {
    if (typeof wait === 'function') await wait();
    tried += 1;
    try {
      let text = readTranscript(root, t.topic, t.name) || '';
      if (text) fromTranscript += 1;
      if (!text) {
        const extracted = await extract(fileOf(root, t.topic, t.name), 3);
        text = extracted && extracted.text ? extracted.text : '';
      }
      if (!text || text.trim().length < 40) {
        noText += 1;
        failures.push({ no: t.no, title: t.title, reason: '首页没取到文字（扫描件）' });
        continue;
      }
      const reply = await ask(llm, { provider, model, effort, fileName: t.name, text, signal });
      const fields = parseMetaReply(reply);
      if (!fields) {
        failed += 1;
        failures.push({ no: t.no, title: t.title, reason: '模型没给出可用的 JSON', reply: String(reply || '').slice(0, 240) });
        continue;
      }
      let merged = fields;
      if (fields.doi) {
        const rec = await verify(fields.doi);
        if (rec) {
          merged = {
            authors: rec.authors || fields.authors,
            year: rec.year || fields.year,
            venue: rec.venue || fields.venue,
            doi: rec.doi || fields.doi,
          };
        }
      }
      const { meta, filled } = mergeFields(t.meta, merged, 'ai');
      if (filled.length && !dryRun) {
        writeMeta(root, t.topic, t.name, meta);
        updated += 1;
        updatedItems.push({ topic: t.topic, name: t.name });
      } else if (!filled.length) {
        failed += 1;
        failures.push({ no: t.no, title: t.title, reason: '模型没给出新字段' });
      }
    } catch (err) {
      failed += 1;
      failures.push({ no: t.no, title: t.title, reason: String((err && err.message) || err) });
    }
    if (typeof onProgress === 'function' && (tried % 3 === 0 || tried === slice.length)) {
      onProgress({ tried, total: slice.length, updated, failed, noText });
    }
  }

  return {
    stage: 'ai',
    total: slice.length,
    targets: targets.length,
    tried,
    updated,
    failed,
    noText,
    fromTranscript,
    failures: failures.slice(0, 30),
    updatedItems,
  };
}
