// dsh-lit-hub — BROWSER half. A global panel ("文献库") in the sidebar panel list:
// it opens a real main panel keyed `lit-hub`, plus one settings section for the
// library setup / classification mapping. No chat surface is touched.
//
// Loader contract: id MUST equal the npm package name, React comes from `require`.
window.__ModuleLoader__.load({
  id: 'dsh-lit-hub',
  factory: (require) => {
    const React = require('react')
    const { useState, useEffect, useCallback, useMemo } = React
    const h = React.createElement
    const reactDom = require('react-dom')
    const createPortal = reactDom && reactDom.createPortal

    const NS = 'dsh-lit-hub'
    const VERSION = 'v1.0.1'
    const PANEL_ID = 'lit-hub'

    // 调试日志：写到 <DSH_HOME>/lit-hub/client.log，主机侧 /api/log 接收。
    // 纯图 PDF 解码失败时的自动回退开关（模块级：ReaderView 也要读它）
    let readerNowasm = false;
    const readerNowasmSubs = new Set();
    if (typeof window !== 'undefined') window.__litHubReaderNowasm = false;

    // 客户端 half 出错时界面只会空白，靠这个把原因带出来。
    function log(level, msg) {
      try {
        fetch('/lit-hub/api/log', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ level, msg: String(msg).slice(0, 3000) }),
        }).catch(() => {})
      } catch { /* ignore */ }
      try { console[level === 'error' ? 'error' : 'log']('[dsh-lit-hub]', msg) } catch { /* ignore */ }
    }

    function fmtBytes(n) {
      if (!n) return ''
      const v = Number(n) || 0
      if (v < 1024) return v + ' B'
      if (v < 1024 * 1024) return (v / 1024).toFixed(0) + ' KB'
      if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB'
      return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB'
    }

    if (typeof window !== 'undefined' && !window.__dshLitHubHooks) {
      window.__dshLitHubHooks = true
      // 纯图 PDF（JBIG2/JPEG2000）解码失败时自动回退到纯 JS 解码：只切一次，避免来回抖
  if (typeof window !== 'undefined') {
    window.__litHubReaderFallback = (on) => {
      if (readerNowasm === on) return;
      readerNowasm = on;
      window.__litHubReaderNowasm = on;
      readerNowasmSubs.forEach((fn) => { try { fn(on); } catch (e) {} });
    };
  }

  // 阅读器 iframe 里的诊断（wasm 初始化失败等）通过 postMessage 转到这里落盘
  window.addEventListener('message', (event) => {
    const d = event && event.data;
    if (!d || !d.__litHubReaderDiag) return;
    log('info', 'reader[' + d.__litHubReaderDiag + '] ' + d.msg);
    if (/jbig2|jpx|jpeg2000|wasm/i.test(String(d.msg)) && /fail|error|unable|cannot|init/i.test(String(d.msg))) {
      if (typeof window !== 'undefined' && window.__litHubReaderFallback) window.__litHubReaderFallback(true);
    }
  }, false);
      window.addEventListener('error', (e) => log('error', 'window.error: ' + (e.message || '') + '\n' + (e.error?.stack || '')))
      window.addEventListener('unhandledrejection', (e) => log('error', 'unhandledrejection: ' + (e.reason?.stack || e.reason?.message || e.reason)))
      const swallow = (e) => { if (e && e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault() }
      window.addEventListener('dragover', swallow)
      window.addEventListener('drop', swallow)
      log('info', 'client bundle loaded; origin=' + (typeof location !== 'undefined' ? location.origin : '?'))
    }

    const zh = {
      panel: '文献库',
      readerTab: '论文阅读',
      title: '文献库',
      unset: '还没有纳入文献库',
      unsetHint: '选择一个本地文献目录。',
      pick: '浏览…',
      pathPlaceholder: '例如 D:\\文献库',
      check: '预检',
      adopt: '纳入管理',
      recheck: '重新扫描',
      forget: '取消纳入',
      path: '库目录',
      topics: '专题',
      papers: '篇',
      missingMeta: '缺元数据',
      empty: '这个专题里还没有文献',
      selectTopic: '在左侧选择一个大类或专题',
      loading: '正在读取…',
      notFound: '目录不存在或无法读取',
      notLib: '这个目录里没有找到文献',
      adoptOk: '已纳入管理',
      force: '仍然纳入',
      settings: '文献库',
      category: '大类',
      mapping: '分类映射',
      mappingHint: '分类只影响展示，磁盘上仍是专题目录。',
      save: '保存',
      saved: '已保存',
      fail: '操作失败',
      count: (n) => `${n} 篇`,
      writable: '可写',
      readOnly: '只读',
      hasHub: '已有 .hub',
      sample: '示例',
    }
    const en = {
      panel: 'Library',
      readerTab: 'Paper',
      title: 'Literature Library',
      unset: 'No library adopted yet',
      unsetHint: 'Pick a local literature directory. This plugin only reads and writes inside it.',
      pick: 'Browse…',
      pathPlaceholder: 'e.g. D:\\library',
      check: 'Check',
      adopt: 'Adopt',
      recheck: 'Rescan',
      forget: 'Forget',
      path: 'Library root',
      topics: 'Topics',
      papers: 'papers',
      missingMeta: 'missing meta',
      empty: 'No papers in this topic yet',
      selectTopic: 'Pick a category or topic on the left',
      loading: 'Loading…',
      notFound: 'Directory missing or unreadable',
      notLib: 'No papers (<topic>/<no>-<title>.pdf) found in this directory',
      adoptOk: 'Adopted',
      force: 'Adopt anyway',
      settings: 'Library',
      category: 'Category',
      mapping: 'Classification',
      mappingHint: 'Categories are display-only grouping: on disk there are still 7 topic folders, so the paper reader can see every paper.',
      save: 'Save',
      saved: 'Saved',
      fail: 'Failed',
      count: (n) => `${n}`,
      writable: 'writable',
      readOnly: 'read-only',
      hasHub: 'has .hub',
      sample: 'sample',
    }

    const T = {
      bg: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      border2: 'var(--dsw-alias-border-l2)',
      text: 'var(--dsw-alias-label-primary)',
      muted: 'var(--dsw-alias-label-secondary)',
      brand: 'var(--dsw-alias-brand-primary)',
      err: 'var(--dsw-alias-state-error-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
    }

    const S = {
      readerWrap: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 8 },
      readerBar: { display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto' },
      page: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: T.bg, color: T.text, fontSize: 13 },
      head: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: `1px solid ${T.border}`, flex: '0 0 auto' },
      h1: { fontSize: 14, fontWeight: 600, margin: 0 },
      meta: { color: T.muted, fontSize: 12 },
      body: { display: 'flex', flex: '1 1 auto', minHeight: 0 },
      tree: { width: 250, flex: '0 0 auto', borderRight: `1px solid ${T.border}`, overflowY: 'auto', padding: '8px 6px' },
      main: { flex: '1 1 auto', overflowY: 'auto', padding: '12px 16px', minWidth: 0 },
      catRow: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 8, cursor: 'pointer' },
      topicRow: { display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px 5px 22px', borderRadius: 8, cursor: 'pointer' },
      count: { marginLeft: 'auto', color: T.muted, fontSize: 11, fontVariantNumeric: 'tabular-nums' },
      card: { border: `1px solid ${T.border}`, borderRadius: 10, background: T.layer1, padding: 12, marginBottom: 10 },
      row: { display: 'flex', gap: 8, alignItems: 'center' },
      input: { flex: '1 1 auto', minWidth: 0, padding: '6px 8px', borderRadius: 6, border: `1px solid ${T.border2}`, background: T.layer2, color: T.text, fontSize: 12, fontFamily: 'inherit' },
      select: { padding: '5px 8px', borderRadius: 6, border: `1px solid ${T.border2}`, background: T.layer2, color: T.text, fontSize: 12, fontFamily: 'inherit', maxWidth: 280 },
      btn: { padding: '6px 12px', borderRadius: 6, border: `1px solid ${T.border2}`, background: T.layer2, color: T.text, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' },
      btnPrimary: { padding: '6px 12px', borderRadius: 6, border: 'none', background: T.brand, color: '#fff', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' },
      btnQuiet: { padding: '4px 9px', borderRadius: 6, border: '1px solid transparent', background: 'transparent', color: T.muted, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' },
      btnActive: { padding: '4px 9px', borderRadius: 6, border: 'none', background: 'var(--dsw-alias-bg-layer-2, #eef0f3)', color: T.text, fontSize: 12, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' },
      paper: { padding: '7px 10px', borderRadius: 8, cursor: 'pointer' },
      paperMeta: { color: T.muted, fontSize: 11, marginTop: 2 },
      badge: { fontSize: 10, padding: '1px 5px', borderRadius: 4, border: `1px solid ${T.border2}`, color: T.muted },
      cardHead: { fontSize: 13, fontWeight: 600, marginBottom: 4 },
      hint: { color: T.muted, fontSize: 12, lineHeight: 1.6, marginBottom: 8 },
      rows: { marginTop: 2 },
      fieldRow: { display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0' },
      fieldLabel: { flex: '0 0 72px', color: T.muted, fontSize: 12 },
      actions: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 },
      empty: { color: T.muted, padding: 24, textAlign: 'center' },
    }

    // 选中/悬停用真正的 CSS 做（和 DSH 自己列表一样：圆角浅底 + 平滑过渡），
    // 不用内联 style 拼状态 —— 内联做 hover 要自己管状态，还容易和选中态打架。
    //
    // 底色不走 bg-layer-2：在侧栏里它和侧栏底色几乎一样（选中看不出来）。
    // 改用"当前文字色 9% 的透明叠加"，theme 换浅色/深色都自动跟着走。
    const tint = (pct) => `color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) ${pct}%, transparent)`

    const CSS = `
.dlh-flatbar { display: flex; align-items: center; gap: 10px; justify-content: space-between; margin: 0 0 10px; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l1, #e5e7eb); border-radius: 8px; background: var(--dsw-alias-bg-layer-1, #fafafa); font-size: 12px; color: var(--dsw-alias-label-secondary, #666); }
      .dlh-frame { display: block; min-height: 0; }
      .dlh-search { width: 190px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; font-family: inherit; }
      .dlh-search:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
      .dlh-search::placeholder { color: var(--dsw-alias-label-secondary); }
      .dlh-row { transition: background-color .12s ease, color .12s ease; border-radius: 8px; }
      .dlh-row:hover { background: ${tint(5)}; }
      .dlh-cat { font-size: 14px; font-weight: 500; letter-spacing: .01em; }
      .dlh-group { margin-top: 10px; }
      .dlh-group:first-child { margin-top: 2px; }
      .dlh-cat[data-active="true"] { color: var(--dsw-alias-brand-primary); }
      .dlh-cat[data-active="true"] .dlh-count { color: var(--dsw-alias-brand-primary); }
      .dlh-drop { margin: 0 0 10px; padding: 9px 14px; font-size: 13px; font-weight: 500; text-align: center; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); border: 1px dashed var(--dsw-alias-brand-primary); border-radius: 8px; pointer-events: none; }
      .dlh-inbox-row { display: flex; align-items: center; gap: 14px; padding: 10px 18px; border-top: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
      .dlh-inbox-row:hover { background: ${tint(5)}; }
      .dlh-input {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid transparent;
        background: transparent;
        border-radius: 6px;
        padding: 4px 6px;
        margin: -4px -6px 2px;
        font: inherit;
        font-size: 13px;
        font-weight: 500;
        color: inherit;
      }
      .dlh-input:hover { border-color: var(--dsw-alias-border-l1, #e5e7eb); }
      .dlh-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary, #4d6bfe); background: var(--dsw-alias-bg-base, #fff); }
      .dlh-select { max-width: 240px; font-size: 12px; padding: 4px 6px; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l2, #d1d5db); }
      .dlh-topic { font-size: 13px; color: var(--dsw-alias-label-secondary, #6b7280); }
      .dlh-topic:hover { color: var(--dsw-alias-label-primary, #1f2328); }
      .dlh-topic[data-active="true"] {
        background: ${tint(9)}; color: var(--dsw-alias-label-primary, #1f2328); font-weight: 500;
      }
      .dlh-count { color: var(--dsw-alias-label-secondary, #6b7280); }
      .dlh-paper { transition: background-color .12s ease; }
      .dlh-paper:hover { background: ${tint(5)}; }
      .dlh-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto; }
      .dlh-dots { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
      .dlh-stat { display: inline-flex; align-items: center; gap: 5px; }
      .dlh-btn { transition: background-color .12s ease, border-color .12s ease; }
      .dlh-btn:hover:not(:disabled) { background: ${tint(9)}; }
      .dlh-btn:disabled { opacity: .55; cursor: default; }
      .dlh-backdrop { position: fixed; inset: 0; background: rgba(15,17,21,.34); display: flex; align-items: flex-start; justify-content: center; padding: 48px 16px 24px; z-index: 60; }
      .dlh-modal { width: min(920px, 100%); max-height: 100%; display: flex; flex-direction: column; background: var(--dsw-alias-bg-base, #fff); border: 1px solid var(--dsw-alias-border-l1, #e5e7eb); border-radius: 12px; box-shadow: 0 18px 48px rgba(0,0,0,.18); overflow: hidden; }
      .dlh-modal-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
      .dlh-modal-body { overflow-y: auto; padding: 12px 14px; }
      .dlh-backdrop-center { align-items: center; padding: 24px 16px; }
      .dlh-modal-sm { width: min(440px, 100%); }
      .dlh-modal-title { flex: 1; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1f2328); }
      .dlh-meta-table { border: 1px solid var(--dsw-alias-border-l2, #e3e6ea); border-radius: 8px; overflow: hidden; margin-top: 8px; }
.dlh-meta-tr { display: grid; grid-template-columns: 26px 58px minmax(0,1fr) 96px; gap: 8px; align-items: center; padding: 7px 10px; border-top: 1px solid var(--dsw-alias-border-l2, #e3e6ea); }
.dlh-meta-tr.dlh-meta-th { border-top: none; background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 4%, transparent); font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dlh-meta-tr:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 3%, transparent); }
.dlh-meta-no { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dlh-check { width: 14px; height: 14px; accent-color: var(--dsw-alias-brand-primary, #3a6ff8); cursor: pointer; }
.dlh-meta-pick { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dlh-btn-sm { padding: 3px 9px; font-size: 12px; }
.dlh-meta-skipped { margin-top: 14px; font-size: 13px; }
.dlh-meta-skipped summary { cursor: pointer; color: var(--dsw-alias-label-secondary); margin-bottom: 8px; }
.dlh-meta-table-skip .dlh-meta-tr { grid-template-columns: 26px 58px minmax(0,1fr); }

.dlh-reqdot { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 9px; background: #e5484d; color: #fff; font-size: 10px; font-weight: 600; line-height: 1; }
.dlh-dotwrap { position: relative; display: inline-flex; }
.dlh-dot { position: absolute; top: 1px; right: 1px; width: 6px; height: 6px; border-radius: 50%; background: #e5484d; box-shadow: 0 0 0 2px var(--dsw-alias-bg-base, #fff); pointer-events: none; }
.dlh-req { color: #e5484d; }
.dlh-meta-group { margin-top: 14px; }
.dlh-meta-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dlh-meta-gtitle { font-size: 13px; font-weight: 600; }
.dlh-meta-row { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: flex-start; padding: 8px 10px; border-radius: 8px; }
.dlh-meta-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 4%, transparent); }
.dlh-meta-main { flex: 1 1 320px; min-width: 0; }
.dlh-meta-title { font-size: 13px; color: var(--dsw-alias-label-primary, #1f2328); }
.dlh-meta-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-top: 2px; }
.dlh-meta-acts { display: inline-flex; gap: 6px; flex-wrap: wrap; }
.dlh-meta-form { flex: 1 1 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; padding: 8px 10px; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 4%, transparent); }
.dlh-field { display: flex; align-items: center; gap: 8px; }
.dlh-field-label { flex: 0 0 44px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dlh-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
      .dlh-modal-body p { margin: 0 0 10px; font-size: 12.5px; line-height: 1.7; color: var(--dsw-alias-label-secondary, #6b7280); }
      .dlh-modal-body p:last-child { margin-bottom: 0; }
      .dlh-modal-body b { color: var(--dsw-alias-label-primary, #1f2328); font-weight: 600; }
      .dlh-x { border: none; background: transparent; color: var(--dsw-alias-label-secondary, #6b7280); font-size: 16px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: 6px; font-family: inherit; }
      .dlh-x:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 9%, transparent); }
      .dlh-btn { padding: 6px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2, #d8dbe0); background: transparent; color: inherit; font-size: 12px; font-family: inherit; cursor: pointer; }
      .dlh-btn-primary { background: var(--dsw-alias-label-primary, #1f2328); color: var(--dsw-alias-bg-base, #fff); border-color: transparent; font-weight: 500; }
      .dlh-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 86%, #000); }
      .dlh-btn-danger { color: var(--dsw-alias-state-error-primary, #d92d20); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d92d20) 45%, transparent); }
      .dlh-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d92d20) 8%, transparent); }
      .dlh-menu-item { display: block; width: 100%; text-align: left; border: none; background: transparent; color: inherit; font: inherit; font-size: 13px; padding: 8px 10px; border-radius: 7px; cursor: pointer; }
      .dlh-menu-item:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 7%, transparent); }
      .dlh-menu-item:disabled { opacity: .5; cursor: default; }
      .dlh-catcher { position: fixed; inset: 0; z-index: 60; background: transparent; }
      .dlh-pop { position: fixed; z-index: 61; max-height: 70vh; overflow-y: auto; background: var(--dsw-alias-bg-base, #fff); border: 1px solid var(--dsw-alias-border-l1, #e5e7eb); border-radius: 10px; box-shadow: 0 12px 32px rgba(0,0,0,.16); }
      .dlh-pop-head { padding: 9px 12px 7px; border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
    `

    function ensureStyle() {
      if (typeof document === 'undefined') return
      let el = document.getElementById('dsh-lit-hub-style')
      if (!el) {
        el = document.createElement('style')
        el.id = 'dsh-lit-hub-style'
        document.head.appendChild(el)
      }
      // 热重载时旧样式可能还挂着，内容不一致就覆盖，别让改动看起来"没生效"
      if (el.textContent !== CSS) el.textContent = CSS
    }

    async function api(path, body) {
      const res = await fetch('/lit-hub' + path, body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {})
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const err = new Error(data.error || 'HTTP ' + res.status)
        err.status = res.status
        err.report = data.report
        throw err
      }
      return data
    }

    function isFresh(p) {
      if (p.source !== 'inbox') return false
      const t = Date.parse(p.addedAt || '') || 0
      return t > 0 && Date.now() - t < 7 * 24 * 3600 * 1000
    }

    /** 伴读学习档案 → 列表上的一行小字：「读到 3/5 · 上次 4/5」。 */
    function studyText(s) {
      if (!s) return ''
      const head = s.planned ? `读到 ${s.done}/${s.planned}` : `${s.quizzes} 次检验`
      return s.lastScore === null || s.lastScore === undefined ? head : `${head} · 上次 ${s.lastScore}/${s.lastTotal}`
    }

    // 平台状态 → 颜色 + 说明（圆点靠 title 显示含义，不占地方）
    // 颜色约定：绿=已办妥（含你决定跳过）、黄=等你决定、红=失败、灰=还没开始
    function syncInfo(kind, status, decided) {
      const zotero = kind === 'zotero'
      const target = zotero ? 'Zotero' : 'IMA'
      if (decided) return { color: T.ok, text: '你已决定跳过（' + target + '）' }
      if (!status) return { color: T.muted, text: '还没同步到 ' + target }
      if (String(status).startsWith('failed')) return { color: T.err, text: (zotero ? 'Zotero 同步失败：' : 'IMA 上传失败：') + status }
      if (kind === 'ima') {
        if (status === 'uploaded') return { color: T.ok, text: '已上传到 IMA' }
        if (status === 'skipped-duplicate') return { color: T.ok, text: 'IMA 里已有这一篇' }
        if (status === 'skipped-oversize') return { color: T.warn, text: '超过 200MB 上传不了，等你决定' }
        if (status === 'skipped-unsupported-type') return { color: T.warn, text: 'IMA 不收这种格式，等你决定' }
        return { color: T.warn, text: status }
      }
      if (status === 'verified' || status === 'linked') return { color: T.ok, text: 'Zotero 已关联' }
      if (status === 'local-only') return { color: T.warn, text: '只在本地 Zotero，等你决定' }
      if (String(status).startsWith('skipped')) return { color: T.warn, text: '按规则没建条目，等你决定' }
      return { color: T.muted, text: status }
    }

    function SyncDot({ kind, status, decided }) {
      const info = syncInfo(kind, status, decided)
      return h('span', {
        className: 'dlh-dot',
        title: info.text,
        'aria-label': info.text,
        style: { background: info.color, opacity: status || decided ? 1 : 0.35 },
      })
    }

    // ── 错误边界：任何渲染异常都显示出来，而不是留一块白板 ────────────────────
    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error) {
        log('error', `render error in ${this.props.tag}: ${error?.message}\n${error?.stack}`)
      }

      render() {
        if (!this.state.error) return this.props.children
        return h('div', { style: { padding: 16, fontSize: 13, color: T.err } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '文献库面板渲染出错'),
          h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 11, color: T.muted } },
            String(this.state.error?.stack || this.state.error?.message || this.state.error)),
        )
      }
    }

    // ── 目录选择 / 预检 / 纳入管理 ─────────────────────────────────────────────
    // 同一个插件的两处界面（主面板 / 设置页）各有一份 useLibrary state。
    // 任何一处拉到新状态就广播出去，另一处立即跟着变——否则关掉平台后胶囊/卡片要等重新挂载才消失。
    const hubBus = { state: null, subs: new Set() }
    function publishHubState(next) {
      hubBus.state = next
      hubBus.subs.forEach((fn) => { try { fn(next) } catch { /* 订阅方自己出错不该影响别人 */ } })
    }

    function useLibrary(uiWorkspace) {
      const [state, setState] = useState(() => hubBus.state)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [pendingRef, setPendingRef] = useState(null)
      const cite = (state && state.cite) || {}

      const refresh = useCallback(async () => {
        try {
          const next = await api('/api/state')
          log('info', `state: status=${next.status} root=${next.libraryRoot ?? '-'} total=${next.library?.total ?? '-'} inbox=${next.inbox?.length ?? '-'}`)
          setState(next)
          publishHubState(next)
        } catch (e) {
          log('error', 'state fetch failed: ' + (e?.stack || e?.message || e))
          setMsg({ ok: false, text: String(e.message || e) })
        }
      }, [])

      useEffect(() => { refresh() }, [refresh])

      // 订阅别处广播来的状态；顺便在首帧用上一次的状态顶一下，避免白屏闪一下。
      useEffect(() => {
        const fn = (next) => setState(next)
        hubBus.subs.add(fn)
        return () => { hubBus.subs.delete(fn) }
      }, [])

      const applyState = useCallback((next) => {
        setState(next)
        publishHubState(next)
      }, [])

      const pick = useCallback(async () => {
        try {
          const dir = await uiWorkspace.pickDirectory()
          if (dir) return dir
        } catch {
          /* fall through: user types the path */
        }
        return null
      }, [uiWorkspace])

      return { state, setState: applyState, busy, setBusy, msg, setMsg, refresh, pick }
    }

    // ── 设置向导（未纳入时）/ 库摘要（已纳入） ─────────────────────────────────
    function LibrarySetup({ lib }) {
      const { state, setState, busy, setBusy, msg, setMsg, refresh, pick } = lib
      const [path, setPath] = useState('')
      const [report, setReport] = useState(null)
      const [needForce, setNeedForce] = useState(false)

      useEffect(() => {
        if (state?.libraryRoot && !path) setPath(state.libraryRoot)
      }, [state, path])

      const doCheck = useCallback(async (target) => {
        setBusy(true); setMsg(null); setNeedForce(false)
        try {
          const { report: rep } = await api('/api/preflight', { path: target ?? path })
          setReport(rep)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [path, setBusy, setMsg])

      const doAdopt = useCallback(async (force) => {
        setBusy(true); setMsg(null)
        try {
          const next = await api('/api/adopt', { path, force: !!force })
          setState(next); setNeedForce(false)
          setMsg({ ok: true, text: force ? '' : '' })
        } catch (e) {
          if (e.status === 409) { setNeedForce(true); setReport(e.report || report) }
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [path, setBusy, setMsg, setState, report])

      const doBrowse = useCallback(async () => {
        const dir = await pick()
        if (!dir) return
        setPath(dir)
        await doCheck(dir)
      }, [pick, doCheck])

      return h('div', { style: { maxWidth: 720 } },
        h('div', { style: S.card },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, state?.libraryRoot ? '本地文献库' : '第一步：选择本地文献库'),
          h('div', { style: { ...S.meta, marginBottom: 10 } },
            state?.libraryRoot ? '只在这个目录里读写，源目录不动。' : '选一个存放 PDF 的目录。'),
          h('div', { style: S.row },
            h('input', {
              style: S.input, value: path, placeholder: '例如 D:\\文献库',
              onChange: (e) => { setPath(e.target.value); setReport(null); setNeedForce(false) },
              onKeyDown: (e) => { if (e.key === 'Enter') doCheck() },
            }),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: doBrowse }, '浏览…'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || !path, onClick: () => doCheck() }, busy ? '…' : '预检'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, disabled: busy || !path, onClick: () => doAdopt(false) },
              state?.libraryRoot ? '切换到此目录' : '纳入管理'),
          ),
          needForce ? h('div', { style: { ...S.meta, marginTop: 8 } },
            h('span', null, '这个目录里没有找到文献。'),
            h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btn, marginLeft: 8 }, onClick: () => doAdopt(true) }, '仍然纳入')) : null,
          msg ? h('div', { style: { marginTop: 8, color: msg.ok ? T.ok : T.err, fontSize: 12 } }, msg.text) : null,
        ),
        report ? h('div', { style: S.card },
          h('div', { style: { fontWeight: 600, marginBottom: 8 } }, '预检结果'),
          reportRow('路径', report.path),
          reportRow('状态', report.exists ? (report.isDir ? '目录存在' : '不是目录') : '不存在'),
          reportRow('权限', report.writable ? '可写' : '只读'),
          reportRow('已有 .hub', report.hasHub ? '是' : '否'),
          reportRow('专题', String(report.topics)),
          reportRow('文献', String(report.papers) + (report.flatPapers ? `（含 ${report.flatPapers} 篇散装）` : '')),
          report.flatPapers ? reportRow('散装 PDF', `${report.flatPapers} 篇（待分组）`) : null,
          reportRow('缺元数据', String(report.missingMeta)),
          report.sample && report.sample.length ? reportRow('示例', report.sample.join('    ')) : null,
          report.flatPapers ? h('div', { style: { ...S.meta, marginTop: 8, lineHeight: 1.6 } },
            `其中 ${report.flatPapers} 篇平铺在根目录。纳入管理后会自动进入建库向导，按标题聚类给出分组方案；确认前不会移动文件。`) : null,
        ) : null,
      )
    }

    function reportRow(k, v) {
      return h('div', { style: { display: 'flex', gap: 12, padding: '3px 0', fontSize: 12 } },
        h('span', { style: { width: 90, color: T.muted, flex: '0 0 auto' } }, k),
        h('span', { style: { wordBreak: 'break-all' } }, v),
      )
    }

    // ── 平台模型（D24）：引用库单选 + 知识库多选 + 内置索引 ────────────────────
    const PLATFORM_LABEL = { zotero: 'Zotero', ima: 'IMA', obsidian: 'Obsidian', bibtex: '本地 BibTeX', endnote: 'EndNote' }
    function enabledIds(state) {
      const list = state && state.enabledPlatforms
      if (Array.isArray(list)) return list.map((p) => p && p.id).filter(Boolean)
      const arr = state && Array.isArray(state.platforms) ? state.platforms : []
      return arr.filter((p) => p && p.enabled).map((p) => p.id)
    }
    function hasPlatform(state, id) { return enabledIds(state).indexOf(id) >= 0 }
    function platformsOfGroup(state, group) {
      const arr = state && Array.isArray(state.platforms) ? state.platforms : []
      return arr.filter((p) => p && p.group === group)
    }

    // ── 检索结果（P8）──────────────────────────────────────────────────────────
    const FIELD_LABEL = { no: '编号', title: '标题', authors: '作者', doi: 'DOI', meta: '标签/摘要', initials: '首字母' }

    function SearchPanel({ query, data, loading, onOpen, onOpenPage, onClear, ft, ftLoading, ftStatus, onBuildFt }) {
      const items = (data && data.items) || []
      const total = data ? data.total : 0
      const ftItems = (ft && ft.items) || []
      const ftDisabled = !!(ft && ft.disabled)
      const ftBuilt = !!(ft && ft.built)
      const building = !!(ftStatus && ftStatus.building)
      const progress = ftStatus ? (ftStatus.done || 0) + '/' + (ftStatus.total || 0) : ''
      return h('div', { style: S.main },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 } },
          h('div', { style: { fontSize: 13, fontWeight: 600 } }, '共 ' + total + ' 篇 · 匹配「' + query + '」'),
          data && data.took !== undefined ? h('span', { style: S.meta }, data.took + ' ms') : null,
          h('div', { style: { flex: '1 1 auto' } }),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onClear }, '清空'),
        ),
        data && data.error ? h('div', { style: { color: T.err, fontSize: 12, marginBottom: 8 } }, data.error) : null,
        loading && !data ? h('div', { style: S.empty }, '检索中…') : null,
        !loading && data && items.length === 0 ? h('div', { style: S.meta }, '标题/作者/编号/DOI 里没有匹配。') : null,
        items.length
          ? h('div', null, items.map((it) => {
            const bits = []
            if (it.authors && it.authors.length) bits.push(it.authors.slice(0, 3).join(', '))
            if (it.year) bits.push(String(it.year))
            bits.push(it.topic)
            if (it.match && it.match.field) bits.push('按' + (FIELD_LABEL[it.match.field] || it.match.field) + '匹配')
            return h('div', {
              key: it.topic + '/' + it.name,
              className: 'dlh-paper',
              style: { padding: '7px 10px', borderRadius: 8, cursor: 'pointer' },
              title: '单击打开阅读器',
              onClick: () => onOpen({ topic: it.topic, name: it.name.replace(/\.pdf$/i, ''), title: it.title, no: it.no }),
            },
              h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
                h('span', { style: { color: T.muted, fontSize: 11, minWidth: 26, textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, it.no === null || it.no === undefined ? '—' : it.no),
                h('span', { style: { flex: '1 1 auto', wordBreak: 'break-word' } }, it.title),
              ),
              h('div', { style: { ...S.paperMeta, marginLeft: 34 } }, bits.join(' · ')),
            )
          }))
          : null,
        ftDisabled
          ? h('div', { style: { ...S.meta, marginTop: 18, borderTop: '1px solid ' + T.border, paddingTop: 10 } }, '本地全文索引已关闭（设置 → 同步目标 → 本地索引）。')
          : (!ftBuilt)
            ? h('div', { style: { marginTop: 18, borderTop: '1px solid ' + T.border, paddingTop: 10 } },
                h('div', { style: S.meta }, building ? `正在建立全文索引 ${progress}…` : '正文索引还没建立，建立后可以跨全库搜正文。'),
                building
                  ? h('div', { style: { height: 4, background: 'color-mix(in srgb, ' + T.border + ' 70%, transparent)', borderRadius: 2, overflow: 'hidden', marginTop: 6 } },
                      h('div', { style: { height: '100%', width: Math.min(100, ftStatus.total ? Math.round(100 * (ftStatus.done || 0) / ftStatus.total) : 0) + '%', background: T.brand } }),
                    )
                  : h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btn, marginTop: 6 }, onClick: onBuildFt }, '建立全文索引'),
              )
            : h('div', { style: { marginTop: 18, borderTop: '1px solid ' + T.border, paddingTop: 10 } },
                h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 } },
                  h('div', { style: { fontSize: 13, fontWeight: 600 } }, '正文命中 · ' + ((ft && ft.total) || 0) + ' 篇'),
                  ft && ft.took !== undefined ? h('span', { style: S.meta }, ft.took + ' ms') : null,
                  building ? h('span', { style: S.meta }, `· 正在更新全文索引 ${progress}`) : null,
                ),
                ftLoading && !ft ? h('div', { style: S.meta }, '正在搜正文…') : null,
                (!ftLoading && ft && ft.total === 0) ? h('div', { style: S.meta }, '正文里没有找到「' + query + '」。') : null,
                ftItems.length
                  ? h('div', null, ftItems.map((it) => h('div', {
                    key: 'ft-' + it.topic + '/' + it.name + '/' + it.page,
                    className: 'dlh-paper',
                    style: { padding: '7px 10px', borderRadius: 8, cursor: 'pointer' },
                    title: '单击打开阅读器，跳到第 ' + it.page + ' 页',
                    onClick: () => onOpenPage({ topic: it.topic, name: it.name, title: it.title, no: it.no, page: it.page, q: (it.matchedTerms && it.matchedTerms[0]) || query }),
                  },
                    h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
                      h('span', { style: { color: T.muted, fontSize: 11, minWidth: 26, textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, it.no === null || it.no === undefined ? '—' : it.no),
                      h('span', { style: { flex: '1 1 auto', wordBreak: 'break-word' } }, it.title),
                      h('span', { style: { ...S.meta, whiteSpace: 'nowrap' } }, '第 ' + it.page + ' 页'),
                    ),
                    h('div', { style: { ...S.paperMeta, marginLeft: 34, lineHeight: 1.5 } }, it.snippet),
                  )))
                  : null,
              ),
      )
    }

    // ── 存储与清理（.hub 下四类会一直长的目录）────────────────────────────
    function StorageCard() {
      const [usage, setUsage] = useState(null)
      const [days, setDays] = useState({ ingestedDays: 30, trashDays: 30, backupMetaDays: 14, backupCiteDays: 14 })
      const [msg, setMsg] = useState(null)
      const [busy, setBusy] = useState(false)

      const apply = useCallback((next) => {
        if (!next) return
        setUsage(next)
        if (next.retention) setDays(next.retention)
      }, [])

      const load = useCallback(async () => {
        try { apply(await api('/api/storage')) } catch (e) { setMsg({ ok: false, text: String(e.message || e) }) }
      }, [apply])

      useEffect(() => { load() }, [load])

      const run = useCallback(async (dryRun) => {
        setBusy(true)
        setMsg(null)
        try {
          const r = await api('/api/cleanup', { dryRun, ...days })
          apply(r.usage || usage)
          const n = (r.removed || []).length
          const freed = typeof r.freed === 'number' ? r.freed : 0
          setMsg({ ok: true, text: dryRun
            ? `试算：${n} 个目录可以删，约 ${fmtBytes(freed)}；点「清理」才真的删。`
            : `已清理 ${n} 个目录，释放 ${fmtBytes(freed)}。` })
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [days, usage])

      const areas = (usage && usage.areas) || {}
      const rows = [
        ['ingested', '入库原件', 'ingestedDays'],
        ['trash', '回收站', 'trashDays'],
        ['backupMeta', '元数据备份', 'backupMetaDays'],
        ['backupCite', '引用文件备份', 'backupCiteDays'],
      ]
      return h('div', { style: S.card },
        h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '存储与清理'),
        h('div', { className: 'dlh-hint', style: { marginBottom: 8 } },
          `.hub 里共 ${usage ? fmtBytes(usage.totalBytes) : '—'}（${usage ? usage.totalFiles : '—'} 个文件）。按天数整目录清理；下载器留下的元数据已存进 meta，删掉副本不影响检索。`),
        rows.map(([key, label, dayKey]) => h('div', { key, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '3px 0', fontSize: 13 } },
          h('span', { style: { width: 96, color: T.muted } }, label),
          h('span', { style: { width: 92 } }, areas[key] ? fmtBytes(areas[key].bytes) : '—'),
          h('span', { style: { width: 68, color: T.muted, fontSize: 12 } }, areas[key] ? `${areas[key].folders} 个目录` : ''),
          h('span', { style: { color: T.muted, fontSize: 12 } }, '保留'),
          h('input', {
            className: 'dlh-input', type: 'number', min: 0, max: 3650,
            value: days[dayKey], style: { width: 74 },
            onChange: (e) => setDays((d) => ({ ...d, [dayKey]: Number(e.target.value) })),
          }),
          h('span', { style: { color: T.muted, fontSize: 12 } }, '天'),
        )),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: () => run(true) }, '试算'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: () => run(false) }, '立即清理'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: load }, '刷新'),
        ),
        msg ? h('div', { style: { marginTop: 6, fontSize: 12, color: msg.ok ? T.ok : T.err } }, msg.text) : null,
      )
    }

    // ── 文献树 ─────────────────────────────────────────────────────────────────
    function LibraryTree({ lib, focus, onRead }) {
      const { state, refresh, setBusy } = lib
      const library = state?.library

      const [openCats, setOpenCats] = useState({})
      const [active, setActive] = useState(null)
      const [sort, setSort] = useState('no')
      const [menu, setMenu] = useState(null)

      useEffect(() => {
        if (!library || active) return
        const first = library.topics.find((t) => t.count > 0) ?? library.topics[0]
        if (first) {
          setActive(first.name)
          setOpenCats((o) => ({ ...o, [first.category]: true }))
        }
      }, [library, active])

      // W4：从设置页的异常清单点过来时，直接把左树切到那一篇所在的专题。
      useEffect(() => {
        if (!library || !focus || !focus.topic) return
        const t = library.topics.find((x) => x.name === focus.topic)
        if (!t) return
        setActive(t.name)
        setOpenCats((o) => ({ ...o, [t.category]: true }))
      }, [library, focus])

      if (!library) return h('div', { style: S.empty }, '正在读取…')

      const activeTopic = library.topics.find((t) => t.name === active) ?? null

      const sortedPapers = activeTopic
        ? (sort === 'new'
            ? [...activeTopic.papers].sort((a, b) => {
                const ta = Date.parse(a.addedAt || 0) || a.mtime || 0
                const tb = Date.parse(b.addedAt || 0) || b.mtime || 0
                return tb - ta
              })
            : [...activeTopic.papers])
        : []

      return h(React.Fragment, null,
        h('div', { style: S.tree },
          library.categories.map((cat) => {
            const open = openCats[cat.name] !== false
            const catActive = activeTopic?.category === cat.name
            return h('div', { key: 'c:' + cat.name, className: 'dlh-group' },
              h('div', {
                className: 'dlh-row dlh-cat',
                'data-active': catActive ? 'true' : 'false',
                style: S.catRow,
                onClick: () => setOpenCats((o) => ({ ...o, [cat.name]: !open })),
              },
                h('span', { style: { fontSize: 10, color: T.muted, width: 10 } }, open ? '▾' : '▸'),
                h('span', null, cat.name),
                h('span', { className: 'dlh-count', style: S.count }, String(cat.count)),
              ),
              open ? cat.topics.map((name) => {
                const t = library.topics.find((x) => x.name === name)
                if (!t) return null
                const sel = name === active
                return h('div', {
                  key: 't:' + name,
                  title: name,
                  className: 'dlh-row dlh-topic',
                  'data-active': sel ? 'true' : 'false',
                  style: S.topicRow,
                  onClick: () => setActive(name),
                },
                  h('span', { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, name),
                  h('span', { className: 'dlh-count', style: S.count }, String(t.count)),
                )
              }) : null,
            )
          }),
        ),
        h('div', { style: S.main },
          activeTopic ? h('div', null,
            h('div', { style: { ...S.row, marginBottom: 10 } },
              h('div', { style: { fontWeight: 600 } }, activeTopic.name),
              h('div', { style: S.meta }, activeTopic.count + ' 篇'),
              h('div', { style: { flex: '1 1 auto' } }),
              h('button', {
                type: 'button',
                className: 'dlh-btn',
                style: sort === 'no' ? S.btnActive : S.btnQuiet,
                onClick: () => setSort('no'),
              }, '按编号'),
              h('button', {
                type: 'button',
                className: 'dlh-btn',
                style: sort === 'new' ? S.btnActive : S.btnQuiet,
                onClick: () => setSort('new'),
              }, '最新入库'),
            ),
            sortedPapers.length === 0
              ? h('div', { style: S.empty }, '这个专题里还没有文献')
              : sortedPapers.map((p) => h('div', {
                  key: p.name, className: 'dlh-paper', style: { ...S.paper, cursor: 'pointer' },
                  title: '单击阅读 · 右键更多操作',
                  onClick: () => {
                    if (onRead) onRead({ topic: activeTopic.name, name: p.stem, title: p.title, no: p.no })
                  },
                  onContextMenu: (e) => {
                    if (e && e.preventDefault) e.preventDefault()
                    setMenu({ paper: p, x: (e && e.clientX) || 0, y: (e && e.clientY) || 0 })
                  },
                },
                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'baseline' } },
                    focus && (focus.name === p.name || (focus.no && focus.no === p.no))
                      ? h('span', { style: { ...S.badge, color: T.brand, borderColor: T.brand } }, '在找这篇')
                      : null,
                    h('span', { style: { color: T.muted, fontSize: 11, fontVariantNumeric: 'tabular-nums', flex: '0 0 auto', minWidth: 28 } }, p.no ?? '—'),
                    h('span', { style: { flex: '1 1 auto' } }, p.title),
                    p.study
                      ? h('span', { style: { flex: '0 0 auto', fontSize: 11, color: T.muted, whiteSpace: 'nowrap' } }, studyText(p.study))
                      : null,
                    p.hasMeta ? null : h('span', { style: { ...S.badge, color: T.warn, borderColor: T.warn } }, '无 meta'),
                    h('span', { className: 'dlh-dots' },
                      hasPlatform(state, 'zotero') ? h(SyncDot, { kind: 'zotero', status: p.zotero, decided: p.zoteroDecided }) : null,
                      hasPlatform(state, 'ima') ? h(SyncDot, { kind: 'ima', status: p.ima, decided: p.imaDecided }) : null,
                    ),
                    h('button', {
                      type: 'button',
                      className: 'dlh-btn',
                      style: { ...S.btnQuiet, padding: '0 6px', lineHeight: '14px' },
                      title: '更多操作',
                      onClick: (e) => {
                        if (e && e.stopPropagation) e.stopPropagation()
                        const rect = e && e.currentTarget && e.currentTarget.getBoundingClientRect
                          ? e.currentTarget.getBoundingClientRect()
                          : { left: 0, bottom: 0 }
                        setMenu({ paper: p, x: rect.left, y: rect.bottom })
                      },
                    }, '⋯'),
                  ),
                  h('div', { style: S.paperMeta }, fmtBytes(p.size)),
                  isFresh(p) ? h('span', { style: { ...S.badge, color: T.brand, borderColor: T.brand } }, '新') : null,
                )),
          ) : h('div', { style: S.empty }, '在左侧选择一个大类或专题'),
        ),
        menu && activeTopic
          ? h(PaperMenu, {
              key: 'menu:' + menu.paper.name,
              paper: menu.paper,
              x: menu.x,
              y: menu.y,
              topic: activeTopic.name,
              topics: library.topics.map((t) => t.name),
              onClose: () => setMenu(null),
              onChanged: () => refresh(),
              onRead,
            })
          : null,
      )
    }

    // ── 设置：弹窗 ─────────────────────────────────────────────────────────────
    function SettingsModal({ uiWorkspace, layout, onWizard, onClose }) {
      useEffect(() => {
        const onKey = (e) => {
          if (e && e.key === 'Escape') onClose()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h('div', { className: 'dlh-backdrop', onClick: onClose },
        h('div', {
          className: 'dlh-modal',
          onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation() },
        },
          h('div', { className: 'dlh-modal-head' },
            h('div', { style: { fontWeight: 600, fontSize: 14 } }, '文献库设置'),
            h('div', { style: { flex: '1 1 auto' } }),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onClose, title: '关闭' }, '×'),
          ),
          h('div', { className: 'dlh-modal-body' },
            h(LitHubSettings, { uiWorkspace, layout, onWizard }),
          ),
        ),
      )
    }

    // ── 单篇：右键菜单 + 详情 ─────────────────────────────────────────────────

    // ── 阅读视图：内嵌伴读插件的阅读器（同源 iframe），入口只有一个 ──────────────
    // ── 右栏阅读页签：把 PDF 并到右侧栏，主区留给对话 ────────────────────────
    const readerTab = { paper: null, listeners: new Set() }
    const navBridge = { layout: null, pendingReader: null }
    function setReaderTab(paper) {
      readerTab.paper = paper
      for (const fn of readerTab.listeners) { try { fn(paper) } catch { /* ignore */ } }
    }
    // 右栏页签：优先用 openTab 传进来的 params，其次用模块内的最近一篇
    // 「并排看对话」用一个跟随窗口的浮层，不依赖右栏 API（右栏要求会话面已挂载）
    const dock = { open: false, paper: null, w: 0, listeners: new Set() }
    function dockClamp(w) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const min = 360
      const max = Math.max(min, vw - 440)
      return Math.round(Math.min(max, Math.max(min, w || 0)))
    }
    function dockDefault() {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      let saved = 0
      try { saved = Number((typeof localStorage !== 'undefined' && localStorage.getItem('lit-hub.dockW')) || 0) } catch { saved = 0 }
      return dockClamp(saved || vw * 0.5)
    }
    function dockSet(patch) {
      if ('w' in patch) patch = { ...patch, w: dockClamp(patch.w) }
      Object.assign(dock, patch)
      if ('w' in patch) { try { if (typeof localStorage !== 'undefined') localStorage.setItem('lit-hub.dockW', String(dock.w)) } catch { /* ignore */ } }
      for (const fn of dock.listeners) { try { fn() } catch { /* ignore */ } }
    }
    function DockLayer() {
      const [, setTick] = useState(0)
      useEffect(() => {
        const fn = () => setTick((n) => n + 1)
        dock.listeners.add(fn)
        if (!dock.w) dockSet({ w: dockDefault() })
        let t = null
        const onResize = () => { clearTimeout(t); t = setTimeout(() => dockSet({ w: dock.w }), 120) }
        if (typeof window !== 'undefined') window.addEventListener('resize', onResize)
        return () => {
          dock.listeners.delete(fn)
          if (typeof window !== 'undefined') window.removeEventListener('resize', onResize)
          clearTimeout(t)
        }
      }, [])
      if (!dock.open || !dock.paper) return null
      const p = dock.paper
      if (!dock.w) dock.w = dockDefault()
      const src = '/paper-reader/?topic=' + encodeURIComponent(p.topic) + '&name=' + encodeURIComponent(p.name)
      const setW = (w) => dockSet({ w })
      const drag = (ev) => {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault()
        const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
        const move = (e) => { if (e && typeof e.clientX === 'number') dockSet({ w: vw - e.clientX }) }
        const up = () => {
          if (typeof window !== 'undefined') {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          if (typeof document !== 'undefined' && document.body) document.body.style.cursor = ''
        }
        if (typeof window !== 'undefined') {
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }
        if (typeof document !== 'undefined' && document.body) document.body.style.cursor = 'col-resize'
      }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const presets = [0.46, 0.54, 0.62].map((r) => Math.round(vw * r))
      const node = h('div', {
        style: {
          position: 'fixed', top: 0, right: 0, bottom: 0, width: dock.w + 'px', maxWidth: '100vw', zIndex: 60,
          display: 'flex', flexDirection: 'column', pointerEvents: 'auto',
          background: 'var(--dsw-alias-bg-base, #fff)',
          borderLeft: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08))',
          boxShadow: '-8px 0 24px rgba(0,0,0,.08)',
        },
      },
      h('div', {
        key: 'grip', title: '拖动调整宽度', onPointerDown: drag,
        style: {
          position: 'absolute', left: '-3px', top: 0, bottom: 0, width: '7px', cursor: 'col-resize',
          background: 'transparent', zIndex: 2,
        },
      }),
      h('div', {
        style: {
          display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px', flex: '0 0 auto',
          borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06))', fontSize: 12,
          background: 'var(--dsw-alias-bg-layer-1, #fafafa)',
        },
      },
      h('div', {
        style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 },
      }, (p.no ? '#' + p.no + ' · ' : '') + (p.title || p.name)),
      ...presets.map((px) => h('button', {
        key: 'w' + px, type: 'button', className: 'dlh-btn',
        style: { ...S.btn, padding: '1px 6px', opacity: Math.abs(dock.w - dockClamp(px)) < 2 ? 1 : 0.55 },
        onClick: () => setW(px),
      }, Math.round((px / vw) * 100) + '%')),
      h('button', {
        type: 'button', className: 'dlh-btn', style: { ...S.btn, padding: '1px 6px' },
        onClick: () => setW(dock.w >= dockClamp(vw - 440) - 2 ? Math.round(vw * 0.54) : vw),
      }, dock.w >= dockClamp(vw - 440) - 2 ? '还原' : '整屏'),
      h('button', {
        type: 'button', className: 'dlh-btn', style: { ...S.btn, padding: '1px 6px' },
        title: '用系统默认 PDF 阅读器打开',
        onClick: () => api('/api/paper/open-external', { topic: p.topic, name: p.name }).catch((e) => log('error', 'dock open-external: ' + (e && e.message))),
      }, '系统阅读器'),
      h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btn, padding: '2px 8px' }, onClick: () => dockSet({ open: false }) }, '收起'),
      ),
      h('iframe', {
        key: src, src, title: p.title || p.name,
        style: { flex: '1 1 auto', width: '100%', border: 0, background: '#fff' },
      }))
      if (typeof document === 'undefined' || !createPortal) return node
      return createPortal(node, document.body)
    }

    // 阅读器顶栏：整页阅读与右栏页签共用同一套控件与同一个「对话」逻辑
    function ReaderBar({ paper, exitLabel, exitTitle, onExit, onChat, onExternal }) {
      const [menu, setMenu] = useState(false)
      const pick = (mode) => { setMenu(false); if (typeof onChat === 'function') onChat(mode) }
      return h('div', { style: S.readerBar },
        exitLabel ? h('button', {
          type: 'button', className: 'dlh-btn',
          style: { ...S.btn, padding: '2px 10px', whiteSpace: 'nowrap' },
          onClick: onExit, title: exitTitle || exitLabel,
        }, exitLabel) : null,
        h('div', { style: { position: 'relative', display: 'flex', alignItems: 'stretch' } },
          h('button', {
            type: 'button', className: 'dlh-btn',
            style: { ...S.btn, display: 'inline-flex', alignItems: 'center', borderTopRightRadius: 0, borderBottomRightRadius: 0 },
            title: '上次的对话；没有就新建',
            onClick: () => pick(false),
          }, '对话'),
          h('button', {
            type: 'button', className: 'dlh-btn',
            style: { ...S.btn, padding: '2px 6px', alignSelf: 'stretch', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: 'none' },
            title: '对话选项',
            onClick: () => setMenu((v) => !v),
          }, '▾'),
          menu ? h('div', {
            style: {
              position: 'absolute', top: '100%', left: 0, marginTop: 4, zIndex: 20, minWidth: 168,
              padding: 4, borderRadius: 8, border: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.1))',
              background: 'var(--dsw-alias-bg-overlay, #fff)', boxShadow: '0 8px 24px rgba(0,0,0,.12)',
            },
          },
          h('div', { className: 'dlh-menu-item', onClick: () => pick(false) }, '上次的对话'),
          h('div', { className: 'dlh-menu-item', onClick: () => pick(null) }, '当前对话'),
          h('div', { className: 'dlh-menu-item', onClick: () => pick(true) }, '新对话'),
          ) : null,
        ),
        h('div', { style: { minWidth: 0, flex: '1 1 auto', marginLeft: 4 } },
          h('div', { style: { fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, paper.title || paper.name),
          h('div', { style: S.paperMeta }, (paper.no ? '#' + paper.no + ' · ' : '') + paper.topic),
        ),
        onExternal ? h('button', {
          type: 'button', className: 'dlh-btn',
          style: { ...S.btn, whiteSpace: 'nowrap' },
          title: '用系统默认 PDF 阅读器打开这篇（独立窗口）',
          onClick: onExternal,
        }, '系统阅读器打开') : null,
      )
    }

    // 「对话」的唯一实现：mode=false 上次的对话 / null 当前对话 / true 新对话。
    // 顺序是硬的：先切主面板（selectPanel(null)）→ 等会话进列表 → openSession → 挂右栏页签。
    function chatFlow(paper, mode) {
      const params = { topic: paper.topic, name: paper.name, title: paper.title, no: paper.no }
      setReaderTab(params)
      const layout = navBridge.layout
      const sidebarRight = navBridge.sidebarRight
      const uiWorkspace = navBridge.uiWorkspace
      const snapOf = () => {
        try { return uiWorkspace && uiWorkspace.sessions && uiWorkspace.sessions.list && uiWorkspace.sessions.list.getSnapshot() } catch { return null }
      }
      const openWhenListed = (sessionId) => {
        let tries = 40
        const tick = () => {
          const snap = snapOf()
          const listed = !!(snap && ((snap.byId && snap.byId[sessionId]) || (snap.ids && snap.ids.indexOf(sessionId) >= 0)))
          if (listed || --tries <= 0) {
            try { uiWorkspace.openSession(sessionId); log('info', 'openSession ' + sessionId + ' listed=' + listed) } catch (err) { log('error', 'openSession threw: ' + (err && err.message)) }
            return
          }
          if (typeof setTimeout === 'function') setTimeout(tick, 150)
        }
        tick()
      }
      const openTab = () => {
        let tries = 24
        const tick = () => {
          try {
            sidebarRight.openTab('lit-hub-reader', { params, revealIfOpened: true })
            log('info', 'dock openTab ok (try ' + (25 - tries) + ')')
            try { if (layout && layout.openRightbar) layout.openRightbar(true, false) } catch { /* ignore */ }
            return
          } catch (err) {
            if (--tries > 0) { if (typeof setTimeout === 'function') setTimeout(tick, 150); return }
            log('error', 'dock openTab gave up: ' + (err && err.message))
          }
        }
        if (typeof setTimeout === 'function') setTimeout(tick, 300)
        else tick()
      }
      const switchSession = (sessionId) => {
        try { if (layout && layout.selectPanel) layout.selectPanel(null) } catch (err) { log('error', 'selectPanel(null) threw: ' + (err && err.message)) }
        if (sessionId) openWhenListed(sessionId)
        openTab()
      }
      if (mode === null) { switchSession(null); return }
      api('/api/paper/session', { topic: params.topic, name: params.name, fresh: !!mode })
        .then((r) => {
          log('info', 'session ' + JSON.stringify({ sessionId: r && r.sessionId, n: r && r.n, reused: r && r.reused, created: r && r.created }))
          switchSession(r && r.sessionId)
        })
        .catch((err) => {
          log('error', 'paper/session failed: ' + (err && err.message))
          switchSession(null)
        })
    }

    function ReaderTab(props) {
      const [tick, setTick] = useState(0)
      useEffect(() => {
        const fn = () => setTick((n) => n + 1)
        readerTab.listeners.add(fn)
        return () => { readerTab.listeners.delete(fn) }
      }, [])
      const params = props && props.tab && props.tab.navigation && props.tab.navigation.params
      const paper = (params && params.topic && params.name) ? params : readerTab.paper
      if (!paper) {
        return h('div', { style: { padding: 16, fontSize: 13, color: T.muted } }, '从文献库点开一篇论文，再点「对话」')
      }
      const src = '/paper-reader/?topic=' + encodeURIComponent(paper.topic) + '&name=' + encodeURIComponent(paper.name) + (paper.page ? '&page=' + encodeURIComponent(paper.page) : '') + (paper.q ? '&q=' + encodeURIComponent(paper.q) : '')
      const back = () => {
        try {
          const target = { topic: paper.topic, name: paper.name, title: paper.title, no: paper.no }
          navBridge.pendingReader = target
          if (typeof navBridge.showReader === 'function') navBridge.showReader(target)
          if (navBridge.layout) navBridge.layout.selectPanel(PANEL_ID)
        } catch { /* ignore */ }
      }
      const body = h('iframe', {
        key: src,
        src,
        title: paper.title || paper.name,
        style: { width: '100%', height: '100%', minHeight: 0, border: 0, display: 'block', background: '#fff', position: 'absolute', inset: 0 },
      })
      return h('div', { style: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0 } },
        h(ReaderBar, {
          paper,
          exitLabel: '关闭对话',
          exitTitle: '关掉对话，回到这篇论文的整页阅读',
          onExit: back,
          onChat: (mode) => chatFlow(paper, mode),
          onExternal: () => api('/api/paper/open-external', { topic: paper.topic, name: paper.name })
            .catch((err) => log('error', 'open-external failed: ' + (err && err.message))),
        }),
        h('div', { style: { position: 'relative', flex: '1 1 auto', minHeight: 0 } }, body),
      )
    }

    function ReaderView({ reader, onClose, layout, sidebarRight, uiWorkspace }) {
      const [nowasm, setNowasm] = useState(typeof window !== 'undefined' ? !!window.__litHubReaderNowasm : false);
      useEffect(() => {
        readerNowasmSubs.add(setNowasm);
        return () => { readerNowasmSubs.delete(setNowasm); };
      }, []);
      const src = '/paper-reader/?topic=' + encodeURIComponent(reader.topic) + '&name=' + encodeURIComponent(reader.name) + (reader.page ? '&page=' + encodeURIComponent(reader.page) : '') + (reader.q ? '&q=' + encodeURIComponent(reader.q) : '') + (nowasm ? '&nowasm=1' : '')
      const dockRight = (mode) => chatFlow(reader, mode)

      const openExternal = () => {
        api('/api/paper/open-external', { topic: reader.topic, name: reader.name })
          .then((r) => log('info', 'open-external -> ' + (r && r.path)))
          .catch((err) => log('error', 'open-external failed: ' + (err && err.message)))
      }

      return h('div', { style: S.readerWrap },
        h(ReaderBar, {
          paper: reader,
          exitLabel: '关闭阅读',
          exitTitle: '回到文献库列表',
          onExit: () => { try { layout?.closeRightbar?.() } catch { /* ignore */ }; onClose() },
          onChat: dockRight,
          onExternal: openExternal,
        }),
        h('iframe', {
          key: src,
          src,
          title: reader.title || reader.name,
          className: 'dlh-frame',
          style: { flex: '1 1 auto', width: '100%', border: 0, borderRadius: 8, background: 'transparent' },
        }),
      )
    }

    function PaperMenu({ paper, topic, topics, x, y, onClose, onChanged, onRead }) {
      const [detail, setDetail] = useState(null)
      const [mode, setMode] = useState('menu')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [target, setTarget] = useState('')

      useEffect(() => {
        let alive = true
        api('/api/paper?topic=' + encodeURIComponent(topic) + '&name=' + encodeURIComponent(paper.name))
          .then((r) => { if (alive) setDetail(r) })
          .catch(() => {})
        return () => { alive = false }
      }, [topic, paper.name])

      const run = async (fn) => {
        setBusy(true)
        setMsg(null)
        try {
          await fn()
          await onChanged()
        } catch (e) {
          setMsg(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      const upload = (t) => run(async () => {
        const r = await api('/api/paper/upload', { topic, name: paper.name, target: t })
        const z = r.zotero ? r.zotero.action : null
        const i = r.ima ? r.ima.action : null
        setMsg([z ? 'Zotero：' + z : null, i ? 'IMA：' + i : null].filter(Boolean).join(' · ') || '完成')
      })

      const remove = () => run(async () => {
        await api('/api/paper/delete', { topic, name: paper.name })
        onClose()
      })

      const move = () => run(async () => {
        await api('/api/paper/move', { topic, name: paper.name, to: target })
        onClose()
      })

      // 阅读器就是伴读插件那一套（同一个库、同一个阅读器），在我们面板里内嵌打开，
      // 这样入口只有一个：文献库 → 点一篇 → 阅读。onRead 由 LitHubPage 提供。
      const openReader = () => {
        const stem = paper.stem || String(paper.name || '').replace(/\.pdf$/i, '')
        onClose()
        if (onRead) {
          onRead({ topic, name: stem, title: paper.title, no: paper.no })
        } else if (typeof window !== 'undefined') {
          const q = 'topic=' + encodeURIComponent(topic) + '&name=' + encodeURIComponent(stem)
          window.open('/paper-reader/?' + q, '_blank', 'noopener')
        }
      }

      // 菜单贴着点下去的位置出现，超出视口就收回来一点。
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const width = mode === 'move' ? 300 : mode === 'detail' ? 340 : 250
      const height = mode === 'move' ? 190 : mode === 'detail' ? 240 : 250
      const left = Math.max(8, Math.min((x || 0) + 6, vw - width - 8))
      const top = Math.max(8, Math.min((y || 0) + 4, vh - height - 8))

      const info = detail ? detail.paper : null
      const z = info ? syncInfo('zotero', info.zotero && info.zotero.status) : null
      const im = info ? syncInfo('ima', info.ima && info.ima.status) : null

      const item = (label, onClick, opts) => h('button', {
        type: 'button',
        className: 'dlh-menu-item',
        disabled: busy || (opts && opts.disabled),
        onClick,
        style: opts && opts.danger ? { color: T.err } : null,
      }, label)

      const head = h('div', { className: 'dlh-pop-head' },
        h('div', { style: { minWidth: 0, flex: '1 1 auto' } },
          h('div', { style: { fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, paper.title),
          h('div', { style: { ...S.paperMeta, fontSize: 11 } }, (paper.no || '—') + ' · ' + topic),
        ),
      )

      const body =
        mode === 'move'
          ? h('div', { style: { padding: '2px 10px 10px' } },
              h('select', {
                className: 'dlh-select',
                style: { width: '100%', marginBottom: 8 },
                value: target,
                onChange: (e) => setTarget(e.target.value),
              },
                h('option', { value: '' }, '移动到…'),
                topics.filter((t) => t !== topic).map((t) => h('option', { key: t, value: t }, t)),
              ),
              h('div', { style: { display: 'flex', gap: 8 } },
                h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnPrimary, opacity: target && !busy ? 1 : 0.5 }, disabled: !target || busy, onClick: move }, '移动'),
                h('button', { type: 'button', className: 'dlh-btn', style: S.btn, onClick: () => setMode('menu') }, '返回'),
              ),
            )
          : mode === 'detail'
          ? h('div', { style: { padding: '2px 12px 12px', fontSize: 12 } },
              info
                ? h('div', null,
                    h('div', { style: { ...S.paperMeta, marginBottom: 6 } }, [info.year, info.venue].filter(Boolean).join(' · ') || '—'),
                    info.doi ? h('div', { style: { ...S.paperMeta, marginBottom: 8, wordBreak: 'break-all' } }, 'DOI ' + info.doi) : null,
                    h('div', { style: { marginBottom: 8 } },
                      h('span', { className: 'dlh-dot', style: { background: z.color, marginRight: 6 } }),
                      'Zotero：', z.text,
                      info.zotero && info.zotero.reason ? h('div', { style: S.paperMeta }, info.zotero.reason) : null,
                      info.zotero && info.zotero.error ? h('div', { style: { ...S.paperMeta, color: T.err } }, String(info.zotero.error).slice(0, 240)) : null,
                    ),
                    h('div', { style: { marginBottom: 8 } },
                      h('span', { className: 'dlh-dot', style: { background: im.color, marginRight: 6 } }),
                      'IMA：', im.text,
                      info.ima && info.ima.reason ? h('div', { style: S.paperMeta }, info.ima.reason) : null,
                    ),
                    h('div', { style: S.paperMeta }, (info.size / 1024 / 1024).toFixed(1) + ' MB · ' + ((info.authors || []).join('; ') || '—')),
                    info.study
                      ? h('div', { style: { ...S.paperMeta, marginTop: 6 } },
                          '伴读：' + (info.study.total ? info.study.done + '/' + info.study.total + ' 步' : '已有档案'),
                          info.study.quizzes ? ' · 检验 ' + info.study.quizzes + ' 次' : '',
                          info.study.lastScore != null ? '（最近 ' + info.study.lastScore + '/' + info.study.lastTotal + '）' : '',
                        )
                      : h('div', { style: { ...S.paperMeta, marginTop: 6 } }, '伴读：还没开始'),
                  )
                : h('div', { style: S.meta }, '正在读取…'),
              h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btn, marginTop: 8 }, onClick: () => setMode('menu') }, '返回'),
            )
          : h('div', { style: { padding: '2px 6px 6px' } },
              item('查看同步状态', () => setMode('detail')),
              item('同步到 Zotero', () => upload('zotero'), { disabled: busy }),
              item('上传到 IMA', () => upload('ima'), { disabled: busy }),
              item('两个都同步', () => upload('both'), { disabled: busy }),
              item('阅读器里打开', openReader),
              item('移动到别的专题…', () => setMode('move')),
              item('删除（移到回收站）', remove, { danger: true }),
            )

      return h(React.Fragment, null,
        h('div', { className: 'dlh-catcher', onClick: onClose }),
        h('div', { className: 'dlh-pop', style: { left, top, width } },
          head,
          body,
          msg ? h('div', { style: { ...S.paperMeta, padding: '0 12px 10px' } }, msg) : null,
        ),
      )
    }

    // ── 同步状态面板（点页头的 Zotero / IMA 胶囊打开） ────────────────────────
    // 只做三件事：看清现在什么状态、把还没同步的补上、失败的重试。
    function requiredMissing(state) {
      const r = (state && state.requirements) || {}
      const out = []
      if (!state || state.status !== 'ready') out.push({ key: 'library', label: '本地文献库目录' })
      if (r.needZotero) out.push({ key: 'zotero', label: 'Zotero 凭证' })
      if (r.needIma) out.push({ key: 'ima', label: 'IMA 凭证' })
      if ((r.metaPending || 0) > 0) out.push({ key: 'meta', label: '待补元数据' })
      return out
    }

    function ReqBadge({ n, title }) {
      if (!n || n <= 0) return null
      return h('span', { className: 'dlh-reqdot', title: title || ('还有 ' + n + ' 项必要设置没完成') }, n > 9 ? '9+' : String(n))
    }

    function ReqStar() {
      return h('span', { className: 'dlh-req' }, ' *')
    }

    function PlatformPanel({ platform, x, y, stats, total, onClose, onChanged }) {
      const label = PLATFORM_LABEL[platform] || platform
      const jobPath = platform === 'ima' ? '/api/ima/job' : platform === 'zotero' ? '/api/zotero/job' : null
      const canSync = platform === 'ima' || platform === 'zotero'
      const [data, setData] = useState(null)
      const [job, setJob] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')

      const load = useCallback(async () => {
        try {
          setData(await api('/api/platform/issues?platform=' + platform))
        } catch (err) {
          setMsg(String((err && err.message) || err))
        }
      }, [platform])

      useEffect(() => { load() }, [load])

      const poll = useCallback(async () => {
        if (!jobPath) return null
        try {
          const j = await api(jobPath)
          setJob(j)
          if (!j.running) {
            await load()
            onChanged()
          }
          return j
        } catch { return null }
      }, [jobPath, load, onChanged])

      useEffect(() => {
        if (!job || !job.running || !jobPath) return undefined
        const timer = setInterval(poll, 1500)
        return () => clearInterval(timer)
      }, [job, poll])

      const rebuildAll = async () => {
        setBusy(true); setMsg('正在重建…')
        try {
          const r = await api('/api/obsidian/rebuild', {})
          setMsg('新写 ' + (r.published || 0) + ' 篇，更新 ' + (r.updated || 0) + ' 篇')
          await load()
          if (onChanged) await onChanged()
        } catch (err) {
          setMsg(String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const startSync = async () => {
        setBusy(true)
        setMsg('')
        try {
          if (!canSync) return
          const items = groups
            .filter((g) => g.key !== 'decided' && g.key !== 'decide')
            .reduce((acc, g) => acc.concat((g.items || []).map((it) => ({ topic: it.topic, name: it.name }))), [])
          const r = await api('/api/platform/sync', { platform, items })
          setMsg(`已开始：${r.total} 篇`)
          setJob({ running: true, total: r.total, done: 0, current: '' })
        } catch (err) {
          setMsg(String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const syncOne = async (item) => {
        setBusy(true)
        setMsg(`正在处理 #${item.no || ''} ${item.title || item.name}`)
        try {
          const r = await api('/api/paper/upload', { topic: item.topic, name: item.name, target: platform })
          const done = platform === 'ima' ? r.ima : r.zotero
          setMsg(`${label}：${(done && (done.action || done.status)) || '完成'}`)
          await load()
          onChanged()
        } catch (err) {
          setMsg(String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const decideOne = async (item, decision) => {
        setBusy(true)
        try {
          await api('/api/paper/decide', { topic: item.topic, name: item.name, platform, decision })
          await load()
          onChanged()
        } catch (err) {
          setMsg(String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const s = stats || { ok: 0, skipped: 0, failed: 0, pending: 0, present: 0 }
      const groups = (data && data.groups) || []
      const need = groups.filter((g) => g.key !== 'decided').reduce((n, g) => n + (g.items ? g.items.length : 0), 0)
      const width = 400
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
      const left = Math.max(8, Math.min(x, vw - width - 8))

      const stat = (text, color) => h('span', { style: { fontSize: 11, color, border: '1px solid ' + color, borderRadius: 999, padding: '1px 7px' } }, text)

      return h(React.Fragment, null,
        h('div', { className: 'dlh-catcher', onClick: onClose }),
        h('div', { className: 'dlh-pop', style: { left, top: y, width, maxHeight: '70vh', display: 'flex', flexDirection: 'column' } },
          h('div', { className: 'dlh-pop-head' },
            h('div', { style: { fontWeight: 600, fontSize: 13 } }, label + ' · ' + (s.present || 0) + '/' + total),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onClose }, '关闭'),
          ),
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', padding: '0 12px 10px' } },
            stat('已有 ' + (s.present || 0), T.ok),
            s.pending ? stat('待处理 ' + s.pending, T.warn) : null,
            s.skipped ? stat('待你决定 ' + s.skipped, T.warn) : null,
            s.failed ? stat('失败 ' + s.failed, T.err) : null,
            s.decided ? stat('你已跳过 ' + s.decided, T.ok) : null,
          ),
          job && job.running
            ? h('div', { style: { ...S.meta, padding: '0 12px 8px' } },
                '正在处理 ' + (job.done || 0) + '/' + (job.total || 0) + (job.current ? ' · ' + job.current : ''))
            : null,
          job && !job.running && job.errors && job.errors.length
            ? h('div', { style: { color: T.err, fontSize: 11, padding: '0 12px 8px' } }, job.errors.slice(0, 3).join('；'))
            : null,
          h('div', { style: { overflowY: 'auto', flex: '1 1 auto', padding: '0 6px 6px' } },
            !groups.length
              ? h('div', { style: { ...S.meta, padding: '4px 6px 10px' } }, '没有需要处理的文献。')
              : groups.map((g) => h('div', { key: g.key, style: { marginBottom: 6 } },
                  h('div', { style: { fontSize: 12, fontWeight: 500, padding: '6px 6px 2px' } }, (g.label || g.key) + (g.items ? ' · ' + g.items.length : '')),
                  g.hint ? h('div', { style: { ...S.meta, padding: '0 6px 4px' } }, g.hint) : null,
                  (g.items || []).map((it, i) => h('div', {
                    key: g.key + i,
                    style: { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 6px' },
                  },
                    h('span', { style: { ...S.meta, width: 34, flex: '0 0 auto' } }, it.no ? '#' + it.no : '—'),
                    h('span', { style: { flex: '1 1 auto', minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.title || it.name }, it.title || it.name),
                    it.reason ? h('span', { style: { ...S.meta, fontSize: 11, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.reason }, it.reason) : null,
                    g.key === 'decided'
                      ? h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 }, disabled: busy, onClick: () => decideOne(it, 'retry'), title: '重新放回待处理' }, '恢复')
                      : h(React.Fragment, null,
                          h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 }, disabled: busy, onClick: () => syncOne(it) }, '同步'),
                          platform === 'zotero' && (g.key === 'local-only' || g.key === 'pending' || g.key === 'decide')
                            ? h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 }, disabled: busy, onClick: () => decideOne(it, 'create'), title: '在 Zotero 里为这篇新建条目' }, '建条目')
                            : null,
                          platform === 'ima' && (g.key === 'pending' || g.key === 'failed')
                            ? h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 }, disabled: busy, onClick: () => decideOne(it, 'upload'), title: '现在上传到 IMA' }, '上传')
                            : null,
                          h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 }, disabled: busy, onClick: () => decideOne(it, 'skip'), title: '以后不再为这篇提醒' }, '跳过'),
                        ),
                  )),
                )),
          ),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', padding: '10px 12px', borderTop: '1px solid ' + T.border } },
            canSync
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || (job && job.running) || !need, onClick: startSync }, '全部处理 ' + need + ' 篇')
              : h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: rebuildAll }, busy ? '重建中…' : '重建全部笔记'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: load }, '重新检查'),
            msg ? h('span', { style: { ...S.meta, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: msg }, msg) : null,
          ),
        ),
      )
    }

    // ── 主面板 ─────────────────────────────────────────────────────────────────
    // ── 建库向导（首次纳管 / 根目录平铺 PDF / 重新生成分类方案） ──────────
    function OnboardingWizard({ state, onClose, onDone }) {
      const initial = (state && state.organize) || { needsOrganize: false, flatCount: 0, hasTopics: false, dirs: [] }
      const [step, setStep] = useState(initial.needsOrganize ? 'organize' : 'layout')
      const [brief, setBrief] = useState(initial)
      const [plan, setPlan] = useState(null)
      const [names, setNames] = useState({})
      const [job, setJob] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [moved, setMoved] = useState(0)

      const load = useCallback(async () => {
        try {
          const r = await api('/api/organize/state')
          setBrief(r)
          setJob(r.job || null)
          if (r && r.needsOrganize) setStep((cur) => (cur === 'layout' ? 'organize' : cur))
        } catch (e) { setMsg('读状态失败：' + e.message) }
      }, [])
      useEffect(() => { load() }, [load])

      const markInit = useCallback(() => {
        try { api('/api/organize/onboarded', { value: true }) } catch { /* ignore */ }
      }, [])

      const discover = () => {
        markInit()
        onClose()
      }

      const finish = () => {
        markInit()
        onClose()
      }

      const propose = async () => {
        setBusy(true); setMsg('正在读标题、聚类并让模型起名…（通常 5–15 秒）')
        try {
          await api('/api/organize/propose', { mode: 'flat' })
          let lastJob = null
          for (let i = 0; i < 90; i += 1) {
            const r = await api('/api/organize/job')
            lastJob = r.job
            setJob(r.job)
            if (!r.job || !r.job.running) break
            await new Promise((res) => setTimeout(res, 1200))
          }
          if (lastJob && lastJob.error) { setMsg('生成失败：' + lastJob.error); setBusy(false); return }
          const got = await api('/api/organize/plan')
          const p = got.plan
          if (!p || !p.items || !p.items.length) { setMsg('没生成出方案（可能没有可整理的文献）'); setBusy(false); return }
          setPlan(p)
          const nm = {}
          for (const g of p.groups || []) nm[g.id] = g.name
          setNames(nm)
          setStep('plan')
          setMsg(`方案：${(p.groups || []).length} 组 / ${p.items.length} 篇 · ${p.named_by === 'llm' ? '模型起名' : '按关键词起名'}`)
        } catch (e) { setMsg('生成失败：' + e.message) } finally { setBusy(false) }
      }

      const applyNow = async () => {
        if (!plan) return
        setBusy(true); setMsg('正在移动文件…')
        try {
          const groups = (plan.groups || []).map((g) => ({ id: g.id, name: (names[g.id] || g.name || '').trim() }))
          const r = await api('/api/organize/apply', { groups })
          setMoved(r.moved || 0)
          setStep('done')
          setMsg(`整理完成：移动 ${r.moved || 0} 篇` + (r.failed && r.failed.length ? `，${r.failed.length} 篇失败` : ''))
          if (onDone) onDone(r)
        } catch (e) { setMsg('执行失败：' + e.message) } finally { setBusy(false) }
      }

      const putUnfiled = async () => {
        setBusy(true); setMsg('正在放进「未分类」…')
        try {
          const r = await api('/api/organize/unfiled', {})
          setMoved(r.moved || 0)
          setStep('done')
          setMsg(`已放进「未分类」：${r.moved || 0} 篇`)
          if (onDone) onDone(r)
        } catch (e) { setMsg('执行失败：' + e.message) } finally { setBusy(false) }
      }

      const undo = async () => {
        setBusy(true)
        try {
          const r = await api('/api/organize/undo', {})
          setMsg(`已撤销：搬回 ${r.restored || 0} 篇`)
          setStep('organize')
          if (onDone) onDone(r)
        } catch (e) { setMsg('撤销失败：' + e.message) } finally { setBusy(false) }
      }

      const rows = step === 'plan' && plan ? plan.items : []
      const groupCount = (gid) => rows.filter((it) => (it.group || it.suggest) === gid).length

      return h('div', { className: 'dlh-backdrop dlh-backdrop-center', style: { zIndex: 1200 } },
        h('div', { className: 'dlh-modal', style: { width: 'min(760px, 96vw)', maxHeight: '86vh', display: 'flex', flexDirection: 'column' } },
          h('div', { className: 'dlh-modal-head' },
            h('span', { className: 'dlh-modal-title' }, '建库向导'),
            h('button', { type: 'button', className: 'dlh-x', onClick: discover, title: '关闭' }, '×')),
          h('div', { className: 'dlh-modal-body', style: { overflow: 'auto' } },
            step === 'layout' ? h('div', null,
              h('p', null, brief.hasTopics
                ? `文献库现有 ${(brief.dirs || []).length} 个专题，根目录没有散着的 PDF。结构没有要改的地方。`
                : `这个库还没有专题（${brief.flatCount || 0} 篇都在根目录）。`),
              h('p', { className: 'dlh-hint' }, brief.hasTopics
                ? '要调整单篇归属，在文献列表里右键 → 「移动到别的专题」；要让模型重新给一版方案，可以把文献拖到根目录再回来。'
                : '点「让模型给分类方案」，看完建议再决定要不要移动。'))
              : null,

            step === 'organize' ? h('div', null,
              h('p', null, brief.hasTopics
                ? `已有 ${(brief.dirs || []).length} 个专题；根目录还有 ${brief.flatCount || 0} 篇散着的 PDF。`
                : `这个目录里 ${brief.flatCount || 0} 篇 PDF 都平铺在根目录，没有专题。`),
              h('p', { className: 'dlh-hint' }, '先让模型给一版分类方案（只看标题，5–15 秒），你审一遍再决定要不要移动。'),
              h('div', { className: 'dlh-row', style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: propose }, busy ? '正在生成…' : '让模型给分类方案'),
                h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: putUnfiled }, `全部放进「未分类」（${brief.flatCount || 0} 篇）`),
                h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: discover }, '先不动')))
              : null,

            step === 'plan' && plan ? h('div', null,
              h('p', null, `建议分为 ${(plan.groups || []).length} 组，共 ${plan.items.length} 篇。分组名可以改。`),
              h('table', { className: 'dlh-meta', style: { width: '100%' } },
                h('tbody', null,
                  (plan.groups || []).map((g) => h('tr', { key: g.id },
                    h('td', { style: { width: '46%' } },
                      h('input', {
                        className: 'dlh-input',
                        value: names[g.id] ?? g.name,
                        onChange: (e) => setNames({ ...names, [g.id]: e.target.value }),
                      })),
                    h('td', { style: { width: 70 } }, `${g.count} 篇`),
                    h('td', { className: 'dlh-hint', style: { fontSize: 12 } }, (g.keywords || []).join(', ')))))),
              h('p', { className: 'dlh-hint' }, '举例：' + (plan.items.slice(0, 3).map((it) => `${(names[it.group] || it.suggest)} ← ${String(it.title).slice(0, 26)}`).join('；'))))
              : null,

            step === 'done' ? h('div', null,
              h('p', null, msg || `已移动 ${moved} 篇。`),
              h('p', { className: 'dlh-hint' }, '移动是可逆的：设置 → 元数据卡片 → 「撤销整理」可以搬回原位。'))
              : null,

            msg && step !== 'done' ? h('p', { style: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', fontSize: 12 } }, msg) : null,
          ),
          h('div', { className: 'dlh-modal-foot' },
            step === 'plan' ? h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: propose }, '重新生成') : null,
            step === 'plan' ? h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: applyNow }, busy ? '正在移动…' : '应用并整理') : null,
            step === 'plan' ? h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: discover }, '稍后再说') : null,
            step === 'done' ? h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: undo }, '撤销这次整理') : null,
            step === 'done' ? h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', onClick: finish }, '完成') : null,
            step !== 'plan' && step !== 'done' ? h('button', { type: 'button', className: 'dlh-btn', onClick: discover }, '关闭') : null,
          )))
    }

    function LitHubPage(props) {
      const lib = useLibrary(props.uiWorkspace)
      const { state, refresh, busy } = lib
      const [inboxMode, setInboxMode] = useState(false)
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [chip, setChip] = useState(null)
      const [wizOpen, setWizOpen] = useState(false)
      useEffect(() => {
        if (!state || !state.organize) return
        if (!state.organize.needsInit) return
        let dismissed = false
        try { dismissed = localStorage.getItem('lit-hub.wizDismissed') === '1' } catch { /* ignore */ }
        if (!dismissed) setWizOpen(true)
      }, [state && state.library && state.library.total, state && state.organize && state.organize.flatCount])
      const [focus, setFocus] = useState(null)
      const [q, setQ] = useState('')
      const [search, setSearch] = useState(null)
      const [searching, setSearching] = useState(false)
      const [ft, setFt] = useState(null)
      const [ftLoading, setFtLoading] = useState(false)
      const [ftStatus, setFtStatus] = useState(null)
      const [searchTick, setSearchTick] = useState(0)

      // 全文索引状态（设置卡片与搜索里的进度都用它）
      useEffect(() => {
        if (!state || state.status !== 'ready') return undefined
        let alive = true
        api('/api/fulltext/status').then((st) => { if (alive) setFtStatus(st) }).catch(() => {})
        return () => { alive = false }
      }, [state && state.status, state && state.library && state.library.total])

      useEffect(() => {
        if (!ftStatus || !ftStatus.building) return undefined
        const timer = setInterval(async () => {
          try {
            const st = await api('/api/fulltext/status')
            setFtStatus(st)
            if (st && !st.building) { refresh(); setSearchTick((n) => n + 1) }
          } catch { /* ignore */ }
        }, 1500)
        return () => clearInterval(timer)
      }, [ftStatus && ftStatus.building, refresh])

      const buildFt = useCallback(async () => {
        try {
          const st = await api('/api/fulltext/build', {})
          setFtStatus(st)
        } catch (e) {
          setFtStatus((old) => ({ ...(old || {}), error: String((e && e.message) || e) }))
        }
      }, [])

      // 边打边搜：120ms 防抖；请求回来时若查询已变就丢弃（避免旧结果盖新结果）。
      useEffect(() => {
        const term = q.trim()
        if (!term) { setSearch(null); setSearching(false); setFt(null); setFtLoading(false); return undefined }
        let alive = true
        setSearching(true)
        setFtLoading(true)
        const timer = setTimeout(async () => {
          try {
            const [r, f] = await Promise.all([
              api('/api/search?q=' + encodeURIComponent(term) + '&limit=50'),
              api('/api/search/fulltext?q=' + encodeURIComponent(term) + '&limit=10').catch((e) => ({ built: false, total: 0, items: [], error: String((e && e.message) || e) })),
            ])
            if (alive) { setSearch(r); setFt(f) }
          } catch (e) {
            if (alive) {
              setSearch({ total: 0, items: [], error: String((e && e.message) || e) })
              setFt({ built: false, total: 0, items: [] })
            }
          } finally {
            if (alive) { setSearching(false); setFtLoading(false) }
          }
        }, 120)
        return () => { alive = false; clearTimeout(timer) }
      }, [q, searchTick])

      useEffect(() => {
        const onKey = (e) => {
          if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
            e.preventDefault()
            const el = document.getElementById('dlh-search-input')
            if (el) { el.focus(); if (el.select) el.select() }
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [])

      const [reader, setReader] = useState(() => navBridge.pendingReader || null)
      navBridge.showReader = setReader
      useEffect(() => { navBridge.pendingReader = null }, [])
      const inboxCount = state?.inbox?.length ?? 0
      const drop = useDropzone(async () => { await refresh(); setInboxMode(true) })
      useEffect(() => {
        const onFocus = (e) => { setInboxMode(false); setFocus(e.detail || null) }
        window.addEventListener('lit-hub:focus', onFocus)
        return () => window.removeEventListener('lit-hub:focus', onFocus)
      }, [])

      const ready = state?.status === 'ready'
      const broken = state?.status === 'missing'

      if (reader) {
        return h(ReaderView, { reader, layout: props.layout, sidebarRight: props.sidebarRight, uiWorkspace: props.uiWorkspace, onClose: () => { setReader(null); refresh() } })
      }

      return h('div', { style: S.page, ...(ready ? drop.zone : {}) },
        h('div', { style: S.head },
          h('h1', { style: S.h1 }, '文献库'),
          ready ? h('span', { style: S.meta }, `${state.library.total} 篇 · ${state.library.topics.length} 个专题` + (state.organize && state.organize.flatCount ? ` · 待整理 ${state.organize.flatCount} 篇` : '')) : null,
          ready && state.library.missingMeta ? h('span', { style: { ...S.meta, color: T.warn } }, `缺 meta ${state.library.missingMeta}`) : null,
          ready && state.library.syncStats && enabledIds(state).length ? (() => {
            const stats = state.library.syncStats || {}
            const total = state.library.total
            const chip = (platform, label, n, color, tip) => h('button', {
              type: 'button',
              className: 'dlh-stat',
              title: tip,
              style: { border: '1px solid ' + color, color, borderRadius: 999, padding: '1px 7px', fontSize: 11, background: 'transparent', cursor: 'pointer', font: 'inherit' },
              onClick: (e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setChip({ platform, x: r.left, y: r.bottom + 6 })
              },
            }, h('span', { className: 'dlh-dot', style: { background: color } }), label + ' ' + n + '/' + total)
            return h('span', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
              enabledIds(state).map((id) => {
                const st = stats[id]
                if (!st) return null
                const label = PLATFORM_LABEL[id] || id
                const n = st.present ?? st.ok ?? 0
                const color = st.failed ? T.err : (id === 'ima' ? T.brand : T.ok)
                return chip(id, label, n, color,
                  label + ' 里已有 ' + n + ' 篇 · 待处理 ' + (st.pending || 0) + ' · 跳过 ' + (st.skipped || 0) + ' · 失败 ' + (st.failed || 0))
              }),
            )
          })() : null,
          h('div', { style: { flex: '1 1 auto' } }),
          ready ? h('input', {
            id: 'dlh-search-input',
            className: 'dlh-search',
            type: 'search',
            placeholder: '搜索标题 / 作者 / 编号 / 拼音 / 正文  ⌃K',
            value: q,
            onChange: (e) => setQ(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Escape') setQ('') },
          }) : null,
          ready ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || drop.busyCount > 0, onClick: drop.pickFiles }, drop.busyCount > 0 ? `上传中 ${drop.busyCount}` : '添加文件') : null,
          ready ? h('button', { type: 'button', className: 'dlh-btn', style: inboxCount > 0 ? { ...S.btn, borderColor: T.brand, color: T.brand } : { ...S.btn, color: T.muted }, onClick: () => setInboxMode(!inboxMode) }, `收件箱 ${inboxCount}`) : null,
          ready ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: () => { lib.setBusy(true); refresh().finally(() => lib.setBusy(false)) } }, '重新扫描') : null,
          h('span', { className: 'dlh-dotwrap' },
            h('button', {
              type: 'button',
              className: 'dlh-btn',
              style: S.btn,
              title: (() => { const miss = requiredMissing(state); return miss.length ? '还有必要设置没完成：' + miss.map((x) => x.label).join('、') : '文献库设置' })(),
              onClick: () => setSettingsOpen(true),
            }, '设置'),
            requiredMissing(state).length ? h('span', { className: 'dlh-dot' }) : null,
          ),
        ),
        chip && state ? h(PlatformPanel, {
          platform: chip.platform,
          x: chip.x,
          y: chip.y,
          stats: (state.library.syncStats || {})[chip.platform],
          total: state.library.total,
          onClose: () => setChip(null),
          onChanged: refresh,
        }) : null,
        drop.busyCount > 0 ? h('div', { style: { ...S.meta, padding: '0 0 8px' } }, `正在上传 ${drop.busyCount} 个文件到收件箱…`) : null,
        drop.err ? h('div', { style: { color: T.warn, fontSize: 12, padding: '0 0 8px' } }, drop.err) : null,
        drop.dragging ? h('div', { className: 'dlh-drop' }, '松开即可加入收件箱') : null,
        h('div', { style: S.body },
          ready && inboxMode ? h(InboxPanel, { key: 'inbox-' + inboxCount, lib, onBack: () => setInboxMode(false) })
            : ready && q.trim() ? h(SearchPanel, { query: q.trim(), data: search, loading: searching, ft, ftLoading, ftStatus, onBuildFt: buildFt, onOpen: setReader, onOpenPage: (p) => setReader(p), onClear: () => setQ('') })
            : ready ? h(LibraryTree, { lib, focus, onRead: setReader }) : h('div', { style: { ...S.main, maxWidth: 780 } },
            broken ? h('div', { style: { ...S.card, color: T.err } }, '库目录不存在或无法读取：' + state.libraryRoot) : null,
            h(LibrarySetup, { lib }),
          ),
        ),
        settingsOpen
          ? h(SettingsModal, {
              uiWorkspace: props.uiWorkspace,
              layout: props.layout,
              onWizard: () => { setSettingsOpen(false); setWizOpen(true) },
              onClose: () => setSettingsOpen(false),
            })
          : null,
        state && state.organize && state.organize.flatCount > 0 && !state.organize.needsInit
          ? h('div', { className: 'dlh-flatbar' },
              h('span', null, '根目录还有 ' + state.organize.flatCount + ' 篇 PDF 没归到专题里'),
              h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: () => setWizOpen(true) }, '整理一下'))
          : null,
        wizOpen
          ? h(OnboardingWizard, { state, onClose: () => setWizOpen(false), onDone: () => { setWizOpen(false); refresh() } })
          : null,
      )
    }

    // ── 拖拽 / 选择文件 → 暂存到收件箱 ────────────────────────────────────────
    const ACCEPT = /\.(pdf|docx?|pptx?)$/i

    async function uploadToInbox(fileList) {
      const files = Array.from(fileList || []).filter((f) => ACCEPT.test(f.name))
      const rejected = Array.from(fileList || []).filter((f) => !ACCEPT.test(f.name)).map((f) => f.name)
      return { files, rejected }
    }

    function useDropzone(onFiles) {
      const [dragging, setDragging] = useState(false)
      const [busyCount, setBusyCount] = useState(0)
      const [err, setErr] = useState(null)

      const send = useCallback(async (fileList) => {
        const { files, rejected } = await uploadToInbox(fileList)
        if (rejected.length && !files.length) {
          setErr('只支持 PDF / Word / PPT：' + rejected.join('、'))
          return
        }
        if (!files.length) return
        setErr(rejected.length ? '忽略不支持的文件：' + rejected.join('、') : null)
        const seen = new Set()
        const unique = []
        for (const f of files) {
          const key = f.name + '|' + f.size + '|' + (f.lastModified || 0)
          if (seen.has(key)) continue
          seen.add(key)
          unique.push(f)
        }
        const failures = []
        const duplicates = []
        for (let i = 0; i < unique.length; i += 1) {
          setBusyCount(unique.length - i)
          try {
            const r = await fetch('/lit-hub/api/inbox/upload?name=' + encodeURIComponent(unique[i].name), { method: 'POST', body: unique[i] })
            const body = await r.json().catch(() => ({}))
            if (!r.ok) {
              failures.push(unique[i].name + '：' + (body.error || 'HTTP ' + r.status))
            } else if (body.duplicate) {
              duplicates.push(body)
            }
          } catch (e) {
            failures.push(unique[i].name + '：' + String(e.message || e))
          }
        }
        setBusyCount(0)
        if (failures.length) setErr('上传失败：' + failures.join('；'))
        else if (duplicates.length) {
          const first = duplicates[0]
          const where = first.inLibrary ? '文献库里' : '收件箱里'
          const extra = duplicates.length > 1 ? '（另外 ' + (duplicates.length - 1) + ' 个重复）' : ''
          setErr('这篇已经在' + where + '了：' + first.of + extra)
        }
        await onFiles()
      }, [onFiles])
      const pickFiles = useCallback(() => {
        const input = document.createElement('input')
        input.type = 'file'
        input.multiple = true
        input.accept = '.pdf,.doc,.docx,.ppt,.pptx'
        input.addEventListener('change', () => { send(input.files) })
        input.click()
      }, [send])

      const hasFiles = (e) => !!e && !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')
      const zone = {
        onDragEnter: (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); setDragging(true) },
        onDragOver: (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); if (!dragging) setDragging(true) },
        onDragLeave: (e) => { if (e.currentTarget === e.target) setDragging(false) },
        onDrop: (e) => { e.preventDefault(); e.stopPropagation(); setDragging(false); send(e.dataTransfer && e.dataTransfer.files) },
      }

      useEffect(() => {
        if (typeof window === 'undefined' || !window.addEventListener) return undefined
        const clear = () => setDragging(false)
        const left = (e) => { if (!e.relatedTarget) clear() }
        window.addEventListener('dragend', clear)
        window.addEventListener('drop', clear)
        window.addEventListener('dragleave', left)
        window.addEventListener('blur', clear)
        return () => {
          window.removeEventListener('dragend', clear)
          window.removeEventListener('drop', clear)
          window.removeEventListener('dragleave', left)
          window.removeEventListener('blur', clear)
        }
      }, [])

      return { dragging, busyCount, err, zone, pickFiles, send, setErr }
    }

    // ── 收件箱：松散的 PDF 入库（编号 / 查重 / 分专题 / 写 meta）───────────────
    function InboxPanel({ lib, onBack }) {
      const { state, setState, busy, setBusy, refresh } = lib
      const items = state?.inbox ?? []
      const topics = (state?.library?.topics ?? []).map((t) => t.name)
      const namesKey = items.map((i) => i.name).join('|')
      const [plan, setPlan] = useState({})
      const [edits, setEdits] = useState({})
      const [parsing, setParsing] = useState(false)
      const [results, setResults] = useState(null)
      const [err, setErr] = useState(null)

      useEffect(() => {
        let alive = true
        if (!items.length) {
          setPlan({})
          return () => { alive = false }
        }
        setParsing(true)
        Promise.resolve()
          .then(() => api('/api/inbox/plan', { items: items.map((i) => ({ name: i.name })) }))
          .then((r) => {
            if (!alive) return
            const m = {}
            for (const row of r?.rows ?? []) m[row.name] = row
            setPlan(m)
          })
          .catch((e) => { if (alive) setErr(String(e?.message || e)) })
          .finally(() => { if (alive) setParsing(false) })
        return () => { alive = false }
      }, [namesKey])

      const rowOf = (item) => plan[item.name] || null
      const titleOf = (item) => {
        const e = edits[item.name]
        if (e && e.title !== undefined) return e.title
        return rowOf(item)?.title || item.title || item.name
      }
      const topicOf = (item) => {
        const e = edits[item.name]
        if (e && e.topic) return e.topic
        return rowOf(item)?.topic || item.suggestedTopic || topics[0] || '其他'
      }
      const setEdit = (name, patch) => setEdits({ ...edits, [name]: { ...(edits[name] || {}), ...patch } })

      const metaLine = (item) => {
        const row = rowOf(item)
        const parts = []
        if (row?.authors?.length) parts.push(row.authors.length > 2 ? row.authors.slice(0, 2).join(', ') + ' 等' : row.authors.join(', '))
        if (row?.year) parts.push(row.year)
        if (row?.venue) parts.push(row.venue)
        if (row?.doi) parts.push('DOI ' + row.doi)
        parts.push(fmtBytes(item.size))
        if (row?.parseSource === 'crossref') parts.push('Crossref')
        else if (row?.parseSource === 'pdf-text') parts.push('首页文字')
        else if (row?.parseSource) parts.push('文件名')
        return parts.join(' · ')
      }

      const registerAll = useCallback(async () => {
        if (!items.length) return
        setBusy(true); setErr(null)
        try {
          const rows = items.map((i) => {
            const base = rowOf(i) || {}
            return { ...base, name: i.name, action: base.action === 'skip' ? 'skip' : 'register', title: titleOf(i), topic: topicOf(i) }
          })
          const next = await api('/api/inbox/register', { rows })
          setResults(next.results ?? [])
          setState(next)
        } catch (e) {
          setErr(String(e.message || e))
        } finally { setBusy(false) }
      }, [items, plan, edits, setBusy, setState])

      const ignoreAll = useCallback(async () => {
        if (!items.length) return
        setBusy(true); setErr(null)
        try {
          const next = await api('/api/inbox/ignore', { names: items.map((i) => i.name) })
          setState(next); setResults(null)
        } catch (e) {
          setErr(String(e.message || e))
        } finally { setBusy(false) }
      }, [items, setBusy, setState])

      const deleteOne = useCallback(async (name) => {
        setErr(null)
        try {
          const next = await api('/api/inbox/delete', { names: [name] })
          setState(next)
          setResults(null)
        } catch (e) {
          setErr(String(e.message || e))
        }
      }, [setState])

      if (results) {
        const ok = results.filter((r) => r.action === 'registered').length
        const skip = results.filter((r) => r.action !== 'registered')
        const reg = results.filter((r) => r.action === 'registered')
        const zc = { linked: 0, created: 0, skipped: 0, 'local-only': 0, failed: 0 }
        for (const r of reg) { const a = r.sync?.action; if (a && a in zc) zc[a] += 1 }
        const zline = zc.linked || zc.created || zc['local-only'] || zc.failed
          ? `Zotero：挂上已有 ${zc.linked} · 新建 ${zc.created}${zc['local-only'] ? ` · 未同步 ${zc['local-only']}` : ''}${zc.failed ? ` · 失败 ${zc.failed}` : ''}`
          : (zc.skipped ? 'Zotero：这几篇按规则没有建条目' : '')
        return h('div', { style: S.main },
          h('div', { style: S.card },
            h('div', { style: { fontWeight: 600, marginBottom: 10 } }, `入库完成 · 新增 ${ok} 篇`),
            ok
              ? h('div', { style: { ...S.meta, marginBottom: 10 } },
                  reg.map((r) => `#${r.no} ${r.title}`).join('　'))
              : null,
            zline ? h('div', { style: { ...S.meta, marginBottom: 10, color: T.accent || T.brand } }, zline) : null,
            reg.filter((r) => r.sync?.action === 'local-only' || r.sync?.action === 'failed').length
              ? h('div', { style: { ...S.meta, color: T.warn, marginBottom: 10 } },
                  reg.filter((r) => r.sync?.action === 'local-only').map((r) => `#${r.no} 只在本地 Zotero（未同步到云端）`).join('　'))
              : null,
            skip.length
              ? h('div', null,
                  h('div', { style: { ...S.meta, marginBottom: 6 } }, `跳过 ${skip.length} 篇`),
                  ...skip.map((r, i) => h('div', { key: 'sk' + i, className: 'dlh-inbox-row' },
                    h('div', { style: { minWidth: 0 } },
                      h('div', { style: S.paperTitle }, r.name),
                      h('div', { style: { ...S.meta, color: T.warn } }, r.reason || r.action),
                    ),
                  )),
                )
              : null,
            h('div', { style: { marginTop: 14 } },
              h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, onClick: () => { setResults(null); refresh() } }, '返回文献库'),
            ),
          ),
        )
      }

      const skips = items.filter((i) => rowOf(i)?.action === 'skip').length

      return h('div', { style: S.main },
        h('div', { style: { ...S.card, padding: 0 } },
          h('div', { style: { padding: '14px 18px', borderBottom: `1px solid ${T.border}` } },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10 } },
              onBack ? h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onBack, title: '回到文献库' }, '返回') : null,
              h('div', { style: { fontSize: 14, fontWeight: 600 } }, '收件箱'),
              h('span', { style: S.meta }, parsing ? `${items.length} 篇 · 正在解析…` : `${items.length} 篇待整理`),
              skips ? h('span', { style: { ...S.meta, color: T.warn } }, `${skips} 篇可先跳过`) : null,
              h('div', { style: { flex: '1 1 auto' } }),
              h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || !items.length, onClick: ignoreAll }, '忽略全部'),
              h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, disabled: busy || parsing || !items.length, onClick: registerAll }, busy ? '入库中…' : '全部入库'),
            ),
          ),
          err ? h('div', { style: { padding: '10px 18px', color: T.err } }, err) : null,
          !items.length ? h('div', { style: { padding: '28px 18px', color: T.muted, lineHeight: 1.9 } },
            h('div', { style: { fontWeight: 500, marginBottom: 6 } }, '收件箱是空的'),
            h('div', { style: S.meta }, '把 PDF 拖进这个窗口，或者放进 ' + (state?.libraryRoot ? state.libraryRoot + '\\收件箱' : '<库根>\\收件箱') + '。'),
          ) : null,
          ...items.map((item) => {
            const row = rowOf(item)
            const skipped = row?.action === 'skip'
            return h('div', { key: item.name, className: 'dlh-inbox-row' },
              h('div', { style: { minWidth: 0, flex: '1 1 auto' } },
                h('input', {
                  className: 'dlh-input',
                  value: titleOf(item),
                  disabled: busy || skipped,
                  placeholder: '正在解析标题…',
                  onChange: (e) => setEdit(item.name, { title: e.target.value }),
                }),
                h('div', { style: { ...S.meta, color: skipped ? T.warn : undefined } }, skipped ? row.reason : metaLine(item)),
                !skipped && row?.no
                  ? h('div', { style: { ...S.meta, color: T.muted } }, '将归档为 #' + row.no + ' · ' + topicOf(item) + ' / ' + row.no + '-' + String(titleOf(item)).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) + '.pdf')
                  : null,
              ),
              h('select', {
                className: 'dlh-select',
                value: topicOf(item),
                disabled: busy || skipped,
                onChange: (e) => setEdit(item.name, { topic: e.target.value }),
              }, ...topics.map((t) => h('option', { key: t, value: t }, t))),
              h('button', {
                type: 'button',
                className: 'dlh-btn',
                style: { ...S.btn, padding: '3px 9px', color: T.muted },
                disabled: busy,
                title: '移到 .hub/trash，可恢复',
                onClick: () => deleteOne(item.name),
              }, '删除'),
            )
          }),
        ),
      )
    }
    // ── 设置页：分类映射（大类 / 专题 / 自动分类关键词）─────────────────────────
    function TaxonomySettings({ state, onSaved }) {
      const [cfg, setCfg] = useState(state?.library?.taxonomyConfig ?? null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [savedAt, setSavedAt] = useState(0)
      const [renaming, setRenaming] = useState(null)
      const [renameTo, setRenameTo] = useState('')
      const [suggestMsg, setSuggestMsg] = useState(null)

      useEffect(() => {
        if (state?.library?.taxonomyConfig) setCfg(state.library.taxonomyConfig)
      }, [state])

      if (!cfg) return h('div', { style: S.card }, h('div', { style: { fontWeight: 600 } }, '分类映射'), h('div', { style: S.empty }, '库为空'))

      const allTopicsEarly = (cfg.categories || []).flatMap((cat) => cat.topics || []);
      const noKeywords = allTopicsEarly.filter((t) => !(cfg.topicKeywords && cfg.topicKeywords[t] && cfg.topicKeywords[t].length))
      const counts = {}
      for (const t of (state?.library?.topics ?? [])) counts[t.name] = t.count

      const setEnabled = (on) => setCfg((c) => ({ ...c, enabled: on }))
      const patchCat = (i, patch) => setCfg((c) => ({ ...c, categories: c.categories.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
      const addCat = () => setCfg((c) => ({ ...c, categories: [...c.categories, { name: '新大类', topics: [] }] }))
      const delCat = (i) => setCfg((c) => (c.categories.length <= 1 ? c : { ...c, categories: c.categories.filter((_, j) => j !== i) }))
      const moveTopic = (topic, toCat) => setCfg((c) => {
        const categories = c.categories.map((cat) => ({ ...cat, topics: cat.topics.filter((t) => t !== topic) }))
        const target = categories.find((cat) => cat.name === toCat)
        if (target) target.topics = [...target.topics, topic]
        return { ...c, categories }
      })
      const setKeywords = (topic, raw) => setCfg((c) => ({
        ...c,
        topicKeywords: { ...c.topicKeywords, [topic]: raw.split(/[,，;；\n]/).map((w) => w.trim()).filter(Boolean) },
      }))

      const fillFromTitles = useCallback(async () => {
        setBusy(true); setSuggestMsg(null)
        try {
          const r = await api('/api/taxonomy/suggest', {})
          const sug = (r && r.suggestions) || {}
          let added = 0
          setCfg((c) => {
            const next = { ...c, topicKeywords: { ...(c.topicKeywords || {}) } }
            for (const [topic, words] of Object.entries(sug)) {
              if (!Array.isArray(words) || !words.length) continue
              const cur = Array.isArray(next.topicKeywords[topic]) ? next.topicKeywords[topic].slice() : []
              for (const w of words) {
                if (cur.length >= 16) break
                if (cur.some((x) => String(x).toLowerCase() === w)) continue
                cur.push(w); added += 1
              }
              next.topicKeywords[topic] = cur
            }
            return next
          })
          setSuggestMsg(added ? `按标题补了 ${added} 个候选词，点「保存」生效` : '标题里没找到可用的新词')
        } catch (e) {
          setSuggestMsg(String((e && e.message) || e))
        } finally { setBusy(false) }
      }, [])

      const save = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const next = await api('/api/taxonomy', {
            enabled: cfg.enabled !== false,
            categories: cfg.categories,
            topicKeywords: cfg.topicKeywords,
          })
          setCfg(next.library?.taxonomyConfig ?? cfg)
          setSavedAt(Date.now())
          onSaved?.()
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [cfg])

      const doRename = useCallback(async () => {
        if (!renaming) return
        setBusy(true); setMsg(null)
        try {
          const next = await api('/api/topic/rename', { from: renaming, to: renameTo })
          setCfg(next.library?.taxonomyConfig ?? cfg)
          setRenaming(null); setRenameTo('')
          setSavedAt(Date.now())
          onSaved?.()
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [renaming, renameTo, cfg])

      const allTopics = cfg.categories.flatMap((c) => c.topics)

      return h('div', { style: S.card },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 } },
          h('div', { style: { fontWeight: 600 } }, '分类映射'),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.sub, marginLeft: 'auto' } },
            h('input', { type: 'checkbox', checked: cfg.enabled !== false, onChange: (e) => setEnabled(e.target.checked) }),
            '启用大类分组',
          ),
        ),
        h('div', { style: { ...S.meta, marginBottom: 10 } },
          cfg.enabled === false
            ? '已关闭：面板里所有文献放在同一组显示，磁盘上仍是专题目录。'
            : '分类只影响展示，磁盘上仍是专题目录。新建文献按关键词自动判专题。',
        ),
        cfg.categories.map((cat, ci) => h('div', { key: 'cat-' + (cat.name || ci), style: { borderTop: '1px solid ' + (T && T.border ? T.border : 'rgba(0,0,0,.06)'), paddingTop: 8, marginTop: 6 } },
          h('div', { style: { ...S.row, padding: '2px 0' } },
            h('span', { style: { ...S.meta, width: 34 } }, '大类'),
            h('input', {
              className: 'dlh-input',
              style: { ...S.input, flex: '1 1 auto', fontWeight: 600 },
              value: cat.name,
              onChange: (e) => patchCat(ci, { name: e.target.value }),
            }),
            h('span', { style: { ...S.meta, width: 64, textAlign: 'right' } }, `${cat.topics.length} 个专题`),
            h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, marginLeft: 6 }, disabled: cfg.categories.length <= 1, onClick: () => delCat(ci) }, '删除'),
          ),
          cat.topics.length === 0 ? h('div', { style: { ...S.meta, padding: '4px 0 4px 34px' } }, '还没有专题，把下面的专题改到这一组') : null,
          cat.topics.map((topic) => h('div', { key: 'topic-' + topic, style: { padding: '4px 0 4px 34px' } },
            h('div', { style: { ...S.row, padding: '2px 0' } },
              h('span', { style: { flex: '1 1 auto', fontSize: 13 } }, topic),
              h('span', { style: { ...S.meta, width: 52, textAlign: 'right' } }, `${counts[topic] ?? 0} 篇`),
              h('select', {
                style: { ...S.input, flex: '0 0 120px', padding: '4px 6px' },
                value: cat.name,
                onChange: (e) => moveTopic(topic, e.target.value),
              }, cfg.categories.map((c) => h('option', { key: 'o-' + c.name, value: c.name }, c.name))),
              h('button', {
                type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, marginLeft: 6 },
                onClick: () => { setRenaming(renaming === topic ? null : topic); setRenameTo(topic) },
              }, '改名'),
            ),
            renaming === topic ? h('div', { style: { ...S.row, padding: '2px 0 2px 0' } },
              h('input', { className: 'dlh-input', style: { ...S.input, flex: '1 1 auto' }, value: renameTo, onChange: (e) => setRenameTo(e.target.value) }),
              h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnPrimary, marginLeft: 6 }, disabled: busy || !renameTo.trim() || renameTo === topic, onClick: doRename }, '确定'),
            ) : null,
            h('div', { style: { ...S.row, padding: '2px 0' } },
              h('span', { style: { ...S.meta, width: 34 } }, '关键词'),
              h('input', {
                className: 'dlh-input',
                style: { ...S.input, flex: '1 1 auto', fontSize: 12 },
                value: (cfg.topicKeywords?.[topic] ?? []).join(', '),
                placeholder: '用逗号分隔，自动判专题时命中即归到这里',
                onChange: (e) => setKeywords(topic, e.target.value),
              }),
            ),
          )),
        )),
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, onClick: addCat }, '新建大类'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: fillFromTitles, title: '从每个专题的标题里统计高频词，填进关键词框，保存后生效' }, '从标题提取关键词'),
          noKeywords.length ? h('span', { style: { color: T.muted, fontSize: 12 } }, `还有 ${noKeywords.length} 个专题没有关键词，新入库的文献会落到「其他」`) : null,
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, disabled: busy, onClick: save, }, busy ? '…' : '保存'),
          savedAt && Date.now() - savedAt < 4000 ? h('span', { style: { color: T.ok, fontSize: 12 } }, '已保存') : null,
          suggestMsg ? h('span', { style: { color: T.muted, fontSize: 12 } }, suggestMsg) : null,
          msg ? h('span', { style: { color: T.err, fontSize: 12 } }, msg.text) : null,
        ),
        h('div', { style: { ...S.meta, marginTop: 8 } }, `当前 ${allTopics.length} 个专题`),
      )
    }

    // ── 设置页：库目录 + 分类映射 ─────────────────────────────────────────────
    // ── 同步目标：先选工具，再配参数 ───────────────────────────────────────────
    // IMA 是"知识库管理"里的一种，Zotero 是"文献管理工具"里的一种；现在各只有一个实现，
    // 但下拉框已经按这个口径摆好，以后加 EndNote / Obsidian 这类只是往 options 里加一项。
    function ObsidianSettings({ state, onSaved }) {
      const info = (state && state.obsidian) || {}
      const saved = info.settings || {}
      const [vaultPath, setVaultPath] = useState(saved.vaultPath || '')
      const [noteDir, setNoteDir] = useState(saved.noteDir || '文献笔记')
      const [copyPdf, setCopyPdf] = useState(saved.copyPdf === true)
      const [includeText, setIncludeText] = useState(saved.includeText === true)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [report, setReport] = useState('')

      const vaults = info.vaults || []
      const ready = Boolean(info.ready)
      const status = ready
        ? '已连接 · ' + ((info.vault && info.vault.name) || vaultPath) + (info.installed ? '' : ' · 没检测到 Obsidian 程序，深链会失败')
        : info.installed ? '还没选择 vault' : '没检测到 Obsidian；笔记仍会写盘，深链不可用'

      const save = useCallback(async () => {
        setBusy(true); setMsg(''); setReport('')
        try {
          const r = await api('/api/settings/obsidian', { vaultPath, noteDir, copyPdf, includeText })
          setMsg('已保存')
          if (onSaved) await onSaved(r)
        } catch (e) {
          setMsg(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }, [vaultPath, noteDir, copyPdf, includeText, onSaved])

      const rebuild = useCallback(async () => {
        setBusy(true); setReport('正在重建…（首次会顺带抽正文，慢一些）')
        try {
          const r = await api('/api/obsidian/rebuild', {})
          setReport('新写 ' + (r.published || 0) + ' 篇，更新 ' + (r.updated || 0) + ' 篇' + (r.failedCount ? '，失败 ' + r.failedCount + ' 篇' : ''))
          if (onSaved) await onSaved(r)
        } catch (e) {
          setReport(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }, [onSaved])

      const test = useCallback(async () => {
        const topics = (state && state.library && state.library.topics) || []
        const t = topics.filter((x) => x.papers && x.papers.length)[0]
        if (!t) { setReport('库里还没有文献'); return }
        const p = t.papers[0]
        setBusy(true); setReport('')
        try {
          const r = await api('/api/obsidian/open', { topic: t.name, name: p.name || (p.stem + '.pdf') })
          setReport(r.opened ? '已调用 Obsidian 打开' : '深链生成好了，但系统没接住：' + (r.error || ''))
        } catch (e) {
          setReport(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }, [state])

      return h('div', { style: S.card },
        h('div', { style: { ...S.cardHead, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          'Obsidian',
          h('span', { style: { ...S.paperMeta, fontWeight: 400 } }, status),
        ),
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, 'vault'),
          h('input', {
            className: 'dlh-input',
            style: { flex: 1 },
            value: vaultPath,
            placeholder: '例如 D:\\Notes\\Vault',
            onChange: (e) => setVaultPath(e.target.value),
          }),
        ),
        vaults.length
          ? h('div', { style: { ...S.paperMeta, marginBottom: 4 } },
              '检测到：',
              vaults.map((v) => h('button', {
                key: v.path,
                className: 'dlh-btn',
                style: { marginLeft: 6 },
                title: v.path,
                onClick: () => setVaultPath(v.path),
              }, v.name)),
            )
          : null,
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, '笔记目录'),
          h('input', { className: 'dlh-input', style: { flex: 1 }, value: noteDir, onChange: (e) => setNoteDir(e.target.value) }),
        ),
        h('label', { style: { ...S.fieldRow, cursor: 'pointer' } },
          h('input', { type: 'checkbox', checked: copyPdf, onChange: (e) => setCopyPdf(e.target.checked) }),
          h('span', null, '同时把 PDF 复制进 vault 的附件目录'),
        ),
        h('label', { style: { ...S.fieldRow, cursor: 'pointer' } },
          h('input', { type: 'checkbox', checked: includeText, onChange: (e) => setIncludeText(e.target.checked) }),
          h('span', null, '把正文也写进笔记（体积大、重建慢；摘要一直会写）'),
        ),
        h('div', { style: S.actions },
          h('button', { className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: save }, '保存'),
          h('button', { className: 'dlh-btn', disabled: busy || !ready, onClick: rebuild }, busy ? '重建中…' : '重建全部笔记'),
          h('button', { className: 'dlh-btn', disabled: busy || !ready, onClick: test }, '测试打开一篇'),
        ),
        msg ? h('div', { style: S.paperMeta }, msg) : null,
        report ? h('div', { style: S.paperMeta }, report) : null,
      )
    }

    function LocalIndexPanel() {
      const [st, setSt] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const load = useCallback(async () => {
        try { setSt(await api('/api/fulltext/status')) } catch (e) { setMsg({ ok: false, text: String((e && e.message) || e) }) }
      }, [])
      useEffect(() => { load() }, [load])
      useEffect(() => {
        const busyNow = !!(st && (st.building || (st.glossaryJob && st.glossaryJob.running)))
        if (!busyNow) return undefined
        const t = setInterval(load, 1500)
        return () => clearInterval(t)
      }, [st && st.building, st && st.glossaryJob && st.glossaryJob.running, load])
      const build = useCallback(async (force) => {
        setBusy(true)
        setMsg(null)
        try {
          const r = await api('/api/fulltext/build', { force: !!force })
          setSt(r)
          setMsg({ ok: true, text: '已开始，后台运行中…' })
        } catch (e) {
          setMsg({ ok: false, text: String((e && e.message) || e) })
        } finally { setBusy(false) }
      }, [])
      const num = (n) => Number(n || 0).toLocaleString('en-US')
      const pct = st && st.total ? Math.min(100, Math.round(100 * (st.done || 0) / st.total)) : 0
      const failed = st && st.failedCount ? ` · ${st.failedCount} 篇无文字层` : ''
      const gl = st && st.glossary
      const glJob = st && st.glossaryJob
      const glBusy = !!(glJob && glJob.running)
      const glStatus = !gl
        ? ''
        : glJob && glJob.running
          ? '自动词表生成中…'
          : gl.built
            ? `自动词表 ${gl.auto} 组 / ${gl.terms} 个词${gl.pending ? ` · ${gl.pending} 篇待更新` : ''}`
            : '自动词表还没生成'
      const rebuildGlossary = useCallback(async () => {
        setBusy(true)
        setMsg(null)
        try {
          await api('/api/glossary/build', { force: true })
          setMsg({ ok: true, text: '已开始重新生成词表…' })
          load()
        } catch (e) {
          setMsg({ ok: false, text: String((e && e.message) || e) })
        } finally { setBusy(false) }
      }, [load])
      const status = !st
        ? '读取中…'
        : st.building
          ? `正在建立全文索引 ${st.done || 0}/${st.total || 0}…`
          : st.built
            ? `已索引 ${st.docs}/${st.total || st.docs} 篇 · ${num(st.chars)} 字符${failed}`
            : '还没有建立全文索引'
      return h('div', { style: { marginTop: 6, marginLeft: 102, fontSize: 12, color: T.muted } },
        h('div', null, status),
        st && st.building
          ? h('div', { style: { height: 4, background: T.border, borderRadius: 2, overflow: 'hidden', margin: '5px 0', maxWidth: 360 } },
              h('div', { style: { height: '100%', width: pct + '%', background: T.brand } }))
          : null,
        glStatus ? h('div', { style: { marginTop: 4, color: glJob && glJob.error ? T.err : T.muted } },
          glStatus + (glJob && glJob.error ? '（' + glJob.error + '）' : ''),
        ) : null,
        h('div', { style: { display: 'flex', gap: 6, marginTop: 5, flexWrap: 'wrap' } },
          h('button', {
            type: 'button',
            className: 'dlh-btn',
            style: S.btnQuiet,
            disabled: busy || !!(st && st.building),
            onClick: () => build(!!(st && st.built)),
          }, (st && st.building) ? '建立中…' : ((st && st.built) ? '重建索引' : '建立全文索引')),
          st && st.glossary && gl
            ? h('button', {
                type: 'button',
                className: 'dlh-btn',
                style: S.btnQuiet,
                disabled: busy || glBusy || !!(st && st.building),
                onClick: () => rebuildGlossary(),
              }, glBusy ? '生成中…' : '重新生成词表')
            : null,
        ),
        msg ? h('div', { style: { color: msg.ok ? T.ok : T.err, marginTop: 4 } }, msg.text) : null,
        h('div', { style: { marginTop: 4, lineHeight: 1.5 } }, '首次建立会逐篇抽取 PDF 文字层（扫描件会跳过）；之后新增文献自动增量更新。'),
      )
    }

    function DiscoverCard({ onSaved }) {
      const [data, setData] = useState(null)
      const [busy, setBusy] = useState(false)
      const [connecting, setConnecting] = useState('')
      const [msg, setMsg] = useState(null)
      const load = useCallback(async () => {
        setBusy(true)
        try {
          setData(await api('/api/discover'))
        } catch (e) {
          setMsg({ ok: false, text: String((e && e.message) || e) })
        } finally { setBusy(false) }
      }, [])
      useEffect(() => { load() }, [load])
      const connect = async (src) => {
        setConnecting(src.id)
        setMsg(null)
        try {
          const r = await api('/api/discover/embed', { id: src.id })
          setMsg({ ok: true, text: `已把 ${src.name} 设为语义检索端点（${r.model}）` })
          await load()
          if (onSaved) await onSaved()
        } catch (e) {
          setMsg({ ok: false, text: String((e && e.message) || e) })
        } finally { setConnecting('') }
      }
      const sources = (data && data.sources) || []
      const embed = data && data.embed
      const color = (s) => (s.connected || s.detected ? T.ok : T.muted)
      return h('div', { style: S.card },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', { style: { fontWeight: 600 } }, '发现本机知识库'),
          h('button', {
            type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy,
            onClick: load,
          }, busy ? '探测中…' : '重新发现'),
        ),
        h('div', { style: { ...S.paperMeta, marginTop: 4 } }, '只读探测本机的 Obsidian、Zotero、IMA，以及 Ollama / LM Studio 嵌入服务；发现后可一键接入。'),
        data
          ? h('div', { style: { marginTop: 8 } },
              sources.map((s) => h('div', { key: s.id, style: { display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0' } },
                h('span', { style: { width: 82, fontWeight: 600 } }, s.name),
                h('span', { style: { flex: 1, fontSize: 12, color: color(s) } }, s.detail || ''),
                s.group === 'embedding' && s.detected && s.connectable
                  ? h('button', {
                      type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy || !!connecting,
                      onClick: () => connect(s),
                    }, connecting === s.id ? '接入中…' : '设为语义检索')
                  : null,
              )),
              embed
                ? h('div', { style: { marginTop: 6, fontSize: 12, color: T.muted } }, `当前语义检索端点：${embed.endpoint} · ${embed.model || '未指定模型'}`)
                : h('div', { style: { marginTop: 6, fontSize: 12, color: T.muted } }, '当前没有配置语义检索端点'),
            )
          : h('div', { style: { marginTop: 8, fontSize: 12, color: T.muted } }, busy ? '正在探测本机工具…' : ''),
        msg ? h('div', { style: { color: msg.ok ? T.ok : T.err, fontSize: 12, marginTop: 6 } }, msg.text) : null,
      )
    }

    function ToolsSettings({ state, onSaved, onJump, categories }) {
      const ids = enabledIds(state)
      const st = (state && state.platformState) || { referenceType: 'none', knowledge: {}, index: true }
      const refKinds = platformsOfGroup(state, 'reference')
      const kbKinds = platformsOfGroup(state, 'knowledge')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [pendingRef, setPendingRef] = useState(null)
      const cite = (state && state.cite) || {}

      const save = async (body) => {
        setBusy(true)
        setMsg(null)
        try {
          const r = await api('/api/platforms', body)
          if (r && r.platforms) {
            if (hubBus.state) publishHubState({ ...hubBus.state, platforms: r.platforms, platformState: r.platformState })
            if (onSaved) await onSaved()
          }
        } catch (e) {
          setMsg(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      const refValue = st.referenceType || 'none'
      const requestRef = (next) => {
        if (refValue === 'bibtex' && next !== 'bibtex' && cite.hasBib) {
          setPendingRef(next)
          return
        }
        save({ reference: next })
      }

      const refCard = (id) => {
        if (id === 'bibtex') {
          return h(CiteExport, { state, onDone: onSaved, active: true })
        }
        if (id === 'zotero') {
          return h(ZoteroSettings, {
            onSynced: onSaved,
            pendingCount: state && state.zoteroPending,
            autoInfo: state && state.zoteroAuto,
            onJump,
          })
        }
        if (id === 'endnote') {
          return h(EndNoteSettings, { onSaved })
        }
        const kind = refKinds.filter((k) => k.id === id)[0]
        return h('div', { key: id, style: S.card },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, (kind && kind.label) || id),
          h('div', { style: S.paperMeta }, '还没接上。接上后这里能直接维护 .bib 文件，或者生成 RIS 给 EndNote 导入。'),
        )
      }

      return h('div', null,
        h('div', { style: S.card },
          h('div', { style: { fontWeight: 600, marginBottom: 2 } }, '同步目标'),
          h('div', { style: { ...S.paperMeta, marginBottom: 6 } }, '引用库选一个，知识库可以多选；不选也能用，只是不同步。'),
          h('div', { style: { ...S.row, marginTop: 8 } },
            h('div', { style: { width: 96, color: T.muted, fontSize: 12 } }, '文献管理工具'),
            h('select', {
              className: 'dlh-select',
              style: { minWidth: 180 },
              value: refValue,
              disabled: busy,
              onChange: (e) => requestRef(e.target.value),
            }, [h('option', { key: 'none', value: 'none' }, '不使用')].concat(
              refKinds.map((k) => h('option', { key: k.id, value: k.id }, k.label + (k.ready ? '' : '（待实现）'))),
            )),
          ),
          h('div', { style: { ...S.row, marginTop: 10, alignItems: 'flex-start' } },
            h('div', { style: { width: 96, color: T.muted, fontSize: 12, paddingTop: 2 } }, '知识库'),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
              kbKinds.map((k) => h('label', { key: k.id, style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 } },
                h('input', {
                  type: 'checkbox',
                  checked: !!st.knowledge?.[k.id],
                  disabled: busy || !k.ready,
                  onChange: (e) => save({ knowledge: { [k.id]: e.target.checked } }),
                }),
                k.label + (k.ready ? '' : '（待实现）'),
              )),
              !kbKinds.length ? h('div', { style: S.paperMeta }, '没有可用的知识库') : null,
            ),
          ),
          h('div', { style: { ...S.row, marginTop: 10 } },
            h('div', { style: { width: 96, color: T.muted, fontSize: 12 } }, '本地索引'),
            h('label', { style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 } },
              h('input', {
                type: 'checkbox',
                checked: st.index !== false,
                disabled: busy,
                onChange: (e) => save({ index: e.target.checked }),
              }),
              '给整库建全文索引，可跨库搜正文；不用配凭证',
            ),
          ),
          st.index !== false ? h(LocalIndexPanel, null) : null,
          msg ? h('div', { style: { color: T.err, fontSize: 12, marginTop: 8 } }, msg) : null,
        ),
        refValue !== 'none' ? refCard(refValue) : null,
        refValue !== 'bibtex' ? h(CiteExport, { state, onDone: onSaved, compact: true }) : null,
        st.knowledge?.ima ? h(ImaSettings, { categories, onSynced: onSaved }) : null,
        pendingRef
          ? h('div', {
            className: 'dlh-backdrop dlh-backdrop-center',
            onClick: () => setPendingRef(null),
          },
            h('div', {
              className: 'dlh-modal dlh-modal-sm',
              role: 'dialog',
              onClick: (e) => e.stopPropagation(),
            },
              h('div', { className: 'dlh-modal-head' },
                h('div', { className: 'dlh-modal-title' }, '切换引用库'),
                h('button', { className: 'dlh-x', onClick: () => setPendingRef(null), title: '关闭' }, '×'),
              ),
              h('div', { className: 'dlh-modal-body' },
                h('p', null, '即将把引用库切到 ', h('b', null, pendingRef === 'none' ? '不使用' : (refKinds.filter((k) => k.id === pendingRef)[0] || {}).label || pendingRef), '。之前生成的 ', h('b', null, 'library.bib'), ' 和 ', h('b', null, 'library.ris'), ' 还在库里，你想怎么处理？'),
                h('p', null, '保留：文件留着，不再自动更新；LaTeX 里已经引用的键可以继续用。'),
                h('p', null, '删除：两份文件移到 .hub/trash，之后随时能恢复。'),
              ),
              h('div', { className: 'dlh-modal-foot' },
                h('button', { className: 'dlh-btn', disabled: busy, onClick: () => setPendingRef(null) }, '取消'),
                h('button', {
                  className: 'dlh-btn dlh-btn-danger',
                  disabled: busy,
                  onClick: async () => {
                    const next = pendingRef
                    setPendingRef(null)
                    try { await api('/api/cite/remove', {}) } catch (e) { setMsg(String((e && e.message) || e)) }
                    await save({ reference: next })
                  },
                }, '删除文件并切换'),
                h('button', {
                  className: 'dlh-btn dlh-btn-primary',
                  disabled: busy,
                  onClick: async () => { const next = pendingRef; setPendingRef(null); await save({ reference: next }) },
                }, '保留文件并切换'),
              ),
            ),
          )
          : null,
        st.knowledge?.obsidian
          ? h(ObsidianSettings, { key: 'obsidian', state, onSaved })
          : null,
        h(DiscoverCard, { onSaved }),
      )
    }

    function LitHubSettings(props) {
      const lib = useLibrary(props.uiWorkspace)
      const { state, setState, busy, setBusy, msg, setMsg, refresh, pick } = lib
      const forget = useCallback(async () => {
        setBusy(true)
        try {
          const next = await api('/api/forget', {})
          setState(next)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [setBusy, setMsg, setState])

      return h('div', null,
        state?.status !== 'ready' ? h(LibrarySetup, { lib }) : h('div', null,
          h('div', { style: S.card },
            h('div', { style: { fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 } }, '本地文献库', h(ReqBadge, { n: state && state.status === 'ready' ? 0 : 1, title: '还没有选好文献库目录' })),
            reportRow(h('span', null, '库目录', h(ReqStar)), state.libraryRoot),
            reportRow('统计', `${state.library.total} 篇 / ${state.library.topics.length} 个专题 / 缺 meta ${state.library.missingMeta}`),
            state.library.orphanMetas
              ? h('div', { style: { display: 'flex', gap: 12, padding: '3px 0', fontSize: 12, alignItems: 'center' } },
                  h('span', { style: { width: 90, color: T.muted, flex: '0 0 auto' } }, '孤立 meta'),
                  h('span', { style: { flex: '1 1 auto' } }, `${state.library.orphanMetas} 个（PDF 已不在，只剩 meta）`),
                  h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 8px', fontSize: 12 }, disabled: busy, onClick: async () => {
                    setBusy(true)
                    try {
                      const r = await api('/api/library/clean-orphans', {})
                      setMsg({ ok: true, text: `已清理 ${r.moved || 0} 个孤立 meta（移进回收站）` })
                      setState(r)
                    } catch (e) { setMsg({ ok: false, text: String((e && e.message) || e) }) } finally { setBusy(false) }
                  } }, '清理'),
                )
              : null,
            state.library.missingMeta
              ? h('div', { style: { display: 'flex', gap: 12, padding: '3px 0', fontSize: 12, alignItems: 'center' } },
                  h('span', { style: { width: 90, color: T.muted, flex: '0 0 auto' } }, '缺元数据'),
                  h('span', { style: { flex: '1 1 auto' } }, state.library.missingMeta + ' 篇有 PDF 但还没 meta'),
                  h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 8px', fontSize: 12 }, disabled: busy, onClick: async () => {
                    setBusy(true)
                    try {
                      const r = await api('/api/library/backfill-metas', {})
                      setMsg({ ok: true, text: '已补建 ' + (r.filled || 0) + ' 篇的元数据' })
                      setState(r)
                    } catch (e) { setMsg({ ok: false, text: String((e && e.message) || e) }) } finally { setBusy(false) }
                  } }, '补建'),
                )
              : null,
            reportRow('配置文件', state.configPath ?? ''),
            reportRow('插件版本', VERSION),
            h('div', { style: { ...S.row, marginTop: 10 } },
              h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: async () => {
                const dir = await pick()
                if (dir) { setBusy(true); try { setState(await api('/api/adopt', { path: dir, force: true })) } catch (e) { setMsg({ ok: false, text: String(e.message || e) }) } finally { setBusy(false) } }
              } }, '更换目录…'),
              h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: forget }, '取消纳入'),
              h('button', { type: 'button', className: 'dlh-btn', style: S.btn, onClick: () => { try { localStorage.removeItem('lit-hub.wizDismissed') } catch { /* ignore */ } if (props.onWizard) props.onWizard() } }, '建库向导'),
              msg ? h('span', { style: { color: msg.ok ? T.ok : T.err, fontSize: 12 } }, msg.text) : null,
            ),
          ),
          h(ToolsSettings, {
            state,
            onSaved: refresh,
            onJump: (item) => {
              window.dispatchEvent(new CustomEvent('lit-hub:focus', { detail: item }))
              if (props.layout && props.layout.selectPanel) props.layout.selectPanel(PANEL_ID)
            },
            categories: state && state.taxonomyConfig && state.taxonomyConfig.categories
              ? state.taxonomyConfig.categories.map((c) => c.name)
              : null,
          }),
          h(MetaBackfill, { state, onDone: refresh }),
          h(StorageCard, null),
          h(ReaderSettings, { layout: props.layout }),
          h(TaxonomySettings, { state, onSaved: refresh }),
        ),
      )
    }

    // ── 引用库：BibTeX / RIS ──────────────────────────────────────────────────
    function CiteExport({ state, onDone, active, compact }) {
      const [info, setInfo] = useState(null)
      const [msg, setMsg] = useState('')
      const [busy, setBusy] = useState(false)
      const load = useCallback(async () => {
        try { setInfo(await api('/api/cite/preview?limit=3')) } catch (e) { setMsg(String((e && e.message) || e)) }
      }, [])
      useEffect(() => { load() }, [load])
      const build = async () => {
        setBusy(true)
        setMsg('')
        try {
          const r = await api('/api/cite/build', {})
          setMsg('已生成 ' + r.total + ' 条：library.bib · library.ris')
          await load()
          if (onDone) onDone()
        } catch (e) {
          setMsg('生成失败：' + String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }
      const total = (info && info.total) || 0
      const noAuthor = (info && info.withoutAuthors) || 0
      return h('div', { style: S.card },
        h('div', { style: S.cardHead }, active ? '引用库（自动维护）' : '引用文件（导出）'),
        h('div', { style: S.hint }, active
          ? '它是你选的引用库：库里新增、改名、补元数据后会自动重写这两份文件；也可以手动点「生成」。'
          : '导出 library.bib 和 library.ris 到库根目录。BibTeX 给 LaTeX / Zotero 用，RIS 给 EndNote 导入用。'),
        compact ? null : h('div', { style: S.rows },
          reportRow('条目', total + ' 篇'),
          reportRow('没有作者', noAuthor ? noAuthor + ' 篇（引用键里用 lit）' : '无'),
          reportRow('文件位置', 'library.bib · library.ris'),
        ),
        msg ? h('div', { style: S.hint }, msg) : null,
        h('div', { style: S.actions },
          h('button', { className: 'dlh-btn', onClick: build, disabled: busy }, busy ? '生成中…' : '生成引用库'),
          h('a', { className: 'dlh-btn', href: '/lit-hub/api/cite/download?format=bibtex' }, '下载 .bib'),
          h('a', { className: 'dlh-btn', href: '/lit-hub/api/cite/download?format=ris' }, '下载 .ris'),
        ),
        !compact && info && info.preview
          ? h('details', null,
            h('summary', { style: S.hint }, '看前 3 条'),
            h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: 12, lineHeight: 1.5, margin: '8px 0 0', maxHeight: 220, overflow: 'auto' } }, info.preview),
          )
          : null,
      )
    }

    // ── EndNote 简单接口（按 skill 默认安全路线：RIS 导入 + XML 导出读取）────────
    function EndNoteSettings({ onSaved }) {
      const [status, setStatus] = useState(null)
      const [libraryPath, setLibraryPath] = useState('')
      const [xmlPath, setXmlPath] = useState('')
      const [msg, setMsg] = useState('')
      const [busy, setBusy] = useState(false)
      const [q, setQ] = useState('')
      const [results, setResults] = useState(null)

      const load = useCallback(async () => {
        try {
          const r = await api('/api/settings/endnote')
          setStatus(r.status || null)
          const s = (r.status && r.status.settings) || {}
          setLibraryPath(s.libraryPath || '')
          setXmlPath(s.xmlPath || '')
        } catch (e) { setMsg(String((e && e.message) || e)) }
      }, [])
      useEffect(() => { load() }, [load])

      const save = useCallback(async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/settings/endnote', { libraryPath, xmlPath })
          setStatus(r.status || null)
          setMsg('已保存')
          if (onSaved) await onSaved(r)
        } catch (e) { setMsg(String((e && e.message) || e)) }
        finally { setBusy(false) }
      }, [libraryPath, xmlPath, onSaved])

      const exportRis = useCallback(async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/endnote/export-ris', {})
          setStatus(r.status || null)
          setMsg('已生成 ' + (r.count || 0) + ' 条 → ' + r.path)
        } catch (e) { setMsg(String((e && e.message) || e)) }
        finally { setBusy(false) }
      }, [])

      const readXml = useCallback(async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/endnote/import-xml', { xmlPath })
          setStatus(r.status || null)
          setMsg('已读取 ' + (r.count || 0) + ' 条（对上本地 ' + (r.matched || 0) + ' 篇）')
          if (onSaved) await onSaved(r)
        } catch (e) { setMsg(String((e && e.message) || e)) }
        finally { setBusy(false) }
      }, [xmlPath, onSaved])

      const search = useCallback(async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/endnote/search?q=' + encodeURIComponent(q) + '&limit=20')
          setResults(r.items || [])
        } catch (e) { setMsg(String((e && e.message) || e)) }
        finally { setBusy(false) }
      }, [q])

      const lib = (status && status.library) || {}
      const idx = (status && status.index) || {}
      const ris = (status && status.ris) || {}
      const libText = !libraryPath ? '没填库文件路径（可选）'
        : !lib.exists ? '找不到这个 .enl 文件'
        : lib.sdbExists ? '库文件已找到（.Data 也在）' : '找到 .enl，但缺少 .Data/sdb/sdb.eni'
      const xmlText = idx.count
        ? '已读取 ' + idx.count + ' 条 · 对上本地 ' + (idx.matched || 0) + ' 篇' + (idx.stale ? ' · XML 有更新，建议重读' : '')
        : '还没读取 XML'

      return h('div', { style: S.card },
        h('div', { style: S.cardHead }, 'EndNote'),
        h('div', { style: S.hint }, '新增走 RIS 导入 EndNote；检索 / 对账读 EndNote 导出的 XML。不直写 .enl。'),
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, '库文件'),
          h('input', { className: 'dlh-input', style: { flex: 1 }, value: libraryPath, placeholder: '例如 D:\\EndNote\\My Library.enl', onChange: (e) => setLibraryPath(e.target.value) }),
        ),
        h('div', { style: S.paperMeta }, libText),
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, 'XML 导出'),
          h('input', { className: 'dlh-input', style: { flex: 1 }, value: xmlPath, placeholder: 'EndNote 导出的 .xml 路径（File → Export → XML）', onChange: (e) => setXmlPath(e.target.value) }),
        ),
        h('div', { style: S.paperMeta }, xmlText),
        h('div', { style: { ...S.meta, marginTop: 4 } }, ris.exists ? 'RIS 导入文件：' + ris.path + '（' + ris.size + ' B）' : '还没生成 RIS 导入文件'),
        h('div', { style: S.actions },
          h('button', { className: 'dlh-btn', style: S.btn, disabled: busy, onClick: save }, '保存'),
          h('button', { className: 'dlh-btn', style: S.btn, disabled: busy, onClick: exportRis }, '导出 RIS'),
          h('button', { className: 'dlh-btn', style: S.btn, disabled: busy, onClick: readXml }, '读取 XML'),
        ),
        msg ? h('div', { style: { ...S.hint, marginTop: 6 } }, msg) : null,
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('input', { className: 'dlh-input', style: { flex: 1 }, value: q, placeholder: '在已读取的 EndNote 记录里搜（标题 / 作者 / DOI）', onChange: (e) => setQ(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') search() } }),
          h('button', { className: 'dlh-btn', style: S.btn, disabled: busy, onClick: search }, '搜索'),
        ),
        results
          ? h('div', { style: { marginTop: 8 } },
            results.length
              ? results.map((r, i) => h('div', { key: i, style: { padding: '4px 0', borderTop: i ? '1px solid ' + T.border : 'none' } },
                h('div', { style: { fontSize: 12 } }, r.title || '(无标题)'),
                h('div', { style: S.paperMeta }, [(r.authors || []).slice(0, 3).join('; '), r.year, r.journal, r.doi].filter(Boolean).join(' · ') + (r.matched ? ' → 库内 #' + (r.matched.no == null ? '-' : r.matched.no) : '')),
              ))
              : h('div', { style: S.hint }, '没有匹配的记录'),
          )
          : null,
      )
    }

    // ── 内置阅读器（论文伴读）的设置摘要 ───────────────────────────────────────
    function MetaBackfill({ state, onDone }) {
      const [job, setJob] = useState(null)
      const [missing, setMissing] = useState((state && state.metaIncomplete) || 0)
      const [msg, setMsg] = useState('')
      const [busy, setBusy] = useState(false)
      const [manualText, setManualText] = useState('')
      const [manualMsg, setManualMsg] = useState('')
      const [missingRows, setMissingRows] = useState(null)
      const [aiInfo, setAiInfo] = useState(null)
      const [aiProvider, setAiProvider] = useState('')
      const [aiModel, setAiModel] = useState('')
      const [aiEffort, setAiEffort] = useState('')
      const [aiMsg, setAiMsg] = useState('')
      const [listOpen, setListOpen] = useState(false)

      const poll = useCallback(async () => {
        try {
          const r = await api('/api/library/backfill-job')
          setJob(r.job || null)
          if (typeof r.missing === 'number') setMissing(r.missing)
          return r.job || null
        } catch { return null }
      }, [])

      useEffect(() => { poll() }, [poll])

      useEffect(() => {
        if (!job || !job.running) return undefined
        const t = setInterval(() => { poll() }, 1200)
        return () => clearInterval(t)
      }, [job && job.running, poll])

      const start = useCallback(async (stage) => {
        setBusy(true); setMsg('')
        try {
          await api('/api/library/backfill', { stage })
          setMsg(stage === 'zotero' ? '正在从 Zotero 取…' : stage === 'pdf' ? '正在读 PDF 找 DOI…' : '三档一起跑，可能要几分钟…')
          await poll()
        } catch (err) {
          setMsg('启动失败：' + ((err && err.message) || err))
        }
        setBusy(false)
      }, [poll])

      const loadMissing = useCallback(async () => {
        try {
          const r = await api('/api/library/meta-missing')
          const items = (r && r.items) || []
          setMissingRows(items)
          setManualText(items.map((x) => `${x.no} |  |  |  `).join('\n'))
        } catch { setMissingRows([]) }
      }, [])

      const importManual = useCallback(async () => {
        setBusy(true); setManualMsg('')
        try {
          const r = await api('/api/library/manual-meta', { text: manualText })
          const nf = (r && r.notFound) || []
          setManualMsg(`导入 ${r.parsed || 0} 行，更新 ${r.updated || 0} 篇，填了 ${r.filled || 0} 个字段${nf.length ? '；编号没对上：' + nf.join(', ') : ''}`)
          await poll()
          if (onDone) onDone()
        } catch (err) {
          setManualMsg('导入失败：' + ((err && err.message) || err))
        }
        setBusy(false)
      }, [manualText, poll, onDone])

      const loadAi = useCallback(async () => {
        try {
          const r = await api('/api/library/ai-models')
          setAiInfo(r)
          const pref = (r && r.preferred) || null
          const models = (r && r.models) || []
          const pick = pref || models[0] || null
          if (pick) {
            setAiProvider((v) => v || pick.provider)
            setAiModel((v) => v || pick.model)
          }
          if (r && r.defaultEffort) setAiEffort((v) => v || r.defaultEffort)
        } catch (err) {
          setAiInfo({ ready: false, error: (err && err.message) || String(err), models: [], efforts: [] })
        }
      }, [])

      useEffect(() => { loadAi() }, [loadAi])

      const startAi = useCallback(async () => {
        setBusy(true); setAiMsg('')
        try {
          await api('/api/library/ai-backfill', { provider: aiProvider, model: aiModel, effort: aiEffort || undefined, limit: 200 })
          setAiMsg('模型正在逐篇读首页文字，每篇几秒；进度在下面。')
          await poll()
        } catch (err) {
          setAiMsg('启动失败：' + ((err && err.message) || err))
        }
        setBusy(false)
      }, [aiProvider, aiModel, aiEffort, poll])

      const aiModelOptions = ((aiInfo && aiInfo.models) || []).filter((m) => m.provider === aiProvider)
      const aiEffortOptions = (aiInfo && aiInfo.efforts) || []

      const j = job || {}
      const p = j.progress || {}
      const stages = (j.result && j.result.stages) || []
      const zotero = stages.find((x) => x.stage === 'zotero')
      const pdf = stages.find((x) => x.stage === 'pdf-doi')
      const cr = stages.find((x) => x.stage === 'crossref-title')
      const running = Boolean(j.running)

      return h('div', { style: S.card },
        h('div', { style: { ...S.cardHead, display: 'flex', alignItems: 'center', gap: 6 } }, '元数据', h(ReqBadge, { n: missing > 0 ? 1 : 0, title: '还有文献缺作者或年份' })),
        h('div', { style: S.hint }, '作者、年份、期刊、DOI 这些字段只用来检索和导出；文件本身不受影响。Zotero 里有就以 Zotero 为准，查不到再读 PDF、再查 Crossref。'),
        h('div', { style: S.rows },
          h('div', null, missing ? `还有 ${missing} 篇缺作者或年份` : '作者、年份都齐了'),
          running
            ? h('div', { style: S.hint }, `正在补：${j.stage === 'zotero' ? 'Zotero' : j.stage === 'pdf' ? 'PDF / Crossref' : '全部'} · 已处理 ${p.updated ?? p.tried ?? p.done ?? 0}/${p.total ?? '?'}`)
            : null,
          zotero ? h('div', { style: S.hint }, `Zotero：更新 ${zotero.updated} 篇，填了 ${zotero.filled} 个字段`) : null,
          pdf ? h('div', { style: S.hint }, `PDF 抽 DOI：更新 ${pdf.updated} 篇（${pdf.reasons ? `没找到 DOI ${pdf.reasons['no-doi'] || 0} 篇、DOI 无效 ${pdf.reasons['doi-not-found'] || 0} 篇` : ''}）`) : null,
          cr ? h('div', { style: S.hint }, `Crossref 标题检索：更新 ${cr.updated} 篇，还剩 ${(cr.review || []).length} 篇需要你手动核对`) : null,
          j.error ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-error-primary)' } }, '出错了：' + j.error) : null,
          msg ? h('div', { style: S.hint }, msg) : null,
          h('div', { style: S.actions },
            h('button', { className: 'dlh-btn', disabled: busy || running, onClick: () => start('zotero') }, '从 Zotero 补'),
            h('button', { className: 'dlh-btn', disabled: busy || running, onClick: () => start('pdf') }, '读 PDF 补'),
            h('button', { className: 'dlh-btn', disabled: busy || running, onClick: () => start('all') }, '全部补齐'),
            h('button', {
              className: 'dlh-btn',
              title: '文件被 Zotero 或资源管理器改名后，按内容哈希把元数据重新挂上',
              disabled: busy || running,
              onClick: async () => {
                setBusy(true); setMsg('')
                try {
                  const r = await api('/api/library/relink-metas', {})
                  const n = (r.relinked || []).length
                  setMsg(n ? '已重挂 ' + n + ' 篇的元数据' : '没有需要重挂的元数据')
                  if (onDone) onDone()
                } catch (e) { setMsg('失败：' + String(e.message || e)) }
                finally { setBusy(false) }
              },
            }, '修复改名'),
            h('button', { className: 'dlh-btn', disabled: busy || running, onClick: () => { poll(); if (onDone) onDone() } }, '刷新'),
          ),
          h('div', { style: S.hint }, '“全部补齐”包含 Crossref 标题检索，要联网、约 1–2 分钟/百篇；中文文献多数查不到，会留在待核对里。'),
          h('div', { style: { ...S.hint, marginTop: 8 } }, 'AI 补齐：用你配置的模型读首页文字（有转录稿就用转录稿），抽作者 / 年份 / 期刊 / DOI，只填空白字段。扫描件要先在阅读器里转录一次。'),
          (aiInfo && aiInfo.ready === false)
            ? h('div', { style: { ...S.hint, color: 'var(--dsw-alias-state-error-primary)' } }, '模型不可用：' + (aiInfo.error || '没有可用模型'))
            : null,
          h('div', { style: S.actions },
            h('select', {
              className: 'dlh-select',
              style: S.select,
              value: aiModel,
              onChange: (e) => setAiModel(e.target.value),
            }, ((aiInfo && aiInfo.models) || []).map((m) => h('option', { key: m.provider + '/' + m.model, value: m.model }, m.provider + ' · ' + (m.name || m.model)))),
            aiEffortOptions.length
              ? h('select', {
                className: 'dlh-select',
                style: S.select,
                value: aiEffort,
                onChange: (e) => setAiEffort(e.target.value),
              }, aiEffortOptions.map((x) => h('option', { key: x.id, value: x.id }, '推理 ' + (x.name || x.id))))
              : null,
            h('button', { className: 'dlh-btn', disabled: busy || running || !aiModel, onClick: startAi }, 'AI 补齐'),
          ),
          aiMsg ? h('div', { style: S.hint }, aiMsg) : null,
          (j.stage === 'ai' && (running || j.result))
            ? h('div', { style: S.hint }, running
              ? 'AI 正在处理 ' + (p.tried || 0) + '/' + (p.total || '?') + ' · 已填 ' + (p.updated || 0) + ' 篇'
              : 'AI 补齐：填了 ' + ((j.result && j.result.updated) || 0) + ' 篇；没文字 ' + ((j.result && j.result.noText) || 0) + ' 篇；失败 ' + ((j.result && j.result.failed) || 0) + ' 篇' + ((j.result && j.result.noText) ? '（扫描件先在阅读器里转录一次再来）' : ''))
            : null,
          h('div', { style: S.actions },
            h('button', { className: 'dlh-btn', disabled: busy, onClick: () => setListOpen(true) }, '查看列表（' + (missing || 0) + '）'),
            h('span', { style: S.hint }, '逐篇 OCR / AI / 手工 / 不用补 都在列表里'),
          ),
          listOpen
            ? h(MetaListModal, { onClose: () => setListOpen(false), onDone: () => { poll(); if (onDone) onDone() } })
            : null,
        ),
      )
    }

    function MetaListModal({ onClose, onDone }) {
      const [plan, setPlan] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [job, setJob] = useState(null)
      const [sel, setSel] = useState({})
      const [openKey, setOpenKey] = useState('')
      const [form, setForm] = useState({})

      const load = useCallback(async (refresh) => {
        setBusy(true)
        try {
          const r = await api('/api/library/meta-plan' + (refresh ? '?refresh=1' : ''))
          setPlan(r || null)
        } catch (err) { setMsg('读取失败：' + ((err && err.message) || err)) }
        setBusy(false)
      }, [])

      useEffect(() => { load(false) }, [load])

      const poll = useCallback(async () => {
        try {
          const r = await api('/api/library/backfill-job')
          setJob(r.job || null)
          return r.job || null
        } catch { return null }
      }, [])

      useEffect(() => {
        if (!job || !job.running) return undefined
        const t = setInterval(() => { poll() }, 1500)
        return () => clearInterval(t)
      }, [job && job.running, poll])

      const running = Boolean(job && job.running)

      const after = useCallback(async () => { await load(true); await setSel({}); if (onDone) onDone() }, [load, onDone])

      const act = useCallback(async (path, body, okText) => {
        setBusy(true); setMsg('')
        try {
          const r = await api(path, body)
          if (r && r.job) { setJob(r.job); setMsg(okText || '已开始'); return }
          setMsg(okText || '')
          await after()
        } catch (err) { setMsg('失败：' + ((err && err.message) || err)) }
        finally { setBusy(false) }
      }, [after])

      const keyOf = (it) => it.topic + '/' + it.name
      const toggle = (it) => setSel((prev) => {
        const k = keyOf(it)
        const next = { ...prev }
        if (next[k]) delete next[k]
        else next[k] = true
        return next
      })
      const toggleAll = (items) => setSel((prev) => {
        const all = items.length > 0 && items.every((it) => prev[keyOf(it)])
        const next = { ...prev }
        items.forEach((it) => { if (all) delete next[keyOf(it)]; else next[keyOf(it)] = true })
        return next
      })

      const picked = (items) => items.filter((it) => sel[keyOf(it)])
      const batch = (action, items, okText) => {
        const chosen = picked(items)
        const list = chosen.length ? chosen : items
        if (!list.length) { setMsg('这一组没有待处理的'); return }
        const payload = list.map((it) => ({ topic: it.topic, name: it.name, title: it.title }))
        act('/api/library/meta-batch', { action, items: payload }, okText)
      }

      const field = (it, k) => (form[keyOf(it)] || {})[k] || ''
      const setField = (it, k, v) => setForm((prev) => ({ ...prev, [keyOf(it)]: { ...(prev[keyOf(it)] || {}), [k]: v } }))
      const saveOne = (it) => act('/api/library/meta-fields', { topic: it.topic, name: it.name, fields: form[keyOf(it)] || {} }, '已写入')

      const groups = (plan && plan.groups) || []
      const skipped = (plan && plan.skipped) || []
      const total = (plan && plan.total) || 0

      const row = (it, g) => {
        const k = keyOf(it)
        const opened = openKey === k
        return h('div', { key: k, className: 'dlh-meta-item' },
          h('div', { className: 'dlh-meta-tr', 'data-open': opened ? '1' : '0' },
            h('input', { type: 'checkbox', className: 'dlh-check', checked: Boolean(sel[k]), onChange: () => toggle(it) }),
            h('span', { className: 'dlh-meta-no' }, it.no ? '#' + it.no : '—'),
            h('div', { className: 'dlh-meta-main' },
              h('div', { className: 'dlh-meta-title' }, it.title),
              h('div', { className: 'dlh-meta-sub' }, [it.reason, it.chars ? it.chars + ' 字' : null, g.key === 'ocr' && it.transcript ? '已有转录稿' : null].filter(Boolean).join(' · ')),
            ),
            h('button', { className: 'dlh-btn dlh-btn-sm', onClick: () => setOpenKey(opened ? '' : k) }, opened ? '收起' : '手工补齐'),
          ),
          opened
            ? h('div', { className: 'dlh-meta-form' },
              h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, '作者'),
                h('input', { className: 'dlh-input', placeholder: '多人用逗号：王东, 田浩', value: field(it, 'authors'), onChange: (e) => setField(it, 'authors', e.target.value) })),
              h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, '年份'),
                h('input', { className: 'dlh-input', placeholder: '2019', value: field(it, 'year'), onChange: (e) => setField(it, 'year', e.target.value) })),
              h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, '期刊'),
                h('input', { className: 'dlh-input', placeholder: '工程热物理学报', value: field(it, 'venue'), onChange: (e) => setField(it, 'venue', e.target.value) })),
              h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, 'DOI'),
                h('input', { className: 'dlh-input', placeholder: '10.xxxx/yyyy', value: field(it, 'doi'), onChange: (e) => setField(it, 'doi', e.target.value) })),
              h('div', { className: 'dlh-meta-acts' },
                h('button', { className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: () => saveOne(it) }, '保存'),
              ),
            )
            : null,
        )
      }

      const groupBlock = (g) => {
        const items = g.items || []
        const chosen = picked(items)
        const allChecked = items.length > 0 && items.every((it) => sel[keyOf(it)])
        return h('div', { key: g.key, className: 'dlh-meta-group' },
          h('div', { className: 'dlh-meta-head' },
            h('div', null,
              h('div', { className: 'dlh-meta-gtitle' }, g.label + ' · ' + items.length + ' 篇'),
              h('div', { className: 'dlh-meta-sub' }, g.hint),
            ),
            h('div', { className: 'dlh-meta-acts' },
              h('span', { className: 'dlh-meta-pick' }, chosen.length ? '已选 ' + chosen.length + ' 篇' : '未选则整组'),
              g.key === 'ocr'
                ? h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running, onClick: () => batch('ocr', items, 'MinerU 正在解析…') }, 'OCR 解析')
                : null,
              g.key !== 'nonpaper'
                ? h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running, onClick: () => batch('ai', items, '模型正在逐篇读…') }, 'AI 补齐')
                : null,
              h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running, onClick: () => batch('skip', items, '已标记为不用补') }, '标记不用补'),
            ),
          ),
          items.length
            ? h('div', { className: 'dlh-meta-table' },
              h('div', { className: 'dlh-meta-tr dlh-meta-th' },
                h('input', { type: 'checkbox', className: 'dlh-check', checked: allChecked, onChange: () => toggleAll(items) }),
                h('span', null, '编号'),
                h('span', null, '标题 / 情况'),
                h('span', { style: { textAlign: 'right' } }, '单篇'),
              ),
              items.map((it) => row(it, g)),
            )
            : h('div', { style: S.hint }, '这一组没有待处理的'),
        )
      }

      return h('div', { className: 'dlh-backdrop dlh-backdrop-center' },
        h('div', { className: 'dlh-modal', style: { width: 'min(900px, 100%)' } },
          h('div', { className: 'dlh-modal-head' },
            h('div', { className: 'dlh-modal-title' }, '待补元数据 · ' + total + ' 篇'),
            h('button', { className: 'dlh-x', onClick: onClose }, '×'),
          ),
          h('div', { className: 'dlh-modal-body' },
            h('div', { style: S.hint }, '勾选几篇再点上面的按钮，没勾就按整组处理。只填空字段，不覆盖已有值。'),
            running
              ? h('div', { style: S.hint }, '正在处理 ' + ((job.progress && job.progress.done) || 0) + '/' + ((job.progress && job.progress.total) || '?') + ((job.progress && job.progress.current) ? ' · ' + job.progress.current : ''))
              : null,
            msg ? h('div', { style: S.hint }, msg) : null,
            busy && !running ? h('div', { style: S.hint }, '处理中…') : null,
            groups.map(groupBlock),
            skipped.length
              ? h('details', { className: 'dlh-meta-skipped' },
                h('summary', null, '已标记不用补 · ' + skipped.length + ' 篇'),
                h('div', { className: 'dlh-meta-head' },
                  h('div', null,
                    h('div', { className: 'dlh-meta-sub' }, '勾选想重新补的，再点「恢复」；不勾就全部恢复。'),
                    h('div', { className: 'dlh-meta-pick' }, picked(skipped).length ? '已选 ' + picked(skipped).length + ' 篇' : '未选则全部'),
                  ),
                  h('div', { className: 'dlh-meta-acts' },
                    h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy, onClick: () => batch('unskip', skipped, '已恢复') }, '恢复'),
                  ),
                ),
                h('div', { className: 'dlh-meta-table dlh-meta-table-skip' },
                  h('div', { className: 'dlh-meta-tr dlh-meta-th' },
                    h('input', {
                      type: 'checkbox',
                      className: 'dlh-check',
                      checked: skipped.length > 0 && skipped.every((it) => sel[keyOf(it)]),
                      onChange: () => toggleAll(skipped),
                    }),
                    h('span', null, '编号'),
                    h('span', null, '标题'),
                  ),
                  skipped.map((it) => h('div', { key: keyOf(it), className: 'dlh-meta-tr' },
                    h('input', { type: 'checkbox', className: 'dlh-check', checked: Boolean(sel[keyOf(it)]), onChange: () => toggle(it) }),
                    h('span', { className: 'dlh-meta-no' }, it.no ? '#' + it.no : '—'),
                    h('div', { className: 'dlh-meta-main' }, h('div', { className: 'dlh-meta-title' }, it.title)),
                  )),
                ),
              )
              : null,
            !plan ? h('div', { style: S.hint }, busy ? '正在读首页文字…' : '') : null,
          ),
          h('div', { className: 'dlh-modal-foot' },
            h('button', { className: 'dlh-btn', disabled: busy, onClick: () => load(true) }, '重新扫描'),
            h('button', { className: 'dlh-btn dlh-btn-primary', onClick: onClose }, '关闭'),
          ),
        ),
      )
    }

    function ReaderSettings({ layout }) {
      const [info, setInfo] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [trEndpoint, setTrEndpoint] = useState('')
      const [trModel, setTrModel] = useState('')
      const [trKey, setTrKey] = useState('')
      const [muMode, setMuMode] = useState('off')
      const [muBase, setMuBase] = useState('')
      const [muKey, setMuKey] = useState('')
      const [emEndpoint, setEmEndpoint] = useState('')
      const [emModel, setEmModel] = useState('')
      const [emKey, setEmKey] = useState('')
      const load = () => api('/api/reader-settings').then((r) => {
        setInfo(r)
        setTrEndpoint(r?.translate?.endpoint || '')
        setTrModel(r?.translate?.model || '')
        setMuMode(r?.mineru?.mode || 'off')
        setMuBase(r?.mineru?.localBaseUrl || '')
        setEmEndpoint(r?.embed?.endpoint || '')
        setEmModel(r?.embed?.model || '')
      }).catch(() => setInfo({ error: '读取失败' }))
      useEffect(() => { load() }, [])
      const save = useCallback(async (patch) => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/reader-settings', patch)
          setMsg(r && r.ok ? '已保存' : '保存失败')
          await load()
        } catch (err) { setMsg('保存失败：' + ((err && err.message) || err)) }
        setBusy(false)
      }, [])
      const tr = (info && info.translate) || {}
      const mu = (info && info.mineru) || {}
      return h('div', { style: S.card },
        h('div', { style: S.cardHead }, '阅读器 · 论文伴读'),
        h('div', { style: S.hint }, '翻译、扫描件解析、语义检索都在这里设，改完阅读器直接生效。'),
        h('div', { style: S.rows },
          h('div', { style: { fontWeight: 600, marginTop: 2 } }, '翻译（左栏译文 / 划词翻译）'),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '端点'),
            h('input', { className: 'dlh-input', style: S.input, value: trEndpoint, placeholder: '留空 = 跟随 Harness 当前模型', onChange: (e) => setTrEndpoint(e.target.value) }),
          ),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '模型'),
            h('input', { className: 'dlh-input', style: S.input, value: trModel, placeholder: '例如 deepseek-chat', onChange: (e) => setTrModel(e.target.value) }),
          ),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, 'API Key'),
            h('input', { className: 'dlh-input', style: S.input, type: 'password', value: trKey, placeholder: tr.hasKey ? '已保存，留空不改' : '未设置', onChange: (e) => setTrKey(e.target.value) }),
          ),
          h('div', { style: S.actions },
            h('button', {
              type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy,
              onClick: () => save({ translate: { endpoint: trEndpoint, model: trModel, apiKey: trKey } }),
            }, '保存翻译设置'),
            h('button', {
              type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy,
              onClick: () => save({ translate: { clear: true } }),
            }, '跟随 Harness'),
          ),
          h('div', { style: { fontWeight: 600, marginTop: 8 } }, '扫描件解析（MinerU）'),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '方式'),
            h('select', { className: 'dlh-select', style: S.input, value: muMode, onChange: (e) => setMuMode(e.target.value) },
              h('option', { value: 'off' }, '不用（pdf.js 文本层）'),
              h('option', { value: 'local' }, '本地 MinerU'),
              h('option', { value: 'cloud' }, '云端 mineru.net'),
            ),
          ),
          muMode === 'off' ? null : h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '服务地址'),
            h('input', { className: 'dlh-input', style: S.input, value: muBase, placeholder: muMode === 'cloud' ? 'https://mineru.net/api/v4' : 'http://127.0.0.1:8000', onChange: (e) => setMuBase(e.target.value) }),
          ),
          muMode === 'off' ? null : h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, 'API Key'),
            h('input', { className: 'dlh-input', style: S.input, type: 'password', value: muKey, placeholder: (muMode === 'cloud' ? mu.hasCloudKey : mu.hasLocalKey) ? '已保存，留空不改' : '本地服务可留空', onChange: (e) => setMuKey(e.target.value) }),
          ),
          h('div', { style: S.actions },
            h('button', {
              type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy,
              onClick: () => save({ mineru: { mode: muMode, localBaseUrl: muBase, localApiKey: muKey, cloudBaseUrl: muBase, cloudApiKey: muKey } }),
            }, '保存解析设置'),
          ),
          h('div', { style: { fontWeight: 600, marginTop: 8 } }, '语义检索（可选）'),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '端点'),
            h('input', { className: 'dlh-input', style: S.input, value: emEndpoint, placeholder: '留空 = 纯关键词检索', onChange: (e) => setEmEndpoint(e.target.value) }),
          ),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '模型'),
            h('input', { className: 'dlh-input', style: S.input, value: emModel, placeholder: '例如 text-embedding-3-small', onChange: (e) => setEmModel(e.target.value) }),
          ),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, 'API Key'),
            h('input', { className: 'dlh-input', style: S.input, type: 'password', value: emKey, placeholder: tr.hasKey ? '' : '未设置', onChange: (e) => setEmKey(e.target.value) }),
          ),
          h('div', { style: S.actions },
            h('button', {
              type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy,
              onClick: () => save({ embed: { endpoint: emEndpoint, model: emModel, apiKey: emKey } }),
            }, '保存检索设置'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: () => save({ embed: { clear: true } }) }, '清除'),
            msg ? h('span', { style: { color: T.muted, fontSize: 12 } }, msg) : null,
          ),
        ),
      )
    }

    // ── 同步目标：IMA 知识库 ───────────────────────────────────────────────────
    function ImaSettings({ categories, onSynced, needIma }) {
      const [cfg, setCfg] = useState(null)
      const [ready, setReady] = useState(false)
      const [hasId, setHasId] = useState(false)
      const [hasKey, setHasKey] = useState(false)
      const [clientId, setClientId] = useState('')
      const [apiKey, setApiKey] = useState('')
      const [kbs, setKbs] = useState(null)
      const [kbDefault, setKbDefault] = useState('')
      const [byCat, setByCat] = useState({})
      const [indexNoteName, setIndexNoteName] = useState('0-文章索引')
      const [indexNoteId, setIndexNoteId] = useState('')
      const [appendIndex, setAppendIndex] = useState(true)
      const [pending, setPending] = useState(0)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [job, setJob] = useState(null)
      const [audit, setAudit] = useState(null)

      const load = useCallback(async () => {
        try {
          const d = await api('/api/settings/ima')
          setCfg(d.settings)
          setReady(Boolean(d.ready))
          setHasId(Boolean(d.hasClientId))
          setHasKey(Boolean(d.hasApiKey))
          setKbDefault(d.settings.kbDefault || '')
          setByCat(d.settings.kbByCategory || {})
          setIndexNoteName(d.settings.indexNoteName || '0-文章索引')
          setIndexNoteId(d.settings.indexNoteId || '')
          setAppendIndex(d.settings.appendIndex !== false)
          setPending(d.pending || 0)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        }
      }, [])

      useEffect(() => { load() }, [load])

      useEffect(() => {
        if (!job || !job.running) return undefined
        const timer = setInterval(async () => {
          try {
            const next = await api('/api/ima/job')
            setJob(next)
            if (!next.running) {
              clearInterval(timer)
              await load()
              if (onSynced) onSynced()
            }
          } catch { clearInterval(timer) }
        }, 1500)
        return () => clearInterval(timer)
      }, [job && job.startedAt])

      // 跟 IMA 已有条目对账：IMA 里的标题是文件名（带 0 填充编号/作者后缀），
      // 所以不能靠"原样比名字"，要归一化后比（否则会把已在库里的当成没传，重复上传）。
      const runAudit = useCallback(async () => {
        setBusy(true); setMsg(null); setAudit({ running: true })
        try {
          const r = await api('/api/ima/audit', {})
          setAudit(r)
        } catch (e) {
          setAudit(null)
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const markFound = useCallback(async () => {
        if (!audit || !audit.matchedRows) return
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/ima/mark', { rows: audit.matchedRows })
          setMsg({ ok: true, text: '已标记 ' + r.marked + ' 篇为「IMA 里已有」' })
          await load()
          if (onSynced) onSynced()
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [audit, load, onSynced])

      const loadKbs = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/ima/kbs')
          setKbs(r.knowledgeBases || [])
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const save = useCallback(async (extra) => {
        setBusy(true); setMsg(null)
        try {
          await api('/api/settings/ima', {
            clientId: clientId || undefined,
            apiKey: apiKey || undefined,
            kbDefault,
            kbByCategory: byCat,
            indexNoteName,
            indexNoteId,
            appendIndex,
            ...(extra || {}),
          })
          setClientId(''); setApiKey('')
          await load()
          setMsg({ ok: true, text: '已保存' })
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [clientId, apiKey, kbDefault, byCat, indexNoteName, indexNoteId, appendIndex, load])

      const findNote = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const d = await api('/api/settings/ima', { discoverIndex: true, indexNoteName })
          if (d.discovered && d.discovered.note_id) {
            setIndexNoteId(d.discovered.note_id)
            setIndexNoteName(d.discovered.title || indexNoteName)
            setMsg({ ok: true, text: '找到索引笔记' })
          } else if (d.discovered && d.discovered.error) {
            setMsg({ ok: false, text: d.discovered.error })
          } else {
            setMsg({ ok: false, text: '没找到这个名字的笔记' })
          }
          await load()
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [indexNoteName, load])

      const test = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/ima/test', {})
          if (r.ok) {
            setReady(true)
            if (r.knowledgeBases) setKbs(r.knowledgeBases)
            setMsg({ ok: true, text: '连接正常 · 可写 ' + r.count + ' 个知识库' })
          } else {
            setMsg({ ok: false, text: r.error })
          }
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const kbNames = (kbs || []).map((k) => k.name)
      const optionsFor = (value) => {
        const names = kbNames.slice()
        if (value && names.indexOf(value) === -1) names.unshift(value)
        return names.map((name) => h('option', { key: name, value: name }, name))
      }
      const cats = (categories && categories.length ? categories : [])

      return h('div', { style: S.card },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 } },
          h('span', { style: { fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 } }, '同步目标 · IMA', h(ReqBadge, { n: needIma ? 1 : 0, title: 'IMA 还没配好凭证' })),
          h('span', { style: { ...S.meta, marginLeft: 'auto' } }, ready ? '凭证已就绪' : '未配置凭证'),
        ),
        h('div', { style: { ...S.meta, marginBottom: 12 } }, 'PDF 传到 IMA 知识库，属于哪一类就进哪个库；索引笔记里加一行。'),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, 'Client ID', h(ReqStar)),
          h('input', {
            type: 'password', className: 'dlh-input',
            placeholder: hasId ? '已配置，留空则不修改' : 'IMA openapi client id',
            value: clientId, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setClientId(e.target.value),
          }),
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, 'API Key', h(ReqStar)),
          h('input', {
            type: 'password', className: 'dlh-input',
            placeholder: hasKey ? '已配置，留空则不修改' : 'IMA openapi api key',
            value: apiKey, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setApiKey(e.target.value),
          }),
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, '默认知识库', h(ReqStar)),
          h('select', {
            className: 'dlh-select', value: kbDefault,
            style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setKbDefault(e.target.value),
          }, h('option', { value: '' }, '还没选'), optionsFor(kbDefault)),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: loadKbs }, '读取知识库'),
        ),
        h('div', { style: { ...S.meta, marginLeft: 92, marginBottom: 8 } }, '按文献大类分流，没单独设的用默认库：'),
        cats.map((cat) => h('div', { key: cat, style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, cat),
          h('select', {
            className: 'dlh-select', value: byCat[cat] || '',
            style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setByCat({ ...byCat, [cat]: e.target.value }),
          }, h('option', { value: '' }, '用默认库'), optionsFor(byCat[cat] || '')),
        )),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, '索引笔记'),
          h('input', {
            className: 'dlh-input', placeholder: '笔记名，例如 0-文章索引',
            value: indexNoteName, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setIndexNoteName(e.target.value),
          }),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: findNote }, '找笔记'),
        ),
        h('div', { style: { ...S.row, gap: 6 } },
          h('label', { style: { ...S.meta, display: 'flex', alignItems: 'center', gap: 6 } },
            h('input', { type: 'checkbox', checked: appendIndex, onChange: (e) => setAppendIndex(e.target.checked) }),
            '每传一篇就往索引笔记追加一行',
          ),
          indexNoteId ? h('span', { style: { ...S.meta, marginLeft: 'auto' } }, '笔记 ID 已记录') : null,
        ),
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, disabled: busy, onClick: () => save() }, '保存'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: test }, '测试连接'),
          pending > 0 ? h('span', { style: { ...S.meta, marginLeft: 8 } }, '库里有 ' + pending + ' 篇还没传') : null,
        ),
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: runAudit },
            audit && audit.running ? '正在核对…' : '核对 IMA 已有文献'),
          audit && !audit.running && audit.total
            ? h('span', { style: { ...S.meta, marginLeft: 8 } },
                'IMA 里已有 ' + audit.matched + ' / 本地 ' + audit.total + ' 篇 · 还需上传 ' + audit.missing)
            : null,
          audit && !audit.running && audit.matchedRows && audit.matchedRows.length
            ? h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, disabled: busy, onClick: markFound }, '标记为已有')
            : null,
        ),
        audit && !audit.running && audit.missingList && audit.missingList.length
          ? h('details', { style: { marginTop: 6 } },
              h('summary', { style: S.meta }, 'IMA 里没有的 ' + audit.missing + ' 篇'),
              audit.missingList.map((m) => h('div', { key: m.topic + m.title, style: { ...S.meta, marginLeft: 8, lineHeight: 1.7 } },
                (m.no || '—') + ' · ' + m.title)),
            )
          : null,
        job && (job.running || job.finishedAt) ? h('div', { style: { ...S.meta, marginTop: 8 } },
          job.running
            ? '正在上传 ' + job.done + '/' + job.total + (job.current ? ' · ' + job.current : '')
            : '上次上传：成功 ' + job.ok + ' · 跳过 ' + job.skipped + ' · 失败 ' + job.failed,
        ) : null,
        msg ? h('div', { style: { color: msg.ok ? T.ok : T.err, fontSize: 12, marginTop: 8 } }, msg.text) : null,
      )
    }

    // ── 同步目标：Zotero ───────────────────────────────────────────────────────
    function ZoteroSettings({ onSynced, pendingCount, autoInfo, onJump, needZotero }) {
      const [cfg, setCfg] = useState(null)
      const [cred, setCred] = useState(null)
      const [env, setEnv] = useState(null)
      const [apiKey, setApiKey] = useState('')
      const [userId, setUserId] = useState('')
      const [libraryType, setLibraryType] = useState('user')
      const [groupId, setGroupId] = useState('')
      const [collection, setCollection] = useState('')
      const [collections, setCollections] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [job, setJob] = useState(null)
      const [pending, setPending] = useState(0)
      const [issues, setIssues] = useState(null)
      const [matchInfo, setMatchInfo] = useState(null)
      const [linkJob, setLinkJob] = useState(null)
      const [pushAttachment, setPushAttachment] = useState(false)
      const [attachMsg, setAttachMsg] = useState('')

      const runMatch = useCallback(async (force) => {
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/zotero/match', { force: force === true })
          setMatchInfo(r)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const attachMissing = useCallback(async () => {
        setAttachMsg('正在补挂…')
        try {
          const r = await api('/api/zotero/attach-missing', {})
          if (r && r.ok) {
            setAttachMsg('补挂完成：新挂 ' + r.attached + ' 篇'
              + (r.skipped ? ' · 已有 ' + r.skipped + ' 篇' : '')
              + (r.failedCount ? ' · 失败 ' + r.failedCount + ' 篇' : ''))
          } else {
            setAttachMsg('补挂失败：' + ((r && r.error) || '未知错误'))
          }
        } catch (e) {
          setAttachMsg('补挂失败：' + String(e.message || e))
        }
        if (onSynced) onSynced()
      }, [onSynced])

      const runLink = useCallback(async () => {
        setBusy(true)
        try {
          const r = await api('/api/zotero/link-matched', {})
          setLinkJob(r.job)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      useEffect(() => {
        if (!linkJob || !linkJob.running) return undefined
        const timer = setInterval(async () => {
          try {
            const next = await api('/api/zotero/link-job')
            setLinkJob(next)
            if (!next.running) {
              clearInterval(timer)
              await runMatch(false)
              if (onSynced) onSynced()
            }
          } catch { clearInterval(timer) }
        }, 1500)
        return () => clearInterval(timer)
      }, [linkJob && linkJob.startedAt])


      const load = useCallback(async () => {
        try {
          const data = await api('/api/settings/zotero')
          setCfg(data.settings)
          setCred(data.credentials['zotero.apiKey'])
          setEnv(data.envAvailable)
          setPending(data.pending || 0)
          setUserId((v) => v || data.settings.userId || '')
          setLibraryType(data.settings.libraryType || 'user')
          setGroupId((v) => v || data.settings.groupId || '')
          setCollection((v) => v || data.settings.collection || '')
          setPushAttachment(data.settings.pushAttachment === true)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        }
      }, [])

      useEffect(() => { load() }, [load])

      // 批量推送时轮询进度
      useEffect(() => {
        if (!job) return undefined
        const timer = setInterval(async () => {
          try {
            const next = await api('/api/zotero/job')
            setJob(next)
            if (!next.running) {
              clearInterval(timer)
              await load()
              if (onSynced) onSynced()
            }
          } catch { clearInterval(timer) }
        }, 1200)
        return () => clearInterval(timer)
      }, [job && job.startedAt])

      const save = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const data = await api('/api/settings/zotero', { apiKey: apiKey || undefined, userId, libraryType, groupId, collection, pushAttachment })
          setCfg(data.settings); setCred(data.credentials['zotero.apiKey']); setApiKey('')
          setMsg({ ok: true, text: '已保存' })
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [apiKey, userId, libraryType, groupId, collection, pushAttachment])

      const test = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/zotero/test', { apiKey: apiKey || undefined, userId })
          setMsg(r.ok
            ? { ok: true, text: `连接正常 · 用户 ${r.username || r.userID}${r.write ? ' · 可写' : ' · 只读'}` }
            : { ok: false, text: r.error })
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [apiKey, userId])

      const importEnv = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const data = await api('/api/settings/zotero/import-env', {})
          setCred(data.credentials['zotero.apiKey'])
          setCfg(data.settings)
          if (data.settings.userId) setUserId(data.settings.userId)
          setMsg({ ok: true, text: data.imported.length ? '已从环境变量导入' : '环境变量里没有可导入的值' })
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const pullCollections = useCallback(async () => {
        setBusy(true)
        try {
          const r = await api('/api/zotero/collections')
          if (!r.ok) throw new Error(r.error || '拉取失败')
          setCollections(r.collections)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const pushAll = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/zotero/push-pending', {})
          setJob(r.job)
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }, [])

      const loadIssues = useCallback(async () => {
        try {
          const [z, i] = await Promise.all([
            api('/api/platform/issues?platform=zotero'),
            api('/api/platform/issues?platform=ima'),
          ])
          const groups = []
          for (const [platform, rep] of [['zotero', z], ['ima', i]]) {
            for (const g of (rep && rep.groups) || []) groups.push({ ...g, platform })
          }
          const total = groups.filter((g) => g.key !== 'decided').reduce((n, g) => n + (g.count || 0), 0)
          setIssues({ groups, total })
        } catch { /* 视图缺了不影响主流程 */ }
      }, [])

      useEffect(() => { loadIssues() }, [loadIssues, pending])

      const decideIssue = async (row, decision) => {
        try {
          await api('/api/paper/decide', {
            topic: row.topic,
            name: row.name,
            platform: row._platform || row.platform || 'zotero',
            decision: decision || 'skip',
          })
          await loadIssues()
          if (onSynced) onSynced()
        } catch { /* 决定失败就保持原样 */ }
      }

      const running = job && job.running
      const statusText = cred && cred.configured ? `已配置 ${cred.hint}` : '未配置'

      return h('div', { style: S.card },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 } },
          h('span', { style: { fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 } }, '同步目标 · Zotero', h(ReqBadge, { n: needZotero ? 1 : 0, title: 'Zotero 还没配好凭证' })),
          h('span', { style: { ...S.meta, marginLeft: 'auto' } }, statusText),
        ),
        h('div', { style: { ...S.meta, marginBottom: 12 } }, '每篇文献在 Zotero 里对应一条条目，PDF 留在本地库。'),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, 'API Key'),
          h('input', {
            type: 'password', className: 'dlh-input',
            placeholder: cred && cred.configured ? `已配置 ${cred.hint}，留空则不修改` : '粘贴 Zotero API Key',
            value: apiKey, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setApiKey(e.target.value),
          }),
          env && env.apiKey ? h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: importEnv }, '从环境变量导入') : null,
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, '用户 ID', h(ReqStar)),
          h('input', {
            className: 'dlh-input', placeholder: 'Zotero 数字用户 ID',
            value: userId, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setUserId(e.target.value),
          }),
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, '库'),
          h('select', {
            className: 'dlh-select', value: libraryType,
            style: { ...S.input, flex: '0 0 120px' },
            onChange: (e) => setLibraryType(e.target.value),
          }, h('option', { value: 'user' }, '我的文库'), h('option', { value: 'group' }, '群组文库')),
          libraryType === 'group' ? h('input', {
            className: 'dlh-input', placeholder: '群组 ID',
            value: groupId, style: { ...S.input, flex: '0 0 120px' },
            onChange: (e) => setGroupId(e.target.value),
          }) : null,
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, '收藏夹'),
          h('input', {
            className: 'dlh-input', placeholder: '留空则不放收藏夹',
            value: collection, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setCollection(e.target.value),
          }),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: pullCollections }, '读取列表'),
        ),
        collections && collections.length ? h('div', { style: { ...S.meta, marginLeft: 92, marginBottom: 6 } },
          collections.slice(0, 12).map((c) => h('button', {
            key: c.key, type: 'button', className: 'dlh-btn',
            style: { ...S.btnQuiet, padding: '2px 6px', margin: '0 6px 4px 0' },
            onClick: () => setCollection(c.name),
          }, c.name))) : null,
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnPrimary, disabled: busy || running, onClick: save }, '保存'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || !cred || !cred.configured, onClick: test }, '测试连接'),

        ),
        h('div', { style: { ...S.card, background: 'transparent', border: '1px solid ' + T.border, marginTop: 10, padding: 12 } },
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 } },
            h('input', { type: 'checkbox', checked: !!pushAttachment, onChange: (e) => setPushAttachment(e.target.checked) }),
            h('span', null, '在 Zotero 里附一个本地文件链接（不复制 PDF）')),
          h('div', { style: S.hint }, '勾上后双击条目能直接打开本地 PDF；链接的是这台机器上的路径，换机器会失效。改完点上面的「保存」。'),
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '挂到 Zotero 已有条目上'),
          h('div', { style: { ...S.meta, marginBottom: 8 } }, '把本地文献对到 Zotero 已有条目上，不新建条目。'),
          matchInfo
            ? h('div', { style: { ...S.meta, marginBottom: 8 } },
                `Zotero 里 ${matchInfo.remoteTotal} 条 · 本地 ${matchInfo.total} 篇 · 能对上 ${matchInfo.matched} · 已经关联 ${matchInfo.linked} · 对不上 ${matchInfo.unmatched}`)
            : null,
          h('div', { style: S.row },
            h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || (linkJob && linkJob.running), onClick: () => runMatch(true) }, matchInfo ? '重新匹配' : '匹配一下'),
            h('button', {
              type: 'button', className: 'dlh-btn',
              style: S.btnPrimary,
              disabled: busy || !matchInfo || matchInfo.matched === 0 || (linkJob && linkJob.running),
              onClick: runLink,
            }, linkJob && linkJob.running ? '写入中…' : matchInfo && matchInfo.matched ? `写入关联 ${matchInfo.matched} 篇` : '写入关联'),
            pushAttachment
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, onClick: attachMissing }, '给已关联的补挂链接')
              : null,
          ),
          attachMsg ? h('div', { style: { ...S.meta, marginTop: 8 } }, attachMsg) : null,
          linkJob && (linkJob.running || linkJob.total)
            ? h('div', { style: { ...S.meta, marginTop: 8 } },
                linkJob.running
                  ? `正在写入 ${linkJob.done}/${linkJob.total} · ${linkJob.current || ''}`
                  : `本批：成功 ${linkJob.ok} · 失败 ${linkJob.failed}`)
            : null,
          autoInfo && autoInfo.lastAt
            ? h('div', { style: { ...S.meta, marginTop: 10 } },
                '自动同步 ' + new Date(autoInfo.lastAt).toTimeString().slice(0, 5)
                + (autoInfo.counts && (autoInfo.counts.linked || autoInfo.counts.created || autoInfo.counts['local-only'])
                  ? ' · 挂上已有 ' + (autoInfo.counts.linked || 0) + ' · 新建 ' + (autoInfo.counts.created || 0)
                    + (autoInfo.counts['local-only'] ? ' · 只在本地 ' + autoInfo.counts['local-only'] : '')
                  : '')
                + (pendingCount ? ' · 还剩 ' + pendingCount + ' 篇没挂上' : ''))
            : null,
          issues && issues.groups && issues.groups.length ? h('div', { style: { marginTop: 12 } },
            h('div', { style: { fontWeight: 600, marginBottom: 2 } },
              '需要你决定 · ' + issues.total + ' 篇'),
            issues.groups.map((g) => h('details', { key: g.platform + ':' + g.key, style: { marginTop: 6 } },
              h('summary', { style: { ...S.meta, cursor: 'pointer' } },
                (g.platform === 'ima' ? 'IMA' : 'Zotero') + ' · ' + g.label + ' ' + g.count + ' 篇' + (g.hint ? ' — ' + g.hint : '')),
              h('div', { style: { marginTop: 4 } },
                g.items.map((r) => h('div', {
                  key: g.key + r.topic + r.name,
                  className: 'dlh-row dlh-paper',
                  style: { ...S.paper, padding: '4px 8px', cursor: 'pointer' },
                  title: r.reason || '',
                  onClick: () => onJump && onJump(r),
                },
                  h('span', { style: { color: T.muted, fontSize: 11, marginRight: 8, fontVariantNumeric: 'tabular-nums' } }, r.no ?? '—'),
                  h('span', { style: { fontSize: 13 } }, r.title),
                  r.reason ? h('span', { style: { ...S.meta, marginLeft: 8 } }, '· ' + r.reason) : null,
                  g.key === 'decided'
                    ? h('button', {
                        type: 'button', className: 'dlh-btn',
                        style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11, marginLeft: 'auto' },
                        title: '重新放回待处理',
                        onClick: (e) => { e.stopPropagation(); decideIssue({ ...r, _platform: g.platform }, 'retry') },
                      }, '恢复')
                    : h(React.Fragment, null,
                        g.platform === 'zotero' && (g.key === 'local-only' || g.key === 'pending' || g.key === 'decide')
                          ? h('button', {
                              type: 'button', className: 'dlh-btn',
                              style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11, marginLeft: 'auto' },
                              title: '当论文处理，在 Zotero 里建条目',
                              onClick: (e) => { e.stopPropagation(); decideIssue({ ...r, _platform: 'zotero' }, 'create') },
                            }, '建条目')
                          : null,
                        g.platform === 'ima' && (g.key === 'pending' || g.key === 'failed')
                          ? h('button', {
                              type: 'button', className: 'dlh-btn',
                              style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11, marginLeft: 'auto' },
                              title: '现在上传到 IMA',
                              onClick: (e) => { e.stopPropagation(); decideIssue({ ...r, _platform: 'ima' }, 'upload') },
                            }, '上传')
                          : null,
                        h('button', {
                          type: 'button', className: 'dlh-btn',
                          style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11, marginLeft: 'auto' },
                          title: '以后不再为这篇提醒',
                          onClick: (e) => { e.stopPropagation(); decideIssue({ ...r, _platform: g.platform }) },
                        }, '跳过'),
                      ),
                )),
                g.count > g.items.length ? h('div', { style: { ...S.meta, padding: '2px 8px' } }, '……还有 ' + (g.count - g.items.length) + ' 篇') : null,
              ),
            )),
          ) : null,
        ),
        msg ? h('div', { style: { color: msg.ok ? T.ok : T.err, fontSize: 12, marginTop: 8 } }, msg.text) : null,
        running || (job && job.total) ? h('div', { style: { ...S.meta, marginTop: 10 } },
          running
            ? `正在推送 ${job.done}/${job.total} · ${job.current || ''}`
            : `上一批：成功 ${job.ok} · 失败 ${job.failed}${job.errors && job.errors.length ? ' · ' + job.errors.slice(0, 2).join('；') : ''}`,
        ) : null,
      )
    }

    function LibraryIcon({ size, active }) {
      const s = size || 20
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        style: { opacity: active ? 1 : 0.75 },
      },
        h('path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13a2 2 0 0 0-2-1.6H5.5A1.5 1.5 0 0 1 4 15.9V5.5Z' }),
        h('path', { d: 'M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13a2 2 0 0 1 2-1.6h4.5a1.5 1.5 0 0 0 1.5-1.5V5.5Z' }),
      )
    }

    return {
      inject: ['slots', 'locale', 'layout', 'uiWorkspace', 'sidebarRight', 'sidebarRightTabs'],
      // 只给 test/render-test.mjs 用：把组件拿出来单独渲染，抓「引用未定义变量」这类
      // 只在渲染时才炸的错误（之前 LibrarySetup 少解构一个 setState 就白屏了一次）。
      __test: {
          OnboardingWizard, MetaListModal, StorageCard, ReaderSettings, TaxonomySettings, LitHubPage, LibrarySetup, LitHubSettings, LibraryTree, InboxPanel, ZoteroSettings, ImaSettings, ObsidianSettings, EndNoteSettings, SyncDot, syncInfo, Boundary, SearchPanel, SettingsModal, PaperMenu, ToolsSettings, CiteExport, PlatformPanel, ReaderView, DockLayer, LocalIndexPanel },
      apply(ctx) {
        ensureStyle()
        log('info', 'apply() called; services=' + Object.keys(ctx).filter((k) => typeof ctx[k] === 'object' || typeof ctx[k] === 'function').join(','))
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-lit-hub: dicts')
        const bound = ctx.locale.bind(NS)
        // 目录选择器通过闭包拿到（main / settings.section 的 props 不含 uiWorkspace）
        const uiWorkspace = ctx.uiWorkspace
      navBridge.layout = ctx.layout
      navBridge.sidebarRight = ctx.sidebarRight
      navBridge.uiWorkspace = ctx.uiWorkspace
        const layout = ctx.layout
        const sidebarRight = ctx.sidebarRight

        // 侧栏全局面板图标：点击即切到 key 为 `lit-hub` 的主面板
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: () => bound('panel'), locale: NS,
        }, function LitHubPanelIcon(props) {
          return h(LibraryIcon, { size: props.size, active: props.active })
        }))

        // 主面板本体（keyed；key = 侧栏条目 id）
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS,
        }, function LitHubMainPanel(props) {
          log('info', 'main panel render; uiWorkspace=' + (uiWorkspace ? 'yes' : 'no'))
          return h(Boundary, { tag: 'main' }, h(LitHubPage, { ...props, uiWorkspace, layout, sidebarRight }))
        }))

        // 右栏「论文阅读」页签：PDF 并到右侧，主区留给对话
        ctx.effect(() => {
          try {
            const dispose = ctx.sidebarRightTabs?.register?.({
              id: 'lit-hub-reader', kind: 'lit-hub-reader', priority: 'builtin', title: () => bound('readerTab'),
            })
            const reg = ctx.sidebarRightTabs?.get?.('lit-hub-reader')
            log('info', 'tab-type registered=' + String(!!reg) + ' dispose=' + typeof dispose)
            return () => { try { dispose?.() } catch { /* ignore */ } }
          } catch (err) {
            log('error', 'tab-type register threw: ' + (err && err.message))
            return undefined
          }
        }, 'dsh-lit-hub: reader tab type')
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab', key: 'lit-hub-reader', locale: NS,
        }, ReaderTab))

        // 浮层方案已弃用：并排改为原生右栏页签（宽度由 DSH 自带分栏拖拽控制）

        // 设置 → 文献库
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'dsh-lit-hub', order: 80, label: () => bound('settings'), locale: NS,
        }, function LitHubSettingsSection(props) {
          const [wiz, setWiz] = useState(false)
          return h('div', null,
            h(LitHubSettings, { ...props, uiWorkspace, layout, onWizard: () => setWiz(true) }),
            wiz ? h(OnboardingWizard, {
              state: null,
              onClose: () => setWiz(false),
              onDone: () => setWiz(false),
            }) : null)
        }))
      },
    }
  },
})
