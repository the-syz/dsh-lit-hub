// dsh-lit-hub — 平台模型（D24）
//
// 一个引用库（单选：Zotero / 本地 BibTeX / EndNote / 不用）
// + 若干知识库（多选：IMA / Obsidian）
// + 内置索引开关（不是外部平台，没有凭证）
//
// 旧配置（`zotero.enabled` / `ima.enabled`）在这里做一次性归一，
// 读写时同时维护旧键，保证老版本客户端 / 旧测试不至于读不到。
import { readLocalConfig, writeLocalConfig } from './config.js';

const REFERENCE_KINDS = [
  { id: 'zotero', label: 'Zotero', group: 'reference', ready: true },
  { id: 'bibtex', label: '本地 BibTeX', group: 'reference', ready: true },
  { id: 'endnote', label: 'EndNote', group: 'reference', ready: true },
];

const KNOWLEDGE_KINDS = [
  { id: 'ima', label: 'IMA 知识库', group: 'knowledge', ready: true },
  { id: 'obsidian', label: 'Obsidian', group: 'knowledge', ready: true },
];

const INDEX_KIND = { id: 'index', label: '本地索引', group: 'internal', ready: true };

const REFERENCE_IDS = new Set(REFERENCE_KINDS.map((k) => k.id));
const KNOWLEDGE_IDS = new Set(KNOWLEDGE_KINDS.map((k) => k.id));

function labelOf(id) {
  const hit = [...REFERENCE_KINDS, ...KNOWLEDGE_KINDS, INDEX_KIND].find((k) => k.id === id);
  return hit ? hit.label : id;
}

/**
 * 把 local.json 归一成统一模型。
 * - 新格式：reference.type / knowledge.<id>.enabled / index.enabled
 * - 旧格式：zotero.enabled / ima.enabled
 */
export function readPlatformState(raw = readLocalConfig()) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const legacyZotero = cfg.zotero && cfg.zotero.enabled === true;
  const legacyIma = cfg.ima && cfg.ima.enabled === true;

  const refTypeRaw = typeof cfg.reference?.type === 'string' ? cfg.reference.type : null;
  const referenceType = refTypeRaw && (refTypeRaw === 'none' || REFERENCE_IDS.has(refTypeRaw))
    ? refTypeRaw
    : legacyZotero ? 'zotero' : 'none';

  const imaEnabled = cfg.knowledge?.ima?.enabled ?? legacyIma;
  const obsidianEnabled = cfg.knowledge?.obsidian?.enabled ?? false;
  const indexEnabled = cfg.index?.enabled ?? true;

  return {
    referenceType,
    knowledge: {
      ima: imaEnabled === true,
      obsidian: obsidianEnabled === true,
    },
    index: indexEnabled !== false,
  };
}

/** 已启用的外部平台（引用库最多 1 个 + 知识库 0..2）。 */
export function enabledPlatforms(raw = readLocalConfig()) {
  const st = readPlatformState(raw);
  const list = [];
  if (st.referenceType && st.referenceType !== 'none') {
    list.push({ id: st.referenceType, group: 'reference', label: labelOf(st.referenceType) });
  }
  for (const kind of KNOWLEDGE_KINDS) {
    if (st.knowledge[kind.id]) list.push({ id: kind.id, group: kind.group, label: kind.label });
  }
  return list;
}

/** 给 UI 用的完整平台描述（含未启用的与未实现的）。 */
export function platformList(raw = readLocalConfig()) {
  const st = readPlatformState(raw);
  const out = REFERENCE_KINDS.map((k) => ({
    id: k.id,
    group: 'reference',
    label: k.label,
    ready: k.ready,
    enabled: st.referenceType === k.id,
  }));
  for (const k of KNOWLEDGE_KINDS) {
    out.push({
      id: k.id,
      group: k.group,
      label: k.label,
      ready: k.ready,
      enabled: st.knowledge[k.id] === true,
    });
  }
  out.push({ ...INDEX_KIND, enabled: st.index });
  return out;
}

export function isReferenceEnabled(id) {
  return readPlatformState().referenceType === id;
}

export function isKnowledgeEnabled(id) {
  return readPlatformState().knowledge[id] === true;
}

/** 改引用库（单选）。会同步旧键 zotero.enabled，供旧代码路径继续工作。 */
export function setReferenceType(type) {
  const next = type === 'none' || REFERENCE_IDS.has(type) ? type : 'none';
  writeLocalConfig({
    reference: { ...(readLocalConfig().reference || {}), type: next },
    zotero: { ...(readLocalConfig().zotero || {}), enabled: next === 'zotero' },
  });
  return readPlatformState();
}

/** 开关某个知识库（多选）。同步旧键 ima.enabled。 */
export function setKnowledgeEnabled(id, enabled) {
  if (!KNOWLEDGE_IDS.has(id)) throw new Error('unknown knowledge platform: ' + id);
  const cfg = readLocalConfig();
  const knowledge = { ...(cfg.knowledge || {}) };
  knowledge[id] = { ...(knowledge[id] || {}), enabled: enabled === true };
  const patch = { knowledge };
  if (id === 'ima') patch.ima = { ...(cfg.ima || {}), enabled: enabled === true };
  writeLocalConfig(patch);
  return readPlatformState();
}

export function setIndexEnabled(enabled) {
  writeLocalConfig({ index: { ...(readLocalConfig().index || {}), enabled: enabled === true } });
  return readPlatformState();
}
