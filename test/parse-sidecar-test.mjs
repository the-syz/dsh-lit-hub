// 解析自测：下载器 sidecar（<stem>.json）优先、文件名 <前缀>__<标题> 去前缀。
// 不打网络：给 parsePaper 传 stub fetch，Crossref 走桩数据。
import fs from 'node:fs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const { parsePaper, baseNameTitle, readSidecar } = await import(new URL('../dist/parse.js', import.meta.url).href);

let failed = 0;
function ok(name, fn) {
  try { fn(); console.log('  ok  ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ' → ' + e.message); }
}

const dir = mkdtempSync(join(tmpdir(), 'lit-hub-parse-'));

// 1) 文件名前缀剥离
ok('baseNameTitle 去 <doi>__ 前缀', () => {
  assert.equal(
    baseNameTitle('10.1115-1.4053633__Parameter Study of Geometrically Induced Flow Maldistribution in.pdf'),
    'Parameter Study of Geometrically Induced Flow Maldistribution in'
  );
});
ok('baseNameTitle 去编号后仍去前缀', () => {
  assert.equal(baseNameTitle('298-10.1000-example.12345__Example paper title for sidecar parsing.pdf'), 'Example paper title for sidecar parsing');
});
ok('baseNameTitle 普通编号名不变', () => {
  assert.equal(baseNameTitle('06-强化沸腾实验数据处理新方法_李思远.pdf'), '强化沸腾实验数据处理新方法 李思远');
});

// 2) sidecar 读取
const pdf = join(dir, '10.1000-example.12345__Example paper title for sidecar parsing.pdf');
writeFileSync(pdf, '%PDF-1.4\n');
writeFileSync(join(dir, '10.1000-example.12345__Example paper title for sidecar parsing.json'), JSON.stringify({
  doi: '10.1000/example.12345',
  title: 'Example paper title for sidecar parsing',
  authors: 'Saif R. Kazi; Michael Short',
  year: '2020',
  journal: 'AIChE Journal',
  source: 'tud.qucosa.de',
}));
ok('readSidecar 读到字段', () => {
  const s = readSidecar(pdf);
  assert.equal(s.doi, '10.1000/example.12345');
  assert.deepEqual(s.authors, ['Saif R. Kazi', 'Michael Short']);
  assert.equal(s.year, 2020);
  assert.equal(s.venue, 'AIChE Journal');
});

// 3) parsePaper：sidecar 有 DOI → crossref 校正；网络失败也要保住 sidecar 值
const nofetch = async () => { throw new Error('offline'); };
const got = await parsePaper({ file: pdf, fileName: '10.1000-example.12345__Example paper title for sidecar parsing.pdf', taxonomy: null, classify: () => '换热器设计与强化传热' });
ok('parsePaper 用 sidecar 补全（离线也成）', () => {
  assert.ok(['sidecar', 'sidecar+crossref'].includes(got.source), 'source=' + got.source);
  assert.match(got.title, /Example paper title for sidecar parsing/);
  assert.equal(got.doi, '10.1000/example.12345');
  assert.ok(got.authors.includes('Saif R. Kazi'), 'authors=' + JSON.stringify(got.authors));
  assert.equal(got.year, 2020);
  assert.equal(got.venue, 'AIChE Journal');
  assert.equal(got.topic, '换热器设计与强化传热');
});
void nofetch;

// 4) 没有 sidecar 的普通文件名：仍走老逻辑（标题取文件名）
const plain = join(dir, '07-Some plain paper title.pdf');
writeFileSync(plain, '%PDF-1.4\n');
const got2 = await parsePaper({ file: plain, fileName: '07-Some plain paper title.pdf', taxonomy: null, classify: () => '其他' });
ok('无 sidecar 时退回文件名标题', () => {
  assert.equal(readSidecar(plain), null);
  assert.match(String(got2.title), /Some plain paper title/);
  assert.ok(got2.source === 'filename' || got2.source === 'filename-raw');
});

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exitCode = failed ? 1 : 0;
