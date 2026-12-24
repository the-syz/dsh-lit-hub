<div align="center">
  <img src="docs/assets/hero.svg" alt="dsh-lit-hub：DeepSeek Harness 文献管理插件" width="100%">
  <br><br>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3F9E9A.svg" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/Node-%E2%89%A522.19-4B5D8F.svg" alt="Node >= 22.19">
    <img src="https://img.shields.io/badge/DeepSeek%20Harness-Plugin-6C7FD8.svg" alt="DeepSeek Harness Plugin">
    <a href="https://www.npmjs.com/package/dsh-lit-hub"><img src="https://img.shields.io/npm/v/dsh-lit-hub.svg" alt="npm version"></a>
    <img src="https://img.shields.io/badge/version-1.0.1-D9825B.svg" alt="version 1.0.1">
  </p>
  <p><b>本地优先的论文管理工作台：收进来、理清楚、读进去、用起来。</b></p>
</div>

`dsh-lit-hub` 是一个 [DeepSeek Harness](https://github.com/deepseek-harness) 文献管理插件。它以你磁盘上的文件夹为准，把「拖进 PDF → 解析元数据 → 归档专题 → 阅读与伴读 → 检索 → 同步到 Zotero / IMA / Obsidian / BibTeX / EndNote」串成一条流水线；所有平台都只是本地的镜像或导出，删掉平台里的条目不会动到你的论文库。

- **收件箱自动化**：拖拽 PDF 自动去重、识别标题和 DOI、建议专题与编号，确认后入库。
- **阅读与伴读一体**：内置 MIT 许可的论文阅读器（pdf.js），支持翻译、公式、划词提问，并排伴读不离开 DSH。
- **双通道检索**：元数据检索（含拼音首字母）+ 内置全文索引，支持中英术语互查、页码直达。
- **多平台同步**：Zotero 挂靠已有条目、IMA 知识库上传与对账、Obsidian Markdown 笔记发布，以及 BibTeX / RIS / EndNote 导出。
- **本地优先、可恢复**：删除进回收站、改元数据前自动备份、密钥本机加密保存。

---

## 界面与工作流

### 真实界面截图

以下截图由真实插件界面渲染，使用**合成示例数据**（虚构文献、账号、路径与密钥），不含任何真实文献或个人信息。

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/library.png" alt="文献库主界面：专题树、论文列表与平台同步胶囊"><br><sub><b>文献库</b>：大类与专题树、论文列表、阅读进度与平台同步胶囊</sub></td>
    <td width="50%"><img src="assets/screenshots/inbox.png" alt="收件箱：拖入的 PDF 自动解析题名、DOI 与专题并可逐个修改"><br><sub><b>收件箱</b>：自动解析题名 / DOI / 专题，可逐个修改或跳过</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/screenshots/search.png" alt="页头检索：同时显示元数据命中与带页码的正文命中"><br><sub><b>双通道检索</b>：元数据命中 + 带页码与片段的正文命中</sub></td>
    <td width="50%"><img src="assets/screenshots/settings.png" alt="文献库设置：本地库、同步目标、全文索引与 Zotero 配置"><br><sub><b>设置</b>：本地库、同步目标、全文索引与 Zotero 配置（凭据打码）</sub></td>
  </tr>
</table>

### 完整流程与阅读示意

![文献工作流](docs/assets/workflow.svg)

![并排阅读与伴读界面示意](docs/assets/reading.svg)

<p align="center"><sub>并排阅读 · 界面示意（实际界面随版本略有差异）</sub></p>

## 功能总览

| 模块 | 你得到什么 |
| --- | --- |
| 收件箱 | 多选/拖拽添加 PDF；SHA256 查重（同批 + 库内）；行内改标题、切专题、删除；确认后自动分配编号并归档，原件留在 `.hub/ingested/` |
| 文献库 | 大类 → 专题树、按编号/入库时间排序、新入库徽标、行内状态点（绿=已办妥 / 黄=待决定 / 红=失败 / 灰=未开始） |
| 检索 | 标题、作者、编号、DOI、标签、摘要、拼音首字母；中英术语扩展；搜索框同时查元数据与正文 |
| 全文索引 | 默认内置，不用配凭证；按 PDF 的 SHA256 复用索引；返回页码与片段，点击阅读器跳到那一页并高亮关键词 |
| 跨语言术语 | 自动生成并增量更新中英术语表；支持手工追加，设置页可重建或用 AI 批量翻译 |
| 元数据 | 从 Zotero、PDF 首页 DOI、Crossref 补全；支持 AI 与 MinerU OCR；只补空字段；可标记「不用补」 |
| 阅读 | 内置阅读器 + 翻译/公式/页码跳转；阅读器页签、并排对话、新窗口打开；与伴读会话绑定 |
| 伴读 | 复制 `paper-reader` 伴读预设：先给检查问题、不直接喂摘要，支持划词提问与多会话 |
| Zotero | 优先挂已有条目，不重复新建；链接本地 PDF（linked_file）；问题清单与单篇/批量同步 |
| IMA | 按专题映射知识库上传 PDF；请求节流与限流退避；与 IMA 已有条目对账 |
| Obsidian | 单向发布 Markdown 笔记 + 索引页；保留你手工添加的 frontmatter 键 |
| 引用库 | 生成 `library.bib` / `library.ris`，引用键首次生成后固定；EndNote 导出 RIS 并索引 XML 导出 |
| 本机发现 | 自动探测 Obsidian / Zotero / IMA 与 Ollama / LM Studio，并一键写入阅读器嵌入配置 |
| 建库向导 | 平铺 PDF 目录可检测、粗聚类、一键建专题并支持撤销 |
| 清理 | 入库原件 / 回收站 / 元数据备份 / 引用库备份按保留天数自动或手动清理 |

## 安装

### 在 DeepSeek Harness 里安装

1. 打开 DSH 的 **插件 → 添加插件**，以下任一方式：
   - **推荐：输入 npm 包名 `dsh-lit-hub`**（从 npm registry 安装，不需要本机安装 Git）；
   - 输入 GitHub 地址 `https://github.com/the-syz/dsh-lit-hub`（走 pnpm 的 Git 安装，需要本机可访问 GitHub 且已安装 Git 并加入 PATH）；
   - 选择本仓库目录（本地目录安装，适合开发联调）；
   - 安装打包后的 `dsh-lit-hub-1.0.1.tgz`（`npm pack` 生成）。
2. 安装完成后点击「立即启用」，刷新界面（`Ctrl+R`）：侧栏出现 **文献库**，设置里出现 **文献库** 一节。
3. 首次使用：**设置 → 文献库 → 本地文献库** 选择库目录 → 预检 → 「纳入管理」。

> 兼容 DSH 0.2.x 与 0.3.x（含 0.3.0-rc.5）。需要 DSH 提供 `@deepseek-ai/cordis ^4.0.2` 与 `@deepseek-ai/dsh-tools >=0.2.0-rc.2 <0.2.1-0 || >=0.2.1-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`（见 `package.json` 的 `peerDependencies`），Node `^22.19.0 || >=24`。从 Git 安装的插件不显示版本区块，升级时在插件页卸载后重装，或从发现页更新。

### 从源码本地联调

```bash
git clone https://github.com/the-syz/dsh-lit-hub.git
cd dsh-lit-hub
npm install
npm run check        # 测试 + 语法检查，全部隔离在临时目录
```

改完 `dist/` 或 `lib/` 后，把产物同步到 DSH profile 的 `node_modules/dsh-lit-hub/`（或在插件管理里重装本地目录），并在插件管理里对 `include:dsh-lit-hub` 关一次再开一次（主机侧代码重载）；客户端改动刷新页面即可。

## 快速开始

1. **建库或纳管**：选择一个库目录（里面是专题子目录 + PDF），或从平铺目录启动建库向导。
2. **丢 PDF 进收件箱**：拖拽或点「添加文件」。重复文件会被标出；确认标题与专题后「全部入库」。
3. **补元数据**（可选）：设置 → 元数据里有待补数字时，可逐项补、从 Zotero 补、读 PDF/Crossref 补，或标记「不用补」。
4. **阅读**：列表点标题进入内置阅读器；点「并排对话」进入伴读，划词提问会带上当前论文。
5. **同步/引用**（可选）：设置里配置 Zotero / IMA / Obsidian 或切换引用库（BibTeX/RIS/EndNote）。

## 阅读与伴读

- 阅读器来自 MIT 许可的 `dsh-paper-reader`，随本包 vendored 在 `vendor/paper-reader/`，**不需要**另装上游插件；两者共用同一个库目录。
- 内置阅读器依赖 pdf.js 的 wasm，`reader/vendor/` 里的 wasm 必须与 `pdf.worker` 同版本（否则白屏）。
- 伴读会话 ID 使用 `dpr-<base64url(topic/name)>`，与阅读器划词提问保持一致；并排阅读通过原生右栏页签 `lit-hub-reader` 展示。
- 页头「新窗口打开」使用短时续期 token，不需要手动复制地址。

## 同步目标与引用库

在 **设置 → 文献库 → 同步目标** 中选择引用库（单选）与知识库（多选）。平台是镜像，本地库是唯一事实源。

| 目标 | 文档 | 说明 |
| --- | --- | --- |
| Zotero | [docs/zotero-workflow.md](docs/zotero-workflow.md) | 匹配顺序 DOI → SHA256 → 规范化标题；链接本地 PDF；问题清单与批量匹配 |
| IMA | [docs/ima-sync.md](docs/ima-sync.md) | 专题→知识库映射；上传前查重；对账已有条目；限流退避 |
| Obsidian | [docs/obsidian-sync.md](docs/obsidian-sync.md) | 单向发布笔记与索引页；托管块保护手工内容 |
| 本地 BibTeX / RIS | [docs/design.md](docs/design.md#5-引用导出) | 生成 `library.bib` / `library.ris`，切换时自动重建并备份 |
| EndNote | [docs/design.md](docs/design.md#5-引用导出) | 导出 RIS（`endnote-import.ris`）+ 读取 XML 导出建检索索引；不直接写 `.enl` |

> 凭据只保存在本机（Windows 上经 DPAPI 加密），接口与日志只显示掩码。详见 [docs/security.md](docs/security.md)。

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
    fulltext/                           # 内置全文索引
    glossary.json / glossary-auto.json  # 术语表
    endnote/index.json                  # EndNote XML 索引
    ingested/<日期>/                    # 入库原件归档
    trash/<日期>-<原因>/                # 回收站（可恢复）
    backup-meta/ · backup-cite/         # 修改前备份
```

- 大类只是 `meta.json` + `taxonomy.json` 的展示分组，不搬动 PDF 目录；阅读器只扫描一层专题目录。
- 收件箱与 `.` 开头的隐藏目录不会被当作专题。

## 与伴读插件的关系

本插件内置 `@ggboy123/dsh-paper-reader`（MIT）作为阅读器与伴读工具，并在 `cordis.patch.yml` 中提供 `preset-paper-reader` 伴读预设；若你的 profile 里还单独启用了上游 `@ggboy123/dsh-paper-reader`，请停用它以免两套阅读器抢同一个库目录。第三方来源与许可见 [NOTICE.md](NOTICE.md)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/design.md](docs/design.md) | 架构、模块划分、磁盘约定、核心流程、扩展点与限制 |
| [docs/security.md](docs/security.md) | 数据边界、凭据处理、网络出口与本地安全措施 |
| [docs/zotero-workflow.md](docs/zotero-workflow.md) | Zotero 匹配策略、extra 字段、附件方式、状态与限速 |
| [docs/ima-sync.md](docs/ima-sync.md) | IMA 配置、上传流程、对账与索引笔记 |
| [docs/obsidian-sync.md](docs/obsidian-sync.md) | Obsidian 笔记结构与 frontmatter、索引页、路径安全 |
| [docs/paper-ops.md](docs/paper-ops.md) | 单篇操作、状态语义、收件箱与元数据补齐 |
| [docs/troubleshooting.md](docs/troubleshooting.md) | 常见问题排查 |

![架构总览](docs/assets/architecture.svg)

## 目录结构

```
dsh-lit-hub/
  dist/                 主机与共享模块（30 个 .js，无需构建）
    index.js            插件入口：路由、工具、内置阅读器与伴读预设
    host.js             同源 API 路由、后台任务、静态阅读器接入
    library.js          库扫描、meta 读写、路径校验、专题改名
    inbox.js / parse.js 收件箱、上传去重、PDF 首页解析与 Crossref
    search.js / pinyin.js  元数据检索与拼音首字母
    fulltext.js / glossary.js / glossary-auto.js  全文索引与跨语言术语
    backfill.js / ai-meta.js / metaplan.js  元数据补齐、AI 与待补清单
    zotero.js / ima.js / obsidian.js / endnote.js / cite.js  平台与引用导出
    discover.js / organize.js / retention.js / paperfetch.js  辅助能力
  lib/client.js         DSH 客户端 UI
  vendor/paper-reader/  内置阅读器与伴读工具（MIT，第三方）
  assets/               图标（icon.svg / icon-180.png / icon-512.png）与真实界面截图（screenshots/）
  docs/                 专题文档、细节图（preview.svg）与 SVG 插图（assets/）
  locale/               中英文界面名称与描述（zh.json / en.json）
  icon.svg              插件图标
  test/                 32 个测试文件（node:test / 脚本断言）
  scripts/              test.mjs / check.mjs 运行脚本
  tools/                开发辅助脚本（不随包发布）
  cordis.patch.yml      DSH bundle 配置与伴读预设
  screenshots.json      插件市场详情页轮播截图清单
  package.json / README.md / CHANGELOG.md / LICENSE / NOTICE.md
```

## 开发与测试

```bash
npm test               # 逐文件运行全部测试（隔离 DSH_HOME 于临时目录）
npm run check          # 语法检查 + 全部测试
node test/config-health.mjs   # 配置体检（需要已配置的 DSH_HOME）
```

- 测试不会触碰你本机真实的文献库与 `local.json`；需要真实库的体检请看 `config-health.mjs`。
- 阅读器测试会实际渲染 React 组件并检查附件、wasm 路径；pdf.js 测试用 stub，不依赖外部网络。
- 新增功能请同时补充 `test/` 下的用例，并保持 `npm run check` 通过。

## 安全与隐私

- 插件没有遥测或统计；除你主动配置并触发的 Crossref / Zotero / IMA / 模型提供方外不向外发送数据。
- API Key 只保存在本机加密文件（Windows DPAPI），接口只返回掩码；日志不打印请求头与 Key。
- 路径读写校验在库根 / vault 之内；JSON 接口请求体上限 2MB；外部打开文件不经过 shell。

## 已知限制

- Obsidian 单向发布，不做双向同步。
- EndNote 不直接写 `.enl` 数据库（只导出 RIS 与读取 XML 导出）。
- 扫描件没有文字层时无法直接全文检索或抽元数据，需要手动/AI/OCR 补齐。
- 在阅读器/伴读里直接改名或删除文件不会自动改 `meta.json`，需用设置页的补建/清理入口。
- Zotero 写入约 1 req/s、IMA 上传串行；全库首次推送较慢。

## 致谢

- 内置阅读器与伴读工具：[dsh-paper-reader](https://github.com/GGboya/dsh-paper-reader)（MIT）
- 论文解析：[pdf.js](https://github.com/mozilla/pdf.js)（Apache-2.0）
- 中文拼音首字母：Unihan 数据

## License

[MIT](LICENSE) © dsh-lit-hub contributors
