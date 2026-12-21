// dsh-lit-hub — machine-local plugin configuration.
//
// Why a file next to DSH_HOME instead of the profile YAML: the library root is a
// per-machine path (the library itself lives on a cloud-synced disk and is shared
// by several machines), and credentials must never land inside that synced tree.
// Keeping the path in `$DSH_HOME/lit-hub/local.json` also keeps it out of any
// version-controlled profile directory.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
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
