// 单篇文献上的手动操作：查看状态、手动同步、删除、移动到别的专题。
//
// 这些操作都只在本地库目录里进行（D11）：删除走回收站、移动只改库内路径，
// 源目录永远不碰。
import { existsSync, mkdirSync, renameSync, statSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertInside, checkTopicSegment, hubDir, listTopicDirs, readMeta, writeMeta } from './library.js';
import { syncOne, mergedIndex } from './zotero.js';
import { uploadPaper } from './ima.js';
import { metaStateOf } from './status.js';

function today() {
  return new Date().toISOString().slice(0, 10);
}

/** 在专题目录里找这篇的 pdf 文件名（允许传带/不带 .pdf 的名字）。 */
export function resolvePaperFile(root, topic, name) {
  let dir;
  try {
    dir = assertInside(root, join(root, checkTopicSegment(topic)));
  } catch {
    return null;
  }
  if (!existsSync(dir)) return null;
  const wanted = String(name || '').replace(/\.pdf$/i, '');
  const files = readdirSync(dir).filter((f) => /\.pdf$/i.test(f) && !/-(en|zh|dual)\.pdf$/i.test(f));
  const hit = files.find((f) => f === name) || files.find((f) => f.replace(/\.pdf$/i, '') === wanted) || files.find((f) => f.replace(/\.pdf$/i, '') === wanted.replace(/\.meta\.json$/i, ''));
  return hit || null;
}

/** 一篇的当前状态：meta 里的两个平台同步结果 + 失败原因 + 文件信息。 */
export function paperInfo(root, topic, name) {
  const file = resolvePaperFile(root, topic, name);
  if (!file) return null;
  const meta = readMeta(root, topic, file) || null;
  const full = join(root, topic, file);
  let size = 0;
  try {
    size = statSync(full).size;
  } catch {
    size = 0;
  }
  const metaSkipped = !!meta?.identity?.meta_skip;
  const authors = meta?.identity?.authors || [];
  const year = meta?.identity?.year || null;
  const metaState = metaStateOf({
    hasMeta: Boolean(meta),
    metaSkipped,
    metaMissing: meta ? (!metaSkipped && (!(Array.isArray(authors) && authors.length) || !year)) : true,
    doi: meta?.identity?.doi || null,
  });
  return {
    topic,
    name: file,
    stem: file.replace(/\.pdf$/i, ''),
    title: meta?.identity?.title || file.replace(/\.pdf$/i, '').replace(/^\d+-/, ''),
    no: meta?.archive?.archive_no || null,
    size,
    hasMeta: Boolean(meta),
    doi: meta?.identity?.doi || null,
    year: meta?.identity?.year || null,
    venue: meta?.identity?.venue || null,
    authors: meta?.identity?.authors || [],
    addedAt: meta?.archive?.added_at || null,
    source: meta?.provenance?.source || null,
    zotero: meta?.sync?.zotero || null,
    ima: meta?.sync?.ima || null,
    obsidian: meta?.sync?.obsidian || null,
    zoteroDecided: !!meta?.sync?.zotero?.decided_at,
    imaDecided: !!meta?.sync?.ima?.decided_at,
    metaState,
    study: readStudy(full),
  };
}

/**
 * 伴读插件（@ggboy123/dsh-paper-reader）把学习档案写在 PDF 旁边：<stem>.study.json。
 * 这里只读，不改；没有档案就返回 null。
 */
function readStudy(pdfPath) {
  try {
    const p = pdfPath.replace(/\.pdf$/i, '') + '.study.json';
    if (!existsSync(p)) return null;
    const data = JSON.parse(readFileSync(p, 'utf8'));
    const plan = Array.isArray(data.plan) ? data.plan : [];
    const quizzes = Array.isArray(data.quizzes) ? data.quizzes : [];
    const done = plan.filter((s) => s.status === 'done').length;
    const last = quizzes.length ? quizzes[quizzes.length - 1] : null;
    return {
      planned: plan.length,
      done,
      total: plan.length,
      quizzes: quizzes.length,
      lastScore: last ? last.score : null,
      lastTotal: last ? last.total : null,
    };
  } catch {
    return null;
  }
}

/**
 * 手动把一篇推到某个平台。
 * target: 'zotero' | 'ima' | 'both'
 */
export async function manualUpload(root, topic, name, target = 'both') {
  const file = resolvePaperFile(root, topic, name);
  if (!file) return { ok: false, error: '找不到这个 PDF' };
  const wantZ = target === 'zotero' || target === 'both';
  const wantI = target === 'ima' || target === 'both';
  const out = { ok: true, zotero: null, ima: null };

  if (wantZ) {
    const index = await mergedIndex(false).catch(() => null);
    out.zotero = await syncOne(root, topic, file, index);
  }
  if (wantI) {
    out.ima = await uploadPaper(root, topic, file);
  }
  const info = paperInfo(root, topic, file);
  return { ...out, paper: info };
}

/** 删除 = 移到 <库>/.hub/trash/<日期>/<专题>/，可恢复。 */
export function deletePaper(root, topic, name) {
  const file = resolvePaperFile(root, topic, name);
  if (!file) return { ok: false, error: '找不到这个 PDF' };
  const stem = file.replace(/\.pdf$/i, '');
  const destDir = join(hubDir(root), 'trash', `${today()}-manual`, topic);
  mkdirSync(destDir, { recursive: true });
  const moved = [];
  for (const candidate of [file, `${stem}.meta.json`]) {
    const src = join(root, topic, candidate);
    if (!existsSync(src)) continue;
    let dst = join(destDir, candidate);
    if (existsSync(dst)) dst = join(destDir, `${stem}-${Date.now()}${candidate.endsWith('.meta.json') ? '.meta.json' : '.pdf'}`);
    renameSync(src, dst);
    moved.push(candidate);
  }
  return { ok: true, moved, trash: destDir };
}

/** 移动 = 两个专题目录之间搬 pdf + meta，并把 meta 里的 topic / local_path 改掉。 */
export function movePaper(root, topic, name, toTopic) {
  const file = resolvePaperFile(root, topic, name);
  if (!file) return { ok: false, error: '找不到这个 PDF' };
  if (!toTopic || toTopic === topic) return { ok: false, error: '目标专题和现在一样' };
  let toDir;
  try {
    toDir = assertInside(root, join(root, checkTopicSegment(toTopic)));
  } catch {
    return { ok: false, error: '非法的目标专题名' };
  }
  if (!existsSync(toDir)) return { ok: false, error: '目标专题不存在：' + toTopic };

  const stem = file.replace(/\.pdf$/i, '');
  const metaName = `${stem}.meta.json`;
  const meta = readMeta(root, topic, file) || null;
  const targetPdf = join(toDir, file);
  if (existsSync(targetPdf)) return { ok: false, error: '目标专题里已经有同名文件' };

  renameSync(join(root, topic, file), targetPdf);
  if (existsSync(join(root, topic, metaName))) renameSync(join(root, topic, metaName), join(toDir, metaName));

  if (meta) {
    meta.archive = meta.archive || {};
    meta.archive.topic = toTopic;
    meta.archive.local_path = `${toTopic}/${file}`.replace(/\\/g, '/');
    meta.archive.moved_from = topic;
    meta.archive.moved_at = new Date().toISOString();
    writeMeta(root, toTopic, file, meta);
  }
  return { ok: true, from: topic, to: toTopic, name: file };
}

/** 专题列表（给「移动到」下拉用）。 */
export function topicNames(root) {
  return listTopicDirs(root).filter((t) => t !== '收件箱').sort();
}

/** Turn a paper title into a portable local filename stem (without archive number / .pdf). */
export function cleanPaperTitleForFile(title) {
  let stem = String(title || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim();
  if (stem.length > 110) stem = stem.slice(0, 110).trim();
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) stem = stem + '_';
  return stem || '未命名文献';
}

/** Rename one paper's local PDF to its extracted paper title, keeping its archive number and sidecars. */
export function renamePaperToTitle(root, topic, name) {
  const file = resolvePaperFile(root, topic, name);
  if (!file) return { ok: false, error: '找不到这篇文献' };
  const dir = join(root, topic);
  const meta = readMeta(root, topic, file) || {};
  const title = String(meta.identity?.title || '').trim();
  if (!title) return { ok: false, error: '这篇文献还没有提取到论文标题，请先补齐元数据' };
  const oldStem = file.replace(/\.pdf$/i, '');
  const m = oldStem.match(/^(\d+)(?:\s*[-_.、]\s*)?/);
  const no = String(meta.archive?.archive_no || (m ? m[1] : '') || '').trim();
  const titleStem = cleanPaperTitleForFile(title);
  const newFile = (no ? no + '-' : '') + titleStem + '.pdf';
  if (newFile === file) return { ok: true, renamed: false, name: file, title, topic };
  if (existsSync(join(dir, newFile))) return { ok: false, error: '专题里已有同名文件：' + newFile };
  renameSync(join(dir, file), join(dir, newFile));
  const newStem = newFile.replace(/\.pdf$/i, '');
  let entries = [];
  try { entries = readdirSync(dir); } catch { entries = []; }
  for (const entry of entries) {
    if (entry === newFile || entry === file) continue;
    let suffix = '';
    if (entry.startsWith(oldStem + '.')) suffix = entry.slice(oldStem.length);
    else if (new RegExp('^' + oldStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(en|zh|dual)\\.pdf$', 'i').test(entry)) suffix = entry.slice(oldStem.length);
    if (!suffix) continue;
    const dest = newStem + suffix;
    if (existsSync(join(dir, dest))) continue;
    try { renameSync(join(dir, entry), join(dir, dest)); } catch { /* 附属文件挪不动不影响 PDF */ }
  }
  meta.archive = meta.archive || {};
  meta.archive.archive_no = no || meta.archive.archive_no || null;
  meta.archive.local_path = `${topic}/${newFile}`.replace(/\\/g, '/');
  meta.archive.title_renamed_from = file;
  meta.archive.title_renamed_at = new Date().toISOString();
  writeMeta(root, topic, newFile, meta);
  return { ok: true, renamed: true, from: file, name: newFile, title, topic };
}
