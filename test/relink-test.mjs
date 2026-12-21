// PDF 被改名后，按 sha256 把孤立 meta 重挂回新文件名
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { relinkMetas, scanLibrary, writeMeta, readMeta } from '../dist/library.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-relink-'));
const topic = '专题A';
fs.mkdirSync(path.join(root, topic), { recursive: true });

const pdf = path.join(root, topic, '1-old name.pdf');
fs.writeFileSync(pdf, '%PDF-1.4 fake');
const sha = crypto.createHash('sha256').update(fs.readFileSync(pdf)).digest('hex');
writeMeta(root, topic, '1-old name.pdf', {
  schema_version: 1,
  identity: { sha256: sha, title: 'old name', authors: ['A'], year: 2020 },
  archive: { archive_no: '1', topic, category: '其他', local_path: topic + '/1-old name.pdf' },
  sync: { zotero: { status: 'linked', key: 'K1' } },
  provenance: { managed_by: 'lit-hub' },
});

// 模拟 Zotero 自动重命名链接文件
const renamed = 'A - 2020 - old name.pdf';
fs.renameSync(pdf, path.join(root, topic, renamed));
assert.equal(scanLibrary(root).missingMeta, 1, '改名后应缺 meta');

const r = relinkMetas(root);
assert.equal(r.relinked.length, 1, '应重挂 1 篇');
assert.equal(r.unmatched.length, 0, '不应有对不上的');
const meta = readMeta(root, topic, renamed);
assert.ok(meta, '新文件名下应有 meta');
assert.equal(meta.identity.sha256, sha, 'sha 保持');
assert.equal(meta.archive.local_path, topic + '/' + renamed, 'local_path 已更新');
assert.equal(meta.archive.renamed_from, topic + '/1-old name.pdf', '记录原名');
assert.equal(meta.sync.zotero.key, 'K1', '同步状态保留');
assert.equal(scanLibrary(root).missingMeta, 0, '修复后不缺 meta');
assert.equal(fs.existsSync(path.join(root, topic, '1-old name.meta.json')), false, '孤立 meta 已清');

// 内容对不上时不动
fs.writeFileSync(path.join(root, topic, '2-lonely.pdf'), '%PDF-1.4 other');
const r2 = relinkMetas(root);
assert.equal(r2.relinked.length, 0, '无对应 meta 不误挂');
assert.equal(r2.unmatched.length, 1, '记为 unmatched');

fs.rmSync(root, { recursive: true, force: true });
console.log('全部通过');
