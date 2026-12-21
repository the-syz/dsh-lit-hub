import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'lit-hub-discover-'));
const home = join(base, 'home');
const dsh = join(base, 'dsh');
const appdata = join(base, 'appdata');
mkdirSync(join(dsh, 'lit-hub'), { recursive: true });
mkdirSync(join(appdata, 'obsidian'), { recursive: true });
const vault = join(base, 'notes');
mkdirSync(join(vault, '.obsidian'), { recursive: true });

process.env.DSH_HOME = dsh;
process.env.APPDATA = appdata;
process.env.ZOTERO_API_KEY = 'z-key';
process.env.IMA_OPENAPI_CLIENTID = 'ima-id';
process.env.IMA_OPENAPI_APIKEY = 'ima-key';

writeFileSync(join(appdata, 'obsidian', 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault, open: true } } }));
writeFileSync(join(dsh, 'lit-hub', 'local.json'), JSON.stringify({
  zotero: { enabled: true, userId: '1234567', libraryType: 'user' },
  ima: { enabled: true, kbDefault: '传热', kbByCategory: { 传热: '传热' } },
  obsidian: { enabled: true, vaultPath: vault, noteDir: '文献笔记' },
}));

const { discoverKnowledge, connectEmbedSource } = await import('../dist/discover.js');

const realFetch = globalThis.fetch;
function setFetch(handler) {
  globalThis.fetch = async (url) => {
    const out = handler(String(url));
    if (out instanceof Error) throw out;
    if (out == null) throw new Error('connect ECONNREFUSED');
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (err) {
    results.push(['fail', name + ' → ' + (err && err.message)]);
  }
}

setFetch((url) => {
  if (url.includes(':11434/api/tags')) {
    return { models: [{ name: 'llama3:latest' }, { name: 'nomic-embed-text:latest' }] };
  }
  if (url.includes(':1234/v1/models')) {
    return { data: [{ id: 'qwen2.5' }, { id: 'text-embedding-nomic-embed-text-v1.5' }] };
  }
  return new Error('unexpected ' + url);
});

await check('发现 Obsidian / Zotero / IMA 与 Ollama / LM Studio', async () => {
  const d = await discoverKnowledge();
  assert.equal(d.ok, true);
  assert.equal(d.sources.length, 5);
  const by = Object.fromEntries(d.sources.map((s) => [s.id, s]));
  assert.equal(by.obsidian.detected, true);
  assert.equal(by.obsidian.connected, true);
  assert.equal(by.obsidian.vaultPath, vault);
  assert.equal(by.zotero.connected, true);
  assert.equal(by.ima.connected, true);
  assert.equal(by.ollama.detected, true);
  assert.equal(by.ollama.endpoint, 'http://127.0.0.1:11434/v1');
  assert.equal(by.ollama.embedModel, 'nomic-embed-text:latest');
  assert.equal(by.ollama.connectable, true);
  assert.equal(by.lmstudio.detected, true);
  assert.equal(by.lmstudio.embedModel, 'text-embedding-nomic-embed-text-v1.5');
  assert.ok(d.took_ms < 5000);
});

await check('一键把 Ollama 配成语义检索端点', async () => {
  const r = await connectEmbedSource('ollama');
  assert.equal(r.ok, true);
  assert.equal(r.endpoint, 'http://127.0.0.1:11434/v1');
  const cfg = JSON.parse(readFileSync(join(dsh, '.dsh-paper-reader', 'embed.json'), 'utf8'));
  assert.equal(cfg.baseUrl, 'http://127.0.0.1:11434/v1');
  assert.equal(cfg.model, 'nomic-embed-text:latest');
  assert.equal(cfg.apiKey, 'ollama');
  const d = await discoverKnowledge();
  assert.equal(d.embed.endpoint, 'http://127.0.0.1:11434/v1');
  assert.equal(d.embed.model, 'nomic-embed-text:latest');
});

await check('一键把 LM Studio 配成语义检索端点', async () => {
  await connectEmbedSource('lmstudio');
  const cfg = JSON.parse(readFileSync(join(dsh, '.dsh-paper-reader', 'embed.json'), 'utf8'));
  assert.equal(cfg.baseUrl, 'http://127.0.0.1:1234/v1');
  assert.equal(cfg.model, 'text-embedding-nomic-embed-text-v1.5');
  assert.equal(cfg.apiKey, 'lm-studio');
});

await check('拒绝非嵌入模型', async () => {
  await assert.rejects(() => connectEmbedSource('ollama', 'llama3:latest'), /不是嵌入模型/);
});

await check('无法识别的 id 报错', async () => {
  await assert.rejects(() => connectEmbedSource('nope'), /没有发现/);
});

await check('服务未运行时探测不报错且 5 秒内返回', async () => {
  setFetch(() => new Error('connect ECONNREFUSED'));
  writeFileSync(join(appdata, 'obsidian', 'obsidian.json'), JSON.stringify({ vaults: {} }));
  writeFileSync(join(dsh, 'lit-hub', 'local.json'), JSON.stringify({
    zotero: { enabled: true, userId: '1234567', libraryType: 'user' },
    ima: { enabled: true, kbDefault: '传热', kbByCategory: { 传热: '传热' } },
  }));
  const d = await discoverKnowledge();
  const by = Object.fromEntries(d.sources.map((s) => [s.id, s]));
  assert.equal(by.ollama.detected, false);
  assert.equal(by.lmstudio.detected, false);
  assert.equal(by.obsidian.detected, false);
  assert.equal(by.zotero.connected, true); // env credentials still set
  assert.ok(d.took_ms < 5000);
  await assert.rejects(() => connectEmbedSource('ollama'), /没有发现/);
});

await check('服务在但没有嵌入模型时不能一键接入', async () => {
  setFetch((url) => {
    if (url.includes(':11434/api/tags')) return { models: [{ name: 'llama3:latest' }] };
    return new Error('connect ECONNREFUSED');
  });
  const d = await discoverKnowledge();
  const by = Object.fromEntries(d.sources.map((s) => [s.id, s]));
  assert.equal(by.ollama.detected, true);
  assert.equal(by.ollama.connectable, false);
  await assert.rejects(() => connectEmbedSource('ollama'), /没有提供嵌入模型/);
});

globalThis.fetch = realFetch;
for (const [status, name] of results) console.log(`${status === 'ok' ? 'PASS' : 'FAIL'} ${name}`);
const failed = results.filter(([s]) => s !== 'ok').length;
console.log(`discover-test: ${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
