// 状态展示自测：平台短词、单篇统一状态（圆点/悬停卡/详情共用）、总览里的平台进度。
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

// 1) syncInfo 短词
const words = [
  ['zotero', 'verified', false, '已关联'],
  ['zotero', null, false, '未同步'],
  ['zotero', 'failed-add', false, '同步失败'],
  ['zotero', 'local-only', false, '待决定'],
  ['zotero', 'skipped-duplicate', false, '待决定'],
  ['zotero', 'local-only', true, '已跳过'],
  ['ima', 'uploaded', false, '已上传'],
  ['ima', 'skipped-duplicate', false, '已有'],
  ['ima', 'failed-add', false, '上传失败'],
  ['ima', 'skipped-oversize', false, '待决定'],
  ['ima', null, false, '未上传'],
  ['obsidian', 'published', false, '已写入'],
  ['obsidian', 'updated', false, '已写入'],
  ['obsidian', 'removed', false, '已移除'],
  ['obsidian', 'failed-write', false, '写入失败'],
  ['obsidian', null, false, '未写入'],
];
for (const [kind, status, decided, word] of words) {
  const info = C.syncInfo(kind, status, decided);
  ok(info.word === word && typeof info.text === 'string' && info.text.length > 0, `syncInfo ${kind}/${status}/${decided} → ${word}`);
}

// 1b) /api/paper 返回的是原始同步对象（带 status / decided_at / reason / error），不能当成字符串拼进界面
const objectCases = [
  ['zotero', { status: 'verified', reason: '双链对上了' }, false, '已关联'],
  ['zotero', { status: 'local-only', decided_at: '2026-12-01T00:00:00Z' }, undefined, '已跳过'],
  ['zotero', { status: 'failed-add', error: 'timeout' }, false, '同步失败'],
  ['ima', { status: 'uploaded', uploaded_at: '2026-12-01T00:00:00Z' }, false, '已上传'],
  ['ima', { status: 'skipped-oversize', reason: 'too big' }, false, '待决定'],
  ['ima', { status: 'failed-add', error: 'timeout' }, false, '上传失败'],
  ['obsidian', { status: 'failed-write', error: 'EACCES' }, false, '写入失败'],
  ['obsidian', { status: 'published', path: 'a.md' }, false, '已写入'],
];
for (const [kind, raw, decided, word] of objectCases) {
  const info = C.syncInfo(kind, raw, decided);
  ok(info.word === word && typeof info.text === 'string' && info.text.length > 0 && !JSON.stringify(info).includes('[object Object]'), `syncInfo 对象 ${kind}/${raw.status}/${decided} → ${word}`);
}
ok(C.syncInfo('zotero', { status: 'verified', reason: 'x' }, false).color === C.syncInfo('zotero', 'verified', false).color, '对象与字符串给出相同颜色');
ok(C.syncInfo('ima', null, false).word === '未上传' && C.syncInfo('ima', {}, false).word === '未上传', '空对象按未开始处理');

// 2) paperStatusItems：固定顺序、只列已启用平台、灰点/彩色语义一致
const allOn = { enabledPlatforms: [{ id: 'zotero' }, { id: 'ima' }, { id: 'obsidian' }] };
const paper = {
  metaState: { state: 'ok' }, indexState: { state: 'failed' },
  zotero: 'verified', ima: null, obsidian: 'failed-x', zoteroDecided: false, imaDecided: false,
};
const items = C.paperStatusItems(allOn, paper);
ok(items.map((x) => x.key).join(',') === 'meta,index,zotero,ima,obsidian', '五个状态按固定顺序出现');
ok(items.map((x) => x.word).join('|') === '完整|未收录|已关联|未上传|写入失败', '状态短词');
ok(items[0].color === items[2].color && items[1].color === items[4].color && items[3].color !== items[0].color, '颜色：绿=办妥 红=失败 灰=未开始');
ok(!C.paperStatusItems({ enabledPlatforms: [{ id: 'zotero' }] }, paper).some((x) => x.key === 'obsidian'), '未启用平台不显示');
ok(C.paperStatusItems({ platforms: [{ id: 'ima', enabled: true }, { id: 'obsidian', enabled: false }] }, paper).map((x) => x.key).join(',') === 'meta,index,ima', '回退 platforms.enabled');
ok(!C.paperStatusItems({ enabledPlatforms: [{ id: 'zotero' }, { id: 'bibtex' }, { id: 'endnote' }] }, paper).some((x) => x.key === 'bibtex' || x.key === 'endnote'), '引用导出平台不进状态圆点');
const rawPaper = { ...paper, zotero: { status: 'verified', reason: '双链对上了' }, ima: { status: 'uploaded', key: 'k' }, obsidian: { status: 'failed-write', error: 'EACCES' } };
const rawItems = C.paperStatusItems(allOn, rawPaper);
ok(rawItems.map((x) => x.word).join('|') === '完整|未收录|已关联|已上传|写入失败', '⋯ 菜单合并详情对象后仍显示正确短词');
ok(!rawItems.some((x) => /\[object Object\]/.test(x.word + x.detail)), '短词与说明不出现 [object Object]');
ok(rawItems[3].color === rawItems[2].color && rawItems[4].color === rawItems[1].color, '对象状态的圆点颜色与字符串一致（上传成功=绿，写入失败=红）');

// 3) StatusDots 只渲染静态圆点（不做悬停/聚焦浮层），无障碍标签带全部状态
const dots = C.StatusDots({ items, title: '测试文献' });
const dotNodes = walk(dots).filter((n) => n.type === 'span' && n.props.className === 'dlh-dot');
ok(dotNodes.length === items.length, '每项一个圆点');
ok(dotNodes.every((n) => n.props.style && n.props.style.background), '圆点带颜色');
const cluster = walk(dots).find((n) => n.type === 'span' && n.props.className === 'dlh-statusdots');
ok(!!cluster && cluster.props.role === 'img' && /元数据 完整/.test(cluster.props['aria-label']) && /Obsidian 写入失败/.test(cluster.props['aria-label']), '静态圆点簇的 aria-label 含全部状态');
ok(!!cluster && cluster.props.tabIndex === undefined && !cluster.props.onMouseEnter && !cluster.props.onMouseLeave && !cluster.props.onFocus && !cluster.props.onBlur, '圆点不再响应悬停或键盘聚焦');
ok(!textOf(dots).includes('完整'), '默认不展开文字标签');
const dotsSource = srcTextOf('StatusDots');
ok(!/onMouseEnter|onMouseLeave|onFocus|onBlur|dlh-statcard|createPortal/.test(dotsSource), 'StatusDots 源码不含悬停卡片与浮层');

// 3b) ⋯ 菜单：点开就直接列出每项的文字状态（不必等详情接口）
const menuPaper = {
  name: 'a.pdf', stem: 'a', title: '测试文献', no: '01',
  metaState: { state: 'ok', label: '元数据' }, indexState: { state: 'failed', detail: 'scanned' },
  zotero: 'verified', ima: null, obsidian: 'failed-x', zoteroDecided: false, imaDecided: false,
};
const menu = C.PaperMenu({ paper: menuPaper, topic: '热传导', topics: ['热传导', '污垢'], state: allOn, x: 20, y: 20, onClose: () => {}, onChanged: async () => {}, onRead: () => {} });
const menuStatRows = walk(menu).filter((n) => n.type === 'div' && n.props.className === 'dlh-menustat');
const menuText = textOf(menu);
ok(menuStatRows.length === 5, '⋯ 菜单直接渲染五项状态');
ok(menuText.includes('元数据') && menuText.includes('完整') && menuText.includes('未收录') && menuText.includes('已关联') && menuText.includes('未上传') && menuText.includes('写入失败'), '⋯ 菜单里有每项的文字状态');
ok(textOf(menu).includes('查看详细状态') && textOf(menu).includes('同步到 Zotero') && textOf(menu).includes('阅读器里打开'), '⋯ 菜单仍保留详情与操作入口');

// 4) StatusOverview 渲染平台进度与入口，且不再出现伴读计数
const state = {
  ...allOn,
  library: { total: 2, syncStats: {} },
  jobs: [],
  statusSummary: {
    total: 2,
    meta: { total: 2, ok: 1, missing: 1, incomplete: 0, skipped: 0 },
    index: { total: 2, built: true, indexed: 1, failed: 1, todo: 0 },
    platforms: {
      zotero: { done: 1, ok: 1, failed: 0, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
      ima: { done: 1, ok: 1, failed: 0, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
      obsidian: { done: 0, ok: 0, failed: 1, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
    },
  },
};
let opened = null;
let openedStatus = null;
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push([url, init && init.body ? JSON.parse(init.body) : null]);
  return { ok: true, json: async () => ({}) };
};
const ov = C.StatusOverview({ lib: { state, refresh: async () => {} }, onOpenPlatform: (id, el) => { opened = [id, !!el] }, onOpenStatus: (kind, el) => { openedStatus = [kind, !!el] } });
const ovText = textOf(ov);
ok(ovText.includes('元数据 1/2 完整') && ovText.includes('全文索引 1/2 已建'), '元数据与索引仍显示进度');
ok(ovText.includes('Zotero') && ovText.includes('1/2 已同步') && ovText.includes('未同步 1'), 'Zotero 进度与未同步数');
ok(ovText.includes('IMA') && ovText.includes('1/2 已上传') && ovText.includes('未上传 1'), 'IMA 进度与未上传数');
ok(ovText.includes('Obsidian') && ovText.includes('0/2 已写入') && ovText.includes('失败 1') && ovText.includes('未写入 1'), 'Obsidian 进度与失败数');
ok(!ovText.includes('已有 1'), '平台不再单列「已有」与完成数重复');
ok(!/伴读|读完|已读/.test(ovText), '总览不再出现伴读/读完计数');
const viewBtns = walk(ov).filter((n) => n.type === 'button' && (n.children || []).join('').trim() === '查看');
ok(viewBtns.length === 5, '元数据、全文索引和每个平台都有查看入口');
viewBtns[0].props.onClick({ currentTarget: { getBoundingClientRect: () => ({ left: 10, bottom: 20 }) } });
ok(openedStatus && openedStatus[0] === 'meta' && openedStatus[1] === true, '元数据查看入口带状态类型与锚点回调');
viewBtns[1].props.onClick({ currentTarget: {} });
ok(openedStatus && openedStatus[0] === 'index' && openedStatus[1] === true, '全文索引查看入口带状态类型与锚点回调');
viewBtns[2].props.onClick({ currentTarget: { getBoundingClientRect: () => ({ left: 10, bottom: 20 }) } });
ok(opened && opened[0] === 'zotero' && opened[1] === true, '平台查看入口带平台与锚点回调');
const btnNamed = (text) => walk(ov).filter((n) => n.type === 'button' && (n.children || []).join('').trim() === text);
const metaBtns = btnNamed('补齐');
ok(metaBtns.length === 1, '只有元数据（缺 1 篇）出现「补齐」，索引没有待建不显示按钮');
ok(btnNamed('同步').length === 1 && btnNamed('上传').length === 1 && btnNamed('写入').length === 1, '每个有待办/可写入的平台都有直接动作按钮');
await btnNamed('同步')[0].props.onClick();
await btnNamed('上传')[0].props.onClick();
await btnNamed('写入')[0].props.onClick();
await metaBtns[0].props.onClick();
ok(calls.some(([u, b]) => u.endsWith('/api/platform/sync') && b && b.platform === 'zotero'), '点「同步」调 Zotero 批量同步');
ok(calls.some(([u, b]) => u.endsWith('/api/platform/sync') && b && b.platform === 'ima'), '点「上传」把 IMA 待办入队');
ok(calls.some(([u, b]) => u.endsWith('/api/obsidian/rebuild') && b), '点「写入」重建 Obsidian 笔记');
ok(calls.some(([u]) => u.endsWith('/api/library/build-meta')), '点「补齐」建立/补齐元数据');
const idleState = {
  ...state,
  jobs: [],
  statusSummary: {
    ...state.statusSummary,
    meta: { total: 2, ok: 2, missing: 0, incomplete: 0, skipped: 0 },
    index: { total: 2, built: true, indexed: 1, failed: 1, todo: 0 },
    platforms: {
      ...state.statusSummary.platforms,
      zotero: { done: 2, ok: 2, failed: 0, pending: 0, decided: 0, duplicate: 1, skipped: 0 },
      ima: { done: 2, ok: 2, failed: 0, pending: 0, decided: 0, duplicate: 1, skipped: 0 },
    },
  },
};
const idleButtons = () => walk(C.StatusOverview({ lib: { state: idleState, refresh: async () => {} }, onOpenPlatform: () => {} })).filter((n) => n.type === 'button').map((n) => (n.children || []).join('').trim());
ok(!idleButtons().some((t) => t === '同步' || t === '上传'), '没有失败/未同步项时不显示空的同步/上传按钮（重复项不算待办）');
ok(!idleButtons().includes('建立') && !idleButtons().includes('补齐'), '有失败文档但都已抽过时不再出现会空跑的索引按钮');
const busy = C.StatusOverview({ lib: { state: { ...state, jobs: [{ id: 'zotero-sync', kind: 'auto', label: '同步到 Zotero', detail: '已处理 0/1 篇' }, { id: 'ima', kind: 'auto', label: '上传到 IMA', detail: '已处理 0/1 篇' }] }, refresh: async () => {} }, onOpenPlatform: () => {} });
const busySync = walk(busy).find((n) => n.type === 'button' && (n.children || []).join('').trim() === '同步中');
const busyUpload = walk(busy).find((n) => n.type === 'button' && (n.children || []).join('').trim() === '上传中');
ok(!!busySync && busySync.props.disabled === true && !!busyUpload && busyUpload.props.disabled === true, '后台同步/上传进行时按钮禁用并显示进行中');
ok(textOf(busy).includes('同步到 Zotero') && textOf(busy).includes('已处理 0/1 篇'), '手动同步批次出现在总览任务行');

// 5) 折叠时摘要也包含平台计数
const store = new Map([['lit-hub.ovCollapsed', '1']]);
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const collapsed = C.StatusOverview({ lib: { state, refresh: async () => {} }, onOpenPlatform: () => {} });
const collapsedText = textOf(collapsed);
ok(collapsedText.includes('Zotero 1/2') && collapsedText.includes('IMA 1/2') && collapsedText.includes('Obsidian 0/2') && !collapsedText.includes('已上传 1/2') && !collapsedText.includes('同步中'), '折叠摘要含平台计数且不展开格子');
delete globalThis.localStorage;

// 5b) 折叠摘要的整体色点与分项色点
const brandColor = C.paperStatusItems({ enabledPlatforms: [] }, { metaState: { state: 'reading' } })[0].color;
const okColor = C.syncInfo('zotero', 'verified', false).color;
const warnColor = C.syncInfo('ima', 'skipped-oversize', false).color;
const errColor = C.syncInfo('zotero', 'failed-add', false).color;
const mutedColor = C.syncInfo('zotero', null, false).color;
const colorFor = { ok: okColor, warn: warnColor, err: errColor, brand: brandColor, muted: mutedColor };
globalThis.localStorage = { getItem: () => '1', setItem: () => {} };
const collapsedNode = C.StatusOverview({ lib: { state, refresh: async () => {} }, onOpenPlatform: () => {} });
delete globalThis.localStorage;
const segNodes = walk(collapsedNode).filter((n) => n.type === 'span' && String((n.props && n.props.className) || '').includes('dlh-ov-seg'));
ok(segNodes.map((n) => n.props['data-tone']).join(',') === 'warn,err,warn,warn,err', '折叠分项：元数据缺→黄、索引有失败→红、平台未完成→黄、平台有失败→红');
ok(segNodes.every((n) => n.props.style.color === colorFor[n.props['data-tone']]), '分项文字颜色与整体状态一致');
ok(segNodes.every((n) => walk(n).some((d) => d.type === 'span' && String((d.props && d.props.className) || '').includes('dlh-dot') && d.props.style.background === n.props.style.color)), '每个分项文字前带同色圆点');
const allDot = walk(collapsedNode).find((n) => n.type === 'span' && String((n.props && n.props.className) || '').includes('dlh-ov-all'));
ok(!!allDot && allDot.props['data-tone'] === 'err' && allDot.props.style.background === errColor, '整体状态点取最高优先级：有失败为红');
const goodState = {
  ...allOn,
  library: { total: 2, syncStats: {} },
  jobs: [],
  statusSummary: {
    total: 2,
    meta: { total: 2, ok: 2, missing: 0, incomplete: 0, skipped: 0 },
    index: { total: 2, built: true, indexed: 2, failed: 0, todo: 0 },
    platforms: {
      zotero: { done: 2, ok: 2, failed: 0, pending: 0, decided: 0, duplicate: 0, skipped: 0 },
      ima: { done: 2, ok: 2, failed: 0, pending: 0, decided: 0, duplicate: 0, skipped: 0 },
      obsidian: { done: 2, ok: 2, failed: 0, pending: 0, decided: 0, duplicate: 0, skipped: 0 },
    },
  },
};
const goodOv = C.collapsedOverview(goodState);
ok(goodOv.tone === 'ok' && goodOv.color === okColor && goodOv.parts.length === 5 && goodOv.parts.every((p) => p.tone === 'ok' && p.color === okColor), '全部办妥时整体与每个分项都是绿');
const busyOv = C.collapsedOverview({ ...goodState, jobs: [{ id: 'zotero-sync' }] });
ok(busyOv.tone === 'brand' && busyOv.color === brandColor && busyOv.parts.find((p) => p.key === 'zotero').tone === 'brand' && busyOv.parts.find((p) => p.key === 'jobs').tone === 'brand', '有同步任务在跑时整体与 Zotero 为蓝');
const startingOv = C.collapsedOverview(goodState, 'meta');
ok(startingOv.tone === 'brand' && startingOv.parts.find((p) => p.key === 'meta').tone === 'brand', '刚点下建立/补齐（尚未轮到任务列表）时该项与整体也为蓝');
const partialState = {
  ...goodState,
  statusSummary: {
    ...goodState.statusSummary,
    index: { total: 2, built: true, indexed: 1, failed: 0, todo: 1 },
    platforms: {
      ...goodState.statusSummary.platforms,
      zotero: { done: 1, ok: 1, failed: 0, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
      ima: { done: 1, ok: 1, failed: 0, pending: 1, decided: 0, duplicate: 0, skipped: 0 },
    },
  },
};
const partialOv = C.collapsedOverview(partialState);
ok(partialOv.tone === 'warn' && partialOv.parts.find((p) => p.key === 'index').tone === 'warn' && partialOv.parts.find((p) => p.key === 'zotero').tone === 'warn' && partialOv.parts.find((p) => p.key === 'obsidian').tone === 'ok', '有未建索引/待同步时整体与对应分项为黄，已完成的平台仍为绿');
const mutedState = {
  ...goodState,
  statusSummary: {
    ...goodState.statusSummary,
    meta: { total: 2, ok: 0, missing: 0, incomplete: 0, skipped: 2 },
    platforms: {
      zotero: { done: 0, ok: 0, failed: 0, pending: 0, decided: 2, duplicate: 0, skipped: 0 },
      ima: { done: 0, ok: 0, failed: 0, pending: 0, decided: 2, duplicate: 0, skipped: 0 },
      obsidian: { done: 0, ok: 0, failed: 0, pending: 0, decided: 0, duplicate: 0, skipped: 0 },
    },
  },
};
const mutedOv = C.collapsedOverview(mutedState);
ok(mutedOv.tone === 'muted' && mutedOv.color === mutedColor && mutedOv.parts.find((p) => p.key === 'meta').tone === 'muted' && mutedOv.parts.find((p) => p.key === 'index').tone === 'ok', '全部跳过/未开始时该项与整体为灰，已完成项仍绿');
const errOv = C.collapsedOverview({ ...partialState, statusSummary: { ...partialState.statusSummary, meta: { total: 2, ok: 2, missing: 0, incomplete: 0, skipped: 0 }, platforms: { ...partialState.statusSummary.platforms, obsidian: { done: 1, ok: 1, failed: 1, pending: 0, decided: 0, duplicate: 0, skipped: 0 } } } });
ok(errOv.tone === 'err' && errOv.parts.find((p) => p.key === 'index').tone === 'warn' && errOv.parts.find((p) => p.key === 'obsidian').tone === 'err', '失败优先于待办，分项各自独立着色');
const fallbackOv = C.collapsedOverview({ ...goodState, statusSummary: { total: 2, meta: goodState.statusSummary.meta, platforms: {} }, library: { total: 2, syncStats: { zotero: { ok: 1, pending: 1, failed: 0 }, ima: { ok: 2, failed: 0 }, obsidian: { present: 2, ok: 2, failed: 0 } } } });
ok(fallbackOv.parts.find((p) => p.key === 'zotero').tone === 'warn' && fallbackOv.parts.find((p) => p.key === 'ima').tone === 'ok' && fallbackOv.parts.find((p) => p.key === 'obsidian').tone === 'ok', '旧接口没有 statusSummary.platforms 时回退 syncStats 也能着色');

// 6) 修复「设置」红点与状态圆点类名冲突
ok(!/className: 'dlh-dot'\s*\}\)\s*: null,\s*\n\s*\),\s*\n\s*\}\),\s*\n\s*chip &&/.test(src) && src.includes('className: \'dlh-reqmark\''), '设置必填红点改用独立类名 dlh-reqmark');
const reqRule = src.match(/\.dlh-reqmark\s*\{([^}]*)\}/);
ok(!!reqRule && /position:\s*absolute/.test(reqRule[1]), 'dlh-reqmark 保持绝对定位红点');
const dotRule = src.match(/\n\s*\.dlh-dot\s*\{([^}]*)\}/);
ok(!!dotRule && !/position:\s*absolute/.test(dotRule[1]), '.dlh-dot 只做彩色实心圆点');
ok(!src.includes('dlh-statcard'), '悬停状态卡样式已移除');
ok(!/title:\s*'为还没有元数据/.test(src) && !/title:\s*'给还没建索引/.test(src), '总览按钮不再挂长说明 tooltip');

// 7) 设置里的说明卡片：颜色、圆点顺序、每个按钮的含义
const help = C.StatusHelpCard();
const helpText = textOf(help);
ok(helpText.includes('状态与操作说明') && helpText.includes('已完成') && helpText.includes('待决定') && helpText.includes('未收录'), '设置里有颜色图例');
ok(/点该行右侧的 ⋯/.test(helpText) && helpText.includes('查看详细状态'), '设置里说明 ⋯ 与详细状态的入口');
ok(helpText.includes('折叠时的颜色') && /整体状态/.test(helpText) && /待同步/.test(helpText), '设置里说明折叠时各颜色与整体状态点的含义');
for (const word of ['建立 / 补齐', 'Zotero 同步', 'IMA 上传', 'Obsidian 写入', '查看', '进行中的任务']) ok(helpText.includes(word), '设置说明覆盖：' + word);

if (failed) {
  console.error(`\n${failed} 项状态展示自测失败`);
  process.exitCode = 1;
} else {
  console.log('\n状态展示自测全部通过');
}
