// 建库按 PDF 实际标题/内容整理、可撤销、按标题重命名、可配置收件箱
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-orgcontent-home-'));

const { proposePlan, applyPlan, undoPlan } = await import('../dist/organize.js');
const { renamePaperToTitle, cleanPaperTitleForFile } = await import('../dist/paperops.js');
const { readMeta, readTaxonomy } = await import('../dist/library.js');
const { resolveInboxDir, localConfigPath, writeLocalConfig } = await import('../dist/config.js');
const { inboxDir, ensureInbox } = await import('../dist/inbox.js');

let passed = 0;
async function makePdf(title, bodyLines) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [[title, ...bodyLines.slice(0, 18)], ['(continued) ' + title, ...bodyLines.slice(18, 36)]];
  for (const lines of pages) {
    const page = doc.addPage([612, 792]);
    lines.forEach((line, i) => page.drawText(line.slice(0, 96), { x: 42, y: 748 - i * 26, size: 10.5, font }));
  }
  return doc.save();
}

const battery = [
  'Lithium ion battery packs require reliable gas sensing for thermal runaway early warning.',
  'Thermal runaway releases electrolyte vapor and carbon monoxide before cell explosion.',
  'Gas sensors detect hydrogen and volatile organic compounds inside battery modules.',
  'Experimental battery abuse tests measure temperature rise and gas concentration.',
  'Battery management systems combine gas detection with electrochemical impedance.',
  'Early warning algorithms reduce thermal runaway fire risk in electric vehicle packs.',
  'This study evaluates gas sensing for lithium battery thermal runaway detection.',
];
const retina = [
  'Retinal blood vessel segmentation is essential for diabetic retinopathy screening.',
  'Color fundus photography captures the optic disc and retinal vascular tree.',
  'Convolutional neural networks segment thick and thin retinal blood vessels.',
  'Deep learning improves automated retinal vessel segmentation accuracy.',
  'Ophthalmology imaging datasets provide pixel level retinal vessel annotations.',
  'Medical image segmentation uses encoder decoder convolutional neural networks.',
  'This paper proposes deep learning for retinal blood vessel segmentation.',
];
const root = mkdtempSync(join(tmpdir(), 'lit-hub-orgcontent-'));
writeFileSync(join(root, 'download-93821.pdf'), await makePdf('Battery Gas Sensing for Thermal Runaway Early Warning', battery));
writeFileSync(join(root, 'paper (copy).pdf'), await makePdf('Experimental Battery Thermal Runaway Vapor Detection', battery.slice().reverse()));
writeFileSync(join(root, 'abc_998.pdf'), await makePdf('Deep Learning Retinal Blood Vessel Segmentation', retina));
writeFileSync(join(root, 'xyz.pdf'), await makePdf('Convolutional Network for Retinal Vessel Imaging', retina.slice().reverse()));
writeFileSync(join(root, 'download-93821.txt'), 'external OCR text that must follow the renamed PDF');
writeFileSync(join(root, 'download-93821.meta.json'), JSON.stringify({ identity: { sha256: 'sha-A', title: 'stale title' }, extra: { keep: true } }));

const plan = await proposePlan(root, { onProgress: () => {} });
assert.equal(plan.items.length, 4);
const titles = plan.items.map((x) => x.title).sort();
assert.ok(titles.some((t) => /Battery Gas Sensing/i.test(t)), '标题来自 PDF 第一页而非 download-93821 文件名');
assert.ok(titles.some((t) => /Retinal Blood Vessel Segmentation/i.test(t)));
assert.ok(plan.items.every((x) => x.title_source === 'content'), '四篇都应按内容提取到标题');
passed += 4;

const planText = JSON.stringify(plan);
assert.ok(!planText.includes('Lithium ion battery packs require reliable'), 'plan 不携带整篇正文');
assert.equal(plan.groups.length, 2, '按正文内容聚成电池/视网膜两组');
passed += 1;

// 翻译 PDF 是篇级附属文件，不算待整理论文；整理与撤销都随主文件迁移
writeFileSync(join(root, 'download-93821-zh.pdf'), 'translated pdf placeholder');
const applied = await applyPlan(root, { plan });
assert.equal(applied.ok, true);
assert.equal(applied.moved, 4);
assert.equal(applied.failed.length, 0);
const batteryA = applied.items.find((x) => x.from === 'download-93821.pdf');
assert.ok(batteryA && batteryA.renamed, '下载名 PDF 应重命名为论文标题');
assert.match(batteryA.name, /^\d+-Battery Gas Sensing for Thermal Runaway Early Warning\.pdf$/);
assert.ok(existsSync(join(root, batteryA.topic, batteryA.name)));
assert.ok(!existsSync(join(root, 'download-93821.pdf')));
const movedMeta = readMeta(root, batteryA.topic, batteryA.name);
assert.equal(movedMeta.identity.title, batteryA.title);
assert.equal(movedMeta.identity.sha256, 'sha-A', '旧 meta 内容合并保留');
assert.equal(movedMeta.extra.keep, true);
assert.equal(movedMeta.archive.local_path, `${batteryA.topic}/${batteryA.name}`);
assert.ok(existsSync(join(root, batteryA.topic, batteryA.name.replace(/\.pdf$/, '.txt'))), 'OCR sidecar 随 PDF 迁移');
assert.ok(!existsSync(join(root, 'download-93821.txt')));
assert.ok(existsSync(join(root, batteryA.topic, batteryA.name.replace(/(-)?\.pdf$/i, '-zh.pdf'))), '翻译 PDF 随主文件迁移');
assert.ok(!existsSync(join(root, 'download-93821-zh.pdf')));
assert.ok(typeof readTaxonomy(root)[batteryA.topic] === 'string', '两组的专题已创建');
passed += 9;

const undo = undoPlan(root);
assert.equal(undo.ok, true);
assert.ok(existsSync(join(root, 'download-93821.pdf')));
assert.ok(existsSync(join(root, 'download-93821.txt')), '撤销时附属文件回迁到旧文件名');
assert.ok(existsSync(join(root, 'download-93821-zh.pdf')), '撤销时翻译 PDF 回迁到旧文件名');
assert.ok(!existsSync(join(root, batteryA.topic, batteryA.name)));
passed += 5;

// 手动「按论文标题重命名文件」保留编号与附属文件
const t = batteryA.topic;
mkdirSync(join(root, t), { recursive: true });
writeFileSync(join(root, t, '77-old-title.pdf'), await makePdf('Old', battery));
writeFileSync(join(root, t, '77-old-title.txt'), 'ocr cache');
writeFileSync(join(root, t, '77-old-title.meta.json'), JSON.stringify({ identity: { title: 'A 中文标题: with? illegal / symbols*' }, archive: { topic: t, local_path: `${t}/77-old-title.pdf`, archive_no: '77', source_path: 'inbox' } }));
const renamed = renamePaperToTitle(root, t, '77-old-title.pdf');
assert.equal(renamed.ok, true);
assert.equal(renamed.renamed, true);
assert.equal(renamed.name, '77-A 中文标题 with illegal symbols.pdf');
assert.ok(existsSync(join(root, t, renamed.name)));
assert.ok(existsSync(join(root, t, renamed.name.replace(/\.pdf$/, '.txt'))));
const rm = readMeta(root, t, renamed.name);
assert.equal(rm.archive.archive_no, '77');
assert.equal(rm.archive.local_path, `${t}/${renamed.name}`);
assert.equal(rm.archive.source_path, 'inbox');
assert.equal(cleanPaperTitleForFile('???'), '未命名文献');
assert.equal(renamePaperToTitle(root, t, renamed.name).renamed, false, '同名重复执行幂等');
passed += 8;

// 收件箱：默认在库内、首次自动创建；自定义路径存本机并绑定库根
const inboxRoot = mkdtempSync(join(tmpdir(), 'lit-hub-inboxloc-'));
assert.equal(resolveInboxDir(inboxRoot), join(inboxRoot, '收件箱'));
assert.equal(inboxDir(inboxRoot), join(inboxRoot, '收件箱'));
assert.equal(existsSync(join(inboxRoot, '收件箱')), false);
ensureInbox(inboxRoot);
assert.equal(existsSync(join(inboxRoot, '收件箱')), true, '默认收件箱自动创建');
const custom = join(tmpdir(), 'lit-hub-custom-inbox-' + Date.now());
writeLocalConfig({ inboxDir: custom, inboxLibraryRoot: inboxRoot });
assert.equal(resolveInboxDir(inboxRoot), custom);
assert.equal(inboxDir(inboxRoot), custom);
assert.equal(existsSync(custom), false);
ensureInbox(inboxRoot);
assert.equal(existsSync(custom), true, '自定义收件箱自动创建');
const otherRoot = mkdtempSync(join(tmpdir(), 'lit-hub-otherlib-'));
assert.equal(resolveInboxDir(otherRoot), join(otherRoot, '收件箱'), '自定义收件箱只绑定设置时所在的库');
writeLocalConfig({ inboxDir: undefined, inboxLibraryRoot: undefined });
assert.equal(resolveInboxDir(inboxRoot), join(inboxRoot, '收件箱'));
assert.ok(!JSON.stringify(JSON.parse(readFileSync(localConfigPath(), 'utf8'))).includes('inboxLibraryRoot'));
passed += 10;

console.log(`organize-content-test: ${passed} checks passed`);
