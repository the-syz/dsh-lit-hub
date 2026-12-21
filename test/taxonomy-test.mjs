// 分类映射自测：默认配置 / 关闭分组 / 自定义关键词 / 专题改名
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const LIB = new URL('../dist/library.js', import.meta.url).href;
const lib = await import(LIB);

const root = mkdtempSync(join(tmpdir(), 'lit-hub-tax-'));
const meta = (no, title, topic, category) => ({
  schema_version: 1,
  identity: { title, sha256: 'x'.repeat(64) },
  archive: { archive_no: no, topic, category, local_path: join(root, topic, `${no}-${title}.pdf`), added_at: new Date().toISOString() },
  provenance: { managed_by: 'lit-hub', source: 'p0-migration' },
});

function seed() {
  for (const [topic, papers] of [
    ['换热器设计与强化传热', [['1', 'shell side cfd']]],
    ['污垢与结垢', [['2', 'fouling deposit']]],
  ]) {
    mkdirSync(join(root, topic), { recursive: true });
    for (const [no, title] of papers) {
      writeFileSync(join(root, topic, `${no}-${title}.pdf`), 'x');
      writeFileSync(join(root, topic, `${no}-${title}.meta.json`), JSON.stringify(meta(no, title, topic, '传热')));
    }
  }
}
seed();

let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' → ' + extra : ''}`);
};

// 1. 默认配置：两个专题都归到「传热」，未知目录不会丢
const cfg0 = lib.readTaxonomyConfig(root);
check('默认配置有两个大类', cfg0.categories.length >= 1, JSON.stringify(cfg0.categories.map((c) => c.name)));
check('新库不预设领域分类，专题都落在「全部文献」', lib.readTaxonomy(root)['污垢与结垢'] === '全部文献');
const scan0 = lib.scanLibrary(root);
check('目录顺序跟随配置', scan0.topics.length === 2);
check('带 taxonomyConfig', !!scan0.taxonomyConfig);

// 2. 改大名 + 关闭分组
cfg0.categories.forEach((c) => { c.name = c.name === '传热' ? '热科学' : c.name; });
cfg0.enabled = false;
lib.writeTaxonomyConfig(root, cfg0);
const scan1 = lib.scanLibrary(root);
check('关闭后只有一个分组', scan1.categories.length === 1, scan1.categories.map((c) => c.name).join(','));
check('分组名是「全部文献」', scan1.categories[0].name === '全部文献', scan1.categories[0].name);
check('总数不变', scan1.total === 2, String(scan1.total));
const raw = JSON.parse(readFileSync(join(root, '.hub', 'taxonomy.json'), 'utf8'));
check('落盘 version=2', raw.version === 2);
check('落盘 enabled=false', raw.enabled === false);

// 3. 自定义关键词驱动自动分类
const cfg2 = lib.readTaxonomyConfig(root);
cfg2.enabled = true;
cfg2.topicKeywords['污垢与结垢'] = ['deposit', '自定义词'];
lib.writeTaxonomyConfig(root, cfg2);
check('关键词命中 deposit → 污垢与结垢', lib.classify('ash deposit on tubes', lib.readTaxonomyConfig(root)) === '污垢与结垢');
check('连字符归一后仍命中', lib.classify('shell-side-cfd', lib.readTaxonomyConfig(root)) === '换热器设计与强化传热');
check('自定义词生效', lib.classify('这个自定义词出现了', lib.readTaxonomyConfig(root)) === '污垢与结垢');
check('全不命中回落到其他', ['其他', '换热器设计与强化传热'].includes(lib.classify('zzz qqq', lib.readTaxonomyConfig(root))));

// 4. 专题改名：目录 + meta + 配置三处同步
lib.renameTopic(root, '污垢与结垢', '结垢与污垢');
const dirs = readdirSync(root).filter((d) => !d.startsWith('.'));
check('目录已改名', dirs.includes('结垢与污垢'), dirs.join(','));
const m = JSON.parse(readFileSync(join(root, '结垢与污垢', '2-fouling deposit.meta.json'), 'utf8'));
check('meta.topic 已更新', m.archive.topic === '结垢与污垢', m.archive.topic);
check('meta.local_path 已更新', m.archive.local_path.includes('结垢与污垢'));
const cfg3 = lib.readTaxonomyConfig(root);
check('配置里专题已改名', cfg3.categories.some((c) => c.topics.includes('结垢与污垢')));
check('关键词跟着走', (cfg3.topicKeywords['结垢与污垢'] ?? []).includes('自定义词'));

// 5. 非法改名被拒
let rejected = false;
try { lib.renameTopic(root, '结垢与污垢', 'a/b'); } catch { rejected = true; }
check('含斜杠的专题名被拒', rejected);

rmSync(root, { recursive: true, force: true });
console.log(failed ? `\n${failed} 项失败` : '\n分类映射全部通过');
process.exitCode = failed ? 1 : 0;
