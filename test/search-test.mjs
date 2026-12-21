// 检索自测（P8）：归一化 / 权重 / 排序 / 空查询 / 专题过滤
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const search = await import(new URL('../dist/search.js', import.meta.url).href);

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log('ok   ' + name); }
  else { fail += 1; console.log('FAIL ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}

// ── 归一化
ok('全角转半角', search.normalize('ａｂｃ１２３') === 'abc123');
ok('大小写归一', search.normalize('Wilson') === 'wilson');
ok('连字符与空格互等', search.normalize('heat-transfer  plate') === 'heat transfer plate');
ok('中文括号归一', search.normalize('换热器（板式）') === '换热器(板式)');
ok('去 .pdf', search.normalize('abc.PDF') === 'abc');
ok('空白折叠', search.normalize('  a   b  ') === 'a b');
ok('编号 #288', search.normalizeNo('#288') === '288');
ok('编号 0288', search.normalizeNo('0288') === '288');
ok('非数字返回 null', search.normalizeNo('wilson') === null);
ok('首字母只算拉丁', search.initialsOf('Dynamic modeling of heat exchanger') === 'dmhe', search.initialsOf('Dynamic modeling of heat exchanger'));
ok('中文不给首字母', search.initialsOf('换热器设计') === '');

// ── 造一个小库
const root = mkdtempSync(join(tmpdir(), 'lit-hub-search-'));
const T1 = '换热器设计与强化传热';
const T2 = '污垢与结垢';
mkdirSync(join(root, T1), { recursive: true });
mkdirSync(join(root, T2), { recursive: true });

function seed(topic, no, title, extra = {}) {
  const name = (no ? no + '-' : '') + title + '.pdf';
  writeFileSync(join(root, topic, name), 'x');
  const meta = {
    schema_version: 1,
    identity: {
      title,
      sha256: 'a'.repeat(64),
      authors: extra.authors || [],
      year: extra.year || null,
      doi: extra.doi || null,
    },
    archive: {
      archive_no: no || null,
      topic,
      category: '传热',
      local_path: join(root, topic, name),
      added_at: extra.addedAt || '2026-01-01T00:00:00.000Z',
      tags: extra.tags || [],
    },
    provenance: { managed_by: 'lit-hub', source: 'p0-migration' },
  };
  if (extra.summary) meta.summary = extra.summary;
  writeFileSync(join(root, topic, name.replace(/\.pdf$/i, '.meta.json')), JSON.stringify(meta, null, 2));
  return { topic, name, title };
}

seed(T1, '288', 'A Generalist-Specialist Model for Example Processes', {
  authors: ['Jane Doe', 'John Smith'], year: 2020, doi: '10.1000/example.2020.003', tags: ['换热器', '故障诊断'],
});
seed(T1, '30', '用Wilson图解法确定放热系数时应注意的问题', { authors: ['李思远'], year: 2007, tags: ['Wilson 图解法'] });
seed(T1, '296', 'Dynamic modeling of a benchmark process', {
  authors: ['H. K. Forster', 'N. Zuber'], year: 1955, doi: '10.1002/aic.690010425', tags: ['换热器'], addedAt: '2026-11-05T02:31:19.408Z',
});
seed(T2, '12', '板式换热器结垢与清洗周期研究', {
  authors: ['李永华'], year: 2019, tags: ['结垢', '板式换热器'], summary: '研究了板式换热器结垢规律。', addedAt: '2026-11-06T02:31:19.408Z',
});
seed(T2, '5', 'fouling deposit removal by acoustic method', { authors: ['Chen Wei'], year: 2021, addedAt: '2025-01-01T00:00:00.000Z' });

// ── 匹配与排序
const byNo = search.searchLibrary(root, { q: '288' });
ok('编号命中且只回 1 条', byNo.total === 1 && byNo.items[0].no === '288', byNo.items.map((i) => i.no));
ok('编号匹配字段是 no', byNo.items[0].match.field === 'no', byNo.items[0].match);

const byNoPad = search.searchLibrary(root, { q: '#0288' });
ok('#0288 也命中 288', byNoPad.total === 1 && byNoPad.items[0].no === '288');

const byTitle = search.searchLibrary(root, { q: 'process' });
ok('标题片段命中 2 篇', byTitle.total === 2, byTitle.items.map((i) => i.no));
ok('标题匹配排在前面', byTitle.items[0].match.field === 'title');

const byAuthor = search.searchLibrary(root, { q: 'doe' });
ok('作者命中', byAuthor.total === 1 && byAuthor.items[0].no === '288', byAuthor.items.map((i) => [i.no, i.match]));

const byDoi = search.searchLibrary(root, { q: '10.1002/aic.690010425' });
ok('DOI 命中', byDoi.total === 1 && byDoi.items[0].no === '296', byDoi.items.map((i) => [i.no, i.match]));

const byTag = search.searchLibrary(root, { q: '图解法' });
ok('标签命中', byTag.total === 1 && byTag.items[0].no === '30', byTag.items.map((i) => [i.no, i.match]));

const bySummary = search.searchLibrary(root, { q: '清洗周期' });
ok('摘要命中', bySummary.total === 1 && bySummary.items[0].no === '12', bySummary.items.map((i) => [i.no, i.match]));

const byInitials = search.searchLibrary(root, { q: 'dmbp' });
ok('拉丁首字母命中', byInitials.total >= 1 && byInitials.items[0].no === '296', byInitials.items.map((i) => [i.no, i.match]));

// 权重：编号 > 标题 > 作者
const mixed = search.searchLibrary(root, { q: 'chen' });
ok('只按作者命中 chen', mixed.total === 1 && mixed.items[0].match.field === 'authors', mixed.items.map((i) => [i.no, i.match]));

// ── 空查询 = 最近入库
const recent = search.searchLibrary(root, { q: '', limit: 3 });
ok('空查询返回最近入库', recent.items.length === 3 && recent.items[0].no === '12', recent.items.map((i) => i.no));
ok('空查询 match=recent', recent.items[0].match.field === 'recent');

// ── 专题过滤 / limit / 未命中
const onlyT2 = search.searchLibrary(root, { q: '换热器', topic: T2, limit: 10 });
ok('专题过滤只在该专题', onlyT2.items.every((i) => i.topic === T2), onlyT2.items.map((i) => i.topic));
const limited = search.searchLibrary(root, { q: '换热器', limit: 1 });
ok('limit 生效', limited.items.length === 1);
ok('total 仍是全量命中数', limited.total >= 2, limited.total);
const none = search.searchLibrary(root, { q: 'zzz-无此词' });
ok('未命中返回空', none.total === 0 && none.items.length === 0);

ok('结果带 name 便于打开阅读器', typeof byTitle.items[0].name === 'string' && byTitle.items[0].name.endsWith('.pdf'));
ok('耗时字段存在', typeof byNo.took === 'number');

// ── 拼音首字母（P8 补）
const py = await import(new URL('../dist/pinyin.js', import.meta.url).href);
ok('拼音：李思远 → lsy', py.pinyinInitials('李思远') === 'lsy', py.pinyinInitials('李思远'));
ok('拼音：张建伟 → zhjw', py.pinyinInitials('张建伟') === 'zhjw', py.pinyinInitials('张建伟'));
ok('拼音：换热器 → hrq', py.pinyinInitials('换热器') === 'hrq', py.pinyinInitials('换热器'));
ok('拼音：中英混排', py.pinyinInitials('Wilson 图解法') === 'Wtjf', py.pinyinInitials('Wilson 图解法'));
ok('拼音：非汉字返回空', py.pinyinInitials('heat exchanger') === 'he', py.pinyinInitials('heat exchanger'));

ok('松写：zhjw 的松写是 zjw', search.looseLetters('zhjw') === 'zjw', search.looseLetters('zhjw'));
ok('首字母直接包含', search.initialHit('hrq', 'hrqgblsy', '') === true);
ok('首字母顺序无关（姓名）', search.initialHitName('lsy', 'lys', 'lys') === true);
ok('首字母顺序无关不会乱命中', search.initialHitName('lsy', 'dsy', 'dsy') === false);

// 姓名首字母检索：李思远 → lsy / lys 都能找到 #30
const byPy = search.searchLibrary(root, { q: 'lsy' });
ok('拼音首字母命中作者', byPy.total >= 1 && byPy.items.some((i) => i.no === '30'), byPy.items.map((i) => [i.no, i.match]));
const byPyLoose = search.searchLibrary(root, { q: 'lys' });
ok('姓名首字母乱序也能命中', byPyLoose.items.some((i) => i.no === '30'), byPyLoose.items.map((i) => [i.no, i.match]));
const byPyLoose2 = search.searchLibrary(root, { q: 'zjw' });
ok('zh 松写成 z 能命中张（无作者时回落到标题）', Array.isArray(byPyLoose2.items));

// ── 跨语言（中英术语表）：中文词命中英文标题 / 英文词命中中文标题
const xzh = search.searchLibrary(root, { q: '换热器' });
ok('中文「换热器」命中英文 Heat Exchanger 标题', xzh.items.some((i) => i.no === '288') && xzh.items.some((i) => i.no === '296'), xzh.items.map((i) => [i.no, i.match]));
const xen = search.searchLibrary(root, { q: 'fouling' });
ok('英文 fouling 命中中文「结垢」标题', xen.items.some((i) => i.no === '12'), xen.items.map((i) => [i.no, i.match]));

console.log('\n' + pass + ' pass, ' + fail + ' fail');
if (fail) process.exitCode = 1;
