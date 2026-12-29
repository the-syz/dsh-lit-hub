// 加密扫描件自测：带空用户密码的 RC4 加密 PDF（常见「只限制修改」的扫描件）
// 必须先被 qpdf 解密，再按页/按体积切片；需要打开密码的 PDF 给出明确错误。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { PDFDocument } from 'pdf-lib';
import { LightError, splitPdfForLight } from '../dist/mineru-light.js';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-enc-home-'));
const require = createRequire(import.meta.url);
const entry = require.resolve('@neslinesli93/qpdf-wasm');
const createQpdf = require('@neslinesli93/qpdf-wasm');
const factory = createQpdf && createQpdf.default ? createQpdf.default : createQpdf;
const qpdf = await factory({ locateFile: (f) => join(dirname(entry), f), noInitialRun: true });

function qpdfCommand(args) {
  const input = '/enc-test-input.pdf';
  const output = '/enc-test-output.pdf';
  for (const name of [input, output]) {
    try { qpdf.FS.unlink(name); } catch { /* ignore */ }
  }
  return { input, output };
}

async function encryptPdf(bytes, userPassword, ownerPassword) {
  const { input, output } = qpdfCommand();
  qpdf.FS.writeFile(input, bytes);
  let rc;
  try {
    rc = qpdf.callMain(['--allow-weak-crypto', '--encrypt', userPassword, ownerPassword, '128', '--', input, output]);
  } catch (err) {
    throw new Error('测试用 qpdf 加密失败：' + (err && err.message ? err.message : err));
  }
  assert.equal(rc, 0, '测试用 qpdf 加密命令成功');
  const out = qpdf.FS.readFile(output);
  for (const name of [input, output]) {
    try { qpdf.FS.unlink(name); } catch { /* ignore */ }
  }
  return new Uint8Array(out);
}

async function makePdf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([500 + i, 700]);
  return doc.save({ useObjectStreams: true });
}

async function widthsOf(bytes) {
  const doc = await PDFDocument.load(bytes); // 严格加载：加密或损坏的 PDF 会抛错
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}

const root = mkdtempSync(join(tmpdir(), 'lit-hub-enc-'));
try {
  // 1) 23 页、空用户密码 / owner 密码：先解密再切成 1-20 / 21-23，分块严格可读且页序正确
  const raw23 = await makePdf(23);
  const enc23 = await encryptPdf(raw23, '', 'owner-secret');
  assert.ok(enc23.length > 0);
  await assert.rejects(() => PDFDocument.load(enc23), /encrypted/, '原始加密 PDF 严格加载应失败（测试前提）');
  const chunks = await splitPdfForLight(enc23);
  assert.equal(chunks.length, 2, '23 页加密文档切成 2 块');
  assert.equal(chunks[0].pageStart + '-' + chunks[0].pageEnd, '1-20');
  assert.equal(chunks[1].pageStart + '-' + chunks[1].pageEnd, '21-23');
  assert.ok(chunks.every((c) => c.bytes.length !== enc23.length || c.pages === 23));
  const w0 = await widthsOf(chunks[0].bytes);
  const w1 = await widthsOf(chunks[1].bytes);
  assert.deepEqual([...w0, ...w1], Array.from({ length: 23 }, (_, i) => 500 + i), '解密后分块页数、宽度与页序完整保留');
  assert.ok(chunks.every((c) => c.bytes.length < enc23.length), '分块各自都比加密原件小');

  // 2) 小文件（3 页、远小于体积上限）也必须返回解密后的副本，否则上传后仍是空白
  const raw3 = await makePdf(3);
  const enc3 = await encryptPdf(raw3, '', 'owner-secret');
  const small = await splitPdfForLight(enc3);
  assert.equal(small.length, 1);
  assert.equal(small[0].pageStart, 1);
  assert.equal(small[0].pageEnd, 3);
  assert.notEqual(Buffer.compare(Buffer.from(small[0].bytes), Buffer.from(enc3)), 0, '小加密件不再原样上传');
  assert.deepEqual(await widthsOf(small[0].bytes), [500, 501, 502], '小加密件返回的是严格可加载的解密 PDF');

  // 3) 需要打开密码的加密件：不能静默产出坏分块或空文字，给明确错误
  const locked = await encryptPdf(raw3, 'open-secret', 'owner-secret');
  let err = null;
  try { await splitPdfForLight(locked); } catch (e) { err = e; }
  assert.ok(err instanceof LightError, '需要打开密码时抛 LightError');
  assert.equal(err.code, 'PDF_PASSWORD');
  assert.match(err.message, /密码|解密/, '错误信息说明加密/密码问题');

  console.log('mineru-encrypted-test: all passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
