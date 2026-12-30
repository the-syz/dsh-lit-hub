// dsh-lit-hub — HTTP surface for the client UI. Mounted as a prefix route on the
// host web server, so the browser half talks to it with same-origin fetches.
import { spawn } from 'node:child_process';
import { existsSync, appendFileSync, mkdirSync, createWriteStream, unlinkSync, readFileSync, renameSync } from 'node:fs';
import { normalize, join, dirname, basename, resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { applyPlan, applyRegister, deleteInbox, ensureInbox, ignoreInbox, inboxDir, inboxHashes, indexHashes, listInbox, planRegister, sha256File } from './inbox.js';
import { addableKnowledgeBases, auditIma, findIndexNote, imaCredentials, imaIssues, imaPending, imaSettings, markAudited, markExisting, saveImaSettings, testConnection as imaTestConnection, uploadMany } from './ima.js';

function clientLogPath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(home, 'lit-hub', 'client.log');
}

function appendClientLog(level, msg) {
  try {
    const p = clientLogPath();
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, `[${new Date().toISOString()}] ${level} ${String(msg).slice(0, 4000)}\n`, 'utf8');
  } catch {
    /* logging must never break a request */
  }
}
import { writeLocalConfig, readLocalConfig, resolveLibraryRoot, localConfigPath } from './config.js';
import { scanLibrary, preflight, cleanOrphanMetas, backfillMissingMetas, readTaxonomyConfig, renameTopic, suggestKeywords, writeTaxonomy, writeTaxonomyConfig, hubDir, relinkMetas, listPapers, listTopicDirs } from './library.js';
import { getSecret, setSecret, secretStatus, importFromEnv } from './secrets.js';
import { deletePaper, manualUpload, movePaper, paperInfo, renamePaperToTitle, resolvePaperFile, topicNames } from './paperops.js';
import { decidePaper } from './decide.js';
import { enabledPlatforms, isKnowledgeEnabled, isReferenceEnabled, platformList, readPlatformState, setIndexEnabled, setKnowledgeEnabled, setReferenceType } from './platforms.js';
import { zoteroSettings, saveZoteroSettings, testConnection, listCollections, pushPaper, pendingPapers, buildRemoteIndex, matchAll, linkMany, unlinkedPapers, syncMany, issues, attachMissing } from './zotero.js';
import { buildEntries, searchLibrary } from './search.js';
import { buildFulltextIndex, docKey, fulltextBrief, fulltextDocStates, fulltextStatus, isFulltextBuilding, isFulltextBuilt, refreshFulltextIfBuilt, searchFulltext, setFulltextPaused } from './fulltext.js';
import { indexReasonText, indexStateOf, metaStateOf, readStateOf, summarizeStates } from './status.js';
import { isLightEnabled, setLightEnabled } from './mineru-light.js';
import { UNFILED_TOPIC, applyPlan as applyOrganizePlan, detectLayout, discardPlan, organizePlanPath, proposePlan, readPlan, undoPlan } from './organize.js';
import { applyManualMeta, countNeedBackfill, listNeedBackfill, runBackfill } from './backfill.js';
import { backfillPlan, setMetaSkip, applyFields, ocrOne } from './metaplan.js';
import { aiBackfill, aiModels, pickEffort } from './ai-meta.js';
import { glossaryInfo, refreshGlossary } from './glossary-auto.js';
import { formatBytes, readRetention, runCleanup, saveRetention, storageUsage } from './retention.js';
import { syncInboxDir } from './paperfetch.js';
import { discoverKnowledge, connectEmbedSource } from './discover.js';
import {
  deepLink,
  isObsidianInstalled,
  knownVaults,
  noteNameFor,
  obsidianState,
  rebuildNotes,
  removeNote,
  resolveVault,
  saveObsidianSettings,
  writeNote,
} from './obsidian.js';
import { buildLibraryFiles, citePaths, citeState, previewCite, refreshCiteIfNeeded, removeCiteFiles } from './cite.js';
import { endnoteStatus, exportEndnoteRis, importEndnoteXml, saveEndnoteSettings, searchEndnote } from './endnote.js';

function json(res, status, body) {
  const buf = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': buf.length });
  res.end(buf);
}

async function autoCite(root) {
  try {
    return await refreshCiteIfNeeded(root);
  } catch {
    return { skipped: 'error' };
  }
}

/** Obsidian A 层：入库/改名/移动后重写笔记，删除后把笔记移进 vault 的回收目录。 */
async function autoObsidian(root, mode, items) {
  try {
    if (!isKnowledgeEnabled('obsidian')) return { skipped: 'disabled' };
    const st = obsidianState();
    if (!st.ready) return { skipped: 'no-vault' };
    const { vault } = st;
    const settings = st.settings;
    for (const it of items || []) {
      if (!it || !it.topic || !it.name) continue;
      if (mode === 'remove') removeNote(root, it.topic, it.name, { vault: vault.path, settings });
      else await writeNote(root, it.topic, it.name, { vault: vault.path, settings });
    }
    return { ok: true };
  } catch (err) {
    appendClientLog('warn', 'obsidian sync failed: ' + String(err?.message || err));
    return { skipped: 'error' };
  }
}

const MAX_JSON_BODY = 2 * 1024 * 1024;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_JSON_BODY) {
      const err = new Error('请求体过大');
      err.code = 'body-too-large';
      throw err;
    }
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Open a file or a registered URI with the OS handler without going through a shell. */
function openExternal(target) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('explorer.exe', [String(target)], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => {});
      child.unref();
      return true;
    }
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(cmd, [String(target)], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Open the containing folder in the OS file manager, selecting the file when supported. */
function showInFolder(target) {
  try {
    if (process.platform === 'win32') {
      const p = String(target).replace(/\//g, '\\');
      const child = spawn('explorer.exe', ['/select,', p], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => {});
      child.unref();
      return true;
    }
    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'darwin' ? ['-R', String(target)] : [dirname(String(target))];
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Only allow a plain host[:port] in the reader URL; fall back to loopback. */
function readerHost(req, port) {
  const raw = String((req.headers && req.headers.host) || '').trim();
  if (/^[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(raw)) return raw;
  return port ? '127.0.0.1:' + port : '127.0.0.1';
}

function errText(err) {
  return String((err && err.message) || err);
}

/** 当前会话选中的模型（读不到返回 null，不抛错）。 */
function currentModel(ctx) {
  try {
    const dm = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined;
    const cur = dm && typeof dm.currentSelection === 'function' ? dm.currentSelection() : null;
    if (cur && cur.provider && cur.model) return cur;
  } catch { /* ignore */ }
  return null;
}

/** 路由里选模型：请求里带齐 provider+model 就用它，否则退回当前会话模型。 */
function pickModel(ctx, body = {}) {
  const provider = typeof body.provider === 'string' ? body.provider : '';
  const model = typeof body.model === 'string' ? body.model : '';
  if (provider && model) return { provider, model, effort: body.effort || undefined };
  const cur = currentModel(ctx);
  if (cur) return { provider: cur.provider, model: cur.model, effort: cur.reasoningEffort };
  return null;
}

function requirementsFor(root) {
  const st = readPlatformState();
  let zoteroReady = false;
  try {
    const z = zoteroSettings();
    zoteroReady = Boolean((getSecret('zotero.apiKey') || process.env.ZOTERO_API_KEY) && (z.userId || process.env.ZOTERO_USER_ID));
  } catch { zoteroReady = false; }
  let imaReady = false;
  try { imaReady = Boolean(imaCredentials().ready); } catch { imaReady = false; }
  let metaPending = 0;
  try { metaPending = root ? countNeedBackfill(root) : 0; } catch { metaPending = 0; }
  return {
    library: Boolean(root),
    zotero: zoteroReady,
    ima: imaReady,
    metaPending,
    needZotero: st.referenceType === 'zotero' && !zoteroReady,
    needIma: Boolean(st.knowledge && st.knowledge.ima) && !imaReady,
  };
}

let organizeJob = { running: false, startedAt: 0, mode: 'flat', error: null, finishedAt: 0 };

function onboardedMap() {
  const cfg = readLocalConfig();
  const map = cfg.organizeOnboarded;
  return map && typeof map === 'object' ? map : {};
}

function isOnboarded(root) {
  if (!root) return false;
  return onboardedMap()[root] === true;
}

function markOnboarded(root, value) {
  if (!root) return {};
  const map = { ...onboardedMap() };
  if (value) map[root] = true;
  else delete map[root];
  writeLocalConfig({ organizeOnboarded: map });
  return map;
}

function organizeBrief(root) {
  if (!root) return { needsOrganize: false, needsInit: false, onboarded: false, flatCount: 0, hasTopics: false, plan: null };
  let layout = { needsOrganize: false, flatCount: 0, hasTopics: false, dirs: [] };
  try {
    layout = detectLayout(root);
  } catch {}
  const plan = readPlan(root);
  const onboarded = isOnboarded(root);
  return {
    needsOrganize: layout.needsOrganize,
    onboarded,
    needsInit: !onboarded && (layout.flatCount > 0 || !layout.hasTopics),
    flatCount: layout.flatCount,
    hasTopics: layout.hasTopics,
    dirs: (layout.dirs || []).map((d) => d.name),
    plan: plan
      ? {
          created_at: plan.created_at,
          applied_at: plan.applied_at || null,
          mode: plan.mode,
          named_by: plan.named_by || 'heuristic',
          groups: (plan.groups || []).map((g) => ({ id: g.id, name: g.name, keywords: g.keywords, count: g.count })),
          items: (plan.items || []).length,
        }
      : null,
  };
}

async function runOrganizeJob(ctx, root, options) {
  if (organizeJob.running) return { started: false, reason: '上一批还在跑' };
  organizeJob = {
    running: true,
    startedAt: Date.now(),
    mode: options.mode || 'flat',
    error: null,
    finishedAt: 0,
    progress: { stage: '准备', percent: 1, detail: '正在准备建库…' },
  };
  const report = (info) => {
    const p = info && typeof info === 'object' ? info : {};
    const percent = Math.max(0, Math.min(100, Number(p.percent) || 0));
    organizeJob.progress = { stage: String(p.stage || '处理中'), percent, detail: String(p.detail || '') };
  };
  try {
    const llm = ctx && typeof ctx.get === 'function' ? ctx.get('llm') : undefined;
    report({ stage: '选择模型', percent: 2, detail: '正在选择用于命名专题的模型…' });
    const pick = llm ? await pickNamingModel(ctx, llm) : null;
    report({ stage: '扫描文献', percent: 4, detail: '正在读取目录与题名…' });
    const plan = await proposePlan(root, { ...options, ...(pick || {}), llm: llm || null, onProgress: report });
    organizeJob = {
      ...organizeJob,
      running: false,
      finishedAt: Date.now(),
      groups: (plan.groups || []).length,
      items: (plan.items || []).length,
      progress: {
        stage: '完成',
        percent: 100,
        detail: `已生成 ${(plan.groups || []).length} 个专题 · ${(plan.items || []).length} 篇文献的分类方案`,
      },
    };
    appendClientLog('info', 'organize plan ready groups=' + organizeJob.groups + ' items=' + organizeJob.items + ' by=' + (plan.named_by || '')
      + (plan.reused_names ? ' reused_names=1' : '')
      + (plan.naming_error ? ' naming_error=' + plan.naming_error : ''));
  } catch (err) {
    organizeJob = { ...organizeJob, running: false, finishedAt: Date.now(), error: err && err.message ? err.message : String(err) };
    organizeJob.progress = { ...(organizeJob.progress || {}), stage: '失败', detail: organizeJob.error };
    appendClientLog('error', 'organize plan failed: ' + organizeJob.error);
  }
  return { started: true };
}

function describe(root) {
  if (!root) return { libraryRoot: null, status: 'unset', platforms: platformList(), platformState: readPlatformState(), enabledPlatforms: enabledPlatforms(), cite: citeState(null), organize: organizeBrief(null), requirements: requirementsFor(null), obsidian: obsidianState(), fulltext: fulltextBrief(null) };
  const report = preflight(root);
  if (!report.exists || !report.isDir) return { libraryRoot: root, status: 'missing', report };
  const library = scanLibrary(root);
  const ft = fulltextStatus(root);
  const ftDocs = fulltextDocStates(root);
  for (const t of library.topics || []) {
    for (const p of t.papers || []) {
      p.metaState = metaStateOf(p);
      p.indexState = indexStateOf(ftDocs.get(t.name + '/' + p.stem), { building: ft.building, built: ft.built });
      p.readState = readStateOf(p);
    }
  }
  const statusSummary = summarizeStates({ library, fulltext: ft, ftDocs });
  return {
    libraryRoot: root,
    status: 'ready',
    library,
    report,
    platforms: platformList(),
    platformState: readPlatformState(),
    enabledPlatforms: enabledPlatforms(),
    metaIncomplete: countNeedBackfill(root),
    cite: citeState(root),
    organize: organizeBrief(root),
    storage: (() => { try { const u = storageUsage(root); return { totalBytes: u.totalBytes, human: formatBytes(u.totalBytes) }; } catch { return null; } })(),
    requirements: requirementsFor(root),
    obsidian: obsidianState(),
    fulltext: fulltextBrief(root),
    statusSummary,
  };
}

const MAX_UPLOAD = 512 * 1024 * 1024;

async function readRawTo(req, dest) {
  return await new Promise((resolve, reject) => {
    const out = createWriteStream(dest);
    let size = 0;
    out.on('error', reject);
    (async () => {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_UPLOAD) {
          out.destroy();
          reject(Object.assign(new Error('文件超过 512 MB'), { code: 'too-large' }));
          return;
        }
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      }
      out.end(() => resolve(size));
    })().catch((err) => {
      out.destroy();
      reject(err);
    });
  });
}

function actionableList(root, platform) {
  const out = [];
  try {
    if (platform === 'ima') {
      for (const it of imaPending(root)) out.push({ topic: it.topic, name: it.name });
      for (const g of imaIssues(root, 200).groups || []) {
        if (!['failed', 'pending'].includes(g.key)) continue;
        for (const it of g.items || []) out.push({ topic: it.topic, name: it.name });
      }
    } else {
      const keys = ['failed', 'drifted', 'local-only', 'pending'];
      for (const g of issues(root, 200).groups || []) {
        if (!keys.includes(g.key)) continue;
        for (const it of g.items || []) out.push({ topic: it.topic, name: it.name });
      }
    }
  } catch { /* ignore */ }
  return out;
}

let backfillJob = { running: false, stage: null, startedAt: null, finishedAt: null, progress: null, result: null, error: null };

/** 可暂停作业的等待点：暂停时原地等待，继续后接着跑。 */
async function jobWait(job) {
  while (job && job.paused) await new Promise((r) => setTimeout(r, 200));
}

function runBackfillJob(root, stage) {
  backfillJob = { running: true, paused: false, stage, startedAt: new Date().toISOString(), finishedAt: null, progress: null, result: null, error: null };
  (async () => {
    try {
      const result = await runBackfill(root, {
        stage,
        wait: () => jobWait(backfillJob),
        onProgress: (p) => { backfillJob.progress = { ...p, at: Date.now() }; },
      });
      backfillJob.result = result;
    } catch (err) {
      backfillJob.error = errText(err);
    } finally {
      backfillJob.running = false;
      backfillJob.finishedAt = new Date().toISOString();
    }
  })();
  return backfillJob;
}

function countNeedsMeta(root) {
  try {
    return countNeedBackfill(root);
  } catch {
    return null;
  }
}

/** 一键建立元数据：补最小 meta → Zotero / PDF / Crossref 规则补齐 → 有可用模型时再用模型识别剩下的。 */
function runBuildMetaJob(root, { llm = null, pick = null } = {}) {
  backfillJob = { running: true, paused: false, stage: 'build', startedAt: new Date().toISOString(), finishedAt: null, progress: null, result: null, error: null };
  (async () => {
    const stages = [];
    let minimal = 0;
    let ai = null;
    try {
      try { minimal = (backfillMissingMetas(root) || {}).filled || 0; } catch { minimal = 0; }
      const rules = await runBackfill(root, {
        stage: 'all',
        wait: () => jobWait(backfillJob),
        onProgress: (p) => { backfillJob.progress = { ...p, at: Date.now() }; },
      });
      if (rules && Array.isArray(rules.stages)) stages.push(...rules.stages);
      if (llm && pick) {
        try {
          backfillJob.progress = { total: countNeedsMeta(root) || 0, done: 0, current: '用模型识别尚未补全的文献…', at: Date.now() };
          ai = await aiBackfill(root, {
            llm, ...pick, limit: 500,
            wait: () => jobWait(backfillJob),
            onProgress: (p) => { backfillJob.progress = { ...p, current: undefined, at: Date.now() }; },
          });
        } catch (err) {
          ai = { error: errText(err) };
        }
      }
      backfillJob.result = { minimal, stages, ai, stillMissing: countNeedsMeta(root) };
    } catch (err) {
      backfillJob.error = errText(err);
    } finally {
      backfillJob.running = false;
      backfillJob.finishedAt = new Date().toISOString();
    }
  })();
  return backfillJob;
}

/** 正在跑的后台作业清单（只读，给首页状态总览用）。kind: pauseable=可暂停，auto=自动在跑。 */
function jobsBrief(root, extra = {}) {
  const jobs = [];
  if (root) {
    const ft = fulltextStatus(root);
    if (ft.building) {
      const lt = ft.light;
      const detail = lt && lt.chunks ? `轻量解析第 ${lt.chunk}/${lt.chunks} 块 · ${lt.state}` : `已处理 ${ft.done}/${ft.total} 篇`;
      jobs.push({ id: 'fulltext', kind: 'pauseable', label: '全文索引', detail, done: ft.done || 0, total: ft.total || 0, paused: !!ft.paused });
    }
    if (backfillJob.running) {
      const pr = backfillJob.progress || {};
      const labels = { zotero: '从 Zotero 补齐元数据', pdf: '从 PDF 首页识别元数据', crossref: '按标题匹配元数据', ai: 'AI 识别元数据', ocr: 'OCR 识别扫描件', build: '建立元数据' };
      const doneRaw = pr.done !== undefined ? pr.done : (pr.tried !== undefined ? pr.tried : (backfillJob.stage === 'zotero' ? pr.updated : null));
      const done = doneRaw === null || doneRaw === undefined ? null : Number(doneRaw) || 0;
      const total = pr.total ? Number(pr.total) : null;
      let detail = '正在处理…';
      if (pr.current) detail = `正在处理：${String(pr.current).slice(0, 40)}`;
      else if (done !== null && total) detail = `已处理 ${done}/${total} 篇`;
      jobs.push({ id: 'meta', kind: 'pauseable', label: labels[backfillJob.stage] || '元数据补齐', detail, done, total, paused: !!backfillJob.paused });
    }
    if (glossaryJob.running) jobs.push({ id: 'glossary', kind: 'auto', label: '自动术语表', detail: '正在更新术语…' });
    if (organizeJob.running) jobs.push({ id: 'organize', kind: 'auto', label: '建库向导', detail: '正在生成专题分类方案…' });
  }
  const { autoSync, zoteroJob: zj, imaJob } = extra;
  if (autoSync && autoSync.running) {
    const done = Object.values(autoSync.counts || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    jobs.push({ id: 'zotero-sync', kind: 'auto', label: '平台自动对账', detail: autoSync.total ? `已处理 ${done}/${autoSync.total} 篇` : '正在对账…', done: done || null, total: autoSync.total || null });
  } else if (zj && zj.running) {
    // 手动点「同步」起的批次也要出现在总览里，否则按钮永远不知道它跑完没有
    const d = Math.min(Number(zj.done) || 0, Number(zj.total) || 0);
    const detail = zj.current ? `正在同步：${String(zj.current).slice(0, 40)}` : (zj.total ? `已处理 ${d}/${zj.total} 篇` : '正在准备…');
    jobs.push({ id: 'zotero-sync', kind: 'auto', label: '同步到 Zotero', detail, done: zj.total ? d : null, total: Number(zj.total) || null });
  }
  if (imaJob && imaJob.running) {
    jobs.push({ id: 'ima', kind: 'auto', label: '上传到 IMA', detail: imaJob.current ? `正在上传：${String(imaJob.current).slice(0, 40)}` : `已处理 ${imaJob.done || 0}/${imaJob.total || 0} 篇`, done: imaJob.done || 0, total: imaJob.total || 0 });
  }
  return jobs;
}

/** AI 补齐：把首页文本交给 Harness 当前模型，只填空白字段 */
let glossaryJob = { running: false, startedAt: null, finishedAt: null, result: null, error: null };

/** 给自动术语表挑模型：优先当前会话模型，其次最省的 flash/mini 档；推理固定用最低档（避免思考吃光输出预算） */
async function pickGlossaryModel(ctx, llm) {
  let provider = '';
  let model = '';
  let effort;
  const cur = currentModel(ctx);
  if (cur) { provider = cur.provider; model = cur.model; }
  if (!provider || !model) {
    try {
      const dm = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined;
      const all = await aiModels(llm, dm);
      const pref = all.preferred || (all.models && all.models[0]);
      if (pref) { provider = pref.provider; model = pref.model; effort = all.defaultEffort; }
    } catch { /* ignore */ }
  }
  if (!provider || !model) return null;
  try {
    const info = await llm.resolveModelInfo(provider, model);
    const low = pickEffort((info && info.reasoning && info.reasoning.efforts) || []);
    if (low) effort = low;
  } catch { /* ignore */ }
  return { provider, model, effort };
}

/**
 * 给建库向导起名挑模型：沿用当前会话/默认模型，但推理档固定取该模型声明里最低的一档。
 * 起名只是把 7 组标题翻译成短中文名；若继承会话里的高推理档，思考会吃掉全部 maxTokens，
 * 正文 JSON 就会被截断或为空，导致整版专题名降级成关键词。
 */
async function pickNamingModel(ctx, llm) {
  let provider = '';
  let model = '';
  let effort;
  const cur = currentModel(ctx);
  if (cur) { provider = cur.provider; model = cur.model; }
  if (!provider || !model) {
    try {
      const dm = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined;
      const all = await aiModels(llm, dm);
      const pref = all.preferred || (all.models && all.models[0]);
      if (pref) { provider = pref.provider; model = pref.model; effort = all.defaultEffort; }
    } catch { /* ignore */ }
  }
  if (!provider || !model) return null;
  try {
    const info = await llm.resolveModelInfo(provider, model);
    const low = pickEffort((info && info.reasoning && info.reasoning.efforts) || []);
    if (low) effort = low;
  } catch { /* 拿不到模型信息就只带 provider/model，由服务端用默认档 */ }
  return { provider, model, effort };
}

/** 后台生成/增量更新自动术语表；不阻塞调用方，结果写进 glossaryJob */
function runGlossaryJob(ctx, root, options = {}) {
  if (glossaryJob.running) return glossaryJob;
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined;
  if (!llm || typeof llm.stream !== 'function') {
    return { ...glossaryJob, skipped: 'llm' };
  }
  glossaryJob = { running: true, startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null };
  (async () => {
    try {
      const pick = await pickGlossaryModel(ctx, llm);
      if (!pick) { glossaryJob.error = '还没有选择模型'; return; }
      const result = await refreshGlossary(root, { llm, ...pick, force: options.force === true });
      glossaryJob.result = result;
      if (result && result.calls) {
        appendClientLog('info', 'glossary ' + result.mode + ': groups=' + result.groups + ' added=' + result.added + ' pending=' + result.pending + ' calls=' + result.calls);
      }
    } catch (err) {
      glossaryJob.error = errText(err);
      appendClientLog('warn', 'glossary failed: ' + glossaryJob.error);
    } finally {
      glossaryJob.running = false;
      glossaryJob.finishedAt = new Date().toISOString();
    }
  })();
  return glossaryJob;
}

/** 自动术语表触发：全文索引已建好且有未覆盖标题时（或强制） */
function autoGlossary(ctx, root, options = {}) {
  try {
    if (!root) return;
    if (!isFulltextBuilt(root)) return;
    const info = glossaryInfo(root);
    if (!options.force && info.built && !info.pending) return;
    runGlossaryJob(ctx, root, options);
  } catch (err) {
    appendClientLog('warn', 'auto glossary failed: ' + ((err && err.message) || err));
  }
}

function runAiBackfillJob(root, options) {
  backfillJob = { running: true, paused: false, stage: 'ai', startedAt: new Date().toISOString(), finishedAt: null, progress: null, result: null, error: null };
  (async () => {
    try {
      // AI 之前先用确定性规则补齐：Zotero → PDF/已有 DOI 的 Crossref+OpenAlex → 题名检索 → PDF 创建年份兜底。
      // 这样不会先花模型调用抽一个查一下就知道的作者/年份；规则没补齐的再交给 AI。
      backfillJob.stage = 'rules';
      backfillJob.progress = { done: 0, total: 0, current: '先查 Zotero / DOI / Crossref / OpenAlex…', at: Date.now() };
      const rules = await runBackfill(root, {
        stage: 'all',
        only: Array.isArray(options.only) && options.only.length ? options.only : null,
        backup: false,
        wait: () => jobWait(backfillJob),
        onProgress: (p) => { backfillJob.progress = { ...p, at: Date.now() }; },
      });
      backfillJob.stage = 'ai';
      backfillJob.progress = { tried: 0, total: 0, updated: 0, failed: 0, noText: 0, current: '规则补齐完成，检查还有哪些需要 AI…', at: Date.now() };
      const result = await aiBackfill(root, {
        ...options,
        wait: () => jobWait(backfillJob),
        onProgress: (p) => { backfillJob.progress = { ...p, at: Date.now() }; },
      });
      const ruleKeys = new Set((rules.updatedPapers || []).map((it) => it.topic + '\u0000' + it.name));
      const aiKeys = new Set((result.updatedItems || []).map((it) => it.topic + '\u0000' + it.name));
      const allKeys = new Set([...ruleKeys, ...aiKeys]);
      backfillJob.result = {
        ...result,
        rules,
        rulesUpdated: ruleKeys.size,
        aiUpdated: result.updated || 0,
        updated: allKeys.size,
      };
    } catch (err) {
      backfillJob.error = errText(err);
    } finally {
      backfillJob.running = false;
      backfillJob.finishedAt = new Date().toISOString();
    }
  })();
  return backfillJob;
}

function runMetaOcrJob(root, items, { force = false } = {}) {
  backfillJob = { running: true, paused: false, stage: 'ocr', startedAt: new Date().toISOString(), finishedAt: null, progress: null, result: null, error: null };
  (async () => {
    const out = { stage: 'ocr', total: items.length, done: 0, ok: 0, failed: 0, failures: [] };
    try {
      for (const it of items) {
        await jobWait(backfillJob);
        out.done += 1;
        backfillJob.progress = { total: items.length, done: out.done, current: it.title || it.name, at: Date.now() };
        try {
          const r = await ocrOne(root, it.topic, it.name, { force });
          out.ok += 1;
          (out.items = out.items || []).push({ topic: it.topic, name: it.name, chars: r.chars, pages: r.pages });
        } catch (err) {
          out.failed += 1;
          out.failures.push({ no: it.no, title: it.title || it.name, reason: errText(err) });
        }
      }
      backfillJob.result = out;
    } catch (err) {
      backfillJob.error = errText(err);
    } finally {
      backfillJob.running = false;
      backfillJob.finishedAt = new Date().toISOString();
    }
  })();
  return backfillJob;
}

export function registerRoutes(ctx, config) {
  const ws = ctx.webServer;
  // 预热检索索引：否则第一次敲字要等 ~200ms 建表。
  setTimeout(() => {
    try {
      const _root = resolveLibraryRoot(config);
      if (_root) {
        const scan = scanLibrary(_root);
        if (scan.missingMeta > 0) {
          const r = relinkMetas(_root);
          if (r && r.relinked && r.relinked.length) {
            appendClientLog('info', 'relink-metas 修复 ' + r.relinked.length + ' 篇：' + r.relinked.map((x) => x.from + ' → ' + x.to).join(' | '));
          }
        }
      }
    } catch (err) {
      appendClientLog('warn', 'relink-metas 启动修复失败：' + ((err && err.message) || err));
    }
    try {
      const r = resolveLibraryRoot(config);
      if (r) { buildEntries(r); refreshFulltextIfBuilt(r); }
    } catch { /* 未纳入库时忽略 */ }
  }, 2500);
  const connection = ctx.connection;

  const requireRoot = (res) => {
    const root = resolveLibraryRoot(config);
    if (!root) {
      json(res, 400, { error: '还没有纳入文献库' });
      return null;
    }
    return root;
  };

  let linkJob = { running: false, total: 0, done: 0, ok: 0, failed: 0, current: "", errors: [] };
  let zoteroJob = { running: false, total: 0, done: 0, ok: 0, failed: 0, current: "", errors: [] };
  let autoSync = { running: false, lastAt: null, total: 0, counts: null, errors: [] };

  let imaJob = { running: false, total: 0, done: 0, ok: 0, skipped: 0, failed: 0, current: '', errors: [], finishedAt: null };
  const imaQueue = [];

  const runImaQueue = async (root) => {
    if (imaJob.running) return;
    if (!imaQueue.length) return;
    imaJob.running = true;
    while (imaQueue.length) {
      const item = imaQueue.shift();
      imaJob.current = item.title || item.name;
      let row = null;
      try {
        [row] = await uploadMany(root, [item]);
      } catch (err) {
        row = { action: 'failed', reason: errText(err) };
      }
      imaJob.done += 1;
      const action = row && row.action ? row.action : 'failed';
      if (action === 'uploaded') imaJob.ok += 1;
      else if (action.startsWith('skipped')) imaJob.skipped += 1;
      else {
        imaJob.failed += 1;
        if (imaJob.errors.length < 20) imaJob.errors.push(item.name + ': ' + (row && row.reason ? row.reason : '失败'));
      }
    }
    imaJob.running = false;
    imaJob.current = '';
    imaJob.finishedAt = new Date().toISOString();
  };

  /** 之后台上传 IMA，不阻塞入库请求。 */
  const queueIma = (root, items) => {
    if (!items || !items.length) return 0;
    imaQueue.push(...items);
    imaJob.total += items.length;
    if (!imaJob.running) runImaQueue(root).catch(() => {});
    return items.length;
  };

  /** 自动维护：把库里还没挂上 Zotero 的文献依次接上。不弹窗、不阻塞，失败只记账。 */
  const runAutoSync = async (root) => {
    if (!root || autoSync.running) return autoSync;
    // 只对"选中的平台"做维护（设置里把工具设成"不使用"就整段跳过）。
    let all = [];
    try {
      // 每轮最多 25 篇，避免一次长跑把整库重推一遍（2026-11-12 的教训）
      all = isReferenceEnabled('zotero') ? unlinkedPapers(root).slice(0, 25) : [];
    } catch {
      all = [];
    }
    if (!all.length && !isKnowledgeEnabled('ima')) {
      autoSync.lastAt = new Date().toISOString();
      return autoSync;
    }
    autoSync = { running: true, lastAt: autoSync.lastAt, total: all.length, counts: { linked: 0, created: 0, 'local-only': 0, skipped: 0, failed: 0 }, errors: [] };
    if (all.length) {
      try {
        await syncMany(root, all, (_done, _total, item) => {
          const a = item.action || 'failed';
          if (autoSync.counts[a] !== undefined) autoSync.counts[a] += 1;
          if (a === 'failed' && autoSync.errors.length < 20) autoSync.errors.push(item.name + '：' + (item.error || '失败'));
        });
      } catch (err) {
        autoSync.errors.push(errText(err));
      }
    }
    try {
      if (isKnowledgeEnabled('ima')) {
        try {
          await markExisting(root, imaPending(root));
        } catch { /* 对账失败就照常上传 */ }
        const pend = imaPending(root).slice(0, 10);
        if (pend.length) {
          const rows = await uploadMany(root, pend);
          autoSync.ima = rows.reduce((acc, r) => {
            const k = (r && r.action) || 'failed';
            acc[k] = (acc[k] || 0) + 1;
            return acc;
          }, {});
          for (const r of rows) {
            if (r && r.action === 'failed' && autoSync.errors.length < 20) {
              autoSync.errors.push(r.name + ': ' + (r.reason || 'IMA 失败'));
            }
          }
        }
      }
    } catch (err) {
      if (autoSync.errors.length < 20) autoSync.errors.push('IMA: ' + errText(err));
    }
    autoSync.running = false;
    autoSync.lastAt = new Date().toISOString();
    tryAppendSyncLog(root, autoSync);
    return autoSync;
  };

  const tryAppendSyncLog = (root, summary) => {
    try {
      const file = join(hubDir(root), 'sync-log.jsonl');
      appendFileSync(file, JSON.stringify({ at: summary.lastAt, total: summary.total, counts: summary.counts, errors: summary.errors.slice(0, 5) }) + '\n', 'utf8');
    } catch { /* logging must never break sync */ }
  };

  // 启动 20 秒后跑一次，之后每 30 分钟一次（D15：勾选即自动维护）。
  const startAutoSync = () => {
    const kick = setTimeout(() => {
      const root = resolveLibraryRoot(config);
      if (root) runAutoSync(root).catch(() => {});
    }, 20000);
    const timer = setInterval(() => {
      const root = resolveLibraryRoot(config);
      if (root) runAutoSync(root).catch(() => {});
    }, 30 * 60 * 1000);
    if (typeof kick.unref === 'function') kick.unref();
    if (typeof timer.unref === 'function') timer.unref();
    return () => {
      clearTimeout(kick);
      clearInterval(timer);
    };
  };
  if (ctx && typeof ctx.effect === 'function') ctx.effect(startAutoSync, 'lit-hub: auto sync');

  const runZoteroBatch = async (root, all) => {
    for (const [i, item] of all.entries()) {
      zoteroJob.current = item.title || item.name;
      const r = await pushPaper(root, item.topic, item.name);
      zoteroJob.done = i + 1;
      if (r.ok) zoteroJob.ok += 1;
      else {
        zoteroJob.failed += 1;
        if (zoteroJob.errors.length < 20) zoteroJob.errors.push(item.name + "：" + (r.error || "失败"));
      }
    }
    zoteroJob.running = false;
    zoteroJob.current = "";
    zoteroJob.finishedAt = new Date().toISOString();
  };

  const dispatch = async (req, res, url) => {
    const p = url.pathname.slice('/lit-hub'.length) || '/';
    const method = req.method ?? 'GET';

    // 伴读（内置阅读器）的设置摘要：只读；真正的编辑在阅读器自己的设置面板里做
    if (method === 'GET' && p === '/api/reader-info') {
        try {
            const { readTranslateEndpointStore } = await import('../vendor/paper-reader/dist/translate-config.js');
            const { readMineruConfig } = await import('../vendor/paper-reader/dist/mineru-config.js');
            const { readEmbedConfig } = await import('../vendor/paper-reader/dist/embed-config.js');
            const store = await readTranslateEndpointStore();
            const active = store.endpoints.find((e) => e.id === store.activeId) || store.endpoints[0] || null;
            let mineru = null;
            let embed = null;
            try { mineru = await readMineruConfig(); } catch { /* 未配置 */ }
            try { embed = await readEmbedConfig(); } catch { /* 未配置 */ }
            json(res, 200, {
                translate: { mode: active ? 'custom' : 'harness', model: active?.model ?? null, endpoint: active?.baseUrl ?? null, hasKey: !!(active && active.apiKey) },
                mineru: (() => {
                    const light = isLightEnabled();
                    return { enabled: !!(light || (mineru && (mineru.enabled || mineru.mode === 'cloud' || mineru.mode === 'local'))), mode: light ? 'light' : (mineru?.mode ?? null) };
                })(),
                embed: { enabled: !!(embed && (embed.enabled || embed.endpoint)), endpoint: embed?.endpoint ?? null },
            });
        }
        catch (err) {
            json(res, 200, { error: err?.message ?? String(err) });
        }
        return;
    }
    if (p === '/api/reader-settings') {
        try {
            const { readTranslateEndpointStore, saveTranslateEndpoint } = await import('../vendor/paper-reader/dist/translate-config.js');
            const { readMineruConfig, writeMineruConfig, MINERU_DEFAULTS } = await import('../vendor/paper-reader/dist/mineru-config.js');
            const { readEmbedConfig, writeEmbedConfig } = await import('../vendor/paper-reader/dist/embed-config.js');
            if (method === 'GET') {
                const store = await readTranslateEndpointStore();
                const active = store.endpoints.find((e) => e.id === store.activeId) || store.endpoints[0] || null;
                let mineru = null;
                let embed = null;
                try { mineru = await readMineruConfig(); } catch { /* 未配置 */ }
                try { embed = await readEmbedConfig(); } catch { /* 未配置 */ }
                const light = isLightEnabled();
                json(res, 200, {
                    translate: {
                        mode: active ? 'custom' : 'harness',
                        endpoint: active?.baseUrl ?? '',
                        model: active?.model ?? '',
                        hasKey: !!(active && active.apiKey),
                        endpoints: store.endpoints.map((e) => ({ id: e.id, label: e.label ?? '', endpoint: e.baseUrl ?? '', model: e.model ?? '' })),
                    },
                    mineru: {
                        mode: light ? 'light' : (mineru?.mode ?? 'off'),
                        localBaseUrl: mineru?.local?.baseUrl ?? '',
                        hasLocalKey: !!mineru?.local?.apiKey,
                        cloudBaseUrl: mineru?.cloud?.baseUrl ?? '',
                        hasCloudKey: !!mineru?.cloud?.apiKey,
                    },
                    embed: { endpoint: embed?.baseUrl ?? '', model: embed?.model ?? '', hasKey: !!(embed && embed.apiKey) },
                });
                return;
            }
            if (method === 'POST') {
                const body = await readBody(req);
                const out = {};
                if (body.translate) {
                    const t = body.translate;
                    if (t.clear === true) {
                        // 清空自定义端点，回到跟随 Harness
                        const { clearTranslateConfig } = await import('../vendor/paper-reader/dist/translate-config.js');
                        await clearTranslateConfig();
                        out.translate = 'cleared';
                    } else if (typeof t.endpoint === 'string' || typeof t.model === 'string' || typeof t.apiKey === 'string') {
                        // 自动应用会逐字段提交：留空的密钥沿用已保存的值，显式填空的地址/模型按空值写回（清空即停用自定义端点）。
                        const store = await readTranslateEndpointStore();
                        const active = store.endpoints.find((e) => e.id === store.activeId) || store.endpoints[0] || null;
                        const typedKey = typeof t.apiKey === 'string' ? t.apiKey.trim() : '';
                        await saveTranslateEndpoint({
                            baseUrl: String(t.endpoint ?? active?.baseUrl ?? '').trim(),
                            model: String(t.model ?? active?.model ?? '').trim(),
                            apiKey: typedKey || active?.apiKey || '',
                        });
                        out.translate = 'saved';
                    }
                }
                if (body.mineru) {
                    const cfg = (await readMineruConfig()) ?? JSON.parse(JSON.stringify(MINERU_DEFAULTS));
                    const m = body.mineru;
                    if (typeof m.mode === 'string') {
                        if (m.mode === 'light') {
                            // 轻量解析是免费、免 Token 的官方接口：开关记在 hub 自己的本机配置里，
                            // 阅读器的 MinerU 配置保持 off，避免误走阅读器里那套需要配置的通道。
                            setLightEnabled(true);
                            cfg.mode = 'off';
                        } else {
                            setLightEnabled(false);
                            cfg.mode = m.mode;
                        }
                    }
                    if (typeof m.localBaseUrl === 'string' && m.localBaseUrl.trim()) cfg.local.baseUrl = m.localBaseUrl.trim();
                    if (typeof m.localApiKey === 'string' && m.localApiKey.trim()) cfg.local.apiKey = m.localApiKey.trim();
                    if (typeof m.cloudBaseUrl === 'string' && m.cloudBaseUrl.trim()) cfg.cloud.baseUrl = m.cloudBaseUrl.trim();
                    if (typeof m.cloudApiKey === 'string' && m.cloudApiKey.trim()) cfg.cloud.apiKey = m.cloudApiKey.trim();
                    await writeMineruConfig(cfg);
                    out.mineru = 'saved';
                }
                if (body.embed) {
                    const e = body.embed;
                    if (e.clear === true) {
                        const { clearEmbedConfig } = await import('../vendor/paper-reader/dist/embed-config.js');
                        await clearEmbedConfig();
                        out.embed = 'cleared';
                    } else {
                        const prev = (await readEmbedConfig()) || {};
                        const next = { ...prev };
                        // 与翻译端点一致：字符串字段按提交值写回（允许清空），未提交或留空的密钥保持原值。
                        if (typeof e.endpoint === 'string') {
                            const v = e.endpoint.trim();
                            if (v) next.baseUrl = v; else delete next.baseUrl;
                        }
                        if (typeof e.model === 'string') {
                            const v = e.model.trim();
                            if (v) next.model = v; else delete next.model;
                        }
                        if (typeof e.apiKey === 'string' && e.apiKey.trim()) next.apiKey = e.apiKey.trim();
                        if (Object.keys(next).length) await writeEmbedConfig(next);
                        else {
                            const { clearEmbedConfig } = await import('../vendor/paper-reader/dist/embed-config.js');
                            await clearEmbedConfig();
                        }
                        out.embed = 'saved';
                    }
                }
                json(res, 200, { ok: true, ...out });
                return;
            }
        }
        catch (err) {
            json(res, 400, { error: err?.message ?? String(err) });
            return;
        }
    }
    if (method === 'GET' && p === '/api/reader-url') {
      const topic = url.searchParams.get('topic') || '';
      const name = url.searchParams.get('name') || '';
      const port = (req.socket && req.socket.localPort) || 0;
      const qs = new URLSearchParams({ topic, name }).toString();
      const host = readerHost(req, port);
      json(res, 200, { url: 'http://' + host + '/paper-reader/?' + qs });
      return;
    }

    if (method === 'GET' && p === '/api/debug/presets') {
      try { json(res, 200, await presetDiagnostics()) } catch (err) { json(res, 500, { error: err && err.message }) }
      return
    }
    if (method === 'GET' && p === '/api/search') {
      const root = resolveLibraryRoot(config);
      if (!root) {
        json(res, 400, { error: '还没有纳入文献库' });
        return;
      }
      try {
        json(res, 200, searchLibrary(root, {
          q: url.searchParams.get('q') || '',
          topic: url.searchParams.get('topic') || undefined,
          limit: url.searchParams.get('limit') || 20,
          refresh: url.searchParams.get('refresh') === '1',
        }));
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }
    if (method === 'GET' && p === '/api/fulltext/status') {
      const root = requireRoot(res);
      if (!root) return;
      json(res, 200, { ...fulltextStatus(root), glossary: glossaryInfo(root), glossaryJob });
      return;
    }
    if (method === 'POST' && p === '/api/glossary/build') {
      const root = requireRoot(res);
      if (!root) return;
      const body = (await readBody(req).catch(() => ({}))) || {};
      const job = runGlossaryJob(ctx, root, { force: body.force === true });
      json(res, 200, { started: job.running === true, ...job, glossary: glossaryInfo(root) });
      return;
    }
    if (method === 'POST' && p === '/api/fulltext/build') {
      const root = requireRoot(res);
      if (!root) return;
      if (isFulltextBuilding(root)) {
        json(res, 200, { started: false, ...fulltextStatus(root) });
        return;
      }
      const body = (await readBody(req).catch(() => ({}))) || {};
      buildFulltextIndex(root, { force: body.force === true })
        .then((st) => {
          appendClientLog('info', 'fulltext build: ' + JSON.stringify({ docs: st.docs, failed: st.failedCount, took_ms: st.took_ms }));
          // 首次建好全文索引后自动生成术语表（或增量补齐）
          autoGlossary(ctx, root, { force: body.force === true });
        })
        .catch((err) => appendClientLog('error', 'fulltext build failed: ' + errText(err)));
      json(res, 200, { started: true, ...fulltextStatus(root), building: true });
      return;
    }
    if (method === 'POST' && p === '/api/fulltext/reindex-one') {
      const root = requireRoot(res);
      if (!root) return;
      const body = (await readBody(req).catch(() => ({}))) || {};
      const topic = String(body.topic || '').trim();
      const name = String(body.name || '').trim();
      if (!topic || !name || /[\\/]/.test(topic) || /[\\/]/.test(name) || !/\.pdf$/i.test(name)) {
        json(res, 400, { error: '需要指定一篇文献（topic + name）' });
        return;
      }
      if (!existsSync(join(root, topic, name))) {
        json(res, 404, { error: '这篇文献不在库里了' });
        return;
      }
      if (isFulltextBuilding(root)) {
        json(res, 409, { started: false, error: '索引正在建立，稍后再试', ...fulltextStatus(root) });
        return;
      }
      const stem = name.replace(/\.pdf$/i, '');
      buildFulltextIndex(root, { onlyKeys: new Set([docKey(topic, stem)]) })
        .then((st) => {
          appendClientLog('info', 'fulltext reindex one: ' + JSON.stringify({ topic, name, docs: st.docs, failed: st.failedCount, took_ms: st.took_ms }));
          autoGlossary(ctx, root, { force: false });
        })
        .catch((err) => appendClientLog('error', 'fulltext reindex one failed: ' + errText(err)));
      json(res, 200, { started: true, ...fulltextStatus(root), building: true });
      return;
    }
    if (method === 'POST' && p === '/api/jobs/pause') {
      const root = requireRoot(res);
      if (!root) return;
      const body = (await readBody(req).catch(() => ({}))) || {};
      const id = String(body.id || '');
      const paused = body.paused === true || body.paused === 'true';
      if (id === 'fulltext') {
        if (!isFulltextBuilding(root)) { json(res, 409, { error: '当前没有在跑的全文索引任务' }); return; }
        const now = setFulltextPaused(root, paused);
        json(res, 200, { ok: true, id, paused: now === true, job: fulltextStatus(root) });
        return;
      }
      if (id === 'meta') {
        if (!backfillJob.running) { json(res, 409, { error: '当前没有在跑的元数据任务' }); return; }
        backfillJob.paused = paused;
        json(res, 200, { ok: true, id, paused: backfillJob.paused, job: backfillJob });
        return;
      }
      json(res, 400, { error: '这个任务不支持暂停' });
      return;
    }
    if (method === 'GET' && p === '/api/search/fulltext') {
      const root = requireRoot(res);
      if (!root) return;
      if (readPlatformState().index === false) {
        json(res, 200, { built: false, disabled: true, total: 0, items: [], query: url.searchParams.get('q') || '' });
        return;
      }
      try {
        json(res, 200, searchFulltext(root, {
          q: url.searchParams.get('q') || '',
          topic: url.searchParams.get('topic') || undefined,
          limit: url.searchParams.get('limit') || 10,
        }));
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }
    if (method === 'GET' && p === '/api/state') {
      const root = resolveLibraryRoot(config);
      const inbox = root ? listInbox(root) : [];
      let zoteroPending = null;
      if (root) {
        try {
          zoteroPending = unlinkedPapers(root).length;
        } catch {
          zoteroPending = null;
        }
      }
      // 打开文献库页面时顺手补一次（10 分钟内跑过就不重复）
      if (root && zoteroPending > 0 && !autoSync.running) {
        const last = autoSync.lastAt ? Date.parse(autoSync.lastAt) : 0;
        if (Date.now() - last > 10 * 60 * 1000) runAutoSync(root).catch(() => {});
      }
      let imaPendingCount = null;
      if (root) {
        try {
          imaPendingCount = imaPending(root).length;
        } catch {
          imaPendingCount = null;
        }
      }
      json(res, 200, { ...describe(root), inboxPath: root ? inboxDir(root) : null, inbox, zoteroPending, zoteroAuto: autoSync, imaPending: imaPendingCount, imaJob, imaAuto: imaSettings(), configPath: localConfigPath(), jobs: jobsBrief(root, { autoSync, zoteroJob, imaJob }) });
      return;
    }

    if (method === 'POST' && p === '/api/preflight') {
      const body = await readBody(req);
      json(res, 200, { report: preflight(body.path) });
      return;
    }

    if (method === 'POST' && p === '/api/adopt') {
      const body = await readBody(req);
      const target = typeof body.path === 'string' ? normalize(body.path.trim().replace(/^"|"$/g, '')) : '';
      const report = preflight(target);
      if (!report.exists || !report.isDir) {
        json(res, 400, { error: '目录不存在或不是文件夹', report });
        return;
      }
      if (!report.writable) {
        json(res, 400, { error: '没有写入权限', report });
        return;
      }
      if (!report.looksLikeLibrary && body.force !== true) {
        json(res, 409, { error: '这个目录里没有找到 PDF 文献，可以确认后仍然纳入', report });
        return;
      }
      writeLocalConfig({ libraryRoot: target, adoptedAt: new Date().toISOString() });
      try {
        ensureInbox(target);
        const pf = syncInboxDir(target);
        if (pf.updated) appendClientLog('info', 'paper-fetch inbox_dir → ' + pf.to);
      } catch (err) {
        appendClientLog('warn', 'paper-fetch sync failed: ' + String(err?.message || err));
      }
      json(res, 200, describe(target));
      return;
    }

    if (method === 'POST' && p === '/api/settings/inbox') {
      const root = requireRoot(res);
      if (!root) return;
      const previous = readLocalConfig();
      const body = await readBody(req);
      const raw = typeof body.path === 'string' ? body.path.trim().replace(/^"|"$/g, '') : '';
      if (!raw) {
        writeLocalConfig({ inboxDir: undefined, inboxLibraryRoot: undefined });
      } else {
        const target = isAbsolute(raw) ? resolve(raw) : resolve(root, raw);
        if (target.toLowerCase() === resolve(root).toLowerCase()) {
          json(res, 400, { error: '收件箱不能与文献库根目录相同' });
          return;
        }
        writeLocalConfig({ inboxDir: target, inboxLibraryRoot: root });
      }
      try {
        ensureInbox(root);
        const pf = syncInboxDir(root);
        if (pf.updated) appendClientLog('info', 'paper-fetch inbox_dir → ' + pf.to);
        json(res, 200, { ok: true, inboxPath: inboxDir(root) });
      } catch (err) {
        writeLocalConfig({ inboxDir: previous.inboxDir, inboxLibraryRoot: previous.inboxLibraryRoot });
        json(res, 400, { error: '无法创建收件箱：' + errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/taxonomy') {
      const body = await readBody(req);
      const root = resolveLibraryRoot(config);
      if (!root) {
        json(res, 400, { error: '还没有纳入文献库' });
        return;
      }
      const cfg = readTaxonomyConfig(root);
      if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
      if (Array.isArray(body.categories)) {
        const cats = body.categories
          .filter((c) => c && typeof c === 'object' && typeof c.name === 'string' && c.name.trim())
          .map((c) => ({
            name: c.name.trim(),
            topics: (Array.isArray(c.topics) ? c.topics : []).filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()),
          }));
        if (cats.length) cfg.categories = cats;
      }
      if (body.topicKeywords && typeof body.topicKeywords === 'object') {
        for (const [topic, list] of Object.entries(body.topicKeywords)) {
          if (Array.isArray(list)) cfg.topicKeywords[topic] = list.map((w) => String(w).trim()).filter(Boolean);
        }
      }
      if (body.topics && typeof body.topics === 'object') {
        // legacy shape: { topic: category }
        const map = {};
        for (const [topic, category] of Object.entries(body.topics)) {
          if (typeof topic === 'string' && typeof category === 'string' && category.trim()) map[topic] = category.trim();
        }
        if (Object.keys(map).length) writeTaxonomy(root, map);
      }
      writeTaxonomyConfig(root, cfg);
      json(res, 200, describe(root));
      return;
    }

    if (method === 'POST' && p === '/api/taxonomy/suggest') {
      try {
        const root = requireRoot(res);
        if (root === null) return;
        json(res, 200, { ok: true, suggestions: suggestKeywords(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/topic/rename') {
      const body = await readBody(req);
      const root = resolveLibraryRoot(config);
      if (!root) {
        json(res, 400, { error: '还没有纳入文献库' });
        return;
      }
      try {
        renameTopic(root, body.from, body.to);
        json(res, 200, describe(root));
      } catch (e) {
        json(res, 400, { error: String(e.message || e), code: e.code ?? null });
      }
      return;
    }

    if (method === 'POST' && p === '/api/log') {
      const body = await readBody(req);
      appendClientLog(body.level ?? 'info', body.msg ?? '');
      json(res, 200, { ok: true });
      return;
    }

    if (method === 'POST' && p === '/api/forget') {
      writeLocalConfig({ libraryRoot: null });
      json(res, 200, { libraryRoot: null, status: 'unset' });
      return;
    }



    if (method === 'POST' && p === '/api/inbox/upload') {
      const root = requireRoot(res);
      if (!root) return;
      const raw = url.searchParams.get('name') || '';
      const name = basename(String(raw).replace(/\\/g, '/')).replace(/[\u0000-\u001f]/g, '');
      if (!name || name.startsWith('.') || !/\.(pdf|docx?|pptx?)$/i.test(name)) {
        json(res, 400, { error: '只接受 pdf / doc / docx / ppt / pptx' });
        return;
      }
      const dir = ensureInbox(root);
      const tmp = join(dir, '.upload-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
      try {
        const size = await readRawTo(req, tmp);
        const sha = await sha256File(tmp);
        const key = String(sha || "").toLowerCase();
        const lib = await indexHashes(root);
        if (key && lib.has(key)) {
          unlinkSync(tmp);
          const hit = lib.get(key);
          appendClientLog('info', 'inbox upload duplicate(library) ' + name + ' = ' + hit.topic + '/' + hit.name);
          json(res, 200, { ok: true, duplicate: true, inLibrary: true, of: hit.name, topic: hit.topic, size });
          return;
        }
        const ib = await inboxHashes(root);
        if (key && ib.has(key)) {
          unlinkSync(tmp);
          const hit = ib.get(key);
          appendClientLog('info', 'inbox upload duplicate(inbox) ' + name + ' = ' + hit);
          json(res, 200, { ok: true, duplicate: true, inLibrary: false, of: hit, size });
          return;
        }
        let target = join(dir, name);
        if (existsSync(target)) {
          const dot = name.lastIndexOf('.');
          const stem = dot > 0 ? name.slice(0, dot) : name;
          const ext = dot > 0 ? name.slice(dot) : '';
          target = join(dir, stem + '-' + Date.now() + ext);
        }
        renameSync(tmp, target);
        json(res, 200, { ok: true, name: basename(target), size });
      } catch (err) {
        try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
        const tooLarge = err && err.code === 'too-large';
        json(res, tooLarge ? 413 : 500, { error: tooLarge ? '文件超过 512 MB' : '写入失败：' + String(err && err.message || err) });
      }
      return;
    }
    if (method === 'GET' && p === '/api/inbox') {
      const root = requireRoot(res);
      if (!root) return;
      json(res, 200, { items: listInbox(root), dir: inboxDir(root) });
      return;
    }

    if (method === 'POST' && p === '/api/inbox/open') {
      const root = requireRoot(res);
      if (!root) return;
      ensureInbox(root);
      json(res, 200, { ok: true, dir: inboxDir(root) });
      return;
    }

    if (method === 'POST' && p === '/api/inbox/plan') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      json(res, 200, { rows: await planRegister(root, items) });
      return;
    }

    if (method === 'POST' && p === '/api/inbox/register') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const items = Array.isArray(body.items) ? body.items : [];
      const rows = Array.isArray(body.rows) ? body.rows : null;
      if (!items.length && !rows?.length) {
        json(res, 400, { error: '没有选择要入库的文件' });
        return;
      }
      const syncOpts = { sync: body.sync !== false };
      const results = rows ? await applyPlan(root, rows, syncOpts) : await applyRegister(root, items, syncOpts);
      let imaQueued = 0;
      if (imaSettings().enabled) {
        const fresh = results
          .filter((r) => r && r.action === 'registered' && r.fileName)
          .map((r) => ({ topic: r.topic, name: r.fileName, title: r.title, no: r.no }));
        imaQueued = queueIma(root, fresh);
      }
      await autoCite(root);
      await autoObsidian(root, 'write', results.filter((r) => r && r.action === 'registered' && r.fileName).map((r) => ({ topic: r.topic, name: r.fileName })));
      refreshFulltextIfBuilt(root);
      autoGlossary(ctx, root, {});
      json(res, 200, { results, imaQueued, ...describe(root) });
      return;
    }

    if (method === 'POST' && p === '/api/inbox/delete') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const removed = deleteInbox(root, Array.isArray(body.names) ? body.names : []);
      json(res, 200, { removed, ...describe(root) });
      return;
    }

    if (method === 'POST' && p === '/api/inbox/ignore') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const done = ignoreInbox(root, Array.isArray(body.names) ? body.names : []);
      json(res, 200, { ignored: done, ...describe(root) });
      return;
    }


    // ── 单篇文献操作（右键菜单）：查看状态 / 手动同步 / 删除 / 移动 ───────────
    if (method === 'POST' && p === '/api/paper/open-external') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const topic = String(body.topic || '');
      const name = String(body.name || '');
      if (!topic || !name) {
        json(res, 400, { error: '缺少 topic / name' });
        return;
      }
      try {
        const file = resolvePaperFile(root, topic, name);
        if (!file) {
          json(res, 404, { error: '找不到这篇文献' });
          return;
        }
        const full = join(root, topic, file);
        openExternal(full);
        json(res, 200, { ok: true, path: full });
      } catch (err) {
        json(res, 500, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/paper/open-folder') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const topic = String(body.topic || '');
      const name = String(body.name || '');
      if (!topic || !name) {
        json(res, 400, { error: '缺少 topic / name' });
        return;
      }
      try {
        const file = resolvePaperFile(root, topic, name);
        if (!file) {
          json(res, 404, { error: '找不到这篇文献' });
          return;
        }
        const full = join(root, topic, file);
        showInFolder(full);
        json(res, 200, { ok: true, path: full, dir: join(root, topic) });
      } catch (err) {
        json(res, 500, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/paper/rename') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const topic = String(body.topic || '');
      const name = String(body.name || '');
      try {
        const result = renamePaperToTitle(root, topic, name);
        json(res, result.ok ? 200 : 400, result);
      } catch (err) {
        json(res, 400, { ok: false, error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/open-folder') {
      const root = requireRoot(res);
      if (!root) return;
      if (!existsSync(root)) {
        json(res, 404, { error: '文献库目录不存在' });
        return;
      }
      openExternal(root);
      json(res, 200, { ok: true, path: root });
      return;
    }

  // ── 论文对话：会话 id 确定性 dpr-<base64url(topic/name)>[-n]，与伴读（vendored）的
  // sessionPrefixFor 完全一致 —— 划词提问走的也是这套 id，两边必须同库同会话，不能各用前缀 ──
  const sessionPrefixFor = (topic, name) => 'dpr-' + Buffer.from(topic + '/' + name, 'utf8').toString('base64url');
  const sessionN = (sid, prefix) => {
    if (sid === prefix) return 1;
    const n = Number(sid.slice(prefix.length + 1));
    return Number.isFinite(n) ? n : 0;
  };
  const listSessions = async () => {
    const sc = ctx.sessionController;
    if (!sc || typeof sc.list !== 'function') return null;
    try {
      const all = await sc.list({}, AbortSignal.timeout(15000));
      return Array.isArray(all && all.items) ? all.items : [];
    } catch {
      return null;
    }
  };
  const ensureLibraryWorkspace = async (root) => {
    const cfg = readLocalConfig();
    const cached = cfg.workspaceId;
    const wc = ctx.workspaceController;
    if (!wc || typeof wc.create !== 'function') return cached || undefined;
    // 缓存只在「同一路径」时复用：用户换库目录后必须按新路径重建，绝不写死旧路径
    if (cached && cfg.workspacePath && cfg.workspacePath === root) return cached;
    try {
      const out = await wc.create({ path: root });
      const id = (out && out.workspace && (out.workspace.workspaceId || out.workspace.id)) || (out && (out.workspaceId || out.id));
      if (id) writeLocalConfig({ workspaceId: id, workspacePath: root });
      appendClientLog('info', 'workspace ensure path=' + root + ' id=' + String(id || 'none'));
      return id || cached || undefined;
    } catch (err) {
      appendClientLog('error', 'workspace create failed path=' + root + ': ' + (err && err.message));
      return cached || undefined;
    }
  };
  const sessionPreset = () => {
    const v = readLocalConfig().sessionPreset;
    return typeof v === 'string' && v.trim() ? v.trim() : 'paper-reader';
  };
  const presetDiagnostics = async () => {
    const out = { wanted: sessionPreset(), known: null, error: null };
    try {
      const reg = ctx.get ? ctx.get('agentPresets') : undefined;
      if (reg && typeof reg.list === 'function') {
        const list = await reg.list();
        out.known = (list || []).map((p) => p && (p.id || p.name)).filter(Boolean);
      }
    } catch (err) { out.error = err && err.message; }
    return out;
  };
  const applyPreset = async (sessionId, created) => {
    const wanted = sessionPreset();
    if (created && created.agentPreset === wanted) return wanted;
    try {
      const reg = ctx.get ? ctx.get('agentPresets') : undefined;
      const sc2 = ctx.sessionController;
      if (!reg || typeof reg.select !== 'function' || !sc2 || typeof sc2.resolveAgent !== 'function') return null;
      const resolved = await sc2.resolveAgent(sessionId);
      const agent = resolved && resolved.agent;
      if (!agent) return null;
      const applied = await reg.select(agent, wanted);
      appendClientLog('info', 'preset select applied=' + applied + ' wanted=' + wanted);
      return applied;
    } catch (err) {
      appendClientLog('error', 'preset select failed wanted=' + wanted + ': ' + (err && err.message));
      return null;
    }
  };
  const createPaperSession = async (root, sessionId) => {
    const sc = ctx.sessionController;
    if (!sc || typeof sc.create !== 'function') throw new Error('当前 profile 没有 sessionController，无法创建会话');
    const workspaceId = await ensureLibraryWorkspace(root);
    if (workspaceId) {
      try {
        const created = await sc.create({ sessionId, workspaceId, agentPreset: sessionPreset() });
        appendClientLog('info', 'session create(ws) wanted=' + sessionPreset() + ' got=' + JSON.stringify(created));
        const preset = created && created.agentPreset ? created.agentPreset : await applyPreset(sessionId, created);
        return { sessionId, workspaceId, preset };
      } catch { /* 工作区挂载失败则回退 cwd */ }
    }
    const created2 = await sc.create({ sessionId, cwd: root, agentPreset: sessionPreset() });
    appendClientLog('info', 'session create(cwd) wanted=' + sessionPreset() + ' got=' + JSON.stringify(created2));
    const preset2 = created2 && created2.agentPreset ? created2.agentPreset : await applyPreset(sessionId, created2);
    return { sessionId, preset: preset2 };
  };
  setTimeout(() => {
    const t = setTimeout(() => appendClientLog('warn', 'presets: timed out'), 4000);
    presetDiagnostics().then((d) => { clearTimeout(t); appendClientLog('info', 'presets ' + JSON.stringify(d)) }).catch((e) => { clearTimeout(t); appendClientLog('error', 'presets failed: ' + (e && e.message)) });
  }, 2500);
  const paperSessionState = async (root, topic, name) => {
    const prefix = sessionPrefixFor(topic, name);
    const items = await listSessions();
    const mine = (items || [])
      .filter((s) => s && typeof s.sessionId === 'string' && (s.sessionId === prefix || s.sessionId.startsWith(prefix + '-')))
      .map((s) => ({ sessionId: s.sessionId, n: sessionN(s.sessionId, prefix), blank: !!s.blank, running: !!s.running, updatedAt: s.updatedAt || null }))
      .sort((a, b) => a.n - b.n);
    return { prefix, sessions: mine, workspaceId: readLocalConfig().workspaceId || null, listable: items !== null };
  };

    if (p === '/api/paper/session' && (method === 'GET' || method === 'POST')) {
      const root = requireRoot(res);
      if (!root) return;
      try {
        if (method === 'GET') {
          const q = url.searchParams;
          const topic = q.get('topic') || '';
          const name = q.get('name') || '';
          if (!topic || !name) {
            json(res, 400, { error: '缺少 topic / name' });
            return;
          }
          json(res, 200, await paperSessionState(root, topic, name));
          return;
        }
        const body = await readBody(req);
        const topic = String(body.topic || '');
        const name = String(body.name || '');
        const fresh = !!body.fresh;
        if (!topic || !name) {
          json(res, 400, { error: '缺少 topic / name' });
          return;
        }
        const state = await paperSessionState(root, topic, name);
        if (!state.listable) {
          json(res, 503, { error: '当前 profile 没有 sessionController，无法管理会话' });
          return;
        }
        if (!fresh) {
          const live = state.sessions.filter((s) => !s.blank);
          if (live.length) {
            const pick = live[live.length - 1];
            json(res, 200, { ok: true, sessionId: pick.sessionId, n: pick.n, reused: true, ...state });
            return;
          }
        }
        const blank = state.sessions.find((s) => s.blank && !s.running);
        if (blank) {
          const preset = await applyPreset(blank.sessionId, null);
          appendClientLog('info', 'session reuse-blank n=' + blank.n + ' preset=' + preset + ' wanted=' + sessionPreset());
          json(res, 200, { ok: true, sessionId: blank.sessionId, n: blank.n, reused: true, blank: true, preset, ...state });
          return;
        }
        const n = state.sessions.length ? state.sessions[state.sessions.length - 1].n + 1 : 1;
        const sessionId = state.prefix + '-' + n;
        await createPaperSession(root, sessionId);
        json(res, 200, { ok: true, sessionId, n, reused: false, created: true, ...(await paperSessionState(root, topic, name)) });
      } catch (err) {
        appendClientLog('error', 'paper/session failed: ' + (err && err.message));
        json(res, 500, { error: errText(err) });
      }
      return;
    }
    if (method === 'GET' && p === '/api/paper') {
      const root = requireRoot(res);
      if (!root) return;
      const topic = url.searchParams.get('topic') || '';
      const name = url.searchParams.get('name') || '';
      const info = paperInfo(root, topic, name);
      if (!info) {
        json(res, 404, { error: '找不到这篇文献' });
        return;
      }
      json(res, 200, { paper: info, topics: topicNames(root) });
      return;
    }

    if (method === 'POST' && p === '/api/paper/upload') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const target = ['zotero', 'ima', 'both'].includes(body.target) ? body.target : 'both';
      const r = await manualUpload(root, String(body.topic || ''), String(body.name || ''), target);
      if (!r.ok) {
        json(res, 400, { error: r.error });
        return;
      }
      json(res, 200, { ...r, ...describe(root) });
      return;
    }

    // 让"需要你看一眼"有出口：skip 以后不再出现，retry 重新排队，create 强制建条目
    if (method === 'POST' && p === '/api/paper/decide') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req).catch(() => ({}));
      if (!body.topic || !body.name || !body.decision) {
        json(res, 400, { error: '缺少 topic / name / decision' });
        return;
      }
      try {
        const r = await decidePaper(root, String(body.topic), String(body.name), body.platform, String(body.decision));
        await autoCite(root);
        if (r.ok) { await autoObsidian(root, 'write', [{ topic: String(body.topic), name: String(body.name) }]); refreshFulltextIfBuilt(root); }
        if (!r.ok) {
          json(res, 400, { error: r.error || '操作失败' });
          return;
        }
        json(res, 200, { ok: true, ...describe(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/paper/delete') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const r = deletePaper(root, String(body.topic || ''), String(body.name || ''));
      await autoCite(root);
      if (r.ok) { await autoObsidian(root, 'remove', [{ topic: r.topic || String(body.topic || ''), name: String(body.name || '') }]); refreshFulltextIfBuilt(root); }
      if (!r.ok) {
        json(res, 400, { error: r.error });
        return;
      }
      json(res, 200, { ...r, ...describe(root) });
      return;
    }

    if (method === 'POST' && p === '/api/paper/move') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const r = movePaper(root, String(body.topic || ''), String(body.name || ''), String(body.to || ''));
      await autoCite(root);
      if (r.ok) { await autoObsidian(root, 'write', [{ topic: String(body.to || ''), name: String(body.name || '') }]); refreshFulltextIfBuilt(root); }
      if (!r.ok) {
        json(res, 400, { error: r.error });
        return;
      }
      json(res, 200, { ...r, ...describe(root) });
      return;
    }

    // 孤立 meta（文件没了、meta 还在）：给用户一个显式清理动作
    if (method === 'POST' && p === '/api/library/clean-orphans') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        json(res, 200, { ok: true, ...cleanOrphanMetas(root), ...describe(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    // 引导式建库：探测 → 出方案（后台）→ 确认后移动 → 撤销
    if (method === 'GET' && p === '/api/organize/state') {
      const root = resolveLibraryRoot(config);
      json(res, 200, { ok: true, ...organizeBrief(root), job: organizeJob, planPath: root ? organizePlanPath(root) : null });
      return;
    }
    if (method === 'POST' && p === '/api/organize/probe') {
      const body = await readBody(req);
      const target = String(body.path || '').trim();
      if (!target) { json(res, 400, { error: '缺少 path' }); return; }
      try {
        const layout = detectLayout(target);
        json(res, 200, { ok: true, ...layout, flatSamples: layout.flatPdfs.slice(0, 8) });
      } catch (err) {
        json(res, 400, { error: err && err.message ? err.message : String(err) });
      }
      return;
    }
    if (method === 'POST' && p === '/api/organize/propose') {
      const body = await readBody(req);
      const root = resolveLibraryRoot(config);
      if (!root) { json(res, 400, { error: '还没有纳入文献库' }); return; }
      if (organizeJob.running) { json(res, 409, { error: '上一批还在跑' }); return; }
      // 不阻塞 HTTP 响应：马上返回 job，让前端轮询 /api/organize/job 显示阶段与进度。
      const pending = runOrganizeJob(ctx, root, { mode: body.mode === 'library' ? 'library' : 'flat' });
      pending.catch((err) => appendClientLog('error', 'organize job failed: ' + errText(err)));
      json(res, 200, { ok: true, started: true, job: organizeJob });
      return;
    }
    if (method === 'GET' && p === '/api/organize/job') {
      const root = resolveLibraryRoot(config);
      json(res, 200, { ok: true, job: organizeJob, ...organizeBrief(root) });
      return;
    }
    if (method === 'GET' && p === '/api/organize/plan') {
      const root = resolveLibraryRoot(config);
      if (!root) { json(res, 400, { error: '还没有纳入文献库' }); return; }
      const plan = readPlan(root);
      json(res, 200, { ok: true, plan });
      return;
    }
    if (method === 'POST' && p === '/api/organize/apply') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      try {
        const result = applyOrganizePlan(root, { groups: Array.isArray(body.groups) ? body.groups : null });
        json(res, result.ok ? 200 : 400, { ...result, ...describe(root) });
      } catch (err) {
        json(res, 400, { error: err && err.message ? err.message : String(err) });
      }
      return;
    }
    if (method === 'POST' && p === '/api/organize/undo') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const result = undoPlan(root);
        json(res, result.ok ? 200 : 400, { ...result, ...describe(root) });
      } catch (err) {
        json(res, 400, { error: err && err.message ? err.message : String(err) });
      }
      return;
    }
    if (method === 'POST' && p === '/api/organize/unfiled') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const layout = detectLayout(root);
        if (!layout.flatPdfs.length) {
          json(res, 200, { ok: true, moved: 0, ...describe(root) });
          return;
        }
        const plan = {
          version: 1,
          mode: 'flat',
          created_at: new Date().toISOString(),
          groups: [{ id: 'all', name: UNFILED_TOPIC, keywords: [] }],
          items: layout.flatPdfs.map((n) => ({ name: n, title: n.replace(/\.pdf$/i, ''), from: 'flat', group: 'all', suggest: UNFILED_TOPIC })),
        };
        const result = applyOrganizePlan(root, { plan });
        json(res, 200, { ...result, ...describe(root) });
      } catch (err) {
        json(res, 400, { error: err && err.message ? err.message : String(err) });
      }
      return;
    }
    if (method === 'POST' && p === '/api/organize/onboarded') {
      const root = resolveLibraryRoot(config);
      if (!root) { json(res, 400, { error: '还没有纳入文献库' }); return; }
      const body = await readBody(req);
      markOnboarded(root, body.value !== false);
      json(res, 200, { ok: true, ...organizeBrief(root) });
      return;
    }
    if (method === 'POST' && p === '/api/organize/discard') {
      const root = requireRoot(res);
      if (!root) return;
      json(res, 200, { ok: true, ...discardPlan(root), ...organizeBrief(root) });
      return;
    }

    // 元数据补齐：Zotero 优先 → 本地 PDF 抽 DOI → Crossref 标题检索
    if (method === 'GET' && p === '/api/library/meta-plan') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const refresh = url.searchParams.get('refresh') === '1';
        const plan = await backfillPlan(root, { refresh });
        json(res, 200, { ok: true, ...plan });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    // 总览「元数据」卡片点「查看」：缺基础记录 / 待补齐逐篇清单（只读）
    if (method === 'GET' && p === '/api/library/meta-issues') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const refresh = url.searchParams.get('refresh') === '1';
        const [scan, plan] = await Promise.all([scanLibrary(root), backfillPlan(root, { refresh })]);
        const missing = [];
        for (const t of (scan.topics || [])) {
          for (const paper of (t.papers || [])) {
            if (paper.hasMeta) continue;
            missing.push({ topic: t.name, name: paper.name, no: paper.no, title: paper.title || paper.stem || paper.name });
          }
        }
        const groups = [];
        if (missing.length) {
          groups.push({
            key: 'missing',
            label: '还没建基础记录',
            hint: '点「建立 / 一键补齐」会先给这些 PDF 建最小记录，再补作者、年份等字段',
            count: missing.length,
            items: missing.slice(0, 200),
          });
        }
        for (const g of (plan.groups || [])) {
          const items = g.items || [];
          if (!items.length) continue;
          groups.push({ ...g, count: items.length, items: items.slice(0, 200) });
        }
        const skippedItems = (plan.skipped || []).map((it) => ({
          topic: it.topic || '',
          name: it.name || '',
          no: it.no || '',
          title: it.title || it.name || '',
        }));
        const skipped = skippedItems.length;
        const okCount = Math.max(0, (scan.total || 0) - missing.length - (plan.total || 0) - skipped);
        json(res, 200, {
          ok: true,
          total: scan.total || 0,
          counts: { ok: okCount, missing: missing.length, incomplete: plan.total || 0, skipped },
          groups,
          skipped: skippedItems,
          checkedAt: new Date().toISOString(),
        });
      } catch (err) {
        json(res, 400, { ok: false, error: errText(err) });
      }
      return;
    }

    // 总览「全文索引」卡片点「查看」：未收录（失败原因）/ 未建逐篇清单（只读）
    if (method === 'GET' && p === '/api/fulltext/issues') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const scan = scanLibrary(root);
        const docs = fulltextDocStates(root);
        const st = fulltextStatus(root);
        const failed = [];
        const todo = [];
        let indexed = 0;
        for (const t of (scan.topics || [])) {
          for (const paper of (t.papers || [])) {
            const doc = docs.get(t.name + '/' + paper.stem);
            if (doc && doc.indexed) { indexed += 1; continue; }
            const item = { topic: t.name, name: paper.name, stem: paper.stem, no: paper.no, title: paper.title || paper.stem || paper.name };
            if (doc && doc.failed) failed.push({ ...item, reason: indexReasonText(doc.reason) });
            else todo.push(item);
          }
        }
        const groups = [];
        const lightOn = isLightEnabled();
        if (failed.length) {
          groups.push({
            key: 'failed',
            label: '未收录',
            hint: lightOn
              ? '这些 PDF 还是没抽出文字：轻量解析已开启，补齐索引时会自动重试；仍失败可看下面的原因'
              : '这些 PDF 没能抽出文字：可在「扫描件解析」里选择「MinerU 轻量解析（免 Token）」后再补齐索引；或在阅读器里用 MinerU 精准解析一次',
            count: failed.length, items: failed.slice(0, 200),
          });
        }
        if (todo.length) {
          groups.push({
            key: st.building ? 'building' : 'todo',
            label: st.building ? '等待收录' : '还没建索引',
            hint: st.building ? '索引正在建立中，完成后这里会自动刷新' : '点「建立索引 / 补齐索引」开始建，只收录新增加的 PDF',
            count: todo.length,
            items: todo.slice(0, 200),
          });
        }
        json(res, 200, {
          ok: true,
          total: scan.total || 0,
          built: !!st.built,
          building: !!st.building,
          paused: !!st.paused,
          done: st.done || 0,
          docs: st.docs || 0,
          chars: st.chars || 0,
          indexed,
          failed: failed.length,
          todo: todo.length,
          lightEnabled: lightOn,
          light: st.light || null,
          mode: st.mode || null,
          progress: st.building ? { done: st.done || 0, total: st.total || 0 } : null,
          groups,
          checkedAt: new Date().toISOString(),
        });
      } catch (err) {
        json(res, 400, { ok: false, error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/meta-skip') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      try {
        const r = setMetaSkip(root, body.topic, body.name, body.skip !== false);
        json(res, 200, { ok: true, ...r });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/meta-skip-group') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      try {
        const plan = await backfillPlan(root);
        const group = plan.groups.find((g) => g.key === body.group);
        if (!group) { json(res, 400, { error: '没有这一组' }); return; }
        let n = 0;
        for (const it of group.items) {
          try { setMetaSkip(root, it.topic, it.name, true); n += 1; } catch { /* ignore */ }
        }
        json(res, 200, { ok: true, skipped: n, ...(await backfillPlan(root)) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/meta-fields') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      try {
        const r = await applyFields(root, body.topic, body.name, body.fields || body);
        json(res, 200, { ok: true, ...r, ...(await backfillPlan(root, { refresh: false })) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/meta-batch') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const action = String(body.action || '');
      const items = Array.isArray(body.items) ? body.items.filter((x) => x && x.topic && x.name) : [];
      if (!items.length) { json(res, 400, { error: '没有选中文献' }); return; }
      try {
        if (action === 'skip' || action === 'unskip') {
          let n = 0;
          for (const it of items) {
            try { setMetaSkip(root, it.topic, it.name, action === 'skip'); n += 1; } catch { /* ignore */ }
          }
          json(res, 200, { ok: true, changed: n, ...(await backfillPlan(root, { refresh: false })) });
          return;
        }
        if (action === 'ocr' || action === 'ai') {
          if (backfillJob.running) { json(res, 409, { error: '上一批还没跑完', job: backfillJob }); return; }
          if (action === 'ocr') {
            json(res, 200, { ok: true, job: runMetaOcrJob(root, items.slice(0, 50), { force: body.force === true }) });
            return;
          }
          const llm = ctx.get ? ctx.get('llm') : undefined;
          if (!llm) { json(res, 400, { error: 'Harness 的 llm 服务不可用' }); return; }
          const pick = pickModel(ctx, body);
          if (!pick) { json(res, 400, { error: '还没有选择模型' }); return; }
          json(res, 200, { ok: true, job: runAiBackfillJob(root, { ...pick, llm, only: items.map((i) => ({ topic: i.topic, name: i.name })), limit: items.length }) });
          return;
        }
        json(res, 400, { error: '不认识的动作：' + action });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/meta-ocr') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      if (backfillJob.running) { json(res, 409, { error: '上一批还没跑完', job: backfillJob }); return; }
      try {
        let items = [];
        if (body.topic && body.name) items = [{ topic: body.topic, name: body.name, title: body.title }];
        else {
          const plan = await backfillPlan(root);
          const group = plan.groups.find((g) => g.key === (body.group || 'ocr'));
          items = (group ? group.items : []).slice(0, 50);
        }
        if (!items.length) { json(res, 400, { error: '没有要解析的文献' }); return; }
        json(res, 200, { ok: true, job: runMetaOcrJob(root, items, { force: body.force === true }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/meta-ai-one') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      if (backfillJob.running) { json(res, 409, { error: '上一批还没跑完', job: backfillJob }); return; }
      const llm = ctx.get ? ctx.get('llm') : undefined;
      if (!llm) { json(res, 400, { error: 'Harness 的 llm 服务不可用' }); return; }
      try {
        let items = [];
        if (body.topic && body.name) items = [{ topic: body.topic, name: body.name, title: body.title }];
        else {
          const plan = await backfillPlan(root);
          const group = plan.groups.find((g) => g.key === (body.group || 'auto'));
          items = (group ? group.items : []).slice(0, 20);
        }
        if (!items.length) { json(res, 400, { error: '没有要补的文献' }); return; }
        const pick = pickModel(ctx, body);
        if (!pick) { json(res, 400, { error: '还没有选择模型' }); return; }
        json(res, 200, { ok: true, job: runAiBackfillJob(root, { ...pick, llm, only: items.map((i) => ({ topic: i.topic, name: i.name })), limit: items.length }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/library/meta-missing') {
      const root = requireRoot(res);
      if (!root) return;
      json(res, 200, { ok: true, items: listNeedBackfill(root) });
      return;
    }

    if (method === 'POST' && p === '/api/library/manual-meta') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const body = await readBody(req);
        const result = applyManualMeta(root, String(body.text || ''));
        await autoCite(root);
        json(res, 200, { ok: true, ...result, ...describe(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    // 引用库：当前状态与删除（切换引用库时用）
    if (method === 'GET' && p === '/api/cite/state') {
      const root = requireRoot(res);
      if (!root) return;
      json(res, 200, { ok: true, ...citeState(root) });
      return;
    }

    if (method === 'POST' && p === '/api/cite/remove') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const r = removeCiteFiles(root);
        json(res, 200, { ok: true, ...r, ...citeState(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    // 引用库：预览 / 生成 library.bib + library.ris / 下载
    if (method === 'GET' && p === '/api/storage') {
      const root = resolveLibraryRoot(config);
      if (!root) { json(res, 400, { error: '还没有纳入文献库' }); return; }
      try {
        const usage = storageUsage(root);
        json(res, 200, { ok: true, ...usage, human: formatBytes(usage.totalBytes) });
      } catch (err) {
        json(res, 500, { error: String(err?.message || err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/cleanup') {
      const root = resolveLibraryRoot(config);
      if (!root) { json(res, 400, { error: '还没有纳入文献库' }); return; }
      const body = await readBody(req);
      try {
        const patch = {};
        for (const k of ['ingestedDays', 'trashDays', 'backupMetaDays', 'backupCiteDays']) {
          if (body[k] !== undefined) patch[k] = Number(body[k]);
        }
        const retention = Object.keys(patch).length ? saveRetention(patch) : readRetention();
        const result = runCleanup(root, { dryRun: body.dryRun === true, retention });
        appendClientLog('info', 'cleanup dryRun=' + (body.dryRun === true) + ' freed=' + formatBytes(result.freed) + ' folders=' + result.removed.length);
        json(res, 200, { ...result, usage: storageUsage(root) });
      } catch (err) {
        json(res, 500, { error: String(err?.message || err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/cite/preview') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const format = url.searchParams.get('format') === 'ris' ? 'ris' : 'bibtex';
        const limit = Number(url.searchParams.get('limit') || '5');
        json(res, 200, { ok: true, format, ...previewCite(root, { format, limit }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/cite/build') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        json(res, 200, { ok: true, ...buildLibraryFiles(root), ...describe(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/cite/download') {
      const root = requireRoot(res);
      if (!root) return;
      const isRis = url.searchParams.get('format') === 'ris';
      const { bib, ris } = citePaths(root);
      try {
        const buf = readFileSync(isRis ? ris : bib);
        const name = isRis ? 'library.ris' : 'library.bib';
        res.writeHead(200, {
          'content-type': isRis ? 'application/x-research-info-systems; charset=utf-8' : 'application/x-bibtex; charset=utf-8',
          'content-disposition': `attachment; filename="${name}"; filename*=UTF-8''${name}`,
          'content-length': buf.length,
        });
        res.end(buf);
      } catch {
        json(res, 404, { error: '还没有生成引用库文件，先点「生成引用库」' });
      }
      return;
    }

    // AI 补齐：列出可选模型与推理档
    if (method === 'GET' && p === '/api/library/ai-models') {
      if (!requireRoot(res)) return;
      try {
        const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined;
        const defaults = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined;
        json(res, 200, { ok: true, ...(await aiModels(llm, defaults)) });
      } catch (err) {
        json(res, 200, { ok: false, ready: false, error: errText(err), providers: [], models: [], efforts: [] });
      }
      return;
    }

    // AI 补齐：逐篇把首页文本交给模型抽元数据
    if (method === 'POST' && p === '/api/library/ai-backfill') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const body = await readBody(req);
        if (backfillJob.running) {
          json(res, 409, { error: '上一批还没跑完', job: backfillJob });
          return;
        }
        const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined;
        if (!llm || typeof llm.stream !== 'function') {
          json(res, 400, { error: 'Harness 的 llm 服务不可用' });
          return;
        }
        const pick = pickModel(ctx, body);
        if (!pick) {
          json(res, 400, { error: '还没有选择模型' });
          return;
        }
        const limit = Math.max(1, Math.min(500, Number(body.limit) || 200));
        json(res, 200, { ok: true, job: runAiBackfillJob(root, { llm, ...pick, limit }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/backfill') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const body = await readBody(req);
        const stage = ['zotero', 'pdf', 'crossref', 'all'].includes(body.stage) ? body.stage : 'zotero';
        if (backfillJob.running) {
          json(res, 409, { error: '上一批还没跑完', job: backfillJob });
          return;
        }
        json(res, 200, { ok: true, job: runBackfillJob(root, stage) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/library/backfill-job') {
      const root = requireRoot(res);
      if (!root) return;
      json(res, 200, { ok: true, job: backfillJob, missing: backfillJob.running ? null : countNeedsMeta(root) });
      return;
    }

    // 缺 meta（PDF 在、meta 没了——例如在伴读插件里新加的 PDF）：补一份最小 meta
    if (method === 'POST' && p === '/api/library/relink-metas') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const r = relinkMetas(root);
        json(res, 200, { ok: true, ...r, ...describe(root) });
      } catch (err) {
        json(res, 400, { ok: false, error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/library/backfill-metas') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        json(res, 200, { ok: true, ...backfillMissingMetas(root), ...describe(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    // 一键建立元数据：最小 meta → 规则补齐 → 有可用模型时再用模型识别剩下的（可暂停）
    if (method === 'POST' && p === '/api/library/build-meta') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        if (backfillJob.running) {
          json(res, 409, { error: '上一批还没跑完', job: backfillJob });
          return;
        }
        let llm = null;
        try { llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined; } catch { llm = null; }
        let pick = null;
        if (llm && typeof llm.stream === 'function') {
          try { pick = await pickNamingModel(ctx, llm); } catch { pick = null; }
        }
        json(res, 200, { ok: true, job: runBuildMetaJob(root, { llm: pick ? llm : null, pick }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/settings/endnote') {
      const root = resolveLibraryRoot(config);
      json(res, 200, { ok: true, status: endnoteStatus(root) });
      return;
    }

    if (method === 'POST' && p === '/api/settings/endnote') {
      const root = resolveLibraryRoot(config);
      try {
        const body = await readBody(req);
        saveEndnoteSettings({ libraryPath: body.libraryPath, xmlPath: body.xmlPath });
        json(res, 200, { ok: true, status: endnoteStatus(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/endnote/export-ris') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const body = await readBody(req);
        const r = exportEndnoteRis(root, {
          path: typeof body.path === 'string' && body.path.trim() ? body.path : undefined,
          items: body.items,
        });
        json(res, 200, { ok: true, ...r, status: endnoteStatus(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/endnote/import-xml') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const body = await readBody(req);
        const r = importEndnoteXml(root, typeof body.xmlPath === 'string' && body.xmlPath.trim() ? body.xmlPath : undefined);
        json(res, 200, { ...r, status: endnoteStatus(root) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/endnote/search') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const q = url.searchParams.get('q') || '';
        const limit = Number(url.searchParams.get('limit')) || 50;
        json(res, 200, { ok: true, ...searchEndnote(root, q, { limit }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/settings/obsidian') {
      json(res, 200, { ok: true, ...obsidianState() });
      return;
    }

    if (method === 'POST' && p === '/api/settings/obsidian') {
      const body = await readBody(req);
      const patch = {};
      if (typeof body.vaultPath === 'string') {
        const raw = body.vaultPath.trim();
        if (!raw) {
          patch.vaultPath = '';
        } else {
          const v = resolveVault(raw);
          if (!v.ok) {
            json(res, 400, { error: v.error || '这个目录不是 Obsidian vault' });
            return;
          }
          patch.vaultPath = v.path;
        }
      }
      if (typeof body.noteDir === 'string') patch.noteDir = body.noteDir;
      if (typeof body.copyPdf === 'boolean') patch.copyPdf = body.copyPdf;
      if (typeof body.includeText === 'boolean') patch.includeText = body.includeText;
      try {
        saveObsidianSettings(patch);
      } catch (err) {
        json(res, 400, { ok: false, error: errText(err) });
        return;
      }
      json(res, 200, { ok: true, ...obsidianState() });
      return;
    }

    if (method === 'GET' && p === '/api/obsidian/vaults') {
      json(res, 200, { ok: true, installed: isObsidianInstalled(), vaults: knownVaults() });
      return;
    }

    if (method === 'POST' && p === '/api/obsidian/rebuild') {
      const root = requireRoot(res);
      if (!root) return;
      const st = obsidianState();
      if (!st.ready) {
        json(res, 400, { error: st.vault.error || '还没有配置 Obsidian vault' });
        return;
      }
      try {
        const r = await rebuildNotes(root, { vault: st.vault.path, settings: st.settings });
        json(res, 200, { ok: true, ...r, ...describe(root) });
      } catch (err) {
        json(res, 500, { ok: false, error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/obsidian/open') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      const st = obsidianState();
      if (!st.ready) {
        json(res, 400, { error: st.vault.error || '还没有配置 Obsidian vault' });
        return;
      }
      try {
        const w = await writeNote(root, String(body.topic || ''), String(body.name || ''), {
          vault: st.vault.path,
          settings: st.settings,
        });
        if (!w.ok) {
          json(res, 400, { error: w.reason === 'no-meta' ? '这篇还没有元数据' : '写笔记失败' });
          return;
        }
        const uri = deepLink(st.vault.path, st.settings, noteNameFor(String(body.name || '')));
        const opened = openExternal(uri);
        json(res, 200, { ok: true, uri, opened, note: w.note, ...(opened ? {} : { error: '当前平台不支持自动打开' }) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/discover') {
      try {
        json(res, 200, await discoverKnowledge());
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/discover/embed') {
      try {
        const body = await readBody(req);
        json(res, 200, await connectEmbedSource(String(body.id || ''), body.model));
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/platforms') {
      json(res, 200, { platforms: platformList(), platformState: readPlatformState(), enabled: enabledPlatforms() });
      return;
    }

    if (method === 'POST' && p === '/api/platforms') {
      const body = await readBody(req);
      const root = resolveLibraryRoot(config);
      if (typeof body.reference === 'string') setReferenceType(body.reference);
      if (body.knowledge && typeof body.knowledge === 'object') {
        for (const id of ['ima', 'obsidian']) {
          if (typeof body.knowledge[id] === 'boolean') setKnowledgeEnabled(id, body.knowledge[id]);
        }
      }
      if (typeof body.index === 'boolean') setIndexEnabled(body.index);
      let cite = null;
      if (root && readPlatformState().referenceType === 'bibtex') {
        cite = await refreshCiteIfNeeded(root, { force: false });
      }
      json(res, 200, { ok: true, cite, platforms: platformList(), platformState: readPlatformState(), enabled: enabledPlatforms() });
      return;
    }

    if (method === 'GET' && p === '/api/settings/zotero') {
      json(res, 200, {
        settings: zoteroSettings(),
        credentials: secretStatus(['zotero.apiKey']),
        envAvailable: {
          apiKey: Boolean(process.env.ZOTERO_API_KEY),
          userId: Boolean(process.env.ZOTERO_USER_ID),
        },
        pending: (() => {
          const root = resolveLibraryRoot(config);
          return root ? pendingPapers(root).length : 0;
        })(),
      });
      return;
    }

    if (method === 'POST' && p === '/api/settings/zotero') {
      const body = await readBody(req);
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        setSecret('zotero.apiKey', body.apiKey.trim());
      }
      if (body.clearApiKey === true) setSecret('zotero.apiKey', null);
      const saved = saveZoteroSettings({
        userId: typeof body.userId === 'string' ? body.userId.trim() : undefined,
        libraryType: body.libraryType === 'group' ? 'group' : body.libraryType === 'user' ? 'user' : undefined,
        groupId: typeof body.groupId === 'string' ? body.groupId.trim() : undefined,
        collection: typeof body.collection === 'string' ? body.collection.trim() : undefined,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        pushAttachment: typeof body.pushAttachment === 'boolean' ? body.pushAttachment : undefined,
      });
      if (typeof body.enabled === 'boolean') setReferenceType(body.enabled ? 'zotero' : 'none');
      json(res, 200, { settings: saved, credentials: secretStatus(['zotero.apiKey']), platformState: readPlatformState(), platforms: platformList() });
      return;
    }

    if (method === 'POST' && p === '/api/settings/zotero/import-env') {
      const imported = importFromEnv({ 'zotero.apiKey': 'ZOTERO_API_KEY', 'zotero.userId': 'ZOTERO_USER_ID' });
      const userId = process.env.ZOTERO_USER_ID || '';
      const settings = userId ? saveZoteroSettings({ userId: String(userId) }) : zoteroSettings();
      json(res, 200, { imported, settings, credentials: secretStatus(['zotero.apiKey']) });
      return;
    }

    if (method === 'POST' && p === '/api/zotero/test') {
      const body = await readBody(req).catch(() => ({}));
      const result = await testConnection({
        apiKey: typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined,
        userId: typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : undefined,
      });
      json(res, 200, result);
      return;
    }

    if (method === 'GET' && p === '/api/zotero/collections') {
      json(res, 200, await listCollections());
      return;
    }

    if (method === 'POST' && p === '/api/zotero/attach-missing') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const r = await attachMissing(root);
        json(res, r.ok ? 200 : 400, r);
      } catch (err) {
        json(res, 400, { ok: false, error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/zotero/push') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req);
      if (!body.topic || !body.name) {
        json(res, 400, { error: '缺少 topic / name' });
        return;
      }
      json(res, 200, await pushPaper(root, String(body.topic), String(body.name)));
      return;
    }

if (method === 'GET' && p === '/api/platform/issues') {
      const root = requireRoot(res);
      if (!root) return;
      const asked = url.searchParams.get('platform');
      const platform = asked === 'ima' || asked === 'obsidian' ? asked : 'zotero';
      if (platform === 'obsidian') {
        // Obsidian 的"待办"只有一种：笔记没写/写失败。状态来自 meta.sync.obsidian。
        const groups = [];
        const pending = [];
        const failed = [];
        for (const topic of listTopicDirs(root)) {
          for (const paper of listPapers(root, topic)) {
            const status = paper.obsidian;
            const row = { topic, name: paper.name || paper.stem + '.pdf', no: paper.no, title: paper.title };
            if (!status) pending.push(row);
            else if (String(status).startsWith('failed')) failed.push(row);
          }
        }
        if (failed.length) groups.push({ key: 'failed', label: '写笔记失败', hint: '重建一次通常会好', items: failed.slice(0, 200), count: failed.length });
        if (pending.length) groups.push({ key: 'pending', label: '还没写笔记', hint: '点「全部处理」会按当前设置补写', items: pending.slice(0, 200), count: pending.length });
        json(res, 200, { ok: true, platform, groups, total: failed.length + pending.length, checkedAt: new Date().toISOString() });
        return;
      }
      try {
        // 只把"能动手处理的一组"摆出来；按规则跳过的、历史上已对账的一律不进列表。
        const actionable = platform === 'ima'
          ? ['failed', 'oversize', 'type', 'pending', 'decided']
          : ['failed', 'drifted', 'local-only', 'pending', 'decide', 'decided'];
        const report = platform === 'ima' ? imaIssues(root, 200) : issues(root, 200);
        const groups = (report.groups || [])
          .filter((g) => actionable.includes(g.key) && g.items && g.items.length)
          .map((g) => ({ ...g, platform, count: g.count ?? g.items.length, items: g.items.slice(0, 200) }));
        if (platform === 'ima') {
          // imaIssues 只看"试过但失败/跳过"的；从没传过的（status 为空）要另外补一组。
          const never = imaPending(root).slice(0, 200).map((it) => ({
            topic: it.topic,
            name: it.name,
            no: it.no || null,
            title: it.title || it.name,
            reason: '还没上传',
          }));
          if (never.length) groups.push({ key: 'pending', platform: 'ima', label: '还没上传', hint: '新入库或从没传过的文献', items: never, count: never.length });
        }
        const todo = groups.filter((g) => g.key !== 'decided').reduce((n, g) => n + (g.count || 0), 0);
        json(res, 200, { platform, total: todo, groups });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/platform/sync') {
      const root = requireRoot(res);
      if (!root) return;
      let body = {};
      try {
        body = await readBody(req);
      } catch {
        body = {};
      }
      const asked = Array.isArray(body.items) ? body.items.filter((x) => x && x.topic && x.name) : [];
      if (body.platform === 'obsidian') {
        if (!isKnowledgeEnabled('obsidian')) {
          json(res, 400, { error: 'Obsidian 没有启用' });
          return;
        }
        const st = obsidianState();
        if (!st.ready) {
          json(res, 400, { error: st.vault.error || '还没有配置 Obsidian vault' });
          return;
        }
        if (!asked.length) {
          json(res, 400, { error: '没有要写入的文献' });
          return;
        }
        const written = [];
        const missing = [];
        for (const it of asked) {
          const p = listPapers(root, it.topic).find((x) => (x.name || x.stem + '.pdf') === it.name);
          if (!p) { missing.push(it.name); continue; }
          try {
            const wr = await writeNote(root, it.topic, it.name, { vault: st.vault.path, settings: st.settings });
            if (wr && wr.ok) written.push(it.name);
            else missing.push(it.name + '：' + ((wr && wr.reason) || '写入失败'));
          } catch (err) {
            missing.push(it.name + '：' + errText(err));
          }
        }
        json(res, 200, { ok: written.length > 0 || !asked.length, started: false, platform: 'obsidian', total: asked.length, written: written.length, failed: missing, ...describe(root) });
        return;
      }
      const platform = body.platform === 'ima' ? 'ima' : 'zotero';
      if (platform === 'zotero') {
        if (!zoteroSettings().enabled) {
          json(res, 400, { error: 'Zotero 没有启用' });
          return;
        }
        if (zoteroJob.running) {
          json(res, 409, { error: '上一批还在同步中', job: zoteroJob });
          return;
        }
        const all = (asked.length ? asked : actionableList(root, 'zotero')).slice(0, 200);
        zoteroJob = {
          running: true,
          total: all.length,
          done: 0,
          ok: 0,
          failed: 0,
          current: '',
          startedAt: new Date().toISOString(),
          finishedAt: null,
          errors: [],
        };
        runZoteroBatch(root, all).catch((err) => {
          zoteroJob.running = false;
          zoteroJob.finishedAt = new Date().toISOString();
          zoteroJob.errors.push(errText(err));
        });
        json(res, 200, { started: true, platform, total: all.length });
        return;
      }
      if (!imaSettings().enabled) {
        json(res, 400, { error: 'IMA 没有启用' });
        return;
      }
      const all = (asked.length ? asked : actionableList(root, 'ima')).slice(0, 200);
      const queued = queueIma(root, all.slice(0, 200));
      json(res, 200, { started: true, platform, total: queued });
      return;
    }

    if (method === 'GET' && p === '/api/zotero/job') {
      json(res, 200, zoteroJob);
      return;
    }

    if (method === 'POST' && p === '/api/zotero/push-pending') {
      const root = requireRoot(res);
      if (!root) return;
      if (zoteroJob.running) {
        json(res, 409, { error: '上一批还在同步中', job: zoteroJob });
        return;
      }
      const all = pendingPapers(root);
      zoteroJob = {
        running: true,
        total: all.length,
        done: 0,
        ok: 0,
        failed: 0,
        current: '',
        startedAt: new Date().toISOString(),
        finishedAt: null,
        errors: [],
      };
      runZoteroBatch(root, all).catch((err) => {
        zoteroJob.running = false;
        zoteroJob.finishedAt = new Date().toISOString();
        zoteroJob.errors.push(errText(err));
      });
      json(res, 200, { started: true, job: zoteroJob });
      return;
    }


    if (method === 'GET' && p === '/api/settings/ima') {
      const root = resolveLibraryRoot(config);
      const cred = imaCredentials();
      json(res, 200, {
        settings: imaSettings(),
        ready: cred.ready,
        hasClientId: Boolean(cred.clientId),
        hasApiKey: Boolean(cred.apiKey),
        pending: (() => {
          try {
            return root ? imaPending(root).length : 0;
          } catch {
            return 0;
          }
        })(),
      });
      return;
    }

    if (method === 'POST' && p === '/api/settings/ima') {
      const body = await readBody(req);
      if (typeof body.clientId === 'string' && body.clientId.trim()) setSecret('ima.clientId', body.clientId.trim());
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) setSecret('ima.apiKey', body.apiKey.trim());
      if (body.clearClientId === true) setSecret('ima.clientId', null);
      if (body.clearApiKey === true) setSecret('ima.apiKey', null);
      let discovered = null;
      if (body.discoverIndex === true) {
        try {
          discovered = await findIndexNote(body.indexNoteName || imaSettings().indexNoteName);
        } catch (err) {
          discovered = { error: errText(err) };
        }
      }
      const patch = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (typeof body.kbDefault === 'string') patch.kbDefault = body.kbDefault.trim();
      if (body.kbByCategory && typeof body.kbByCategory === 'object') patch.kbByCategory = body.kbByCategory;
      if (typeof body.indexNoteName === 'string') patch.indexNoteName = body.indexNoteName.trim();
      if (typeof body.appendIndex === 'boolean') patch.appendIndex = body.appendIndex;
      if (discovered && discovered.note_id) {
        patch.indexNoteId = discovered.note_id;
        patch.indexNoteName = discovered.title || patch.indexNoteName;
      } else if (typeof body.indexNoteId === 'string' && body.indexNoteId.trim()) {
        patch.indexNoteId = body.indexNoteId.trim();
      }
      const saved = saveImaSettings(patch);
      if (typeof body.enabled === 'boolean') setKnowledgeEnabled('ima', body.enabled);
      const cred = imaCredentials();
      json(res, 200, { settings: saved, ready: cred.ready, discovered, platformState: readPlatformState(), platforms: platformList() });
      return;
    }

    if (method === 'POST' && p === '/api/ima/test') {
      json(res, 200, await imaTestConnection());
      return;
    }

    if (method === 'GET' && p === '/api/ima/kbs') {
      try {
        json(res, 200, { knowledgeBases: await addableKnowledgeBases() });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/ima/audit') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const report = await auditIma(root);
        json(res, 200, report);
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/ima/mark') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const body = await readBody(req);
        json(res, 200, markAudited(root, Array.isArray(body.rows) ? body.rows : []));
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/ima/job') {
      json(res, 200, imaJob);
      return;
    }

    if (method === 'GET' && p === '/api/ima/issues') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        json(res, 200, { groups: (imaIssues(root).groups || []).map((g) => ({ ...g, platform: 'ima' })) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/zotero/issues') {
      const root = requireRoot(res);
      if (!root) return;
      try {
        const rep = issues(root);
        json(res, 200, { ...rep, groups: (rep.groups || []).map((g) => ({ ...g, platform: 'zotero' })) });
      } catch (err) {
        json(res, 400, { error: errText(err) });
      }
      return;
    }

    if (method === 'POST' && p === '/api/zotero/match') {
      const root = requireRoot(res);
      if (!root) return;
      const body = await readBody(req).catch(() => ({}));
      try {
        const index = await buildRemoteIndex(body.force === true);
        const rows = matchAll(root, index);
        const linked = rows.filter((r) => r.status === 'linked').length;
        const matched = rows.filter((r) => r.status === 'matched').length;
        const unmatched = rows.filter((r) => r.status === 'unmatched');
        json(res, 200, {
          ok: true,
          indexAt: index.builtAt,
          remoteTotal: index.items.length,
          total: rows.length,
          linked,
          matched,
          unmatched: unmatched.length,
          unmatchedSample: unmatched.slice(0, 20).map((r) => ({ no: r.no, topic: r.topic, title: r.title })),
          rows: body.withRows === true ? rows : undefined,
        });
      } catch (err) {
        json(res, 500, { ok: false, error: errText(err) });
      }
      return;
    }

    if (method === 'GET' && p === '/api/zotero/link-job') {
      json(res, 200, linkJob);
      return;
    }

    if (method === 'POST' && p === '/api/zotero/link-matched') {
      const root = requireRoot(res);
      if (!root) return;
      if (linkJob.running) {
        json(res, 409, { error: '上一批还在写入', job: linkJob });
        return;
      }
      try {
        const index = await buildRemoteIndex(false);
        const rows = matchAll(root, index).filter((r) => r.status === 'matched');
        linkJob = { running: true, total: rows.length, done: 0, ok: 0, failed: 0, current: '', errors: [], startedAt: new Date().toISOString() };
        void linkMany(root, rows, (done, total, r) => {
          linkJob.done = done;
          linkJob.current = r.title || '';
          if (r.ok) linkJob.ok += 1; else { linkJob.failed += 1; if (linkJob.errors.length < 20) linkJob.errors.push((r.name || '') + '：' + (r.error || '失败')); }
        }).then(() => {
          linkJob.running = false;
          linkJob.current = '';
          linkJob.finishedAt = new Date().toISOString();
        }).catch((err) => {
          linkJob.running = false;
          linkJob.errors.push(errText(err));
          linkJob.finishedAt = new Date().toISOString();
        });
        json(res, 200, { started: true, job: linkJob });
      } catch (err) {
        json(res, 500, { ok: false, error: errText(err) });
      }
      return;
    }

    json(res, 404, { error: 'not found: ' + p });
  };

  ctx.effect(() => {
    setTimeout(() => {
      try {
        const root = resolveLibraryRoot(config);
        if (!root) return;
        const r = runCleanup(root, {});
        if (r.removed.length) appendClientLog('info', 'retention 清理 ' + r.removed.length + ' 个目录，释放 ' + formatBytes(r.freed));
        try { ensureInbox(root); } catch (err) { appendClientLog('warn', 'ensure inbox failed: ' + String(err?.message || err)); }
        const pf = syncInboxDir(root);
        if (pf.updated) appendClientLog('info', 'paper-fetch inbox_dir → ' + pf.to);
        else if (pf.error) appendClientLog('warn', 'paper-fetch 配置读取失败，未改写：' + pf.error);
        // 启动时：已建全文索引但还没生成/更新术语表 → 后台补齐
        autoGlossary(ctx, root, {});
      } catch (err) {
        appendClientLog('error', 'retention failed: ' + String(err?.message || err));
      }
    }, 8000).unref?.();
    const dispose = ws.register({
      kind: 'prefix',
      path: '/lit-hub',
      auth: 'required', // DSH 0.3: WebServer 默认 required；0.2.x 忽略该字段
      handler: (req, res, peer) => {
        // DSH 0.2.x 没有服务级鉴权，由 connection.requestRejection 把关；
        // DSH 0.3 移除了该 API，改由 WebServer auth:'required' 前置拦截，这里再兜底一次。
        let rejection;
        if (typeof connection?.requestRejection === 'function') rejection = connection.requestRejection(req);
        else if (!peer) rejection = 401;
        if (rejection !== undefined) {
          json(res, rejection, { error: rejection === 401 ? 'unauthorized' : 'forbidden' });
          return;
        }
        const url = new URL(req.url ?? '/', 'http://x');
        dispatch(req, res, url).catch((err) => {
          if (res.headersSent) {
            res.end();
            return;
          }
          console.error('[dsh-lit-hub] route error:', err instanceof Error ? err.message : String(err));
          json(res, 500, { error: '内部错误（详见服务端日志）', code: 'internal' });
        });
      },
    });
    console.log('[dsh-lit-hub] routes registered under /lit-hub');
    return dispose;
  });
}
