// 设置改版自测：6 个页签、索引页（开关 / 索引状态 / 词表 / 语义检索 / 发现服务）、旧工具页不再含本地索引。
globalThis.window = {
  __ModuleLoader__: { load: (m) => { globalThis.__mod = m } },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  innerWidth: 1280,
  innerHeight: 800,
};
const calls = [];
globalThis.fetch = async (url, init) => {
  const body = init && init.body ? JSON.parse(init.body) : null;
  calls.push({ url: String(url), body });
  if (String(url).includes('/api/platforms')) {
    return { ok: true, json: async () => ({ platforms: { index: body && body.index === false ? false : true, zotero: true, obsidian: false, ima: false }, platformState: { index: !(body && body.index === false), zotero: true, obsidian: false, ima: false, knowledge: {}, referenceType: 'zotero' } }) };
  }
  return { ok: true, json: async () => ({}) };
};

const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  Fragment: 'Fragment',
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
  useCallback: (f) => f,
  useMemo: (f) => f(),
  useRef: (v) => ({ current: v }),
  Component: class {
    constructor(props) { this.props = props; this.state = {} }
    setState(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch) }
  },
};

await import(new URL('../lib/client.js', import.meta.url).href);
const exported = globalThis.__mod.factory((name) => {
  if (name === 'react') return React;
  if (name === 'react-dom') return { createPortal: (node) => node };
  throw new Error('unexpected require: ' + name);
});
const C = exported.__test;
const fs = await import('node:fs');
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const srcTextOf = (fn) => {
  const start = src.indexOf('    function ' + fn + '(');
  const end = start < 0 ? -1 : src.indexOf('\n    function ', start + 10);
  return start < 0 ? '' : src.slice(start, end > start ? end : src.length);
};
const walk = (node, fn) => {
  if (!node) return;
  if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return; }
  if (typeof node !== 'object') return;
  if (typeof node.type === 'function' && !node.type.isReactComponent && !/^class\s/.test(String(node.type))) {
    try { walk(node.type(node.props || {}), fn); } catch { /* 组件依赖运行时上下文时跳过展开 */ }
    return;
  }
  fn(node);
  (node.children || []).forEach((c) => walk(c, fn));
};
const textOf = (node) => {
  let out = '';
  walk(node, (n) => { (n.children || []).forEach((c) => { if (typeof c === 'string' || typeof c === 'number') out += String(c) + ' '; }); });
  return out.replace(/\s+/g, ' ');
};
const allOf = (node, pred) => { const hits = []; walk(node, (n) => { if (pred(n)) hits.push(n); }); return hits; };
const tick = () => new Promise((r) => setTimeout(r, 0));

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed += 1; console.log('  FAIL ' + msg); } };

console.log('设置页签');
{
  const s = srcTextOf('LitHubSettings');
  const labels = ['文献库', '元数据与分类', '索引与检索', '同步与导出', '阅读与伴读', '帮助与说明'];
  let last = -1, ordered = true;
  for (const l of labels) { const i = s.indexOf(`label: '${l}'`); if (i < 0 || i < last) ordered = false; last = i; }
  ok(ordered, '六个页签按顺序出现：' + labels.join(' / '));
  ok(!/label: '(本地索引|外部同步)'/.test(s), '旧的「本地索引」「外部同步」页签已合并');
  ok(s.includes("tab === 'index' ? h(IndexSettings, { state, onSaved: refresh, onOpenReader: () => setTab('reader') }) : null"), '索引页签渲染 IndexSettings');
  ok(s.includes("tab === 'meta' ? h(React.Fragment, null,\n            h(MetaBackfill, { state, onDone: refresh }),"), '元数据页签含 MetaBackfill');
  ok(s.includes("tab === 'sync' ? h(ToolsSettings, {"), '同步页签渲染 ToolsSettings');
  ok(s.includes("const [tab, setTab] = useState(() => (props.initialTab && tabs.some((t) => t.id === props.initialTab) ? props.initialTab : 'library'))"), '支持 initialTab 直达（默认文献库）');
  ok(s.includes("tab === 'reader' ? h(ReaderSettings, { layout: props.layout }) : null"), '阅读页签渲染 ReaderSettings');
  ok(s.includes("tab === 'help' ? h(StatusHelpCard, null) : null"), '帮助页签渲染 StatusHelpCard');
}

console.log('IndexSettings：索引开着');
{
  const v = C.IndexSettings({ state: { status: 'ready', platformState: { index: true } } });
  const text = textOf(v);
  ok(text.includes('全文索引'), '有「全文索引」卡片');
  ok(text.includes('启用全文索引'), '有启用开关');
  ok(text.includes('不需要配凭证'), '说明索引无需凭证');
  const boxes = allOf(v, (n) => n.type === 'input' && n.props && n.props.type === 'checkbox');
  ok(boxes.length >= 1, '渲染了 checkbox');
  ok(text.includes('建立全文索引') && text.includes('读取中…'), '内嵌 LocalIndexPanel（状态 / 建立 / 词表按钮）');
  ok(text.includes('语义检索（可选）') && text.includes('更改会自动应用'), '内嵌 EmbedSettings（语义检索）');
  ok(text.includes('发现本机可用服务') || text.includes('发现'), '内嵌 DiscoverCard（发现本机服务）');
  calls.length = 0;
  await boxes[0].props.onChange({ target: { checked: false } });
  await tick();
  const post = calls.find((c) => c.url.includes('/api/platforms'));
  ok(!!post && post.body && post.body.index === false, '关掉开关会 POST /api/platforms { index: false }');
  ok(!/api\/reader-settings/.test(JSON.stringify(calls)), '索引开关不会误写阅读器设置');
}

console.log('IndexSettings：索引关着');
{
  const v = C.IndexSettings({ state: { status: 'ready', platformState: { index: false } } });
  const text = textOf(v);
  ok(text.includes('全文索引已关闭'), '说明关闭后的行为');
  ok(!text.includes('建立全文索引') && !text.includes('读取中…'), '不再显示索引状态 / 词表');
  ok(!text.includes('语义检索（可选）'), '关闭时隐藏语义检索设置（避免误以为还在用）');
  ok(!text.includes('发现本机可用服务'), '关闭时仍保留「发现本机服务」卡（它是通用设置助手）');
  const boxes = allOf(v, (n) => n.type === 'input' && n.props && n.props.type === 'checkbox');
  ok(boxes.length === 1 && boxes[0].props.checked === false, '开关处于未勾选状态');
}

console.log('EmbedSettings：语义检索设置');
{
  const v = C.EmbedSettings({});
  const text = textOf(v);
  ok(text.includes('语义检索（可选）'), '标题');
  ok(text.includes('不配也能用关键词搜正文'), '说明可选项');
  const inputs = allOf(v, (n) => n.type === 'input');
  ok(inputs.length === 3, '端点 / 模型 / API Key 三个输入框');
  ok(inputs[2].props.type === 'password', 'API Key 用密码框');
  ok(text.includes('清除') && text.includes('更改会自动应用') && !text.includes('保存'), '只有清除按钮，说明会自动应用');
  ok(srcTextOf('EmbedSettings').includes("api('/api/reader-settings', { embed: payload })") && srcTextOf('EmbedSettings').includes("...(typedKey ? { apiKey: typedKey } : {})"), '输入后自动提交 /api/reader-settings embed（留空不带 Key）');
  ok(srcTextOf('EmbedSettings').includes("api('/api/reader-settings', { embed: { clear: true } })") && srcTextOf('EmbedSettings').includes('useAutoApply('), '清除仍即时提交 embed.clear，输入走自动应用');
}

console.log('设置自动应用：无保存按钮');
{
  for (const name of ['TaxonomySettings', 'ObsidianSettings', 'EmbedSettings', 'EndNoteSettings', 'ReaderSettings', 'ImaSettings', 'ZoteroSettings', 'MetaManualForm']) {
    const s = srcTextOf(name);
    ok(s.includes('useAutoApply('), name + ' 使用 useAutoApply');
    ok(s.includes('自动应用') || name === 'MetaManualForm', name + ' 有自动应用状态提示');
    ok(!s.includes("'保存'") && !s.includes("'保存更改'") && !s.includes("'保存检索设置'") && !s.includes("'保存翻译设置'") && !s.includes("'保存解析设置'"), name + ' 不再有保存类按钮');
  }
  const hook = srcTextOf('useAutoApply');
  ok(hook.includes('setTimeout') && hook.includes('clearTimeout'), 'hook：输入防抖并清理旧计时器');
  ok(hook.includes('chainRef.current') && hook.includes('pendingRef.current'), 'hook：连续改动走 Promise 链串行落盘');
  ok(hook.includes('useEffect(() => () => { enqueue() }, [])'), 'hook：卸载时补发未提交改动');
  const reader = srcTextOf('ReaderSettings');
  ok(reader.includes("patch.mineru = { mode: 'local', localBaseUrl: muBase, localApiKey: muKey }") && reader.includes("patch.mineru = { mode: 'cloud', cloudBaseUrl: muBase, cloudApiKey: muKey }"), 'ReaderSettings：本地 / 云端地址与 Key 分开提交');
  const ima = srcTextOf('ImaSettings');
  ok(ima.includes('immediateRef.current = true') && ima.includes('useAutoApply(hydrated, apply'), 'ImaSettings：密钥留空不改，选择立即应用');
  const zotero = srcTextOf('ZoteroSettings');
  ok(zotero.includes('immediateRef.current = true') && zotero.includes('useAutoApply(hydrated, apply') && !zotero.includes('改完点上面的「保存」'), 'ZoteroSettings：勾选 / 选择立即应用，提示已改');
}

console.log('ToolsSettings / ReaderSettings：拆分后各归其位');
{
  const tools = srcTextOf('ToolsSettings');
  ok(!tools.includes('LocalIndexPanel'), '同步页不再渲染 LocalIndexPanel');
  ok(!tools.includes('DiscoverCard'), '同步页不再渲染 DiscoverCard');
  ok(!tools.includes('EmbedSettings'), '同步页不再渲染 EmbedSettings');
  ok(!tools.includes('语义检索'), '同步页不再出现语义检索设置');
  ok(!tools.includes('启用全文索引'), '同步页不再有全文索引开关');
  ok(tools.includes('MetaBackfill') === false, '元数据补全不在同步页（已移到元数据页签）');
  const reader = srcTextOf('ReaderSettings');
  ok(reader.includes('翻译（左栏译文 / 划词翻译）'), '阅读页保留翻译设置');
  ok(reader.includes('扫描件解析（MinerU）'), '阅读页保留 MinerU 设置');
  ok(reader.includes('MinerU 轻量解析（免 Token）') && reader.includes("value: 'light'"), '扫描件解析提供免 Token 的 MinerU 轻量选项');
  ok(reader.includes("muMode === 'light'") && reader.includes("mode: 'light'"), '选轻量时隐藏本地 / 云端输入并保存 mode=light');
  ok(!reader.includes('保存检索设置') && !reader.includes('embed'), '语义检索从阅读页移到索引页');
  ok(reader.includes('语义检索端点在「索引与检索」里'), '阅读页提示语义检索的新位置');
  ok(!reader.includes('tr.hasKey ? \'\' : \'未设置\''), '不再借用翻译 Key 的状态显示检索 Key 占位');
  const idx = srcTextOf('IndexSettings');
  ok(idx.includes('DiscoverCard') && idx.includes('EmbedSettings') && idx.includes('LocalIndexPanel'), '索引页汇聚索引相关组件');
  ok(idx.includes("mode: 'light'") || srcTextOf('ReaderSettings').includes("mode: 'light'"), '轻量解析设置仍可在设置内修改');
}

console.log('设置内的进度条与逐篇操作');
{
  const sync = srcTextOf('SyncManageModal');
  ok(sync.includes("api('/api/paper/upload'") && sync.includes("target: platform"), '逐篇同步：Zotero / IMA 单篇上传');
  ok(sync.includes("api('/api/platform/sync', { platform: 'obsidian'") || sync.includes("api('/api/platform/sync', { platform, items: picked })"), '逐篇同步：Obsidian 写入');
  ok(sync.includes("api('/api/paper/decide'") && sync.includes("decision: decided ? 'retry' : 'skip'"), '逐篇同步：跳过 / 恢复');
  ok(sync.includes("'/api/ima/job'") && sync.includes("'/api/zotero/job'") && sync.includes('api(jobPath)'), '批量同步轮询任务进度');
  ok(sync.includes('ProgressBar') && sync.includes('同步待处理'), '批量同步显示进度条');
  for (const name of ['ObsidianSettings', 'ImaSettings', 'ZoteroSettings']) {
    const s = srcTextOf(name);
    ok(s.includes('SyncManageModal') && s.includes('逐篇同步管理…'), name + ' 可从设置打开逐篇同步弹窗');
    ok(s.includes('ProgressBar'), name + ' 有加载进度条');
  }
  const meta = srcTextOf('MetaBackfill');
  ok(meta.includes('ProgressBar'), '元数据补齐有进度条');
  const wiz = srcTextOf('OnboardingWizard');
  ok(wiz.includes('ProgressBar') && wiz.includes('/api/organize/job'), '建库向导轮询分类任务并显示进度条');
  ok(wiz.includes("const [phase, setPhase] = useState('')"), '建库向导声明 phase 状态');
  const reader = srcTextOf('ReaderView');
  ok(reader.includes('ProgressBar') && reader.includes('onLoad'), '阅读器打开时显示进度条');
  const local = srcTextOf('LocalIndexPanel');
  ok(local.includes('build(false)') && local.includes('build(true)') && local.includes('重建索引'),
    '索引设置：补齐只补缺失/变化/失败，重建是独立按钮');
  ok(local.includes('jobStage') && local.includes('正在补齐全文索引'), '索引进度区分补齐/重建/重新解析');
  ok(local.includes("st.lightEnabled === false") && local.includes('未收录'), '轻量解析未开启且缺文字层时提示去设置开启');
  const indexModal = srcTextOf('IndexManageModal');
  ok(indexModal.includes('d.progress') && indexModal.includes('补齐索引') && indexModal.includes('重建索引'),
    '逐篇索引弹窗用候选进度条，并提供补齐与重建');
  const issues = srcTextOf('IndexIssuesPanel');
  ok(issues.includes('d.progress') && issues.includes('正在补齐全文索引'), '状态浮层的索引面板用候选进度并显示当前阶段');
}

console.log('文献库位置、内容建库与论文菜单');
{
  const inbox = srcTextOf('InboxLocationSetting');
  ok(inbox.includes("api('/api/settings/inbox'") && inbox.includes('useAutoApply') && inbox.includes('恢复默认位置'), '收件箱位置自动应用并支持选择/恢复默认');
  ok(!inbox.includes('保存更改') && !inbox.includes('保存设置'), '收件箱位置没有手动保存按钮');
  ok(srcTextOf('LitHubSettings').includes('InboxLocationSetting'), '收件箱位置位于设置 → 文献库');
  const page = srcTextOf('LitHubPage');
  ok(page.includes("api('/api/library/open-folder'") && page.includes('打开文献库位置'), '文献库标题区可打开文献库位置');
  const menu = srcTextOf('PaperMenu');
  ok(menu.includes('打开论文所在位置') && menu.includes("api('/api/paper/open-folder'"), '论文菜单可打开论文所在位置');
  ok(menu.includes('按论文标题重命名文件') && menu.includes("api('/api/paper/rename'"), '论文菜单可按论文标题重命名并保留编号');
  const wiz = srcTextOf('OnboardingWizard');
  ok(wiz.includes('读取 PDF 内容') && wiz.includes('按论文标题重命名') && !wiz.includes('按文件标题建库'), '建库向导说明按 PDF 内容提题、聚类与重命名');
}

if (failed) { console.error(`\n${failed} 项失败`); process.exit(1); }
console.log('\nall settings-ui checks passed');
