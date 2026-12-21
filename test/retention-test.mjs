// 存储清理自测：按目录名前缀日期整目录删除，新目录不动，dryRun 不删。
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const home = mkdtempSync(join(tmpdir(), 'lit-hub-ret-home-'));
process.env.DSH_HOME = home;

const R = await import(new URL('../dist/retention.js', import.meta.url).href);
const root = mkdtempSync(join(tmpdir(), 'lit-hub-ret-lib-'));

let failed = 0;
function ok(name, fn) {
  try { fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ' → ' + e.message); }
}
function put(rel, bytes = 100) {
  const p = join(root, '.hub', rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, Buffer.alloc(bytes, 1));
}

// 老目录（2020 年）/ 新目录（今天）/ 没有日期的目录
put('ingested/2020-01-02/a.pdf', 1000);
put('ingested/2020-01-02/a.json', 50);
put('ingested/2999-01-01/b.pdf', 2000);
put('trash/2020-06-06-x/c.pdf', 3000);
put('trash/2999-01-01-d/e.pdf', 500);
put('backup-meta/2020-01-01T00-00-00-000Z/f.json', 700);
put('backup-cite/2020-01-01T00-00-00-000Z/g.bib', 900);
mkdirSync(join(root, '.hub', 'ingested', 'manual-folder'), { recursive: true });

ok('默认保留天数', () => {
  const r = R.readRetention();
  assert.equal(r.ingestedDays, 30);
  assert.equal(r.backupCiteDays, 14);
});

ok('usage 统计到字节与目录数', () => {
  const u = R.storageUsage(root);
  assert.equal(u.areas.ingested.files, 3);
  assert.ok(u.areas.ingested.bytes >= 3050);
  assert.ok(u.areas.trash.folders >= 2);
  assert.ok(u.totalBytes > 8000);
});

ok('dryRun 只统计不删', () => {
  const r = R.runCleanup(root, { now: new Date('2026-11-20T00:00:00Z').getTime(), dryRun: true });
  assert.ok(r.removed.length >= 4);
  assert.ok(r.freed > 5000);
  assert.ok(existsSync(join(root, '.hub', 'ingested', '2020-01-02')));
});

ok('真清理：删老目录、留新目录与无日期目录', () => {
  const r = R.runCleanup(root, { now: new Date('2026-11-20T00:00:00Z').getTime() });
  assert.ok(r.freed > 5000);
  assert.equal(existsSync(join(root, '.hub', 'ingested', '2020-01-02')), false);
  assert.equal(existsSync(join(root, '.hub', 'trash', '2020-06-06-x')), false);
  assert.equal(existsSync(join(root, '.hub', 'backup-meta', '2020-01-01T00-00-00-000Z')), false);
  assert.equal(existsSync(join(root, '.hub', 'backup-cite', '2020-01-01T00-00-00-000Z')), false);
  assert.ok(existsSync(join(root, '.hub', 'ingested', '2999-01-01')));
  assert.ok(existsSync(join(root, '.hub', 'trash', '2999-01-01-d')));
  assert.ok(existsSync(join(root, '.hub', 'ingested', 'manual-folder')));
});

ok('保存保留天数', () => {
  const r = R.saveRetention({ trashDays: 7 });
  assert.equal(r.trashDays, 7);
  assert.equal(R.readRetention().trashDays, 7);
});

ok('非法天数回落默认', () => {
  const r = R.readRetention({ retention: { ingestedDays: -5, trashDays: 'abc', backupMetaDays: 9999 } });
  assert.equal(r.ingestedDays, 30);
  assert.equal(r.trashDays, 30);
  assert.equal(r.backupMetaDays, 14);
});

ok('formatBytes', () => {
  assert.equal(R.formatBytes(512), '512 B');
  assert.equal(R.formatBytes(2048), '2 KB');
  assert.equal(R.formatBytes(5 * 1024 * 1024), '5.0 MB');
});

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exitCode = failed ? 1 : 0;
