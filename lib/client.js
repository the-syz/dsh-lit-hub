// dsh-lit-hub — BROWSER half. A global panel ("文献库") in the sidebar panel list:
// it opens a real main panel keyed `lit-hub`, plus one settings section for the
// library setup / classification mapping. No chat surface is touched.
//
// Loader contract: id MUST equal the npm package name, React comes from `require`.
window.__ModuleLoader__.load({
  id: 'dsh-lit-hub',
  factory: (require) => {
    const React = require('react')
    const { useState, useEffect, useCallback, useMemo, useRef } = React
    const h = React.createElement
    const reactDom = require('react-dom')
    const createPortal = reactDom && reactDom.createPortal

    const NS = 'dsh-lit-hub'
    const VERSION = 'v1.4.3'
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
      .dlh-modal { width: min(920px, 100%); max-height: calc(100vh - 72px); display: flex; flex-direction: column; background: var(--dsw-alias-bg-base, #fff); border: 1px solid var(--dsw-alias-border-l1, #e5e7eb); border-radius: 12px; box-shadow: 0 18px 48px rgba(0,0,0,.18); overflow: hidden; }
      .dlh-modal-head { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
      .dlh-modal-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px; }
      .dlh-backdrop-center { align-items: center; padding: 24px 16px; }
      .dlh-backdrop-center .dlh-modal { max-height: calc(100vh - 48px); }
      .dlh-modal-sm { width: min(440px, 100%); }
      .dlh-modal-title { flex: 1; font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary, #1f2328); }
      .dlh-meta-table { border: 1px solid var(--dsw-alias-border-l2, #e3e6ea); border-radius: 8px; overflow: hidden; margin-top: 8px; }
.dlh-meta-tr { display: grid; grid-template-columns: 26px 58px minmax(0,1fr) auto; gap: 8px; align-items: center; padding: 7px 10px; border-top: 1px solid var(--dsw-alias-border-l2, #e3e6ea); }
.dlh-meta-tr.dlh-meta-th { border-top: none; background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 4%, transparent); font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dlh-meta-tr:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 3%, transparent); }
.dlh-meta-no { font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dlh-check { width: 14px; height: 14px; accent-color: var(--dsw-alias-brand-primary, #3a6ff8); cursor: pointer; }
.dlh-meta-pick { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dlh-btn-sm { padding: 3px 9px; font-size: 12px; }
      .dlh-meta-skipped { margin-top: 14px; font-size: 13px; }
      .dlh-meta-skipped summary { cursor: pointer; color: var(--dsw-alias-label-secondary); margin-bottom: 8px; }
      .dlh-meta-table-skip .dlh-meta-tr { grid-template-columns: 26px 58px minmax(0,1fr) auto; }
      .dlh-fold { margin-bottom: 6px; }
      .dlh-fold-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dlh-fold-toggle { flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 5px; border: none; background: transparent; color: inherit; font: inherit; font-size: 12px; font-weight: 500; padding: 4px 6px; border-radius: 6px; text-align: left; cursor: pointer; }
      .dlh-fold-toggle:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 5%, transparent); }
      .dlh-fold-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #3a6ff8); outline-offset: -1px; }
      .dlh-fold-chevron { flex: 0 0 auto; width: 12px; text-align: center; font-size: 11px; color: var(--dsw-alias-label-secondary, #6b7280); }
      .dlh-fold-label { min-width: 0; overflow-wrap: anywhere; }
      .dlh-fold-count { flex: 0 0 auto; font-size: 11px; font-weight: 500; line-height: 18px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, #d8dbe0); color: var(--dsw-alias-label-secondary, #6b7280); font-variant-numeric: tabular-nums; }
      .dlh-fold-actions { flex: 0 0 auto; display: inline-flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .dlh-fold-hint { font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary, #6b7280); padding: 2px 6px 4px 23px; }
      .dlh-fold-body { padding-top: 2px; }

.dlh-reqdot { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 9px; background: #e5484d; color: #fff; font-size: 10px; font-weight: 600; line-height: 1; }
.dlh-dotwrap { position: relative; display: inline-flex; }
      /* 「设置」按钮上的必填缺失红点（独立类名，别再和状态圆点 .dlh-dot 撞车） */
      .dlh-reqmark { position: absolute; top: 1px; right: 1px; width: 6px; height: 6px; border-radius: 50%; background: #e5484d; box-shadow: 0 0 0 2px var(--dsw-alias-bg-base, #fff); pointer-events: none; }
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
      .dlh-modal-foot { flex: 0 0 auto; display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding: 12px 16px; border-top: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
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
      .dlh-pop { position: fixed; z-index: 61; max-height: 70vh; overflow: hidden; display: flex; flex-direction: column; background: var(--dsw-alias-bg-base, #fff); border: 1px solid var(--dsw-alias-border-l1, #e5e7eb); border-radius: 10px; box-shadow: 0 12px 32px rgba(0,0,0,.16); }
      .dlh-pop-head { flex: 0 0 auto; padding: 9px 12px 7px; border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
      .dlh-pop-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 6px 6px; }
      .dlh-pop-foot { flex: 0 0 auto; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 10px 12px; border-top: 1px solid var(--dsw-alias-border-l1, #e5e7eb); background: var(--dsw-alias-bg-base, #fff); }
      .dlh-progress-row { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
      .dlh-progress-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-secondary, #6b7280); }
      .dlh-progress-head b { color: inherit; font-weight: 600; }
      .dlh-progress { width: 100%; height: 6px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 9%, transparent); }
      .dlh-progress-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary, #3a6ff8); transition: width .35s ease; }
      .dlh-progress.is-indeterminate .dlh-progress-fill { width: 35% !important; animation: dlh-indeterminate 1.3s ease-in-out infinite; }
      @keyframes dlh-indeterminate { 0% { margin-left: -35%; } 100% { margin-left: 100%; } }
      .dlh-settings-modal { width: min(1080px, 100%); }
      .dlh-settings-wrap { display: flex; flex: 1 1 auto; min-height: 0; overflow: hidden; }
      .dlh-settings-nav { flex: 0 0 148px; display: flex; flex-direction: column; gap: 2px; padding: 10px 8px; border-right: 1px solid var(--dsw-alias-border-l1, #e5e7eb); overflow-y: auto; }
      .dlh-settings-tab { text-align: left; border: none; background: transparent; color: var(--dsw-alias-label-secondary, #6b7280); font: inherit; font-size: 13px; padding: 8px 10px; border-radius: 7px; cursor: pointer; }
      .dlh-settings-tab:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2328) 6%, transparent); }
      .dlh-settings-tab[data-active="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3a6ff8) 12%, transparent); color: var(--dsw-alias-brand-primary, #3a6ff8); font-weight: 600; }
      .dlh-settings-content { flex: 1 1 auto; min-width: 0; overflow-y: auto; padding: 12px 14px; }
      @media (max-width: 640px) {
        .dlh-settings-wrap { flex-direction: column; }
        .dlh-settings-nav { flex: 0 0 auto; flex-direction: row; overflow-x: auto; border-right: none; border-bottom: 1px solid var(--dsw-alias-border-l1, #e5e7eb); }
        .dlh-settings-tab { white-space: nowrap; }
      }
      .dlh-statusdots { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; padding: 3px 2px; margin: -3px -2px; }
      .dlh-menustat { display: flex; align-items: center; gap: 7px; padding: 2.5px 0; font-size: 12px; }
      .dlh-menustat .dlh-dot { flex: 0 0 auto; }
      .dlh-menustat-word { margin-left: auto; font-weight: 600; }
      .dlh-helprow { margin: 5px 0 0; line-height: 1.65; }
      .dlh-helprow b { font-weight: 600; color: var(--dsw-alias-label-primary, #1f2328); }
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

    // 平台状态 → 颜色 + 短词 + 说明（圆点只给颜色，短词放在悬停卡片/详情里）
    // 颜色约定：绿=已办妥（含你决定跳过）、黄=等你决定、红=失败、灰=还没开始
    // status 有两种来源：列表用的是状态字符串，单篇详情用的是原始同步对象（含 decided_at / reason / error）。
    // 这里统一取对象里的 status 字符串，避免把对象当字符串显示成 [object Object] 或误判成「待决定」。
    function syncStatusText(status) {
      if (status && typeof status === 'object') return status.status || null
      return status
    }
    function syncInfo(kind, status, decided) {
      const raw = status
      status = syncStatusText(raw)
      if (decided === undefined && raw && typeof raw === 'object') decided = !!raw.decided_at
      const obs = kind === 'obsidian'
      const zotero = kind === 'zotero'
      const target = obs ? 'Obsidian' : zotero ? 'Zotero' : 'IMA'
      if (decided) return { color: T.ok, word: '已跳过', label: target, text: '你已决定跳过（' + target + '）' }
      if (!status) {
        if (obs) return { color: T.muted, word: '未写入', label: target, text: '还没写入 Obsidian 笔记' }
        return { color: T.muted, word: zotero ? '未同步' : '未上传', label: target, text: '还没同步到 ' + target }
      }
      if (String(status).startsWith('failed')) {
        const head = zotero ? 'Zotero 同步失败：' : obs ? 'Obsidian 写入失败：' : 'IMA 上传失败：'
        return { color: T.err, word: zotero ? '同步失败' : obs ? '写入失败' : '上传失败', label: target, text: head + status }
      }
      if (obs) {
        if (status === 'published') return { color: T.ok, word: '已写入', label: target, text: '已写入 Obsidian 笔记' }
        if (status === 'updated') return { color: T.ok, word: '已写入', label: target, text: '已更新 Obsidian 笔记' }
        if (status === 'removed') return { color: T.muted, word: '已移除', label: target, text: 'Obsidian 笔记已移除' }
        return { color: T.muted, word: String(status), label: target, text: 'Obsidian：' + status }
      }
      if (kind === 'ima') {
        if (status === 'uploaded') return { color: T.ok, word: '已上传', label: target, text: '已上传到 IMA' }
        if (status === 'skipped-duplicate') return { color: T.ok, word: '已有', label: target, text: 'IMA 里已有这一篇' }
        if (status === 'skipped-oversize') return { color: T.warn, word: '待决定', label: target, text: '超过 200MB 上传不了，等你决定' }
        if (status === 'skipped-unsupported-type') return { color: T.warn, word: '待决定', label: target, text: 'IMA 不收这种格式，等你决定' }
        return { color: T.warn, word: '待决定', label: target, text: status }
      }
      if (status === 'verified' || status === 'linked') return { color: T.ok, word: '已关联', label: target, text: 'Zotero 已关联' }
      if (status === 'local-only') return { color: T.warn, word: '待决定', label: target, text: '只在本地 Zotero，等你决定' }
      if (String(status).startsWith('skipped')) return { color: T.warn, word: '待决定', label: target, text: '按规则没建条目，等你决定' }
      return { color: T.muted, word: String(status), label: target, text: String(status) }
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

    // ── 统一状态标签：元数据 / 全文索引 ────────────────────────────────────
    // 颜色约定：绿=办妥，蓝=进行中，黄=缺信息/待处理，红=失败，灰=还没开始/已跳过。
    // 每篇的状态由服务端按既有事实派生（见 dist/status.js），不另存状态文件。
    function stateTone(s) {
      if (s === 'ok' || s === 'indexed' || s === 'done') return T.ok
      if (s === 'failed') return T.err
      if (s === 'missing' || s === 'incomplete') return T.warn
      if (s === 'reading' || s === 'pending' || s === 'tested') return T.brand
      return T.muted
    }
    function stateWord(st) {
      if (!st) return ''
      switch (st.state) {
        case 'ok': return '完整'
        case 'skipped': return '已跳过'
        case 'missing': return '缺'
        case 'incomplete': return '不全'
        case 'indexed': return '已建'
        case 'failed': return '未收录'
        case 'pending': return '排队中'
        case 'none': return '未建'
        case 'unread': return '未读'
        case 'reading': return st.progress ? `${st.progress.done}/${st.progress.total}` : '在读'
        case 'done': return '已读完'
        case 'tested': return '已检验'
        default: return ''
      }
    }
    function StateTag({ st }) {
      if (!st) return null
      const c = stateTone(st.state)
      const word = stateWord(st)
      return h('span', {
        className: 'dlh-tag',
        title: `${st.label}${word ? ' · ' + word : ''}${st.detail ? '\n' + st.detail : ''}${st.full ? '\n' + st.full : ''}`,
        style: { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0 6px', height: 18, borderRadius: 999, border: `1px solid ${c}`, color: c, fontSize: 10.5, lineHeight: '16px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
      },
        h('span', { className: 'dlh-dot', style: { width: 5, height: 5, background: c } }),
        h('span', null, `${st.label || ''} ${word}`.trim()))
    }

    // 一篇文献的统一状态：元数据、全文索引、已启用平台（顺序固定）。
    // 行内圆点、⋯ 菜单与详情都由这一份数据渲染，口径只在这里定义一次。
    const SYNC_IDS = ['zotero', 'ima', 'obsidian']
    function paperStatusItems(state, p) {
      if (!p) return []
      const items = []
      if (p.metaState) {
        items.push({ key: 'meta', label: '元数据', color: stateTone(p.metaState.state), word: stateWord(p.metaState), detail: p.metaState.detail || p.metaState.full || '' })
      }
      if (p.indexState) {
        items.push({ key: 'index', label: '全文索引', color: stateTone(p.indexState.state), word: stateWord(p.indexState), detail: p.indexState.detail || p.indexState.full || '' })
      }
      enabledIds(state || {}).filter((id) => SYNC_IDS.indexOf(id) >= 0).forEach((id) => {
        const raw = p[id]
        const decided = (id === 'zotero' ? p.zoteroDecided : id === 'ima' ? p.imaDecided : false) || !!(raw && typeof raw === 'object' && raw.decided_at)
        const info = syncInfo(id, raw, !!decided)
        const text = info.text || ''
        const word = info.word || ''
        const plain = `${info.label} ${word}`.trim()
        const quiet = !text || text === word || text === plain || (info.color === T.ok && word && text.length <= word.length + 8)
        items.push({ key: id, label: PLATFORM_LABEL[id] || info.label || id, color: info.color, word, detail: quiet ? '' : text })
      })
      return items
    }

    // 行内状态圆点簇：只显示单色点（灰点=还没开始）；具体含义点该行右侧的 ⋯ 看，不做悬停浮层。
    function StatusDots({ items, title }) {
      if (!items || !items.length) return null
      const aria = (title ? title + '：' : '') + items.map((it) => `${it.label} ${it.word || ''}`.trim()).join('，')
      return h('span', { className: 'dlh-statusdots', role: 'img', 'aria-label': aria },
        items.map((it) => h('span', {
          key: it.key,
          className: 'dlh-dot',
          'data-dim': it.color === T.muted ? '1' : '0',
          style: { background: it.color, opacity: it.color === T.muted ? 0.45 : 1 },
        })))
    }

    // 总览收起时的一行摘要：每个分项一个语义色点，最前面再加一个整体状态点。
    // 口号与展开格子一致：绿=全部办妥，蓝=进行中，黄=还有待补/待同步/待决定，红=有失败/未收录，灰=未开始/已跳过。
    // 整体按 红 > 蓝 > 黄 > 灰 > 绿 取最需要留意的一档；全部都是绿才算全库绿。
    function overviewToneColor(tone) {
      if (tone === 'ok') return T.ok
      if (tone === 'err') return T.err
      if (tone === 'warn') return T.warn
      if (tone === 'brand') return T.brand
      return T.muted
    }
    function collapsedOverview(state, starting) {
      const sum = (state && state.statusSummary) || {}
      const jobs = (state && state.jobs) || []
      const meta = sum.meta || {}
      const idx = sum.index || {}
      const busy = (id) => starting === id || jobs.some((j) => j.id === id)
      const parts = []
      const metaTone = busy('meta') ? 'brand'
        : ((meta.missing || 0) + (meta.incomplete || 0) > 0 ? 'warn' : ((meta.ok || 0) > 0 ? 'ok' : 'muted'))
      parts.push({ key: 'meta', tone: metaTone, text: `元数据 ${meta.ok || 0}/${meta.total || 0} 完整` })
      const idxMain = idx.built || idx.indexed ? `${idx.indexed || 0}/${idx.total || 0} 已建` : '还没建索引'
      const idxTone = busy('fulltext') ? 'brand'
        : ((idx.failed || 0) > 0 ? 'err' : ((idx.todo || 0) > 0 ? 'warn' : ((idx.indexed || 0) > 0 ? 'ok' : 'muted')))
      parts.push({ key: 'index', tone: idxTone, text: `索引 ${idxMain}` })
      const syncTotal = sum.total || (state && state.library && state.library.total) || 0
      const syncStats = (state && state.library && state.library.syncStats) || {}
      enabledIds(state || {}).filter((id) => SYNC_IDS.indexOf(id) >= 0).forEach((id) => {
        let p = sum.platforms && sum.platforms[id]
        if (!p && syncStats[id]) {
          const raw = syncStats[id]
          p = { done: raw.present ?? raw.ok ?? 0, ok: raw.ok || 0, failed: raw.failed || 0, pending: raw.pending || 0, decided: raw.decided || 0, duplicate: raw.duplicate || 0, skipped: raw.skipped || 0 }
        }
        if (!p) return
        const jobId = id === 'zotero' ? 'zotero-sync' : id === 'ima' ? 'ima' : null
        const tone = busy(id) || (jobId && busy(jobId)) ? 'brand'
          : ((p.failed || 0) > 0 ? 'err'
            : (((p.skipped || 0) > 0 || (p.pending || 0) > 0) ? 'warn'
              : ((p.done || 0) > 0 ? 'ok' : 'muted')))
        parts.push({ key: id, tone, text: `${PLATFORM_LABEL[id] || id} ${p.done || 0}/${syncTotal}` })
      })
      if (jobs.length) parts.push({ key: 'jobs', tone: 'brand', text: `进行中任务 ${jobs.length}` })
      const tones = parts.map((p) => p.tone)
      const overall = tones.indexOf('err') >= 0 ? 'err'
        : tones.indexOf('brand') >= 0 ? 'brand'
          : tones.indexOf('warn') >= 0 ? 'warn'
            : (tones.length && tones.every((t) => t === 'ok')) ? 'ok' : 'muted'
      return {
        tone: overall,
        color: overviewToneColor(overall),
        parts: parts.map((p) => ({ ...p, color: overviewToneColor(p.tone) })),
      }
    }

    // 通用进度条：有百分比就画确定进度，没数字就画来回滑动的等待条（不假装有进度）。
    function ProgressBar({ percent, stage, detail, indeterminate }) {
      const n = Number(percent)
      const hasNum = Number.isFinite(n)
      const pct = hasNum ? Math.max(0, Math.min(100, Math.round(n))) : 0
      const ind = indeterminate === true || !hasNum
      const head = stage || detail
        ? h('div', { className: 'dlh-progress-head' },
            h('span', null, stage ? h('b', null, stage) : null, stage && detail ? ' · ' : '', detail || ''),
            hasNum && !ind ? h('span', null, pct + '%') : null,
          )
        : null
      return h('div', { className: 'dlh-progress-row' },
        head,
        h('div', {
          className: 'dlh-progress' + (ind ? ' is-indeterminate' : ''),
          role: 'progressbar',
          'aria-label': stage || detail || undefined,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': ind ? undefined : pct,
        }, h('div', { className: 'dlh-progress-fill', style: ind ? undefined : { width: pct + '%' } })),
      )
    }

    // 设置项自动生效：选择/勾选立即提交，文本输入短暂防抖；连续改动串行落盘，卸载时把没发出去的改动补发掉。
    // enabled 用来挡住首屏加载前的空值；run 内部再用签名比对跳过「加载后未改动」的重复提交。
    function useAutoApply(enabled, run, deps, delay) {
      const runRef = useRef(run)
      runRef.current = run
      const timerRef = useRef(null)
      const pendingRef = useRef(false)
      const chainRef = useRef(Promise.resolve())
      const enqueue = () => {
        if (!pendingRef.current) return
        pendingRef.current = false
        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
        const fn = runRef.current
        chainRef.current = chainRef.current.catch(() => {}).then(() => fn()).catch(() => {})
      }
      useEffect(() => {
        if (!enabled) { pendingRef.current = false; clearTimeout(timerRef.current); timerRef.current = null; return undefined }
        pendingRef.current = true
        if (delay > 0) {
          clearTimeout(timerRef.current)
          timerRef.current = setTimeout(enqueue, delay)
          return () => { clearTimeout(timerRef.current); timerRef.current = null }
        }
        enqueue()
        return undefined
      }, (deps || []).concat([enabled, delay]))
      useEffect(() => () => { enqueue() }, [])
    }

    // 首页总览：可折叠。元数据、全文索引与每个已启用的同步平台各带进度条、状态与入口。
    function StatusOverview({ lib, onOpenPlatform, onOpenStatus }) {
      const { state, refresh } = lib
      const [pausing, setPausing] = useState(null)
      const [starting, setStarting] = useState(null)
      const [err, setErr] = useState(null)
      const [collapsed, setCollapsed] = useState(() => {
        try { return localStorage.getItem('lit-hub.ovCollapsed') === '1' } catch { return false }
      })
      const sum = state && state.statusSummary
      const jobs = (state && state.jobs) || []
      const hasJobs = jobs.length > 0
      // 有后台任务（元数据、索引、Zotero/IMA 同步）在跑时定时刷新，跑完了按钮和进度条自己会变
      useEffect(() => {
        if (!hasJobs || typeof refresh !== 'function') return undefined
        const timer = setInterval(() => { refresh() }, 2500)
        return () => clearInterval(timer)
      }, [hasJobs, refresh])
      if (!sum) return null
      const toggleCollapse = () => {
        const next = !collapsed
        setCollapsed(next)
        try { localStorage.setItem('lit-hub.ovCollapsed', next ? '1' : '0') } catch { /* 存不了就算了 */ }
      }
      const togglePause = async (job) => {
        setPausing(job.id); setErr(null)
        try {
          await api('/api/jobs/pause', { id: job.id, paused: !job.paused })
          await refresh()
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setPausing(null)
        }
      }
      const runAction = async (key, fn) => {
        setStarting(key); setErr(null)
        try {
          await fn()
          await refresh()
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setStarting(null)
        }
      }
      const buildMeta = () => runAction('meta', () => api('/api/library/build-meta', {}))
      const buildIndex = () => runAction('index', () => api('/api/fulltext/build', {}))
      const bar = (parts, total) => h('div', {
        style: { display: 'flex', height: 5, borderRadius: 3, overflow: 'hidden', background: T.layer2, margin: '6px 0 5px' },
        title: parts.filter((x) => x.n > 0).map((x) => `${x.label} ${x.n}`).join(' · '),
      }, total > 0 ? parts.filter((x) => x.n > 0).map((x, i) => h('div', {
        key: i,
        style: { flex: `${x.n} 1 0`, background: x.color, opacity: x.color === T.muted ? 0.4 : 1 },
      })) : null)
      const chip = (color, text) => h('span', { key: text, style: { display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' } },
        color ? h('span', { className: 'dlh-dot', style: { width: 5, height: 5, background: color, opacity: color === T.muted ? 0.6 : 1 } }) : null, text)
      const cell = (key, title, main, barNode, chips, action, minW) => h('div', {
        key, style: { flex: `1 1 ${minW || 200}px`, minWidth: minW || 190, padding: '2px 0' },
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
          h('span', { style: { fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' } }, title),
          h('span', { style: { ...S.meta, marginLeft: 'auto', whiteSpace: 'nowrap' } }, main),
          action || null),
        barNode,
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 11, color: T.muted } }, chips))
      const actionBtn = (key, label, busy, fn) => h('button', {
        key,
        type: 'button',
        className: 'dlh-btn',
        style: { padding: '1px 7px', borderRadius: 6, border: `1px solid ${T.brand}`, background: 'transparent', color: T.brand, fontSize: 11, lineHeight: 1.5, fontFamily: 'inherit', cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, whiteSpace: 'nowrap' },
        disabled: busy,
        onClick: fn,
      }, label)
      const meta = sum.meta || {}
      const idx = sum.index || {}
      const metaNeed = (meta.missing || 0) + (meta.incomplete || 0)
      // 只补还没建的；已经抽过但失败的（多半是扫描件没有文字层）重建也不会重抽，不拿按钮误导
      const idxNeed = (idx.todo || 0) > 0
      const metaBusy = starting === 'meta' || jobs.some((j) => j.id === 'meta')
      const idxBusy = starting === 'index' || jobs.some((j) => j.id === 'fulltext')
      const metaChips = [chip(T.warn, `缺 ${meta.missing || 0}`), chip(T.warn, `不全 ${meta.incomplete || 0}`), chip(T.muted, `已跳过 ${meta.skipped || 0}`)]
      const idxChips = [chip(T.err, `未收录 ${idx.failed || 0}`), chip(T.muted, `${idx.built ? '未建' : '未建索引'} ${idx.todo || 0}`)]
      const metaMain = `${meta.ok || 0}/${meta.total || 0} 完整`
      const idxMain = idx.built || idx.indexed ? `${idx.indexed || 0}/${idx.total || 0} 已建` : '还没建索引'
      const metaAction = (metaNeed > 0 || metaBusy) && (meta.total || 0) > 0
        ? actionBtn('meta', metaBusy ? '进行中…' : (meta.ok > 0 ? '补齐' : '建立'), metaBusy, buildMeta)
        : null
      const idxAction = (idxNeed > 0 || idxBusy) && (idx.total || 0) > 0
        ? actionBtn('index', idxBusy ? '进行中…' : ((idx.built || idx.indexed) ? '补齐' : '建立'), idxBusy, buildIndex)
        : null
      // 元数据 / 全文索引的「查看」：和平台卡片一样弹出逐条清单，不再只能看两个数字
      const metaActs = []
      if (metaAction) metaActs.push(metaAction)
      if (onOpenStatus) metaActs.push(actionBtn('view-meta', '查看', false, (e) => onOpenStatus('meta', e && e.currentTarget)))
      const idxActs = []
      if (idxAction) idxActs.push(idxAction)
      if (onOpenStatus) idxActs.push(actionBtn('view-index', '查看', false, (e) => onOpenStatus('index', e && e.currentTarget)))
      // 外部同步平台也放进总览：进度条和元数据/索引同一套口径；格子里能直接触发同步/上传/写入，「查看」进待处理清单。
      const VERB = { zotero: ['已同步', '未同步'], ima: ['已上传', '未上传'], obsidian: ['已写入', '未写入'] }
      const syncTotal = sum.total || (state && state.library && state.library.total) || 0
      const syncStats = (state && state.library && state.library.syncStats) || {}
      const platforms = enabledIds(state).filter((id) => SYNC_IDS.indexOf(id) >= 0).map((id) => {
        const p = sum.platforms && sum.platforms[id]
        if (p) return { id, ...p }
        const raw = syncStats[id]
        if (!raw) return null
        return { id, done: raw.present ?? raw.ok ?? 0, ok: raw.ok || 0, failed: raw.failed || 0, pending: raw.pending || 0, decided: raw.decided || 0, duplicate: raw.duplicate || 0, skipped: raw.skipped || 0 }
      }).filter(Boolean)
      const platformCells = platforms.map((p) => {
        const verb = VERB[p.id]
        const label = PLATFORM_LABEL[p.id] || p.id
        const doneN = p.done || 0
        const main = `${doneN}/${syncTotal} ${verb[0]}`
        const pChips = []
        if (p.failed) pChips.push(chip(T.err, `失败 ${p.failed}`))
        if (p.skipped) pChips.push(chip(T.warn, `待决定 ${p.skipped}`))
        if (p.pending) pChips.push(chip(T.muted, `${verb[1]} ${p.pending}`))
        if (p.decided) pChips.push(chip(T.muted, `已跳过 ${p.decided}`))
        if (!pChips.length) pChips.push(chip(null, '没有待处理'))
        const acts = []
        if (onOpenPlatform) acts.push(actionBtn('view-' + p.id, '查看', false, (e) => onOpenPlatform(p.id, e && e.currentTarget)))
        if (p.id === 'zotero') {
          const busy = starting === 'zotero' || jobs.some((j) => j.id === 'zotero-sync')
          if (busy || (p.failed || 0) + (p.pending || 0) > 0) {
            acts.push(actionBtn('sync-' + p.id, busy ? '同步中' : '同步', busy, () => runAction('zotero', () => api('/api/platform/sync', { platform: 'zotero' }))))
          }
        } else if (p.id === 'ima') {
          const busy = starting === 'ima' || jobs.some((j) => j.id === 'ima')
          if (busy || (p.failed || 0) + (p.pending || 0) > 0) {
            acts.push(actionBtn('upload-' + p.id, busy ? '上传中' : '上传', busy, () => runAction('ima', () => api('/api/platform/sync', { platform: 'ima' }))))
          }
        } else if (p.id === 'obsidian') {
          const busy = starting === 'obsidian'
          acts.push(actionBtn('write-' + p.id, busy ? '写入中' : '写入', busy, () => runAction('obsidian', () => api('/api/obsidian/rebuild', {}))))
        }
        return cell(p.id, label, main,
          bar([{ n: doneN, color: T.ok, label: verb[0] }, { n: p.skipped || 0, color: T.warn, label: '待决定' }, { n: p.failed || 0, color: T.err, label: '失败' }, { n: p.decided || 0, color: T.muted, label: '已跳过' }, { n: p.pending || 0, color: T.muted, label: verb[1] }], syncTotal),
          pChips,
          acts.length ? acts : null,
          240)
      })
      const compact = collapsedOverview(state, starting)
      return h('div', { className: 'dlh-overview', style: { flex: '0 0 auto', padding: '8px 16px', borderBottom: `1px solid ${T.border}`, background: T.layer1, fontSize: 12 } },
        h('button', {
          type: 'button',
          className: 'dlh-btn',
          'aria-expanded': !collapsed,
          title: collapsed ? '展开状态总览' : '收起状态总览',
          onClick: toggleCollapse,
          style: { display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: 0, border: 'none', background: 'transparent', color: T.text, fontFamily: 'inherit', cursor: 'pointer', textAlign: 'left' },
        },
          h('span', { style: { display: 'inline-block', color: T.muted, fontSize: 10, transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform .12s' } }, '▾'),
          h('span', { style: { fontSize: 11.5, fontWeight: 600, color: T.muted } }, '状态总览'),
          collapsed ? h('span', {
            className: 'dlh-ov-compact',
            title: compact.parts.map((p) => p.text).join(' · '),
            style: { display: 'inline-flex', alignItems: 'center', gap: 12, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', flex: '0 1 auto', ...S.meta },
          },
            h('span', { className: 'dlh-dot dlh-ov-all', 'data-tone': compact.tone, style: { flex: '0 0 auto', width: 8, height: 8, background: compact.color, opacity: compact.tone === 'muted' ? 0.55 : 1 } }),
            compact.parts.map((p) => h('span', {
              key: p.key,
              className: 'dlh-ov-seg',
              'data-tone': p.tone,
              style: { display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', color: p.color, opacity: p.tone === 'muted' ? 0.75 : 1, fontWeight: p.tone === 'ok' ? 500 : 600, fontVariantNumeric: 'tabular-nums' },
            },
              h('span', { className: 'dlh-dot', style: { width: 6, height: 6, background: p.color, opacity: p.tone === 'muted' ? 0.55 : 1 } }),
              h('span', null, p.text)))
          ) : null,
          h('span', { style: { ...S.meta, marginLeft: 'auto', flex: '0 0 auto' } }, collapsed ? '展开' : '收起'),
        ),
        collapsed ? null : h('div', { className: 'dlh-overview-grid', style: { display: 'flex', flexWrap: 'wrap', gap: '10px 12px', marginTop: 6 } },
          cell('meta', '元数据', metaMain,
            bar([{ n: meta.ok || 0, color: T.ok, label: '完整' }, { n: (meta.missing || 0) + (meta.incomplete || 0), color: T.warn, label: '缺/不全' }, { n: meta.skipped || 0, color: T.muted, label: '已跳过' }], meta.total || 0),
            metaChips, metaActs.length ? metaActs : null),
          cell('index', '全文索引', idxMain,
            bar([{ n: idx.indexed || 0, color: T.ok, label: '已建' }, { n: idx.failed || 0, color: T.err, label: '未收录' }, { n: idx.todo || 0, color: T.muted, label: '未建' }], idx.total || 0),
            idxChips, idxActs.length ? idxActs : null),
          ...platformCells),
        !collapsed && jobs.length ? h('div', { className: 'dlh-jobs', style: { marginTop: 6 } },
          jobs.map((job) => h('div', { key: job.id, style: { display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0 0', marginTop: 4, borderTop: `1px solid ${T.border}` } },
            h('span', { style: { fontWeight: 600, fontSize: 11.5, whiteSpace: 'nowrap' } }, job.label),
            h('span', { style: { ...S.meta, flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (job.detail || '') + (job.paused ? ' · 已暂停' : '')),
            job.kind === 'pauseable' ? h('button', {
              type: 'button',
              className: 'dlh-btn',
              style: { ...S.btnQuiet, border: `1px solid ${T.border2}`, padding: '1px 8px', fontSize: 11 },
              disabled: pausing === job.id,
              onClick: () => togglePause(job),
            }, pausing === job.id ? '…' : job.paused ? '继续' : '暂停') : null)))
          : null,
        err ? h('div', { style: { color: T.err, fontSize: 11, marginTop: 4 } }, err) : null)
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
            `其中 ${report.flatPapers} 篇平铺在根目录。纳入管理后会自动进入建库向导，读取 PDF 内容判断主题并提取论文标题；确认后才移动并重命名文件。`) : null,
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
                  onClick: () => {
                    if (onRead) onRead({ topic: activeTopic.name, name: p.stem, title: p.title, no: p.no })
                  },
                  onContextMenu: (e) => {
                    if (e && e.preventDefault) e.preventDefault()
                    setMenu({ paper: p, x: (e && e.clientX) || 0, y: (e && e.clientY) || 0 })
                  },
                },
                  h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                    focus && (focus.name === p.name || (focus.no && focus.no === p.no))
                      ? h('span', { style: { ...S.badge, color: T.brand, borderColor: T.brand } }, '在找这篇')
                      : null,
                    h('span', { style: { color: T.muted, fontSize: 11, fontVariantNumeric: 'tabular-nums', flex: '0 0 auto', minWidth: 28 } }, p.no ?? '—'),
                    h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.title),
                    h(StatusDots, { items: paperStatusItems(state, p), title: p.title }),
                    h('button', {
                      type: 'button',
                      className: 'dlh-btn',
                      style: { ...S.btnQuiet, padding: '0 6px', lineHeight: '14px' },
                      title: '状态与操作',
                      onClick: (e) => {
                        if (e && e.stopPropagation) e.stopPropagation()
                        const rect = e && e.currentTarget && e.currentTarget.getBoundingClientRect
                          ? e.currentTarget.getBoundingClientRect()
                          : { left: 0, bottom: 0 }
                        setMenu({ paper: p, x: rect.left, y: rect.bottom })
                      },
                    }, '⋯'),
                  ),
                  h('div', { style: { ...S.paperMeta, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                    h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, fmtBytes(p.size)),
                    isFresh(p) ? h('span', { style: { ...S.badge, color: T.brand, borderColor: T.brand } }, '新') : null,
                  ),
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
              state,
              onClose: () => setMenu(null),
              onChanged: () => refresh(),
              onRead,
            })
          : null,
      )
    }

    // ── 设置：弹窗 ─────────────────────────────────────────────────────────────
    function SettingsModal({ uiWorkspace, layout, onWizard, onClose, initialTab }) {
      useEffect(() => {
        const onKey = (e) => {
          if (e && e.key === 'Escape') onClose()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h('div', { className: 'dlh-backdrop', onClick: onClose },
        h('div', {
          className: 'dlh-modal dlh-settings-modal',
          onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation() },
        },
          h('div', { className: 'dlh-modal-head' },
            h('div', { style: { fontWeight: 600, fontSize: 14 } }, '文献库设置'),
            h('div', { style: { flex: '1 1 auto' } }),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onClose, title: '关闭' }, '×'),
          ),
          h('div', { className: 'dlh-settings-wrap' },
            h(LitHubSettings, { uiWorkspace, layout, onWizard, initialTab }),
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
    // 顺序是硬的：先切主面板（selectPanel(null)）→ 打开会话 → 挂右栏页签。
    function chatFlow(paper, mode) {
      const params = { topic: paper.topic, name: paper.name, title: paper.title, no: paper.no }
      setReaderTab(params)
      const layout = navBridge.layout
      const sidebarRight = navBridge.sidebarRight
      const uiWorkspace = navBridge.uiWorkspace
      const openWhenListed = (sessionId) => {
        if (!uiWorkspace || typeof uiWorkspace.openSession !== 'function') {
          log('error', 'uiWorkspace.openSession unavailable')
          return
        }
        const legacyList = (() => {
          try {
            const list = uiWorkspace.sessions && uiWorkspace.sessions.list
            return list && typeof list.getSnapshot === 'function' ? list : null
          } catch { return null }
        })()
        const openNow = (listed) => {
          try {
            const ret = uiWorkspace.openSession(sessionId)
            if (ret && typeof ret.catch === 'function') {
              ret.catch((err) => log('error', 'openSession rejected: ' + (err && err.message)))
            }
            log('info', 'openSession ' + sessionId + ' listed=' + listed + ' legacyList=' + !!legacyList)
          } catch (err) {
            log('error', 'openSession threw: ' + (err && err.message))
          }
        }
        // DSH 0.4 移除了 uiWorkspace.sessions 列表快照；openSession(id) 自己会切换视图并加载历史，
        // 直接调用即可，避免再空等旧列表出现（以前会白等约 6 秒）。
        if (!legacyList) {
          openNow(false)
          return
        }
        let tries = 40
        const tick = () => {
          let snap = null
          try { snap = legacyList.getSnapshot() } catch { /* ignore */ }
          const listed = !!(snap && ((snap.byId && snap.byId[sessionId]) || (snap.ids && snap.ids.indexOf(sessionId) >= 0)))
          if (listed || --tries <= 0) {
            openNow(listed)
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
      const [loaded, setLoaded] = useState(false);
      useEffect(() => {
        readerNowasmSubs.add(setNowasm);
        return () => { readerNowasmSubs.delete(setNowasm); };
      }, []);
      const src = '/paper-reader/?topic=' + encodeURIComponent(reader.topic) + '&name=' + encodeURIComponent(reader.name) + (reader.page ? '&page=' + encodeURIComponent(reader.page) : '') + (reader.q ? '&q=' + encodeURIComponent(reader.q) : '') + (nowasm ? '&nowasm=1' : '')
      useEffect(() => { setLoaded(false) }, [src])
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
        !loaded
          ? h('div', { style: { padding: '6px 12px' } },
              h(ProgressBar, { stage: '正在打开文献', detail: reader.title || reader.name }))
          : null,
        h('iframe', {
          key: src,
          src,
          title: reader.title || reader.name,
          className: 'dlh-frame',
          onLoad: () => setLoaded(true),
          style: { flex: '1 1 auto', width: '100%', border: 0, borderRadius: 8, background: 'transparent' },
        }),
      )
    }

    function PaperMenu({ paper, topic, topics, state, x, y, onClose, onChanged, onRead }) {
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
          // 操作完重新读一次单篇信息，详情里的状态及时更新
          await api('/api/paper?topic=' + encodeURIComponent(topic) + '&name=' + encodeURIComponent(paper.name))
            .then((r) => setDetail(r))
            .catch(() => {})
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

      const renameToTitle = async () => {
        setBusy(true)
        setMsg(null)
        try {
          const r = await api('/api/paper/rename', { topic, name: paper.name })
          await onChanged()
          if (r.renamed) { onClose(); return }
          setMsg('文件名已经是论文标题')
        } catch (e) {
          setMsg(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      const openFolder = () => {
        api('/api/paper/open-folder', { topic, name: paper.name }).catch((e) => setMsg(String((e && e.message) || e)))
      }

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
      const info = detail ? detail.paper : null
      // 行数据本身已经带齐状态，不用等详情接口返回就能在菜单里列出圆点含义
      const statusItems = paperStatusItems(state, info ? { ...paper, ...info } : paper)
      const height = mode === 'move' ? 190 : mode === 'detail' ? 260 : 450 + (statusItems.length * 22)
      const left = Math.max(8, Math.min((x || 0) + 6, vw - width - 8))
      const top = Math.max(8, Math.min((y || 0) + 4, vh - height - 8))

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

      // 点 ⋯ 直接看到每项的文字状态；原因和报错留在「查看详细状态」与设置里的说明卡片
      const menuStatus = mode === 'menu' && statusItems.length
        ? h('div', { style: { padding: '6px 12px 7px', borderBottom: `1px solid ${T.border}` } },
            statusItems.map((it) => h('div', { key: it.key, className: 'dlh-menustat' },
              h('span', { className: 'dlh-dot', style: { background: it.color, opacity: it.color === T.muted ? 0.5 : 1 } }),
              h('span', { style: { color: T.muted } }, it.label),
              h('span', { className: 'dlh-menustat-word' }, it.word || ''),
            )))
        : null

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
                    statusItems.map((it) => h('div', { key: it.key, style: { display: 'flex', alignItems: 'flex-start', gap: 7, marginBottom: 6 } },
                      h('span', { className: 'dlh-dot', style: { marginTop: 5, background: it.color, opacity: it.color === T.muted ? 0.5 : 1 } }),
                      h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
                        h('div', null,
                          h('span', null, it.label + '：'),
                          h('b', { style: { fontWeight: 600 } }, it.word || '')),
                        it.detail ? h('div', { style: S.paperMeta }, it.detail) : null,
                        it.key === 'zotero' && info.zotero && info.zotero.reason ? h('div', { style: S.paperMeta }, info.zotero.reason) : null,
                        it.key === 'zotero' && info.zotero && info.zotero.error ? h('div', { style: { ...S.paperMeta, color: T.err } }, String(info.zotero.error).slice(0, 240)) : null,
                        it.key === 'ima' && info.ima && info.ima.reason ? h('div', { style: S.paperMeta }, info.ima.reason) : null,
                        it.key === 'obsidian' && info.obsidian && info.obsidian.error ? h('div', { style: { ...S.paperMeta, color: T.err } }, String(info.obsidian.error).slice(0, 240)) : null,
                      ),
                    )),
                    h('div', { style: { ...S.paperMeta, marginTop: 2 } }, (info.size / 1024 / 1024).toFixed(1) + ' MB · ' + ((info.authors || []).join('; ') || '—')),
                    info.study
                      ? h('div', { style: { ...S.paperMeta, marginTop: 6 } },
                          '伴读档案：' + (info.study.total ? '已读 ' + info.study.done + '/' + info.study.total + ' 步' : '已有档案'),
                          info.study.quizzes ? ' · 检验 ' + info.study.quizzes + ' 次' : '',
                          info.study.lastScore != null ? '（最近 ' + info.study.lastScore + '/' + info.study.lastTotal + '）' : '',
                        )
                      : null,
                  )
                : h('div', { style: S.meta }, '正在读取…'),
              h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btn, marginTop: 8 }, onClick: () => setMode('menu') }, '返回'),
            )
          : h('div', { style: { padding: '2px 6px 6px' } },
              item('查看详细状态', () => setMode('detail')),
              item('同步到 Zotero', () => upload('zotero'), { disabled: busy }),
              item('上传到 IMA', () => upload('ima'), { disabled: busy }),
              item('两个都同步', () => upload('both'), { disabled: busy }),
              item('阅读器里打开', openReader),
              item('打开论文所在位置', openFolder),
              item('按论文标题重命名文件', renameToTitle, { disabled: busy }),
              item('移动到别的专题…', () => setMode('move')),
              item('删除（移到回收站）', remove, { danger: true }),
            )

      return h(React.Fragment, null,
        h('div', { className: 'dlh-catcher', onClick: onClose }),
        h('div', { className: 'dlh-pop', style: { left, top, width } },
          head,
          menuStatus,
          body,
          msg ? h('div', { style: { ...S.paperMeta, padding: '0 12px 10px' } }, msg) : null,
        ),
      )
    }

    // ── 同步状态面板（点状态总览里各平台的「查看」打开） ──────────────────────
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

    // 统一的折叠清单：标题/数量始终可见，点标题折叠或展开；逐篇按钮与说明只在展开后出现。
    // 未处理成功的组默认展开，已跳过等已办妥的组默认折叠，用户的手动选择在本次打开期间保留。
    function FoldSection({ label, count, hint, defaultOpen = true, actions, className = '', children }) {
      const [open, setOpen] = useState(!!defaultOpen)
      return h('div', { className: 'dlh-fold ' + className },
        h('div', { className: 'dlh-fold-head' },
          h('button', {
            type: 'button',
            className: 'dlh-fold-toggle',
            'aria-expanded': open,
            title: open ? '收起这一组' : '展开这一组',
            onClick: () => setOpen((v) => !v),
          },
            h('span', { className: 'dlh-fold-chevron', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
            h('span', { className: 'dlh-fold-label' }, label),
            count !== undefined && count !== null ? h('span', { className: 'dlh-fold-count' }, String(count)) : null,
          ),
          actions ? h('div', { className: 'dlh-fold-actions' }, actions) : null,
        ),
        open
          ? h('div', { className: 'dlh-fold-body' },
              hint ? h('div', { className: 'dlh-fold-hint' }, hint) : null,
              children,
            )
          : null,
      )
    }

    function PlatformPanel({ platform, x, y, stats, total, onClose, onChanged }) {
      const label = PLATFORM_LABEL[platform] || platform
      const jobPath = platform === 'ima' ? '/api/ima/job' : platform === 'zotero' ? '/api/zotero/job' : null
      const canSync = platform === 'ima' || platform === 'zotero'
      const [data, setData] = useState(null)
      const [job, setJob] = useState(null)
      const [busy, setBusy] = useState(false)
      const [phase, setPhase] = useState('')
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
          h('div', { className: 'dlh-pop-scroll' },
            !groups.length
              ? h('div', { style: { ...S.meta, padding: '4px 6px 10px' } }, '没有需要处理的文献。')
              : groups.map((g) => h(FoldSection, {
                  key: g.key,
                  label: g.label || g.key,
                  count: (g.items || []).length,
                  hint: g.hint,
                  defaultOpen: g.key !== 'decided',
                }, (g.items || []).map((it, i) => h('div', {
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
                  ))),
                ),
              ),
          h('div', { className: 'dlh-pop-foot' },
            canSync
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || (job && job.running) || !need, onClick: startSync }, '全部处理 ' + need + ' 篇')
              : h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: rebuildAll }, busy ? '重建中…' : '重建全部笔记'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: load }, '重新检查'),
            msg ? h('span', { style: { ...S.meta, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: msg }, msg) : null,
          ),
        ),
      )
    }

    // 总览「元数据」卡片点「查看」：弹出缺记录 / 待补齐的逐篇清单，可直接建立 / 补齐
    function MetaIssuesPanel({ x, y, total, counts, onClose, onChanged, onOpenList }) {
      const [data, setData] = useState(null)
      const [job, setJob] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const wasRunning = useRef(false)

      const load = useCallback(async (refresh) => {
        try {
          setData(await api('/api/library/meta-issues' + (refresh ? '?refresh=1' : '')))
        } catch (err) {
          setMsg(String((err && err.message) || err))
        }
      }, [])

      useEffect(() => { load(false) }, [load])

      const poll = useCallback(async () => {
        try {
          const r = await api('/api/library/backfill-job')
          const j = r && r.job ? r.job : r
          setJob(j)
          if (!j || !j.running) {
            if (wasRunning.current) {
              wasRunning.current = false
              await load(true)
              if (typeof onChanged === 'function') await onChanged()
            }
          }
          return j
        } catch { return null }
      }, [load, onChanged])

      useEffect(() => {
        if (!job || !job.running) return undefined
        const timer = setInterval(poll, 1500)
        return () => clearInterval(timer)
      }, [job, poll])

      const start = async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/library/build-meta', {})
          if (r && r.job) {
            setJob(r.job)
            if (r.job.running) {
              wasRunning.current = true
              setMsg('已开始建立 / 补齐元数据…')
            } else {
              await load(true)
              if (typeof onChanged === 'function') await onChanged()
            }
          }
        } catch (err) {
          setMsg(String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const actOne = async (it, action) => {
        setBusy(true); setMsg('')
        try {
          if (action === 'unskip' || action === 'skip') {
            await api('/api/library/meta-batch', { action, items: [{ topic: it.topic, name: it.name, title: it.title }] })
            setMsg((action === 'unskip' ? '已恢复：' : '已标记为不用补：') + (it.title || it.name))
            await load(true)
            if (typeof onChanged === 'function') await onChanged()
          } else if (action === 'ocr') {
            const r = await api('/api/library/meta-ocr', { topic: it.topic, name: it.name, title: it.title })
            if (r && r.job) {
              setJob(r.job)
              wasRunning.current = !!r.job.running
            }
            setMsg('已开始 OCR 解析：' + (it.title || it.name))
          }
        } catch (err) {
          setMsg('失败：' + String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const c = counts || { ok: 0, missing: 0, incomplete: 0, skipped: 0 }
      const cnt = data && data.counts ? data.counts : c
      const groups = (data && data.groups) || []
      const skippedItems = (data && data.skipped) || []
      const shownGroups = skippedItems.length
        ? groups.concat([{ key: 'skipped', label: '已跳过', hint: '标记为不用补的文献；想重新处理就点「恢复」。', count: skippedItems.length, items: skippedItems }])
        : groups
      const need = (cnt.missing || 0) + (cnt.incomplete || 0)
      const running = !!(job && job.running)
      const progress = (job && job.progress) || {}
      const detail = running
        ? (progress.current || (progress.done !== undefined && progress.total ? `已处理 ${progress.done}/${progress.total} 篇` : '正在处理…'))
        : ''
      const width = 440
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
      const left = Math.max(8, Math.min(x, vw - width - 8))
      const stat = (text, color) => h('span', { style: { fontSize: 11, color, border: '1px solid ' + color, borderRadius: 999, padding: '1px 7px' } }, text)
      const tinyBtn = (text, onClick, title) => h('button', {
        type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 },
        disabled: busy || running, title, onClick,
      }, text)
      const rowActions = (g, it) => {
        if (g.key === 'skipped') return tinyBtn('恢复', () => actOne(it, 'unskip'), '重新放回待补清单')
        if (g.key === 'ocr') return h(React.Fragment, null,
          tinyBtn('OCR 解析', () => actOne(it, 'ocr'), '只解析这一篇'),
          tinyBtn('不用补', () => actOne(it, 'skip'), '以后不再为这篇提醒'),
        )
        if (g.key === 'nonpaper') return tinyBtn('不用补', () => actOne(it, 'skip'), '以后不再为这篇提醒')
        if ((g.key === 'missing' || g.key === 'auto') && typeof onOpenList === 'function') {
          return tinyBtn('逐篇处理', onOpenList, '打开逐篇处理，选择模型或手工补齐')
        }
        return null
      }

      return h(React.Fragment, null,
        h('div', { className: 'dlh-catcher', onClick: onClose }),
        h('div', { className: 'dlh-pop', style: { left, top: y, width, maxHeight: '70vh', display: 'flex', flexDirection: 'column' } },
          h('div', { className: 'dlh-pop-head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('div', { style: { fontWeight: 600, fontSize: 13, flex: '1 1 auto' } }, '元数据 · ' + (cnt.ok || 0) + '/' + (total || 0) + ' 完整'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onClose }, '关闭'),
          ),
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', padding: '8px 12px 10px' } },
            stat('缺记录 ' + (cnt.missing || 0), T.warn),
            stat('不全 ' + (cnt.incomplete || 0), T.warn),
            stat('已跳过 ' + (cnt.skipped || 0), T.muted),
          ),
          running ? h('div', { style: { ...S.meta, padding: '0 12px 8px' } }, '正在补齐元数据 · ' + detail) : null,
          job && job.error ? h('div', { style: { color: T.err, fontSize: 11, padding: '0 12px 8px' } }, String(job.error)) : null,
          h('div', { className: 'dlh-pop-scroll' },
            !data && !msg
              ? h('div', { style: { ...S.meta, padding: '4px 6px 10px' } }, '正在检查…')
              : !shownGroups.length
                ? h('div', { style: { ...S.meta, padding: '4px 6px 10px' } }, need === 0 ? '元数据都完整了，没有待补的文献。' : '没有需要处理的文献。')
                : shownGroups.map((g) => h(FoldSection, {
                    key: g.key,
                    label: g.label || g.key,
                    count: g.count !== undefined ? g.count : (g.items || []).length,
                    hint: g.hint,
                    defaultOpen: g.key !== 'skipped',
                  }, (g.items || []).map((it, i) => h('div', { key: g.key + i, style: { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 6px' } },
                      h('span', { style: { ...S.meta, width: 34, flex: '0 0 auto' } }, it.no ? '#' + it.no : '—'),
                      h('span', { style: { flex: '1 1 auto', minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.title || it.name }, it.title || it.name),
                      it.reason ? h('span', { style: { ...S.meta, fontSize: 11, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.reason }, it.reason) : null,
                      rowActions(g, it),
                    ))),
                  ),
          ),
          h('div', { className: 'dlh-pop-foot' },
            (need > 0 || running) && (total || 0) > 0
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || running, onClick: start }, running ? '补齐中…' : (cnt.ok > 0 ? '一键补齐' : '建立元数据'))
              : null,
            typeof onOpenList === 'function'
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: running, onClick: onOpenList }, '逐篇处理')
              : null,
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: () => load(true) }, '重新检查'),
            msg ? h('span', { style: { ...S.meta, flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: msg }, msg) : null,
          ),
        ),
      )
    }

    // 总览「全文索引」卡片点「查看」：弹出未收录 / 未建的逐篇清单，可直接建立 / 补齐索引
    function IndexIssuesPanel({ x, y, total, onClose, onChanged, onOpenSettings }) {
      const [data, setData] = useState(null)
      const [busy, setBusy] = useState(false)
      const [rowBusy, setRowBusy] = useState('')
      const [msg, setMsg] = useState('')
      const wasBuilding = useRef(false)

      const refreshData = useCallback(async () => {
        try {
          const r = await api('/api/fulltext/issues')
          setData(r)
          if (r && r.building) {
            wasBuilding.current = true
            setMsg('')
          } else if (wasBuilding.current) {
            wasBuilding.current = false
            setMsg(`索引处理完成：已收录 ${r.indexed || 0} 篇` + (r.failed ? `，${r.failed} 篇仍未收录` : ''))
            if (typeof onChanged === 'function') await onChanged()
          }
          return r
        } catch (err) {
          setMsg(String((err && err.message) || err))
          return null
        }
      }, [onChanged])

      useEffect(() => { refreshData() }, [refreshData])

      const building = !!(data && data.building)
      useEffect(() => {
        if (!building) return undefined
        const timer = setInterval(refreshData, 1500)
        return () => clearInterval(timer)
      }, [building, refreshData])

      const start = async (force) => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/fulltext/build', { force: !!force })
          if (r && r.started === false) {
            setMsg('索引任务已经在跑，完成后会自动刷新。')
          } else {
            wasBuilding.current = true
            setMsg('正在准备索引任务…')
          }
          await refreshData()
        } catch (err) {
          setMsg(String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }

      const retryOne = async (it) => {
        const key = it.topic + '/' + it.name
        setRowBusy(key); setMsg('')
        try {
          const r = await api('/api/fulltext/reindex-one', { topic: it.topic, name: it.name })
          if (r && r.started === false) {
            setMsg(r.error || '索引正在建立，稍后再试')
          } else {
            wasBuilding.current = true
            setMsg('已开始重新解析：' + (it.title || it.name))
            await refreshData()
          }
        } catch (err) {
          setMsg('失败：' + String((err && err.message) || err))
        } finally {
          setRowBusy('')
        }
      }

      const d = data || {}
      const indexed = d.indexed || 0
      const failed = d.failed || 0
      const todo = d.todo || 0
      const groups = d.groups || []
      const progress = d.progress || { done: d.done || 0, total: d.total || 0 }
      const jobStage = d.mode === 'fill' ? '正在补齐全文索引' : d.mode === 'retry' ? '正在重新解析' : (d.mode === 'rebuild' ? '正在重建全文索引' : '正在建立全文索引')
      const width = 440
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
      const left = Math.max(8, Math.min(x, vw - width - 8))
      const stat = (text, color) => h('span', { style: { fontSize: 11, color, border: '1px solid ' + color, borderRadius: 999, padding: '1px 7px' } }, text)

      return h(React.Fragment, null,
        h('div', { className: 'dlh-catcher', onClick: onClose }),
        h('div', { className: 'dlh-pop', style: { left, top: y, width, maxHeight: '70vh', display: 'flex', flexDirection: 'column' } },
          h('div', { className: 'dlh-pop-head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('div', { style: { fontWeight: 600, fontSize: 13, flex: '1 1 auto' } }, '全文索引 · ' + indexed + '/' + (total || 0) + ' 已建'),
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onClose }, '关闭'),
          ),
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', padding: '8px 12px 10px' } },
            stat('未收录 ' + failed, failed ? T.err : T.muted),
            stat((building ? '等待收录 ' : '未建 ') + todo, todo ? T.muted : T.muted),
            d.paused ? stat('已暂停', T.warn) : null,
            d.chars ? stat('已抽 ' + d.chars + ' 字', T.muted) : null,
            d.light && d.light.chunks ? stat('轻量解析 ' + d.light.chunk + '/' + d.light.chunks + ' 块', T.brand) : null,
          ),
          building ? h('div', { style: { padding: '0 12px 8px' } },
            h(ProgressBar, {
              percent: progress.total ? Math.round(100 * (progress.done || 0) / progress.total) : undefined,
              stage: jobStage,
              detail: `${progress.done || 0}/${progress.total || 0} 篇`
                + (d.light && d.light.chunks ? ` · 轻量解析第 ${d.light.chunk}/${d.light.chunks} 块：${d.light.state}` : ''),
            }),
          ) : null,
          data && !d.lightEnabled ? h('div', { style: { ...S.meta, padding: '0 12px 8px' } }, '扫描件想在建索引时自动识别？到「设置 → 阅读与伴读 → 扫描件解析」选「MinerU 轻量解析（免 Token）」，再点「补齐索引」。') : null,
          h('div', { className: 'dlh-pop-scroll' },
            !data && !msg
              ? h('div', { style: { ...S.meta, padding: '4px 6px 10px' } }, '正在检查…')
              : !groups.length
                ? h('div', { style: { ...S.meta, padding: '4px 6px 10px' } }, '索引都建好了，没有待处理的文献。')
                : groups.map((g) => h(FoldSection, {
                    key: g.key,
                    label: g.label || g.key,
                    count: g.count !== undefined ? g.count : (g.items || []).length,
                    hint: g.hint,
                    defaultOpen: true,
                  }, (g.items || []).map((it, i) => {
                    const k = it.topic + '/' + it.name
                    const isBusy = rowBusy === k
                    return h('div', { key: g.key + i, style: { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 6px' } },
                      h('span', { style: { ...S.meta, width: 34, flex: '0 0 auto' } }, it.no ? '#' + it.no : '—'),
                      h('span', { style: { flex: '1 1 auto', minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.title || it.name }, it.title || it.name),
                      it.reason ? h('span', { style: { ...S.meta, fontSize: 11, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.reason }, it.reason) : null,
                      h('button', {
                        type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 7px', fontSize: 11 },
                        disabled: busy || building || isBusy || !!rowBusy,
                        onClick: () => retryOne(it),
                      }, isBusy ? '解析中…' : (g.key === 'failed' ? '重新解析' : '建立')),
                    )
                  })),
                ),
          ),
          h('div', { className: 'dlh-pop-foot' },
            (total || 0) > 0 && !building && !d.built
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: () => start(false) }, '建立索引')
              : null,
            (total || 0) > 0 && !building && d.built && (todo > 0 || failed > 0)
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: () => start(false) }, '补齐索引')
              : null,
            (total || 0) > 0 && !building && d.built
              ? h('button', { type: 'button', className: 'dlh-btn', style: busy ? S.btnQuiet : S.btnQuiet, disabled: busy, onClick: () => start(true) }, '重建索引')
              : null,
            building ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: true }, '建立中…') : null,
            typeof onOpenSettings === 'function'
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: onOpenSettings }, '索引设置')
              : null,
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: () => refreshData() }, '重新检查'),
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
      const [phase, setPhase] = useState('')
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
        setBusy(true); setPhase('propose'); setMsg(''); setJob(null)
        try {
          const started = await api('/api/organize/propose', { mode: 'flat' })
          if (started && started.job) setJob(started.job)
          let lastJob = null
          for (let i = 0; i < 300; i += 1) {
            const r = await api('/api/organize/job')
            lastJob = r.job
            setJob(r.job)
            if (!r.job || !r.job.running) break
            await new Promise((res) => setTimeout(res, 400))
          }
          if (lastJob && lastJob.running) { setMsg('生成超时：模型还在跑，稍后点「重新生成」查看结果。'); setBusy(false); return }
          if (lastJob && lastJob.error) { setMsg('生成失败：' + lastJob.error); setBusy(false); return }
          const got = await api('/api/organize/plan')
          const p = got.plan
          if (!p || !p.items || !p.items.length) { setMsg('没生成出方案（可能没有可整理的文献）'); setBusy(false); return }
          setPlan(p)
          const nm = {}
          for (const g of p.groups || []) nm[g.id] = g.name
          setNames(nm)
          setStep('plan')
          setMsg(`方案：${(p.groups || []).length} 组 / ${p.items.length} 篇 · ${p.named_by === 'llm' ? '模型起名' : '关键词命名'}`)
        } catch (e) { setMsg('生成失败：' + e.message) } finally { setBusy(false); setPhase('') }
      }

      const applyNow = async () => {
        if (!plan) return
        setBusy(true); setPhase('apply'); setMsg('正在移动文件…')
        try {
          const groups = (plan.groups || []).map((g) => ({ id: g.id, name: (names[g.id] || g.name || '').trim() }))
          const r = await api('/api/organize/apply', { groups })
          setMoved(r.moved || 0)
          setStep('done')
          setMsg(`整理完成：移动 ${r.moved || 0} 篇` + (r.renamed ? `，其中 ${r.renamed} 篇按论文标题重命名` : '') + (r.failed && r.failed.length ? `，${r.failed.length} 篇失败` : ''))
          if (onDone) onDone(r)
        } catch (e) { setMsg('执行失败：' + e.message) } finally { setBusy(false); setPhase('') }
      }

      const putUnfiled = async () => {
        setBusy(true); setPhase('unfiled'); setMsg('正在放进「未分类」…')
        try {
          const r = await api('/api/organize/unfiled', {})
          setMoved(r.moved || 0)
          setStep('done')
          setMsg(`已放进「未分类」：${r.moved || 0} 篇`)
          if (onDone) onDone(r)
        } catch (e) { setMsg('执行失败：' + e.message) } finally { setBusy(false); setPhase('') }
      }

      const undo = async () => {
        setBusy(true); setPhase('undo'); setMsg('')
        try {
          const r = await api('/api/organize/undo', {})
          setMsg(`已撤销：搬回 ${r.restored || 0} 篇`)
          setStep('organize')
          if (onDone) onDone(r)
        } catch (e) { setMsg('撤销失败：' + e.message) } finally { setBusy(false); setPhase('') }
      }

      const rows = step === 'plan' && plan ? plan.items : []
      const groupCount = (gid) => rows.filter((it) => (it.group || it.suggest) === gid).length
      const prog = job && job.progress ? job.progress : null
      const proposing = phase === 'propose'
      const progressPct = proposing && prog && prog.percent > 0 && prog.percent < 100 ? prog.percent : undefined
      const progressStage = proposing
        ? ((prog && prog.stage) || '正在准备')
        : (phase === 'apply' ? '正在应用并整理' : phase === 'unfiled' ? '正在放进「未分类」' : phase === 'undo' ? '正在撤销整理' : '正在处理')
      const progressDetail = proposing
        ? ((prog && prog.detail) || '正在读取文献、聚类并让模型起名…')
        : ''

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
              h('p', { className: 'dlh-hint' }, '先逐篇读取 PDF 内容：提取论文标题、按正文主题聚类，再让模型起专题名。审完方案后才移动文件，并把本地文件改成「编号-论文标题.pdf」。'),
              h('div', { className: 'dlh-row', style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: propose }, busy ? '正在生成…' : '让模型给分类方案'),
                h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: putUnfiled }, `全部放进「未分类」（${brief.flatCount || 0} 篇）`),
                h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: discover }, '先不动')),
              busy ? h('div', { style: { marginTop: 10 } }, h(ProgressBar, { percent: progressPct, stage: progressStage, detail: progressDetail })) : null)
              : null,

            step === 'plan' && plan ? h('div', null,
              busy ? h('div', { style: { margin: '10px 0' } }, h(ProgressBar, { stage: progressStage, detail: '按修改后的分组名移动 PDF…' })) : null,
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
              h('p', { className: 'dlh-hint' }, '以下题名从 PDF 内容中读取（读不到时才退回文件名），应用时会作为新的本地文件名：'
                + (plan.items.slice(0, 3).map((it) => `${(names[it.group] || it.suggest)} ← ${String(it.title).slice(0, 26)}`).join('；'))))
              : null,

            step === 'done' ? h('div', null,
              busy ? h('div', { style: { margin: '10px 0' } }, h(ProgressBar, { stage: progressStage, detail: '' })) : null,
              h('p', null, msg || `已移动 ${moved} 篇。`),
              h('p', { className: 'dlh-hint' }, '移动是可逆的：设置 → 元数据卡片 → 「撤销整理」可以搬回原位。'))
              : null,

            msg && step !== 'done' ? h('p', { style: { color: /失败|没生成出/.test(msg) ? 'var(--dsw-alias-state-error-primary, #c0392b)' : 'var(--dsw-alias-label-secondary, #666)', fontSize: 12 } }, msg) : null,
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
      const [settingsTab, setSettingsTab] = useState('library')
      const [metaListOpen, setMetaListOpen] = useState(false)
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

      // 有任务在跑时定期刷新状态概览（进度、暂停标记）；任务结束后自动停掉。
      const jobsRunning = !!(state && state.jobs && state.jobs.length)
      useEffect(() => {
        if (!jobsRunning) return undefined
        const timer = setInterval(() => { refresh() }, 2000)
        return () => clearInterval(timer)
      }, [jobsRunning, refresh])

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
          ready ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, title: '在文件管理器中打开本地文献库目录', onClick: () => api('/api/library/open-folder', {}).catch((e) => { try { window.alert('打开文献库位置失败：' + String((e && e.message) || e)) } catch { /* ignore */ } }) }, '打开文献库位置') : null,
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
              onClick: () => { setSettingsTab('library'); setSettingsOpen(true) },
            }, '设置'),
            requiredMissing(state).length ? h('span', { className: 'dlh-reqmark' }) : null,
          ),
        ),
        chip && state ? (chip.kind === 'meta'
          ? h(MetaIssuesPanel, {
              x: chip.x,
              y: chip.y,
              total: state.library.total,
              counts: state.statusSummary && state.statusSummary.meta,
              onClose: () => setChip(null),
              onChanged: refresh,
              onOpenList: () => { setChip(null); setMetaListOpen(true) },
            })
          : chip.kind === 'index'
            ? h(IndexIssuesPanel, {
                x: chip.x,
                y: chip.y,
                total: state.library.total,
                onClose: () => setChip(null),
                onChanged: refresh,
                onOpenSettings: () => { setChip(null); setSettingsTab('index'); setSettingsOpen(true) },
              })
            : h(PlatformPanel, {
                platform: chip.platform,
                x: chip.x,
                y: chip.y,
                stats: (state.library.syncStats || {})[chip.platform],
                total: state.library.total,
                onClose: () => setChip(null),
                onChanged: refresh,
              })) : null,
        drop.busyCount > 0 ? h('div', { style: { ...S.meta, padding: '0 0 8px' } }, `正在放入收件箱（${drop.busyCount} 个文件）…`) : null,
        drop.err ? h('div', { style: { color: T.warn, fontSize: 12, padding: '0 0 8px' } }, drop.err) : null,
        drop.dragging ? h('div', { className: 'dlh-drop' }, '松开即可加入收件箱') : null,
        ready && !inboxMode && !q.trim() ? h(StatusOverview, {
          lib,
          onOpenPlatform: (platform, el) => {
            const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 120, bottom: 120 }
            setChip({ platform, x: r.left, y: r.bottom + 6 })
          },
          onOpenStatus: (kind, el) => {
            const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 120, bottom: 120 }
            setChip({ kind, x: r.left, y: r.bottom + 6 })
          },
        }) : null,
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
              initialTab: settingsTab,
            })
          : null,
        metaListOpen
          ? h(MetaListModal, { onClose: () => setMetaListOpen(false), onDone: () => { refresh() } })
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
            h('div', { style: S.meta }, '把 PDF 拖进这个窗口，或者放进 ' + (state?.inboxPath || (state?.libraryRoot ? state.libraryRoot + '\\收件箱' : '<库根>\\收件箱')) + '。'),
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
      const sigOf = (c) => JSON.stringify({ enabled: c.enabled !== false, categories: c.categories || [], topicKeywords: c.topicKeywords || {} })
      const lastSaved = useRef(null)
      const rootRef = useRef(null)
      const immediateRef = useRef(false)

      useEffect(() => {
        const root = state?.library?.root || null
        const incoming = state?.library?.taxonomyConfig
        if (!incoming) return
        if (!cfg || root !== rootRef.current) {
          rootRef.current = root
          lastSaved.current = sigOf(incoming)
          setCfg(incoming)
        }
      }, [state])

      const apply = async () => {
        if (!cfg) return
        const payload = { enabled: cfg.enabled !== false, categories: cfg.categories, topicKeywords: cfg.topicKeywords }
        const sig = sigOf(payload)
        immediateRef.current = false
        if (sig === lastSaved.current) return
        setBusy(true); setMsg(null)
        try {
          const next = await api('/api/taxonomy', payload)
          lastSaved.current = sig
          setSavedAt(Date.now())
          const srv = next.library?.taxonomyConfig
          if (srv && typeof srv.enabled === 'boolean') setCfg((c) => (c ? { ...c, enabled: srv.enabled } : c))
          if (typeof onSaved === 'function') onSaved()
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }
      useAutoApply(!!cfg, apply, [cfg], immediateRef.current ? 0 : 500)

      if (!cfg) return h('div', { style: S.card }, h('div', { style: { fontWeight: 600 } }, '分类映射'), h('div', { style: S.empty }, '库为空'))

      const allTopicsEarly = (cfg.categories || []).flatMap((cat) => cat.topics || []);
      const noKeywords = allTopicsEarly.filter((t) => !(cfg.topicKeywords && cfg.topicKeywords[t] && cfg.topicKeywords[t].length))
      const counts = {}
      for (const t of (state?.library?.topics ?? [])) counts[t.name] = t.count

      const setEnabled = (on) => { immediateRef.current = true; setCfg((c) => ({ ...c, enabled: on })) }
      const patchCat = (i, patch) => setCfg((c) => ({ ...c, categories: c.categories.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
      const addCat = () => { immediateRef.current = true; setCfg((c) => ({ ...c, categories: [...c.categories, { name: '新大类', topics: [] }] })) }
      const delCat = (i) => { immediateRef.current = true; setCfg((c) => (c.categories.length <= 1 ? c : { ...c, categories: c.categories.filter((_, j) => j !== i) })) }
      const moveTopic = (topic, toCat) => { immediateRef.current = true; setCfg((c) => {
        const categories = c.categories.map((cat) => ({ ...cat, topics: cat.topics.filter((t) => t !== topic) }))
        const target = categories.find((cat) => cat.name === toCat)
        if (target) target.topics = [...target.topics, topic]
        return { ...c, categories }
      }) }
      const setKeywords = (topic, raw) => setCfg((c) => ({
        ...c,
        topicKeywords: { ...c.topicKeywords, [topic]: raw.split(/[,，;；\n]/).map((w) => w.trim()).filter(Boolean) },
      }))

      const fillFromTitles = async () => {
        setBusy(true); setSuggestMsg(null)
        try {
          const r = await api('/api/taxonomy/suggest', {})
          const sug = (r && r.suggestions) || {}
          let added = 0
          immediateRef.current = true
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
          setSuggestMsg(added ? `按标题补了 ${added} 个候选词，已自动应用` : '标题里没找到可用的新词')
        } catch (e) {
          setSuggestMsg(String((e && e.message) || e))
        } finally { setBusy(false) }
      }

      const doRename = async () => {
        if (!renaming) return
        setBusy(true); setMsg(null)
        try {
          const next = await api('/api/topic/rename', { from: renaming, to: renameTo })
          const nextCfg = next.library?.taxonomyConfig
          if (nextCfg) { lastSaved.current = sigOf(nextCfg); setCfg(nextCfg) } else setCfg(cfg)
          setRenaming(null); setRenameTo('')
          setSavedAt(Date.now())
          onSaved?.()
        } catch (e) {
          setMsg({ ok: false, text: String(e.message || e) })
        } finally { setBusy(false) }
      }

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
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: fillFromTitles, title: '从每个专题的标题里统计高频词，填进关键词框并自动应用' }, '从标题提取关键词'),
          noKeywords.length ? h('span', { style: { color: T.muted, fontSize: 12 } }, `还有 ${noKeywords.length} 个专题没有关键词，新入库的文献会落到「其他」`) : null,
          busy ? h('span', { style: { color: T.muted, fontSize: 12 } }, '正在应用…') : null,
          !busy && savedAt && Date.now() - savedAt < 4000 ? h('span', { style: { color: T.ok, fontSize: 12 } }, '已自动应用') : null,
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
    // 逐篇同步管理：设置里的二级弹窗，能力和状态浮层/文献库右键里的同步操作保持一致。
    function SyncManageModal({ platform, onClose, onChanged }) {
      const label = PLATFORM_LABEL[platform] || platform
      const [rows, setRows] = useState(null)
      const [job, setJob] = useState(null)
      const [busy, setBusy] = useState('')
      const [msg, setMsg] = useState('')
      const [filter, setFilter] = useState('all')
      const [q, setQ] = useState('')
      const jobPath = platform === 'ima' ? '/api/ima/job' : platform === 'zotero' ? '/api/zotero/job' : null
      const onChangedRef = useRef(onChanged)
      onChangedRef.current = onChanged

      const load = useCallback(async () => {
        try {
          const s = await api('/api/state')
          const out = []
          for (const t of ((s && s.library && s.library.topics) || [])) {
            for (const p of (t.papers || [])) out.push({ ...p, topic: t.name })
          }
          setRows(out)
        } catch (e) { setMsg('读取失败：' + String((e && e.message) || e)) }
      }, [])
      useEffect(() => { load() }, [load])

      useEffect(() => {
        if (!jobPath || !(job && job.running)) return undefined
        const t = setInterval(async () => {
          try {
            const next = await api(jobPath)
            setJob(next)
            if (!next.running) {
              await load()
              if (onChangedRef.current) onChangedRef.current()
            }
          } catch { /* 下一轮再看 */ }
        }, 1500)
        return () => clearInterval(t)
      }, [job && job.running, jobPath, load])

      const infoOf = (p) => syncInfo(platform, p[platform], p[platform + 'Decided'])
      const running = !!(job && job.running)
      const all = rows || []
      const pending = all.filter((p) => infoOf(p).color !== T.ok)
      const kw = q.trim().toLowerCase()
      const shown = all.filter((p) => {
        if (filter === 'pending' && infoOf(p).color === T.ok) return false
        if (!kw) return true
        return String(p.title || '').toLowerCase().includes(kw) || String(p.name || '').toLowerCase().includes(kw) || String(p.no || '').includes(kw)
      })
      const buckets = { failed: [], todo: [], decided: [], ok: [] }
      for (const p of shown) {
        const info = infoOf(p)
        if (p[platform + 'Decided']) buckets.decided.push(p)
        else if (info.color === T.err) buckets.failed.push(p)
        else if (info.color === T.ok) buckets.ok.push(p)
        else buckets.todo.push(p)
      }
      const okLabel = platform === 'obsidian' ? '已写入' : '已同步'
      const syncGroups = [
        { key: 'failed', label: '失败', hint: '上次没有处理成功，可以展开后逐篇重试。', items: buckets.failed },
        { key: 'todo', label: '待处理', hint: '还没处理；展开后可以逐篇同步，或标记为跳过。', items: buckets.todo },
        { key: 'decided', label: '已跳过', hint: '已手动跳过，不再进入批量；展开后可以逐篇恢复。', items: buckets.decided },
        { key: 'ok', label: okLabel, hint: '已经处理完成，需要时可以展开逐篇重做。', items: buckets.ok },
      ].filter((g) => g.items.length)

      const syncOne = async (p) => {
        const key = p.topic + '/' + p.name
        setBusy(key); setMsg('')
        try {
          if (platform === 'obsidian') {
            const r = await api('/api/platform/sync', { platform: 'obsidian', items: [{ topic: p.topic, name: p.name }] })
            if (r && r.failed && r.failed.length) throw new Error(String(r.failed[0]))
            setMsg('已写入：' + (p.title || p.name))
          } else {
            const r = await api('/api/paper/upload', { topic: p.topic, name: p.name, target: platform })
            const done = platform === 'ima' ? r.ima : r.zotero
            setMsg(label + '：' + ((done && (done.action || done.status)) || '完成'))
          }
          await load()
          if (onChangedRef.current) onChangedRef.current()
        } catch (e) { setMsg('失败：' + String((e && e.message) || e)) }
        finally { setBusy('') }
      }

      const startAll = async (items) => {
        if (!items.length) return
        setBusy('all'); setMsg('')
        try {
          const picked = items.map((p) => ({ topic: p.topic, name: p.name }))
          const r = await api('/api/platform/sync', { platform, items: picked })
          if (platform === 'obsidian') {
            setMsg('已写入 ' + (r.written || 0) + '/' + (r.total || items.length) + ' 篇' + (r.failed && r.failed.length ? '，失败 ' + r.failed.length + ' 篇' : ''))
            await load()
            if (onChangedRef.current) onChangedRef.current()
          } else {
            if (r && r.started === false) {
              setMsg('没有可处理的文献（可能已有同步任务在跑）')
              try { setJob(await api(jobPath)) } catch { /* ignore */ }
              return
            }
            setMsg('已开始：' + (r.total || items.length) + ' 篇')
            setJob({ running: true, total: r.total || items.length, done: 0, current: '' })
          }
        } catch (e) { setMsg('启动失败：' + String((e && e.message) || e)) }
        finally { setBusy('') }
      }

      const decideOne = async (p) => {
        const key = p.topic + '/' + p.name
        const decided = Boolean(p[platform + 'Decided'])
        setBusy(key); setMsg('')
        try {
          await api('/api/paper/decide', { topic: p.topic, name: p.name, platform, decision: decided ? 'retry' : 'skip' })
          setMsg(decided ? '已恢复为待处理' : '已跳过这一篇')
          await load()
          if (onChangedRef.current) onChangedRef.current()
        } catch (e) { setMsg('失败：' + String((e && e.message) || e)) }
        finally { setBusy('') }
      }

      const jp = job || {}
      const totalN = jp.total || 0
      const doneN = jp.done || 0
      const renderRow = (p, idx) => {
        const key = p.topic + '/' + p.name
        const info = infoOf(p)
        const decided = Boolean(p[platform + 'Decided'])
        const rowBusy = busy === key
        return h('div', {
          key,
          style: { display: 'flex', gap: 8, alignItems: 'center', padding: '7px 10px', borderTop: idx ? '1px solid ' + T.border : 'none', opacity: rowBusy ? 0.7 : 1 },
        },
          h('span', { style: { ...S.meta, width: 42, flex: '0 0 auto', fontVariantNumeric: 'tabular-nums' } }, p.no ? '#' + p.no : '—'),
          h('span', { style: { flex: '1 1 auto', minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: p.title || p.name }, p.title || p.name),
          h('span', { style: { ...S.meta, flex: '0 0 auto', padding: '1px 8px', borderRadius: 999, border: '1px solid ' + info.color, color: info.color, fontSize: 11, whiteSpace: 'nowrap' }, title: info.text }, rowBusy ? '处理中…' : info.word),
          h('button', {
            type: 'button', className: 'dlh-btn dlh-btn-sm',
            disabled: !!busy || running,
            onClick: () => syncOne(p),
          }, '同步'),
          platform !== 'obsidian'
            ? h('button', {
                type: 'button', className: 'dlh-btn dlh-btn-sm',
                disabled: !!busy || running,
                title: decided ? '重新放回待处理' : '以后不再为这篇提醒',
                onClick: () => decideOne(p),
              }, decided ? '恢复' : '跳过')
            : null,
        )
      }

      return h('div', { className: 'dlh-backdrop dlh-backdrop-center', style: { zIndex: 1250 } },
        h('div', { className: 'dlh-modal', style: { width: 'min(860px, 100%)' } },
          h('div', { className: 'dlh-modal-head' },
            h('div', { className: 'dlh-modal-title' }, '逐篇同步管理 · ' + label),
            h('button', { className: 'dlh-x', onClick: onClose }, '×'),
          ),
          h('div', { className: 'dlh-modal-body' },
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 } },
              h('span', null, '共 ' + all.length + ' 篇'),
              h('span', { style: { color: pending.length ? T.warn : T.ok } }, '待处理 ' + pending.length + ' 篇'),
              h('span', { style: { ...S.meta, marginLeft: 'auto' } }, '每篇都可以单独同步、跳过或恢复；批量只处理待处理的'),
            ),
            running
              ? h(ProgressBar, {
                percent: totalN ? Math.round(100 * Math.min(doneN, totalN) / totalN) : undefined,
                stage: '正在同步到 ' + label,
                detail: doneN + '/' + (totalN || '?') + (jp.current ? ' · ' + jp.current : ''),
              })
              : null,
            busy && busy !== 'all' && !running
              ? h(ProgressBar, { stage: '正在处理一篇文献', detail: busy })
              : null,
            !running && jp.finishedAt
              ? h('div', { style: { ...S.meta, marginTop: 6 } },
                  '上次同步：成功 ' + (jp.ok || 0) + ' · 失败 ' + (jp.failed || 0)
                  + (jp.errors && jp.errors.length ? ' · ' + jp.errors.slice(0, 2).join('；') : ''))
              : null,
            msg ? h('div', { style: { ...S.meta, marginTop: 6, color: /失败/.test(msg) ? T.err : T.muted } }, msg) : null,
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', margin: '10px 0 6px', flexWrap: 'wrap' } },
              h('button', { type: 'button', className: 'dlh-btn dlh-btn-sm', style: filter === 'all' ? S.btn : S.btnQuiet, onClick: () => setFilter('all') }, '全部 ' + all.length),
              h('button', { type: 'button', className: 'dlh-btn dlh-btn-sm', style: filter === 'pending' ? S.btn : S.btnQuiet, onClick: () => setFilter('pending') }, '待处理 ' + pending.length),
              h('input', { className: 'dlh-input', style: { flex: '1 1 160px', minWidth: 140 }, placeholder: '按标题、编号筛选…', value: q, onChange: (e) => setQ(e.target.value) }),
            ),
            h('div', { style: { maxHeight: '46vh', overflowY: 'auto', border: '1px solid ' + T.border, borderRadius: 8 } },
              !rows
                ? h('div', { style: { ...S.meta, padding: 12 } }, '正在读取文献清单…')
                : shown.length === 0
                  ? h('div', { style: { ...S.meta, padding: 12 } }, '没有符合条件的文献。')
                  : syncGroups.map((g) => h(FoldSection, {
                      key: g.key,
                      label: g.label,
                      count: g.items.length + ' 篇',
                      hint: g.hint,
                      defaultOpen: g.key === 'failed' || g.key === 'todo',
                    }, h('div', { style: { border: '1px solid ' + T.border, borderRadius: 8, overflow: 'hidden', marginTop: 4 } },
                        g.items.map(renderRow),
                      ),
                    )),
            ),
          ),
          h('div', { className: 'dlh-modal-foot', style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', disabled: !!busy || running || !pending.length, onClick: () => startAll(pending) }, running ? '同步中…' : '同步待处理 ' + pending.length + ' 篇'),
            h('button', { type: 'button', className: 'dlh-btn', disabled: !!busy || running, onClick: load }, '重新检查'),
            h('span', { style: { ...S.meta, marginLeft: 'auto' } }, msg && busy ? '' : ''),
            h('button', { type: 'button', className: 'dlh-btn', onClick: onClose }, '关闭'),
          ),
        ),
      )
    }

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
      const [syncOpen, setSyncOpen] = useState(false)
      const sigOf = (v, n, c, t) => JSON.stringify({ vaultPath: v, noteDir: n, copyPdf: c, includeText: t })
      const lastApplied = useRef(sigOf(saved.vaultPath || '', saved.noteDir || '文献笔记', saved.copyPdf === true, saved.includeText === true))
      const immediateRef = useRef(false)

      const vaults = info.vaults || []
      const ready = Boolean(info.ready)
      const status = ready
        ? '已连接 · ' + ((info.vault && info.vault.name) || vaultPath) + (info.installed ? '' : ' · 没检测到 Obsidian 程序，深链会失败')
        : info.installed ? '还没选择 vault' : '没检测到 Obsidian；笔记仍会写盘，深链不可用'

      const apply = async () => {
        const sig = sigOf(vaultPath, noteDir, copyPdf, includeText)
        immediateRef.current = false
        if (sig === lastApplied.current) return
        setBusy(true); setMsg(''); setReport('')
        try {
          const r = await api('/api/settings/obsidian', { vaultPath, noteDir, copyPdf, includeText })
          lastApplied.current = sig
          setMsg('更改已自动应用')
          if (onSaved) await onSaved(r)
        } catch (e) {
          setMsg(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }
      useAutoApply(true, apply, [vaultPath, noteDir, copyPdf, includeText], immediateRef.current ? 0 : 650)

      const rebuild = async () => {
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
      }

      const test = async () => {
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
      }

      return h('div', { style: S.card },
        h('div', { style: { ...S.cardHead, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          'Obsidian',
          h('span', { style: { ...S.paperMeta, fontWeight: 400 } }, status),
        ),
        busy ? h(ProgressBar, { stage: 'Obsidian 正在处理', detail: report || msg || '…' }) : null,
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
                onClick: () => { immediateRef.current = true; setVaultPath(v.path) },
              }, v.name)),
            )
          : null,
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, '笔记目录'),
          h('input', { className: 'dlh-input', style: { flex: 1 }, value: noteDir, onChange: (e) => setNoteDir(e.target.value) }),
        ),
        h('label', { style: { ...S.fieldRow, cursor: 'pointer' } },
          h('input', { type: 'checkbox', checked: copyPdf, onChange: (e) => { immediateRef.current = true; setCopyPdf(e.target.checked) } }),
          h('span', null, '同时把 PDF 复制进 vault 的附件目录'),
        ),
        h('label', { style: { ...S.fieldRow, cursor: 'pointer' } },
          h('input', { type: 'checkbox', checked: includeText, onChange: (e) => { immediateRef.current = true; setIncludeText(e.target.checked) } }),
          h('span', null, '把正文也写进笔记（体积大、重建慢；摘要一直会写）'),
        ),
        h('div', { style: S.actions },
          h('button', { className: 'dlh-btn', disabled: busy || !ready, onClick: rebuild }, busy ? '重建中…' : '重建全部笔记'),
          h('button', { className: 'dlh-btn', disabled: busy || !ready, onClick: test }, '测试打开一篇'),
          h('button', { className: 'dlh-btn', style: S.btnQuiet, onClick: () => setSyncOpen(true) }, '逐篇同步管理…'),
        ),
        h('div', { style: S.paperMeta }, msg || '更改会自动应用。'),
        report ? h('div', { style: S.paperMeta }, report) : null,
        syncOpen
          ? h(SyncManageModal, {
              platform: 'obsidian',
              onClose: () => setSyncOpen(false),
              onChanged: () => { if (onSaved) onSaved() },
            })
          : null,
      )
    }

    function LocalIndexPanel() {
      const [st, setSt] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const wasBuilding = useRef(false)
      const load = useCallback(async () => {
        try {
          const r = await api('/api/fulltext/status')
          setSt(r)
          if (r && r.building) {
            wasBuilding.current = true
          } else if (wasBuilding.current) {
            wasBuilding.current = false
            setMsg({ ok: true, text: `索引处理完成：已收录 ${r.docs || 0}/${r.total || r.docs || 0} 篇` + (r.failedCount ? `，${r.failedCount} 篇仍未收录` : '') })
          }
        } catch (e) { setMsg({ ok: false, text: String((e && e.message) || e) }) }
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
          if (r && r.started === false) setMsg({ ok: false, text: '索引任务已经在跑，完成后会自动刷新。' })
          else { wasBuilding.current = true; setMsg(null) }
        } catch (e) {
          setMsg({ ok: false, text: String((e && e.message) || e) })
        } finally { setBusy(false) }
      }, [])
      const num = (n) => Number(n || 0).toLocaleString('en-US')
      const pct = st && st.total ? Math.min(100, Math.round(100 * (st.done || 0) / st.total)) : 0
      const jobStage = st && st.mode === 'fill' ? '正在补齐全文索引' : st && st.mode === 'retry' ? '正在重新解析' : (st && st.mode === 'rebuild' ? '正在重建全文索引' : '正在建立全文索引')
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
          ? `${jobStage} ${st.done || 0}/${st.total || 0}…`
          : st.built
            ? `已索引 ${st.docs}/${st.total || st.docs} 篇 · ${num(st.chars)} 字符${failed}`
            : '还没有建立全文索引'
      return h('div', { style: { marginTop: 6, fontSize: 12, color: T.muted } },
        h('div', null, status),
        st && st.building
          ? h('div', { style: { margin: '6px 0', maxWidth: 360 } },
              h(ProgressBar, {
                percent: st.total ? pct : undefined,
                stage: jobStage,
                detail: `${st.done || 0}/${st.total || 0} 篇`
                  + (st.light && st.light.chunks ? ` · 轻量解析第 ${st.light.chunk}/${st.light.chunks} 块` : ''),
              }))
          : null,
        st && !st.building && st.failedCount > 0 && st.lightEnabled === false
          ? h('div', { style: { marginTop: 4, color: T.warn } }, `${st.failedCount} 篇扫描件缺文字层未收录：到「阅读与伴读 → 扫描件解析」选择「MinerU 轻量解析（免 Token）」（选好会自动应用），再点「补齐索引」。`)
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
            onClick: () => build(false),
          }, (st && st.building) ? '处理中…' : ((st && st.built) ? '补齐索引' : '建立全文索引')),
          st && st.built ? h('button', {
            type: 'button',
            className: 'dlh-btn',
            style: S.btnQuiet,
            disabled: busy || !!(st && st.building),
            onClick: () => build(true),
          }, '重建索引') : null,
          st && st.glossary && gl
            ? h('button', {
                type: 'button',
                className: 'dlh-btn',
                style: S.btnQuiet,
                disabled: busy || glBusy || !!(st && st.building),
                onClick: () => rebuildGlossary(),
              }, glBusy ? '生成中…' : (gl && gl.built ? '重新生成词表' : '立即生成词表'))
            : null,
        ),
        msg ? h('div', { style: { color: msg.ok ? T.ok : T.err, marginTop: 4 } }, msg.text) : null,
        h('div', { style: { marginTop: 4, lineHeight: 1.5 } }, '首次建立会逐篇抽取 PDF 文字层（扫描件会跳过）。之后点「补齐索引」只处理新增、变化和上次未收录的篇目；「重建索引」才会全量重抽。自动词表会在全文索引完成后自动生成，新增论文入库后也会自动增量更新。'),
      )
    }

    function EmbedSettings({ onSaved }) {
      const [em, setEm] = useState({})
      const [endpoint, setEndpoint] = useState('')
      const [model, setModel] = useState('')
      const [key, setKey] = useState('')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [hydrated, setHydrated] = useState(false)
      const sigOf = (ep, md, k) => JSON.stringify({ endpoint: ep.trim(), model: md.trim(), typed: k ? 'new' : '' })
      const lastApplied = useRef(null)
      const load = useCallback(async () => {
        try {
          const r = await api('/api/reader-settings')
          const e = (r && r.embed) || {}
          const ep = e.endpoint || ''
          const md = e.model || ''
          lastApplied.current = sigOf(ep, md, '')
          setEm(e)
          setEndpoint(ep)
          setModel(md)
          setHydrated(true)
        } catch (err) {
          setMsg('读取失败：' + String((err && err.message) || err))
        }
      }, [])
      useEffect(() => { load() }, [load])
      const apply = async () => {
        if (!hydrated) return
        const typedKey = key.trim()
        const sig = sigOf(endpoint, model, typedKey)
        if (sig === lastApplied.current) return
        setBusy(true); setMsg('')
        try {
          const payload = { endpoint: endpoint.trim(), model: model.trim(), ...(typedKey ? { apiKey: typedKey } : {}) }
          const r = await api('/api/reader-settings', { embed: payload })
          if (!(r && r.ok)) throw new Error('服务没有确认写入')
          lastApplied.current = sigOf(endpoint, model, '')
          if (typedKey) {
            setKey('')
            setEm((e) => ({ ...(e || {}), hasKey: true }))
          }
          setMsg('更改已自动应用')
          if (typeof onSaved === 'function') await onSaved()
        } catch (err) {
          setMsg('应用失败：' + String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }
      useAutoApply(hydrated, apply, [endpoint, model, key], 650)
      const clear = async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/reader-settings', { embed: { clear: true } })
          if (!(r && r.ok)) throw new Error('服务没有确认清除')
          lastApplied.current = sigOf('', '', '')
          setEndpoint(''); setModel(''); setKey(''); setEm({})
          setMsg('已清除')
          if (typeof onSaved === 'function') await onSaved()
        } catch (err) {
          setMsg('清除失败：' + String((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }
      return h('div', { style: S.card },
        h('div', { style: S.cardHead }, '语义检索（可选）'),
        h('div', { style: { ...S.hint, marginBottom: 6 } }, '给全文索引用向量找语义相近的段落；不配也能用关键词搜正文。更改会自动应用，阅读器直接生效。'),
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, '端点'),
          h('input', { className: 'dlh-input', style: S.input, value: endpoint, placeholder: '留空 = 纯关键词检索', onChange: (e) => setEndpoint(e.target.value) }),
        ),
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, '模型'),
          h('input', { className: 'dlh-input', style: S.input, value: model, placeholder: '例如 text-embedding-3-small', onChange: (e) => setModel(e.target.value) }),
        ),
        h('div', { style: S.fieldRow },
          h('span', { style: S.fieldLabel }, 'API Key'),
          h('input', { className: 'dlh-input', style: S.input, type: 'password', value: key, placeholder: em.hasKey ? '已设置，留空不改' : '未设置', onChange: (e) => setKey(e.target.value) }),
        ),
        h('div', { style: S.actions },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy || !em.hasKey && !endpoint && !model, onClick: clear }, '清除'),
          busy ? h('span', { style: { color: T.muted, fontSize: 12 } }, '正在应用…') : null,
          !busy && msg ? h('span', { style: { color: T.muted, fontSize: 12 } }, msg) : null,
        ),
      )
    }

    // 设置 → 索引与检索 → 「逐篇索引管理」二级弹窗：看全部未收录/未建文献，逐篇重新解析，也能暂停/补齐/重建
    function IndexManageModal({ onClose, onOpenReader, onChanged }) {
      const [data, setData] = useState(null)
      const [msg, setMsg] = useState('')
      const [busy, setBusy] = useState(false)
      const [rowBusy, setRowBusy] = useState('')
      const wasBuilding = useRef(false)

      const load = useCallback(async () => {
        try {
          const r = await api('/api/fulltext/issues')
          setData(r)
          if (r && r.building) {
            wasBuilding.current = true
            setMsg('')
          } else if (wasBuilding.current) {
            wasBuilding.current = false
            setMsg(`索引处理完成：已收录 ${r.indexed || 0} 篇` + (r.failed ? `，${r.failed} 篇仍未收录` : ''))
            if (typeof onChanged === 'function') await onChanged()
          }
          return r
        } catch (e) {
          setMsg('读取失败：' + String((e && e.message) || e))
          return null
        }
      }, [onChanged])

      useEffect(() => { load() }, [load])
      const building = !!(data && data.building)
      useEffect(() => {
        if (!building) return undefined
        const t = setInterval(load, 1200)
        return () => clearInterval(t)
      }, [building, load])

      const start = async (force) => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/fulltext/build', { force: !!force })
          if (r && r.started === false) setMsg('索引任务已经在跑，完成后会自动刷新。')
          else { wasBuilding.current = true; setData(r) }
          await load()
        } catch (e) { setMsg(String((e && e.message) || e)) }
        finally { setBusy(false) }
      }

      const retryOne = async (it) => {
        const k = it.topic + '/' + it.name
        setRowBusy(k); setMsg('')
        try {
          const r = await api('/api/fulltext/reindex-one', { topic: it.topic, name: it.name })
          if (r && r.started === false) setMsg(r.error || '索引正在建立，稍后再试')
          else { wasBuilding.current = true; setMsg('已开始重新解析：' + (it.title || it.name)); await load() }
        } catch (e) { setMsg('失败：' + String((e && e.message) || e)) }
        finally { setRowBusy('') }
      }

      const pause = async (paused) => {
        setBusy(true)
        try { await api('/api/jobs/pause', { id: 'fulltext', paused: !!paused }); await load() }
        catch (e) { setMsg(String((e && e.message) || e)) }
        finally { setBusy(false) }
      }

      const d = data || {}
      const groups = d.groups || []
      const total = d.total || 0
      const indexed = d.indexed || 0
      const failed = d.failed || 0
      const todo = d.todo || 0
      const progress = d.progress || { done: d.done || 0, total: d.total || 0 }
      const pct = progress.total ? Math.round(100 * (progress.done || 0) / progress.total) : undefined
      const jobStage = d.mode === 'fill' ? '正在补齐全文索引' : d.mode === 'retry' ? '正在重新解析' : (d.mode === 'rebuild' ? '正在重建全文索引' : '正在建立全文索引')

      return h('div', { className: 'dlh-backdrop dlh-backdrop-center' },
        h('div', { className: 'dlh-modal', style: { width: 'min(780px, 100%)' } },
          h('div', { className: 'dlh-modal-head' },
            h('div', { className: 'dlh-modal-title' }, '全文索引管理'),
            h('button', { className: 'dlh-x', onClick: onClose }, '×'),
          ),
          h('div', { className: 'dlh-modal-body' },
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 } },
              h('span', null, '已收录 ' + indexed + '/' + total + ' 篇'),
              failed ? h('span', { style: { color: T.err } }, '未收录 ' + failed + ' 篇') : null,
              todo ? h('span', { style: { color: T.muted } }, '未建 ' + todo + ' 篇') : null,
              d.chars ? h('span', { style: { color: T.muted } }, '已抽 ' + d.chars + ' 字') : null,
              h('span', { style: { color: d.lightEnabled ? T.ok : T.muted } }, d.lightEnabled ? 'MinerU 轻量解析：已开启' : 'MinerU 轻量解析：未开启'),
              !d.lightEnabled ? h('button', { type: 'button', className: 'dlh-btn', style: { ...S.btnQuiet, padding: '1px 6px' }, onClick: () => { if (typeof onOpenReader === 'function') onOpenReader() } }, '去开启 →') : null,
            ),
            building
              ? h('div', { style: { marginTop: 10 } },
                  h(ProgressBar, {
                    percent: pct,
                    stage: jobStage,
                    detail: `${progress.done || 0}/${progress.total || 0} 篇`
                      + (d.light && d.light.chunks ? ` · 轻量解析第 ${d.light.chunk}/${d.light.chunks} 块：${d.light.state}` : '') + (d.paused ? ' · 已暂停' : ''),
                  }))
              : null,
            msg ? h('div', { style: { fontSize: 12, marginTop: 8, color: T.muted } }, msg) : null,
            h('div', { style: { marginTop: 10 } },
              !data
                ? h('div', { style: S.hint }, '正在检查…')
                : !groups.length
                  ? h('div', { style: S.hint }, '全部文献都已收录，没有待处理的。')
                  : groups.map((g) => h(FoldSection, {
                      key: g.key,
                      label: g.label || g.key,
                      count: g.count !== undefined ? g.count : (g.items || []).length,
                      hint: g.hint,
                      defaultOpen: true,
                    }, (g.items || []).map((it) => {
                        const k = it.topic + '/' + it.name
                        const isBusy = rowBusy === k
                        return h('div', { key: k, style: { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', fontSize: 12 } },
                          h('span', { style: { ...S.meta, width: 34, flex: '0 0 auto' } }, it.no ? '#' + it.no : '—'),
                          h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: (it.topic ? it.topic + ' · ' : '') + (it.title || it.name) }, it.title || it.name),
                          it.topic ? h('span', { style: { ...S.meta, flex: '0 0 auto', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, it.topic) : null,
                          it.reason ? h('span', { style: { ...S.meta, flex: '0 0 auto', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: it.reason }, it.reason) : null,
                          h('button', {
                            type: 'button',
                            className: 'dlh-btn',
                            style: { ...S.btnQuiet, padding: '1px 8px', flex: '0 0 auto' },
                            disabled: busy || building || isBusy || !!rowBusy,
                            onClick: () => retryOne(it),
                          }, isBusy ? '解析中…' : (g.key === 'failed' ? '重新解析' : '建立')),
                        )
                      }))),
            ),
          ),
          h('div', { className: 'dlh-modal-foot' },
            !building && total > 0 && !d.built ? h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: () => start(false) }, '建立索引') : null,
            !building && total > 0 && d.built && (todo > 0 || failed > 0) ? h('button', { type: 'button', className: 'dlh-btn dlh-btn-primary', disabled: busy, onClick: () => start(false) }, '补齐索引') : null,
            !building && total > 0 && d.built ? h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: () => start(true) }, '重建索引') : null,
            building ? h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: () => pause(!d.paused) }, d.paused ? '继续' : '暂停') : null,
            h('button', { type: 'button', className: 'dlh-btn', disabled: busy, onClick: () => load() }, '重新检查'),
            h('button', { type: 'button', className: 'dlh-btn', onClick: onClose }, '关闭'),
          ),
        ),
      )
    }

    // 设置 → 索引与检索：全文索引开关 + 索引状态 / 词表 + 语义检索 + 发现本机服务
    function IndexSettings({ state, onSaved, onOpenReader }) {
      const st = (state && state.platformState) || { index: true }
      const enabled = st.index !== false
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const [manageOpen, setManageOpen] = useState(false)
      const toggle = async (checked) => {
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/platforms', { index: checked })
          if (r && r.platforms) {
            if (hubBus.state) publishHubState({ ...hubBus.state, platforms: r.platforms, platformState: r.platformState })
            if (typeof onSaved === 'function') await onSaved()
          }
        } catch (e) {
          setMsg(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }
      return h(React.Fragment, null,
        h('div', { style: S.card },
          h('div', { style: S.cardHead }, '全文索引'),
            h('div', { style: { ...S.hint, marginBottom: 6 } }, '给整库 PDF 抽取文字层，用来跨库搜正文、定位页码和自动生成术语表；不需要配凭证。扫描件可在「设置 → 阅读与伴读 → 扫描件解析」开启 MinerU 轻量解析（免 Token）。'),
          h('label', { style: { display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 } },
            h('input', { type: 'checkbox', checked: enabled, disabled: busy, onChange: (e) => toggle(e.target.checked) }),
            '启用全文索引',
          ),
          msg ? h('div', { style: { color: T.err, fontSize: 12, marginTop: 6 } }, msg) : null,
        ),
        enabled
          ? h('div', { style: { marginTop: 10, padding: '10px 12px', border: '1px solid ' + T.border, borderRadius: 8 } },
              h(LocalIndexPanel, null),
              h('div', { style: { display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' } },
                h('button', { type: 'button', className: 'dlh-btn', style: S.btn, onClick: () => setManageOpen(true) }, '逐篇索引管理…'),
                h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: () => { if (typeof onOpenReader === 'function') onOpenReader() } }, typeof onOpenReader === 'function' ? '扫描件解析设置 →' : null),
              ),
              manageOpen
                ? h(IndexManageModal, {
                    onClose: () => setManageOpen(false),
                    onOpenReader: () => { setManageOpen(false); if (typeof onOpenReader === 'function') onOpenReader() },
                    onChanged: async () => { if (typeof onSaved === 'function') await onSaved() },
                  })
                : null,
            )
          : h('div', { style: { ...S.card, marginTop: 10 } },
              h('div', { style: S.hint }, '全文索引已关闭：搜索只查标题、作者等元数据，不搜正文。打开上面的开关后可在这里建立索引；已建好的索引文件不会丢。'),
            ),
        enabled ? h('div', { style: { marginTop: 10 } }, h(EmbedSettings, { onSaved })) : null,
        h('div', { style: { marginTop: 10 } }, h(DiscoverCard, { onSaved })),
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
          h('div', { style: { fontWeight: 600 } }, '发现本机服务'),
          h('button', {
            type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy,
            onClick: load,
          }, busy ? '探测中…' : '重新发现'),
        ),
        h('div', { style: { ...S.paperMeta, marginTop: 4 } }, '只读探测本机的 Obsidian、Zotero、IMA，以及 Ollama / LM Studio 嵌入服务；嵌入服务可一键设为语义检索端点，其他工具在「同步与导出」里配置。'),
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
      )
    }

    // 设置里的说明书：主界面只留圆点和按钮；颜色、圆点顺序、每个按钮到底做什么，都写在这里。
    function StatusHelpCard() {
      const line = (lead, rest) => h('div', { className: 'dlh-helprow', style: { ...S.meta, fontSize: 12 } },
        h('b', null, lead + '：'), rest)
      const swatch = (color, label) => h('span', { key: label, style: { display: 'inline-flex', alignItems: 'center', gap: 5, marginRight: 12, whiteSpace: 'nowrap', fontSize: 12, color: T.muted } },
        h('span', { className: 'dlh-dot', style: { background: color, opacity: color === T.muted ? 0.5 : 1 } }), label)
      return h('div', { style: { ...S.card, paddingTop: 10, paddingBottom: 10 } },
        h('details', null,
          h('summary', { style: { cursor: 'pointer', fontSize: 13, fontWeight: 600, outline: 'none' } }, '状态与操作说明'),
          h('div', { style: { marginTop: 6 } },
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px 0', margin: '4px 0 2px' } },
              swatch(T.ok, '已完成'),
              swatch(T.brand, '进行中 / 排队'),
              swatch(T.warn, '缺信息 / 待决定'),
              swatch(T.err, '失败 / 未收录'),
              swatch(T.muted, '未开始 / 已跳过'),
            ),
            line('折叠时的颜色', '收起状态总览后，最前面那枚圆点是全库整体状态：红=有失败或未收录，蓝=有任务正在进行，黄=还有待补、待同步或待决定，灰=有项还没开始或已跳过，绿=全部办妥。后面每个分项各带一枚圆点，数字用同一种颜色：绿=该项全部办妥，蓝=正在进行，黄=还有待办，红=有失败，灰=还没开始或已跳过。'),
            line('圆点', '每行从左到右固定是：元数据、全文索引、已启用的平台（Zotero、IMA、Obsidian），没启用的平台不显示。点该行右侧的 ⋯（或右键）直接看每项的文字状态；进入「查看详细状态」可以看原因、DOI、作者与伴读档案。'),
            h('div', { style: { ...S.meta, fontSize: 12, marginTop: 10, fontWeight: 600, color: T.text } }, '总览里的按钮'),
            line('元数据 建立 / 补齐', '给缺元数据的 PDF 建基础记录，再按 Zotero → PDF 首页 → 联网匹配补齐作者、年份、期刊、DOI；仍缺的会交给当前可用模型识别（会调用模型）。点「查看」可以看还没建基础记录、缺作者/年份等逐篇清单，也能在面板里建立 / 补齐或打开逐篇处理。'),
            line('全文索引 建立 / 补齐', '给整库 PDF 抽正文文字，供跨库搜正文、定位页码；已建好的不重抽，抽不到文字的记为「未收录」。扫描件可在「设置 → 阅读与伴读 → 扫描件解析」选择「MinerU 轻量解析（免 Token）」：单文件超过 10MB 或 20 页会自动切片后逐块识别（只出纯文字），再点「补齐索引」就会自动识别之前未收录的扫描件。也可以在阅读器里用 MinerU 精准解析一次。点「查看」看未收录及原因和还没建的清单，可在面板里建立 / 补齐 / 重建。索引开关、语义检索端点和自动词表都在「设置 → 索引与检索」。'),
            line('Zotero 同步', '把未同步、失败或对不上的文献批量推到 Zotero，每批最多 200 篇；需要先在下方配置并启用 Zotero。'),
            line('IMA 上传', '把未上传或失败的文献加入上传队列；需要先在下方启用 IMA。超限或格式不支持的会列在「查看」的待决定项里，不会自动重试。'),
            line('Obsidian 写入', '按当前设置重写全部文献笔记和索引页（全部更新，不是只写新的）；需要先在下方配置 vault。'),
            line('查看', '元数据、全文索引、各平台都有：「查看」会打开对应的逐篇清单——元数据看缺哪些记录 / 字段，全文索引看哪些未收录及原因、哪些还没建，平台看待处理项（可逐篇重试或跳过）。'),
            line('进行中的任务', '元数据、全文索引、Zotero、IMA 在跑的任务显示在总览下方，完成前会自动刷新；元数据与全文索引可以暂停 / 继续。'),
          )))
    }

    function InboxLocationSetting({ inboxPath, onPick, onSaved }) {
      const [value, setValue] = useState(inboxPath || '')
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const savedRef = useRef(inboxPath || '')
      useEffect(() => {
        if (inboxPath && inboxPath !== savedRef.current) {
          savedRef.current = inboxPath
          setValue(inboxPath)
        }
      }, [inboxPath])

      const apply = async () => {
        const raw = String(value || '').trim()
        if (!raw) {
          setMsg('请输入目录路径，或点「恢复默认位置」')
          return
        }
        if (raw === savedRef.current) { setMsg(''); return }
        setBusy(true)
        setMsg('正在应用…')
        try {
          const r = await api('/api/settings/inbox', { path: raw })
          savedRef.current = r.inboxPath || raw
          setMsg('已自动应用')
          if (onSaved) await onSaved()
        } catch (e) {
          setMsg('应用失败：' + String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }
      useAutoApply(true, apply, [value], 700)

      const choose = async () => {
        setMsg('')
        try {
          const dir = await onPick()
          if (dir) setValue(dir)
        } catch (e) {
          setMsg('选择目录失败：' + String((e && e.message) || e))
        }
      }

      const resetDefault = async () => {
        setBusy(true)
        setMsg('正在恢复默认位置…')
        try {
          const r = await api('/api/settings/inbox', { path: '' })
          savedRef.current = r.inboxPath || ''
          setValue(r.inboxPath || '')
          setMsg('已恢复默认位置')
          if (onSaved) await onSaved()
        } catch (e) {
          setMsg('恢复失败：' + String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      return h(React.Fragment, null,
        h('div', { style: { display: 'flex', gap: 8, padding: '3px 0', fontSize: 12, alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { style: { width: 90, color: T.muted, flex: '0 0 auto' } }, '收件箱位置'),
          h('input', {
            className: 'dlh-input',
            style: { flex: '1 1 230px', minWidth: 170 },
            value,
            placeholder: '文献库目录\\收件箱',
            title: '收件箱位置修改后自动应用并创建目录',
            onChange: (e) => { setMsg(''); setValue(e.target.value) },
            onKeyDown: (e) => { if (e.key === 'Escape') { setValue(savedRef.current); setMsg('') } },
          }),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: choose }, '选择目录…'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: resetDefault, title: '恢复到文献库内的「收件箱」文件夹' }, '恢复默认位置'),
        ),
        h('div', { style: { ...S.meta, paddingLeft: 104, marginTop: 2 } },
          (msg || '默认位于文献库内；修改后 0.7 秒内自动应用并创建目录。') + (inboxPath ? ' 当前：' + inboxPath : '')),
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

      // 设置分成 6 个页签，左侧导航右侧内容；从总览「索引设置」进来可直接定位到索引页
      const tabs = [
        { id: 'library', label: '文献库' },
        { id: 'meta', label: '元数据与分类' },
        { id: 'index', label: '索引与检索' },
        { id: 'sync', label: '同步与导出' },
        { id: 'reader', label: '阅读与伴读' },
        { id: 'help', label: '帮助与说明' },
      ]
      const [tab, setTab] = useState(() => (props.initialTab && tabs.some((t) => t.id === props.initialTab) ? props.initialTab : 'library'))
      if (state?.status !== 'ready') {
        return h('div', { style: { flex: '1 1 auto', overflowY: 'auto', padding: '12px 14px' } }, h(LibrarySetup, { lib }))
      }
      return h(React.Fragment, null,
        h('div', { className: 'dlh-settings-nav', role: 'tablist', 'aria-label': '设置分类' },
          tabs.map((t) => h('button', {
            key: t.id,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === t.id,
            className: 'dlh-settings-tab',
            'data-active': tab === t.id ? 'true' : 'false',
            onClick: () => setTab(t.id),
          }, t.label)),
        ),
        h('div', { className: 'dlh-settings-content', role: 'tabpanel' },
          tab === 'library' ? h(React.Fragment, null,
            h('div', { style: S.card },
            h('div', { style: { fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 } }, '本地文献库', h(ReqBadge, { n: state && state.status === 'ready' ? 0 : 1, title: '还没有选好文献库目录' })),
            reportRow(h('span', null, '库目录', h(ReqStar)), state.libraryRoot),
            h(InboxLocationSetting, { inboxPath: state.inboxPath, onPick: pick, onSaved: refresh }),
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
            h('div', { style: { marginTop: 10 } }, h(StorageCard, null)),
          ) : null,
          tab === 'meta' ? h(React.Fragment, null,
            h(MetaBackfill, { state, onDone: refresh }),
            h('div', { style: { marginTop: 10 } }, h(TaxonomySettings, { state, onSaved: refresh })),
          ) : null,
          tab === 'index' ? h(IndexSettings, { state, onSaved: refresh, onOpenReader: () => setTab('reader') }) : null,
          tab === 'sync' ? h(ToolsSettings, {
            state,
            onSaved: refresh,
            onJump: (item) => {
              window.dispatchEvent(new CustomEvent('lit-hub:focus', { detail: item }))
              if (props.layout && props.layout.selectPanel) props.layout.selectPanel(PANEL_ID)
            },
            categories: state && state.taxonomyConfig && state.taxonomyConfig.categories
              ? state.taxonomyConfig.categories.map((c) => c.name)
              : null,
          }) : null,
          tab === 'reader' ? h(ReaderSettings, { layout: props.layout }) : null,
          tab === 'help' ? h(StatusHelpCard, null) : null,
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
      const [hydrated, setHydrated] = useState(false)
      const sigOf = (lib, xml) => JSON.stringify({ libraryPath: String(lib || '').trim(), xmlPath: String(xml || '').trim() })
      const lastApplied = useRef(null)

      const load = useCallback(async () => {
        try {
          const r = await api('/api/settings/endnote')
          setStatus(r.status || null)
          const s = (r.status && r.status.settings) || {}
          const libPath = s.libraryPath || ''
          const exportPath = s.xmlPath || ''
          lastApplied.current = sigOf(libPath, exportPath)
          setLibraryPath(libPath)
          setXmlPath(exportPath)
          setHydrated(true)
        } catch (e) { setMsg(String((e && e.message) || e)) }
      }, [])
      useEffect(() => { load() }, [load])

      const apply = async () => {
        if (!hydrated) return
        const sig = sigOf(libraryPath, xmlPath)
        if (sig === lastApplied.current) return
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/settings/endnote', { libraryPath, xmlPath })
          setStatus(r.status || null)
          lastApplied.current = sig
          setMsg('更改已自动应用')
          if (onSaved) await onSaved(r)
        } catch (e) { setMsg('应用失败：' + String((e && e.message) || e)) }
        finally { setBusy(false) }
      }
      useAutoApply(hydrated, apply, [libraryPath, xmlPath], 800)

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
        h('div', { style: S.hint }, '新增走 RIS 导入 EndNote；检索 / 对账读 EndNote 导出的 XML。不直写 .enl。路径改完会自动应用。'),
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
          h('button', { className: 'dlh-btn', style: S.btn, disabled: busy, onClick: exportRis }, '导出 RIS'),
          h('button', { className: 'dlh-btn', style: S.btn, disabled: busy, onClick: readXml }, '读取 XML'),
        ),
        busy ? h('div', { style: { ...S.hint, marginTop: 6 } }, '正在应用…') : (msg ? h('div', { style: { ...S.hint, marginTop: 6 } }, msg) : null),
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
      const aiPick = aiModel ? { provider: aiProvider, model: aiModel, effort: aiEffort || undefined } : null

      const j = job || {}
      const p = j.progress || {}
      const stages = (j.result && j.result.stages) || []
      const zotero = stages.find((x) => x.stage === 'zotero')
      const pdf = stages.find((x) => x.stage === 'pdf-doi')
      const cr = stages.find((x) => x.stage === 'crossref-title')
      const running = Boolean(j.running)

      return h('div', { style: S.card },
        h('div', { style: { ...S.cardHead, display: 'flex', alignItems: 'center', gap: 6 } }, '元数据', h(ReqBadge, { n: missing > 0 ? 1 : 0, title: '还有文献缺作者或年份' })),
        h('div', { style: S.hint }, '作者、年份、期刊、DOI 这些字段只用来检索和导出；文件本身不受影响。补齐时先自动查 Zotero → PDF 内嵌 DOI → Crossref / OpenAlex → 内容题名检索 → PDF 创建年份，规则查不到才用 AI 读首页。'),
        h('div', { style: S.rows },
          h('div', null, missing ? `还有 ${missing} 篇缺作者或年份` : '作者、年份都齐了'),
          running
            ? h(ProgressBar, {
              percent: p.total ? Math.round(100 * Math.min(p.done ?? p.tried ?? p.updated ?? 0, p.total) / p.total) : undefined,
              stage: '正在补齐元数据 · ' + (j.stage === 'zotero' ? 'Zotero' : j.stage === 'pdf' ? 'PDF / Crossref' : j.stage === 'ai' ? 'AI 读首页' : j.stage === 'crossref' ? 'Crossref 标题检索' : '全部补齐'),
              detail: `已处理 ${p.done ?? p.tried ?? p.updated ?? 0}/${p.total ?? '?'}` + (p.current ? ` · ${p.current}` : ''),
            })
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
          h('div', { style: { ...S.hint, marginTop: 8 } }, 'AI 补齐：先跑上面的免模型规则，剩下的再用你配置的模型读首页/转录稿，抽作者 / 年份 / 期刊 / DOI，只填空白字段；内容题名还能修复旧的截断标题。扫描件要先在阅读器里转录一次。'),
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
              ? (j.progress && j.progress.current
                ? '正在补齐：' + j.progress.current
                : 'AI 正在处理 ' + (p.tried || 0) + '/' + (p.total || '?') + ' · 已填 ' + (p.updated || 0) + ' 篇')
              : (() => {
                const rr = j.result || {}
                const combined = rr.rulesUpdated !== undefined
                  ? '合计补齐 ' + (rr.updated || 0) + ' 篇（规则自动 ' + (rr.rulesUpdated || 0) + ' 篇 + AI ' + (rr.aiUpdated || 0) + ' 篇）'
                  : 'AI 补齐：填了 ' + (rr.updated || 0) + ' 篇'
                return combined + '；AI 未取到文字 ' + (rr.noText || 0) + ' 篇；AI 失败 ' + (rr.failed || 0) + ' 篇' + (rr.noText ? '（扫描件先在阅读器里转录一次再来）' : '')
              })())
            : null,
          h('div', { style: S.actions },
            h('button', { className: 'dlh-btn', disabled: busy, onClick: () => setListOpen(true) }, '查看列表（' + (missing || 0) + '）'),
            h('span', { style: S.hint }, '逐篇 OCR / AI / 手工 / 不用补 都在列表里'),
          ),
          listOpen
            ? h(MetaListModal, { aiPick, onClose: () => setListOpen(false), onDone: () => { poll(); if (onDone) onDone() } })
            : null,
        ),
      )
    }

    // 手工补齐表单：输入停顿后自动写入，收起/关闭时把未发出的改动补发；保存成功不立刻刷新清单，避免正在编辑的行突然消失。
    function MetaManualForm({ item, onBusy, onSaved }) {
      const [form, setForm] = useState({})
      const [saving, setSaving] = useState(false)
      const [status, setStatus] = useState('')
      const lastApplied = useRef(null)
      const cleanFields = (f) => {
        const out = {}
        for (const k of ['authors', 'year', 'venue', 'doi']) {
          const v = String((f || {})[k] || '').trim()
          if (v) out[k] = v
        }
        return out
      }
      const apply = async () => {
        const fields = cleanFields(form)
        const sig = JSON.stringify(fields)
        if (!Object.keys(fields).length || sig === lastApplied.current) return
        setSaving(true)
        try {
          await api('/api/library/meta-fields', { topic: item.topic, name: item.name, fields })
          lastApplied.current = sig
          setStatus('已自动应用')
          if (typeof onSaved === 'function') onSaved()
        } catch (err) {
          setStatus('应用失败：' + String((err && err.message) || err))
        } finally {
          setSaving(false)
        }
      }
      useAutoApply(true, apply, [form], 900)
      useEffect(() => {
        if (typeof onBusy === 'function') onBusy(saving)
      }, [saving])
      useEffect(() => () => { if (typeof onBusy === 'function') onBusy(false) }, [])
      const field = (k) => form[k] || ''
      const setField = (k, v) => setForm((prev) => ({ ...prev, [k]: v }))
      return h('div', { className: 'dlh-meta-form' },
        h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, '作者'),
          h('input', { className: 'dlh-input', placeholder: '多人用逗号：王东, 田浩', value: field('authors'), onChange: (e) => setField('authors', e.target.value) })),
        h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, '年份'),
          h('input', { className: 'dlh-input', placeholder: '2019', value: field('year'), onChange: (e) => setField('year', e.target.value) })),
        h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, '期刊'),
          h('input', { className: 'dlh-input', placeholder: '工程热物理学报', value: field('venue'), onChange: (e) => setField('venue', e.target.value) })),
        h('div', { className: 'dlh-field' }, h('span', { className: 'dlh-field-label' }, 'DOI'),
          h('input', { className: 'dlh-input', placeholder: '10.xxxx/yyyy', value: field('doi'), onChange: (e) => setField('doi', e.target.value) })),
        h('div', { className: 'dlh-meta-acts' },
          h('span', { style: { ...S.hint, marginRight: 8 } }, saving ? '正在应用…' : (status || '改完自动应用')),
        ),
      )
    }

    function MetaListModal({ onClose, onDone, aiPick }) {
      const [plan, setPlan] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [job, setJob] = useState(null)
      const [sel, setSel] = useState({})
      const [openKey, setOpenKey] = useState('')
      const [manualBusy, setManualBusy] = useState(false)
      const wasRunningRef = useRef(false)
      const openKeyRef = useRef('')
      const dirtyRef = useRef({})
      const closingRef = useRef(false)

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

      // 批处理/单篇任务结束后自动刷新待补清单，避免停在一份过期的列表上。
      useEffect(() => {
        if (job && job.running) { wasRunningRef.current = true; return }
        if (job && !job.running && wasRunningRef.current) {
          wasRunningRef.current = false
          const rr = job.result || {}
          if (job.error) setMsg('补齐失败：' + job.error)
          else if (rr.rulesUpdated !== undefined) setMsg('补齐完成：合计 ' + (rr.updated || 0) + ' 篇（规则自动 ' + (rr.rulesUpdated || 0) + ' 篇 + AI ' + (rr.aiUpdated || 0) + ' 篇）')
          else if (job.stage === 'ai') setMsg('补齐完成：更新 ' + (rr.updated || 0) + ' 篇')
          else if (job.stage === 'ocr') setMsg('OCR 解析完成')
          after()
        }
      }, [job, after])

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

      const ocrOne = (it) => act('/api/library/meta-ocr', { topic: it.topic, name: it.name, title: it.title }, '已开始解析这一篇…')
      const aiOne = (it) => {
        if (!aiPick || !aiPick.model) { setMsg('请先在「元数据」卡片里选择 AI 模型'); return }
        act('/api/library/meta-ai-one', { topic: it.topic, name: it.name, title: it.title, ...aiPick }, '已开始用 AI 补这一篇…')
      }
      const skipOne = (it) => act('/api/library/meta-skip', { topic: it.topic, name: it.name, skip: true }, '已标记为不用补')
      const toggleOpen = (it) => {
        const k = keyOf(it)
        if (openKeyRef.current === k) {
          openKeyRef.current = ''
          setOpenKey('')
          if (dirtyRef.current[k]) { delete dirtyRef.current[k]; after() }
          return
        }
        const prev = openKeyRef.current
        openKeyRef.current = k
        setOpenKey(k)
        if (prev && dirtyRef.current[prev]) { delete dirtyRef.current[prev]; after() }
      }
      const closeModal = () => {
        closingRef.current = true
        openKeyRef.current = ''
        setOpenKey('')
        if (typeof onClose === 'function') onClose()
      }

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
            h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' } },
              g.key === 'ocr'
                ? h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy, onClick: () => ocrOne(it) }, 'OCR')
                : null,
              g.key !== 'nonpaper'
                ? h('button', {
                  className: 'dlh-btn dlh-btn-sm',
                  disabled: busy || running || manualBusy || !aiPick || !aiPick.model,
                  title: aiPick && aiPick.model ? '用当前选择的模型补这一篇' : '请先在上方选择 AI 模型',
                  onClick: () => aiOne(it),
                }, 'AI 补')
                : null,
              h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy, onClick: () => skipOne(it) }, '不用补'),
              h('button', { className: 'dlh-btn dlh-btn-sm', onClick: () => toggleOpen(it) }, opened ? '收起' : '手工补齐'),
            ),
          ),
          opened
            ? h(MetaManualForm, {
              key: k,
              item: it,
              onBusy: setManualBusy,
              onSaved: () => {
                dirtyRef.current[k] = true
                if (closingRef.current) {
                  if (typeof onDone === 'function') onDone()
                  return
                }
                if (openKeyRef.current !== k) {
                  delete dirtyRef.current[k]
                  after()
                }
              },
            })
            : null,
        )
      }

      const groupBlock = (g) => {
        const items = g.items || []
        const chosen = picked(items)
        const allChecked = items.length > 0 && items.every((it) => sel[keyOf(it)])
        const actions = h(React.Fragment, null,
          h('span', { className: 'dlh-meta-pick' }, chosen.length ? '已选 ' + chosen.length + ' 篇' : '未选则整组'),
          g.key === 'ocr'
            ? h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy, onClick: () => batch('ocr', items, 'MinerU 正在解析…') }, 'OCR 解析')
            : null,
          g.key !== 'nonpaper'
            ? h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy, onClick: () => batch('ai', items, '模型正在逐篇读…') }, 'AI 补齐')
            : null,
          h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy, onClick: () => batch('skip', items, '已标记为不用补') }, '标记不用补'),
        )
        return h(FoldSection, {
          key: g.key,
          className: 'dlh-meta-group',
          label: g.label || g.key,
          count: items.length + ' 篇',
          hint: g.hint,
          defaultOpen: true,
          actions,
        },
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
            h('button', { className: 'dlh-x', onClick: closeModal }, '×'),
          ),
          h('div', { className: 'dlh-modal-body' },
            h('div', { style: S.hint }, '勾选几篇再点上面的按钮，没勾就按整组处理。只填空字段，不覆盖已有值。'),
            running
              ? (() => {
                const pr = job.progress || {}
                const cur = pr.done !== undefined ? pr.done : (pr.tried !== undefined ? pr.tried : (pr.updated || 0))
                return h(ProgressBar, {
                  percent: pr.total ? Math.round(100 * Math.min(cur, pr.total) / pr.total) : undefined,
                  stage: pr.current ? '正在补齐元数据 · ' + pr.current : '正在补齐元数据',
                  detail: pr.total ? ('已处理 ' + cur + '/' + pr.total + (pr.current && job.stage !== 'rules' ? ' · ' + pr.current : '')) : (pr.current || '请稍候…'),
                })
              })()
              : null,
            msg ? h('div', { style: S.hint }, msg) : null,
            busy && !running ? h(ProgressBar, { stage: '正在处理', detail: '请稍候…' }) : null,
            groups.map(groupBlock),
            skipped.length
              ? h(FoldSection, {
                key: 'skipped',
                className: 'dlh-meta-group dlh-meta-skipped',
                label: '已标记不用补',
                count: skipped.length + ' 篇',
                hint: '展开后可以逐篇恢复；也可以勾选多篇批量恢复，不勾就恢复全部。',
                defaultOpen: false,
              },
                h('div', { className: 'dlh-meta-head' },
                  h('div', null,
                    h('div', { className: 'dlh-meta-pick' }, picked(skipped).length ? '已选 ' + picked(skipped).length + ' 篇' : '未选则全部'),
                  ),
                  h('div', { className: 'dlh-meta-acts' },
                    h('button', { className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy, onClick: () => batch('unskip', skipped, '已恢复') }, '恢复所选 / 全部'),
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
                    h('span', { style: { textAlign: 'right' } }, '操作'),
                  ),
                  skipped.map((it) => h('div', { key: keyOf(it), className: 'dlh-meta-tr' },
                    h('input', { type: 'checkbox', className: 'dlh-check', checked: Boolean(sel[keyOf(it)]), onChange: () => toggle(it) }),
                    h('span', { className: 'dlh-meta-no' }, it.no ? '#' + it.no : '—'),
                    h('div', { className: 'dlh-meta-main' }, h('div', { className: 'dlh-meta-title' }, it.title)),
                    h('button', {
                      type: 'button', className: 'dlh-btn dlh-btn-sm', disabled: busy || running || manualBusy,
                      title: '把这一篇放回待补清单',
                      onClick: () => batch('unskip', [it], '已恢复'),
                    }, '恢复'),
                  )),
                ),
              )
              : null,
            !plan ? h('div', { style: S.hint }, busy ? '正在读首页文字…' : '') : null,
          ),
          h('div', { className: 'dlh-modal-foot' },
            h('button', { className: 'dlh-btn', disabled: busy, onClick: () => load(true) }, '重新扫描'),
            h('button', { className: 'dlh-btn dlh-btn-primary', onClick: closeModal }, '关闭'),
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
      const [hydrated, setHydrated] = useState(false)
      const lastTr = useRef(null)
      const lastMu = useRef(null)
      const immediateRef = useRef(false)
      const trSig = (ep, md, k) => JSON.stringify({ endpoint: String(ep || '').trim(), model: String(md || '').trim(), typed: String(k || '').trim() ? 'new' : '' })
      const muSig = (mode, base, k) => JSON.stringify({ mode, base: (mode === 'local' || mode === 'cloud') ? String(base || '').trim() : '', typed: String(k || '').trim() ? 'new' : '' })
      const load = () => api('/api/reader-settings').then((r) => {
        const tr = (r && r.translate) || {}
        const mu = (r && r.mineru) || {}
        const mode = mu.mode || 'off'
        const base = mode === 'cloud' ? (mu.cloudBaseUrl || '') : (mode === 'local' ? (mu.localBaseUrl || '') : '')
        lastTr.current = trSig(tr.endpoint || '', tr.model || '', '')
        lastMu.current = muSig(mode, base, '')
        setInfo(r)
        setTrEndpoint(tr.endpoint || '')
        setTrModel(tr.model || '')
        setMuMode(mode)
        setMuBase(base)
        setHydrated(true)
      }).catch(() => setInfo({ error: '读取失败' }))
      useEffect(() => { load() }, [])
      const apply = async () => {
        if (!hydrated) return
        const tSig = trSig(trEndpoint, trModel, trKey)
        const mSig = muSig(muMode, muBase, muKey)
        const patch = {}
        const typedTrKey = trKey.trim()
        const typedMuKey = muKey.trim()
        if (tSig !== lastTr.current) {
          patch.translate = { endpoint: trEndpoint, model: trModel, ...(typedTrKey ? { apiKey: typedTrKey } : {}) }
        }
        if (mSig !== lastMu.current) {
          if (muMode === 'light') patch.mineru = { mode: 'light' }
          else if (muMode === 'off') patch.mineru = { mode: 'off' }
          else if (muMode === 'local') patch.mineru = { mode: 'local', localBaseUrl: muBase, localApiKey: muKey }
          else patch.mineru = { mode: 'cloud', cloudBaseUrl: muBase, cloudApiKey: muKey }
        }
        immediateRef.current = false
        if (!patch.translate && !patch.mineru) return
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/reader-settings', patch)
          if (!(r && r.ok)) throw new Error('服务没有确认写入')
          if (patch.translate) {
            lastTr.current = trSig(trEndpoint, trModel, '')
            if (typedTrKey) {
              setTrKey((v) => v === trKey ? '' : v)
              setInfo((inf) => ({ ...(inf || {}), translate: { ...((inf && inf.translate) || {}), hasKey: true } }))
            }
          }
          if (patch.mineru) {
            lastMu.current = muSig(muMode, muBase, '')
            if (typedMuKey && (muMode === 'local' || muMode === 'cloud')) {
              setMuKey((v) => v === muKey ? '' : v)
            }
            setInfo((inf) => {
              const nextMu = { ...((inf && inf.mineru) || {}) }
              if (muMode === 'local') {
                if (muBase.trim()) nextMu.localBaseUrl = muBase.trim()
                if (typedMuKey) nextMu.hasLocalKey = true
              } else if (muMode === 'cloud') {
                if (muBase.trim()) nextMu.cloudBaseUrl = muBase.trim()
                if (typedMuKey) nextMu.hasCloudKey = true
              }
              return { ...(inf || {}), mineru: nextMu }
            })
          }
          setMsg('更改已自动应用')
        } catch (err) {
          setMsg('应用失败：' + ((err && err.message) || err))
        } finally {
          setBusy(false)
        }
      }
      useAutoApply(hydrated, apply, [trEndpoint, trModel, trKey, muMode, muBase, muKey], immediateRef.current ? 0 : 650)
      const followHarness = async () => {
        setBusy(true); setMsg('')
        try {
          const r = await api('/api/reader-settings', { translate: { clear: true } })
          if (!(r && r.ok)) throw new Error('服务没有确认清除')
          lastTr.current = trSig('', '', '')
          setTrEndpoint(''); setTrModel(''); setTrKey('')
          setInfo((inf) => ({ ...(inf || {}), translate: { ...((inf && inf.translate) || {}), mode: 'harness', endpoint: '', model: '', hasKey: false } }))
          setMsg('已恢复为跟随 Harness')
        } catch (err) { setMsg('操作失败：' + ((err && err.message) || err)) }
        finally { setBusy(false) }
      }
      const tr = (info && info.translate) || {}
      const mu = (info && info.mineru) || {}
      return h('div', { style: S.card },
        h('div', { style: S.cardHead }, '阅读器 · 论文伴读'),
        h('div', { style: S.hint }, '翻译和扫描件解析在这里设，更改会自动应用，阅读器直接生效；语义检索端点在「索引与检索」里。'),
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
            h('input', { className: 'dlh-input', style: S.input, type: 'password', value: trKey, placeholder: tr.hasKey ? '已设置，留空不改' : '未设置', onChange: (e) => setTrKey(e.target.value) }),
          ),
          h('div', { style: S.actions },
            h('button', {
              type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy,
              onClick: followHarness,
            }, '跟随 Harness'),
          ),
          h('div', { style: { fontWeight: 600, marginTop: 8 } }, '扫描件解析（MinerU）'),
          h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '方式'),
            h('select', { className: 'dlh-select', style: S.input, value: muMode, onChange: (e) => {
              const mode = e.target.value
              immediateRef.current = true
              setMuMode(mode)
              setMuBase(mode === 'cloud' ? (mu.cloudBaseUrl || '') : (mode === 'local' ? (mu.localBaseUrl || '') : ''))
              setMuKey('')
            } },
              h('option', { value: 'off' }, '不用（pdf.js 文本层）'),
              h('option', { value: 'light' }, 'MinerU 轻量解析（免 Token）'),
              h('option', { value: 'local' }, '本地 MinerU'),
              h('option', { value: 'cloud' }, '云端 mineru.net'),
            ),
          ),
          muMode === 'light' ? h('div', { style: { ...S.hint, marginTop: 2 } }, '免 Token、免登录，直接调用 mineru.net 官方轻量接口：单文件 ≤10MB、≤20 页，只输出纯文字（不识别图片、复杂表格和公式）。超限的 PDF 会自动按页切片、逐块解析后按顺序合并；结果缓存在文献旁，全文索引和元数据 OCR 共用。') : null,
          muMode === 'off' || muMode === 'light' ? null : h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, '服务地址'),
            h('input', { className: 'dlh-input', style: S.input, value: muBase, placeholder: muMode === 'cloud' ? 'https://mineru.net/api/v4' : 'http://127.0.0.1:8000', onChange: (e) => setMuBase(e.target.value) }),
          ),
          muMode === 'off' || muMode === 'light' ? null : h('div', { style: S.fieldRow },
            h('span', { style: S.fieldLabel }, 'API Key'),
              h('input', { className: 'dlh-input', style: S.input, type: 'password', value: muKey, placeholder: (muMode === 'cloud' ? mu.hasCloudKey : mu.hasLocalKey) ? '已设置，留空不改' : '本地服务可留空', onChange: (e) => setMuKey(e.target.value) }),
          ),
          busy ? h('div', { style: { color: T.muted, fontSize: 12, marginTop: 6 } }, '正在应用…') : (msg ? h('div', { style: { color: T.muted, fontSize: 12, marginTop: 6 } }, msg) : null),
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
      const [syncOpen, setSyncOpen] = useState(false)
      const [hydrated, setHydrated] = useState(false)
      const lastSig = useRef(null)
      const immediateRef = useRef(false)
      const sigOf = (id, key, kb, cat, noteName, noteId, append) => JSON.stringify({
        cid: String(id || '').trim() ? 'new' : '',
        key: String(key || '').trim() ? 'new' : '',
        kb: String(kb || '').trim(),
        cat: Object.keys(cat || {}).sort().reduce((o, k) => { const v = String(cat[k] || '').trim(); if (v) o[k] = v; return o }, {}),
        noteName: String(noteName || '').trim(),
        noteId: String(noteId || '').trim(),
        append: append !== false,
      })

      const load = useCallback(async () => {
        try {
          const d = await api('/api/settings/ima')
          const st = d.settings || {}
          lastSig.current = sigOf('', '', st.kbDefault || '', st.kbByCategory || {}, st.indexNoteName || '', st.indexNoteId || '', st.appendIndex !== false)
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
          setHydrated(true)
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

      const apply = async () => {
        if (!hydrated) return
        const signature = sigOf(clientId, apiKey, kbDefault, byCat, indexNoteName, indexNoteId, appendIndex)
        if (signature === lastSig.current) return
        const typedId = clientId.trim()
        const typedKey = apiKey.trim()
        const payload = {
          ...(typedId ? { clientId: typedId } : {}),
          ...(typedKey ? { apiKey: typedKey } : {}),
          kbDefault, kbByCategory: byCat, indexNoteName, indexNoteId, appendIndex,
        }
        immediateRef.current = false
        setBusy(true); setMsg(null)
        try {
          const r = await api('/api/settings/ima', payload)
          if (!r || !r.settings) throw new Error('服务没有确认写入')
          if (typedId) { setClientId((v) => v === clientId ? '' : v); setHasId(true) }
          if (typedKey) { setApiKey((v) => v === apiKey ? '' : v); setHasKey(true) }
          if (r.ready !== undefined) setReady(Boolean(r.ready))
          const st = r.settings
          setCfg(st)
          lastSig.current = sigOf('', '', st.kbDefault || '', st.kbByCategory || {}, st.indexNoteName || '', st.indexNoteId || '', st.appendIndex !== false)
          setMsg({ ok: true, text: '更改已自动应用' })
        } catch (e) {
          setMsg({ ok: false, text: '应用失败：' + String(e.message || e) })
        } finally { setBusy(false) }
      }
      useAutoApply(hydrated, apply, [clientId, apiKey, kbDefault, byCat, indexNoteName, indexNoteId, appendIndex], immediateRef.current ? 0 : 700)

      const findNote = useCallback(async () => {
        setBusy(true); setMsg(null)
        try {
          const d = await api('/api/settings/ima', { discoverIndex: true, indexNoteName })
          const st = d.settings || {}
          const stName = st.indexNoteName || ''
          const stId = st.indexNoteId || ''
          lastSig.current = sigOf('', '', st.kbDefault || '', st.kbByCategory || {}, stName, stId, st.appendIndex !== false)
          if (d.discovered && d.discovered.note_id) {
            setIndexNoteId(stId || d.discovered.note_id)
            setIndexNoteName(stName || d.discovered.title || indexNoteName)
            setMsg({ ok: true, text: '找到索引笔记' })
          } else if (d.discovered && d.discovered.error) {
            setMsg({ ok: false, text: d.discovered.error })
          } else {
            setMsg({ ok: false, text: '没找到这个名字的笔记' })
          }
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
            placeholder: hasId ? '已设置，留空不改' : 'IMA openapi client id',
            value: clientId, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setClientId(e.target.value),
          }),
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, 'API Key', h(ReqStar)),
          h('input', {
            type: 'password', className: 'dlh-input',
            placeholder: hasKey ? '已设置，留空不改' : 'IMA openapi api key',
            value: apiKey, style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => setApiKey(e.target.value),
          }),
        ),
        h('div', { style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, '默认知识库', h(ReqStar)),
          h('select', {
            className: 'dlh-select', value: kbDefault,
            style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => { immediateRef.current = true; setKbDefault(e.target.value) },
          }, h('option', { value: '' }, '还没选'), optionsFor(kbDefault)),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, disabled: busy, onClick: loadKbs }, '读取知识库'),
        ),
        h('div', { style: { ...S.meta, marginLeft: 92, marginBottom: 8 } }, '按文献大类分流，没单独设的用默认库：'),
        cats.map((cat) => h('div', { key: cat, style: S.row },
          h('span', { style: { ...S.label, flex: '0 0 92px' } }, cat),
          h('select', {
            className: 'dlh-select', value: byCat[cat] || '',
            style: { ...S.input, flex: '1 1 auto' },
            onChange: (e) => { immediateRef.current = true; setByCat({ ...byCat, [cat]: e.target.value }) },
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
            h('input', { type: 'checkbox', checked: appendIndex, onChange: (e) => { immediateRef.current = true; setAppendIndex(e.target.checked) } }),
            '每传一篇就往索引笔记追加一行',
          ),
          indexNoteId ? h('span', { style: { ...S.meta, marginLeft: 'auto' } }, '笔记 ID 已记录') : null,
        ),
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy, onClick: test }, '测试连接'),
          h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: () => setSyncOpen(true) }, '逐篇同步管理…'),
          pending > 0 ? h('span', { style: { ...S.meta, marginLeft: 8 } }, '库里有 ' + pending + ' 篇还没传') : null,
        ),
        busy ? h(ProgressBar, { stage: audit && audit.running ? '正在核对 IMA 已有文献' : '正在与 IMA 通信', detail: msg && msg.text ? msg.text : '' }) : null,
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
        job && job.running
          ? h(ProgressBar, {
              percent: job.total ? Math.round(100 * Math.min(job.done || 0, job.total) / job.total) : undefined,
              stage: '正在上传到 IMA',
              detail: (job.done || 0) + '/' + (job.total || '?') + (job.current ? ' · ' + job.current : ''),
            })
          : job && job.finishedAt
            ? h('div', { style: { ...S.meta, marginTop: 8 } },
                '上次上传：成功 ' + (job.ok || 0) + ' · 跳过 ' + (job.skipped || 0) + ' · 失败 ' + (job.failed || 0))
            : null,
        msg ? h('div', { style: { color: msg.ok ? T.ok : T.err, fontSize: 12, marginTop: 8 } }, msg.text) : null,
        syncOpen
          ? h(SyncManageModal, {
              platform: 'ima',
              onClose: () => setSyncOpen(false),
              onChanged: () => { if (onSynced) onSynced() },
            })
          : null,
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
      const [attachBusy, setAttachBusy] = useState(false)
      const [syncOpen, setSyncOpen] = useState(false)
      const [hydrated, setHydrated] = useState(false)
      const lastSig = useRef(null)
      const immediateRef = useRef(false)
      const sigOf = (key, uid, libType, gid, coll, attach) => JSON.stringify({
        key: String(key || '').trim() ? 'new' : '',
        uid: String(uid || '').trim(),
        libType: libType || 'user',
        gid: String(gid || '').trim(),
        coll: String(coll || '').trim(),
        attach: attach === true,
      })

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
        setAttachBusy(true)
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
        } finally {
          setAttachBusy(false)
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
          lastSig.current = sigOf('', data.settings.userId || '', data.settings.libraryType || 'user', data.settings.groupId || '', data.settings.collection || '', data.settings.pushAttachment === true)
          setCfg(data.settings)
          setCred(data.credentials['zotero.apiKey'])
          setEnv(data.envAvailable)
          setPending(data.pending || 0)
          setUserId((v) => v || data.settings.userId || '')
          setLibraryType(data.settings.libraryType || 'user')
          setGroupId((v) => v || data.settings.groupId || '')
          setCollection((v) => v || data.settings.collection || '')
          setPushAttachment(data.settings.pushAttachment === true)
          setHydrated(true)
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

      const apply = async () => {
        if (!hydrated) return
        const signature = sigOf(apiKey, userId, libraryType, groupId, collection, pushAttachment)
        if (signature === lastSig.current) return
        const typedKey = apiKey.trim()
        const payload = {
          ...(typedKey ? { apiKey: typedKey } : {}),
          userId, libraryType, groupId, collection, pushAttachment,
        }
        immediateRef.current = false
        setBusy(true); setMsg(null)
        try {
          const data = await api('/api/settings/zotero', payload)
          if (!data || !data.settings) throw new Error('服务没有确认写入')
          if (typedKey) setApiKey((v) => v === apiKey ? '' : v)
          setCfg(data.settings)
          setCred(data.credentials['zotero.apiKey'])
          lastSig.current = sigOf('', data.settings.userId || '', data.settings.libraryType || 'user', data.settings.groupId || '', data.settings.collection || '', data.settings.pushAttachment === true)
          setMsg({ ok: true, text: '更改已自动应用' })
        } catch (e) {
          setMsg({ ok: false, text: '应用失败：' + String(e.message || e) })
        } finally { setBusy(false) }
      }
      useAutoApply(hydrated, apply, [apiKey, userId, libraryType, groupId, collection, pushAttachment], immediateRef.current ? 0 : 700)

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
          lastSig.current = sigOf('', data.settings.userId || '', data.settings.libraryType || 'user', data.settings.groupId || '', data.settings.collection || '', data.settings.pushAttachment === true)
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
            placeholder: cred && cred.configured ? `已设置 ${cred.hint}，留空不改` : '粘贴 Zotero API Key',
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
            onChange: (e) => { immediateRef.current = true; setLibraryType(e.target.value) },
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
            onClick: () => { immediateRef.current = true; setCollection(c.name) },
          }, c.name))) : null,
        h('div', { style: { ...S.row, marginTop: 10 } },
          h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: busy || !cred || !cred.configured, onClick: test }, '测试连接'),
          h('span', { style: S.meta }, '更改会自动应用'),
        ),
        h('div', { style: { ...S.card, background: 'transparent', border: '1px solid ' + T.border, marginTop: 10, padding: 12 } },
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 } },
            h('input', { type: 'checkbox', checked: !!pushAttachment, onChange: (e) => { immediateRef.current = true; setPushAttachment(e.target.checked) } }),
            h('span', null, '在 Zotero 里附一个本地文件链接（不复制 PDF）')),
          h('div', { style: S.hint }, '勾上后双击条目能直接打开本地 PDF；链接的是这台机器上的路径，换机器会失效。勾选后自动应用。'),
          h('div', { style: S.row },
            h('button', { type: 'button', className: 'dlh-btn', style: S.btnQuiet, onClick: () => setSyncOpen(true) }, '逐篇同步管理…'),
          ),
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
              ? h('button', { type: 'button', className: 'dlh-btn', style: S.btn, disabled: attachBusy, onClick: attachMissing }, attachBusy ? '补挂中…' : '给已关联的补挂链接')
              : null,
          ),
          busy && !running ? h(ProgressBar, { stage: '正在与 Zotero 通信', detail: msg && msg.text ? msg.text : '' }) : null,
          attachBusy ? h(ProgressBar, { stage: '正在给已关联的文献补挂 PDF 链接', detail: '这一批结束会自动更新结果' }) : null,
          attachMsg ? h('div', { style: { ...S.meta, marginTop: 8 } }, attachMsg) : null,
          linkJob && linkJob.running
            ? h(ProgressBar, {
                percent: linkJob.total ? Math.round(100 * Math.min(linkJob.done || 0, linkJob.total) / linkJob.total) : undefined,
                stage: '正在写入 Zotero 关联',
                detail: `${linkJob.done || 0}/${linkJob.total || '?'} · ${linkJob.current || ''}`,
              })
            : linkJob && linkJob.total
              ? h('div', { style: { ...S.meta, marginTop: 8 } }, `本批：成功 ${linkJob.ok || 0} · 失败 ${linkJob.failed || 0}`)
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
        running
          ? h(ProgressBar, {
              percent: job.total ? Math.round(100 * Math.min(job.done || 0, job.total) / job.total) : undefined,
              stage: '正在推送到 Zotero',
              detail: `${job.done || 0}/${job.total || '?'} · ${job.current || ''}`,
            })
          : job && job.total
            ? h('div', { style: { ...S.meta, marginTop: 10 } },
                `上一批：成功 ${job.ok || 0} · 失败 ${job.failed || 0}${job.errors && job.errors.length ? ' · ' + job.errors.slice(0, 2).join('；') : ''}`)
            : null,
        syncOpen
          ? h(SyncManageModal, {
              platform: 'zotero',
              onClose: () => setSyncOpen(false),
              onChanged: () => { if (onSynced) onSynced() },
            })
          : null,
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
          OnboardingWizard, MetaListModal, StorageCard, ReaderSettings, TaxonomySettings, LitHubPage, LibrarySetup, LitHubSettings, StatusHelpCard, LibraryTree, InboxPanel, ZoteroSettings, ImaSettings, ObsidianSettings, SyncManageModal, EndNoteSettings, SyncDot, syncInfo, syncStatusText, paperStatusItems, StatusDots, collapsedOverview, StatusOverview, Boundary, SearchPanel, SettingsModal, PaperMenu, ToolsSettings, CiteExport, PlatformPanel, ReaderView, DockLayer, LocalIndexPanel, MetaIssuesPanel, IndexIssuesPanel, IndexSettings, EmbedSettings, FoldSection, IndexManageModal, useAutoApply, chatFlow, version: VERSION },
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
