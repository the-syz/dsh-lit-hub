// 索引与伴读/OCR sidecar 的复用自测：
// 1) 已有 .txt/.mineru.md 优先作为全文来源；
// 2) 伴读/外部 OCR 更新 sidecar 后，下次「补齐」自动改用新文本，不因 PDF 未变而一直用旧缓存；
// 3) 失败篇目一旦有了新 OCR sidecar，即使自动刷新 retryFailed:false 也零网络成本收录；
// 4) 先走 PDF 文字层的篇目，后来有 OCR sidecar 时改以 OCR 为准；
// 5) 删除 sidecar 不丢已建索引；旧缓存能静默补记 sidecar 指纹。
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { buildFulltextIndex, searchFulltext, ftDir } from '../dist/fulltext.js';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-sidecar-home-'));
const topic = 'OCR复用';
const root = mkdtempSync(join(tmpdir(), 'lit-hub-sidecar-'));
const dir = join(root, topic);
mkdirSync(dir, { recursive: true });

function docsIndex() {
  return JSON.parse(readFileSync(join(ftDir(root), 'docs.json'), 'utf8'));
}
function docOf(stem) {
  return docsIndex().docs.find((d) => d.stem === stem);
}
async function makeTextPdf(text) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText(text, { x: 50, y: 750, size: 14, font });
  return doc.save();
}

try {
  // 1) 纯 OCR 文本：直接取 .txt，并把 sidecar 指纹记入 docs
  const A = '20-ScannedWithTranscript';
  writeFileSync(join(dir, A + '.pdf'), await makeTextPdf('placeholder')); // 这里只关心 sidecar 优先
  writeFileSync(join(dir, A + '.txt'), 'Original transcript alpha about heat exchanger fouling.');
  writeFileSync(join(dir, A + '.pages.json'), JSON.stringify({ pageCount: 1, pages: [{ page: 1, start: 0, end: 56 }] }));
  const first = await buildFulltextIndex(root);
  assert.equal(first.candidates, 1);
  assert.equal(first.extracted, 1);
  assert.equal(first.reused, 0);
  assert.equal(searchFulltext(root, { q: 'alpha' }).total, 1, 'sidecar 文本进入索引');
  let aDoc = docOf(A);
  assert.equal(aDoc.source, 'transcript');
  assert.ok(aDoc.sidecar && aDoc.sidecar.kind === 'txt' && aDoc.sidecar.sha1, 'docs 记录 sidecar 指纹');

  // 2) 无变化：不重抽
  const noop = await buildFulltextIndex(root);
  assert.equal(noop.candidates, 0);
  assert.equal(noop.reused, 1);
  assert.equal(noop.extracted, 0);

  // 3) 伴读/外部 OCR 更新了 .txt：PDF 未变也要改用新文本
  writeFileSync(join(dir, A + '.txt'), 'Updated companion OCR beta with more accurate convection coefficients.');
  const updated = await buildFulltextIndex(root);
  assert.equal(updated.candidates, 1, 'sidecar 更新应成为候选');
  assert.equal(updated.extracted, 1);
  assert.equal(updated.reused, 0);
  assert.equal(searchFulltext(root, { q: 'beta' }).total, 1, '更新后的 OCR 文本可检索');
  assert.equal(searchFulltext(root, { q: 'alpha' }).total, 0, '旧 OCR 文本被替换');
  aDoc = docOf(A);
  assert.notEqual(aDoc.sidecar.sha1, undefined);
  const betaHash = aDoc.sidecar.sha1;

  // 4) 旧缓存（没有 sidecar 字段）但本来就用 .txt 建的：静默补记指纹，不重抽
  const rawDocs = docsIndex();
  delete rawDocs.docs.find((d) => d.stem === A).sidecar;
  writeFileSync(join(ftDir(root), 'docs.json'), JSON.stringify(rawDocs));
  const migrated = await buildFulltextIndex(root);
  assert.equal(migrated.candidates, 0, '旧版缓存首次迁移不重抽');
  assert.equal(migrated.reused, 1);
  assert.equal(docOf(A).sidecar.sha1, betaHash, '迁移时补记当前 sidecar 指纹');

  // 5) 删除 sidecar：已建索引继续复用缓存，不丢内容
  rmSync(join(dir, A + '.txt'));
  rmSync(join(dir, A + '.pages.json'));
  const afterDelete = await buildFulltextIndex(root);
  assert.equal(afterDelete.candidates, 0, '删除 sidecar 不应触发重抽');
  assert.equal(afterDelete.reused, 1);
  assert.equal(searchFulltext(root, { q: 'beta' }).total, 1, '删除 sidecar 后仍可检索已建索引');

  // 6) 失败篇目后来有了 OCR sidecar：自动刷新（retryFailed:false）也直接收录
  const B = '21-ScannedNeedsOcr';
  writeFileSync(join(dir, B + '.pdf'), await makeTextPdf('')); // 空白页，无文字层
  const scan = await buildFulltextIndex(root);
  assert.equal(scan.failedCount, 1, '无文字层且无 sidecar 记为失败');
  assert.equal(docOf(B).failed, true);
  writeFileSync(join(dir, B + '.txt'), 'Rescued by companion OCR gamma text about condensation.');
  const rescued = await buildFulltextIndex(root, { retryFailed: false });
  assert.equal(rescued.candidates, 1, '新 OCR sidecar 应自动成为候选');
  assert.equal(rescued.extracted, 1);
  assert.equal(rescued.failedCount, 0);
  assert.equal(searchFulltext(root, { q: 'gamma' }).total, 1, '零网络成本收录 OCR 文本');
  assert.equal(docOf(B).failed, false);
  assert.equal(docOf(B).source, 'transcript');

  // 7) 先用 PDF 文字层建索引，后来伴读生成了 OCR sidecar：改用 OCR
  const C = '22-LocalTextThenOcr';
  writeFileSync(join(dir, C + '.pdf'), await makeTextPdf('Local PDF layer delta about boilers'));
  const local = await buildFulltextIndex(root);
  assert.equal(local.candidates, 1, '仅新增 C 进入候选（A 已删除 sidecar 但复用旧缓存）');
  assert.equal(docOf(C).source, 'pdf');
  assert.equal(docOf(C).sidecar, null);
  assert.equal(searchFulltext(root, { q: 'delta' }).total, 1, 'PDF 文字层可检索');
  writeFileSync(join(dir, C + '.txt'), 'Companion OCR epsilon more accurate than local layer.');
  const switched = await buildFulltextIndex(root);
  assert.equal(switched.candidates, 1, '新出现的 OCR sidecar 应让该篇重抽');
  assert.equal(switched.extracted, 1);
  assert.equal(switched.reused, 2);
  assert.equal(docOf(C).source, 'transcript');
  assert.equal(searchFulltext(root, { q: 'epsilon' }).total, 1, '新 OCR 文本进入索引');
  assert.equal(searchFulltext(root, { q: 'delta' }).total, 0, '不再使用旧 PDF 文字层');

  console.log('fulltext-sidecar-test: all passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
