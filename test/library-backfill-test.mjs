// 缺 meta 补建自测：给「有 PDF、没 meta」的文献补最小元数据（P7，伴读里新加的 PDF）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { backfillMissingMetas, readMeta, scanLibrary } = await import('../dist/library.js');

let pass = 0;
let fail = 0;
const ok = (name, cond) => {
  if (cond) { pass += 1; console.log('ok   ' + name); } else { fail += 1; console.log('FAIL ' + name); }
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-backfill-'));
const A = '换热器设计与强化传热';
fs.mkdirSync(path.join(root, A), { recursive: true });

// 带编号的、不带编号的、译文变体（不该被当成文献）
fs.writeFileSync(path.join(root, A, '12-测试论文.pdf'), 'a'.repeat(3000));
fs.writeFileSync(path.join(root, A, '另一篇没编号.pdf'), 'b'.repeat(1500));
fs.writeFileSync(path.join(root, A, '12-测试论文-zh.pdf'), 'c'.repeat(900));

const before = scanLibrary(root);
ok('补建前缺 meta 2 篇', before.missingMeta === 2);

const r1 = backfillMissingMetas(root);
ok('补建返回 2', r1.filled === 2);

const m1 = readMeta(root, A, '12-测试论文.pdf');
ok('meta 已落盘', Boolean(m1));
ok('编号取自文件名', m1 && m1.archive.archive_no === '12');
ok('标题去掉编号', m1 && m1.identity.title === '测试论文');
ok('sha256 是 64 位十六进制', m1 && /^[0-9a-f]{64}$/.test(m1.identity.sha256));
ok('大小写对', m1 && m1.identity.size === 3000);
ok('专题与 local_path 正确', m1 && m1.archive.topic === A && m1.archive.local_path === `${A}/12-测试论文.pdf`);
ok('来源标记为 backfill', m1 && m1.provenance.source === 'backfill');
ok('同步状态为空', m1 && m1.sync.zotero === null && m1.sync.ima === null);

const m2 = readMeta(root, A, '另一篇没编号.pdf');
ok('无编号也能补', Boolean(m2) && m2.archive.archive_no === null && m2.identity.title === '另一篇没编号');
ok('译文变体不补 meta', !fs.existsSync(path.join(root, A, '12-测试论文-zh.meta.json')));

const after = scanLibrary(root);
ok('补建后缺 meta 0', after.missingMeta === 0);

const r2 = backfillMissingMetas(root);
ok('再跑一次不重复补', r2.filled === 0);

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
