import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  composeNote,
  deepLink,
  fieldsFor,
  noteNameFor,
  removeNote,
  rebuildNotes,
  resolveVault,
  writeNote,
} from '../dist/obsidian.js';

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (err) {
    results.push(['fail', name + ' → ' + (err && err.message)]);
  }
}

function vaultFixture() {
  const base = mkdtempSync(join(tmpdir(), 'lit-hub-vault-'));
  const vault = join(base, 'notes');
  mkdirSync(join(vault, '.obsidian'), { recursive: true });
  return { base, vault };
}

function libraryFixture({ topics = ['换热器设计与强化传热'] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lit-hub-lib-'));
  for (const topic of topics) mkdirSync(join(root, topic), { recursive: true });
  const topic = topics[0];
  const name = '3-Dynamic modeling of a benchmark process.pdf';
  writeFileSync(join(root, topic, name), '%PDF-1.4 fake', 'utf8');
  const meta = {
    schema_version: 1,
    identity: {
      title: 'Dynamic modeling of a benchmark process',
      authors: ['Jane Doe', 'John Smith'],
      year: 2020,
      venue: 'Example Journal',
      doi: '10.1000/example.2020.003',
      sha256: 'a'.repeat(64),
      cite_key: 'doe2020process3',
      tags: ['换热器', '管破裂'],
    },
    archive: { archive_no: '3', topic, local_path: `${topic}/${name}` },
    reading: { study: null },
    sync: { zotero: { status: 'verified', key: 'D7SUHZVG' }, ima: { status: 'uploaded', media_id: 'media_abc' }, obsidian: null },
  };
  writeFileSync(join(root, topic, name.replace(/\.pdf$/, '.meta.json')), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  return { root, topic, name, meta };
}

const settings = { noteDir: '文献笔记', copyPdf: false };
const settingsFor = (vault) => ({ ...settings, vaultPath: vault });

await check('resolveVault：含 .obsidian 的目录', async () => {
  const { vault } = vaultFixture();
  const r = resolveVault(vault);
  assert.equal(r.ok, true);
  assert.equal(r.path, vault);
});

await check('resolveVault：父目录里唯一子 vault 也能解析', async () => {
  const { base, vault } = vaultFixture();
  const r = resolveVault(base);
  assert.equal(r.ok, true);
  assert.equal(r.path, vault);
});

await check('resolveVault：普通目录报错', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lit-hub-notvault-'));
  assert.equal(resolveVault(dir).ok, false);
});

await check('noteNameFor：去掉扩展名、非法字符转空格', async () => {
  assert.equal(noteNameFor('3-A: b?<c>.pdf'), '3-A b c.md');
});

await check('writeNote：新建笔记含 frontmatter 与托管块', async () => {
  const { vault } = vaultFixture();
  const { root, topic, name } = libraryFixture();
  const r = await writeNote(root, topic, name, { vault, settings: settingsFor(vault) });
  assert.equal(r.ok, true);
  assert.equal(r.action, 'published');
  const text = readFileSync(r.file, 'utf8');
  assert.match(text, /^---\n/);
  assert.match(text, /title: Dynamic modeling of a benchmark process/);
  assert.match(text, /no: "3"/);
  assert.match(text, /authors: \["Jane Doe", "John Smith"\]/);
  assert.match(text, /doi: 10\.1000\/example.2020.003/);
  assert.match(text, /cite_key: doe2020process3/);
  assert.match(text, /zotero_key: D7SUHZVG/);
  assert.match(text, /ima_media_id: media_abc/);
  assert.match(text, /%% hub:begin %%/);
  assert.match(text, /%% hub:end %%/);
  assert.match(text, /本地文件\*\*：换热器设计与强化传热\/3-Dynamic modeling/);
});

await check('writeNote：回写 meta.sync.obsidian', async () => {
  const { vault } = vaultFixture();
  const { root, topic, name } = libraryFixture();
  writeNote(root, topic, name, { vault, settings: settingsFor(vault) });
  const meta = JSON.parse(readFileSync(join(root, topic, name.replace(/\.pdf$/, '.meta.json')), 'utf8'));
  assert.equal(meta.sync.obsidian.status, 'published');
  assert.equal(meta.sync.obsidian.note, '文献笔记/3-Dynamic modeling of a benchmark process.md');
});

await check('composeNote：用户写在块外的内容与未知 frontmatter 键都保留', async () => {
  const { vault } = vaultFixture();
  const { root, topic, name } = libraryFixture();
  const first = await writeNote(root, topic, name, { vault, settings: settingsFor(vault) });
  const edited =
    readFileSync(first.file, 'utf8').replace('---\n', '---\nmy_rating: 5\n')
      .replace('%% hub:end %%', '%% hub:end %%\n\n## 我的想法\n\n这条不能丢。');
  writeFileSync(first.file, edited, 'utf8');
  const second = await writeNote(root, topic, name, { vault, settings: settingsFor(vault) });
  assert.equal(second.action, 'updated');
  const text = readFileSync(second.file, 'utf8');
  assert.match(text, /my_rating: 5/);
  assert.match(text, /这条不能丢。/);
  assert.equal((text.match(/%% hub:begin %%/g) || []).length, 1);
});

await check('composeNote：没有托管块时插在 H1 之后', async () => {
  const fields = {
    no: '9',
    title: 'Some title',
    topic: '专题',
    category: '传热',
    authors: [],
    year: 2020,
    venue: 'V',
    doi: '',
    tags: [],
    pdf: '专题/9-x.pdf',
    managed_by: 'lit-hub',
    updated: '2026-01-01T00:00:00.000Z',
  };
  const text = composeNote('# Some title\n\n用户正文\n', fields, settings, 'E:/v');
  const h1 = text.indexOf('# Some title');
  const begin = text.indexOf('%% hub:begin %%');
  assert.ok(h1 >= 0 && begin > h1);
  assert.match(text, /用户正文/);
});

await check('removeNote：移到 vault/.trash/lit-hub/<日期>/', async () => {
  const { vault } = vaultFixture();
  const { root, topic, name } = libraryFixture();
  const r = await writeNote(root, topic, name, { vault, settings: settingsFor(vault) });
  const gone = removeNote(root, topic, name, { vault, settings: settingsFor(vault) });
  assert.equal(gone.ok, true);
  assert.equal(existsSync(r.file), false);
  assert.equal(existsSync(gone.trashed_to), true);
  const trashRoot = join(vault, '.trash', 'lit-hub');
  assert.equal(readdirSync(trashRoot).length, 1);
});

await check('rebuildNotes：全量写笔记并生成索引页', async () => {
  const { vault } = vaultFixture();
  const { root } = libraryFixture();
  const r = await rebuildNotes(root, { vault, settings: settingsFor(vault) });
  assert.equal(r.ok, true);
  assert.equal(r.total, 1);
  assert.equal(r.published + r.updated, 1);
  assert.equal(existsSync(join(vault, '文献索引.md')), true);
  const index = readFileSync(join(vault, '文献索引.md'), 'utf8');
  assert.match(index, /# 文献索引/);
  assert.match(index, /\[\[文献笔记\/3-Dynamic modeling.*\|#3 /);
});

await check('deepLink：vault 名与相对路径都做 URI 编码', async () => {
  const link = deepLink('D:\\vault\\notes', settings, '3-A b.md');
  assert.equal(link, 'obsidian://open?vault=' + encodeURIComponent('notes') + '&file=' + encodeURIComponent('文献笔记/3-A b'));
});

await check('没有 vault 时不写盘', async () => {
  const { root, topic, name } = libraryFixture();
  const r = await writeNote(root, topic, name, { vault: '', settings });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-vault');
});

await check('fieldsFor：缺字段时省略，不写空值', async () => {
  const f = fieldsFor({ identity: { title: 'T' }, archive: { archive_no: null }, sync: {} }, { topic: 'X', paperName: '1-t.pdf' });
  assert.equal(f.doi, undefined);
  assert.equal(f.authors.length, 0);
  assert.equal(f.zotero_key, undefined);
});

await check('摘要进托管块、全文按开关写入', async () => {
  const { vault } = vaultFixture();
  const { root, topic, name } = libraryFixture();
  const metaPath = join(root, topic, name.replace(/\.pdf$/, '.meta.json'));
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  meta.identity.abstract = '这是一段摘要。';
  writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  writeFileSync(join(root, topic, name.replace(/\.pdf$/, '.txt')), '第一页正文。'.repeat(20), 'utf8');
  const sett = { ...settingsFor(vault), includeText: true };
  await writeNote(root, topic, name, { vault, settings: sett });
  const text = readFileSync(join(vault, '文献笔记', noteNameFor(name)), 'utf8');
  assert.match(text, /## 摘要/);
  assert.match(text, /这是一段摘要。/);
  assert.match(text, /## 全文/);
  assert.match(text, /第一页正文/);
  // 关掉全文开关后重写：全文块应消失，摘要保留
  const off = { ...settingsFor(vault), includeText: false };
  await writeNote(root, topic, name, { vault, settings: off });
  const text2 = readFileSync(join(vault, '文献笔记', noteNameFor(name)), 'utf8');
  assert.doesNotMatch(text2, /## 全文/);
  assert.match(text2, /## 摘要/);
});

const failed = results.filter(([s]) => s === 'fail');
for (const [state, name] of results) console.log(state === 'ok' ? 'ok   ' + name : 'FAIL ' + name);
console.log(`\n${results.length - failed.length} pass / ${failed.length} fail`);
process.exitCode = failed.length ? 1 : 0;
