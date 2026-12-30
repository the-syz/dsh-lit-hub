// 元数据补齐的纯函数与备份测试（不联网、不动真库）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { pathToFileURL } from 'node:url';

const DIST = pathToFileURL(path.join(import.meta.dirname, '..', 'dist')).href;
const { missingFields, needsBackfill, zoteroToFields, mergeFields, titleScore, titlePrefixOf, backupMetas, countNeedBackfill, parseManualRows, applyManualMeta, listNeedBackfill } = await import(DIST + '/backfill.js');
const lib = await import(DIST + '/library.js');

let pass = 0;
const ok = (name, fn) => { fn(); pass += 1; console.log('ok  ', name); };

ok('missingFields 报出空字段', () => {
  const m = missingFields({ identity: { authors: ['A'], year: 2020, tags: [] } });
  assert.equal(m.authors, undefined);
  assert.equal(m.year, undefined);
  assert.equal(m.tags, true);
  assert.equal(m.venue, true);
});

ok('needsBackfill：缺作者或缺年份就需要', () => {
  assert.equal(needsBackfill({ identity: { authors: ['A'] } }), true);
  assert.equal(needsBackfill({ identity: { year: 2020 } }), true);
  assert.equal(needsBackfill({ identity: { authors: ['A'], year: 2020 } }), false);
  assert.equal(needsBackfill({ identity: {} }), true);
  assert.equal(needsBackfill({}), true);
});

ok('zoteroToFields：creators/date/DOI/期刊/卷页/摘要/标签', () => {
  const f = zoteroToFields({
    creators: [{ lastName: 'Doe', firstName: 'Jane' }, { lastName: 'Smith', firstName: 'John' }, { name: '某机构' }],
    date: '2020-05-01 2020',
    DOI: '10.1000/example.2020.003',
    publicationTitle: 'Example Journal',
    volume: '2',
    pages: '5',
    abstractNote: 'abstract text',
    tags: [{ tag: '换热器' }, { tag: ' ' }, { tag: 'fouling' }],
  });
  assert.deepEqual(f.authors, ['Doe, Jane', 'Smith, John', '某机构']);
  assert.equal(f.year, 2020);
  assert.equal(f.venue, 'Example Journal');
  assert.equal(f.doi, '10.1000/example.2020.003');
  assert.equal(f.volume, '2');
  assert.equal(f.pages, '5');
  assert.equal(f.tags.length, 2);
});

ok('zoteroToFields：空数据都是 null，N/A 视为空', () => {
  const f = zoteroToFields({ DOI: 'N/A', date: '', creators: [] });
  assert.equal(f.authors, null);
  assert.equal(f.year, null);
  assert.equal(f.doi, null);
  assert.equal(zoteroToFields(null).authors, null);
});

ok('mergeFields：只填空，不覆盖已有值', () => {
  const meta = { identity: { title: '旧标题', authors: ['原有作者'], year: 1999, doi: '' } };
  const { meta: next, filled } = mergeFields(meta, { authors: ['新作者'], year: 2020, doi: '10.1/x', venue: 'J' }, 'zotero');
  assert.deepEqual(next.identity.authors, ['原有作者']);
  assert.equal(next.identity.year, 1999);
  assert.equal(next.identity.doi, '10.1/x');
  assert.equal(next.identity.venue, 'J');
  assert.deepEqual(filled.sort(), ['doi', 'venue']);
  assert.deepEqual(next.identity.meta_source, ['zotero']);
  assert.equal(meta.identity.doi, '', '原对象不应被改');
});

ok('mergeFields：多次来源累加，不重复', () => {
  let { meta } = mergeFields({ identity: { title: 't' } }, { authors: ['A'] }, 'zotero');
  ({ meta } = mergeFields(meta, { doi: '10.1/y' }, 'zotero'));
  ({ meta } = mergeFields(meta, { venue: 'J' }, 'crossref-title'));
  assert.deepEqual(meta.identity.meta_source, ['zotero', 'crossref-title']);
});

ok('titleScore：双向覆盖，长度差异不虚高', () => {
  const q = 'Interpretable intelligent fault diagnosis for rotating machinery';
  assert.ok(titleScore(q, 'Interpretable intelligent fault diagnosis for rotating machinery') > 0.85);
  assert.ok(titleScore(q, 'A dataset of Ensifera') < 0.1);
  assert.equal(titleScore('', 'x'), 0);
  assert.equal(titleScore('换热器', '换热器'), 1);
  assert.ok(titleScore('管壳式换热器内部流场数值模拟', '管壳式换热器内部流场三维数值模拟') > 0.7);
  assert.ok(titleScore('管壳式换热器内部流场数值模拟', '换热设备结垢机理分析与高效除垢防垢方案') < 0.15);
});

ok('titlePrefixOf：较长题名被截成不到一半时仍识别为可修复的前缀', () => {
  const full = 'A model-based method for visualisation monitoring and diagnosis of fouling in heat exchangers';
  assert.equal(titlePrefixOf('A model-based method for visualisation', full), true);
  assert.equal(titlePrefixOf('A model-based method for visualisation monitoring', full), true);
  assert.equal(titlePrefixOf('A model-based method', full), false);
  assert.equal(titlePrefixOf('visualisation monitoring', full), false);
});

function makeLib(root) {
  const seed = [{ topic: '换热器', no: '1', title: 'Alpha', meta: true }, { topic: '换热器', no: '2', title: 'Beta', meta: false }];
  for (const s of seed) {
    fs.mkdirSync(path.join(root, s.topic), { recursive: true });
    const stem = `${s.no}-${s.title}`;
    fs.writeFileSync(path.join(root, s.topic, stem + '.pdf'), '%PDF-1.4\n');
    if (s.meta) {
      fs.writeFileSync(path.join(root, s.topic, stem + '.meta.json'), JSON.stringify({
        schema_version: 1,
        identity: { title: s.title, sha256: 'x' },
        archive: { archive_no: s.no, topic: s.topic, local_path: `library/${s.topic}/${stem}.pdf` },
        sync: { zotero: null, ima: null, obsidian: null },
        provenance: { managed_by: 'lit-hub' },
      }, null, 2));
    }
  }
  fs.mkdirSync(path.join(root, '.hub'), { recursive: true });
}

ok('backupMetas：只备份有 meta 的，落到 .hub/backup-meta/<stamp>/<专题>/', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-backfill-'));
  makeLib(root);
  const r = backupMetas(root, 'TEST-STAMP');
  assert.equal(r.count, 1);
  assert.ok(r.dir.endsWith(path.join('.hub', 'backup-meta', 'TEST-STAMP')));
  assert.ok(fs.existsSync(path.join(r.dir, '换热器', '1-Alpha.meta.json')));
  fs.rmSync(root, { recursive: true, force: true });
});

ok('countNeedBackfill：按缺字段计，不按缺 meta 计', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-backfill-'));
  makeLib(root);
  assert.equal(countNeedBackfill(root), 1, '只算有 meta 但缺字段的那篇');
  fs.rmSync(root, { recursive: true, force: true });
});


ok('parseManualRows：竖线 / tab / 中文顿号 / 注释行', () => {
  const rows = parseManualRows(
    '14 | 王东, 田浩 | 2019 | 价值工程 | 10.14018/j.cnki.cn13-1085/n.2019.04.036\n'
    + '# 这一行是注释\n'
    + 'abc | x\n'
    + '197\t张三、李四\t2008\t化工学报\n'
    + '3 | 只有作者\n',
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].authors, ['王东', '田浩']);
  assert.equal(rows[0].year, 2019);
  assert.equal(rows[0].venue, '价值工程');
  assert.deepEqual(rows[1].authors, ['张三', '李四']);
  assert.equal(rows[1].year, 2008);
  assert.equal(rows[2].year, null);
  assert.equal(rows[2].venue, null);
});

ok('applyManualMeta：按编号写回，编号不存在时列进 notFound', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-manual-'));
  makeLib(root);
  const r = applyManualMeta(root, '1 | 王东, 田浩 | 2019 | 价值工程\n999 | 某人 | 2000 | 某刊');
  assert.equal(r.parsed, 2);
  assert.equal(r.updated, 1);
  assert.deepEqual(r.notFound, ['999']);
  const meta = lib.readMeta(root, '换热器', '1-Alpha.pdf');
  assert.deepEqual(meta.identity.authors, ['王东', '田浩']);
  assert.equal(meta.identity.year, 2019);
  assert.deepEqual(meta.identity.meta_source, ['manual']);
  fs.rmSync(root, { recursive: true, force: true });
});

ok('listNeedBackfill：给出编号/标题/专题，按编号排序', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-need-'));
  makeLib(root);
  const rows = listNeedBackfill(root);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].no, '1');
  assert.equal(rows[0].title, 'Alpha');
  assert.equal(rows[0].topic, '换热器');
  fs.rmSync(root, { recursive: true, force: true });
});

console.log(`\n${pass} 项全部通过`);
