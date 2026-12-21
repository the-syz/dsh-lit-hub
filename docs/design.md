# 设计与实现

本文说明 `dsh-lit-hub` 的结构与关键取舍。面向公开仓库，示例均使用通用占位内容。

## 设计目标

1. **本地目录是唯一事实源**：论文 PDF、元数据 sidecar、全文索引与术语表都保存在你指定的文献库目录里；换机器或恢复备份后可以重建索引。
2. **平台是镜像**：Zotero、IMA、Obsidian、BibTeX/RIS、EndNote 都是从本地库派生出来的视图或导出，不反向决定本地库结构。
3. **工具链可组合**：收件箱整理、阅读/伴读、元数据补齐、检索、同步、引用导出彼此独立；停用某个平台不影响其他功能。
4. **不隐藏改动**：删除进回收站；覆盖元数据或引用库前先备份；扫描件和片段不会乱建平台条目，而是进入待决策区。
5. **无构建步骤**：`dist/` 与 `lib/` 直接是可运行的 ESM / 浏览器脚本，部署与排障成本低。

![架构图](assets/architecture.svg)

## 运行位置关系

```
DeepSeek Harness（桌面端）
  ├─ 客户端 UI（lib/client.js）  ← DSH slot：侧栏面板、主视图、右栏页签、设置页
  ├─ 主机插件（dist/index.js）
  │    ├─ /lit-hub/api/* 路由（dist/host.js）
  │    ├─ 工具注册（lit_search / lit_fulltext / paper-reader 伴读工具）
  │    └─ 内置阅读器与伴读预设（vendor/paper-reader）
  └─ 本地文献库目录（用户指定）
```

- 浏览器端只调用同源 `/lit-hub/api/*`，鉴权由 DSH 的 `connection.requestRejection(req)` 统一处理。
- 主机侧可选服务（模型选择、会话控制等）都通过 `ctx.get(...)` 获取，避免某个服务缺失时整块路由不可用。

## 磁盘约定

```
<库根>/
  <专题>/<编号>-<标题>.pdf
  <专题>/<编号>-<标题>.meta.json       # 元数据、学习/同步状态
  收件箱/                               # 待整理 PDF
  library.bib / library.ris             # 引用库导出
  endnote-import.ris                    # EndNote RIS 导出
  .hub/
    taxonomy.json                       # 大类 ↔ 专题、专题关键词
    queue.jsonl / sync-log.jsonl        # 同步队列与日志
    fulltext/                           # 内置全文索引
    glossary.json / glossary-auto.json  # 术语表
    endnote/index.json                  # EndNote XML 导出索引
    ingested/<日期>/                    # 入库原件归档
    trash/<日期>-<原因>/                # 回收站（可恢复）
    backup-meta/ · backup-cite/         # 修改前备份
```

规则：

- 大类不落磁盘，只是 `meta.json` + `taxonomy.json` 的展示分组；阅读器只扫描一层专题目录。
- 元数据跟着 PDF 走，云盘同步冲突粒度是单篇；可以在设置页重建索引。
- `meta.json` 写入走 `dist/fsutil.js` 的 `writeAtomic`（临时文件 + 原子替换）。
- 收件箱目录和隐藏目录（`.` 开头）不会被当作专题。

### meta.json 结构（节选）

```json
{
  "schema_version": 1,
  "identity": {
    "title": "Example paper title",
    "authors": ["Doe, Jane"],
    "year": 2024,
    "venue": "Example Journal",
    "doi": "10.1000/example",
    "sha256": "…",
    "cite_key": "doe2024example42",
    "tags": ["example"],
    "meta_skip": false
  },
  "archive": {
    "archive_no": "42",
    "topic": "示例专题",
    "category": "示例大类",
    "local_path": "示例专题/42-Example paper title.pdf",
    "added_at": "2024-01-01T00:00:00.000Z"
  },
  "sync": {
    "zotero": { "status": "linked", "key": "ABCD1234", "updated_at": "…" },
    "ima": { "status": "uploaded", "media_id": "…", "updated_at": "…" },
    "obsidian": { "status": "published", "note": "文献笔记/42-Example paper title.md" }
  },
  "provenance": { "managed_by": "lit-hub", "source": "inbox" }
}
```

## 模块划分

| 模块 | 职责 |
| --- | --- |
| `dist/index.js` | 插件入口：注册路由、工具、内置阅读器静态路由与伴读预设 |
| `dist/host.js` | `/lit-hub/api/*` 路由、请求解析、后台任务状态、客户端日志 |
| `dist/library.js` | 库扫描、meta 读写、专题改名、孤立 meta、路径边界校验（`assertInside`） |
| `dist/inbox.js` + `dist/parse.js` | 收件箱、上传去重、PDF 首页解析、Crossref、编号与入库 |
| `dist/search.js` + `dist/pinyin.js` | 元数据检索与排序、拼音首字母 |
| `dist/fulltext.js` + `dist/glossary.js` + `dist/glossary-auto.js` | 内置全文索引、库内全文检索、中英术语表与自动更新 |
| `dist/backfill.js` + `dist/ai-meta.js` + `dist/metaplan.js` | 元数据补齐（Zotero → PDF DOI → Crossref → 手动/AI/OCR）、待补清单与跳过标记 |
| `dist/zotero.js` / `dist/ima.js` / `dist/obsidian.js` | 三类平台适配与状态判定 |
| `dist/cite.js` / `dist/endnote.js` | BibTeX / RIS 生成，EndNote RIS 导出与 XML 导入索引 |
| `dist/platforms.js` / `dist/decide.js` / `dist/paperops.js` | 平台选择模型、待决策状态机、单篇操作（移动/删除/手动同步） |
| `dist/organize.js` | 建库向导：布局检测、粗聚类、方案应用与撤销 |
| `dist/discover.js` / `dist/retention.js` / `dist/paperfetch.js` | 本机知识库/嵌入服务发现、清理策略、收件箱目录配置联动 |
| `dist/taxonomy.js` / `dist/config.js` / `dist/secrets.js` | 分类默认值与映射、本地配置、凭证存储 |
| `lib/client.js` | DSH 客户端 UI（侧栏面板、主视图、设置页、阅读器页签接线） |
| `vendor/paper-reader/` | 内置阅读器与伴读工具（MIT，来源与许可见 `NOTICE.md`） |

## 核心流程

### 1. 收件箱入库

```
PDF 拖拽/选择 → 暂存到 收件箱/ → 计算 SHA256 去重
  → pdf.js 抽取首页文字 / 同名 sidecar / 文件名
  → DOI 查 Crossref（标题检索阈值保护）
  → 规则判专题 → 分配编号 → 复制到 <专题>/
  → 写 meta.json → 原件移到 .hub/ingested/<日期>/
```

- 上传接口先写临时文件，再算 SHA256；同批重复与库内重复都会标出，删除只进回收站。
- 文件名会经过路径清理（仅取 basename、限制扩展名、拒绝控制字符）。
- 扫描件没有文字层时会退化为文件名解析，进入元数据补齐流程。

### 2. 检索与全文索引

- 元数据检索权重：编号 > 标题前缀 > 标题 > 作者 > DOI > 其他字段；支持拼音首字母与"松写"（如 `zh/ch/sh`）。
- 全文索引保存在 `.hub/fulltext`，按 PDF 的 SHA256 复用，支持按页命中与片段、页码跳转。
- 跨语言检索依赖术语表：手工词表 `.hub/glossary.json` + 自动生成的 `.hub/glossary-auto.json`；首次建全文索引或新论文入库时可自动增量更新（使用 Harness 默认模型的最省推理档）。

### 3. 元数据补齐

```
缺字段 → Zotero 已有条目 → PDF 首页 DOI → Crossref 标题检索 → 手动/AI/OCR
```

- 只补空字段（已有值不覆盖），改前写入 `.hub/backup-meta/`。
- 确实不需要补的条目可标记 `meta_skip`，不再计入待补提示，可恢复。
- 批处理任务在后台运行并可在页面上查看进度。

### 4. 平台同步与决策

![工作流](assets/workflow.svg)

- 入口：右键单篇手动同步；页头平台胶囊打开问题清单；设置里批量匹配/同步。
- **Zotero**：本地库为准，只建/关联一条索引（标题、作者、年份、DOI、标签），PDF 仍留在本地；优先挂到已有条目，匹配顺序为 DOI → SHA256 → 规范化标题（可去作者后缀/模糊匹配）；附件用链接文件（`linked_file`）。
- **IMA**：上传 PDF 到对应知识库并维护索引笔记；上传前对账已有条目，已存在的记为 `skipped-duplicate`；请求节流与限流退避。
- **Obsidian**：把每篇写成 Markdown 笔记（frontmatter + 托管块），索引页放在 vault 根目录；默认单向发布。
- **状态语义**：绿色 = 已办妥（含已对账/决定跳过）；黄色 = 待决定；红色 = 失败；灰色 = 未开始。规则拿不准的片段不会自动建条目，进入待决策区，可创建/上传/跳过，跳过可恢复。

### 5. 引用导出

- 本地 BibTeX/RIS：`library.bib` / `library.ris`，引用键规则为 `作者 + 年 + 标题词 + 编号`，首次生成后写入 `meta.identity.cite_key` 不再改变；切换引用库时自动重建，旧文件进 `.hub/backup-cite/`。
- EndNote：走安全路线——只导出 RIS（`endnote-import.ris`，供 EndNote 导入）与读取 EndNote XML 导出建检索索引 `.hub/endnote/index.json`；不直接写 `.enl` 数据库。`.enl` 路径只用于展示状态（检测 `.Data/sdb/sdb.eni`）。

### 6. 阅读与伴读

- 阅读器来自 MIT 许可的 `@ggboy123/dsh-paper-reader`，随本包 vendored 到 `vendor/paper-reader/`，不需要另装上游插件；两者共用同一个库目录。
- pdf.js 的 wasm 文件必须与 `pdf.worker` 同版本（见 `vendor/paper-reader/reader/vendor/`），否则阅读器白屏。
- 伴读会话 ID 使用 `dpr-<base64url(topic/name)>[-n]`，与内置阅读器的划词提问保持一致；空白会话复用依赖 `paper-reader` agent 预设。
- 并排阅读通过原生右栏页签（`lit-hub-reader`）展示，页签内是阅读器同源页面；「新窗口打开」使用续期 token。

## 清理与保留

- `dist/retention.js` 默认保留策略：入库原件 30 天、回收站 30 天、元数据备份 14 天、引用库备份 14 天；设置页可调整并手动清理。
- 启动时会把 `paper-fetch` skill 的收件箱配置校正到当前库的 `收件箱/`（仅当该 skill 配置存在时）。

## 扩展点

- 新平台适配：实现与 `dist/zotero.js` / `dist/ima.js` / `dist/obsidian.js` 类似的设置、状态、同步与问题清单函数，再在 `dist/platforms.js` 与 `dist/host.js` 注册路由和 UI 卡片即可。
- 新检索源：全文索引与元数据检索都在主机侧，可独立替换或追加；客户端只消费统一结果形状。
- 新工具：在 `dist/lit-tools.js` 注册 DSH 工具，输出字段保持稳定即可。

## 已知限制

- Obsidian 单向发布；不做双向同步。
- EndNote 不直写 `.enl`。
- 扫描件无文字层时无法直接全文检索或抽元数据，需要手动/AI/OCR 补齐。
- 在阅读器/伴读里直接改名或删除文件不会自动改 `meta.json`，需要用设置页的补建/清理入口。
- Zotero 写入约 1 req/s、IMA 上传串行；全库首次推送较慢。
