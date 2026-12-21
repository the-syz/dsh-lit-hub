// dsh-lit-hub — 给对话用的库内检索工具（P8）
//
// 和伴读的 search_paper 分工：
//   lit_search   → 先找"是哪一篇"（编号 / 标题 / 作者 / DOI / 标签，读 meta，毫秒级）
//   search_paper → 找到之后搜"正文里这句话在哪"（全文 + 向量召回，带页码）
import { defineTool } from '@deepseek-ai/dsh-tools';
import { resolveLibraryRoot } from './config.js';
import { searchLibrary } from './search.js';
import { searchFulltext, fulltextStatus } from './fulltext.js';

const FIELD_LABEL = {
  no: '编号',
  title: '标题',
  authors: '作者',
  doi: 'DOI',
  meta: '标签/摘要',
  initials: '首字母',
  recent: '最近入库',
};

export function registerLitTools(ctx, config = {}) {
  ctx.tools.register(defineTool({
    name: 'lit_search',
    description: '在本地文献库里按编号、标题、作者、DOI、标签检索文献，返回编号 + 标题 + 专题，用于"找出是哪一篇"。' +
      '想搜正文内容请改用 lit_fulltext（跨全库全文索引）；本工具只查元数据，很快。' +
      '省略 query 时返回最近入库的文献。',
    parameters: {
      query: { type: 'string', description: '检索词：编号（288 / #0288）、标题片段、作者、DOI、标签、拼音首字母（lsy → 李思远）都可以。' },
      topic: { type: 'string', description: '只在某个专题里找；省略则全库。' },
      limit: { type: 'integer', description: '返回条数，默认 10，最多 50。' },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          total: { type: 'integer', required: true, description: '命中总数。' },
          libraryRoot: { type: 'string', required: true, description: '文献库根目录。' },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              properties: {
                no: { type: 'string', description: '归档编号，可能为空。' },
                title: { type: 'string', required: true },
                topic: { type: 'string', required: true },
                name: { type: 'string', required: true, description: '文件名，交给 search_paper 的 name 参数用。' },
                authors: { type: 'array', items: { type: 'string' } },
                year: { type: 'integer' },
                doi: { type: 'string' },
                matchedBy: { type: 'string', description: '因为哪个字段命中。' },
              },
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.items.length === 0
          ? `文献库里没有匹配的文献（${value.libraryRoot}）。`
          : `命中 ${value.total} 篇（显示 ${value.items.length}）：\n` + value.items.map((it) => {
            const head = (it.no ? '#' + it.no + ' ' : '') + it.title;
            const tail = [it.authors && it.authors.slice(0, 3).join(', '), it.year ? String(it.year) : '', it.topic, '按' + (FIELD_LABEL[it.matchedBy] || it.matchedBy) + '匹配']
              .filter(Boolean).join(' · ');
            return `- ${head}\n  ${tail}\n  ${it.topic}/${it.name}`;
          }).join('\n'),
      }],
    },
    execute: async (args) => {
      const root = resolveLibraryRoot(config);
      if (!root) throw new Error('还没有纳入文献库，请先在「文献库」里选择本地目录。');
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 10));
      const r = searchLibrary(root, { q: args.query || '', topic: args.topic, limit });
      return {
        total: r.total,
        libraryRoot: root,
        items: r.items.map((it) => {
          const row = {
            no: it.no === null || it.no === undefined ? '' : String(it.no),
            title: it.title,
            topic: it.topic,
            name: it.name,
            authors: (it.authors || []).slice(0, 8),
            doi: it.doi || '',
            matchedBy: it.match && it.match.field ? it.match.field : '',
          };
          const y = Number(it.year);
          if (Number.isFinite(y) && y > 0) row.year = y;
          return row;
        }),
      };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'lit_fulltext',
    description: '在本地文献库的全文索引里跨全库检索正文，返回命中的论文、页码与上下文片段。' +
      '索引由用户在本插件设置里建立（首次需逐篇抽取 PDF 文字层）；扫描件没有文字层不进索引。' +
      '适合"库里哪些论文提到过某个结论/方法/公式"，找到后再用 search_paper 精读。',
    parameters: {
      query: { type: 'string', description: '要搜的正文关键词或短语（中文或英文，多个词用空格分隔，需同时出现）。' },
      topic: { type: 'string', description: '只在某个专题里找；省略则全库。' },
      limit: { type: 'integer', description: '返回条数，默认 8，最多 30。' },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          built: { type: 'integer', required: true, description: '1 表示索引已建立，0 表示还没建。' },
          total: { type: 'integer', required: true, description: '命中的论文篇数。' },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              properties: {
                no: { type: 'string' },
                title: { type: 'string', required: true },
                topic: { type: 'string', required: true },
                name: { type: 'string', required: true, description: '文件名（不带 .pdf），交给 search_paper 的 name 参数用。' },
                page: { type: 'integer', required: true, description: '命中所在页码（1 起）。' },
                snippet: { type: 'string', required: true, description: '命中上下文片段。' },
              },
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.built === 0
          ? '全文索引还没建立：请先在「文献库 → 设置 → 本地索引」里点「建立全文索引」。'
          : (value.items.length === 0
            ? '全文索引里没有命中。'
            : `全文命中 ${value.total} 篇（显示 ${value.items.length}）：\n` + value.items.map((it) =>
              `- ${it.no ? '#' + it.no + ' ' : ''}${it.title}（${it.topic} · 第 ${it.page} 页）\n  ${it.snippet}\n  ${it.topic}/${it.name}`).join('\n')),
      }],
    },
    execute: async (args) => {
      const root = resolveLibraryRoot(config);
      if (!root) throw new Error('还没有纳入文献库，请先在「文献库」里选择本地目录。');
      const limit = Math.max(1, Math.min(30, Number(args.limit) || 8));
      const st = fulltextStatus(root);
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      if (!st.built && q) {
        return { built: 0, total: 0, items: [] };
      }
      const r = searchFulltext(root, { q, topic: args.topic, limit });
      return {
        built: r.built ? 1 : 0,
        total: r.total,
        items: r.items.map((it) => ({
          no: it.no === null || it.no === undefined ? '' : String(it.no),
          title: it.title,
          topic: it.topic,
          name: it.name,
          page: it.page,
          snippet: it.snippet,
        })),
      };
    },
  }));
}
