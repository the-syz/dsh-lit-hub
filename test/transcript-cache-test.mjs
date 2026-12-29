// 索引 ↔ 伴读共享转录缓存自测：
// 1) 本地 PDF 全文索引成功且覆盖全部页面 → 写出标准 .txt/.pages.json/.transcript.json；
// 2) 删除伴读 sidecar 后，readTranscript / transcribePaper 从索引恢复，不重抽、不 OCR；
// 3) 索引自己写出的 sidecar 不被当成外部 OCR 更新；强制重建也会重新抽 PDF；
// 4) 旧版索引（无 complete/pageCount）核对 PDF 实际页数后恢复；
// 5) PDF 被替换后不恢复旧索引文本，重新补齐得到新文本；
// 6) 外部 OCR 覆盖生成的 .txt 后，索引和伴读都改用新文本；
// 7) 过短/只覆盖部分页面/失败的内容绝不写成伴读缓存。
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-transcript-home-'));
const { buildFulltextIndex, searchFulltext, ftDir, docKey } = await import('../dist/fulltext.js');
const { readTranscript, transcribePaper } = await import('../vendor/paper-reader/dist/transcribe.js');
const { paperRefFor } = await import('../vendor/paper-reader/dist/library.js');
const { INDEX_TRANSCRIPT_ORIGIN, isIndexGeneratedTranscriptMeta, publishIndexTranscript, sha256Text } = await import('../dist/transcript-cache.js');

const topic = '共享转录';
const root = mkdtempSync(join(tmpdir(), 'lit-hub-transcript-'));
const dir = join(root, topic);
mkdirSync(dir, { recursive: true });

const FILLER = 'This manuscript studies heat exchanger fouling prediction and real time monitoring for industrial energy systems. ';
async function makeTextPdf(pageTexts) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pageTexts) {
    const page = doc.addPage([612, 792]);
    const raw = String(text).trim();
    if (!raw) continue;
    // 每页至少约 600 字符：两页即可超过伴读 1000 字节门槛；空字符串保持空白页。
    const full = (raw + ' ').repeat(Math.max(1, Math.ceil(600 / raw.length)));
    const lines = full.match(/.{1,92}/g) || [''];
    lines.slice(0, 28).forEach((line, i) => {
      page.drawText(line, { x: 42, y: 748 - i * 24, size: 10, font });
    });
  }
  return doc.save();
}
async function makeLongPdf(prefix, pageCount) {
  const pages = Array.from({ length: pageCount }, (_, i) => `${prefix} page ${i + 1}. ${FILLER}`);
  return makeTextPdf(pages);
}
function docsIndex() {
  return JSON.parse(readFileSync(join(ftDir(root), 'docs.json'), 'utf8'));
}
function docOf(stem) {
  return docsIndex().docs.find((d) => d.stem === stem);
}
function entriesDir() {
  return join(ftDir(root), 'text');
}
function readMeta(ref) {
  return JSON.parse(readFileSync(ref.transcriptPath, 'utf8'));
}
function removeSidecars(ref) {
  // 注意：当前 Node 在 Windows 上对含中文的路径调用 rmSync(file,{force:true}) 可能静默不删，用 unlinkSync。
  for (const f of [ref.txtPath, ref.pagesPath, ref.transcriptPath]) {
    try { unlinkSync(f); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
}

try {
  const A = '01-HeatExchangerStudy';
  writeFileSync(join(dir, A + '.pdf'), await makeLongPdf('OriginalHeatExchangerStudy', 3));
  const refA = paperRefFor(root, topic, A);

  // 1) 建索引即产出标准伴读缓存
  const first = await buildFulltextIndex(root);
  assert.equal(first.candidates, 1);
  assert.equal(first.extracted, 1);
  let aDoc = docOf(A);
  assert.equal(aDoc.source, 'pdf');
  assert.equal(aDoc.complete, true, '3 页全部抽取 → complete');
  assert.equal(aDoc.pageCount, 3);
  assert.ok(aDoc.sidecar && aDoc.sidecar.kind === 'txt', '索引记录自己写出的 sidecar 指纹');
  assert.ok(existsSync(refA.txtPath) && existsSync(refA.pagesPath) && existsSync(refA.transcriptPath), '三件套 sidecar 已写出');
  let meta = readMeta(refA);
  const indexedText = readFileSync(refA.txtPath, 'utf8');
  assert.equal(meta.origin, INDEX_TRANSCRIPT_ORIGIN);
  assert.equal(meta.producer, 'pdfjs');
  assert.equal(meta.text.pageCount, 3);
  assert.equal(meta.text.bytes, Buffer.byteLength(indexedText, 'utf8'));
  assert.equal(meta.text.sha256, sha256Text(indexedText));
  assert.ok(isIndexGeneratedTranscriptMeta(meta, indexedText));
  let pages = JSON.parse(readFileSync(refA.pagesPath, 'utf8'));
  assert.equal(pages.pageCount, 3);
  assert.equal(pages.pages.length, 3);
  assert.equal(pages.pages[0].page, 1);
  assert.equal(pages.pages[2].end, indexedText.length);
  assert.equal(searchFulltext(root, { q: 'exchanger' }).total, 1);

  // 2) 删伴读 sidecar 后从索引恢复（readTranscript 直接读 / transcribePaper 命中缓存）
  removeSidecars(refA);
  const restored = await readTranscript(refA);
  assert.ok(restored);
  assert.equal(restored.text, indexedText, '恢复的文字与索引缓存一致');
  assert.equal(restored.pages.length, 3, '恢复完整三页页码');
  assert.ok(existsSync(refA.txtPath) && existsSync(refA.transcriptPath));
  assert.ok(isIndexGeneratedTranscriptMeta(readMeta(refA), indexedText));
  removeSidecars(refA);
  const cached = await transcribePaper(refA, { source: 'auto' });
  assert.equal(cached.source, 'cache', '伴读直接复用索引转录，不重新解析 PDF');
  assert.equal(cached.producer, 'pdfjs');
  assert.equal(cached.pageCount, 3);
  assert.equal(cached.text, indexedText);
  assert.ok(existsSync(refA.txtPath), 'transcribePaper 同样补回标准缓存');
  removeSidecars(refA);
  const explicitPdf = await transcribePaper(refA, { source: 'pdfjs' });
  assert.equal(explicitPdf.source, 'cache', '显式 pdfjs 也命中索引写出的缓存');

  // 3) 索引自己写出的 sidecar 不算外部更新；强制重建会重新抽 PDF 并重写
  const ordinary = await buildFulltextIndex(root);
  assert.equal(ordinary.candidates, 0);
  assert.equal(ordinary.extracted, 0);
  assert.equal(ordinary.reused, 1);
  const forced = await buildFulltextIndex(root, { force: true });
  assert.equal(forced.candidates, 1, '重建不被自产 cache 挡住');
  assert.equal(forced.extracted, 1);
  aDoc = docOf(A);
  assert.equal(aDoc.source, 'pdf');
  assert.equal(aDoc.complete, true);
  assert.equal(searchFulltext(root, { q: 'exchanger' }).total, 1);

  // 4) 旧版缓存没有 complete/pageCount：核对 PDF 页数后仍可恢复
  removeSidecars(refA);
  const rawDocs = docsIndex();
  const rawA = rawDocs.docs.find((d) => d.stem === A);
  delete rawA.complete;
  delete rawA.pageCount;
  writeFileSync(join(ftDir(root), 'docs.json'), JSON.stringify(rawDocs));
  const entryPath = join(entriesDir(), docKey(topic, A) + '.json');
  const rawEntry = JSON.parse(readFileSync(entryPath, 'utf8'));
  delete rawEntry.complete;
  delete rawEntry.pageCount;
  writeFileSync(entryPath, JSON.stringify(rawEntry));
  const legacy = await readTranscript(refA);
  assert.ok(legacy, '旧索引缓存可恢复');
  assert.equal(legacy.pages.length, 3);
  assert.ok(isIndexGeneratedTranscriptMeta(readMeta(refA), indexedText));

  // 5) PDF 被替换：旧索引文字不得复活；重新补齐得到新文本
  removeSidecars(refA);
  writeFileSync(join(dir, A + '.pdf'), await makeLongPdf('ReplacementMonograph', 2));
  assert.equal(await readTranscript(refA), null, 'PDF 哈希变了，旧索引转录必须作废');
  assert.equal(existsSync(refA.txtPath), false, '不把旧文字写回新 PDF 旁边');
  const changed = await buildFulltextIndex(root);
  assert.equal(changed.candidates, 1);
  assert.equal(changed.extracted, 1);
  aDoc = docOf(A);
  assert.equal(aDoc.pageCount, 2);
  assert.equal(aDoc.complete, true);
  assert.equal(searchFulltext(root, { q: 'replacementmonograph' }).total, 1);
  assert.equal(searchFulltext(root, { q: 'originalheatexchangerstudy' }).total, 0);

  // 6) 外部 OCR 改写生成的 .txt（旧 .transcript.json 未更新）：索引/伴读都改用新文本
  const externalText = ('External OCR condensation update for the heat exchanger. ' + FILLER).repeat(14);
  writeFileSync(refA.txtPath, externalText);
  writeFileSync(refA.pagesPath, JSON.stringify({ pageCount: 1, pages: [{ page: 1, start: 0, end: externalText.length }] }));
  const switched = await buildFulltextIndex(root);
  assert.equal(switched.candidates, 1, '外部 OCR 改写应进入补齐候选');
  assert.equal(switched.extracted, 1);
  assert.equal(docOf(A).source, 'transcript');
  assert.equal(searchFulltext(root, { q: 'condensation' }).total, 1);
  const externalRead = await transcribePaper(refA, { source: 'auto' });
  assert.equal(externalRead.source, 'cache');
  assert.equal(externalRead.producer, 'legacy', '旧索引标记不能把外部改写文本判成损坏 pdfjs');
  assert.equal(externalRead.text, externalText);
  assert.equal(readFileSync(refA.txtPath, 'utf8'), externalText, '外部 OCR 文本未被重新抽取覆盖');
  const again = await buildFulltextIndex(root);
  assert.equal(again.candidates, 0);
  assert.equal(again.reused, 1);

  // 7a) 公共写盘入口拒绝过短、空、未覆盖整篇、页号越界的内容
  const bad = {
    txtPath: join(dir, 'Reject.txt'),
    pagesPath: join(dir, 'Reject.pages.json'),
    transcriptPath: join(dir, 'Reject.transcript.json'),
  };
  const long = 'a'.repeat(1200);
  assert.equal(publishIndexTranscript(bad, { text: 'short', spans: [{ page: 1, start: 0, end: 5 }], pageCount: 1 }), null);
  assert.equal(publishIndexTranscript(bad, { text: '', spans: [], pageCount: 1 }), null);
  assert.equal(publishIndexTranscript(bad, { text: long, spans: [{ page: 1, start: 0, end: 600 }], pageCount: 1 }), null, '未覆盖到正文末尾');
  assert.equal(publishIndexTranscript(bad, { text: long, spans: [{ page: 1, start: 0, end: 600 }, { page: 3, start: 600, end: 1200 }], pageCount: 2 }), null, '页号超过总页数');
  assert.equal(existsSync(bad.txtPath) || existsSync(bad.pagesPath) || existsSync(bad.transcriptPath), false, '校验失败不落任何文件');

  // 7b) 空文本 PDF：失败，不写 sidecar
  const C = '02-EmptyScan';
  const refC = paperRefFor(root, topic, C);
  writeFileSync(join(dir, C + '.pdf'), await makeTextPdf(['']));
  const failedBuild = await buildFulltextIndex(root);
  assert.equal(failedBuild.candidates, 1);
  assert.equal(docOf(C).failed, true);
  assert.equal(await readTranscript(refC), null);
  assert.equal(existsSync(refC.txtPath) || existsSync(refC.pagesPath), false, '失败篇目不写伴读缓存');

  // 7c) 超过 500 页：只抽到前 500 页，属于不完整结果，不发布
  const B = '03-LongPartial';
  const refB = paperRefFor(root, topic, B);
  writeFileSync(join(dir, B + '.pdf'), await makeLongPdf('PartialCoverage', 501));
  const partial = await buildFulltextIndex(root);
  assert.equal(partial.candidates, 2, '新文档 + 上次失败文档都会进入补齐');
  assert.equal(partial.extracted, 2);
  const bDoc = docOf(B);
  assert.equal(bDoc.failed, false);
  assert.equal(bDoc.source, 'pdf');
  assert.equal(bDoc.complete, false, '501 页只抽 500 页 → 不完整');
  assert.equal(bDoc.sidecar, null);
  assert.equal(existsSync(refB.txtPath) || existsSync(refB.pagesPath) || existsSync(refB.transcriptPath), false, '局部文本不写伴读缓存');
  assert.equal(await readTranscript(refB), null, '阅读器不会 hydration 不完整缓存');

  console.log('transcript-cache-test: all passed');
} finally {
  rmSync(root, { recursive: true, force: true });
  rmSync(process.env.DSH_HOME, { recursive: true, force: true });
}
