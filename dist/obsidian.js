// dsh-lit-hub — Obsidian 适配（A 层 + B 层）
//
// A：把每篇论文写成 vault 里的一篇 Markdown，frontmatter 带检索/引用所需字段，
//    正文用 `%% hub:begin %%` … `%% hub:end %%` 托管块包住自动维护的部分，
//    块外是用户自己的批注，永不覆盖。
// B：生成 `obsidian://open?vault=<vault 名>&file=<相对路径>` 深链。
//
// 不复制 PDF（除非用户显式打开 copyPdf），不碰 `.obsidian/`，不做 REST 双向。
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { readLocalConfig, writeLocalConfig } from './config.js';
import { writeAtomic } from './fsutil.js';
import { extractText } from './parse.js';
import {
  assertInside,
  listPapers,
  listTopicDirs,
  readMeta,
  readTaxonomyConfig,
  writeMeta,
} from './library.js';

const DEFAULT_NOTE_DIR = '文献笔记';
const INDEX_NOTE = '文献索引.md';
const HUB_BEGIN = '%% hub:begin %%';
const HUB_END = '%% hub:end %%';

const OUR_KEYS = [
  'no',
  'title',
  'topic',
  'category',
  'authors',
  'year',
  'venue',
  'doi',
  'tags',
  'cite_key',
  'zotero_key',
  'ima_media_id',
  'archive_no',
  'sha256',
  'pdf',
  'managed_by',
  'updated',
];

// ── 配置 ──────────────────────────────────────────────────────────────────

/** Normalize a note directory inside the vault; rejects absolute paths and `..`. */
function checkNoteDir(raw) {
  const s = String(raw == null ? '' : raw).replace(/\\/g, '/').trim().replace(/^\/+|\/+$/g, '');
  if (!s) return DEFAULT_NOTE_DIR;
  if (/^[A-Za-z]:/.test(s) || s.startsWith('/') || /[\x00-\x1f]/.test(s)) {
    const err = new Error('笔记目录必须是 vault 内的相对路径');
    err.code = 'invalid-note-dir';
    throw err;
  }
  const parts = s.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..')) {
    const err = new Error('笔记目录必须是 vault 内的相对路径');
    err.code = 'invalid-note-dir';
    throw err;
  }
  return parts.join('/');
}

function noteDirOf(settings) {
  try {
    return checkNoteDir(settings && settings.noteDir);
  } catch {
    return DEFAULT_NOTE_DIR;
  }
}

function readObsidianSettings(raw = readLocalConfig()) {
  const cfg = (raw && typeof raw === 'object' && raw.obsidian) || {};
  let noteDir = DEFAULT_NOTE_DIR;
  try { noteDir = checkNoteDir(cfg.noteDir); } catch { noteDir = DEFAULT_NOTE_DIR; }
  return {
    vaultPath: typeof cfg.vaultPath === 'string' ? cfg.vaultPath : '',
    noteDir,
    copyPdf: cfg.copyPdf === true,
    includeText: cfg.includeText === true,
  };
}

export function saveObsidianSettings(patch = {}) {
  const current = readObsidianSettings();
  const next = {
    ...current,
    ...(typeof patch.vaultPath === 'string' ? { vaultPath: patch.vaultPath.trim() } : {}),
    ...(typeof patch.noteDir === 'string' && patch.noteDir.trim() ? { noteDir: checkNoteDir(patch.noteDir) } : {}),
    ...(typeof patch.copyPdf === 'boolean' ? { copyPdf: patch.copyPdf } : {}),
    ...(typeof patch.includeText === 'boolean' ? { includeText: patch.includeText } : {}),
  };
  writeLocalConfig({ obsidian: next });
  return next;
}

// ── vault 探测 ─────────────────────────────────────────────────────────────

function isVault(dir) {
  try {
    return existsSync(join(dir, '.obsidian'));
  } catch {
    return false;
  }
}

function obsidianRegistryPath() {
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
  return join(appData, 'obsidian', 'obsidian.json');
}

/** 读 Obsidian 自己的 vault 注册表（%APPDATA%/obsidian/obsidian.json）。 */
export function knownVaults() {
  try {
    const raw = JSON.parse(readFileSync(obsidianRegistryPath(), 'utf8'));
    const vaults = Object.values((raw && raw.vaults) || {});
    return vaults
      .filter((v) => v && typeof v.path === 'string')
      .map((v) => ({ path: v.path, name: basename(v.path), open: v.open === true }));
  } catch {
    return [];
  }
}

export function isObsidianInstalled() {
  return knownVaults().length > 0;
}

/**
 * 把用户填的路径归一成真正的 vault：
 * - 本身就是 vault（含 `.obsidian`）→ 直接用
 * - 父目录里恰好一个子目录是 vault → 用那个（常见：选了 `D:\Notes\Vault`）
 */
export function resolveVault(input) {
  const p = resolve(String(input || '').trim().replace(/^"|"$/g, ''));
  if (!p || !existsSync(p)) return { ok: false, error: '目录不存在' };
  try {
    if (!statSync(p).isDirectory()) return { ok: false, error: '不是文件夹' };
  } catch {
    return { ok: false, error: '无法读取这个目录' };
  }
  if (isVault(p)) return { ok: true, path: p, name: basename(p) };
  let kids = [];
  try {
    kids = readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() && isVault(join(p, e.name)));
  } catch {
    /* ignore */
  }
  if (kids.length === 1) {
    const only = join(p, kids[0].name);
    return { ok: true, path: only, name: kids[0].name, parent: p };
  }
  if (kids.length > 1) return { ok: false, error: '这个目录下有多个 vault，请直接选具体那个' };
  return { ok: false, error: '这个目录里没有 .obsidian（不是 Obsidian vault）' };
}

/** 运行状态：能不能写、装没装 Obsidian、注册表里有哪些 vault。 */
export function obsidianState() {
  const settings = readObsidianSettings();
  const vault = settings.vaultPath ? resolveVault(settings.vaultPath) : { ok: false, error: '还没有选择 vault' };
  return {
    settings,
    vault,
    installed: isObsidianInstalled(),
    vaults: knownVaults(),
    ready: Boolean(vault.ok),
  };
}

// ── 笔记名与深链 ───────────────────────────────────────────────────────────

const ILLEGAL = /[\\/:*?"<>|#^[\]]/g;

function safeNoteName(text, max = 110) {
  let s = String(text || '')
    .replace(/\.pdf$/i, '')
    .replace(ILLEGAL, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) s = '未命名';
  if (s.length > max) s = s.slice(0, max).trim();
  return s;
}

export function noteNameFor(paperName) {
  return safeNoteName(paperName) + '.md';
}

/** 笔记在 vault 里的相对路径（正斜杠，Obsidian 与 URI 都用它）。 */
function noteRelPath(settings, fileName) {
  return [noteDirOf(settings), fileName].join('/');
}

export function deepLink(vaultPath, settings, fileName) {
  const name = basename(vaultPath);
  const rel = noteRelPath(settings, fileName).replace(/\.md$/i, '');
  return `obsidian://open?vault=${encodeURIComponent(name)}&file=${encodeURIComponent(rel)}`;
}

// ── frontmatter / 托管块 ───────────────────────────────────────────────────

function yamlScalar(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return '[' + value.map((v) => JSON.stringify(String(v))).join(', ') + ']';
  const s = String(value);
  // 需要引号的情况：空、纯数字（防 015 被 YAML 当 15）、以特殊字符开头、含冒号/井号/引号/换行
  if (!s) return '""';
  if (/^-?\d+(\.\d+)?$/.test(s)) return JSON.stringify(s);
  if (/^[\s>|*&!%@`\-?:,[\]{}#]/.test(s) || /[:#'"\n]/.test(s) || /^\s|\s$/.test(s)) return JSON.stringify(s);
  return s;
}

function splitFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text || '');
  if (!m) return { front: null, body: text || '' };
  return { front: m[1], body: (text || '').slice(m[0].length) };
}

/** 解析成 [key, rawLine] 列表，保留未知字段原文。 */
function frontLines(front) {
  if (!front) return [];
  const out = [];
  for (const line of front.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_\-]+)\s*:(.*)$/.exec(line);
    if (m) out.push([m[1], line]);
    else if (line.trim()) out.push([null, line]);
  }
  return out;
}

export function fieldsFor(meta, { topic, paperName, category } = {}) {
  const id = (meta && meta.identity) || {};
  const ar = (meta && meta.archive) || {};
  const sync = (meta && meta.sync) || {};
  const tags = Array.isArray(id.tags) ? id.tags : Array.isArray(ar.tags) ? ar.tags : [];
  const authors = Array.isArray(id.authors) ? id.authors : [];
  return {
    no: ar.archive_no ? String(ar.archive_no) : undefined,
    title: id.title || safeNoteName(paperName),
    topic: topic,
    category: category,
    authors,
    year: id.year || undefined,
    venue: id.venue || undefined,
    doi: id.doi || undefined,
    tags,
    cite_key: id.cite_key || undefined,
    zotero_key: sync.zotero && sync.zotero.key ? sync.zotero.key : undefined,
    ima_media_id: sync.ima && sync.ima.media_id ? sync.ima.media_id : undefined,
    archive_no: ar.archive_no ? String(ar.archive_no) : undefined,
    sha256: id.sha256 || undefined,
    pdf: `${topic}/${paperName}`,
    managed_by: 'lit-hub',
    updated: new Date().toISOString(),
  };
}

function renderFrontmatter(fields, unknown) {
  const lines = ['---'];
  for (const key of OUR_KEYS) {
    const v = fields[key];
    if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;
    lines.push(`${key}: ${yamlScalar(v)}`);
  }
  for (const [, line] of unknown) if (line) lines.push(line);
  lines.push('---');
  return lines.join('\n');
}

function hubBlock(fields, settings, vaultPath, extra = {}) {
  const rows = [];
  const head = [fields.no ? `#${fields.no}` : null, fields.topic, fields.category ? `（${fields.category}）` : null]
    .filter(Boolean)
    .join(' · ');
  if (head) rows.push(`- **编号**：${head}`);
  if (fields.authors.length) rows.push(`- **作者**：${fields.authors.join('; ')}`);
  const pub = [fields.year, fields.venue].filter(Boolean).join(' · ');
  if (pub) rows.push(`- **年份 / 期刊**：${pub}`);
  if (fields.doi) rows.push(`- **DOI**：${fields.doi}`);
  rows.push(`- **本地文件**：${fields.pdf}`);
  if (fields.cite_key) rows.push(`- **引用键**：\`${fields.cite_key}\``);
  const links = [];
  if (fields.zotero_key) links.push(`Zotero \`${fields.zotero_key}\``);
  if (fields.ima_media_id) links.push(`IMA \`${fields.ima_media_id}\``);
  if (links.length) rows.push(`- **平台**：${links.join(' · ')}`);
  const parts = [HUB_BEGIN, ...rows];
  const summary = String(extra.summary || '').trim();
  const fulltext = String(extra.fulltext || '').trim();
  if (summary) parts.push('', '## 摘要', '', summary);
  if (fulltext) parts.push('', '## 全文', '', fulltext);
  parts.push(HUB_END);
  return parts.join('\n');
}

/**
 * 生成（或更新）一篇笔记的全文。
 * - 已有 frontmatter：只更新我们负责的键，未知键原样保留
 * - 已有托管块：只替换块内
 * - 没有托管块：在首个 H1 之后插入（没有 H1 就放最前）
 */
export function composeNote(existing, fields, settings, vaultPath, extra = {}) {
  const { front, body } = splitFrontmatter(existing || '');
  const unknown = frontLines(front).filter(([k]) => !k || !OUR_KEYS.includes(k));
  const block = hubBlock(fields, settings, vaultPath, extra);

  let nextBody = body;
  const begin = nextBody.indexOf(HUB_BEGIN);
  const end = nextBody.indexOf(HUB_END);
  if (begin >= 0 && end > begin) {
    nextBody = nextBody.slice(0, begin) + block + nextBody.slice(end + HUB_END.length);
  } else if (nextBody.trim()) {
    const h1 = /^#\s+.*$/m.exec(nextBody);
    if (h1) {
      const cut = h1.index + h1[0].length;
      nextBody = nextBody.slice(0, cut) + '\n\n' + block + '\n' + nextBody.slice(cut);
    } else {
      nextBody = block + '\n\n' + nextBody;
    }
  } else {
    nextBody = `# ${fields.title}\n\n${block}\n\n## 笔记\n\n`;
  }

  return renderFrontmatter(fields, unknown) + '\n' + nextBody.replace(/^\n*/, '');
}

// ── 写盘 ──────────────────────────────────────────────────────────────────

function categoryOf(root, topic) {
  try {
    const cfg = readTaxonomyConfig(root);
    const hit = (cfg.categories || []).find((c) => Array.isArray(c.topics) && c.topics.includes(topic));
    return hit ? hit.name : undefined;
  } catch {
    return undefined;
  }
}

function ensureNoteDir(vault, settings) {
  const dir = assertInside(vault, join(vault, noteDirOf(settings)));
  mkdirSync(dir, { recursive: true });
  return dir;
}

function trashDir(vault) {
  return join(vault, '.trash', 'lit-hub', new Date().toISOString().slice(0, 10));
}

function noteFile(vault, settings, paperName) {
  const file = join(vault, noteDirOf(settings), noteNameFor(paperName));
  return assertInside(vault, file);
}

/** A 层：写/更新单篇笔记。 */
const FULLTEXT_MAX = 20000;

/** 优先用阅读器转录稿，其次现场抽 PDF 前 10 页；都没有就返回空串。 */
async function fulltextOf(root, topic, paperName) {
  const stem = paperName.replace(/\.pdf$/i, '');
  const dir = join(root, topic);
  for (const name of [stem + '.mineru.md', stem + '.txt']) {
    try {
      const file = join(dir, name);
      if (existsSync(file)) {
        const t = readFileSync(file, 'utf8').trim();
        if (t.length > 40) return clip(t);
      }
    } catch { /* ignore */ }
  }
  try {
    const r = await extractText(join(dir, paperName), 10);
    if (r && r.text && r.text.trim().length > 40) return clip(r.text);
  } catch { /* ignore */ }
  return '';
}

function clip(text) {
  const t = String(text).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > FULLTEXT_MAX ? t.slice(0, FULLTEXT_MAX) + '\n\n…（已截断）' : t;
}

export async function writeNote(root, topic, paperName, { vault, settings, keepMeta = true } = {}) {
  if (!vault) return { ok: false, reason: 'no-vault' };
  const meta = readMeta(root, topic, paperName);
  if (!meta) return { ok: false, reason: 'no-meta' };
  if (meta.identity && meta.identity.meta_skip) {
    /* 跳过元数据不等于跳过笔记，照写 */
  }
  ensureNoteDir(vault, settings);
  const file = noteFile(vault, settings, paperName);
  const existed = existsSync(file);
  const existing = existed ? readFileSync(file, 'utf8') : '';
  const fields = fieldsFor(meta, { topic, paperName, category: categoryOf(root, topic) });
  const summary = String((meta.identity && meta.identity.abstract) || meta.abstract || '').trim();
  const fulltext = settings && settings.includeText ? await fulltextOf(root, topic, paperName) : '';
  const text = composeNote(existing, fields, settings, vault, { summary, fulltext });
  writeAtomic(file, text);

  if (keepMeta) {
    const next = {
      ...meta,
      sync: {
        ...(meta.sync || {}),
        obsidian: {
          status: existed ? 'updated' : 'published',
          vault,
          note: noteRelPath(settings, basename(file)),
          updated_at: new Date().toISOString(),
        },
      },
    };
    writeMeta(root, topic, paperName, next);
  }
  return { ok: true, action: existed ? 'updated' : 'published', file, note: basename(file) };
}

/** 删除/改名时把笔记移进 vault 的 `.trash/lit-hub/<日期>/`（可恢复）。 */
export function removeNote(root, topic, paperName, { vault, settings, keepMeta = true } = {}) {
  if (!vault) return { ok: false, reason: 'no-vault' };
  const file = noteFile(vault, settings, paperName);
  if (!existsSync(file)) return { ok: true, skipped: 'missing' };
  const dir = trashDir(vault);
  mkdirSync(dir, { recursive: true });
  const target = join(dir, basename(file));
  renameSync(file, target);
  if (keepMeta) {
    const meta = readMeta(root, topic, paperName);
    if (meta) {
      const next = {
        ...meta,
        sync: { ...(meta.sync || {}), obsidian: { status: 'removed', vault, trashed_to: target, updated_at: new Date().toISOString() } },
      };
      writeMeta(root, topic, paperName, next);
    }
  }
  return { ok: true, action: 'removed', trashed_to: target };
}

/** 全量重建（也是索引页的生成入口）。 */
export async function rebuildNotes(root, { vault, settings, force = false, onProgress } = {}) {
  if (!vault) return { ok: false, reason: 'no-vault' };
  const rows = [];
  let published = 0;
  let updated = 0;
  const failed = [];
  for (const topic of listTopicDirs(root)) {
    for (const paper of listPapers(root, topic)) {
      const name = paper.name || paper.stem + '.pdf';
      try {
        // eslint-disable-next-line no-await-in-loop
        const r = await writeNote(root, topic, name, { vault, settings });
        if (r.ok) {
          if (r.action === 'published') published += 1;
          else updated += 1;
        } else failed.push({ topic, name, reason: r.reason });
      } catch (err) {
        failed.push({ topic, name, reason: String((err && err.message) || err) });
      }
      rows.push({ topic, no: paper.no, title: paper.title, file: noteNameFor(name) });
      if (typeof onProgress === 'function' && rows.length % 10 === 0) onProgress({ done: rows.length });
    }
  }
  // 索引页现在放在 vault 根；老版本写在笔记目录里的那份删掉
  try { const legacy = assertInside(vault, join(vault, noteDirOf(settings), INDEX_NOTE)); if (existsSync(legacy)) unlinkSync(legacy); } catch { /* ignore */ }
  const index = writeIndexNote(vault, settings, rows);
  return {
    ok: true,
    total: rows.length,
    withText: Boolean(settings && settings.includeText),
    published,
    updated,
    failed,
    failedCount: failed.length,
    index: index.file,
  };
}

/** 索引页：静态表格（装了 Dataview 也不影响，静态内容照样可读）。 */
function writeIndexNote(vault, settings, rows) {
  ensureNoteDir(vault, settings);
  const byTopic = new Map();
  for (const r of rows) {
    if (!byTopic.has(r.topic)) byTopic.set(r.topic, []);
    byTopic.get(r.topic).push(r);
  }
  const lines = [
    '---',
    'managed_by: lit-hub',
    `updated: ${new Date().toISOString()}`,
    '---',
    '',
    '# 文献索引',
    '',
    `共 ${rows.length} 篇。本页由插件维护，**不要手改**；笔记正文里写批注即可。`,
    '',
  ];
  for (const [topic, list] of [...byTopic.entries()].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`## ${topic}（${list.length}）`, '');
    lines.push('| 编号 | 标题 |', '| --- | --- |');
    for (const r of list.sort((a, b) => Number(a.no || 1e9) - Number(b.no || 1e9))) {
      const label = `${r.no ? '#' + r.no + ' ' : ''}${r.title || r.file}`.replace(/\|/g, '\\|');
      lines.push(`| ${r.no || '—'} | [[${noteDirOf(settings)}/${r.file.replace(/\.md$/i, '')}\\|${label}]] |`);
    }
    lines.push('');
  }
  const file = join(vault, INDEX_NOTE);
  writeAtomic(file, lines.join('\n'));
  return { ok: true, file };
}
