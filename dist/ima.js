import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import crypto from 'node:crypto';
import { getSecret } from './secrets.js';
import { readLocalConfig, writeLocalConfig } from './config.js';
import { readMeta, writeMeta, listTopicDirs, listPapers } from './library.js';

/**
 * IMA（腾讯 ima 知识库 + 笔记）适配层。
 * 接口依据 vendor/ima-skill 的 references/api.md：
 *   知识库 openapi/wiki/v1/*，笔记 openapi/note/v1/*。
 * 凭证优先取 DSH 凭据库，其次环境变量，最后 ~/.config/ima/ 下的文件。
 */

const BASE = process.env.IMA_BASE_URL || 'https://ima.qq.com';
const WIKI = '/openapi/wiki/v1';
const NOTE = '/openapi/note/v1';
const MAX_BYTES = 200 * 1024 * 1024;
const THROTTLE_MS = 900;

let lastCall = 0;

export function imaCredentials() {
  const read = (p) => {
    try { return fs.readFileSync(p, 'utf8').trim(); } catch { return ''; }
  };
  const dir = path.join(os.homedir(), '.config', 'ima');
  const clientId = getSecret('ima.clientId')
    || process.env.IMA_OPENAPI_CLIENTID
    || process.env.IMA_CLIENT_ID
    || read(path.join(dir, 'client_id'));
  const apiKey = getSecret('ima.apiKey')
    || process.env.IMA_OPENAPI_APIKEY
    || process.env.IMA_API_KEY
    || read(path.join(dir, 'api_key'));
  return { clientId, apiKey, ready: Boolean(clientId && apiKey) };
}

async function throttle() {
  const wait = THROTTLE_MS - (Date.now() - lastCall);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
}

async function callRaw(apiPath, body) {
  const { clientId, apiKey } = imaCredentials();
  if (!clientId || !apiKey) throw new Error('还没有配置 IMA 凭证');
  await throttle();
  const res = await fetch(`${BASE}${apiPath}`, {
    method: 'POST',
    headers: {
      'ima-openapi-clientid': clientId,
      'ima-openapi-apikey': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`IMA 返回了非 JSON（HTTP ${res.status}）`); }
}

// 频控（code 110021）会持续一小段时间，退避重试；其他错误直接抛。
async function call(apiPath, body) {
  let backoff = 2000;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const json = await callRaw(apiPath, body);
    if (json.code === 0) return json.data || {};
    const rate = json.code === 110021 || /频率|稍后重试/.test(json.msg || '');
    if (rate && attempt < 5) {
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 20000);
      continue;
    }
    throw new Error(json.msg || `IMA 错误码 ${json.code}`);
  }
  throw new Error('IMA 一直限速，稍后再试');
}

// ── 配置 ────────────────────────────────────────────────────────────────────
export function imaSettings() {
  const cfg = readLocalConfig().ima || {};
  return {
    enabled: cfg.enabled !== false && Boolean(cfg.kbDefault || cfg.kbByCategory),
    kbDefault: cfg.kbDefault || '',
    kbByCategory: cfg.kbByCategory || {},
    indexNoteId: cfg.indexNoteId || '',
    indexNoteName: cfg.indexNoteName || '0-文章索引',
    appendIndex: cfg.appendIndex !== false,
  };
}

export function saveImaSettings(patch) {
  const cur = readLocalConfig().ima || {};
  writeLocalConfig({ ima: { ...cur, ...patch } });
  return imaSettings();
}

// ── 查询 ────────────────────────────────────────────────────────────────────
export async function addableKnowledgeBases() {
  const out = [];
  let cursor = '';
  for (let i = 0; i < 5; i += 1) {
    const data = await call(`${WIKI}/get_addable_knowledge_base_list`, { cursor, limit: 50 });
    for (const kb of data.addable_knowledge_base_list || []) out.push({ id: kb.id, name: kb.name });
    if (data.is_end || !data.next_cursor) break;
    cursor = data.next_cursor;
  }
  return out;
}

export async function testConnection() {
  const cred = imaCredentials();
  if (!cred.ready) return { ok: false, error: '还没有配置 IMA 凭证' };
  try {
    const list = await addableKnowledgeBases();
    return { ok: true, count: list.length, knowledgeBases: list };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

async function resolveKbId(name, cache) {
  if (cache.has(name)) return cache.get(name);
  const list = await addableKnowledgeBases();
  for (const kb of list) cache.set(kb.name, kb.id);
  if (!cache.has(name)) throw new Error(`找不到知识库「${name}」（可写入的只有：${list.map((k) => k.name).join('、')}）`);
  return cache.get(name);
}

function kbForPaper(meta, settings) {
  const category = meta.archive?.category || '';
  const byCat = settings.kbByCategory || {};
  return byCat[category] || settings.kbDefault || '';
}

// ── COS 上传（PUT Object，签名规则同 vendor/ima-skill/knowledge-base/scripts/cos-upload.cjs）──
function hmacSha1(key, data) {
  return crypto.createHmac('sha1', key).update(data).digest('hex');
}

function sha1(data) {
  return crypto.createHash('sha1').update(data).digest('hex');
}

function cosAuthorization({ secretId, secretKey, method, pathname, headers, startTime, expiredTime }) {
  const keyTime = `${startTime};${expiredTime}`;
  const signKey = hmacSha1(secretKey, keyTime);
  const headerKeys = Object.keys(headers).sort();
  const httpHeaders = headerKeys.map((k) => `${k.toLowerCase()}=${encodeURIComponent(headers[k])}`).join('&');
  const httpString = `${method.toLowerCase()}\n${pathname}\n\n${httpHeaders}\n`;
  const stringToSign = `sha1\n${keyTime}\n${sha1(httpString)}\n`;
  const signature = hmacSha1(signKey, stringToSign);
  return [
    'q-sign-algorithm=sha1',
    `q-ak=${secretId}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    `q-header-list=${headerKeys.map((k) => k.toLowerCase()).join(';')}`,
    'q-url-param-list=',
    `q-signature=${signature}`,
  ].join('&');
}

function cosPut({ credential, filePath, contentType }) {
  return new Promise((resolve, reject) => {
    const content = fs.readFileSync(filePath);
    const hostname = `${credential.bucket_name}.cos.${credential.region}.myqcloud.com`;
    const pathname = `/${credential.cos_key}`;
    const startTime = String(credential.start_time || Math.floor(Date.now() / 1000));
    const expiredTime = String(credential.expired_time || Math.floor(Date.now() / 1000) + 3600);
    const signHeaders = { 'content-length': String(content.length), host: hostname };
    const authorization = cosAuthorization({
      secretId: credential.secret_id,
      secretKey: credential.secret_key,
      method: 'PUT',
      pathname,
      headers: signHeaders,
      startTime,
      expiredTime,
    });
    const req = https.request({
      hostname,
      port: 443,
      path: pathname,
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'Content-Length': content.length,
        Authorization: authorization,
        'x-cos-security-token': credential.token,
      },
      timeout: 300000,
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(true);
        else reject(new Error(`COS 上传失败（HTTP ${res.statusCode}）：${body.slice(0, 200)}`));
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('COS 上传超时')); });
    req.on('error', (err) => reject(err));
    req.write(content);
    req.end();
  });
}

// ── 上传一篇 ────────────────────────────────────────────────────────────────
function fileOf(root, meta, topic, paperName) {
  const rel = (meta.archive?.local_path || '').replace(/\\/g, '/');
  const rootName = path.basename(root);
  const candidates = [];
  if (rel) {
    candidates.push(path.join(root, rel));
    // P0 迁移写的是 "library/专题/文件.pdf"，root 指向 library 时要剥掉首段
    const parts = rel.split('/').filter(Boolean);
    if (parts.length > 1 && parts[0] === rootName) candidates.push(path.join(root, ...parts.slice(1)));
    if (parts.length > 1) candidates.push(path.join(root, ...parts.slice(1)));
  }
  if (topic && paperName) candidates.push(path.join(root, topic, paperName));
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

function indexEntry(meta, name) {
  const lines = [];
  lines.push(`${meta.archive?.archive_no || '—'}、论文名称：${meta.identity?.title || name}`);
  if (meta.identity?.year) lines.push(`年份：${meta.identity.year}`);
  const tags = Array.isArray(meta.tags) ? meta.tags : (meta.identity?.tags || []);
  if (tags.length) lines.push(`标签：${tags.join('、')}`);
  if (meta.identity?.venue) lines.push(`期刊：${meta.identity.venue}`);
  if (meta.identity?.doi) lines.push(`DOI：${meta.identity.doi}`);
  const abs = meta.abstract || meta.identity?.abstract || '';
  if (abs) lines.push(`文章主要内容：${abs}`);
  return lines.join('\n');
}

export async function findIndexNote(name) {
  const data = await call(`${NOTE}/search_note`, {
    search_type: 0,
    start: 0,
    end: 20,
    query_info: { title: String(name || '') },
  });
  const list = data.search_note_infos || [];
  const hit = list.find((x) => (x.note_book_info?.title || '').trim() === String(name || '').trim()) || list[0];
  if (!hit || !hit.note_book_info) return null;
  return { note_id: hit.note_book_info.note_id, title: hit.note_book_info.title };
}

/**
 * 上传单篇：重名检查 → create_media → COS → add_knowledge →（可选）追加索引笔记。
 * 任何一步失败只返回状态，不回滚本地归档。
 */
export async function uploadPaper(root, topic, paperName, options = {}) {
  const settings = options.settings || imaSettings();
  const meta = readMeta(root, topic, paperName);
  if (!meta) return { action: 'failed', reason: '读不到 meta' };

  const kbName = options.kbName || kbForPaper(meta, settings);
  if (!kbName) return { action: 'skipped', reason: '没有配置知识库' };

  const file = fileOf(root, meta, topic, paperName);
  if (!file) return { action: 'skipped', reason: '找不到 PDF 文件' };

  const size = fs.statSync(file).size;
  if (size > MAX_BYTES) {
    return withMeta(root, topic, paperName, meta, { status: 'skipped-oversize', reason: `文件 ${(size / 1048576).toFixed(0)}MB 超过 IMA 200MB 上限` });
  }

  const fileName = path.basename(file);
  const kbs = options.kbCache || new Map();
  let kbId;
  try {
    kbId = await resolveKbId(kbName, kbs);
  } catch (err) {
    return withMeta(root, topic, paperName, meta, { status: 'failed', reason: String(err.message || err) });
  }

  // 1) 重名检查
  try {
    const rep = await call(`${WIKI}/check_repeated_names`, {
      knowledge_base_id: kbId,
      params: [{ name: fileName, media_type: 1 }],
    });
    const hit = (rep.results || []).find((r) => r.is_repeated);
    if (hit) {
      return withMeta(root, topic, paperName, meta, {
        status: 'skipped-duplicate', kb: kbName, kb_id: kbId,
        reason: `知识库里已有同名文件 ${fileName}`,
      });
    }
  } catch (err) {
    return withMeta(root, topic, paperName, meta, { status: 'failed', kb: kbName, reason: String(err.message || err) });
  }

  // 2) create_media
  let media;
  try {
    media = await call(`${WIKI}/create_media`, {
      file_name: fileName,
      file_size: size,
      content_type: 'application/pdf',
      file_ext: 'pdf',
      knowledge_base_id: kbId,
    });
  } catch (err) {
    return withMeta(root, topic, paperName, meta, { status: 'failed', kb: kbName, reason: String(err.message || err) });
  }

  // 3) COS
  try {
    await cosPut({ credential: media.cos_credential, filePath: file, contentType: 'application/pdf' });
  } catch (err) {
    return withMeta(root, topic, paperName, meta, { status: 'failed-cos', kb: kbName, reason: String(err.message || err) });
  }

  // 4) add_knowledge
  let mediaId;
  try {
    const cred = media.cos_credential || {};
    const added = await call(`${WIKI}/add_knowledge`, {
      media_type: 1,
      media_id: media.media_id,
      title: fileName,
      knowledge_base_id: kbId,
      file_info: {
        cos_key: cred.cos_key,
        file_size: size,
        last_modify_time: Math.floor(fs.statSync(file).mtimeMs / 1000),
        file_name: fileName,
      },
    });
    mediaId = added.media_id || media.media_id;
  } catch (err) {
    return withMeta(root, topic, paperName, meta, { status: 'failed-add', kb: kbName, reason: String(err.message || err) });
  }

  // 5) 索引笔记（失败不回滚上传）
  let note = null;
  const indexNoteId = options.indexNoteId || settings.indexNoteId;
  if (settings.appendIndex && indexNoteId) {
    try {
      await call(`${NOTE}/append_doc`, {
        note_id: indexNoteId,
        content_format: 1,
        content: `\n\n---\n\n${indexEntry(meta, fileName)}\n`,
      });
      note = { ok: true, note_id: indexNoteId };
    } catch (err) {
      note = { ok: false, error: String(err.message || err) };
    }
  }

  return withMeta(root, topic, paperName, meta, {
    status: 'uploaded',
    kb: kbName,
    kb_id: kbId,
    media_id: mediaId,
    note,
  });
}

function withMeta(root, topic, paperName, meta, value) {
  const next = { ...meta };
  next.sync = { ...(meta.sync || {}) };
  next.sync.ima = { ...value, at: new Date().toISOString() };
  try {
    writeMeta(root, topic, paperName, next);
  } catch { /* meta 写失败不影响已完成的平台操作 */ }
  return { action: value.status, ...value };
}

/**
 * 批量对账：只查名字不传文件，把 IMA 里已经有的标成 skipped-duplicate。
 * check_repeated_names 一次最多 200 个名字。
 */
// ── 与 IMA 已有条目对账 ─────────────────────────────────────────────────────
// IMA 里的标题是文件名（带 0 填充编号、扩展名、作者后缀），本地标题是清理过的，
// 直接比会全部对不上 —— 统一归一化后再比。
export function baseTitle(s) {
  let t = String(s || '');
  t = t.replace(/\.(pdf|docx?|pptx?|xlsx?)$/i, '');
  t = t.replace(/^\s*\d{1,4}\s*[-_.、]\s*/, '');
  t = t.replace(/\s*\((?:[^()]{0,60})\)\s*$/, '');
  t = t.replace(/\s*\((?:[^()]{0,60})\)\s*$/, '');
  t = t.replace(/[_＿]\s*[\p{L}·.\-]{1,20}\s*$/u, '');
  t = t.replace(/[‐‑‒–—―]/g, '-');
  t = t.toLowerCase();
  t = t.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function titleTokens(s) {
  return new Set(String(s || '').split(' ').filter((w) => w.length > 2));
}

function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function kbNameOf(id) {
  const cache = knCache;
  return cache[id] || id;
}
let knCache = {};

async function listKnowledgeIn(kbId, folderId, depth, out) {
  let cursor = '';
  for (let guard = 0; guard < 300; guard += 1) {
    const body = { knowledge_base_id: kbId, limit: 50 };
    if (cursor) body.cursor = cursor;
    if (folderId) body.folder_id = folderId;
    const data = await call(`${WIKI}/get_knowledge_list`, body);
    for (const it of data.knowledge_list || []) {
      const type = Number(it.media_type);
      if (type === 99 && it.folder_id && depth < 3) {
        await listKnowledgeIn(kbId, it.folder_id, depth + 1, out);
      } else {
        out.push({ kb: kbNameOf(kbId), kbId, mediaId: it.media_id, title: it.title || '', type });
      }
    }
    if (!data.next_cursor || data.is_end === true) break;
    cursor = data.next_cursor;
  }
  return out;
}

let remoteCache = { at: 0, items: [] };

/** 把所有知识库里的文件条目拉下来（10 分钟内复用）。 */
async function listImaFiles(force = false) {
  if (!force && Date.now() - remoteCache.at < 10 * 60 * 1000) return remoteCache.items;
  const kbs = await addableKnowledgeBases();
  knCache = Object.fromEntries(kbs.map((k) => [k.id, k.name]));
  const out = [];
  for (const kb of kbs) {
    await listKnowledgeIn(kb.id, null, 0, out);
  }
  const items = out
    .filter((x) => [1, 3, 9].includes(x.type))
    .map((x) => ({ ...x, base: baseTitle(x.title), tk: titleTokens(baseTitle(x.title)) }));
  remoteCache = { at: Date.now(), items };
  return items;
}

/** 本地每篇 → IMA 里对应的条目（None 表示没有）。 */
export function matchIma(papers, remote, threshold = 0.95) {
  const used = new Set();
  const matched = [];
  const missing = [];
  for (const p of papers) {
    const cands = [p.title, p.stem || p.name].filter(Boolean).map(baseTitle);
    let hit = null;
    let how = '';
    for (const c of cands) {
      hit = remote.find((r) => r.base === c) || null;
      if (hit) { how = 'exact'; break; }
    }
    if (!hit) {
      let best = null;
      let bestScore = 0;
      for (const c of cands) {
        const tk = titleTokens(c);
        for (const r of remote) {
          if (used.has(r.mediaId)) continue;
          const sc = overlap(tk, r.tk);
          if (sc > bestScore) { bestScore = sc; best = r; }
        }
      }
      if (best && bestScore >= threshold) { hit = best; how = 'fuzzy'; }
    }
    if (hit) { used.add(hit.mediaId); matched.push({ paper: p, remote: hit, how }); }
    else missing.push(p);
  }
  return { matched, missing };
}

/** 对账：本地库 vs IMA（只读，不改任何东西）。 */
export async function auditIma(root) {
  const remote = await listImaFiles(true);
  const papers = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      papers.push({
        topic,
        name: paper.name,
        stem: paper.stem,
        no: meta?.archive?.archive_no || paper.no || null,
        title: meta?.identity?.title || paper.title,
      });
    }
  }
  const { matched, missing } = matchIma(papers, remote);
  const perKb = {};
  for (const m of matched) perKb[m.remote.kb] = (perKb[m.remote.kb] || 0) + 1;
  return {
    total: papers.length,
    remoteTotal: remote.length,
    matched: matched.length,
    missing: missing.length,
    perKb,
    missingList: missing.map((p) => ({ no: p.no, topic: p.topic, title: p.title })),
    matchedRows: matched.map((m) => ({ topic: m.paper.topic, name: m.paper.name, titleInIma: m.remote.title, kb: m.remote.kb, mediaId: m.remote.mediaId })),
  };
}

/** 把对账结果写进 meta：IMA 里已有 = skipped-duplicate（不会重复上传）。 */
export function markAudited(root, rows) {
  let marked = 0;
  for (const row of rows || []) {
    const meta = readMeta(root, row.topic, row.name);
    if (!meta) continue;
    const st = meta.sync?.ima?.status;
    if (st === 'uploaded') continue;
    meta.sync = meta.sync || {};
    meta.sync.ima = {
      status: 'skipped-duplicate',
      kb: row.kb,
      media_id: row.mediaId,
      title_in_ima: row.titleInIma,
      reason: 'IMA 里已有同一篇',
      checked_at: new Date().toISOString(),
    };
    writeMeta(root, row.topic, row.name, meta);
    marked += 1;
  }
  return { marked };
}

export async function markExisting(root, items) {
  if (!(items || []).length) return { marked: 0 };
  let res;
  try {
    res = await auditIma(root);
  } catch {
    return { marked: 0 };
  }
  const want = new Set((items || []).map((i) => i.topic + '\u0000' + i.name));
  const rows = res.matchedRows.filter((r) => want.has(r.topic + '\u0000' + r.name));
  return markAudited(root, rows);
}

/** 还没上传到 IMA 的文献。 */
export function imaPending(root) {
  const out = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      if (!meta) continue;
      const st = meta.sync?.ima?.status;
      if (meta.sync?.ima?.decided_at) continue;
      if (st === 'uploaded' || st === 'skipped' || st === 'skipped-duplicate' || st === 'skipped-unsupported-type' || st === 'skipped-oversize') continue;
      out.push({ topic, name: paper.name, no: meta.archive?.archive_no || paper.no, title: meta.identity?.title || paper.title });
    }
  }
  return out;
}

/** 批量上传（串行，避免 IMA 频控）。 */
export async function uploadMany(root, items, onProgress) {
  const settings = imaSettings();
  const kbCache = new Map();
  const results = [];
  for (const [i, item] of items.entries()) {
    let r;
    try {
      r = await uploadPaper(root, item.topic, item.name, { settings, kbCache });
    } catch (err) {
      r = { action: 'failed', reason: String((err && err.message) || err) };
    }
    results.push({ ...item, ...r });
    if (onProgress) onProgress(i + 1, items.length, { ...item, ...r });
  }
  return results;
}

/** 追加一行到索引笔记（供设置页"补一条索引"用）。 */
export async function appendIndex(root, topic, paperName) {
  const settings = imaSettings();
  if (!settings.indexNoteId) throw new Error('还没有配置索引笔记');
  const meta = readMeta(root, topic, paperName);
  if (!meta) throw new Error('读不到 meta');
  const file = fileOf(root, meta, topic, paperName);
  return call(`${NOTE}/append_doc`, {
    note_id: settings.indexNoteId,
    content_format: 1,
    content: `\n\n---\n\n${indexEntry(meta, file ? path.basename(file) : paperName)}\n`,
  });
}

/** W4 用：把 IMA 侧的异常也汇总出来。 */
export function imaIssues(root, max = 50) {
  const groups = {};
  const push = (key, label, hint, row) => {
    if (!groups[key]) groups[key] = { key, label, hint, items: [] };
    groups[key].items.push(row);
  };
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      if (!meta) continue;
      const ima = meta.sync?.ima;
      const st = ima?.status;
      if (ima && ima.decided_at) {
        push('decided', '你已跳过', '不会再提醒；想重新处理就点「恢复」', {
          topic, name: paper.name,
          no: meta.archive?.archive_no || paper.no || null,
          title: meta.identity?.title || paper.title,
          reason: ima.reason || '', at: ima.decided_at || ima.at || null,
        });
        continue;
      }
      if (!st || st === 'uploaded' || st === 'skipped') continue;
      const row = {
        topic, name: paper.name,
        no: meta.archive?.archive_no || paper.no || null,
        title: meta.identity?.title || paper.title,
        reason: ima?.reason || '', at: ima?.at || null,
      };
      if (st === 'failed' || st === 'failed-cos' || st === 'failed-add') push('failed', 'IMA 上传失败', '下次自动同步会重试', row);
      else if (st === 'skipped-oversize') push('oversize', '超过 200MB 没传', 'IMA 单文件上限 200MB，只能本地留档', row);
      else if (st === 'skipped-unsupported-type') push('type', '类型不支持', 'IMA 不收这种格式', row);
      else if (st === 'pending') push('pending', '还没上传', '等自动同步', row);
    }
  }
  const out = Object.values(groups).map((g) => {
    g.items.sort((a, b) => (Number(a.no) || 1e9) - (Number(b.no) || 1e9));
    return { ...g, count: g.items.length, items: g.items.slice(0, max) };
  });
  return { groups: out, total: out.reduce((n, g) => n + g.count, 0) };
}
