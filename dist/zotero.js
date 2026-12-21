import fs from 'node:fs';
import path, { basename } from 'node:path';
import { getSecret, dshHome } from './secrets.js';
import { readMeta, writeMeta, listTopicDirs, listPapers } from './library.js';
import { readLocalConfig, writeLocalConfig } from './config.js';

const API = 'https://api.zotero.org';
const UA = 'dsh-lit-hub/1.0.0';
let lastCall = 0;

export function zoteroSettings() {
  const cfg = readLocalConfig().zotero || {};
  return {
    enabled: cfg.enabled !== false,
    libraryType: cfg.libraryType === 'group' ? 'group' : 'user',
    userId: String(cfg.userId || ''),
    groupId: String(cfg.groupId || ''),
    collection: String(cfg.collection || ''),
    pushAttachment: cfg.pushAttachment === true,
  };
}

export function saveZoteroSettings(patch) {
  const cfg = { ...zoteroSettings(), ...(patch || {}) };
  writeLocalConfig({ zotero: cfg });
  return cfg;
}

function creds() {
  const apiKey = getSecret('zotero.apiKey') || process.env.ZOTERO_API_KEY || '';
  const cfg = zoteroSettings();
  const userId = cfg.userId || getSecret('zotero.userId') || process.env.ZOTERO_USER_ID || '';
  return { apiKey, cfg, userId };
}

async function api(apiKey, pathname, init = {}) {
  const wait = 1000 - (Date.now() - lastCall);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const res = await fetch(API + pathname, {
    ...init,
    headers: {
      'Zotero-API-Key': apiKey,
      'Zotero-API-Version': '3',
      'User-Agent': UA,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body, text };
}

function libraryPath(cfg, userId) {
  if (cfg.libraryType === 'group' && cfg.groupId) return `/groups/${cfg.groupId}`;
  return `/users/${userId}`;
}

/** Ask Zotero who this key belongs to. Doubles as the settings-page connection test. */
export async function testConnection(patch = {}) {
  const base = creds();
  const apiKey = patch.apiKey || base.apiKey;
  if (!apiKey) return { ok: false, error: '还没有填 API Key' };
  const userId = String(patch.userId || base.userId || '');
  const res = await api(apiKey, `/keys/${apiKey}`);
  if (!res.ok) return { ok: false, error: `Zotero 返回 ${res.status}：${(res.text || '').slice(0, 200)}` };
  const info = res.body || {};
  const effectiveUser = String(info.userID || userId || '');
  if (userId && effectiveUser && userId !== effectiveUser) {
    return {
      ok: false,
      error: `Key 属于用户 ${effectiveUser}（${info.username || ''}），和填的 ${userId} 不一致`,
    };
  }
  const access = info.access?.user || {};
  return {
    ok: true,
    userID: effectiveUser,
    username: info.username || '',
    library: access.library === true,
    write: access.write === true,
    files: access.files === true,
  };
}

export async function listCollections() {
  const { apiKey, cfg, userId } = creds();
  if (!apiKey || !userId) return { ok: false, error: '还没有配置 Zotero 凭证', collections: [] };
  const res = await api(apiKey, `${libraryPath(cfg, userId)}/collections?limit=100`);
  if (!res.ok) return { ok: false, error: `Zotero 返回 ${res.status}`, collections: [] };
  const list = Array.isArray(res.body) ? res.body : [];
  return {
    ok: true,
    collections: list.map((c) => ({ key: c.key, name: c.data?.name || c.key, parent: c.data?.parentCollection || null })),
  };
}

async function ensureCollection(cfg, userId, apiKey) {
  const wanted = String(cfg.collection || '').trim();
  if (!wanted) return null;
  const res = await listCollections();
  if (!res.ok) return null;
  const hit = res.collections.find((c) => c.name === wanted || c.key === wanted);
  if (hit) return hit.key;
  const created = await api(apiKey, `${libraryPath(cfg, userId)}/collections`, {
    method: 'POST',
    body: JSON.stringify([{ name: wanted, parentCollection: false }]),
  });
  const entry = Array.isArray(created.body?.success) ? Object.values(created.body.success)[0] : null;
  return entry?.key || null;
}

const TYPE_MAP = {
  'journal-article': 'journalArticle',
  'proceedings-article': 'conferencePaper',
  book: 'book',
  'book-chapter': 'bookSection',
  'posted-content': 'preprint',
  dissertation: 'thesis',
  report: 'report',
  'edited-book': 'book',
};

/** Cross-reference type name → Zotero item type (unknown falls back to journalArticle). */
function zoteroItemType(meta) {
  const fromParser = String(meta?.provenance?.source || '');
  const guess = String(meta?.identity?.type || '');
  void fromParser;
  return TYPE_MAP[guess] || 'journalArticle';
}

function creatorsOf(meta) {
  const authors = Array.isArray(meta?.identity?.authors) ? meta.identity.authors : [];
  return authors.filter(Boolean).slice(0, 40).map((name) => {
    const clean = String(name).replace(/\s+/g, ' ').trim();
    const idx = clean.lastIndexOf(' ');
    if (idx <= 0) return { creatorType: 'author', lastName: clean || 'Unknown', firstName: '' };
    return {
      creatorType: 'author',
      firstName: clean.slice(0, idx).trim(),
      lastName: clean.slice(idx + 1).trim(),
    };
  });
}

function extraLines(meta, ima) {
  const a = meta?.archive || {};
  const lines = [
    `Local-Path: ${a.local_path || ''}`,
    `SHA256: ${meta?.identity?.sha256 || ''}`,
    `Archive-No: ${a.archive_no || ''}`,
    `Managed-By: lit-hub`,
  ];
  if (ima?.kb) lines.push(`IMA-KB: ${ima.kb}`);
  if (ima?.mediaId) lines.push(`IMA-Media-ID: ${ima.mediaId}`);
  if (ima?.status) lines.push(`IMA-Status: ${ima.status}`);
  return lines.join('\n');
}

function buildItem(meta, collectionKey) {
  const id = meta?.identity || {};
  const item = {
    itemType: zoteroItemType(meta),
    title: id.title || 'Untitled',
    creators: creatorsOf(meta),
    date: id.year ? String(id.year) : '',
    DOI: id.doi || '',
    extra: extraLines(meta, meta?.sync?.ima),
    tags: (Array.isArray(meta?.tags) ? meta.tags : []).slice(0, 20).map((t) => ({ tag: String(t) })),
  };
  if (id.venue) {
    if (item.itemType === 'conferencePaper') item.proceedingsTitle = id.venue;
    else if (item.itemType === 'book') item.publisher = id.venue;
    else item.publicationTitle = id.venue;
  }
  if (collectionKey) item.collections = [collectionKey];
  return item;
}

/** Look for an existing Zotero item by DOI first, then by the SHA256 we wrote into extra. */
async function findExisting(meta) {
  const { apiKey, cfg, userId } = creds();
  if (!apiKey || !userId) return null;
  const base = libraryPath(cfg, userId);
  const doi = String(meta?.identity?.doi || '');
  if (doi) {
    const res = await api(apiKey, `${base}/items?q=${encodeURIComponent(doi)}&qmode=everything&limit=5`);
    if (res.ok && Array.isArray(res.body)) {
      const hit = res.body.find((it) => (it.data?.DOI || '').toLowerCase() === doi.toLowerCase());
      if (hit) return { key: hit.key, version: hit.version, item: hit.data };
    }
  }
  const sha = String(meta?.identity?.sha256 || '');
  if (sha) {
    const res = await api(apiKey, `${base}/items?q=${encodeURIComponent(sha)}&qmode=everything&limit=5`);
    if (res.ok && Array.isArray(res.body)) {
      const hit = res.body.find((it) => String(it.data?.extra || '').includes(sha));
      if (hit) return { key: hit.key, version: hit.version, item: hit.data };
    }
  }
  return null;
}

/** Create or update one Zotero item for a paper in the library. Updates meta.sync.zotero. */
/** Payload for a Zotero child attachment that links (not copies) the local PDF. */
export function buildLinkedAttachmentItem(parentKey, absPath) {
  return {
    itemType: 'attachment',
    parentItem: parentKey,
    linkMode: 'linked_file',
    title: basename(String(absPath || '')),
    contentType: 'application/pdf',
    path: String(absPath || ''),
  };
}

/** Create the linked-file child once; returns {ok, key, skipped}. */
async function ensureLinkedAttachment(apiKey, base, parentKey, absPath, force = false) {
  if (!parentKey || !absPath) return { ok: false, error: '缺少条目 key 或文件路径' };
  const kids = await api(apiKey, base + '/items/' + parentKey + '/children');
  if (kids && kids.ok) {
    const list = Array.isArray(kids.body) ? kids.body : [];
    const same = list.find((it) => it && it.data && it.data.itemType === 'attachment' && it.data.path === absPath);
    if (same) return { ok: true, key: same.key, skipped: true, reason: 'already-linked' };
    const anyPdf = list.find((it) => it && it.data && it.data.itemType === 'attachment'
      && (it.data.contentType === 'application/pdf' || /\.pdf$/i.test(it.data.filename || it.data.path || '')));
    if (anyPdf && !force) return { ok: true, key: anyPdf.key, skipped: true, reason: 'already-has-pdf' };
  }
  const res = await api(apiKey, base + '/items', {
    method: 'POST',
    body: JSON.stringify([buildLinkedAttachmentItem(parentKey, absPath)]),
  });
  if (!res.ok) return { ok: false, error: 'Zotero ' + res.status + '：' + String(res.text || '').slice(0, 200) };
  const bag = res.body && (res.body.successful || res.body.success);
  const entry = bag ? Object.values(bag)[0] : null;
  const key = entry && (entry.key || (entry.data && entry.data.key));
  return key ? { ok: true, key } : { ok: false, error: '附件没有返回 key' };
}
export async function pushPaper(root, topic, paperName) {
  const { apiKey, cfg, userId } = creds();
  if (!apiKey) return { ok: false, error: '还没有配置 Zotero API Key' };
  if (!userId) return { ok: false, error: '还没有配置 Zotero 用户 ID' };
  const meta = readMeta(root, topic, paperName);
  if (!meta) return { ok: false, error: '这篇还没有 meta，先入库整理' };

  const collectionKey = await ensureCollection(cfg, userId, apiKey);
  const base = libraryPath(cfg, userId);
  const existing = await findExisting(meta);
  const payload = buildItem(meta, collectionKey);

  if (existing) {
    const res = await api(apiKey, `${base}/items/${existing.key}`, {
      method: 'PUT',
      headers: { 'If-Unmodified-Since-Version': String(existing.version || 0) },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false, error: `Zotero ${res.status}：${(res.text || '').slice(0, 200)}` };
    const next = markSynced(meta, { key: existing.key, action: 'updated', topic, paperName });
    const attachment = await maybeAttach(root, cfg, userId, apiKey, base, existing.key, topic, paperName, next);
    writeMeta(root, topic, paperName, next);
    return { ok: true, key: existing.key, action: 'updated', attachment };
  }

  const res = await api(apiKey, `${base}/items`, {
    method: 'POST',
    body: JSON.stringify([payload]),
  });
  if (!res.ok) return { ok: false, error: `Zotero ${res.status}：${(res.text || '').slice(0, 200)}` };
  const bag = res.body?.successful || res.body?.success || null;
  const entry = bag ? Object.values(bag)[0] : null;
  const key = entry?.key || entry?.data?.key || null;
  const failedEntry = res.body?.failed ? Object.values(res.body.failed)[0] : null;
  if (!key) return { ok: false, error: 'Zotero 没有返回条目 key' + (failedEntry ? '：' + JSON.stringify(failedEntry).slice(0, 200) : '') };
  const next = markSynced(meta, { key, action: 'created', topic, paperName });
  const attachment = await maybeAttach(root, cfg, userId, apiKey, base, key, topic, paperName, next);
  writeMeta(root, topic, paperName, next);
  return { ok: true, key, action: 'created', attachment };
}

/** Attach a linked_file child when the user turned it on; never fail the push because of it. */
async function maybeAttach(root, cfg, userId, apiKey, base, key, topic, paperName, next) {
  if (!cfg || cfg.pushAttachment !== true) return null;
  try {
    const abs = path.join(root, topic, paperName);
    const r = await ensureLinkedAttachment(apiKey, base, key, abs);
    if (next && next.sync && next.sync.zotero) {
      next.sync.zotero.attachment = r.ok
        ? { mode: 'linked_file', path: abs, key: r.key || null, skipped: !!r.skipped }
        : { mode: 'linked_file', path: abs, error: r.error || 'unknown' };
    }
    return r;
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}
function markSynced(meta, { key, action, topic, paperName }) {
  const sync = { ...(meta.sync || {}) };
  sync.zotero = {
    status: 'verified',
    key: key || null,
    action,
    library: zoteroSettings().libraryType,
    synced_at: new Date().toISOString(),
    local_path: `${topic}/${paperName}`,
  };
  return { ...meta, sync };
}

/** Every paper whose zotero status is not verified yet. */
export function pendingPapers(root, { includeDecided = false, archiveNo = false } = {}) {
  const out = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      if (!meta) continue;
      const zs = meta.sync?.zotero?.status;
      if (zs === 'verified' || zs === 'linked' || zs === 'local-only' || zs === 'skipped') continue;
      if (!includeDecided && meta.sync?.zotero?.decided_at) continue;
      out.push({
        topic, name: paper.name,
        no: archiveNo ? (meta.archive?.archive_no || paper.no) : paper.no,
        title: meta.identity?.title || paper.title,
      });
    }
  }
  return out;
}

async function pushMany(root, items, onProgress) {
  const results = [];
  for (const [i, item] of items.entries()) {
    // 批量推送时先过一道"是不是论文"的闸：章节片段、教材碎片不新建条目
    const meta = readMeta(root, item.topic, item.name);
    if (!meta || !isPaperLike(meta)) {
      const r = { ok: true, skipped: !meta ? '没有 meta' : '不是论文，按规则不新建条目' };
      results.push({ ...item, ...r });
      if (onProgress) onProgress(i + 1, items.length, { ...item, ...r });
      continue;
    }
    const r = await pushPaper(root, item.topic, item.name);
    results.push({ ...item, ...r });
    if (onProgress) onProgress(i + 1, items.length, { ...item, ...r });
  }
  return results;
}

// ── 匹配已有条目（不新建） ────────────────────────────────────────────────────
// 用户库里本来就有 300+ 条 Zotero 条目，第一批要做的不是"推送新条目"，而是
// 把本地 PDF 对到已有条目上：DOI → 标题精确 → 标题模糊（去掉 _作者 后缀再比）。

function normalizeTitle(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

/** 从 Zotero 条目的 extra 里抓出所有 sha256（历史上大小写两种写法都出现过）。 */
function extraSha256(extra) {
  const out = [];
  const re = /^\s*sha256\s*[:：]\s*([0-9a-f]{64})\s*$/gim;
  let m;
  while ((m = re.exec(String(extra || ''))) !== null) out.push(m[1].toLowerCase());
  return out;
}

/** 去掉 "_某作者" 这类中文作者后缀、末尾括号注释。 */
function stripAuthorSuffix(t) {
  return String(t || '')
    .replace(/[_＿]\s*[\u4e00-\u9fa5]{2,4}\s*$/g, '')
    .replace(/\s*[（(][^)）]{1,30}[)）]\s*$/g, '')
    .trim();
}

function tokens(t) {
  return new Set(
    String(t || '')
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ')
      .split(' ')
      .filter((w) => w.length > 2),
  );
}

function jaccard(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter += 1;
  return inter / (A.size + B.size - inter);
}

function remoteIndexPath() {
  return path.join(dshHome(), 'lit-hub', 'zotero-index.json');
}

/** 拉全库条目（只取 top-level，不含附件/笔记），落一份缓存。 */
export async function buildRemoteIndex(force = false) {
  const { apiKey, cfg, userId } = creds();
  if (!apiKey || !userId) throw new Error('还没有配置 Zotero 凭证');
  const file = remoteIndexPath();
  if (!force) {
    try {
      const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (cached && Array.isArray(cached.items) && Date.now() - Date.parse(cached.builtAt) < 24 * 3600e3) {
        return cached;
      }
    } catch { /* rebuild */ }
  }
  const base = libraryPath(cfg, userId);
  const items = [];
  let start = 0;
  for (;;) {
    const res = await api(apiKey, `${base}/items/top?limit=100&start=${start}`);
    if (!res.ok) throw new Error(`Zotero ${res.status}：${(res.text || '').slice(0, 160)}`);
    const page = Array.isArray(res.body) ? res.body : [];
    for (const it of page) {
      items.push({
        key: it.key,
        version: it.version,
        itemType: it.data?.itemType || '',
        title: it.data?.title || '',
        doi: it.data?.DOI || '',
        extra: it.data?.extra || '',
        sha256: extraSha256(it.data?.extra || ''),
        collectionKeys: it.data?.collections || [],
      });
    }
    start += page.length;
    if (page.length < 100) break;
  }
  const index = { builtAt: new Date().toISOString(), library: cfg.libraryType === 'group' ? cfg.groupId : userId, items };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(index, null, 2) + '\n', 'utf8');
  return index;
}

function suggestMatch(meta, index) {
  const title = meta?.identity?.title || '';
  const doi = String(meta?.identity?.doi || '').toLowerCase();
  const sha = String(meta?.identity?.sha256 || '').toLowerCase();
  const items = index?.items || [];
  if (doi) {
    const hit = items.find((it) => String(it.doi || '').toLowerCase() === doi);
    if (hit) return { key: hit.key, version: hit.version, title: hit.title, how: 'doi', score: 1 };
  }
  if (sha) {
    const hit = items.find((it) => Array.isArray(it.sha256) && it.sha256.includes(sha));
    if (hit) return { key: hit.key, version: hit.version, title: hit.title, how: 'sha256', score: 1 };
  }
  const exact = normalizeTitle(title);
  if (exact) {
    const hit = items.find((it) => normalizeTitle(it.title) === exact);
    if (hit) return { key: hit.key, version: hit.version, title: hit.title, how: 'title', score: 1 };
  }
  const stripped = normalizeTitle(stripAuthorSuffix(title));
  if (stripped) {
    const hit = items.find((it) => normalizeTitle(stripAuthorSuffix(it.title)) === stripped);
    if (hit) return { key: hit.key, version: hit.version, title: hit.title, how: 'title-author', score: 0.98 };
  }
  let best = null;
  for (const it of items) {
    const s = jaccard(title, it.title);
    if (s >= 0.9 && (!best || s > best.score)) best = { key: it.key, version: it.version, title: it.title, how: 'fuzzy', score: s };
  }
  return best;
}

/** 给全部本地文献算一遍匹配结果（只读，不改任何东西）。 */
export function matchAll(root, index) {
  const rows = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      const title = meta?.identity?.title || paper.title;
      const hit = suggestMatch(meta, index);
      const already = meta?.sync?.zotero?.status === 'linked' || meta?.sync?.zotero?.status === 'verified';
      rows.push({
        topic,
        name: paper.name,
        no: paper.no,
        title,
        already,
        match: hit,
        status: already ? 'linked' : hit ? 'matched' : 'unmatched',
      });
    }
  }
  return rows;
}

/** 把一条本地文献挂到已有的 Zotero 条目上：只补 extra，不动标题作者。 */
async function linkPaper(root, topic, paperName, key) {
  const { apiKey, cfg, userId } = creds();
  if (!apiKey || !userId) return { ok: false, error: '还没有配置 Zotero 凭证' };
  const meta = readMeta(root, topic, paperName);
  if (!meta) return { ok: false, error: '这篇还没有 meta' };
  const base = libraryPath(cfg, userId);
  const got = await api(apiKey, `${base}/items/${key}`);
  if (!got.ok) return { ok: false, error: `读取条目 ${key} 失败：${got.status}` };
  const item = got.body;
  const data = item.data;
  const mergeExtra = mergeExtraFields(data.extra || '', meta, topic, paperName);
  if (mergeExtra !== (data.extra || '')) {
    const put = await api(apiKey, `${base}/items/${key}`, {
      method: 'PUT',
      headers: { 'If-Unmodified-Since-Version': String(item.version || 0) },
      body: JSON.stringify({ ...data, extra: mergeExtra }),
    });
    if (!put.ok) return { ok: false, error: `更新条目 ${key} 失败：${put.status}` };
  }
  const next = { ...meta, sync: { ...(meta.sync || {}) } };
  next.sync.zotero = {
    status: 'linked',
    key,
    action: 'linked-existing',
    library: cfg.libraryType,
    linked_at: new Date().toISOString(),
    local_path: `${topic}/${paperName}`,
    title_in_zotero: data.title || '',
  };
  const attach = await maybeAttach(root, cfg, userId, apiKey, base, key, topic, paperName, next);
  writeMeta(root, topic, paperName, next);
  return { ok: true, key, title: data.title || '', attachment: attach };
}

/** extra 里只追加缺失的行，绝不覆盖用户已有内容。 */
function mergeExtraFields(existing, meta, topic, paperName) {
  const want = [
    ['Local-Path', meta?.archive?.local_path || `${topic}/${paperName}`],
    ['SHA256', meta?.identity?.sha256 || ''],
    ['Archive-No', meta?.archive?.archive_no || ''],
    ['Managed-By', 'lit-hub'],
  ];
  const lines = String(existing || '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const has = (name) => lines.some((l) => l.toLowerCase().startsWith(name.toLowerCase() + ':'));
  for (const [name, value] of want) {
    if (!value) continue;
    if (has(name)) continue;
    lines.push(`${name}: ${value}`);
  }
  return lines.join('\n');
}

export async function linkMany(root, rows, onProgress) {
  const results = [];
  for (const [i, row] of rows.entries()) {
    const r = await linkPaper(root, row.topic, row.name, row.match.key);
    results.push({ ...row, ...r });
    if (onProgress) onProgress(i + 1, rows.length, r);
  }
  return results;
}

/* ---------- 本地 Zotero（桌面版）索引：只读，用于识别"没同步到云端"的条目 ---------- */
const LOCAL_API = 'http://127.0.0.1:23119';

function localItem(it) {
  return {
    key: it.key,
    version: it.version,
    where: 'local',
    localOnly: !Number(it.version || 0),
    itemType: it.data?.itemType || '',
    title: it.data?.title || '',
    doi: it.data?.DOI || '',
    extra: it.data?.extra || '',
    sha256: extraSha256(it.data?.extra || ''),
    year: (String(it.data?.date || '').match(/\d{4}/) || [''])[0],
    authors: (Array.isArray(it.data?.creators) ? it.data.creators : [])
      .map((c) => String(c.lastName || c.name || '').trim())
      .filter(Boolean),
    collectionKeys: it.data?.collections || [],
  };
}

/** 读 Zotero 桌面版的本地库（Zotero 7 的 localhost:23119 API）。没开着就返回 null。 */
async function localIndex() {
  try {
    const items = [];
    let start = 0;
    for (;;) {
      const res = await fetch(`${LOCAL_API}/api/users/0/items/top?limit=100&start=${start}`, {
        headers: { 'Zotero-API-Version': '3' },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return null;
      const page = await res.json();
      for (const it of Array.isArray(page) ? page : []) items.push(localItem(it));
      start += page.length;
      if (page.length < 100) break;
    }
    return { builtAt: new Date().toISOString(), source: 'local', items };
  } catch {
    return null;
  }
}

/** Web 库 + 桌面库合并。同一个 key 以 Web 为准（只有 Web 条目可写）。 */
export async function mergedIndex(force = false) {
  let remote = null;
  try {
    remote = await buildRemoteIndex(force);
  } catch {
    remote = null;
  }
  const local = await localIndex();
  const byKey = new Map();
  for (const it of remote?.items || []) byKey.set(it.key, { ...it, where: 'web', localOnly: false, year: '', authors: [] });
  for (const it of local?.items || []) {
    const prev = byKey.get(it.key);
    if (prev) {
      prev.year = it.year;
      prev.authors = it.authors;
      prev.localOnly = false;
    } else {
      byKey.set(it.key, it);
    }
  }
  return {
    builtAt: new Date().toISOString(),
    source: `${remote ? 'web' : ''}${remote && local ? '+' : ''}${local ? 'local' : ''}` || 'none',
    remoteCount: remote?.items?.length || 0,
    localCount: local?.items?.length || 0,
    items: [...byKey.values()],
  };
}

/** 标题像 "Chen_2018_GradNorm_ICML" 这种文件名的，拆成线索用于兜底匹配。 */
export function hintTokens(title) {
  const t = String(title || '');
  if (!/[_＿]/.test(t)) return [];
  return t
    .split(/[_＿\s]+/)
    .map((s) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, ''))
    .filter((s) => s.length >= 4);
}

/** 先走常规四段匹配；都没中时，用文件名式标题里的线索（词 + 年份）找条目。 */
export function suggestMatchDeep(meta, index) {
  const hit = suggestMatch(meta, index);
  if (hit) return { ...hit, localOnly: Boolean((index?.items || []).find((i) => i.key === hit.key)?.localOnly), where: (index?.items || []).find((i) => i.key === hit.key)?.where || 'web' };
  const hints = hintTokens(meta?.identity?.title);
  if (hints.length < 2) return null;
  const year = String(meta?.identity?.year || '') || (hints.find((h) => /^(19|20)\d{2}$/.test(h)) || '');
  for (const it of index?.items || []) {
    const hay = (String(it.title || '') + ' ' + (Array.isArray(it.authors) ? it.authors.join(' ') : '')).toLowerCase();
    const words = hints.filter((h) => !/^(19|20)\d{2}$/.test(h));
    const wordHits = words.filter((w) => hay.includes(w)).length;
    const yearHit = year && String(it.year || '') === year;
    if (wordHits >= 1 && (yearHit || wordHits >= 2)) {
      return { key: it.key, version: it.version, title: it.title, how: 'hint', score: 0.6, localOnly: Boolean(it.localOnly), where: it.where };
    }
  }
  return null;
}

/** 判断一条元数据像不像"论文"（决定 Zotero 里要不要新建条目）。 */
export function isPaperLike(meta) {
  const id = meta?.identity || {};
  const title = String(id.title || '');
  if (/^(chapter|appendix)\b|第\s*\d+\s*章|^\d+\s*章/i.test(title)) return false;
  if (id.doi) return true;
  if (String(id.parsed_from || '') === 'crossref') return true;
  const authors = Array.isArray(id.authors) ? id.authors.filter(Boolean) : [];
  return Boolean(id.venue) && Boolean(id.year) && authors.length > 0;
}

function patchZoteroSync(root, topic, paperName, value) {
  const meta = readMeta(root, topic, paperName);
  if (!meta) return null;
  const next = { ...meta, sync: { ...(meta.sync || {}), zotero: value } };
  writeMeta(root, topic, paperName, next);
  return next;
}

/**
 * 入库后立刻给这一篇接上 Zotero：有对应条目就挂上去，是论文就新建，不是就不建。
 * action: linked | created | local-only | skipped | failed
 */
export async function syncOne(root, topic, paperName, index) {
  const cfg = zoteroSettings();
  if (!cfg.enabled) return { action: 'skipped', reason: '没有启用 Zotero 同步' };
  const meta = readMeta(root, topic, paperName);
  if (!meta) return { action: 'skipped', reason: '这篇没有 meta' };
  const idx = index || (await mergedIndex(false));
  const hit = suggestMatchDeep(meta, idx);
  if (hit) {
    if (hit.localOnly) {
      patchZoteroSync(root, topic, paperName, {
        status: 'local-only',
        key: hit.key,
        action: 'local-only',
        how: hit.how,
        note: '这篇在本地 Zotero 里有，但还没同步到云端；打开 Zotero 同步后再点一次即可写入',
        checked_at: new Date().toISOString(),
      });
      return { action: 'local-only', key: hit.key, title: hit.title, how: hit.how };
    }
    const r = await linkPaper(root, topic, paperName, hit.key);
    if (r.ok) return { action: 'linked', key: hit.key, title: r.title, how: hit.how };
    patchZoteroSync(root, topic, paperName, { status: 'failed', key: hit.key, how: hit.how, error: r.error, failed_at: new Date().toISOString() });
    return { action: 'failed', key: hit.key, error: r.error };
  }
  if (!isPaperLike(meta)) {
    patchZoteroSync(root, topic, paperName, { status: 'skipped', reason: '不是论文，按规则不新建条目', checked_at: new Date().toISOString() });
    return { action: 'skipped', reason: '不是论文，不新建条目' };
  }
  const r = await pushPaper(root, topic, paperName);
  if (r.ok) return { action: 'created', key: r.key };
  patchZoteroSync(root, topic, paperName, { status: 'failed', error: r.error, failed_at: new Date().toISOString() });
  return { action: 'failed', error: r.error };
}

/** 还没在 Zotero 有下落的文献（skipped 的也算处理过，不再反复尝试）。 */
export function unlinkedPapers(root) {
  return pendingPapers(root, { includeDecided: true, archiveNo: true });
}

/**
 * W4：把"需要人看一眼"的文献按状态汇总成组，供设置页异常视图展示。
 * 每组最多 max 条，组内按编号排序。
 */
export function issues(root, max = 50) {
  const groups = {
    failed: { key: 'failed', label: '同步失败', hint: '下次自动同步会重试', items: [] },
    drifted: { key: 'drifted', label: 'Zotero 里被改过', hint: '标题或作者与本地不一致，需要你决定以谁为准', items: [] },
    localOnly: { key: 'local-only', label: '只在本地 Zotero', hint: '还没同步到云端，云端看不到这篇', items: [] },
    pending: { key: 'pending', label: '还没挂上', hint: '解析结果不像论文，或还没轮到自动同步', items: [] },
    decide: { key: 'decide', label: '待你决定', hint: '按规则看不像论文；跳过进「你已跳过」，或者建条目当论文处理', items: [] },
    decided: { key: 'decided', label: '你已跳过', hint: '不会再提醒；想重新处理就点「恢复」', items: [] },
  };
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const meta = readMeta(root, topic, paper.name);
      if (!meta) continue;
      const z = meta.sync?.zotero;
      const row = {
        topic,
        name: paper.name,
        no: meta.archive?.archive_no || paper.no || null,
        title: meta.identity?.title || paper.title,
        reason: z?.reason || z?.error || '',
        at: z?.at || z?.linked_at || z?.decided_at || null,
        key: z?.key || null,
      };
      // 用户点过「跳过」的，单独收在一组里，允许「恢复」
      if (z && z.decided_at) {
        groups.decided.items.push(row);
        continue;
      }
      const st = z?.status;
      if (st === 'failed') groups.failed.items.push(row);
      else if (st === 'drifted') groups.drifted.items.push(row);
      else if (st === 'local-only') groups.localOnly.items.push(row);
      else if (st === 'skipped') groups.decide.items.push(row);
      else if (!st) groups.pending.items.push(row);
    }
  }
  const out = [];
  for (const g of Object.values(groups)) {
    if (!g.items.length) continue;
    g.items.sort((a, b) => (Number(a.no) || 1e9) - (Number(b.no) || 1e9));
    out.push({ ...g, count: g.items.length, items: g.items.slice(0, max) });
  }
  return { groups: out, total: out.reduce((n, g) => n + g.count, 0) };
}

/** 批量补齐：一次建索引，逐篇"有则挂、是论文则建、否则跳过"。 */
export async function syncMany(root, items, onProgress) {
  const index = await mergedIndex(false);
  const results = [];
  for (const [i, item] of items.entries()) {
    let r;
    try {
      r = await syncOne(root, item.topic, item.name, index);
    } catch (err) {
      r = { action: 'failed', error: String(err?.message || err) };
    }
    results.push({ ...item, ...r });
    if (onProgress) onProgress(i + 1, items.length, { ...item, ...r });
  }
  return results;
}


/** 给「已关联 Zotero 条目、但还没挂本地文件链接」的文献补挂（要求已打开 pushAttachment）。 */
export async function attachMissing(root, { limit = 500 } = {}) {
  const { apiKey, cfg, userId } = creds();
  if (!apiKey || !userId) return { ok: false, error: '还没有配置 Zotero 凭证' };
  if (cfg.pushAttachment !== true) return { ok: false, error: '没有打开「附一个本地文件链接」' };
  const base = libraryPath(cfg, userId);
  let scanned = 0;
  let attached = 0;
  let skipped = 0;
  const failed = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      if (scanned >= limit) break;
      const meta = readMeta(root, topic, paper.name);
      const z = meta && meta.sync && meta.sync.zotero;
      if (!z || !z.key) continue;
      if (z.status !== 'linked' && z.status !== 'verified') continue;
      if (z.attachment && z.attachment.mode === 'linked_file' && !z.attachment.error) continue;
      scanned += 1;
      const r = await ensureLinkedAttachment(apiKey, base, z.key, path.join(root, topic, paper.name));
      const next = { ...meta, sync: { ...(meta.sync || {}) } };
      next.sync.zotero = {
        ...z,
        attachment: r.ok
          ? { mode: 'linked_file', path: path.join(root, topic, paper.name), key: r.key || null, skipped: !!r.skipped }
          : { mode: 'linked_file', path: path.join(root, topic, paper.name), error: r.error || 'unknown' },
      };
      writeMeta(root, topic, paper.name, next);
      if (r.ok) {
        if (r.skipped) skipped += 1;
        else attached += 1;
      } else {
        failed.push({ topic, name: paper.name, key: z.key, error: r.error || 'unknown' });
      }
    }
  }
  return { ok: true, scanned, attached, skipped, failed: failed.slice(0, 20), failedCount: failed.length };
}

