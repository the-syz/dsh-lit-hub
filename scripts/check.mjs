// 发布前自检：所有源码语法检查 + 全量自测。
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const files = [
  ...readdirSync(join(root, 'dist')).filter((f) => f.endsWith('.js')).map((f) => join('dist', f)),
  ...readdirSync(join(root, 'lib')).filter((f) => f.endsWith('.js')).map((f) => join('lib', f)),
  ...readdirSync(join(root, 'tools')).filter((f) => f.endsWith('.mjs')).map((f) => join('tools', f)),
];

let failed = 0;
for (const rel of files) {
  const res = spawnSync(process.execPath, ['--check', join(root, rel)], { encoding: 'utf8' });
  if (res.status !== 0) {
    failed += 1;
    console.error(`FAIL syntax ${rel}`);
    if (res.stderr) console.error(res.stderr.trim());
  }
}
console.log(`syntax: ${files.length - failed}/${files.length} ok`);
if (failed) process.exit(1);

const test = spawnSync(process.execPath, [join(root, 'scripts', 'test.mjs')], { stdio: 'inherit' });
process.exitCode = test.status ?? 1;
