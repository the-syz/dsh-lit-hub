// 把「需要你看一眼」变成可执行的决定（跳过 / 恢复 / 建条目 / 上传）。
// 决定写进 meta.sync[platform]，之后面板、设置页、自动同步都按它过滤。
import { readMeta, writeMeta } from './library.js';
import { pushPaper } from './zotero.js';
import { uploadPaper } from './ima.js';

export async function decidePaper(root, topic, name, platform, decision) {
  const p = platform === 'ima' ? 'ima' : 'zotero';
  const label = p === 'ima' ? 'IMA' : 'Zotero';

  // create：Zotero 里建条目；IMA 里就是「上传」
  if (decision === 'create' || decision === 'upload') {
    if (p === 'zotero') {
      const r = await pushPaper(root, topic, name);
      return r.ok ? { ok: true, platform: p, decision: 'create' } : { ok: false, error: r.error || '新建条目失败' };
    }
    const r = await uploadPaper(root, topic, name);
    const ok = r && (r.ok || r.action === 'uploaded');
    return ok
      ? { ok: true, platform: p, decision: 'upload' }
      : { ok: false, error: (r && (r.error || r.reason || r.action)) || '上传失败' };
  }

  const meta = readMeta(root, topic, name);
  if (!meta) return { ok: false, error: '这篇还没有 meta' };
  meta.sync = meta.sync || {};

  if (decision === 'skip') {
    meta.sync[p] = { status: 'skipped', reason: '手动跳过（' + label + '）', decided_at: new Date().toISOString() };
  } else if (decision === 'retry') {
    meta.sync[p] = null;
  } else {
    return { ok: false, error: '未知决定：' + decision };
  }

  writeMeta(root, topic, name, meta);
  return { ok: true, platform: p, decision };
}
