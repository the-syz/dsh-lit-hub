/**
 * paper-fetch 技能的无感接入。
 *
 * paper-fetch 是一个独立的下载技能（~/.dsh/skills/paper-fetch），它把下载好的
 * PDF 复制进自己的 `config.json#inbox_dir`。如果用户的文献库换了目录，那个
 * 路径就过期了，下载的论文会悄悄进到别处。
 *
 * 这里只做一件事：启动时静默检查一遍，与当前库根比对，不一致就改写它。
 * 不注册界面、不弹提示，最多往 client.log 写一行。
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import { dshHome } from './config.js';
import { INBOX_DIR } from './inbox.js';
import { writeAtomic } from './fsutil.js';

const PAPER_FETCH_SKILL = 'paper-fetch';

function paperFetchDir(home = dshHome()) {
  return join(home, 'skills', PAPER_FETCH_SKILL);
}

export function paperFetchConfigPath(home = dshHome()) {
  return join(paperFetchDir(home), 'config.json');
}

function comparable(p) {
  return normalize(String(p || ''))
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
}

/** 探测技能是否安装、配置里的收件箱是否与给定库根一致。 */
export function detectPaperFetch({ home = dshHome(), root } = {}) {
  const dir = paperFetchDir(home);
  const configPath = join(dir, 'config.json');
  if (!existsSync(dir) || !existsSync(configPath)) return { installed: false };

  let config = null;
  let error = null;
  try {
    config = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (err) {
    error = String((err && err.message) || err);
  }

  const inboxDir = config && typeof config.inbox_dir === 'string' ? config.inbox_dir : null;
  const wanted = root ? join(root, INBOX_DIR) : null;
  return {
    installed: true,
    dir,
    configPath,
    inboxDir,
    wanted,
    matched: Boolean(inboxDir && wanted && comparable(inboxDir) === comparable(wanted)),
    error,
  };
}

/**
 * 让 paper-fetch 的 inbox_dir 指向 <库根>/收件箱。
 * 结果只用于写日志：`skipped` 表示什么都没做（没装 / 已一致 / 没库根）。
 */
export function syncInboxDir(root, { home = dshHome(), dryRun = false } = {}) {
  if (!root) return { ok: false, skipped: 'no-root' };
  const info = detectPaperFetch({ home, root });
  if (!info.installed) return { ok: true, skipped: 'not-installed' };
  if (info.error) return { ok: false, skipped: 'bad-config', error: info.error };
  if (info.matched) return { ok: true, skipped: 'up-to-date', inboxDir: info.inboxDir };
  if (dryRun) return { ok: true, skipped: 'would-update', from: info.inboxDir, to: info.wanted };

  let config;
  try {
    config = JSON.parse(readFileSync(info.configPath, 'utf8'));
  } catch (err) {
    return { ok: false, skipped: 'bad-config', error: String((err && err.message) || err) };
  }

  try {
    mkdirSync(resolve(root, INBOX_DIR), { recursive: true });
  } catch {
    /* 收件箱建不出来不阻塞改写，下次运行再补 */
  }

  const to = info.wanted.replace(/\\/g, '/');
  config.inbox_dir = to;
  writeAtomic(info.configPath, JSON.stringify(config, null, 2) + '\n');
  return { ok: true, updated: true, from: info.inboxDir, to, configPath: info.configPath };
}
