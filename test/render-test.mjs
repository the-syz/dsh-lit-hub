// 渲染自测：真的把这些组件执行一遍，抓「只在渲染时才炸」的错误
// （典型：组件里引用了一个没解构出来的变量 —— 之前 LibrarySetup 就这样白屏）。
//
// 假 React 的 useState 会返回调用方给的值，useEffect/useCallback 直接执行/直通，
// 所以组件体与大致渲染路径都会跑到；返回的元素树不递归展开，够用。
globalThis.window = {
  __ModuleLoader__: { load: (m) => { globalThis.__mod = m } },
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });

const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: 'Fragment',
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  // 真的执行一次 effect 回调：组件里引用到未声明变量（作用域错）这类 bug 只有跑 effect 才暴露
  useEffect: (fn) => {
    try {
      const cleanup = typeof fn === 'function' ? fn() : undefined;
      if (typeof cleanup === 'function') cleanup();
    } catch (err) {
      throw err;
    }
  },
  useCallback: (f) => f,
  useMemo: (f) => f(),
  useRef: (v) => ({ current: v }),
  Component: class {
    constructor(props) { this.props = props; this.state = {} }
    setState(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch) }
  },
};
globalThis.window.__ModuleLoader__ && void 0;

await import(new URL('../lib/client.js', import.meta.url).href);
const exported = globalThis.__mod.factory((name) => {
  if (name === 'react') return React;
  if (name === 'react-dom') return { createPortal: () => null };
  throw new Error('unexpected require: ' + name);
});
const C = exported.__test;
if (!C) throw new Error('__test components missing');

const lib = {
  state: null, setState() {}, busy: false, setBusy() {}, msg: null, setMsg() {},
  refresh: async () => {}, pick: async () => null,
};

const ready = {
  libraryRoot: 'D:\\书库\\library',
  status: 'ready',
  platforms: [
    { id: 'zotero', group: 'reference', label: 'Zotero', ready: true, enabled: true },
    { id: 'ima', group: 'knowledge', label: 'IMA 知识库', ready: true, enabled: true },
    { id: 'bibtex', group: 'reference', label: '本地 BibTeX', ready: false, enabled: false },
    { id: 'obsidian', group: 'knowledge', label: 'Obsidian', ready: false, enabled: false },
  ],
  platformState: { referenceType: 'zotero', knowledge: { ima: true, obsidian: false }, index: true },
  library: {
    total: 321,
    missingMeta: 0,
    taxonomy: { 换热器设计与强化传热: '传热' },
    topics: [
      { name: '换热器设计与强化传热', category: '传热', count: 2, missingMeta: 0, papers: [
        { name: '1-a.pdf', stem: '1-a', no: '1', title: 'a', size: 1024, hasMeta: true, category: '传热' },
        { name: 'b.pdf', stem: 'b', no: null, title: 'b', size: 2048, hasMeta: false, category: '传热' },
      ] },
    ],
    categories: [{ name: '传热', topics: ['换热器设计与强化传热'], count: 2 }],
    taxonomyConfig: {
      version: 2,
      enabled: true,
      categories: [{ name: '传热', topics: ['换热器设计与强化传热'] }],
      topicKeywords: { 换热器设计与强化传热: ['heat exchanger', '换热器'] },
    },
  },
};

const cases = [
  ['LibrarySetup (未纳入)', () => C.LibrarySetup({ lib })],
  ['LibrarySetup (已纳入)', () => C.LibrarySetup({ lib: { ...lib, state: ready } })],
  ['LitHubPage (state=null)', () => C.LitHubPage({ uiWorkspace: {}, lib })],
  ['LitHubPage (ready)', () => C.LitHubPage({ uiWorkspace: {}, lib: { ...lib, state: ready } })],
  ['LitHubPage (missing)', () => C.LitHubPage({ uIWorkspace: {}, uiWorkspace: {}, lib: { ...lib, state: { ...ready, status: 'missing' } } })],
  ['LitHubSettings (ready)', () => C.LitHubSettings({ uiWorkspace: {}, lib: { ...lib, state: ready } })],
  ['LitHubSettings (unset)', () => C.LitHubSettings({ uiWorkspace: {}, lib })],
  ['LibraryTree', () => C.LibraryTree({ lib: { ...lib, state: ready } })],
  ['SyncDot (四态)', () => {
    const Dot = C.SyncDot;
    for (const [k, st] of [['zotero', 'verified'], ['zotero', null], ['ima', 'uploaded'], ['ima', 'failed-add'], ['zotero', 'skipped-duplicate']]) Dot({ kind: k, status: st });
    return null;
  }],
  ['LibraryTree (empty)', () => C.LibraryTree({ lib })],
  ['InboxPanel', () => C.InboxPanel({ lib: { ...lib, state: { ...ready, inbox: [{ name: 'x.pdf', title: 'a paper', size: 1024, suggestedTopic: '污垢与结垢' }] } } })],
  ['InboxPanel (empty)', () => C.InboxPanel({ lib })],
  ['TaxonomySettings', () => C.TaxonomySettings({ state: ready, onSaved: () => {} })],
  ['TaxonomySettings (flat)', () => { const st = { ...ready, library: { ...ready.library, taxonomyConfig: { ...ready.library.taxonomyConfig, enabled: false } } }; return C.TaxonomySettings({ state: st, onSaved: () => {} }) }],
  ["ZoteroSettings", () => C.ZoteroSettings({})],
  ['ImaSettings', () => C.ImaSettings({})],
  ['ImaSettings (categories)', () => C.ImaSettings({ categories: ['传热', '机器学习', '其他'], onSynced: () => {} })],
  ['SyncManageModal (Zotero)', () => C.SyncManageModal({ platform: 'zotero', onClose() {}, onChanged() {} })],
  ['SyncManageModal (IMA)', () => C.SyncManageModal({ platform: 'ima', onClose() {}, onChanged() {} })],
  ['SyncManageModal (Obsidian)', () => C.SyncManageModal({ platform: 'obsidian', onClose() {}, onChanged() {} })],
  ['SearchPanel', () => C.SearchPanel({
    query: 'wilson',
    loading: false,
    data: { total: 2, took: 3, query: 'wilson', items: [
      { no: '30', topic: '换热器设计与强化传热', name: '30-用Wilson图解法确定放热系数时应注意的问题.pdf', title: '用Wilson图解法确定放热系数时应注意的问题', authors: ['李思远'], year: 2007, doi: '', tags: [], match: { field: 'title', score: 600 } },
      { no: '144', topic: '换热器设计与强化传热', name: '144-wilson.pdf', title: 'wilson plot method', authors: ['A. Author'], year: 2018, doi: '', tags: [], match: { field: 'title', score: 600 } },
    ] },
    onOpen() {}, onClear() {},
  })],
  ['SearchPanel (全文未建)', () => C.SearchPanel({
    query: 'wilson', loading: false,
    data: { total: 1, took: 2, items: [{ no: '30', topic: 'T', name: '30-x.pdf', title: 'x', authors: [], tags: [] }] },
    ft: { built: false, total: 0, items: [] }, ftLoading: false,
    ftStatus: { built: false, docs: 0, total: 3, chars: 0, building: true, done: 1 },
    onBuildFt() {}, onOpen() {}, onOpenPage() {}, onClear() {},
  })],
  ['SearchPanel (全文命中)', () => C.SearchPanel({
    query: 'pressure drop', loading: false,
    data: { total: 0, took: 2, items: [] },
    ft: { built: true, total: 1, took: 5, items: [{ no: '1', topic: 'T', name: '1-a', title: 'a', page: 3, snippet: '…the pressure drop…', matchedTerms: ['pressure'] }] },
    ftLoading: false, ftStatus: { built: true, docs: 3, total: 3, chars: 1000, building: false },
    onBuildFt() {}, onOpen() {}, onOpenPage() {}, onClear() {},
  })],
  ['SearchPanel (索引关闭)', () => C.SearchPanel({
    query: 'x', loading: false, data: { total: 0, took: 1, items: [] },
    ft: { built: false, disabled: true, total: 0, items: [] }, ftLoading: false, ftStatus: { built: false },
    onBuildFt() {}, onOpen() {}, onOpenPage() {}, onClear() {},
  })],
  ['LocalIndexPanel', () => C.LocalIndexPanel()],
  ['MetaIssuesPanel', () => C.MetaIssuesPanel({ x: 20, y: 20, total: 4, counts: { ok: 1, missing: 1, incomplete: 1, skipped: 1 }, onClose() {}, onChanged() {}, onOpenList() {} })],
  ['IndexIssuesPanel', () => C.IndexIssuesPanel({ x: 20, y: 20, total: 4, onClose() {}, onChanged() {}, onOpenSettings() {} })],
  ['IndexSettings', () => C.IndexSettings({ state: ready, onSaved() {} })],
  ['IndexSettings (关闭)', () => C.IndexSettings({ state: { ...ready, platformState: { ...ready.platformState, index: false } }, onSaved() {} })],
  ['EmbedSettings', () => C.EmbedSettings({ onSaved() {} })],
  ['ToolsSettings', () => C.ToolsSettings({ state: ready, onSaved() {}, onJump() {}, categories: ['传热'] })],
  ['StorageCard', () => C.StorageCard({})],
  ['OnboardingWizard', () => C.OnboardingWizard({ state: { organize: { needsOrganize: true, needsInit: true, hasTopics: false, flatCount: 3, dirs: [] } }, onClose() {}, onDone() {} })],
  ['OnboardingWizard (已成型库)', () => C.OnboardingWizard({ state: { organize: { needsOrganize: false, needsInit: false, hasTopics: true, flatCount: 0, dirs: ['换热器设计'] } }, onClose() {}, onDone() {} })],
  ['ToolsSettings (未选)', () => C.ToolsSettings({ state: { ...ready, platforms: ready.platforms.map((p) => ({ ...p, enabled: false })), platformState: { referenceType: 'none', knowledge: { ima: false, obsidian: false }, index: true } }, onSaved() {}, onJump() {}, categories: ['传热'] })],
  ['PlatformPanel', () => C.PlatformPanel({
    platform: 'zotero', x: 20, y: 40,
    stats: { ok: 1, skipped: 0, failed: 0, pending: 1, present: 1 },
    total: 319, onClose() {}, onChanged() {},
  })],
  ['SettingsModal', () => C.SettingsModal({ uiWorkspace: {}, layout: { selectPanel() {} }, onClose() {} })],
  ['PaperMenu', () => C.PaperMenu({ paper: ready.library.topics[0].papers[0], topic: '换热器设计与强化传热', topics: ['换热器设计与强化传热', '污垢与结垢'], onClose() {}, onChanged() {} })],
  ['PaperMenu (带状态)', () => C.PaperMenu({ paper: { ...ready.library.topics[0].papers[0], metaState: { state: 'ok', detail: '元数据完整' }, indexState: { state: 'indexed' } }, state: { ...ready, enabledPlatforms: [{ id: 'zotero' }, { id: 'ima' }, { id: 'obsidian' }] }, topic: '换热器设计与强化传热', topics: ['换热器设计与强化传热'], onClose() {}, onChanged() {} })],
  ['StatusOverview', () => C.StatusOverview({
    lib: {
      state: {
        ...ready,
        enabledPlatforms: [{ id: 'zotero' }, { id: 'ima' }, { id: 'obsidian' }],
        jobs: [{ id: 'fulltext', kind: 'pauseable', label: '全文索引', detail: '已处理 3/10 篇' }],
        statusSummary: {
          total: 2,
          meta: { total: 2, ok: 1, missing: 1, incomplete: 0, skipped: 0 },
          index: { total: 2, built: true, indexed: 1, failed: 0, todo: 1 },
          platforms: {
            zotero: { done: 1, ok: 1, failed: 0, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
            ima: { done: 0, ok: 0, failed: 1, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
            obsidian: { done: 2, ok: 2, failed: 0, pending: 0, decided: 0, duplicate: 0, skipped: 0 },
          },
        },
      },
      refresh: async () => {},
    },
    onOpenPlatform() {},
  })],
  ['StatusDots', () => C.StatusDots({ title: 'a', items: C.paperStatusItems({ enabledPlatforms: [{ id: 'zotero' }] }, { metaState: { state: 'ok' }, indexState: { state: 'none' }, zotero: 'verified' }) })],
  ['ReaderView', () => { const v = C.ReaderView({ reader: { topic: '换热器设计与强化传热', name: '296-Dynamics of vapor bubbles and boiling heat transfer', title: 'Dynamics of vapor bubbles', no: '296' }, onClose() {} }); if (!v) throw new Error('no vnode'); return v }],
  ['ReaderSettings', () => C.ReaderSettings({ layout: { openRightbar() {}, closeRightbar() {} } })],
  ['CiteExport', () => C.CiteExport({ state: ready, onDone() {} })],
  ['EndNoteSettings', () => C.EndNoteSettings({ onSaved() {} })],
  ['ObsidianSettings (ready)', () => C.ObsidianSettings({ state: { ...ready, obsidian: {
    settings: { vaultPath: 'D:\\vault\\notes', noteDir: '文献笔记', copyPdf: false },
    vault: { path: 'D:\\vault\\notes', name: 'notes', open: true },
    installed: true,
    vaults: [{ path: 'D:\\vault\\notes', name: 'notes', open: true }],
    ready: true,
  } }, onSaved() {} })],
  ['ObsidianSettings (未装)', () => C.ObsidianSettings({ state: { ...ready, obsidian: { settings: {}, vault: null, installed: false, vaults: [], ready: false } }, onSaved() {} })],
  ['Boundary', () => new C.Boundary({ tag: 'main' }).render()],
];

let failed = 0;
for (const [name, run] of cases) {
  try {
    run();
    console.log('ok   ' + name);
  } catch (e) {
    failed += 1;
    console.log('FAIL ' + name + ' → ' + (e && e.message));
  }
}
if (failed) {
  console.error(`\n${failed} 个组件渲染失败`);
  process.exitCode = 1;
} else {
  console.log('\n所有组件都能渲染');
}
