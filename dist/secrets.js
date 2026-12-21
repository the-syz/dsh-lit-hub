import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

/**
 * Secret storage for the hub's platform credentials.
 *
 * Never stored in the library tree (that folder lives on Baidu netdisk and syncs
 * to every machine). Kept in the DSH home instead, and on Windows encrypted with
 * DPAPI (user scope) through PowerShell — same protection class as the Windows
 * credential store, but portable to whatever the plugin ships with.
 */

const cache = new Map();

export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

function secretsPath() {
  return path.join(dshHome(), 'lit-hub', 'credentials.json');
}

function readStore() {
  try {
    const raw = fs.readFileSync(secretsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  const file = secretsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\n', 'utf8');
}

function protect(value) {
  if (process.platform !== 'win32' || !value) return { mode: 'plain', value };
  try {
    const script =
      '$s=[Console]::In.ReadToEnd(); ConvertFrom-SecureString (ConvertTo-SecureString -String $s -AsPlainText -Force)';
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      input: value,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    });
    const hex = String(out || '').trim();
    if (hex.length > 20) return { mode: 'dpapi', value: hex };
  } catch {
    /* fall through to plain */
  }
  return { mode: 'plain', value };
}

function unprotect(entry) {
  if (!entry || typeof entry.value !== 'string') return null;
  if (entry.mode !== 'dpapi') return entry.value;
  try {
    const script =
      '$e=[Console]::In.ReadToEnd(); [System.Net.NetworkCredential]::new("",(ConvertTo-SecureString -String $e.Trim())).Password';
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      input: entry.value,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    });
    return String(out || '').replace(/\r?\n$/, '');
  } catch {
    return null;
  }
}

/** Store one secret. Empty value deletes it. */
export function setSecret(name, value) {
  const store = readStore();
  const key = String(name);
  if (value === null || value === undefined || value === '') {
    delete store[key];
    writeStore(store);
    cache.delete(key);
    return { configured: false };
  }
  store[key] = protect(String(value));
  writeStore(store);
  cache.set(key, String(value));
  return { configured: true, hint: hintOf(String(value)) };
}

/** Read one secret (decrypted, cached in memory for the process). */
export function getSecret(name) {
  const key = String(name);
  if (cache.has(key)) return cache.get(key);
  const store = readStore();
  const value = unprotect(store[key]);
  if (value) cache.set(key, value);
  return value || null;
}

/** Configured flags plus a masked tail, never the value itself. */
export function secretStatus(names) {
  const out = {};
  for (const name of names) {
    const value = getSecret(name);
    out[name] = value ? { configured: true, hint: hintOf(value) } : { configured: false, hint: null };
  }
  return out;
}

function hintOf(value) {
  const s = String(value);
  return s.length <= 4 ? '····' : '····' + s.slice(-4);
}

/** Import from the process environment once (used by the settings page). */
export function importFromEnv(envNames) {
  const store = readStore();
  const imported = [];
  for (const [secret, envName] of Object.entries(envNames)) {
    if (getSecret(secret)) continue;
    const value = process.env[envName];
    if (!value) continue;
    store[secret] = protect(value);
    imported.push(secret);
  }
  if (imported.length) writeStore(store);
  for (const name of imported) cache.delete(name);
  return imported;
}
