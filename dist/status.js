// 统一文献状态的纯函数层：所有状态都从既有事实（meta / study.json / 全文索引 / 平台同步字段）派生，不另存状态文件。
// 颜色约定与前端一致：灰=还没做，蓝=进行中，绿=办妥，黄=缺信息/待决定，红=失败。

export const SYNC_PLATFORMS = ['zotero', 'ima', 'obsidian'];

const INDEX_REASONS = {
  'no-text': 'PDF 里没有可提取的文字（可能是扫描件）',
  'no-file': 'PDF 文件不在了',
  'read-failed': 'PDF 文件读不出来',
  'encrypted': 'PDF 有密码，读不出文字',
};

export function indexReasonText(reason) {
  const key = String(reason || '').trim();
  if (!key) return '没有可提取的文字';
  if (INDEX_REASONS[key]) return INDEX_REASONS[key];
  // 轻量解析失败时写进来的是已经写好的中文原因（如「第 21-40 页：……超时」），原样展示
  if (/[\u3400-\u9fff]/.test(key)) return key;
  return `没能提取到文字（${key}）`;
}

/** 逐篇元数据状态。 */
export function metaStateOf(p) {
  if (!p || !p.hasMeta) {
    return { state: 'missing', label: '元数据', full: '缺元数据', detail: '还没有元数据，可以用元数据识别或手工补齐' };
  }
  if (p.metaSkipped) {
    return { state: 'skipped', label: '元数据', full: '已跳过', detail: '已标记跳过这篇的元数据补齐' };
  }
  if (p.metaMissing) {
    return { state: 'incomplete', label: '元数据', full: '不完整', detail: '元数据缺作者或年份，待补齐' };
  }
  return { state: 'ok', label: '元数据', full: '完整', detail: p.doi ? `元数据完整 · DOI ${p.doi}` : '元数据完整' };
}

/** 逐篇全文索引状态。ftDoc 来自 fulltextDocStates(root)，没有记录即未收录。 */
export function indexStateOf(ftDoc, { building = false, built = false } = {}) {
  if (ftDoc && ftDoc.indexed) {
    return { state: 'indexed', label: '索引', full: '已建索引', detail: `已建全文索引 · ${ftDoc.pages} 页 · ${ftDoc.chars} 字符` };
  }
  if (ftDoc && ftDoc.failed) {
    return { state: 'failed', label: '索引', full: '未收录', detail: '全文索引未收录：' + indexReasonText(ftDoc.reason) };
  }
  if (building) {
    return { state: 'pending', label: '索引', full: '排队中', detail: '全文索引正在构建，这篇还没轮到' };
  }
  if (built) {
    return { state: 'pending', label: '索引', full: '未收录', detail: '全文索引里还没有这篇（之后重新扫描或重建索引会收录）' };
  }
  return { state: 'none', label: '索引', full: '未建', detail: '还没有建立全文索引' };
}

/** 逐篇伴读状态：读自伴读插件写的 study.json 摘要。 */
export function readStateOf(p) {
  const s = p && p.study;
  const planned = s ? Number(s.planned) || 0 : 0;
  const done = s ? Number(s.done) || 0 : 0;
  const quizzes = s ? Number(s.quizzes) || 0 : 0;
  if (!s || (!planned && !done && !quizzes)) {
    return { state: 'unread', label: '伴读', full: '未读', detail: '还没开始读这篇文献' };
  }
  if (planned > 0 && done >= planned) {
    return {
      state: 'done',
      label: '伴读',
      full: '已读完',
      detail: quizzes ? `已读完（${done}/${planned} 步）· 检验 ${quizzes} 次` : `已读完（${done}/${planned} 步）· 还没检验`,
      progress: { done, total: planned },
      quizzes,
    };
  }
  if (planned > 0) {
    return {
      state: 'reading',
      label: '伴读',
      full: '在读',
      detail: `读到 ${done}/${planned} 步${quizzes ? ` · 检验 ${quizzes} 次` : ''}`,
      progress: { done, total: planned },
      quizzes,
    };
  }
  return {
    state: 'tested',
    label: '伴读',
    full: '已检验',
    detail: `已检验 ${quizzes} 次${s && s.lastScore !== null && s.lastScore !== undefined ? ` · 上次 ${s.lastScore}/${s.lastTotal}` : ''}`,
    quizzes,
  };
}

/** 汇总整个库的状态计数：元数据 / 索引 / 各平台同步（阅读/检验进度只在单篇档案里显示，不计数）。 */
export function summarizeStates({ library, fulltext, ftDocs = new Map() }) {
  const topics = (library && library.topics) || [];
  const meta = { total: 0, ok: 0, missing: 0, incomplete: 0, skipped: 0 };
  const index = { total: 0, built: !!(fulltext && fulltext.built), indexed: 0, failed: 0, todo: 0 };
  for (const t of topics) {
    for (const p of t.papers || []) {
      meta.total += 1;
      const ms = metaStateOf(p);
      if (ms.state === 'ok') meta.ok += 1;
      else if (ms.state === 'skipped') meta.skipped += 1;
      else if (ms.state === 'incomplete') meta.incomplete += 1;
      else meta.missing += 1;

      index.total += 1;
      const doc = ftDocs.get(t.name + '/' + p.stem);
      if (doc && doc.indexed) index.indexed += 1;
      else if (doc && doc.failed) index.failed += 1;
      else index.todo += 1;
    }
  }
  const platforms = {};
  const stats = (library && library.syncStats) || {};
  for (const id of SYNC_PLATFORMS) {
    const s = stats[id] || {};
    platforms[id] = {
      done: s.present || 0,
      ok: s.ok || 0,
      failed: s.failed || 0,
      pending: s.pending || 0,
      decided: s.decided || 0,
      duplicate: s.duplicate || 0,
      skipped: s.skipped || 0,
    };
  }
  return { total: topics.reduce((n, t) => n + ((t.papers && t.papers.length) || 0), 0), meta, index, platforms };
}
