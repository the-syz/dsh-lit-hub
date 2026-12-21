// 运行 test/ 下所有自测（单个 test/config-health.mjs 除外：它检查的是真实用户配置）。
// 每个测试文件使用独立的临时 DSH_HOME，绝不读写真实配置。
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const testDir = join(root, 'test');
const skip = new Set(['config-health.mjs']);
const files = readdirSync(testDir).filter((f) => f.endsWith('.mjs') && !skip.has(f)).sort();
const tmp = mkdtempSync(join(tmpdir(), 'lit-hub-test-'));

const failed = [];
for (const file of files) {
  const dshHome = join(tmp, file.replace(/\.mjs$/, ''));
  const res = spawnSync(process.execPath, [join(testDir, file)], {
    cwd: root,
    env: { ...process.env, DSH_HOME: dshHome },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const ok = res.status === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${file}`);
  if (!ok) {
    failed.push(file);
    if (res.stdout) console.log(res.stdout.trim());
    if (res.stderr) console.error(res.stderr.trim());
    console.log(`  exit=${res.status} signal=${res.signal || ''}`);
  }
}

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${files.length - failed.length}/${files.length} test files passed${failed.length ? `; failed: ${failed.join(', ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
