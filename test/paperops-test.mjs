// 单篇操作自测：查看 / 移动 / 删除（全部在临时库里跑，不碰真实库）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { deletePaper, manualUpload, movePaper, paperInfo, resolvePaperFile } = await import('../dist/paperops.js');
const { writeMeta } = await import('../dist/library.js');

let pass = 0;
let fail = 0;
const ok = (name, cond) => {
  if (cond) { pass += 1; console.log('ok   ' + name); } else { fail += 1; console.log('FAIL ' + name); }
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-paperops-'));
const A = '换热器设计与强化传热';
const B = '污垢与结垢';
fs.mkdirSync(path.join(root, A), { recursive: true });
fs.mkdirSync(path.join(root, B), { recursive: true });
fs.writeFileSync(path.join(root, A, '1-测试论文.pdf'), 'x'.repeat(2048));

const meta = {
  schema_version: 1,
  identity: { title: '测试论文', sha256: 'a'.repeat(64), year: '2024', doi: '10.1000/x' },
  archive: { archive_no: '1', topic: A, category: '传热', local_path: `${A}/1-测试论文.pdf` },
  sync: { zotero: { status: 'failed', error: 'HTTP 429' }, ima: null },
  provenance: { managed_by: 'lit-hub', source: 'inbox' },
};
writeMeta(root, A, '1-测试论文.pdf', meta);

const info = paperInfo(root, A, '1-测试论文');
ok('能读到这篇', Boolean(info));
ok('编号/标题正确', info.no === '1' && info.title === '测试论文');
ok('带失败原因', info.zotero.status === 'failed' && info.zotero.error.includes('429'));
ok('找不到时返回 null', paperInfo(root, A, '不存在') === null);
ok('可以只传 stem', Boolean(resolvePaperFile(root, A, '1-测试论文')));

const bad = movePaper(root, A, '1-测试论文.pdf', A);
ok('移到同一个专题被拒', bad.ok === false);

const moved = movePaper(root, A, '1-测试论文.pdf', B);
ok('移动成功', moved.ok === true && moved.to === B);
ok('文件到了新专题', fs.existsSync(path.join(root, B, '1-测试论文.pdf')));
ok('旧专题已空', !fs.existsSync(path.join(root, A, '1-测试论文.pdf')));
const after = JSON.parse(fs.readFileSync(path.join(root, B, '1-测试论文.meta.json'), 'utf8'));
ok('meta.topic 已改', after.archive.topic === B);
ok('meta.local_path 已改', after.archive.local_path === `${B}/1-测试论文.pdf`);
ok('记录了 moved_from', after.archive.moved_from === A);
ok('同步状态没被移动清掉', after.sync.zotero.status === 'failed');

const del = deletePaper(root, B, '1-测试论文.pdf');
ok('删除成功', del.ok === true && del.moved.length === 2);
ok('专题里没文件了', !fs.existsSync(path.join(root, B, '1-测试论文.pdf')));
ok('meta 也走了', !fs.existsSync(path.join(root, B, '1-测试论文.meta.json')));
ok('进了回收站', fs.existsSync(path.join(del.trash, '1-测试论文.pdf')));
ok('回收站里也有 meta', fs.existsSync(path.join(del.trash, '1-测试论文.meta.json')));

const missing = await manualUpload(root, B, '1-测试论文.pdf', 'ima');
ok('文件不在时不瞎传', missing.ok === false);

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} pass / ${fail} fail`);
process.exitCode = fail ? 1 : 0;
