# NOTICE

本仓库包含第三方代码，按 MIT 许可再分发。

## dsh-paper-reader（论文伴读）

- 来源：`@ggboy123/dsh-paper-reader@1.12.1`，作者 **GGboya**
- 仓库：<https://github.com/GGboya/dsh-paper-reader>
- 许可：MIT，`Copyright (c) 2026 GGboya`（全文见 `vendor/paper-reader/LICENSE`）
- 位置：`vendor/paper-reader/`

被拷贝的部分：`dist/`（宿主侧全部模块）、`reader/`（阅读器页面与 vendor 资源）、`runtime/babeldoc-driver.py`。
**未拷贝**上游的 `lib/client.js`（它自己的工作台 UI）与它自己的 bundle 声明；上游文件未做修改。

本仓库对它的使用方式：在 `dist/index.js` 中调用其 `apply()` 挂载工具与 `/paper-reader/*` 路由，并把 `dataDir` 指向本插件当前受管库目录；`cordis.patch.yml` 复制了它随包附带的「论文伴读」agent preset。

具体清单、改动说明与升级步骤见 **`vendor/paper-reader/NOTICE.md`**。

## 内嵌的第三方组件

| 组件 | 许可 | 位置 |
| --- | --- | --- |
| KaTeX | MIT | `vendor/paper-reader/reader/vendor/` |
| PDF.js | Apache-2.0 | `vendor/paper-reader/reader/vendor/` |

## 商标

MIT 许可不授予商标权。本插件不以「论文伴读」或其作者名作为产品名称/图标，文档中的提及仅用于说明代码来源。
