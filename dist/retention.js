// dsh-lit-hub — 存储清理（.hub 下四类会被无限增长的目录）
//
// 四个区域：
//   .hub/ingested/<日期>/        入库后搬过来的原件（同一份 PDF 库里有、这里还有一份）
//   .hub/trash/<日期>-<原因>/     删除/改名/重置留下的可恢复副本
//   .hub/backup-meta/<时间戳>/    元数据补齐前的整库备份
//   .hub/backup-cite/<时间戳>/    每次重建 .bib/.ris 前的备份
//
// 策略：按「目录名前缀的日期」整目录保留 N 天。原件里的 sidecar 摘要在入库时已写进 meta
// （provenance.sidecar），所以删掉这些副本不会丢信息。
import { existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { hubDir } from './library.js';
import { readLocalConfig, writeLocalConfig } from './config.js';

const RETENTION_DEFAULTS = {
  ingestedDays: 30,
  trashDays: 30,
  backupMetaDays: 14,
  backupCiteDays: 14,
};

const AREAS = [
  { key: 'ingested', dir: 'ingested', days: 'ingestedDays', label: '入库原件' },
  { key: 'trash', dir: 'trash', days: 'trashDays', label: '回收站' },
  { key: 'backupMeta', dir: 'backup-meta', days: 'backupMetaDays', label: '元数据备份' },
  { key: 'backupCite', dir: 'backup-cite', days: 'backupCiteDays', label: '引用文件备份' },
];

export function readRetention(raw = readLocalConfig()) {
  const saved = (raw && raw.retention) || {};
  const out = {};
  for (const [k, v] of Object.entries(RETENTION_DEFAULTS)) {
    const n = Number(saved[k]);
    out[k] = Number.isFinite(n) && n >= 0 && n <= 3650 ? Math.floor(n) : v;
  }
  return out;
}

export function saveRetention(patch = {}) {
  const next = { ...readRetention(), ...(patch || {}) };
  writeLocalConfig({ retention: next });
  return readRetention();
}

function walk(dir) {
  let files = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = join(cur, e.name);
      if (e.isDirectory()) stack.push(p);
      else {
        try {
          const st = statSync(p);
          files += 1;
          bytes += st.size;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return { files, bytes };
}

/** 某个区域当前占多少空间，以及有多少个子目录（按日期）。 */
function areaUsage(root, area) {
  const dir = join(hubDir(root), area.dir);
  if (!existsSync(dir)) return { files: 0, bytes: 0, folders: 0, path: dir };
  const usage = walk(dir);
  let folders = 0;
  try {
    folders = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
  } catch {
    /* ignore */
  }
  return { ...usage, folders, path: dir };
}

export function storageUsage(root) {
  const areas = {};
  let totalBytes = 0;
  let totalFiles = 0;
  for (const a of AREAS) {
    const u = areaUsage(root, a);
    areas[a.key] = { label: a.label, ...u, days: readRetention()[a.days] };
    totalBytes += u.bytes;
    totalFiles += u.files;
  }
  return { areas, totalBytes, totalFiles, retention: readRetention() };
}

function dateOfName(name) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(name || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * 按保留天数清理四个区域。整目录删除（不做半目录手术），dryRun 只统计。
 * 目录名里没有日期的（手工建的）不碰。
 */
export function runCleanup(root, { now = Date.now(), dryRun = false, retention } = {}) {
  const keep = retention || readRetention();
  const removed = [];
  let freed = 0;
  let freedFiles = 0;
  for (const a of AREAS) {
    const days = Number(keep[a.days]);
    if (!Number.isFinite(days)) continue;
    const dir = join(hubDir(root), a.dir);
    if (!existsSync(dir)) continue;
    const cutoff = now - days * 86400000;
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const when = dateOfName(e.name);
      if (!when || when.getTime() >= cutoff) continue;
      const full = join(dir, e.name);
      const { files, bytes } = walk(full);
      removed.push({ area: a.key, label: a.label, name: e.name, files, bytes, ageDays: Math.floor((now - when.getTime()) / 86400000) });
      freed += bytes;
      freedFiles += files;
      if (!dryRun) {
        try {
          rmSync(full, { recursive: true, force: true });
        } catch {
          /* ignore：网盘占用时下次再清 */
        }
      }
    }
  }
  return { ok: true, dryRun, removed, freed, freedFiles, retention: keep };
}

export function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(0) + ' KB';
  if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
  return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}
