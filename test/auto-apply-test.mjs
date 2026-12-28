// 自动应用 hook（useAutoApply）行为测试：用最小 React hooks 运行时真实挂载组件，验证防抖、立即应用、串行落盘、卸载补发。
let current = null;
const React = {
  createElement: () => null,
  useState(init) {
    const inst = current;
    const i = inst.idx++;
    if (!inst.hooks[i]) inst.hooks[i] = { type: 'state', value: typeof init === 'function' ? init() : init };
    const slot = inst.hooks[i];
    if (!slot.setter) slot.setter = (patch) => {
      const next = typeof patch === 'function' ? patch(slot.value) : patch;
      if (Object.is(next, slot.value)) return;
      slot.value = next;
      inst.schedule();
    };
    return [slot.value, slot.setter];
  },
  useRef(init) {
    const inst = current;
    const i = inst.idx++;
    if (!inst.hooks[i]) inst.hooks[i] = { type: 'ref', value: { current: init } };
    return inst.hooks[i].value;
  },
  useCallback(fn) { return fn; },
  useMemo(fn) { return fn(); },
  Component: class { constructor(props) { this.props = props; this.state = {}; } setState(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch); } },
  useEffect(create, deps) {
    const inst = current;
    const i = inst.idx++;
    inst.hooks[i] = { type: 'effect', create, deps: deps || null, record: inst.hooks[i] && inst.hooks[i].type === 'effect' ? inst.hooks[i].record : null };
    inst.pending.push(i);
  },
  Fragment: 'Fragment',
};
globalThis.window = { __ModuleLoader__: { load: (m) => { globalThis.__mod = m } }, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => {}, innerWidth: 1280, innerHeight: 800 };
globalThis.document = { getElementById: () => null, createElement: () => ({}), head: { appendChild: () => {} } };
await import(new URL('../lib/client.js', import.meta.url).href);
const exported = globalThis.__mod.factory((name) => {
  if (name === 'react') return React;
  if (name === 'react-dom') return { createPortal: (node) => node };
  throw new Error('unexpected require: ' + name);
});
const useAutoApply = exported.__test.useAutoApply;

const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

// 可控假时钟：只接管 setTimeout/clearTimeout（hook 用到的计时器）
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
let clockNow = 0;
let nextTimer = 1;
let timers = new Map();
globalThis.setTimeout = (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, due: clockNow + (ms || 0) }); return id; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
const advance = (ms) => {
  const end = clockNow + ms;
  for (;;) {
    const due = [...timers.entries()].filter(([, t]) => t.due <= end).sort((a, b) => a[1].due - b[1].due);
    if (!due.length) break;
    const [id, t] = due[0];
    timers.delete(id);
    clockNow = t.due;
    t.fn();
  }
  clockNow = end;
};

function mount(props, run) {
  const inst = { hooks: [], idx: 0, pending: [], pendingRender: false, mounted: true, props };
  inst.schedule = () => {
    if (inst.pendingRender || !inst.mounted) return;
    inst.pendingRender = true;
    Promise.resolve().then(() => { inst.pendingRender = false; if (inst.mounted) render(); });
  };
  function Probe() {
    const val = inst.props.value;
    useAutoApply(!!inst.props.enabled, () => inst.run(val), [val], inst.props.delay);
    return null;
  }
  function render() {
    if (!inst.mounted) return;
    current = inst;
    inst.idx = 0;
    inst.pending = [];
    Probe();
    const slots = inst.hooks;
    for (const i of inst.pending) {
      const h = slots[i];
      const prev = h.record;
      if (prev && prev.deps && h.deps && prev.deps.length === h.deps.length && h.deps.every((d, j) => Object.is(d, prev.deps[j]))) continue;
      if (prev && typeof prev.cleanup === 'function') prev.cleanup();
      const cleanup = h.create();
      h.record = { deps: h.deps, cleanup };
      prev && (prev.cleanup = null);
    }
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] && slots[i].type === 'effect' && !inst.pending.includes(i)) {
        const prev = slots[i].record;
        if (prev && typeof prev.cleanup === 'function') { prev.cleanup(); prev.cleanup = null; }
        // 未参与本轮 render 的 effect 槽释放，避免残留
        slots[i] = { type: 'effect', deps: slots[i].deps, record: null };
      }
    }
  }
  inst.render = render;
  inst.setProps = (patch) => { Object.assign(inst.props, patch); render(); };
  inst.unmount = () => {
    inst.mounted = false;
    for (const slot of inst.hooks) {
      if (slot && slot.type === 'effect' && slot.record && typeof slot.record.cleanup === 'function') {
        const fn = slot.record.cleanup;
        slot.record.cleanup = null;
        fn();
      }
    }
  };
  inst.run = run;
  render();
  return inst;
}

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed += 1; console.log('  FAIL ' + msg); } };

console.log('useAutoApply 防抖与立即应用');
{
  const calls = [];
  const run = async (v) => calls.push(v);
  const inst = mount({ enabled: true, value: 'a', delay: 50 }, run);
  await tick();
  ok(calls.length === 0, '首屏未改动：等待防抖，不立即提交');
  advance(49); await flush(); await tick();
  ok(calls.length === 0, '防抖未到不发请求');
  advance(1); await flush(); await tick();
  ok(calls.length === 1 && calls[0] === 'a', '防抖到期提交一次');
  inst.setProps({ value: 'ab' });
  advance(30); await flush();
  inst.setProps({ value: 'abc' });
  advance(49); await flush();
  ok(calls.length === 1, '连续输入重新计时（输入中不发）');
  advance(1); await flush(); await tick();
  ok(calls.length === 2 && calls[1] === 'abc', '停止输入后只提交最后的值');

  const calls2 = [];
  const inst2 = mount({ enabled: false, value: 'off', delay: 500 }, async (v) => calls2.push(v));
  await tick();
  advance(1000); await flush();
  ok(calls2.length === 0, 'enabled=false（尚未加载完）不会提交空配置');
  inst2.setProps({ enabled: true, value: 'light', delay: 0 });
  await flush(); await tick();
  ok(calls2.length === 1 && calls2[0] === 'light', '选择类改动（delay=0）立即提交');
  inst2.unmount();
}

console.log('useAutoApply 串行落盘与卸载补发');
{
  const started = [];
  const resolvers = [];
  const run = (v) => { started.push(v); return new Promise((resolve) => resolvers.push(resolve)); };
  const inst = mount({ enabled: true, value: '1', delay: 10 }, run);
  advance(10); await flush(); await tick();
  ok(started.join(',') === '1' && resolvers.length === 1, '第一次改动立刻发出');
  inst.setProps({ value: '2' }); advance(10); await flush(); await tick();
  inst.setProps({ value: '3' }); advance(10); await flush(); await tick();
  ok(started.join(',') === '1', '上一请求未返回时，后续改动排队不并发');
  resolvers[0](); await flush(); await tick();
  ok(started.join(',') === '1,2', '第一次返回后按顺序发第二次');
  resolvers[1](); await flush(); await tick();
  ok(started.join(',') === '1,2,3', '中间改动与最后改动依次落盘，最终值最新');
  resolvers[2](); await flush(); await tick();
  inst.unmount();

  const flushed = [];
  const inst2 = mount({ enabled: true, value: 'x', delay: 100 }, async (v) => flushed.push(v));
  await tick(); advance(100); await flush(); await tick();
  flushed.length = 0;
  inst2.setProps({ value: 'y' });
  advance(20); await flush();
  ok(flushed.length === 0, '卸载前改动还在防抖计时中');
  inst2.unmount(); await flush(); await tick();
  ok(flushed.join(',') === 'y', '卸载时把没发出的改动补发掉');
  advance(500); await flush();
  ok(flushed.join(',') === 'y', '卸载后旧计时器不会再重复发送');
}

globalThis.setTimeout = realSetTimeout;
globalThis.clearTimeout = realClearTimeout;
if (failed) { console.error(`\n${failed} 项失败`); process.exit(1); }
console.log('\nall auto-apply checks passed');
