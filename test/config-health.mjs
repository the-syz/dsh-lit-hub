// 配置体检：local.json 与 <库>/.hub/taxonomy.json 是否完好。
// 起因：一次测试把 local.json 指向了临时目录，另一处编码事故把 taxonomy.json 写成乱码，
// 面板因此显示"1 篇文献"。这个用例把这两类事故变成可自动发现的问题。
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DSH = process.env.DSH_HOME || join(homedir(), '.dsh');
const localFile = join(DSH, 'lit-hub', 'local.json');
const local = JSON.parse(fs.readFileSync(localFile, 'utf8'));

let pass = 0;
const check = (ok, label, detail = '') => {
  if (ok) { pass++; console.log('ok  ', label); } else { console.log('FAIL', label, detail && '→ ' + detail); process.exitCode = 1; }
};

check(!/\\Temp\\|\\tmp\\/i.test(String(local.libraryRoot || '')), 'local.json 指向的是真实库，不是临时目录', local.libraryRoot);
check(fs.existsSync(String(local.libraryRoot || '')), '库目录存在');

const root = local.libraryRoot;
const dirs = fs.readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== '收件箱')
  .map((d) => d.name);

const taxFile = join(root, '.hub', 'taxonomy.json');
check(fs.existsSync(taxFile), 'taxonomy.json 存在');
const tax = JSON.parse(fs.readFileSync(taxFile, 'utf8'));

const allText = JSON.stringify({ local, tax });
check(!allText.includes('\uFFFD'), '配置里没有 U+FFFD 乱码字符');
check(typeof tax.version === 'number' && tax.version >= 2, 'taxonomy 版本 ≥ 2', String(tax.version));

const topics = new Set((tax.categories || []).flatMap((c) => c.topics || []));
const missing = dirs.filter((d) => !topics.has(d));
check(missing.length === 0, '磁盘每个专题都出现在分类配置里', missing.join(', '));
const unknown = [...topics].filter((t) => !dirs.includes(t));
check(unknown.length === 0, '分类配置里没有磁盘上不存在的专题', unknown.join(', '));

for (const c of tax.categories || []) {
  check(!/[\uFFFD]/.test(c.name) && c.name.trim().length > 0, `大类名正常：${c.name}`);
}

console.log(`\n${pass} 项通过${process.exitCode ? '，存在问题' : ''}`);
