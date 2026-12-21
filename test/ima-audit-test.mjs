// 单测：标题归一化与「本地 ↔ IMA 已有条目」对账逻辑（不联网）
const { baseTitle, matchIma } = await import(new URL('../dist/ima.js', import.meta.url).href);

let pass = 0;
let fail = 0;
const ok = (name, cond) => {
  if (cond) { pass += 1; console.log('ok   ' + name); } else { fail += 1; console.log('FAIL ' + name); }
};

ok('去编号去扩展名', baseTitle('015-Real-time optimization of microchannel cooling.pdf') === 'real time optimization of microchannel cooling');
ok('本地无 0 填充也对上', baseTitle('15-Real-time optimization of microchannel cooling') === baseTitle('015-Real-time optimization of microchannel cooling.pdf'));
ok('去作者后缀', baseTitle('19-基于数据驱动的燃气轮机性能监测方法_李永华.pdf') === baseTitle('基于数据驱动的燃气轮机性能监测方法'));
ok('去 Z-Library 括注', baseTitle('Heat and mass-transfer (Hans Dieter Baehr, Karl Stephan) (Z-Library).pdf') === 'heat and mass transfer');
ok('中文标点归一', baseTitle('管壳式换热器研究与应用综述.pdf') === baseTitle('管壳式换热器研究与应用综述'));

const remote = [
  { mediaId: 'm1', title: '015-Real-time optimization of microchannel cooling.pdf', base: baseTitle('015-Real-time optimization of microchannel cooling.pdf'), tk: new Set(['real', 'time', 'optimization', 'microchannel', 'cooling']), kb: '传热' },
  { mediaId: 'm2', title: '19-基于数据驱动的燃气轮机性能监测方法_李永华.pdf', base: baseTitle('19-基于数据驱动的燃气轮机性能监测方法_李永华.pdf'), tk: new Set(), kb: '其他论文' },
];
const papers = [
  { topic: 't', name: '15-Real-time optimization of microchannel cooling.pdf', stem: '15-Real-time optimization of microchannel cooling', title: 'Real-time optimization of microchannel cooling' },
  { topic: 't', name: '19-基于数据驱动的燃气轮机性能监测方法.pdf', stem: '19-基于数据驱动的燃气轮机性能监测方法', title: '基于数据驱动的燃气轮机性能监测方法' },
  { topic: 't', name: '999-新的论文.pdf', stem: '999-新的论文', title: '一篇 IMA 里没有的论文' },
];
const res = matchIma(papers, remote);
ok('两篇命中', res.matched.length === 2);
ok('一篇对不上', res.missing.length === 1);
ok('命中的都带知识库', res.matched.every((m) => Boolean(m.remote.kb)));
ok('一对一不重复用同一个条目', new Set(res.matched.map((m) => m.remote.mediaId)).size === 2);

console.log(`\n${pass} pass / ${fail} fail`);
process.exitCode = fail ? 1 : 0;
