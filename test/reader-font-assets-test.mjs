// 阅读器中文显示自测：pdf.js 的 CMap / 标准字体 / ICC 资源随包本地携带，三处 getDocument 都传入字体选项，静态路由可服务且拒绝路径穿越。
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const vendorDir = join(here, '..', 'vendor', 'paper-reader', 'reader', 'vendor');
const indexHtml = readFileSync(join(here, '..', 'vendor', 'paper-reader', 'reader', 'index.html'), 'utf8');

let pass = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  pass += 1;
  console.log('ok   ' + name);
}

// 1) 资源齐全且非空
const cmaps = readdirSync(join(vendorDir, 'cmaps')).filter((f) => f.endsWith('.bcmap'));
ok('168 CMap files (plus LICENSE) are bundled', cmaps.length === 168 && existsSync(join(vendorDir, 'cmaps', 'LICENSE')));
ok('GBK-EUC-H.bcmap exists (Chinese GBK fonts)', cmaps.includes('GBK-EUC-H.bcmap'));
ok('UniGB-UCS2-H.bcmap exists (Chinese Unicode fonts)', cmaps.includes('UniGB-UCS2-H.bcmap'));
for (const f of ['GBK-EUC-H.bcmap', 'UniGB-UCS2-H.bcmap', 'Adobe-GB1-UCS2.bcmap']) {
  ok(f + ' is non-empty', statSync(join(vendorDir, 'cmaps', f)).size > 0);
}
const fonts = readdirSync(join(vendorDir, 'standard_fonts'));
for (const f of ['FoxitDingbats.pfb', 'FoxitFixed.pfb', 'FoxitSerif.pfb', 'FoxitSymbol.pfb', 'LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'LICENSE_FOXIT', 'LICENSE_LIBERATION']) {
  ok('standard_fonts/' + f + ' is bundled', fonts.includes(f) && statSync(join(vendorDir, 'standard_fonts', f)).size > 0);
}
const iccs = readdirSync(join(vendorDir, 'iccs')).filter((f) => f.endsWith('.icc'));
ok('at least one ICC profile is bundled', iccs.length >= 1 && iccs.includes('CGATS001Compat-v2-micro.icc'));
ok('ICC license is bundled', existsSync(join(vendorDir, 'iccs', 'LICENSE')) && statSync(join(vendorDir, 'iccs', 'LICENSE')).size > 0);
ok('qcms_bg.wasm is bundled', existsSync(join(vendorDir, 'qcms_bg.wasm')) && statSync(join(vendorDir, 'qcms_bg.wasm')).size > 1024);
ok('wasm license files are kept', ['LICENSE_QCMS', 'LICENSE_PDFJS', 'LICENSE_PDFJS_QCMS'].every((f) => existsSync(join(vendorDir, f))));

// 2) 阅读器页面把四项选项传给每一处 getDocument
ok('CMap URL points to the local vendor dir', /PR_CMAP_URL\s*=\s*PR_ASSET_BASE\s*\+\s*'vendor\/cmaps\/'/.test(indexHtml));
ok('standard font URL points to the local vendor dir', /PR_STANDARD_FONT_URL\s*=\s*PR_ASSET_BASE\s*\+\s*'vendor\/standard_fonts\/'/.test(indexHtml));
ok('ICC URL points to the local vendor dir', /PR_ICC_URL\s*=\s*PR_ASSET_BASE\s*\+\s*'vendor\/iccs\/'/.test(indexHtml));
ok('PDF_FONT_OPTIONS has cMapPacked true and the four fields', /const PDF_FONT_OPTIONS = \{[^}]*cMapUrl:\s*PR_CMAP_URL[^}]*cMapPacked:\s*true[^}]*standardFontDataUrl:\s*PR_STANDARD_FONT_URL[^}]*iccUrl:\s*PR_ICC_URL[^}]*\}/.test(indexHtml));
const getDocumentCalls = indexHtml.match(/pdfjsLib\.getDocument\([^;]*?\);/g) || [];
ok('there are at least 3 getDocument call sites', getDocumentCalls.length >= 3);
ok('every getDocument call spreads PDF_FONT_OPTIONS', getDocumentCalls.every((call) => call.includes('...PDF_FONT_OPTIONS')));

// 3) 静态路由真实服务子目录资源，并拒绝穿越
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-reader-font-'));
const { registerRoutes } = await import('../vendor/paper-reader/dist/host.js');
let route = null;
const ctx = {
  webServer: { register: (r) => { route = r; return () => {}; } },
  connection: { requestRejection: () => undefined },
  effect: (fn) => fn(),
};
const dataDir = mkdtempSync(join(tmpdir(), 'lit-hub-reader-font-data-'));
registerRoutes(ctx, { dataDir });
ok('reader route registered under /paper-reader', route && route.path === '/paper-reader' && typeof route.handler === 'function');

function get(url) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      headers: { sent: false },
      writeHead(status, headers) { this.status = status; this.headers = headers || {}; },
      end(buf) {
        if (buf) chunks.push(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf)));
        const body = Buffer.concat(chunks);
        resolve({ status: this.status, headers: this.headers || {}, body });
      },
    };
    const req = { method: 'GET', url, headers: { host: '127.0.0.1:62390' } };
    route.handler(req, res, { id: 'peer' });
  });
}

const bcmap = await get('/paper-reader/vendor/cmaps/GBK-EUC-H.bcmap');
ok('GET cmaps/GBK-EUC-H.bcmap returns 200', bcmap.status === 200);
ok('GET cmaps/GBK-EUC-H.bcmap returns the whole file', bcmap.body.length === statSync(join(vendorDir, 'cmaps', 'GBK-EUC-H.bcmap')).size && bcmap.body.length > 1000);
ok('CMap is served as octet-stream (no charset appended)', /^application\/octet-stream$/.test(bcmap.headers['content-type'] || ''));

const pfb = await get('/paper-reader/vendor/standard_fonts/FoxitSerif.pfb');
ok('GET standard_fonts/FoxitSerif.pfb returns 200', pfb.status === 200 && pfb.body.length > 1000);
const wasm = await get('/paper-reader/vendor/qcms_bg.wasm');
ok('GET qcms_bg.wasm returns 200 application/wasm', wasm.status === 200 && wasm.headers['content-type'] === 'application/wasm' && wasm.body.length === statSync(join(vendorDir, 'qcms_bg.wasm')).size);
const icc = await get('/paper-reader/vendor/iccs/' + iccs[0]);
ok('GET ICC profile returns 200', icc.status === 200 && icc.body.length === statSync(join(vendorDir, 'iccs', iccs[0])).size);

for (const bad of [
  '/paper-reader/vendor/cmaps/..%2f..%2f..%2fpackage.json',
  '/paper-reader/vendor/%2e%2e%2fpackage.json',
  '/paper-reader/vendor/cmaps/sub/deeper.bcmap',
  '/paper-reader/vendor/not_a_real_dir/file.bin',
]) {
  const r = await get(bad);
  ok('rejected: ' + bad + ' -> ' + r.status, r.status === 400 || r.status === 404);
}
const traversal = await get('/paper-reader/vendor/..%2f..%2fpackage.json');
ok('encoded traversal never returns package.json', traversal.status !== 200 && !traversal.body.toString('utf8').includes('"name"'));

console.log(`\n${pass} checks passed`);
