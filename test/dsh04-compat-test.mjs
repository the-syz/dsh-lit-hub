// DSH 0.4 兼容自测：uiWorkspace.sessions 列表快照已移除，伴读对话仍需立即打开会话并挂载阅读页签。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const calls = [];
let sessionReply = { ok: true, sessionId: 'dpr-test-fixture-1', n: 1, reused: false, created: true };
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), method: (init && init.method) || 'GET', body: init && init.body });
  return { ok: true, json: async () => sessionReply };
};
globalThis.window = {
  __ModuleLoader__: { load: (m) => { globalThis.__mod = m } },
  addEventListener: () => {},
};
const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: 'Fragment',
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
  useCallback: (f) => f,
  useMemo: (f) => f(),
  useRef: (v) => ({ current: v }),
  Component: class {
    constructor(props) { this.props = props; this.state = {} }
    setState() {}
  },
};
const ReactDOM = { createPortal: () => null };

await import(new URL('../lib/client.js', import.meta.url).href);
const exported = globalThis.__mod.factory((name) => {
  if (name === 'react') return React;
  if (name === 'react-dom') return ReactDOM;
  throw new Error('unexpected require: ' + name);
});
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

let pass = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  pass += 1;
  console.log('ok   ' + name);
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

ok('client version matches package version', exported.__test.version === 'v' + pkg.version);
ok('peer range advertises DSH 0.4 prereleases while keeping 0.2/0.3', />=0\.4\.0-rc\.1 <0\.5\.0-0/.test(pkg.peerDependencies['@deepseek-ai/dsh-tools']) && />=0\.2\.0-rc\.2/.test(pkg.peerDependencies['@deepseek-ai/dsh-tools']));

function applyWith(uiWorkspace, sidebarRight, layout) {
  const ctx = {
    effect: (fn) => fn(),
    locale: { register: () => () => {}, bind: () => (k) => k },
    slots: { inject: (name, cb) => cb(), register: () => () => {} },
    sidebarRightTabs: { register: () => () => {}, get: () => ({}) },
    layout,
    sidebarRight,
    uiWorkspace,
  };
  exported.apply(ctx);
}

// DSH 0.4：没有 uiWorkspace.sessions，openSession 同步切换 mainView 并自己加载历史。
const opened = [];
const tabs = [];
const selected = [];
const rightbar = [];
applyWith(
  { openSession: (id) => { opened.push(id); return Promise.resolve(); } },
  { openTab: (kind, options) => tabs.push({ kind, options }) },
  { selectPanel: (id) => selected.push(id), openRightbar: (...args) => rightbar.push(args) },
);
exported.__test.chatFlow({ topic: '测试专题', name: '测试论文', title: '测试论文' }, false);
await wait(80);
ok('0.4 chatFlow requests the paper session', calls.some((c) => c.url === '/lit-hub/api/paper/session' && c.method === 'POST'));
ok('0.4 openSession is called without legacy sessions list', opened.length === 1 && opened[0] === 'dpr-test-fixture-1');
ok('0.4 main panel is switched before opening the session', selected[0] === null);
await wait(320);
ok('right-side reader tab is opened after the session', tabs.length === 1 && tabs[0].kind === 'lit-hub-reader' && tabs[0].options.revealIfOpened === true);
ok('rightbar is expanded for the reader', rightbar.length === 1 && rightbar[0][0] === true);

// DSH 0.2/0.3：旧列表仍存在时继续等新会话出现在列表里，再调用 openSession。
const legacyOpened = [];
let legacyRows = {};
const legacyTabs = [];
const legacyState = { openSession: (id) => legacyOpened.push(id) };
legacyState.sessions = { list: { getSnapshot: () => ({ byId: legacyRows, ids: Object.keys(legacyRows) }) } };
applyWith(legacyState, { openTab: (kind) => legacyTabs.push(kind) }, { selectPanel: () => {}, openRightbar: () => {} });
sessionReply = { ok: true, sessionId: 'dpr-test-legacy-1', n: 0, reused: false, created: true };
exported.__test.chatFlow({ topic: '旧专题', name: '旧论文' }, false);
await wait(50);
ok('legacy list path waits for listing before opening', legacyOpened.length === 0);
legacyRows = { 'dpr-test-legacy-1': { sessionId: 'dpr-test-legacy-1' } };
await wait(180);
ok('legacy list path opens once the session appears', legacyOpened.length === 1 && legacyOpened[0] === 'dpr-test-legacy-1');
await wait(320);
ok('legacy path still docks the reader tab', legacyTabs.length === 1 && legacyTabs[0] === 'lit-hub-reader');

console.log(`\n${pass} checks passed`);
