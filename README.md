# Session Notes

在 OpenCode Desktop 里随手记会话笔记：输入自动保存，跨会话回看，点一下跳回原会话。

## 解决的痛点

- **聊久了容易忘**：输入框上方点「笔记」或按 `⌘+Shift+M`（Windows/Linux 为 `Ctrl+Shift+M`），随手记下待追问的问题；输入即自动保存，关掉或重启都不丢。
- **笔记散落在不同会话**：顶部「全部会话」汇总所有会话的笔记和草稿，每条带所属会话标题；点击会话标题直接跳回那个会话。
- **不想装重型编辑器**：原生 Markdown 输入 + 格式工具栏 + 预览按钮，秒开、不卡、不加载网页。

## 截图

界面示意（实际外观随 OpenCode 主题和系统字体略有差异）：

![当前会话](docs/screenshots/current-session.png)

![全部会话](docs/screenshots/all-sessions.png)

## 功能

- 输入框胶囊按钮、`/note`、`⌘+Shift+M`（Windows/Linux 为 `Ctrl+Shift+M`）打开笔记弹框
- 当前会话：Markdown 源码编辑、格式工具栏、自动保存草稿、底部「预览 / 返回编辑」
- `⌘+Enter`（Windows/Linux：`Ctrl+Enter`）把草稿记为一条笔记，或完成对已有笔记的编辑
- 全部会话：只读跨会话总览，包含已保存笔记和草稿（草稿带「草稿」标签）
- 点击全部会话里的会话标题 tag → 关闭弹框并跳转/聚焦对应会话
- 笔记与草稿按会话隔离，重启保留；首次进入全部会话会归档旧会话内容

## 安装

把仓库放到 `~/.config/opencode/plugins/session-notes`，在 OpenCode Desktop 里打开
**Settings → Extensions → Plugins → Session Notes** 启用。

详细中文教程（含 AI 安装 prompt）见 [INSTALL.md](./INSTALL.md)。

## 文件

- `plugin.toml` — GUI 插件清单（`notes`，contract 1.22）
- `init.js` — 插件实现
- `icons/logo.svg` — 胶囊/会话 tag 图标
- `docs/screenshots/` — README 界面示意截图

## 存储

- `notes`（session 级）：`{ items: [{ id, text, created }], draft }`
- `allNotes`（global 级）：已保存笔记和草稿的跨会话归档，供「全部会话」总览使用
