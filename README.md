# Session Notes

在 OpenCode Desktop 里随手记会话笔记：每个会话一个自动保存的 Markdown 输入框，跨会话回看，点一下跳回原会话。

> **支持范围：仅 OpenCode Desktop V2（GUI 插件 API，contract 1.22，已在 v2.6.4 验证）。不支持 OpenCode CLI / TUI、OpenCode V1 或其他编辑器。**

## 解决的痛点

- **聊久了容易忘**：输入框上方点「笔记」或按 `⌘+Shift+M`（Windows/Linux 为 `Ctrl+Shift+M`），随手记下待追问的问题；输入即自动保存，关掉或重启都不丢。
- **笔记散落在不同会话**：顶部「全部会话」汇总每个会话的笔记，显示会话标题和更新时间；点击会话标题直接跳回那个会话。
- **不想装重型编辑器**：原生 Markdown 输入 + 格式工具栏 + 预览按钮，秒开、不卡、不加载网页。

## 截图

界面示意（实际外观随 OpenCode 主题和系统字体略有差异）：

![当前会话](docs/screenshots/current-session.png)

![全部会话](docs/screenshots/all-sessions.png)

## 功能

- 输入框胶囊按钮、`/note`、`⌘+Shift+M`（Windows/Linux 为 `Ctrl+Shift+M`）打开笔记弹框
- 当前会话：一个自动保存的 Markdown 编辑器，带格式工具栏、图片插入和底部「预览 / 返回编辑」
- 图片：工具栏「🖼」支持三种方式：
  - **剪贴板图片**（macOS / Windows）：macOS 走 `osascript` 读剪贴板，Windows 走 `powershell.exe` + `System.Windows.Forms.Clipboard` 读剪贴板；自动保存到当前工作区 `.opencode/notes-images/clipboard-*.png`，笔记里插入短相对路径（也可直接在编辑区粘贴截图触发同样流程，≤ 4MB；Linux 暂不支持）
  - **工作区图片文件**：选择当前工作区内的本地图片，按工作区相对路径插入
  - **图片链接**：`https://...` 或 `data:image/...`
  - 预览：预览区按路径用 `ui.image` 真实渲染图片（居中等比缩略图，最大 620×160）；点击图片在应用内全屏弹框预览（`size: "fullscreen"`，默认单个全屏 ui.surface 按 `contain` 居中铺满；图片弹框顶部有操作说明：支持按钮（− / + / 🔍 放大镜切换 200%/100% / 适应）、⌘（macOS）/ Ctrl（Windows/Linux）+右键点击处放大 ×1.5（锚定点击位置）、+左键点击缩小 ÷1.5、放大后双指滑动/滚动平移；不再用滚轮/双指缩放（避免放大后想平移却误触缩放）；macOS 原生双指捏合是 Rune MagnifyEvent，当前 OpenCode 插件 API 未暴露 onMagnify，插件无法接收
  - 权限：`process`（macOS 调 `osascript`，Windows 调 `powershell.exe` 读剪贴板）+ `workspace-write`（把图片写入工作区）；Linux 不显示剪贴板图片选项
- 全部会话：每个会话一篇笔记的只读总览，按更新时间排序；默认折叠为「摘要 + 最多 3 张缩略图 + 图片数」，点「展开 / 收起」查看全文，点会话标题跳转
- 点击全部会话里的会话标题 tag → 关闭弹框并跳转/聚焦对应会话
- 笔记按会话隔离，重启保留；首次进入全部会话会扫描并归档旧会话内容

## 安装

**仅支持 OpenCode Desktop V2**（GUI 插件 API，`contract = "1.22"`；不支持 CLI / TUI / V1）。

把仓库放到 `~/.config/opencode/plugins/session-notes`，在 OpenCode Desktop 里打开
**Settings → Extensions → Plugins → Session Notes** 启用。

详细中文教程（含 AI 安装 prompt）见 [INSTALL.md](./INSTALL.md)。

## 文件

- `plugin.toml` — GUI 插件清单（`notes`，contract 1.22）
- `init.js` — 插件实现
- `icons/logo.svg` — 胶囊/会话 tag 图标
- `docs/screenshots/` — README 界面示意截图

## 存储

- `notes`（session 级）：`{ text, updated }`，当前会话的一篇笔记
- `allNotes`（global 级）：每个会话一篇的跨会话归档，供「全部会话」总览使用
- 图片文件：当前工作区 `.opencode/notes-images/`（笔记正文只保存相对路径；删除笔记不会自动删除图片文件）
