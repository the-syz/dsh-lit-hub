# Changelog

## Unreleased

### 修复

- 散装（根目录平铺）PDF 文件夹：预检现在统计根目录 PDF（`flatPapers`，计入 `papers` / `missingMeta`），并允许直接纳入管理，不再误报「0 篇文献」而只能强制纳入。
- 建库向导「让模型给分类方案」修复 `runOrganizeJob` 引用未定义 `ctx` 导致任务失败的问题；模型选择改走 `pickModel(ctx)`，生成失败时把真实错误显示在向导里。
- 预检结果显示散装篇数和「纳入后自动进入建库向导」提示；文献库页头在还有根目录散装 PDF 时显示「待整理 N 篇」。
- 新增 `test/flat-preflight-test.mjs` 覆盖预检计数、无 `force` 纳管、向导触发条件与「散装 → 生成方案 → 应用」全流程。

## 1.0.1 — 2026-12-24

### 兼容性

- `@deepseek-ai/dsh-tools` peer 依赖新增 `>=0.3.0-rc.1 <0.4.0-0` 分支，兼容 DSH 0.3.x（含 0.3.0-rc.5）；DSH 0.2.x 继续支持。
- 适配 DSH 0.3 移除 `connection.requestRejection` 的变化：`/lit-hub` 与内置阅读器 `/paper-reader` 路由改为声明 `auth: 'required'`，0.2.x 沿用原 `connection.requestRejection` 校验，0.3 由 WebServer 前置鉴权并以 `peer` 兜底。
- 新增 `test/dsh03-compat-test.mjs` 覆盖上述鉴权路径。
- 版本号与 User-Agent / 客户端展示版本同步到 `1.0.1`；README 补充 Git 安装需要本机 `git`。

## 1.0.0 — 2026-12-22

首个公开仓库版本。

### 功能

- 本地 PDF 文献库（专题目录 + 每篇 `meta.json`）、大类/专题分类映射与关键词自动判专题。
- 收件箱：拖拽/多选上传、PDF 首页解析 + DOI + Crossref 补全、编号、SHA256 查重、摘要/标题清洗、原件归档。
- 平台同步：Zotero 索引镜像（匹配已有条目、linked_file 附件、异常与待决策）、IMA 知识库上传与对账、Obsidian 笔记发布（frontmatter + 托管块 + 索引页 + 深链）。
- 引用库：`library.bib` / `library.ris`；EndNote 简单接口（RIS 导出 + XML 导出索引/检索，不直写 `.enl`）。
- 元数据补齐：Zotero → PDF DOI → Crossref 标题，AI 元数据档、三分类补齐窗口（OCR / 自动 / 非论文）、「不用补」标记、改前备份。
- 检索：页头搜索（元数据 + 拼音首字母）+ 内置全文索引（页码/片段/跳页高亮）+ 自动中英术语表（跨语言检索）+ `lit_search` / `lit_fulltext` 工具。
- 内置阅读器与伴读：以 vendor 方式集成 `@ggboy123/dsh-paper-reader@1.12.1`（MIT），支持页内/右栏页签阅读、新窗口、伴读预设与学习档案。
- 本机知识库发现：只读探测 Obsidian / Zotero / IMA 与 Ollama / LM Studio，一键配置语义检索端点。
- 建库向导、保留策略清理、插件展示元数据（`locale/zh.json`、`locale/en.json`、`icon.svg`）。

### 代码与仓库整理

- A 档：清理死代码、未用导入与冗余导出。
- B 档：合并重复的配置读写、`writeMeta` 与待处理查询，统一客户端体积格式化。
- C 档：抽出 `writeAtomic`、`pickModel` / `currentModel`、`errText`、`eachPaper` 等公共实现。
- D 档：补齐公开仓库打包元数据（exports / files / scripts / keywords / publishConfig）、测试运行脚本与语法检查脚本、locale 与图标、README / CHANGELOG / 文档校对；测试改用假 userId、重命名遗留 w2/w4 测试、用 `process.exitCode` 避免 Node 24 在管道下偶发退出断言。
- 版本统一为 `1.0.0`（客户端展示版本与 Zotero User-Agent 同步更新）。
