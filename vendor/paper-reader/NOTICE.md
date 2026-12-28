# 第三方代码声明 / Third-party notices

本包包含来自 **dsh-paper-reader**（论文伴读）的代码，按 MIT 许可再分发。

## 1. 上游项目

- 名称：`@ggboy123/dsh-paper-reader`
- 版本：**1.12.1**（`vendor/paper-reader/package.json` 保留原始版本号，供阅读器页面的版本徽标读取）
- 作者：GGboya
- 仓库：<https://github.com/GGboya/dsh-paper-reader>
- 许可：MIT，`Copyright (c) 2026 GGboya`，全文见 `vendor/paper-reader/LICENSE`

## 2. 本包拷贝了什么

| 路径 | 内容 | 是否修改 |
| --- | --- | --- |
| `vendor/paper-reader/dist/` | 宿主侧全部模块（转录、检索、学习档案、翻译、阅读器 HTTP 路由、agent 工具） | 未修改，原样拷贝 |
| `vendor/paper-reader/reader/` | 内置阅读器页面 `index.html` 与其 `vendor/`（KaTeX、pdf.js 等） | 未修改，原样拷贝 |
| `vendor/paper-reader/runtime/babeldoc-driver.py` | 双语 PDF 生成驱动（可选，未配置翻译时不会调用） | 未修改，原样拷贝 |
| `vendor/paper-reader/LICENSE` | 上游 MIT 许可全文 | — |
| `vendor/paper-reader/README.upstream.md` | 上游 README（保留原貌，便于对照功能与配置项） | — |

**没有**拷贝上游的 `lib/client.js`（它自己的三栏工作台 UI）和 `cordir.patch.yml`（它自己的 bundle 声明）：本插件不启用上游界面，阅读通过本插件面板内嵌的同一个阅读器页面完成。

## 3. 本包改了它的什么

以下为最初接入时的外层接线（此后对 `vendor/` 内文件的补丁见第 6 节）：

1. `dist/index.js` 在启用阅读器时调用上游的 `apply(ctx, config)`，并把 `dataDir` 做成 getter，始终指向本插件当前的受管库目录；
2. `cordis.patch.yml` 复制了上游随包附带的「论文伴读」agent preset（persona + 压缩组），id 仍为 `preset-paper-reader`；
3. 工具名保持 `list_papers / transcribe_pdf / search_paper / study_progress / study_update` 不变。

升级上游时：用新版本覆盖 `vendor/paper-reader/{dist,reader,runtime}` 三个目录、更新本文件的版本号即可，外层接线无需改动。

## 4. 上游内嵌的第三方组件

| 组件 | 许可 | 位置 |
| --- | --- | --- |
| KaTeX | MIT | `vendor/paper-reader/reader/vendor/` |
| PDF.js | Apache-2.0 | `vendor/paper-reader/reader/vendor/` |

它们的许可声明随文件保留在 `reader/vendor/` 内。分发本包时请一并保留。

## 5. 商标

MIT 许可不授予商标权。本插件不以 `dsh-paper-reader` / `论文伴读` 作为自己的名称或图标；文档中提及仅为说明来源（"阅读器来自 dsh-paper-reader，MIT"）。

## pdf.js 的 wasm 解码器（2026-11-16 补）

 与  必须与  **同一个 pdfjs-dist 版本**，否则扫描件（JBIG2 / JPEG2000）会整页白屏、页数正常但没有像素。

当前取自 （与 reader 打包的 pdf.js 版本一致），许可：、（随文件一并保留）。

升级阅读器时：先看  的版本，再从同版本 pdfjs-dist 包里取这 4 个文件覆盖。

## pdf.js 的 wasm 解码器（2026-11-16 补）

`reader/vendor/{jbig2,openjpeg}.wasm` 与 `*_nowasm_fallback.js` 必须与 `reader/vendor/pdf.worker.min.mjs` **同一个 pdfjs-dist 版本**；
版本不一致时扫描件（JBIG2 / JPEG2000）会页数正常但整页没有像素——也就是白屏。

当前取自 `pdfjs-dist@6.3.289`（与 reader 打包的 pdf.js 一致）。许可文件 `LICENSE_JBIG2`、`LICENSE_OPENJPEG` 随文件保留。

升级阅读器时：先看 `reader/vendor/pdf.worker.min.mjs` 的版本，再从同版本 pdfjs-dist 包里取这 4 个文件覆盖。

## 6. 本地补丁记录 / Local patches

`vendor/paper-reader/dist/` 与 `vendor/paper-reader/reader/index.html` 并非逐字节等同上游，升级覆盖后需要重新应用：

- **DSH 0.3 认证兼容**：`dist/host.js` 的 `/paper-reader` 路由声明 `auth: 'required'`，并保留 0.2.x 的 `connection.requestRejection` 校验与 0.3 的 peer 兜底。
- **pdf.js 字体与色彩资源（2026-12-27）**：`reader/vendor/` 新增 `cmaps/`（168 个 `.bcmap`，另附 `LICENSE`）、`standard_fonts/`（Foxit 与 Liberation 字体及其许可）、`iccs/`（ICC 配置，CC0）、`qcms_bg.wasm` 与 `LICENSE_PDFJS`、`LICENSE_QCMS`、`LICENSE_PDFJS_QCMS`，全部取自与 `pdf.worker.min.mjs` 同版本的 `pdfjs-dist@6.3.289`。`reader/index.html` 的三处 `getDocument` 统一传入 `PDF_FONT_OPTIONS`（`cMapUrl`、`cMapPacked: true`、`standardFontDataUrl`、`iccUrl`）；`dist/host.js` 的 `/vendor/` 静态路由允许 `cmaps/`、`standard_fonts/`、`iccs/` 子目录，并拒绝 `..` 路径穿越。原因：未嵌入中文字体的 PDF（GBK-EUC-H / UniGB-UCS2-H 等）缺 CMap 时中文整段不显示、只余数字和标点；缺 ICC wasm 时 CMYK 色彩退化为错误颜色。

升级阅读器时：先看 `reader/vendor/pdf.worker.min.mjs` 的版本，再从同版本 `pdfjs-dist` 包整体替换 `cmaps/`、`standard_fonts/`、`iccs/` 与 `qcms_bg.wasm`，并确认 `index.html` 的 `PDF_FONT_OPTIONS` 与路由白名单仍在。
