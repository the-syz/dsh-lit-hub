# Changelog

## 1.4.3 — 2026-12-30

### 修复

- 恢复「依据 PDF 内容提取题名」为建库唯一主路径：`extractPaperTitle` 逐行取版式题名（扫描前置页、UDC/作者/单位过滤、中英文断行合并），OCR 文本仅作无文字层兜底；建库向导读取权重从只读 AI 改回读取全部正文内容的 `extractPaperTitle`，完成后再按内容题名重命名本地 PDF。
- 修复多行英文题名只剩前半句：单词续行（如 `exchangers`）此前会被单行候选过滤，导致 #160 等论文题名被截断；现在直接合并主号块之后同字号、同文种、语法未结束的原始行，遇到作者行（字号不同）立即停止。真实库 143 篇中 142 篇纯文本直接成功，剩余 1 篇（#61 仅有截断的 PDF 元数据）由 OCR 文本兜底；#160 得到完整题名。
- 「AI 补齐 / 全部补齐」改为确定性规则在前、模型兜底：Zotero → PDF 内嵌 DOI → Crossref / OpenAlex → 用 PDF 内容题名/旧题名检索 Crossref → PDF 创建年份 → 仍有缺口才调用 AI。补齐进度和结果分别显示「规则自动补齐 X 篇 + AI Y 篇」。
- 已有的「前半句旧题名」也可由规则修复：放宽 `titlePrefixOf` 的截断识别阈值并优先用 PDF 内容题名更正元数据标题（不覆盖与内容题名不同的人为标题）。临时副本实测 #160：从 `A model-based method for visualisation` 修复为完整题名，同时补齐年份 2020、期刊与 DOI `10.1021/acs.iecr.9b05490`。
- `test/backfill-test.mjs` 增加长题名截断识别回归；`npm run check` 50/50 通过。版本升至 `1.4.3`。

## 1.4.2 — 2026-12-30

### 修复

- 全文索引完成后自动生成术语表失败：后台模型调用不再继承当前会话的高推理档位，改为使用所选模型声明的最低推理档，并提高输出预算（首次生成 6000、增量更新 3000 token），避免思考过程耗尽额度导致 `finish=max-tokens`、模型没有返回文本。
- 模型回复被截断但已包含完整的术语组时，不再整批丢弃：`parseGlossaryGroups` 会从截断的 JSON 中提取已闭合的字符串数组并正常落盘；全部不可用时给出更清晰的错误提示，不再把原始 JSON 前缀直接显示在状态页。
- 索引面板明确提示「全文索引完成后自动生成、新增论文入库后自动增量更新」；未生成时显示「立即生成词表」，已生成后显示「重新生成词表」。
- 真实文献库验证：DSH 0.4 重载后自动触发词表生成，124 组 / 285 个术语成功写入 `.hub/glossary-auto.json`，状态区不再显示失败。`npm run check` 50/50 通过；版本升至 `1.4.2`。

## 1.4.1 — 2026-12-30

### 修复

- 建库题名识别现在会跳过「学位论文原创性声明 / 使用授权声明 / 学位论文数据集」等前置页，继续向后最多查找 8 页：实测图像封面 + 第 7 页摘要的研究生学位论文，能识别摘要页上方的真实题名，不再误取声明标题。
- 同字号 UDC / 作者信息不再与题名粘成超长文本块；两行大写英文题名也能识别（实测俄文期刊中的英文论文不再误取期刊名当题名）。
- 建库读取正文时过滤前置页并最多读 8 页，扫描封面但摘要页有文字的学位论文同样能按摘要内容归类；版式置信度低时会在已配置 OCR 的情况下尝试识别。
- 修复连续破折号题名、标题行内小号上标导致的断行，以及相邻大字号题名行拼接；补充中英文题名回归测试（`title-extract-test.mjs` 15 项断言）。
- 对真实文献库 143 篇重新实测：全部提取到题名，未发现误取声明/致谢/作者单位等异常；`npm run check` 全部通过。版本升至 `1.4.1`。

## 1.4.0 — 2026-12-29

### 新增

- 建库向导改为按 PDF 内容提取论文标题与聚类：读取开头 3 页正文，优先抽取 PDF 内真实标题（失败时复用已有 OCR 文本，再回退文件名），以标题 + 正文聚类，并把正文摘录交给模型起专题名；应用方案时自动将本地文件改为「编号-论文标题.pdf」。
- 整理时同步迁移旁挂文档（`.txt` / `.mineru.md` / `.pages.json` / 翻译 PDF / 元数据），合并旧 meta 并保留原 SHA、同步状态与来源信息；撤销整理时文件与附属文档一并迁回。
- 论文「⋯」菜单新增「打开论文所在位置」「按论文标题重命名文件」；文献库标题区新增「打开文献库位置」。重命名使用补齐后的元数据标题，保留编号与附属文件，可重复安全调用。
- 设置 → 文献库新增「收件箱位置」：默认在文献库内 `收件箱/`，首次纳管自动创建；支持选择其他目录或恢复默认，0.7 秒防抖自动应用，路径绑定当前文献库并同步给 `paper-fetch` 技能。
- 新增 `test/organize-content-test.mjs`（内容建库、重命名、附属文件迁移、撤销、收件箱位置与绑定关系）及 UI 源码断言；全量 `npm run check` 49/49 通过。版本升至 `1.4.0`。

### 修复

- 建库向导异步读取内容后，集成测试按实际任务状态轮询完成再校验。

## 1.3.0 — 2026-12-29

### 新增

- 索引与伴读共用一份转录缓存：伴读阅读 / 翻译 / 生词 / 全文检索时，若文献索引里已有完整且文字内容与当前 PDF（SHA256）一致的转录，就直接还原为缓存，不再重复抽 PDF 或 OCR；之后缺失的 `.txt` / `.mineru.md` / `.pages.json` 可由索引恢复，仍可单独删除 sidecar 而保留索引。索引尚未建立或正在补齐时照常实时转录；索引文本被截断、索引自写 sidecar 已失效或 PDF 已变化时自动回退，不把坏缓存交给伴读。
- 新增 `dist/transcript-cache.js` 与 `test/transcript-cache-test.mjs`，真实 PDF 临时副本已验证索引抽取、删除伴读 sidecar 后还原文本与页码一致；`npm run check` 48/48 通过。版本升至 `1.3.0`。

### 变更

- 伴读转录缓存格式兼容旧版：缓存元信息新增 `origin`（`dsh-lit-hub-index` / `dsh-lit-hub-reader` / `external`），旧缓存无标记按外部 / 旧版缓存处理；阅读器内修改 PDF 附近的 `.txt` 仍优先生效。

## 1.2.0 — 2026-12-29

适配 DeepSeek Harness 0.4（已在 `0.4.0-rc.1` 上验证加载与核心接口），继续兼容 DSH 0.2.x / 0.3.x。

### 新增

- `package.json` 与 `package-lock.json` 的 `@deepseek-ai/dsh-tools` peer 范围加入 `>=0.4.0-rc.1 <0.5.0-0`，并保留 0.2 / 0.3 分支；重新打包发布 1.2.0。
- 新增 `test/dsh04-compat-test.mjs`：验证 0.4 下没有旧会话列表时能立即调用 `openSession` 并挂载阅读页签，同时覆盖旧版等待列表后打开的路径。

### 修复

- 伴读「对话 / 并排对话」在 DSH 0.4 下迟迟不切换会话：`uiWorkspace.sessions` 列表 API 已移除，旧代码空等约 6 秒后才尝试打开。现在检测到新版接口缺失列表时直接调用 `uiWorkspace.openSession(sessionId)`（`openSession` 会自行切换主视图并加载历史）；旧版 DSH 仍走原有「等会话进列表再打开」流程。

### 变更

- 客户端版本号与 Crossref / Zotero / 元数据补齐请求的 User-Agent 更新为 `1.2.0`；README 安装说明与兼容范围更新为支持 DSH 0.4.x。

## 1.1.0 — 2026-12-29

文献管理插件的一次功能升级：设置全面自动应用、状态与逐篇操作统一折叠、索引增量补齐更准确，并接入 MinerU 免 Token 轻量 OCR、加密扫描件本地解密与索引 / 伴读 OCR 缓存复用。

### 新增

- 索引与伴读/OCR 共享缓存并自动跟进更新：全文索引优先复用文献旁的 `.txt`（伴读转录 / MinerU 轻量或云端 OCR）与 `.mineru.md`；`buildFulltextIndex` 在 `docs` 中记录 sidecar 指纹（类型 / 大小 / mtime / 内容 sha1），伴读或外部 OCR 更新文本后下次补齐或自动刷新自动改用新文本；失败篇目出现新 OCR 文本时即使 `retryFailed:false` 也直接零网络收录；删除 sidecar 仍复用已建索引，旧缓存无指纹时静默补记不重抽。新增 `test/fulltext-sidecar-test.mjs`。
- 加密 PDF 切片修复：新增依赖 `@neslinesli93/qpdf-wasm`，`splitPdfForLight` 对带空用户密码的 RC4/AES 加密扫描件先用 qpdf 解密再按页 / 体积切片（合规小文件也返回解密副本），需要打开密码的 PDF 报 `PDF_PASSWORD`；修正了加密件切片产出损坏 PDF 导致 MinerU 返回空 Markdown 的问题，并在调用后恢复 `process.exitCode` 不污染宿主进程。新增 `test/mineru-encrypted-test.mjs`。

- 状态浮层与逐篇清单统一折叠逻辑：新增通用 `FoldSection`（`lib/client.js`），平台状态、元数据状态、全文索引状态、逐篇索引管理、逐篇元数据清单与逐篇同步管理都按组折叠 / 展开；「已跳过 / 已标记不用补 / 已同步」默认折叠，未处理成功的组默认展开，标题行显示数量与批量操作，逐篇同步 / 提取 / 重新解析 / 恢复 / 跳过等按钮只在展开后的行内显示。元数据状态浮层现在也会列出已跳过文献（`GET /api/library/meta-issues` 新增 `skipped` 字段，不改原计数口径），可逐篇或批量恢复；索引状态浮层与逐篇索引管理支持逐篇重新解析 / 建立。所有状态浮层与弹窗改为内容区独立滚动、底部操作区（补齐 / 全部处理 / 重新检查 / 关闭等）始终固定在底部可见。
- 设置内的逐篇管理与加载进度条：索引与检索页新增「逐篇索引管理…」二级弹窗（列出全部未收录 / 未建索引文献，支持逐篇「重新解析 / 建立」、补齐 / 重建 / 暂停 / 继续，并显示进度条与上次结果）；同步与导出页的 Zotero / IMA / Obsidian 各自新增「逐篇同步管理…」二级弹窗（全部 / 待处理筛选，逐篇同步或写入、跳过 / 恢复、批量同步剩余，轮询任务进度并显示上次同步结果）；元数据补齐、OCR 解析、AI 补齐、建库向导的分类任务与内置阅读器打开 PDF 时均有进度条，建库向导从 `/api/organize/job` 读取阶段与百分比。新增逐篇重试接口 `POST /api/fulltext/reindex-one`；`runOrganizeJob` 的 `organizeJob.progress` 记录「选择模型 / 扫描文献 / … / 完成」阶段，`/api/fulltext/build` 与 `/api/library/backfill-job` 等轮询任务在前端显示实时进度。
- 状态卡片（首页总览）保持精简不变；更细的逐篇操作与全部索引/同步设置集中放在「设置」里，避免出现外面能操作、设置里找不到入口的情况。
- 新增 MinerU 免 Token 轻量解析（`dist/mineru-light.js`）：调用 `mineru.net` 官方 Agent 接口（`/api/v1/agent/parse/file`，无需登录或 API Key）。「设置 → 阅读与伴读 → 扫描件解析」新增「MinerU 轻量解析（免 Token）」选项，开关写入 `local.json` 的 `mineruLight.enabled`（阅读器自身 MinerU 配置保持 off）。超过 10MB 或 20 页的 PDF 用 `pdf-lib` 保序按页 / 体积切块（单页超 10MB 报错），分块串行提交；429 / 5xx / 网络错误退避重试，轮询超时与错误码映射为中文提示。各块 Markdown 顺序合并为 `.mineru.md`，纯文本写入 `.txt`，页码偏移与分块信息写入 `.pages.json` / `.mineru-light.json`；再次解析命中缓存不重复上传，`force` 可重跑。
- 全文索引与元数据 OCR 接入轻量解析：本地抽不出文字时，开启轻量开关会自动识别并写入索引（来源 `mineru-light`）；`buildFulltextIndex` 不再复用空的旧提取记录，打开开关后点「补齐索引」即可自动重试之前未收录的扫描件；`backfillPlan` 的 OCR 提示与 `/api/fulltext/issues` 的引导按开关显示，状态总览的索引任务详情与索引清单显示「轻量解析第 N/M 块 · 状态」。新增 `test/mineru-light-test.mjs`（54 项断言：切片、本地 HTTP mock、缓存、索引回退、设置接口往返）。
- 状态总览「元数据」「全文索引」卡片新增「查看」清单浮层（`GET /api/library/meta-issues`、`GET /api/fulltext/issues`）：元数据按「还没建基础记录 / 缺作者年份 / 扫描件待识别」分组，显示本次能否一键补齐；索引按「未收录（附可读失败原因）/ 还没建索引」分组，浮层内可直接「补齐索引 / 重建索引 / 索引设置」，`GET /api/fulltext/issues` 兼作详细索引状态接口。新增 `test/issues-test.mjs`。
- 设置页重排为 6 个页签：文献库 / 元数据与分类 / 索引与检索 / 同步与导出 / 阅读与伴读 / 帮助与说明（`LitHubSettings` 左侧导航、支持 `initialTab`）。新增「索引与检索」页：启用全文索引开关、索引状态与建立 / 重建、术语表维护、语义检索（端点 / 模型 / API Key，`EmbedSettings`）与「发现本机服务」；索引关闭时说明影响并隐藏索引面板与语义检索设置。「同步与导出」只保留同步目标、各平台凭据与引用导出；「阅读与伴读」只留翻译与 MinerU，并提示语义检索已移到索引页；总览浮层里的「索引设置」直接跳到本页。新增 `test/settings-ui-test.mjs`。
- 统一状态层（`dist/status.js`）：按既有事实派生每篇的元数据（完整/缺/不全/已跳过）、全文索引（已建/排队中/未收录/未建）状态和全库各平台进度，`/api/state` 增加逐篇 `metaState` / `indexState` / `readState` 与全库 `statusSummary`，不污染元数据文件；索引失败原因（扫描件/加密/无文件等）转为可读说明。阅读进度仍逐篇保留在 `readState`，但全库 `statusSummary` 不再计数未读 / 在读 / 已读完 / 已检验。
- 首页状态总览：文献库首页顶部显示元数据、全文索引及 Zotero / IMA / Obsidian 的进度条与数字，可「收起 / 展开」（记忆在 localStorage `lit-hub.ovCollapsed`，收起时只留一行摘要）。**收起时用颜色显示整体状态**：最前面一枚圆点是全库整体状态（红=有失败 / 未收录，蓝=有任务正在进行，黄=还有待补 / 待同步 / 待决定，灰=有项还没开始或已跳过，绿=全部办妥），后面每个分项（元数据、索引、各已启用平台、进行中任务）各带彩色圆点且文字同色，分项颜色反映该项自身状态（如索引有失败为红、有未建为黄，平台有失败为红、有待同步为黄、全部完成为绿）。元数据格子提供「建立 / 补齐」按钮（`POST /api/library/build-meta`：建最小 meta → 规则补齐 → 当前模型 AI 补齐），索引格子提供「建立 / 补齐」按钮（`POST /api/fulltext/build`，只补未建，已建不重抽）；Zotero 有待同步 / 失败时可「同步」、IMA 有待上传 / 失败时可「上传」、Obsidian 可「写入」重建笔记，已启用的平台还有「查看」进入待处理清单。运行中的全文索引、元数据、手动 Zotero 同步与 IMA 上传任务显示进度；全文索引与元数据任务可「暂停 / 继续」。
- 文献列表每行改为无交互的彩色圆点：元数据、全文索引、已启用的平台（Zotero / IMA / Obsidian）各一枚，不显示阅读计数；悬停浮层已去掉，点行尾「⋯」或右键直接在菜单里列出每项的文字状态（如「Zotero 已关联 / 未关联」），原操作项与「查看详细状态」保留。设置里新增可折叠的「状态与操作说明」卡片，放颜色图例、圆点顺序、各按钮含义和任务说明，并新增 `test/status-ui-test.mjs`。
- 新增 `POST /api/library/build-meta` 一键「建立元数据」后台任务（`runBuildMetaJob`，与手工补齐共用 `backfillJob` 进度与暂停），以及 `test/build-meta-test.mjs`（14 项断言）。
- 新增 `POST /api/jobs/pause`（`{id:'fulltext'|'meta', paused:boolean}`）与 `test/status-jobs-test.mjs`（38 项断言）。
- 修复 `/api/library/clean-orphans` 与 `/api/library/backfill-metas` 路由把 `root` 当函数调用（`root()`）导致请求报错的问题。

### 变更

- 设置页全面改为自动应用，移除所有「保存更改 / 保存设置」类按钮：新增通用 `useAutoApply` hook（开关 / 下拉 / 按钮立即提交，文本输入 500–900ms 防抖；连续改动走 Promise 链串行落盘，卸载时补发未提交改动；签名比对避免首屏回写）。覆盖分类映射（`TaxonomySettings`）、Obsidian（`ObsidianSettings`）、语义检索（`EmbedSettings`，仍保留独立「清除」按钮）、EndNote（`EndNoteSettings`，加载已存路径）、元数据逐篇手工表单（`MetaManualForm`，标题中不再有「保存」按钮）、翻译与 MinerU 解析（`ReaderSettings`，本地 / 云端地址与 Key 分开维护，切换方式立即提交，成功后更新输入基线避免再次切回时丢地址）、IMA（`ImaSettings`）与 Zotero（`ZoteroSettings`）；应用成功 / 失败状态就地显示，密钥输入框占位改为「已设置，留空不改」。
- 配合自动应用的接口行为：`POST /api/reader-settings` 的翻译配置允许显式提交空的端点 / 模型以停用自定义端点，留空 API Key 沿用已保存的值；语义检索的端点 / 模型提交空字符串会清空对应字段，全部清空则删除配置文件（密钥同样留空保持）；`POST /api/taxonomy` 允许保留暂无专题的大类，避免自动保存时被过滤。新增 `test/auto-apply-test.mjs`（用最小 React hooks 运行时实测防抖、立即应用、未加载不提交、串行落盘与卸载补发），更新 `test/settings-ui-test.mjs` 断言无保存类按钮并检查各设置组件接入自动应用。

### 修复

- 补齐索引被当成全库重建：`buildFulltextIndex` 现在区分 `build`（首次）/ `fill`（补齐）/ `rebuild`（全量重抽）/ `retry`（单篇重试）。补齐只把新增、PDF 变化（SHA256）或上次失败（且允许重试）的篇目作为候选，读取已有文字缓存直接复用，候选进度用 `total = 本次候选数`，完成后 `total` 恢复为全库篇数；`refreshFulltextIfBuilt` 自动刷新不再反复重试已知失败篇目，手动补齐才重试，`force:true` 或「重建索引」才全量重抽。索引 UI 拆分为「补齐索引」（`build(false)`）与「重建索引」（`build(true)`），状态浮层、逐篇索引弹窗与设置页都显示当前阶段（正在补齐 / 重新解析 / 重建 / 建立）与候选进度；轻量解析未开启且仍有扫描件未收录时，设置页和索引清单明确提示先去「扫描件解析」开启再补齐。新增 `test/fulltext-fill-test.mjs`（增量补齐、缓存复用、内容变化、失败重试与自动刷新）并扩展 `mineru-light-test.mjs` / `settings-ui-test.mjs`。
- 全文索引进度浮层在重建/补齐完成后仍一直显示「已开始建立索引…」、看起来像卡住：改为在 `building` 为真期间显示当前进度，轮询到 `building:false` 后清除旧提示并显示「索引处理完成：已收录 X 篇，Y 篇仍未收录」。`LocalIndexPanel` 与全新的「逐篇索引管理」弹窗统一使用任务状态驱动轮询；如果扫描件没有文字层且未开启 MinerU 轻量解析，它们会留在「未收录」并附可读原因和开启入口，不会假装成功。
- 逐篇重新解析：`POST /api/fulltext/reindex-one` 只重抽指定文献，其它文献沿用旧缓存；已完成/失败的文献后可再次单篇重试，无需整库重建。内置阅读器在 PDF 载入阶段显示进度条，载入完成后淡出。
- ⋯ 菜单偶发把外部同步状态显示成 `[object Object]`（Zotero）或误显示为「待决定」（IMA）：列表接口返回状态字符串，而单篇详情接口返回原始同步对象（含 `status` / `decided_at` / `reason` / `error`），菜单拿到详情后对象覆盖了字符串。现在 `syncInfo` / `paperStatusItems` 统一取对象里的 `status` 字符串并按 `decided_at` 判断是否已跳过，菜单、详情与圆点颜色保持一致；详情视图需要的原始 `reason` / `error` 仍保留。新增 `test/status-ui-test.mjs` 断言覆盖对象状态、折叠颜色与整体状态优先级，并在设置「状态与操作说明」补充折叠颜色说明。
- 阅读器显示不了中文 PDF：内置 pdf.js 现在会传入 `cMapUrl`、`cMapPacked`、`standardFontDataUrl` 与 `iccUrl`，并把同版本（pdfjs-dist@6.3.289）的 CMap（168 个 .bcmap，另附 LICENSE）、标准字体（Foxit/Liberation）与 ICC 配置打包进 `reader/vendor/`；未嵌入中文字体、使用 GBK-EUC-H / UniGB-UCS2-H 映射的 PDF 之前只显示数字和标点，现在正文可完整显示并参与查找。补上 qcms_bg.wasm 以启用 ICC 色彩；`/paper-reader/vendor/` 静态路由允许 `cmaps/`、`standard_fonts/`、`iccs/` 子目录并仍拒绝路径穿越。新增 `test/reader-font-assets-test.mjs`。
- 建库向导重新生成时整版专题名降级为关键词命名（`named_by: heuristic` / `naming_error: no json`）：起名调用改为使用模型声明里的最低推理档（避免思考吃掉输出额度），`maxTokens` 提到 3600，最多重试一次；回复被截断时逐个抠出已完整的组对象，先保留部分模型名、其余再兜底；模型给出的重复专题名自动去重且保持 10 字以内，关键词兜底名不再重名；若上次方案是模型命名且成员完全一致，这次模型失败也不会覆盖旧名，而是沿用旧名并记录 `reused_names` 与失败原因。
- 建库向导模型起名：`nameClusters` 在 `text-delta` 之后不再重复追加 `block-end` 的完整文本（避免 JSON 被拼成两份而静默回退到占位名「分组 N」）；模型名清洗并截短到 10 个字以内，关键词兜底名同样不超过 10 字；方案记录 `naming_error` 并在客户端日志可见；提示语改为「关键词命名」不再误称「按关键词起名」；新增 `test/organize-naming-test.mjs`。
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
