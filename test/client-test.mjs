// 客户端 half 自测：假 ModuleLoader + 假 React + 假 ctx，只验证 apply 的注册结果。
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
  Component: class {
    constructor(props) { this.props = props; this.state = {} }
    setState() {}
  },
};
const ReactDOM = { createPortal: () => null };
globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });

await import(new URL('../lib/client.js', import.meta.url).href);
const mod = globalThis.__mod;
if (!mod) throw new Error('module not registered');
if (mod.id !== 'dsh-lit-hub') throw new Error('id mismatch: ' + mod.id);

const exported = mod.factory((name) => {
  if (name === 'react') return React;
  if (name === 'react-dom') return ReactDOM;
  throw new Error('unexpected require: ' + name);
});

const regs = [];
const dicts = [];
const ctx = {
  effect: (fn) => fn(),
  locale: { register: (ns, d) => { dicts.push([ns, Object.keys(d)]); return () => {} }, bind: () => (k) => k },
  slots: {
    inject: (name, cb) => cb(),
    register: (meta, Comp) => { regs.push({ meta, type: typeof Comp }); return () => {} },
  },
  layout: {},
  uiWorkspace: {},
};
exported.apply(ctx);

console.log('inject:', exported.inject.join(','));
console.log('dicts:', JSON.stringify(dicts));
for (const r of regs) {
  console.log('slot', r.meta.name, '| id=' + (r.meta.id ?? '-'), '| key=' + (r.meta.key ?? '-'), '| order=' + (r.meta.order ?? '-'), '| comp=' + r.type, '| label=' + (typeof r.meta.label === 'function' ? r.meta.label() : r.meta.label));
}
