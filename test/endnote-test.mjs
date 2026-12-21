import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-enhome-'));

const {
  endnoteSettings,
  saveEndnoteSettings,
  endnoteSdbPath,
  endnoteStatus,
  parseEndnoteXml,
  importEndnoteXml,
  searchEndnote,
  exportEndnoteRis,
} = await import('../dist/endnote.js');

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(['ok', name]);
  } catch (err) {
    results.push(['fail', name + ' → ' + (err && err.message)]);
  }
}

function libraryFixture() {
  const root = mkdtempSync(join(tmpdir(), 'lit-hub-enlib-'));
  const topic = '换热器设计与强化传热';
  mkdirSync(join(root, topic), { recursive: true });
  const paper = (no, title, authors, year, venue, doi) => {
    const name = `${no}-${title}.pdf`;
    writeFileSync(join(root, topic, name), '%PDF-1.4 fake', 'utf8');
    const meta = {
      schema_version: 1,
      identity: { title, authors, year, venue, doi, sha256: 'a'.repeat(64), cite_key: '', tags: [] },
      archive: { archive_no: String(no), topic, local_path: `${topic}/${name}` },
      sync: { zotero: null, ima: null, obsidian: null },
    };
    writeFileSync(join(root, topic, name.replace(/\.pdf$/, '.meta.json')), JSON.stringify(meta, null, 2) + '\n', 'utf8');
    return { name, meta };
  };
  paper(3, 'Dynamic modeling of a benchmark process', ['Jane Doe'], 2020, 'Example Journal', '10.1000/example.2020.003');
  paper(8, 'Heat transfer analysis in thermal entrance region', ['Basim O. Hasan'], 2012, 'APJ', '10.1002/apj.1698');
  return { root, topic };
}

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<xml><records>
  <record>
    <rec-number>11</rec-number>
    <ref-type name="Journal Article">17</ref-type>
    <contributors><authors><author><style face="normal">Doe, Jane</style></author></authors></contributors>
    <titles><title><style face="normal">Dynamic modeling of a benchmark process</style></title><secondary-title>Example Journal</secondary-title></titles>
    <volume>2</volume><number>5</number><pages>1-10</pages>
    <dates><year>2020</year></dates>
    <electronic-resource-num>10.1000/example.2020.003</electronic-resource-num>
    <keywords><keyword>tube rupture</keyword></keywords>
    <urls><pdf-urls><url>internal-pdf://0A1B2C/Dynamic.pdf</url></pdf-urls></urls>
  </record>
  <record>
    <rec-number>12</rec-number>
    <ref-type name="Journal Article">17</ref-type>
    <contributors><authors><author>Unrelated, Person</author></authors></contributors>
    <titles><title>Some entirely unrelated paper</title><secondary-title>Other Journal</secondary-title></titles>
    <dates><year>1999</year></dates>
    <electronic-resource-num>10.9999/none</electronic-resource-num>
  </record>
</records></xml>`;

const { root, topic } = libraryFixture();

check('settings 默认空值', () => {
  assert.deepEqual(endnoteSettings(), { libraryPath: '', xmlPath: '' });
});

check('saveEndnoteSettings 拒绝非 .enl', () => {
  assert.throws(() => saveEndnoteSettings({ libraryPath: 'C:/x/foo.pdf' }), /\.enl/);
});

check('endnoteSdbPath 按 skill 规则生成 .Data/sdb/sdb.eni', () => {
  const p = endnoteSdbPath('E:/Data/My.Library.enl');
  assert.match(p.replace(/\\/g, '/'), /My\.Library\.Data\/sdb\/sdb\.eni$/);
});

check('parseEndnoteXml 解析常用字段', () => {
  const recs = parseEndnoteXml(XML);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].recNumber, 11);
  assert.equal(recs[0].refType, 'Journal Article');
  assert.equal(recs[0].title, 'Dynamic modeling of a benchmark process');
  assert.deepEqual(recs[0].authors, ['Doe, Jane']);
  assert.equal(recs[0].year, '2020');
  assert.equal(recs[0].journal, 'Example Journal');
  assert.equal(recs[0].doi, '10.1000/example.2020.003');
  assert.equal(recs[0].pdf, 'Dynamic.pdf');
  assert.deepEqual(recs[0].keywords, ['tube rupture']);
});

check('importEndnoteXml 建索引并按 DOI/标题对上本地', () => {
  const xmlPath = join(tmpdir(), `lit-hub-en-${Date.now()}.xml`);
  writeFileSync(xmlPath, XML, 'utf8');
  saveEndnoteSettings({ xmlPath });
  const r = importEndnoteXml(root);
  assert.equal(r.count, 2);
  assert.equal(r.matched, 1);
  const st = endnoteStatus(root);
  assert.equal(st.index.count, 2);
  assert.equal(st.index.matched, 1);
  assert.equal(st.xml.exists, true);
});

check('searchEndnote 关键词检索与匹配标记', () => {
  const r = searchEndnote(root, 'benchmark');
  assert.equal(r.total, 1);
  assert.equal(r.items[0].recNumber, 11);
  assert.equal(String(r.items[0].matched.no), '3');
  assert.equal(searchEndnote(root, 'nonexistentword').total, 0);
});

check('exportEndnoteRis 生成可导入的 RIS 并支持选中条目', () => {
  const out = join(root, 'endnote-import.ris');
  const r = exportEndnoteRis(root, { path: out });
  assert.equal(r.count, 2);
  assert.ok(existsSync(out));
  const txt = readFileSync(out, 'utf8');
  assert.match(txt, /TY  - JOUR/);
  assert.match(txt, /DO  - 10\.1000\/example\.2020\.003/);
  assert.match(txt, /ER  - /);
  const one = exportEndnoteRis(root, { path: join(root, 'one.ris'), items: [{ topic, name: '3-Dynamic modeling of a benchmark process.pdf' }] });
  assert.equal(one.count, 1);
  assert.match(readFileSync(one.path, 'utf8'), /Dynamic modeling/);
});

check('endnoteStatus 反映库文件与 sdb 状态', () => {
  const base = mkdtempSync(join(tmpdir(), 'lit-hub-enl-'));
  const enl = join(base, 'Test.enl');
  writeFileSync(enl, 'fake', 'utf8');
  saveEndnoteSettings({ libraryPath: enl });
  let st = endnoteStatus(root);
  assert.equal(st.library.exists, true);
  assert.equal(st.library.sdbExists, false);
  const sdb = endnoteSdbPath(enl);
  mkdirSync(join(sdb, '..'), { recursive: true });
  writeFileSync(sdb, 'fake', 'utf8');
  st = endnoteStatus(root);
  assert.equal(st.library.sdbExists, true);
});

for (const [st, name] of results) console.log((st === 'ok' ? 'ok   ' : 'FAIL ') + name);
const bad = results.filter(([s]) => s !== 'ok').length;
if (bad) console.log(`${bad}/${results.length} failed`);
else console.log(`endnote-test: ${results.length}/${results.length} PASS`);
process.exitCode = bad ? 1 : 0;
