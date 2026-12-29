// dsh-lit-hub — machine-local plugin configuration.
//
// Why a file next to DSH_HOME instead of the profile YAML: the library root is a
// per-machine path (the library itself lives on a cloud-synced disk and is shared
// by several machines), and credentials must never land inside that synced tree.
// Keeping the path in `$DSH_HOME/lit-hub/local.json` also keeps it out of any
// version-controlled profile directory.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { writeAtomic } from './fsutil.js';

export function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh');
}

export function localConfigPath() {
  return join(dshHome(), 'lit-hub', 'local.json');
}

export function readLocalConfig() {
  try {
    const raw = readFileSync(localConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalConfig(patch) {
  const next = { ...readLocalConfig(), ...patch };
  const file = localConfigPath();
  writeAtomic(file, JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** Resolve the managed library root: plugin config wins, then the local file. */
export function resolveLibraryRoot(config) {
  const configured = typeof config?.libraryRoot === 'string' ? config.libraryRoot.trim() : '';
  if (configured) return configured;
  const stored = readLocalConfig().libraryRoot;
  return typeof stored === 'string' && stored.trim() ? stored.trim() : null;
}

/**
 * Resolve the inbox path. Default: <library>/收件箱. A user-chosen path is stored
 * machine-locally (it may live on another disk) and is always created on demand.
 */
export function resolveInboxDir(root, inbox = INBOX_DIR) {
  if (!root) return null;
  const local = readLocalConfig();
  const configured = local.inboxDir;
  if (typeof configured === 'string' && configured.trim()) {
    const value = configured.trim();
    const boundRoot = typeof local.inboxLibraryRoot === 'string' && local.inboxLibraryRoot.trim() ? local.inboxLibraryRoot.trim() : '';
    const norm = (p) => (process.platform === 'win32' ? String(resolve(p)).toLowerCase() : resolve(p));
    if (!boundRoot || norm(boundRoot) === norm(root)) {
      return isAbsolute(value) ? resolve(value) : resolve(root, value);
    }
  }
  return resolve(root, inbox);
}

export const INBOX_DIR = '收件箱';
