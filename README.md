# Session Notes

在 OpenCode Desktop 里随手记会话笔记：每个会话一个自动保存的 Markdown 输入框，跨会话回看，点一下跳回原会话。

> **支持范围：仅 OpenCode Desktop V2（GUI 插件 API，contract 1.22，已在 v2.6.4 验证）。不支持 OpenCode CLI / TUI、OpenCode V1 或其他编辑器。**

## 功能

- 输入框胶囊按钮、`/note`、`⌘+Shift+M`（Windows/Linux 为 `Ctrl+Shift+M`）打开笔记弹框；输入即自动保存。
- 工具栏支持常用 Markdown 格式（含删除线）；编辑区默认实时预览 Markdown 效果，可关闭或切换全屏预览。预览图片按 `ui.image` 渲染并限制最大 620×420（全部会话展开最大 560×420）；点击图片全屏查看，支持按钮缩放、`⌘`/`Ctrl`+右键点击处放大、`⌘`/`Ctrl`+左键缩小、双指/滚动平移；不支持滚轮缩放或原生捏合（当前插件 API 未暴露 `onMagnify`）。
- 插入图片：剪贴板图片（macOS/Windows，单张 ≤ 4MB；Linux 不显示该选项）、工作区图片文件、图片链接。剪贴板图片保存到 `.opencode/notes-images/`，正文只写相对路径；删除笔记不会自动删除图片。
- 「全部会话」只读总览：每个会话一篇，按更新时间排序，折叠显示摘要与最多 3 张缩略图，可展开全文或点会话标题跳转；摘要/渲染正文支持直接选择复制（也可用「复制」按钮）。
- 笔记按会话隔离；旧版多条笔记/草稿自动合并为单篇。

## 截图

![当前会话](docs/screenshots/current-session.png)

![全部会话](docs/screenshots/all-sessions.png)

## 安装

见 [INSTALL.md](./INSTALL.md)；可执行安装/更新脚本 `scripts/install.sh`。

## 文件

- `plugin.toml` — GUI 插件清单
- `init.js` — 插件实现
- `scripts/install.sh` — 安装/更新脚本
- `icons/logo.svg` — 胶囊/会话 tag 图标
- `docs/screenshots/` — 界面示意图

## 存储

- `notes`（session 级）：`{ text, updated }`
- `allNotes`（global 级）：每个会话一篇的归档
- 图片：当前工作区 `.opencode/notes-images/`
