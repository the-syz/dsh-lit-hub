// 平台模型自测：旧配置迁移 / 单选引用库 / 多选知识库 / 索引开关 / 旧键同步
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'lit-hub-plat-'));

const config = await import(new URL('../dist/config.js', import.meta.url).href);
const plat = await import(new URL('../dist/platforms.js', import.meta.url).href);

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('ok   ' + name); }
  else { fail += 1; console.log('FAIL ' + name + (extra ? ' → ' + JSON.stringify(extra) : '')); }
}

// 1) 空配置
const empty = plat.readPlatformState({});
ok('空配置 referenceType=none', empty.referenceType === 'none', empty);
ok('空配置 知识库全关', empty.knowledge.ima === false && empty.knowledge.obsidian === false, empty);
ok('空配置 索引默认开', empty.index === true, empty);

// 2) 旧键迁移
const legacyZ = plat.readPlatformState({ zotero: { enabled: true, userId: '1' }, ima: { enabled: true } });
ok('旧键 zotero.enabled → referenceType', legacyZ.referenceType === 'zotero', legacyZ);
ok('旧键 ima.enabled → knowledge.ima', legacyZ.knowledge.ima === true, legacyZ);

// 3) 新键优先于旧键
const both = plat.readPlatformState({ reference: { type: 'bibtex' }, zotero: { enabled: true } });
ok('新键 reference.type 优先', both.referenceType === 'bibtex', both);

// 4) 写盘：单选引用库
plat.setReferenceType('zotero');
ok('setReferenceType(zotero) 生效', plat.readPlatformState().referenceType === 'zotero');
ok('setReferenceType 同步旧键', config.readLocalConfig().zotero.enabled === true);

plat.setReferenceType('bibtex');
const afterBib = plat.readPlatformState();
const cfgBib = config.readLocalConfig();
ok('setReferenceType(bibtex) 生效', afterBib.referenceType === 'bibtex', afterBib);
ok('切到 bibtex 后旧键 zotero.enabled=false', cfgBib.zotero.enabled === false, cfgBib.zotero);

plat.setReferenceType('none');
ok('setReferenceType(none) 生效', plat.readPlatformState().referenceType === 'none');

// 5) 单选语义：设 bibtex 后 zotero 自动不再启用
plat.setReferenceType('bibtex');
const ids1 = plat.enabledPlatforms().map((p) => p.id);
ok('单选：只有 bibtex', ids1.length === 1 && ids1[0] === 'bibtex', ids1);

// 6) 知识库多选
plat.setKnowledgeEnabled('ima', true);
plat.setKnowledgeEnabled('obsidian', true);
const st2 = plat.readPlatformState();
ok('两个知识库都开', st2.knowledge.ima && st2.knowledge.obsidian, st2);
ok('多选时 ima 旧键也同步', config.readLocalConfig().ima.enabled === true);
const ids2 = plat.enabledPlatforms().map((p) => p.id);
ok('enabledPlatforms = bibtex + ima + obsidian', ids2.join(',') === 'bibtex,ima,obsidian', ids2);

plat.setKnowledgeEnabled('ima', false);
ok('关掉 ima', plat.readPlatformState().knowledge.ima === false);
ok('关掉 ima 同步旧键 false', config.readLocalConfig().ima.enabled === false);

// 7) 未知知识库直接报错
let threw = false;
try { plat.setKnowledgeEnabled('khoj', true); } catch { threw = true; }
ok('未知知识库抛错', threw);

// 8) 索引开关
plat.setIndexEnabled(false);
ok('索引可关闭', plat.readPlatformState().index === false);
plat.setIndexEnabled(true);
ok('索引可再打开', plat.readPlatformState().index === true);

// 9) platformList 给 UI 的完整清单
const list = plat.platformList();
const byId = Object.fromEntries(list.map((p) => [p.id, p]));
ok('清单含 3 个引用库', list.filter((p) => p.group === 'reference').length === 3, list.map((p) => p.id));
ok('清单含 2 个知识库', list.filter((p) => p.group === 'knowledge').length === 2, list.map((p) => p.id));
ok('清单含索引', !!byId.index);
ok('zotero ready=true', byId.zotero.ready === true);
ok('bibtex ready=true（本地引用库可用）', byId.bibtex.ready === true);
ok('obsidian ready=true', byId.obsidian.ready === true);
ok('启用态与 enabledPlatforms 一致', byId.bibtex.enabled === true && byId.zotero.enabled === false);
ok('知识库启用态 reflect 配置', byId.obsidian.enabled === true && byId.ima.enabled === false);

// 10) is*Enabled 助手的语义
ok('isReferenceEnabled 只看选中项', plat.isReferenceEnabled('bibtex') === true && plat.isReferenceEnabled('zotero') === false);
ok('isKnowledgeEnabled(obsidian)', plat.isKnowledgeEnabled('obsidian') === true);

console.log('\n' + pass + ' pass, ' + fail + ' fail');
if (fail) process.exitCode = 1;
