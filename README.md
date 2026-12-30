<div align="center">
  <img src="docs/assets/hero.svg" alt="dsh-lit-hub：DeepSeek Harness 文献管理插件" width="100%">
  <br><br>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3F9E9A.svg" alt="MIT License"></a>
    <img src="https://img.shields.io/badge/Node-%E2%89%A522.19-4B5D8F.svg" alt="Node >= 22.19">
    <img src="https://img.shields.io/badge/DeepSeek%20Harness-Plugin-6C7FD8.svg" alt="DeepSeek Harness Plugin">
    <a href="https://www.npmjs.com/package/dsh-lit-hub"><img src="https://img.shields.io/npm/v/dsh-lit-hub.svg" alt="npm version"></a>
    <img src="https://img.shields.io/badge/version-1.4.3-D9825B.svg" alt="version 1.4.3">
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
    <td width="50%"><img src="assets/screenshots/library.png" alt="文献库主界面：状态总览、专题树与论文列表"><br><sub><b>文献库</b>：状态总览（元数据 / 全文索引 / 外部同步）、专题树与论文列表</sub></td>
    <td width="50%"><img src="assets/screenshots/inbox.png" alt="收件箱：拖入的 PDF 自动解析题名、DOI 与专题并可逐个修改"><br><sub><b>收件箱</b>：自动解析题名 / DOI / 专题，可逐个修改或跳过</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/screenshots/search.png" alt="页头检索：同时显示元数据命中与带页码的正文命中"><br><sub><b>双通道检索</b>：元数据命中 + 带页码与片段的正文命中</sub></td>
    <td width="50%"><img src="assets/screenshots/settings.png" alt="文献库设置：索引与检索页的全文索引开关、索引状态、语义检索与本机服务发现"><br><sub><b>设置</b>：六个页签，索引开关 / 状态 / 术语表 / 语义检索集中在「索引与检索」</sub></td>
  </tr>
</table>

### 完整流程与阅读示意

![文献工作流](docs/assets/workflow.svg)

![并排阅读与伴读界面示意](docs/assets/reading.svg)

<p align="center"><sub>并排阅读 · 界面示意（实际界面随版本略有差异）</sub></p>

## 功能总览

| 模块 | 你得到什么 |
| --- | --- |
| 收件箱 | 多选/拖拽添加 PDF；SHA256 查重（同批 + 库内）；行内改标题、切专题、删除；确认后自动分配编号并归档，原件留在 `.hub/ingested/`。收件箱默认位于文献库目录内的「收件箱」，首次纳管自动创建；可在「设置 → 文献库 → 收件箱位置」选择其他目录或恢复默认（修改后 0.7 秒自动应用并创建目录，`paper-fetch` 技能也会跟随更新） |
| 文献库 | 大类 → 专题树、按编号/入库时间排序、新入库徽标；首页状态总览可折叠，元数据、全文索引、Zotero、IMA、Obsidian 各自显示进度条与数字，有待办的格子带一键动作（元数据「建立 / 补齐」、索引「建立 / 补齐」、平台「同步 / 上传 / 写入」，另可「查看」待处理清单），运行中的任务显示在总览下方并可暂停 / 继续。收起时摘要里每项带彩色圆点、文字用同色（绿=全部办妥，蓝=进行中，黄=还有待补 / 待同步 / 待决定，红=有失败 / 未收录，灰=未开始 / 已跳过），最前面另有全库整体状态点（按 红 > 蓝 > 黄 > 灰 > 绿 取最需要留意的一档）。每行用彩色圆点表示元数据、索引和已启用平台的状态（绿=办妥 / 蓝=进行中 / 黄=缺信息 / 红=失败 / 灰=未开始或已跳过），不计数阅读进度；点行尾「⋯」或右键直接在菜单里看每项的文字状态与操作（详情接口返回原始同步对象时也会正确归一化为文字状态与颜色），详细原因在「查看详细状态」，颜色图例和各按钮含义放在设置里的「状态与操作说明」。点元数据 / 全文索引格子的「查看」会弹出逐篇清单：元数据清单列出还没建基础记录、缺作者或年份、扫描件待识别的文献（可逐篇处理或一键补齐），以及可展开查看的已跳过文献（可逐篇恢复）；索引清单列出未收录（附失败原因）和还没建索引的文献（可逐篇重新解析 / 建立，也可补齐 / 重建 / 打开索引设置）。所有浮层和二级弹窗都按组分折叠，标题行可点开 / 收起，底部操作按钮始终固定可见，逐篇操作只在展开后显示。更细的操作在「设置」里：索引与检索页有「逐篇索引管理…」二级弹窗（列表逐篇重新解析 / 建立、补齐 / 重建 / 暂停 / 继续），同步与导出页的每个平台都有「逐篇同步管理…」二级弹窗（全部 / 待处理筛选、按失败 / 待处理 / 已跳过 / 已同步分组折叠、逐篇同步或写入、跳过 / 恢复、批量同步剩余）。建库向导、元数据/索引补齐、翻译/OCR、同步任务以及内置阅读器打开 PDF 时都有进度条，不会干等 |
| 检索 | 标题、作者、编号、DOI、标签、摘要、拼音首字母；中英术语扩展；搜索框同时查元数据与正文 |
| 全文索引 | 默认内置，不用配凭证；按 PDF 的 SHA256 复用索引；返回页码与片段，点击阅读器跳到那一页并高亮关键词。**索引与伴读共享 OCR / 转录数据**：建索引时优先读文献旁的 `<stem>.txt`（伴读 / MinerU）与 `<stem>.mineru.md`，不会对已有文字的篇目重复 OCR；索引成功后若伴读或外部 OCR 又更新了这些 sidecar，下一次「补齐索引」或自动刷新会发现指纹变化并改用更新后的文字（无需重建全库）；之前未收录的篇目一旦有了新 OCR 文本，即使自动刷新不重试失败篇也会直接零网络收录。删除 sidecar 不影响已建索引缓存。**伴读直接复用索引转录（1.3.0）**：阅读、翻译、生词与全文检索在索引已有完整转录、且文字内容与当前 PDF 的 SHA256 一致时，直接还原文字与分页，不再重复抽 PDF 或 OCR；索引自写的 sidecar 丢失或删除后可由索引恢复。索引未建立、正在补齐、PDF 已更新或索引文本不完整时自动回退到伴读自身转录。设置在「设置 → 索引与检索」：启用开关、索引状态、建立 / 补齐 / 重建、暂停 / 继续、术语表维护与语义检索端点都在这一页；「逐篇索引管理…」列出全部未收录 / 未建文献，可逐篇「重新解析 / 建立」（`POST /api/fulltext/reindex-one` 只重抽这一篇）并查看进度与上次结果。**补齐索引只处理新增、内容变化、上次未收录的篇目，以及出现更新 OCR 文本的篇目，已有有效缓存的文献直接复用；只有「重建索引」才会全量重抽**。扫描件需要先在「设置 → 阅读与伴读 → 扫描件解析」选择「MinerU 轻量解析（免 Token）」（选好自动生效）并点「补齐索引」才会自动识别；没开启时它们会留在「未收录」并提示去开启，开启后补齐会重新解析这些之前失败的篇目并显示候选进度与 OCR 分块进度（免费接口串行识别，首次可能要等一会儿） |
| 扫描件解析 | 在「设置 → 阅读与伴读 → 扫描件解析」三选一：**MinerU 轻量解析（免 Token、免登录）** / 本地 MinerU / 云端精准解析。轻量走 `mineru.net` 官方 Agent 接口，只产出纯文字（不识别图片、复杂表格与公式），单文件超过 10MB 或 20 页会自动按页 / 体积切片、顺序合并并缓存；元数据里的「OCR 解析」也复用这个开关。带空打开密码的加密扫描件（常见于只限制修改权限的 PDF）会在本地先用 qpdf-wasm 解密，再对解密后的副本切片上传，原文件不变；需要输入打开密码的 PDF 会报明确错误 |
| 跨语言术语 | 全文索引建好后自动生成中英术语表，新增论文入库后自动增量更新；后台生成固定使用模型最低推理档，遇到输出截断也会保留已完整的术语组并继续使用；支持手工追加，设置页（索引与检索）可重建或用 AI 批量翻译 |
| 元数据 | 从 Zotero、PDF 首页 DOI、Crossref 补全；支持 AI 与 MinerU OCR；只补空字段；可标记「不用补」 |
| 阅读 | 内置阅读器 + 翻译/公式/页码跳转；阅读器页签、并排对话、新窗口打开；与伴读会话绑定 |
| 伴读 | 复制 `paper-reader` 伴读预设：先给检查问题、不直接喂摘要，支持划词提问与多会话 |
| 设置 | 分六个页签：文献库 / 元数据与分类 / 索引与检索 / 同步与导出 / 阅读与伴读 / 帮助与说明。索引相关的开关、状态、术语表、语义检索和「发现本机服务」都在「索引与检索」，并可打开「逐篇索引管理…」弹窗；同步目标、凭据、引用导出与各平台「逐篇同步管理…」弹窗在「同步与导出」；元数据页有逐篇元数据清单（AI 补齐 / OCR / 导入 Zotero / 跳过）；翻译与扫描件解析（MinerU）在「阅读与伴读」；颜色图例和状态说明在「帮助与说明」。设置里覆盖了首页总览提供的操作，耗时操作都有进度条。**所有设置项改完即自动应用，没有保存按钮**：开关、选项和按钮立即生效，文字输入停顿约 0.5–0.9 秒后自动写入；连续改动会排队依次提交，关闭界面时把未发出的改动补发；密钥留空不会覆盖已保存的值，清空语义检索端点 / 模型会清除对应配置 |
| Zotero | 优先挂已有条目，不重复新建；链接本地 PDF（linked_file）；问题清单与单篇/批量同步 |
| IMA | 按专题映射知识库上传 PDF；请求节流与限流退避；与 IMA 已有条目对账 |
| Obsidian | 单向发布 Markdown 笔记 + 索引页；保留你手工添加的 frontmatter 键 |
| 引用库 | 生成 `library.bib` / `library.ris`，引用键首次生成后固定；EndNote 导出 RIS 并索引 XML 导出 |
| 本机发现 | 自动探测 Obsidian / Zotero / IMA 与 Ollama / LM Studio，并一键写入阅读器嵌入配置 |
| 建库向导 | 平铺 PDF 目录可检测、按内容聚类、一键建专题并支持撤销；模型分类时显示阶段、百分比与说明。**按 PDF 实际内容建库**：先读取每篇 PDF 的开头和前几页，按版式提取论文题名（能跳过扫描封面、原创性声明、数据集等前置页，最多查到第 8 页；必要时回退已有 OCR 文本或文件名），按正文内容聚类并生成专题名；确认应用后把 PDF 重命名为「编号-论文标题.pdf」，同步迁移 `.txt` / `.mineru.md` / `.pages.json` 等附属文件并合并旧元数据，撤销时全部迁回。之后补齐/修改过的论文元数据标题可通过论文行尾「⋯ → 按论文标题重命名文件」再次同步到本地文件名（保留编号与附属文件） |
| 元数据补齐 | 点「全部补齐」或逐篇「AI 补齐」时，先走无需模型的确定性规则：Zotero → PDF 内嵌 DOI → Crossref / OpenAlex → 用 PDF 内容题名或旧题名检索 Crossref → PDF 创建年份兜底；只有剩下的作者/年份仍缺时才调用模型。规则阶段还能用 PDF 内容题名修复已有的截断/占位题名（如只保留前半句的旧题名）。进度条与结果会区分「规则自动补齐」和「AI 补齐」篇数 |
| 清理 | 入库原件 / 回收站 / 元数据备份 / 引用库备份按保留天数自动或手动清理 |

**快速定位本地文件**：文献库页标题旁有「打开文献库位置」；每篇论文行尾「⋯」菜单里有「打开论文所在位置」，会打开资源管理器（macOS 访达 / Linux 文件管理器）并选中该 PDF。

## 安装

### 在 DeepSeek Harness 里安装

1. 打开 DSH 的 **插件 → 添加插件**，以下任一方式：
   - **推荐：输入 npm 包名 `dsh-lit-hub`**（从 npm registry 安装，不需要本机安装 Git）；
   - 输入 GitHub 地址 `https://github.com/the-syz/dsh-lit-hub`（走 pnpm 的 Git 安装，需要本机可访问 GitHub 且已安装 Git 并加入 PATH）；
   - 选择本仓库目录（本地目录安装，适合开发联调）；
   - 安装打包后的 `dsh-lit-hub-1.4.3.tgz`（`npm pack` 生成）。
2. 安装完成后点击「立即启用」，刷新界面（`Ctrl+R`）：侧栏出现 **文献库**，设置里出现 **文献库** 一节。
3. 首次使用：**设置 → 文献库 → 本地文献库** 选择库目录 → 预检 → 「纳入管理」。

> 兼容 DSH 0.2.x、0.3.x 与 0.4.x（含 0.3.0-rc.5 与 0.4.0-rc.1）。需要 DSH 提供 `@deepseek-ai/cordis ^4.0.2` 与 `@deepseek-ai/dsh-tools >=0.2.0-rc.2 <0.2.1-0 || >=0.2.1-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`（见 `package.json` 的 `peerDependencies`），Node `^22.19.0 || >=24`。从 Git 安装的插件不显示版本区块，升级时在插件页卸载后重装，或从发现页更新。DSH 0.4 已移除旧的会话列表快照，本版本直接调用 `uiWorkspace.openSession` 打开伴读会话，不再空等旧列表。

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
3. **补元数据**（可选）：设置 → 元数据与分类里有待补数字时，可逐项补、从 Zotero 补、读 PDF/Crossref 补，或标记「不用补」。
4. **阅读**：列表点标题进入内置阅读器；点「并排对话」进入伴读，划词提问会带上当前论文。
5. **同步/引用**（可选）：设置里配置 Zotero / IMA / Obsidian 或切换引用库（BibTeX/RIS/EndNote）。

## 阅读与伴读

- 阅读器来自 MIT 许可的 `dsh-paper-reader`，随本包 vendored 在 `vendor/paper-reader/`，**不需要**另装上游插件；两者共用同一个库目录。
- 内置阅读器依赖 pdf.js 的 wasm，`reader/vendor/` 里的 wasm 必须与 `pdf.worker` 同版本（否则白屏）。
- pdf.js 的 CMap、标准字体与 ICC 色彩配置同样随插件本地打包（`reader/vendor/{cmaps,standard_fonts,iccs}/`）：宋体等中文未嵌入的 PDF 不再只显示数字和标点，离线也能正常阅读。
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
  dist/                 主机与共享模块（32 个 .js，无需构建）
    index.js            插件入口：路由、工具、内置阅读器与伴读预设
    host.js             同源 API 路由、后台任务、静态阅读器接入
    library.js          库扫描、meta 读写、路径校验、专题改名
    inbox.js / parse.js 收件箱、上传去重、PDF 首页解析与 Crossref
    search.js / pinyin.js  元数据检索与拼音首字母
    fulltext.js / glossary.js / glossary-auto.js  全文索引与跨语言术语
    mineru-light.js       扫描件 MinerU 轻量解析（切片、限频重试、合并缓存）
    backfill.js / ai-meta.js / metaplan.js  元数据补齐、AI 与待补清单
    zotero.js / ima.js / obsidian.js / endnote.js / cite.js  平台与引用导出
    discover.js / organize.js / retention.js / paperfetch.js  辅助能力
  lib/client.js         DSH 客户端 UI
  vendor/paper-reader/  内置阅读器与伴读工具（MIT，第三方）
  assets/               图标（icon.svg / icon-180.png / icon-512.png）与真实界面截图（screenshots/）
  docs/                 专题文档、细节图（preview.svg）与 SVG 插图（assets/）
  locale/               中英文界面名称与描述（zh.json / en.json）
  icon.svg              插件图标
  test/                 41 个测试文件（node:test / 脚本断言）+ config-health.mjs 体检脚本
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
- 开启「MinerU 轻量解析」后，扫描件、或本地抽不出文字的 PDF 会按页 / 体积切块上传到 `mineru.net` 官方接口（免 API Key），结果缓存回文献目录；关闭开关即恢复纯本地提取，不会上传。本地 / 云端 MinerU 解析则会把对应 PDF 发给你配置的服务。
- API Key 只保存在本机加密文件（Windows DPAPI），接口只返回掩码；日志不打印请求头与 Key。
- 路径读写校验在库根 / vault 之内；JSON 接口请求体上限 2MB；外部打开文件不经过 shell。

## 已知限制

- Obsidian 单向发布，不做双向同步。
- EndNote 不直接写 `.enl` 数据库（只导出 RIS 与读取 XML 导出）。
- 扫描件没有文字层时无法直接全文检索或抽元数据：可在「设置 → 阅读与伴读 → 扫描件解析」开启 MinerU 轻量解析（免 Token，只出纯文字；单页超过 10MB、需要打开密码或损坏、接口限流会失败并在索引清单里提示具体原因），再点「补齐索引」或在元数据清单里点「OCR 解析」；要保留公式 / 表格 / 图片结构请改用本地或云端精准解析。
- 在阅读器/伴读里直接改名或删除文件不会自动改 `meta.json`，需用设置页的补建/清理入口。
- Zotero 写入约 1 req/s、IMA 上传串行；全库首次推送较慢。

## 致谢

- 内置阅读器与伴读工具：[dsh-paper-reader](https://github.com/GGboya/dsh-paper-reader)（MIT）
- 论文解析：[pdf.js](https://github.com/mozilla/pdf.js)（Apache-2.0）
- 中文拼音首字母：Unihan 数据

## License

[MIT](LICENSE) © dsh-lit-hub contributors
