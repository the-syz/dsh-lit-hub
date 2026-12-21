// 通用化改造自测：关键词候选 / 专题关键词建议 / 学习进度摘要 / 分类回退中性化
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const lib = await import(new URL('../dist/library.js', import.meta.url).href);
const tax = await import(new URL('../dist/taxonomy.js', import.meta.url).href);
const inbox = await import(new URL('../dist/inbox.js', import.meta.url).href);

let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' → ' + extra : ''}`);
};

// 1. keywordCandidates：英文词去停用词、中文 2 字组合、频次门槛
const cand = tax.keywordCandidates([
  'Fouling prediction of heat exchangers using deep learning',
  'Deep learning for fouling prediction in heat exchangers',
  'A study of heat exchanger fouling using neural networks',
], { max: 8, minCount: 2 });
check('提到高频实词 fouling', cand.includes('fouling'), cand.join(','));
check('提到 heat/exchanger', cand.includes('heat') && cand.includes('exchanger'), cand.join(','));
check('停用词 using 被过滤', !cand.includes('using'), cand.join(','));
check('数量受 max 限制', cand.length <= 8, String(cand.length));

const zh = tax.keywordCandidates(['加氢装置铵盐结晶研究', '铵盐结晶与腐蚀失效分析'], { minCount: 2 });
check('中文词出现（2~4 字，已去噪）', zh.some((w) => w.includes('铵盐') || w.includes('结晶')), zh.join(','));

// 2. suggestKeywords：按专题从标题提词
const root = mkdtempSync(join(tmpdir(), 'lit-hub-w2-'));
const topic = '专题甲';
mkdirSync(join(root, topic), { recursive: true });
const write = (no, title) => {
  writeFileSync(join(root, topic, `${no}-${title}.pdf`), 'x');
  writeFileSync(join(root, topic, `${no}-${title}.meta.json`), JSON.stringify({
    schema_version: 1,
    identity: { title, sha256: 'a'.repeat(64) },
    archive: { archive_no: no, topic, category: null, local_path: join(root, topic, `${no}-${title}.pdf`), added_at: new Date().toISOString() },
    sync: { zotero: null, ima: null },
    provenance: { managed_by: 'lit-hub', source: 'inbox' },
  }));
};
write('1', 'Fouling prediction with deep learning');
write('2', 'Deep learning based fouling prediction');
const sug = lib.suggestKeywords(root);
check('suggestKeywords 覆盖该专题', Array.isArray(sug[topic]) && sug[topic].length > 0, JSON.stringify(sug[topic]));
check('建议里含 fouling', (sug[topic] || []).includes('fouling'), JSON.stringify(sug[topic]));

// 3. 学习进度：伴读写 <文献>.study.json，列表读出「读到 x/y」
writeFileSync(join(root, topic, '1-Fouling prediction with deep learning.study.json'), JSON.stringify({
  paper: `${topic}/1-Fouling prediction with deep learning.pdf`,
  plan: [
    { id: 1, title: '读摘要，说清问题', status: 'done' },
    { id: 2, title: '复述方法', status: 'current' },
    { id: 3, title: '看实验', status: 'pending' },
  ],
  quizzes: [{ time: '2026-11-14T00:00:00.000Z', score: 4, total: 5 }],
}));
const papers = lib.listPapers(root, topic);
const p1 = papers.find((p) => p.no === '1');
check('study 摘要存在', !!p1 && !!p1.study, JSON.stringify(p1 && p1.study));
check('planned=3 done=1', p1.study.planned === 3 && p1.study.done === 1, JSON.stringify(p1.study));
check('取到最后一次成绩 4/5', p1.study.lastScore === 4 && p1.study.lastTotal === 5, JSON.stringify(p1.study));
check('当前步标题带出来', p1.study.step === '复述方法', String(p1.study.step));
const p2 = papers.find((p) => p.no === '2');
check('没读过的没有 study', p2.study === null, JSON.stringify(p2));

// 4. 分类回退：没有关键词表时不再猜领域
check('map 形式按专题名匹配', inbox.classifyTopic('研究 专题甲 的传热', { 专题甲: '大类A', 专题乙: '大类B' }) === '专题甲');
check('map 形式没有命中就回「其他」，不再瞎猜第一个', inbox.classifyTopic('Fouling of heat exchanger', { 专题甲: '大类A', 其他: '大类C' }) === '其他');
check('空 map 回退到「其他」', inbox.classifyTopic('anything', {}) === '其他');

rmSync(root, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exitCode = failed ? 1 : 0;
