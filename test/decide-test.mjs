// 决定接口的纯本地部分：跳过 / 恢复 / 未知决定（上传与建条目要联网，不在这里测）
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-decide-home-'));

const { decidePaper } = await import('../dist/decide.js');
const { readMeta } = await import('../dist/library.js');

const root = mkdtempSync(join(tmpdir(), 'lit-hub-decide-'));
const topic = '专题A';
mkdirSync(join(root, topic), { recursive: true });
const name = '1-测试文献.pdf';
writeFileSync(join(root, topic, name), 'x');
writeFileSync(join(root, topic, '1-测试文献.meta.json'), JSON.stringify({
  schema_version: 1,
  identity: { title: '测试文献', sha256: 'a'.repeat(64) },
  archive: { archive_no: '1', topic, category: '传热', local_path: join(root, topic, name) },
  sync: { zotero: null, ima: null },
  provenance: { managed_by: 'lit-hub', source: 'inbox' },
}));

let pass = 0;
let fail = 0;
const t = (label, ok) => {
  if (ok) {
    pass += 1;
  } else {
    fail += 1;
    console.log('FAILED:', label);
  }
};

// 跳过（两个平台各一次）
let r = await decidePaper(root, topic, name, 'zotero', 'skip');
t('zotero skip 返回 ok', r.ok === true);
let m = readMeta(root, topic, name);
t('zotero skip 写了 decided_at', !!m.sync.zotero.decided_at);
t('zotero skip 状态是 skipped', m.sync.zotero.status === 'skipped');

r = await decidePaper(root, topic, name, 'ima', 'skip');
t('ima skip 返回 ok', r.ok === true);
m = readMeta(root, topic, name);
t('ima skip 写了 decided_at', !!m.sync.ima.decided_at);
t('两个平台互不影响', !!m.sync.zotero.decided_at && !!m.sync.ima.decided_at);

// 恢复
r = await decidePaper(root, topic, name, 'zotero', 'retry');
t('retry 返回 ok', r.ok === true);
m = readMeta(root, topic, name);
t('retry 清空 zotero 状态', m.sync.zotero === null);
t('retry 不动 ima', !!m.sync.ima.decided_at);

// 未知决定
r = await decidePaper(root, topic, name, 'zotero', 'whatever');
t('未知决定返回错误', r.ok === false && /未知决定/.test(r.error || ''));

// 缺 meta
const r2 = await decidePaper(root, topic, '2-不存在.pdf', 'zotero', 'skip');
t('缺 meta 返回错误', r2.ok === false && /meta/.test(r2.error || ''));

// 平台名归一
r = await decidePaper(root, topic, name, 'ZOTERO', 'skip');
m = readMeta(root, topic, name);
t('非法平台名落到 zotero', r.ok === true && !!m.sync.zotero.decided_at);

// 落盘是合法 JSON（防截断）
const raw = readFileSync(join(root, topic, '1-测试文献.meta.json'), 'utf8');
t('meta 是合法 JSON', (() => { try { JSON.parse(raw); return true } catch { return false } })());

rmSync(root, { recursive: true, force: true });
console.log(`${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
