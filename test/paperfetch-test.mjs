import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectPaperFetch, paperFetchConfigPath, syncInboxDir } from '../dist/paperfetch.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(['ok', name]);
  } catch (err) {
    results.push(['fail', name + ' → ' + (err && err.message)]);
  }
}

function fixture({ config, library = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'lit-hub-pfhome-'));
  const root = mkdtempSync(join(tmpdir(), 'lit-hub-pflib-'));
  if (!library) rmSync(root, { recursive: true, force: true });
  const dir = join(home, 'skills', 'paper-fetch');
  mkdirSync(dir, { recursive: true });
  if (config !== undefined) {
    writeFileSync(join(dir, 'config.json'), typeof config === 'string' ? config : JSON.stringify(config, null, 2), 'utf8');
  }
  return { home, root, dir };
}

check('未安装时 detect 返回 installed:false', () => {
  const home = mkdtempSync(join(tmpdir(), 'lit-hub-pfhome-'));
  const info = detectPaperFetch({ home, root: 'C:/x' });
  assert.equal(info.installed, false);
  assert.equal(syncInboxDir('C:/x', { home }).skipped, 'not-installed');
});

check('inbox_dir 一致时不改写', () => {
  const { home, root } = fixture({ config: { inbox_dir: '' } });
  const wanted = join(root, '收件箱');
  writeFileSync(paperFetchConfigPath(home), JSON.stringify({ inbox_dir: wanted, email: 'a@b.c' }, null, 2), 'utf8');
  const before = readFileSync(paperFetchConfigPath(home), 'utf8');
  const r = syncInboxDir(root, { home });
  assert.equal(r.skipped, 'up-to-date');
  assert.equal(readFileSync(paperFetchConfigPath(home), 'utf8'), before);
});

check('路径不同的目录形式也算一致（反斜杠 / 尾斜杠）', () => {
  const { home, root } = fixture({ config: {} });
  const slashed = join(root, '收件箱').replace(/\//g, '\\').replace(/\\/g, '/') + '/';
  writeFileSync(paperFetchConfigPath(home), JSON.stringify({ inbox_dir: slashed }), 'utf8');
  assert.equal(detectPaperFetch({ home, root }).matched, true);
});

check('路径过期时改写为 <库根>/收件箱，并保留其它设置', () => {
  const { home, root } = fixture({ config: { inbox_dir: 'D:/old/inbox', scihub_enabled: true, retries: 2 } });
  const r = syncInboxDir(root, { home });
  assert.equal(r.updated, true);
  const cfg = JSON.parse(readFileSync(paperFetchConfigPath(home), 'utf8'));
  assert.equal(cfg.inbox_dir, join(root, '收件箱').replace(/\\/g, '/'));
  assert.equal(cfg.scihub_enabled, true);
  assert.equal(cfg.retries, 2);
});

check('改写后再次运行是幂等的', () => {
  const { home, root } = fixture({ config: { inbox_dir: 'D:/old/inbox' } });
  syncInboxDir(root, { home });
  const second = syncInboxDir(root, { home });
  assert.equal(second.skipped, 'up-to-date');
});

check('dryRun 只报告不写盘', () => {
  const { home, root } = fixture({ config: { inbox_dir: 'D:/old/inbox' } });
  const before = readFileSync(paperFetchConfigPath(home), 'utf8');
  const r = syncInboxDir(root, { home, dryRun: true });
  assert.equal(r.skipped, 'would-update');
  assert.equal(readFileSync(paperFetchConfigPath(home), 'utf8'), before);
});

check('配置是坏 JSON 时不抛错、也不写盘', () => {
  const { home, root } = fixture({ config: '{ this is not json' });
  const r = syncInboxDir(root, { home });
  assert.equal(r.ok, false);
  assert.equal(r.skipped, 'bad-config');
  assert.equal(readFileSync(paperFetchConfigPath(home), 'utf8'), '{ this is not json');
});

check('没有库根直接跳过', () => {
  const { home } = fixture({ config: { inbox_dir: 'D:/old/inbox' } });
  assert.equal(syncInboxDir('', { home }).skipped, 'no-root');
});

check('库根目录不存在时也会建出收件箱', () => {
  const { home, root } = fixture({ config: { inbox_dir: 'D:/old/inbox' }, library: false });
  const r = syncInboxDir(root, { home });
  assert.equal(r.updated, true);
  const cfg = JSON.parse(readFileSync(paperFetchConfigPath(home), 'utf8'));
  assert.equal(cfg.inbox_dir, join(root, '收件箱').replace(/\\/g, '/'));
});

const failed = results.filter(([s]) => s === 'fail');
for (const [state, name] of results) console.log(state === 'ok' ? 'ok   ' + name : 'FAIL ' + name);
console.log(`\n${results.length - failed.length} pass / ${failed.length} fail`);
process.exitCode = failed.length ? 1 : 0;
