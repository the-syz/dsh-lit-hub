// 题名识别：优先可信元数据，其次第一页版式；绝不信任下载文件名/数字编号；扫描件复用 OCR 文本
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-title-home-'));
const { extractPaperTitle } = await import('../dist/parse.js');
const { proposePlan } = await import('../dist/organize.js');

let passed = 0;
const root = mkdtempSync(join(tmpdir(), 'lit-hub-title-'));

async function makeCover(file, { titleLines, titleSize = 22, metadata }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  if (metadata) doc.setTitle(metadata);
  const page = doc.addPage([595, 842]);
  page.drawText("Master's Thesis", { x: 60, y: 800, size: 14, font });
  titleLines.forEach((line, i) => {
    page.drawText(line, { x: 48, y: 730 - i * 30, size: titleSize, font: bold });
  });
  page.drawText('Author: B. Example', { x: 60, y: 660, size: 15, font });
  page.drawText('Supervisor: Prof. A. Example', { x: 60, y: 640, size: 15, font });
  page.drawText('Harbin Engineering University', { x: 60, y: 590, size: 18, font });
  page.drawText('June 2024', { x: 60, y: 550, size: 12, font });
  const body = doc.addPage([595, 842]);
  for (let i = 0; i < 28; i += 1) {
    body.drawText('Heat exchanger experiments require reliable measurements and careful uncertainty analysis.', {
      x: 42, y: 790 - i * 22, size: 10.5, font,
    });
  }
  writeFileSync(file, await doc.save());
}

// 1) 稀疏学位论文封面：文件名是数字，题名必须来自版式；内嵌的 “Microsoft Word - …” 是脏元数据
await makeCover(join(root, '35.pdf'), {
  titleLines: ['Heat Exchanger Parameterized', 'Modeling for Nuclear Systems'],
  metadata: 'Microsoft Word - manuscript-draft.docx',
});
const cover = await extractPaperTitle(join(root, '35.pdf'));
assert.equal(cover.title, 'Heat Exchanger Parameterized Modeling for Nuclear Systems');
assert.equal(cover.source, 'layout');
assert.equal(cover.confidence, 'high');
passed += 3;

// 2) 可信元数据优先于版式（并清掉 HTML 标签）
await makeCover(join(root, '42.pdf'), {
  titleLines: ['A Different Visual Title for Testing'],
  metadata: 'Metadata Preferred Study of <i>Heat Exchanger</i> Performance',
});
const meta = await extractPaperTitle(join(root, '42.pdf'));
assert.equal(meta.title, 'Metadata Preferred Study of Heat Exchanger Performance');
assert.equal(meta.source, 'metadata');
passed += 2;

// 3) PDF 不可读时仍可用已抽取正文兜底，不返回 null/文件名
const broken = join(root, 'broken.pdf');
writeFileSync(broken, 'not a real pdf');
const fallback = await extractPaperTitle(broken, { text: 'Experimental Study of Compact Heat Exchangers\nAbstract: this paper studies thermal performance.' });
assert.equal(fallback.title, 'Experimental Study of Compact Heat Exchangers');
assert.equal(fallback.source, 'text');
passed += 2;

// 4) 扫描件旁已有 OCR 文本时，建库方案直接用它取题名与内容（不再次调用 OCR）
const scanRoot = mkdtempSync(join(tmpdir(), 'lit-hub-scantitle-'));
const scan = await PDFDocument.create();
scan.addPage([595, 842]);
writeFileSync(join(scanRoot, '7.pdf'), await scan.save());
writeFileSync(join(scanRoot, '7.txt'), [
  'Ocean Thermal Energy Conversion for Island Power Systems',
  'This paper studies ocean thermal energy conversion cycles for island power systems.',
  'The experimental results show stable power generation and improved thermal efficiency.',
].join('\n'));
const plan = await proposePlan(scanRoot, { onProgress: () => {} });
assert.equal(plan.items.length, 1);
assert.equal(plan.items[0].title, 'Ocean Thermal Energy Conversion for Island Power Systems');
assert.equal(plan.items[0].title_source, 'content');
passed += 3;

// 5) 同字号上下标注（UDC/作者）不能被合并进题名块，题名可与正文同为 12pt、两行大写
const labelDoc = await PDFDocument.create();
const labelFont = await labelDoc.embedFont(StandardFonts.Helvetica);
const labelBold = await labelDoc.embedFont(StandardFonts.HelveticaBold);
const labelPage = labelDoc.addPage([595, 842]);
labelPage.drawText('UDC 621.1', { x: 50, y: 790, size: 12, font: labelFont });
labelPage.drawText('OVERVIEW OF RESEARCH ON HEAT TRANSFER TECHNOLOGY', { x: 50, y: 760, size: 12, font: labelBold });
labelPage.drawText('FOR REINFORCEMENT OF SHELL AND TUBE HEAT EXCHANGER', { x: 50, y: 745, size: 12, font: labelBold });
labelPage.drawText('I. Example, B. Author', { x: 50, y: 710, size: 12, font: labelFont });
for (let i = 0; i < 12; i += 1) {
  labelPage.drawText('Heat transfer enhancement in shell and tube heat exchangers is studied in this work.', {
    x: 50, y: 660 - i * 16, size: 12, font: labelFont,
  });
}
const labelPdf = join(root, '101.pdf');
writeFileSync(labelPdf, await labelDoc.save());
const labelTitle = await extractPaperTitle(labelPdf);
assert.equal(labelTitle.title, 'OVERVIEW OF RESEARCH ON HEAT TRANSFER TECHNOLOGY FOR REINFORCEMENT OF SHELL AND TUBE HEAT EXCHANGER');
assert.equal(labelTitle.source, 'layout');
assert.equal(labelTitle.confidence, 'medium');
passed += 3;

// 6) 扫描封面/声明等无文字前页后，第 3 页才出现题名，也应继续向后查找
const lateDoc = await PDFDocument.create();
const lateFont = await lateDoc.embedFont(StandardFonts.Helvetica);
const lateBold = await lateDoc.embedFont(StandardFonts.HelveticaBold);
lateDoc.addPage([595, 842]);
lateDoc.addPage([595, 842]);
const latePage = lateDoc.addPage([595, 842]);
latePage.drawText('HYDROGENATION UNIT HEAT EXCHANGER', { x: 50, y: 730, size: 18, font: lateBold });
latePage.drawText('AMMONIUM SALT CRYSTALLIZATION', { x: 50, y: 700, size: 18, font: lateBold });
for (let i = 0; i < 12; i += 1) {
  latePage.drawText('The corrosion and crystallization behavior of ammonium salt is investigated.', {
    x: 50, y: 640 - i * 20, size: 12, font: lateFont,
  });
}
const latePdf = join(root, '69.pdf');
writeFileSync(latePdf, await lateDoc.save());
const lateTitle = await extractPaperTitle(latePdf);
assert.equal(lateTitle.title, 'HYDROGENATION UNIT HEAT EXCHANGER AMMONIUM SALT CRYSTALLIZATION');
assert.equal(lateTitle.source, 'layout');
passed += 2;

console.log(`title-extract-test: ${passed} checks passed`);
