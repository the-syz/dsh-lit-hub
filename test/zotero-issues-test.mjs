// Zotero issues() 分组自测（临时库，不联网）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { issues } from '../dist/zotero.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-hub-w4-'));
const topic = '换热器设计与强化传热';
fs.mkdirSync(path.join(root, topic), { recursive: true });
fs.mkdirSync(path.join(root, '.hub'), { recursive: true });

const cases = [
  { no: '1', status: 'verified', title: '已同步的' },
  { no: '2', status: 'linked', title: '已关联的' },
  { no: '3', status: 'failed', title: '同步失败那篇', reason: '429 太多请求' },
  { no: '4', status: 'local-only', title: '只在本地那篇' },
  { no: '5', status: 'skipped', title: '不是论文的那篇', reason: '不是论文，按规则不新建条目' },
  { no: '6', status: 'drifted', title: '被改过的那篇' },
  { no: '7', status: null, title: '还没轮到的那篇' },
];

for (const c of cases) {
  const pdf = path.join(root, topic, `${c.no}-${c.title}.pdf`);
  fs.writeFileSync(pdf, 'PDF');
  const meta = {
    schema_version: 1,
    identity: { sha256: 'a'.repeat(64), size: 3, title: c.title },
    archive: { archive_no: c.no, topic, category: '传热', local_path: `${topic}/${c.no}-${c.title}.pdf` },
    sync: { zotero: c.status ? { status: c.status, reason: c.reason || '', key: c.status === 'verified' ? 'K' + c.no : null } : null },
  };
  fs.writeFileSync(path.join(root, topic, `${c.no}-${c.title}.meta.json`), JSON.stringify(meta, null, 2));
}

let pass = 0;
const fail = [];
const t = (name, cond) => { if (cond) pass += 1; else fail.push(name); };

const r = issues(root);
const by = Object.fromEntries(r.groups.map((g) => [g.key, g]));
t('总量只算需要处理的', r.total === 5);
t('failed 组', by.failed && by.failed.count === 1 && by.failed.items[0].no === '3');
t('failed 带原因', by.failed.items[0].reason === '429 太多请求');
t('local-only 组', by['local-only'] && by['local-only'].count === 1);
t('decide 组（按规则判过、等用户决定）', by.decide && by.decide.count === 1);
t('drifted 组', by.drifted && by.drifted.count === 1);
t('pending 组', by.pending && by.pending.count === 1 && by.pending.items[0].no === '7');
t('verified/linked 不进任何组',
  r.groups.every((g) => g.items.every((i) => i.no !== '1' && i.no !== '2')));
t('组内按编号排序', by.pending.items[0].no === '7');
t('每条都带 topic 以便跳转', r.groups.every((g) => g.items.every((i) => typeof i.topic === 'string' && i.topic.length > 0)));
t('max 截断但 count 保留', issues(root, 0).groups.every((g) => g.items.length === 0 && g.count > 0));

fs.rmSync(root, { recursive: true, force: true });

console.log('pass', pass, 'fail', fail.length);
if (fail.length) { console.log('FAILED:', fail.join(' | ')); process.exitCode = 1; }
