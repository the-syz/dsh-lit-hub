// 三分类待补清单 + 逐篇决策（不用写真实 PDF：无文字层即判 ocr）
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { backfillPlan, setMetaSkip, applyFields } from '../dist/metaplan.js';

const root = fs.mkdtempSync(join(os.tmpdir(), 'lit-hub-metaplan-'));
const topic = '换热器设计与强化传热';
fs.mkdirSync(join(root, topic), { recursive: true });
fs.mkdirSync(join(root, '.hub'), { recursive: true });
fs.writeFileSync(join(root, '.hub', 'taxonomy.json'), JSON.stringify({
  version: 2, enabled: true, categories: [{ name: '全部文献', topics: [topic] }], topicKeywords: {},
}, null, 2));

function seed(no, title, extra = {}) {
  const stem = `${no}-${title}`;
  fs.writeFileSync(join(root, topic, stem + '.pdf'), Buffer.from('%PDF-1.4\nstub\n'));
  const meta = {
    schema_version: 1,
    identity: { sha256: 'x'.repeat(64), size: 16, title, ...extra },
    archive: { archive_no: String(no), topic, category: '全部文献', local_path: `${topic}/${stem}.pdf`, added_at: '2026-01-01T00:00:00Z' },
    reading: { study: null },
    sync: { zotero: null, ima: null },
    provenance: { managed_by: 'lit-hub', source: 'test' },
  };
  fs.writeFileSync(join(root, topic, stem + '.meta.json'), JSON.stringify(meta, null, 2));
  return { stem, file: join(root, topic, stem + '.meta.json') };
}

const a = seed(7, 'Scanned paper without text layer');
const b = seed(8, '示例手册 第2版');
const c = seed(9, 'Heat transfer paper with text');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('ok  ', name); }
  else { fail += 1; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

const plan = await backfillPlan(root);
ok('total 3', plan.total === 3, plan.total);
const g = Object.fromEntries(plan.groups.map((x) => [x.key, x]));
ok('三组齐全', Boolean(g.ocr && g.auto && g.nonpaper), plan.groups.map((x) => x.key));
ok('扫描件进 ocr', g.ocr.items.some((i) => i.title.includes('Scanned')), g.ocr.items.map((i) => i.title));
ok('教材进 nonpaper', g.nonpaper.items.some((i) => i.title.includes('示例手册')), g.nonpaper.items.map((i) => i.title));
ok('item 带原因', Boolean(g.ocr.items[0] && g.ocr.items[0].reason));

// 不用补 → 从清单消失
setMetaSkip(root, topic, b.stem + '.pdf', true);
const plan2 = await backfillPlan(root, { refresh: true });
ok('标记不用补后 total 2', plan2.total === 2, plan2.total);
ok('标记后不在任何组', !plan2.groups.some((x) => x.items.some((i) => i.title.includes('示例手册'))));

// 取消标记 → 回来
setMetaSkip(root, topic, b.stem + '.pdf', false);
const plan3 = await backfillPlan(root, { refresh: true });
ok('取消标记后 total 3', plan3.total === 3, plan3.total);

// 手工填 → 该篇从清单移除
await applyFields(root, topic, c.stem + '.pdf', { authors: '王东, 田浩', year: '2019', venue: '工程热物理学报', doi: 'https://doi.org/10.1234/abc' });
const meta = JSON.parse(fs.readFileSync(c.file, 'utf8'));
ok('authors 拆分', Array.isArray(meta.identity.authors) && meta.identity.authors.length === 2, meta.identity.authors);
ok('year 数字', meta.identity.year === 2019, meta.identity.year);
ok('doi 去前缀', meta.identity.doi === '10.1234/abc', meta.identity.doi);
ok('来源记 manual', (meta.identity.meta_source || []).includes('manual'), meta.identity.meta_source);
const plan4 = await backfillPlan(root, { refresh: true });
ok('填完不再待补', !plan4.groups.some((x) => x.items.some((i) => i.title.includes('with text'))));

// 不覆盖已有值
await applyFields(root, topic, c.stem + '.pdf', { authors: '别人', year: '2000' });
const meta2 = JSON.parse(fs.readFileSync(c.file, 'utf8'));
ok('不覆盖已有作者', meta2.identity.authors.join() === '王东,田浩', meta2.identity.authors);
ok('不覆盖已有年份', meta2.identity.year === 2019, meta2.identity.year);

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} pass / ${fail} fail`);
process.exitCode = fail ? 1 : 0;
