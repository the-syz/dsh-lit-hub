// 清单折叠自测：统一折叠组件 + 元数据/索引/同步/状态浮层的折叠与固定底部操作区。
globalThis.window = {
  __ModuleLoader__: { load: (m) => { globalThis.__mod = m } },
  addEventListener: () => {},
  removeEventListener: () => {},
  innerWidth: 1280,
  innerHeight: 800,
};
globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });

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

let failed = 0;
function ok(cond, name) {
  if (cond) console.log('ok   ' + name);
  else { failed += 1; console.log('FAIL ' + name); }
}

function walk(node, out = []) {
  if (node == null || typeof node === 'boolean') return out;
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out; }
  if (typeof node !== 'object') { out.push(node); return out; }
  if (typeof node.type === 'function') { walk(node.type(node.props), out); return out; }
  if (typeof node.type === 'string') out.push(node);
  for (const ch of node.children || []) walk(ch, out);
  return out;
}
const textOf = (node) => walk(node).map((n) => (typeof n === 'string' ? n : (n.children || []).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))).join(' ');

// 1) FoldSection：展开显示提示与逐篇内容；折叠只保留标题/数量与标题行操作
const actionBtn = React.createElement('button', null, '恢复所选 / 全部');
const row = React.createElement('div', null, '逐篇行');
const expanded = C.FoldSection({ label: '已跳过', count: '2 篇', hint: '展开可恢复', actions: actionBtn, children: row });
const expandedText = textOf(expanded);
ok(expandedText.includes('已跳过') && expandedText.includes('2 篇') && expandedText.includes('▾'), '展开时显示标题、数量和向下箭头');
ok(expandedText.includes('恢复所选 / 全部') && expandedText.includes('展开可恢复') && expandedText.includes('逐篇行'), '展开时显示标题行操作、说明和逐篇内容');
ok(walk(expanded).some((n) => n.props && n.props['aria-expanded'] === true), '展开时 aria-expanded=true');
const collapsed = C.FoldSection({ label: '已跳过', count: '2 篇', hint: '展开可恢复', actions: actionBtn, defaultOpen: false, children: row });
const collapsedText = textOf(collapsed);
ok(collapsedText.includes('已跳过') && collapsedText.includes('2 篇') && collapsedText.includes('▸'), '折叠时保留标题、数量和向右箭头');
ok(collapsedText.includes('恢复所选 / 全部') && !collapsedText.includes('展开可恢复') && !collapsedText.includes('逐篇行'), '折叠时逐篇内容与说明隐藏，标题行操作仍在');
ok(walk(collapsed).some((n) => n.props && n.props['aria-expanded'] === false), '折叠时 aria-expanded=false');

// 2) 固定底部 CSS：弹窗与浮层都可滚动内容区、底部操作区不参与压缩
ok(/\.dlh-modal-body\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/.test(src), '弹窗内容区独立滚动且 min-height:0');
ok(/\.dlh-modal-foot\s*\{[^}]*flex:\s*0 0 auto/.test(src), '弹窗底部操作区固定不压缩');
ok(/\.dlh-pop\s*\{[^}]*overflow:\s*hidden[^}]*display:\s*flex[^}]*flex-direction:\s*column/.test(src), '状态浮层纵向 flex 布局并隐藏溢出');
ok(/\.dlh-pop-scroll\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/.test(src), '状态浮层内容区独立滚动');
ok(/\.dlh-pop-foot\s*\{[^}]*flex:\s*0 0 auto/.test(src), '状态浮层底部操作区固定不压缩');

// 3) 各清单统一使用 FoldSection 并把逐篇操作放在展开内容中
const platform = srcTextOf('PlatformPanel');
ok(platform.includes('h(FoldSection,') && platform.includes('defaultOpen: g.key !== \'decided\''), '平台状态浮层：按组折叠，已跳过组默认折叠');
ok(platform.includes("className: 'dlh-pop-scroll'") && platform.includes("className: 'dlh-pop-foot'"), '平台状态浮层：内容滚动、底部按钮固定');
ok(/g\.key === 'decided'[\s\S]*?onClick: \(\) => syncOne\(it\)/.test(platform), '平台状态浮层：逐篇同步/跳过/恢复只在展开的行里出现');

const metaIssues = srcTextOf('MetaIssuesPanel');
ok(metaIssues.includes("key: 'skipped'") && metaIssues.includes('defaultOpen: g.key !== \'skipped\'') && metaIssues.includes('data.skipped'), '元数据状态浮层：已跳过组可手动展开，默认折叠');
ok(metaIssues.includes("actOne(it, 'unskip')") && metaIssues.includes("actOne(it, 'skip')") && metaIssues.includes("tinyBtn('逐篇处理', onOpenList"), '元数据状态浮层：逐篇恢复/跳过/逐篇处理在展开行内');
ok(metaIssues.includes("className: 'dlh-pop-foot'") && metaIssues.includes("className: 'dlh-pop-scroll'"), '元数据状态浮层：底部操作固定');

const indexIssues = srcTextOf('IndexIssuesPanel');
ok(indexIssues.includes('h(FoldSection,') && indexIssues.includes('defaultOpen: true'), '索引状态浮层：分组可折叠');
ok(indexIssues.includes('/api/fulltext/reindex-one') && indexIssues.includes("g.key === 'failed' ? '重新解析' : '建立'"), '索引状态浮层：逐篇重新解析/建立按钮');
ok(indexIssues.includes("className: 'dlh-pop-foot'") && indexIssues.includes("className: 'dlh-pop-scroll'"), '索引状态浮层：底部操作固定');

const indexManage = srcTextOf('IndexManageModal');
ok(indexManage.includes('h(FoldSection,') && indexManage.includes('defaultOpen: true'), '索引管理弹窗：分组可折叠');
ok(indexManage.includes('dlh-modal-body') && indexManage.includes('dlh-modal-foot'), '索引管理弹窗：正文与底部操作分区');

const metaList = srcTextOf('MetaListModal');
ok(metaList.includes("key: 'skipped'") && metaList.includes('defaultOpen: false'), '元数据逐篇清单：已标记不用补默认折叠');
ok(metaList.includes("h(FoldSection, {") && metaList.includes("className: 'dlh-meta-group dlh-meta-skipped'"), '元数据逐篇清单：各待补组与已跳过组统一折叠组件');
ok(metaList.includes("batch('unskip', [it], '已恢复')") && metaList.includes("label: '恢复所选 / 全部'") || metaList.includes("'恢复所选 / 全部'"), '元数据逐篇清单：已跳过组支持逐篇恢复与批量恢复');
ok(!metaList.includes("h('details',"), '元数据逐篇清单不再使用不可控的原生 details');

const syncModal = srcTextOf('SyncManageModal');
ok(syncModal.includes('const buckets = { failed: [], todo: [], decided: [], ok: [] }') && syncModal.includes("key: 'decided'"), '逐篇同步弹窗：按失败/待处理/已跳过/已完成分组');
ok(syncModal.includes("defaultOpen: g.key === 'failed' || g.key === 'todo'"), '逐篇同步弹窗：失败与待处理默认展开，已跳过与已同步默认折叠');
ok(syncModal.includes('const renderRow = (p, idx) =>') && syncModal.includes("decided ? '恢复' : '跳过'"), '逐篇同步弹窗：同步/跳过/恢复操作在展开后的行内');
ok(syncModal.includes('dlh-modal-foot') && syncModal.includes('dlh-modal-body'), '逐篇同步弹窗：底部批量操作固定');

if (failed) {
  console.error(`\n${failed} 项折叠清单自测失败`);
  process.exitCode = 1;
} else {
  console.log('\n折叠清单自测全部通过');
}
