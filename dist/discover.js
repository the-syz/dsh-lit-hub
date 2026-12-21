// discover.js — read-only discovery of local knowledge bases / reference tools and
// local embedding servers (P11b). Only probes; never changes configuration.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { knownVaults, obsidianState } from './obsidian.js';
import { zoteroSettings } from './zotero.js';
import { imaSettings, imaCredentials } from './ima.js';
import { getSecret } from './secrets.js';
import { readEmbedConfig } from '../vendor/paper-reader/dist/embed-config.js';

const PROBE_TIMEOUT_MS = 1200;
const EMBED_RE = /embed|bge|e5[-_]|nomic|minilm|mxbai|jina|gte|voyage|snowflake|granite-embed/i;

function hasFile(p) {
  try { return fs.existsSync(p) && fs.statSync(p).isFile(); } catch { return false; }
}

function zoteroLocalDb() {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Zotero', 'zotero.sqlite'),
    path.join(home, 'Documents', 'Zotero', 'zotero.sqlite'),
  ];
  for (const p of candidates) if (hasFile(p)) return p;
  return null;
}

async function probeJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    if (!res.ok) return null;
    const text = await res.text();
    try { return JSON.parse(text); } catch { return null; }
  } catch {
    return null;
  }
}

function pickEmbedModel(models) {
  return (models || []).find((m) => EMBED_RE.test(String(m))) || '';
}

async function probeOllama() {
  const data = await probeJson('http://127.0.0.1:11434/api/tags');
  if (!data || !Array.isArray(data.models)) return { detected: false };
  const models = data.models.map((m) => String(m?.name || m?.model || '')).filter(Boolean);
  const embedModel = pickEmbedModel(models);
  return {
    detected: true,
    endpoint: 'http://127.0.0.1:11434/v1',
    models,
    embedModel,
    connectable: Boolean(embedModel),
    detail: embedModel ? `已运行 · ${models.length} 个模型` : `已运行 · 没有发现嵌入模型（${models.length} 个模型）`,
  };
}

async function probeLmStudio() {
  const data = await probeJson('http://127.0.0.1:1234/v1/models');
  if (!data || !Array.isArray(data.data)) return { detected: false };
  const models = data.data.map((m) => String(m?.id || '')).filter(Boolean);
  const embedModel = pickEmbedModel(models);
  return {
    detected: true,
    endpoint: 'http://127.0.0.1:1234/v1',
    models,
    embedModel,
    connectable: Boolean(embedModel),
    detail: embedModel ? `已运行 · ${models.length} 个模型` : `已运行 · 没有发现嵌入模型（${models.length} 个模型）`,
  };
}

export async function discoverKnowledge() {
  const started = Date.now();
  const [ollama, lmstudio] = await Promise.all([probeOllama(), probeLmStudio()]);

  let vaults = [];
  try { vaults = knownVaults(); } catch { vaults = []; }
  let obs = { ready: false, settings: {} };
  try { obs = obsidianState(); } catch { /* ignore */ }
  const vaultPath = (obs.vault && obs.vault.ok && obs.vault.path) || '';

  let zSettings = { enabled: false, userId: '', libraryType: 'user' };
  try { zSettings = zoteroSettings(); } catch { /* ignore */ }
  let hasZoteroKey = false;
  try { hasZoteroKey = Boolean(getSecret('zotero.apiKey') || process.env.ZOTERO_API_KEY); } catch { /* ignore */ }
  const zUserId = zSettings.userId || process.env.ZOTERO_USER_ID || '';
  const zoteroConnected = Boolean(hasZoteroKey && zUserId);
  const zoteroDb = zoteroLocalDb();

  let iSettings = { enabled: false, kbDefault: '' };
  try { iSettings = imaSettings(); } catch { /* ignore */ }
  let iCreds = { ready: false };
  try { iCreds = imaCredentials(); } catch { /* ignore */ }
  const imaConnected = Boolean(iCreds.ready && iSettings.enabled && (iSettings.kbDefault || (iSettings.kbByCategory && Object.keys(iSettings.kbByCategory).length)));

  let embed = null;
  try { embed = await readEmbedConfig(); } catch { embed = null; }

  const sources = [
    {
      id: 'obsidian',
      name: 'Obsidian',
      group: 'knowledge',
      detected: vaults.length > 0 || Boolean(vaultPath),
      connected: Boolean(vaultPath),
      detail: vaultPath
        ? `已接入 · ${vaultPath}`
        : (vaults.length ? `已安装 · 发现 ${vaults.length} 个仓库，还没接入` : '未发现'),
      vaults,
      vaultPath,
    },
    {
      id: 'zotero',
      name: 'Zotero',
      group: 'reference',
      detected: zoteroConnected || Boolean(zoteroDb),
      connected: zoteroConnected,
      detail: zoteroConnected
        ? `Web API 已配置${zUserId ? ` · 用户 ${zUserId}` : ''}`
        : (zoteroDb ? `发现本地数据库（Web API 还没配）` : '未发现'),
      localDb: zoteroDb,
    },
    {
      id: 'ima',
      name: 'IMA',
      group: 'knowledge',
      detected: Boolean(iCreds.ready),
      connected: imaConnected,
      detail: imaConnected
        ? '凭证已就绪，知识库已选'
        : (iCreds.ready ? '凭证已就绪，还没选知识库' : '未配置凭证'),
    },
    {
      id: 'ollama',
      name: 'Ollama',
      group: 'embedding',
      ...ollama,
      detail: ollama.detected ? ollama.detail : '未运行（127.0.0.1:11434 无响应）',
    },
    {
      id: 'lmstudio',
      name: 'LM Studio',
      group: 'embedding',
      ...lmstudio,
      detail: lmstudio.detected ? lmstudio.detail : '未运行（127.0.0.1:1234 无响应）',
    },
  ];

  return {
    ok: true,
    took_ms: Date.now() - started,
    sources,
    embed: embed && embed.baseUrl ? { endpoint: embed.baseUrl, model: embed.model || '', hasKey: Boolean(embed.apiKey) } : null,
  };
}

/** Write an OpenAI-compatible embedding endpoint into the reader's embed config. */
export async function connectEmbedSource(id, modelOverride) {
  const found = await discoverKnowledge();
  const src = found.sources.find((s) => s.id === id);
  if (!src || src.group !== 'embedding' || !src.detected) throw new Error('没有发现这个本地嵌入服务');
  const model = String(modelOverride || src.embedModel || '').trim();
  if (!model) throw new Error('这个服务没有提供嵌入模型，请先在服务里加载一个嵌入模型');
  if (!EMBED_RE.test(model)) throw new Error('所选模型看起来不是嵌入模型，请先加载嵌入模型');
  const apiKey = id === 'ollama' ? 'ollama' : 'lm-studio';
  const { writeEmbedConfig } = await import('../vendor/paper-reader/dist/embed-config.js');
  let prev = {};
  try { prev = (await readEmbedConfig()) || {}; } catch { prev = {}; }
  await writeEmbedConfig({ ...prev, baseUrl: src.endpoint, model, apiKey });
  return { ok: true, id, endpoint: src.endpoint, model };
}
