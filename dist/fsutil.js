// dsh-lit-hub — small filesystem helpers shared by host modules.
import { mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * 写 UTF-8 文件：先写同目录唯一临时文件再 rename，避免百度网盘同步时读到半截文件；
 * rename 遇 EPERM/EBUSY/EACCES（同步盘句柄未释放）时短等重试，最后退化为直接覆盖。
 */
export function writeAtomic(file, text, { retry = 4 } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  writeFileSync(tmp, text, 'utf8');
  for (let attempt = 0; attempt < retry; attempt += 1) {
    try {
      renameSync(tmp, file);
      return file;
    } catch (err) {
      const code = err && err.code;
      if (code && code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw err;
      if (attempt < retry - 1) {
        const until = Date.now() + 150 * (attempt + 1);
        while (Date.now() < until) { /* 等网盘句柄释放 */ }
      }
    }
  }
  writeFileSync(file, text, 'utf8');
  try { unlinkSync(tmp); } catch { /* ignore */ }
  return file;
}
