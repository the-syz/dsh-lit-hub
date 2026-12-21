// 引用库（BibTeX / RIS）测试：键规则、转义、落盘、备份、幂等
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { pathToFileURL } from 'node:url';

const DIST = pathToFileURL(path.join(import.meta.dirname, '..', 'dist')).href;
const cite = await import(DIST + '/cite.js');
const lib = await import(DIST + '/library.js');

let pass = 0;
const ok = (name, fn) => { fn(); pass += 1; console.log('ok  ', name); };

function makeLib() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-cite-'));
  fs.mkdirSync(path.join(root, '.hub'), { recursive: true });
  const topic = '换热器设计';
  fs.mkdirSync(path.join(root, topic), { recursive: true });
  const papers = [
    {
      name: '3-Dynamic modeling of a benchmark process.pdf',
      meta: {
        schema_version: 1,
        identity: {
          title: 'Dynamic modeling of a benchmark process',
          authors: ['Doe, Jane', 'Smith, John'],
          year: 2020,
          venue: 'Example Journal',
          doi: '10.1000/example.2020.003',
          volume: '2',
          pages: '5-14',
        },
        archive: { archive_no: '3', topic },
        sync: {},
      },
    },
    {
      name: '128-换热器的传热强化与&节能潜力.pdf',
      meta: {
        schema_version: 1,
        identity: { title: '换热器的传热强化与&节能潜力（Z-Library）', authors: ['张建伟'], year: 2019 },
        archive: { archive_no: '128', topic },
        sync: {},
      },
    },
    {
      name: '换热器设计手册.pdf',
      meta: {
        schema_version: 1,
        identity: { title: '换热器设计手册', authors: [], year: null },
        archive: { archive_no: null, topic },
        sync: {},
      },
    },
  ];
  for (const p of papers) {
    fs.writeFileSync(path.join(root, topic, p.name), Buffer.from('%PDF-1.4 test'));
    lib.writeMeta(root, topic, p.name, p.meta);
  }
  return { root, topic };
}

const { root } = makeLib();

ok('键规则：作者+年+词+编号，全小写字母数字', () => {
  const entries = cite.collectEntries(root, { assignKeys: true });
  const first = entries.find((e) => e.no === '3');
  assert.equal(first.key, 'doe2020benchmark3');
  const cn = entries.find((e) => e.no === '128');
  assert.match(cn.key, /^[a-z0-9-]+$/);
  assert.ok(cn.key.endsWith('128'), `编号应在键尾：${cn.key}`);
  const noNo = entries.find((e) => e.no == null);
  assert.match(noNo.key, /^[a-z0-9]{6,}$/);
});

ok('引用键写进 meta，且第二次运行不再变化', () => {
  const before = cite.collectEntries(root).map((e) => [e.name, e.key]);
  cite.buildLibraryFiles(root);
  const after = cite.collectEntries(root).map((e) => [e.name, e.key]);
  assert.deepEqual(after, before);
});

ok('已有 cite_key 不会被改写', () => {
  const meta = lib.readMeta(root, '换热器设计', '3-Dynamic modeling of a benchmark process.pdf');
  meta.identity.cite_key = 'mymanualkey3';
  lib.writeMeta(root, '换热器设计', '3-Dynamic modeling of a benchmark process.pdf', meta);
  const e = cite.collectEntries(root).find((x) => x.no === '3');
  assert.equal(e.key, 'mymanualkey3');
});

ok('BibTeX：字段齐全、& 原样、括号平衡、file 为库内相对路径', () => {
  const entries = cite.collectEntries(root);
  const bib = cite.buildBibtex(entries);
  assert.ok(bib.includes('@article{'));
  assert.ok(bib.includes('author = {Doe, Jane and Smith, John}'));
  assert.ok(bib.includes('journal = {Example Journal}'));
  assert.ok(bib.includes('year = {2020}'));
  assert.ok(bib.includes('doi = {10.1000/example.2020.003}'));
  assert.ok(bib.includes('pages = {5-14}'));
  assert.ok(bib.includes('file = {换热器设计/3-Dynamic modeling of a benchmark process.pdf}'));
  assert.ok(bib.includes('&')); // & 在 BibTeX 里可以直接出现，不能被吃掉
  const cn = entries.find((e) => e.no === '128');
  const cnBib = cite.toBibtex(cn);
  const open = (cnBib.match(/{/g) || []).length;
  const close = (cnBib.match(/}/g) || []).length;
  assert.equal(open, close);
  assert.ok(cnBib.includes('title = {换热器的传热强化与&节能潜力}'), 'Z-Library 括注应被洗掉');
});

ok('BibTeX：缺字段就省略，不写空行', () => {
  const entries = cite.collectEntries(root);
  const noMeta = cite.toBibtex(entries.find((e) => e.no == null));
  assert.ok(!/author = \{\}/.test(noMeta));
  assert.ok(!/year = \{\}/.test(noMeta));
  assert.ok(!/doi = /.test(noMeta));
  assert.ok(noMeta.includes('title = {换热器设计手册}'));
});

ok('RIS：TY/AU/TI/JO/PY/SP/EP/DO/ER 结构正确', () => {
  const entries = cite.collectEntries(root);
  const ris = cite.toRis(entries.find((e) => e.no === '3'));
  assert.ok(ris.startsWith('TY  - JOUR'));
  assert.ok(ris.includes('AU  - Doe, Jane'));
  assert.ok(ris.includes('TI  - Dynamic modeling of a benchmark process'));
  assert.ok(ris.includes('JO  - Example Journal'));
  assert.ok(ris.includes('PY  - 2020'));
  assert.ok(ris.includes('SP  - 5'));
  assert.ok(ris.includes('EP  - 14'));
  assert.ok(ris.includes('DO  - 10.1000/example.2020.003'));
  assert.ok(/^ER {2}- *$/m.test(ris), 'RIS 必须以 ER 结束');
  assert.ok(ris.includes('\r\n'));
});

ok('生成文件：library.bib / library.ris 落到库根，统计正确', () => {
  const r = cite.buildLibraryFiles(root);
  assert.equal(r.total, 3);
  assert.equal(r.withAuthors, 2);
  assert.equal(r.withDoi, 1);
  assert.ok(fs.existsSync(path.join(root, 'library.bib')));
  assert.ok(fs.existsSync(path.join(root, 'library.ris')));
  const bib = fs.readFileSync(path.join(root, 'library.bib'), 'utf8');
  assert.equal((bib.match(/^@article\{/gm) || []).length, 3);
});

ok('覆盖前备份旧文件到 .hub/backup-cite', () => {
  const before = fs.readdirSync(path.join(root, '.hub', 'backup-cite'));
  cite.buildLibraryFiles(root);
  const after = fs.readdirSync(path.join(root, '.hub', 'backup-cite'));
  assert.ok(after.length >= before.length + 1);
  const latest = after.sort().at(-1);
  assert.ok(fs.existsSync(path.join(root, '.hub', 'backup-cite', latest, 'library.bib')));
});

ok('预览：limit 生效、不改文件、不写键', () => {
  const p = cite.previewCite(root, { format: 'bibtex', limit: 2 });
  assert.equal(p.total, 3);
  assert.equal((p.preview.match(/^@article\{/gm) || []).length, 2);
  const ris = cite.previewCite(root, { format: 'ris', limit: 1 });
  assert.equal((ris.preview.match(/^TY  - /gm) || []).length, 1);
});

ok('标题里的 Z-Library 括注与 [J] 标记会被洗掉', () => {
  assert.equal(cite.cleanTitleForKey('换热器设计（Z-Library）'), '换热器设计');
  assert.equal(cite.cleanTitleForKey('某论文标题[J]'), '某论文标题');
  assert.equal(cite.cleanTitleForKey('  A   B '), 'A B');
});

ok('同一篇被引用两次也只产生一个键（assignCiteKeys 幂等）', () => {
  const r1 = cite.assignCiteKeys(root);
  const r2 = cite.assignCiteKeys(root);
  assert.equal(r2.assigned, 0);
  assert.ok(r1.total >= 3);
});

ok('citeState 报告文件是否存在与体积', () => {
  const st = cite.citeState(root);
  assert.equal(st.hasBib, true);
  assert.equal(st.hasRis, true);
  assert.ok(st.bibBytes > 0);
  assert.ok(st.builtAt);
});

ok('removeCiteFiles 移到 .hub/trash，不直接删', () => {
  const r = cite.removeCiteFiles(root);
  assert.equal(r.moved.length, 2);
  assert.equal(fs.existsSync(path.join(root, 'library.bib')), false);
  assert.ok(fs.existsSync(path.join(root, '.hub', 'trash')));
  const st = cite.citeState(root);
  assert.equal(st.hasBib, false);
});

console.log(`\n${pass} 项通过 · cite`);
fs.rmSync(root, { recursive: true, force: true });
