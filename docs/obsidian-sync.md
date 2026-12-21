# Obsidian 笔记发布

> 范围：本地文献库 → Obsidian vault（单向发布 Markdown 笔记 + 索引页）。

## 配置

设置 → 文献库 → 同步目标 → 知识库勾选 **Obsidian**：

| 字段 | 说明 |
| --- | --- |
| Vault | 选择本机已打开的 Obsidian vault（自动读取 `%APPDATA%/obsidian/obsidian.json`），也可手动粘贴路径。 |
| 笔记目录 | 相对 vault 的目录，默认 `文献笔记`；必须是 vault 内的相对路径，不能用 `..` 或盘符。 |
| 附带 PDF | 可选：把 PDF 复制到 vault 并在笔记里链接。 |
| 写入全文 | 默认关闭；开启后笔记会附加从 PDF 抽取的正文。 |

## 每篇笔记的组成

```
---
no: "42"
title: "Example paper title"
topic: "示例专题"
category: "示例大类"
authors: ["Doe, Jane"]
year: 2024
venue: "Example Journal"
doi: "10.1000/example"
tags: [example, literature]
cite_key: "doe2024example42"
sha256: "…"
pdf: "示例专题/42-Example paper title.pdf"
managed_by: lit-hub
updated: "2024-01-01T00:00:00.000Z"
---

# Example paper title

> [!info] 元数据
> 作者 / 年份 / 期刊 / DOI

## 摘要

……

## 我的笔记

<!-- 这里是你自己的内容 -->

%% hub:begin managed %%
由 dsh-lit-hub 托管的内容（自动更新）
%% hub:end managed %%
```

- frontmatter 只更新插件托管的键，**你手工添加的其他键会保留**。
- 纯数字字符串（编号、DOI 等）会加引号，避免被 YAML 解析成数字。
- 托管块 `%% hub:begin/end %%` 内的内容会被更新，块外你写的笔记不会被动。

## 索引页

- `文献索引.md` 放在 vault 根目录，列出大类 → 专题 → 论文链接（`[[笔记名]]`），便于在 Obsidian 里按图索骥。
- 重建索引不会删除你的其他笔记；本插件以前生成、已失效的笔记会被移入 `<vault>/.trash/lit-hub/`。

## 打开笔记

在文献库右键 →「查看同步状态」或设置页的笔记列表里点击，可调用 Obsidian 的 URI 打开对应笔记；系统不支持自动打开时会返回笔记路径供手动打开。

## 限制

- 单向：Obsidian 里的手工修改不会同步回本地库（不会自动改元数据）。
- 移动 vault 后需要在设置里重新选择路径。
- 原生 Obsidian 不解析插件托管块语法时，`%%` 注释默认在阅读视图隐藏，编辑视图可见。

## 安全说明

- 路径校验：笔记目录与写入目标都会经过 `assertInside`，拒绝绝对路径、`..` 与越出 vault 的写入。
- 删除仅限本插件以前生成且仍在托管记录中的笔记。
- 不联网；只读写你选择的本地 vault。
