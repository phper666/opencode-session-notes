# 安装教程

> **仅适用于 OpenCode Desktop V2**（GUI 插件 API，`contract = "1.22"`，已在 v2.6.4 验证）。
> 不支持 OpenCode CLI / TUI、OpenCode V1 或其他编辑器。

## 前置条件

- 已安装 OpenCode Desktop V2（当前验证版本 v2.6.4；CLI / TUI 不可用）
- 已安装 Git
- 有仓库访问权限：本仓库为 **私有**，需要先被邀请为 collaborator；或把仓库改为 Public

## 方式一：让 AI 帮你安装（推荐）

把下面整段发给有终端权限的 AI 编代码代理：

```text
请帮我安装 OpenCode Desktop 的 GUI 插件 Session Notes，步骤：

1. 如果目录 ~/.config/opencode/plugins/session-notes 已存在，先改名为
   ~/.config/opencode/plugins/session-notes.bak-$(date +%Y%m%d-%H%M%S)
2. 执行：
   git clone https://github.com/phper666/opencode-session-notes.git \
     ~/.config/opencode/plugins/session-notes
   （如果已经有这个仓库目录，改为 git pull --ff-only）
3. 校验以下文件存在：
   ~/.config/opencode/plugins/session-notes/plugin.toml
   ~/.config/opencode/plugins/session-notes/init.js
   ~/.config/opencode/plugins/session-notes/icons/logo.svg
4. 如果可执行 node --check，运行 node --check ~/.config/opencode/plugins/session-notes/init.js
5. 告诉我：打开 OpenCode Desktop → Settings → Extensions → Plugins → 找到
   Session Notes（notes）并启用/批准。不要尝试自动修改信任状态。
```

AI 能完成下载、放到插件目录和校验；但**首次启用必须你本人在 OpenCode Desktop 里点批准**（审批绑定文件 SHA-256，无法由 CLI 代点）。启用后如果插件没出现，重启 OpenCode Desktop。

## 方式二：手动安装

```bash
git clone https://github.com/phper666/opencode-session-notes.git \
  ~/.config/opencode/plugins/session-notes
```

然后：

1. 打开 OpenCode Desktop
2. 进入 **Settings → Extensions → Plugins**
3. 找到 **Session Notes / notes**，打开开关并批准
4. 在会话输入框上方点「笔记」胶囊，或按 `⌘+Shift+M`（Windows/Linux 为 `Ctrl+Shift+M`）/ 输入 `/note`

## 使用方式

- **当前会话**：单栏 Markdown 编辑器，当前会话只有一篇笔记，输入即自动保存
- 工具栏：加粗、斜体、标题、列表、引用、行内代码、链接、插入图片
- 图片支持：点击工具栏「🖼」选择「剪贴板图片」（仅 macOS）、「工作区图片文件」或「图片链接」；剪贴板图片/截图会自动保存到当前工作区 `.opencode/notes-images/`，Markdown 只写入短路径；也可直接在编辑区粘贴截图触发保存（macOS，单张 ≤ 4MB）
- 预览区用 `ui.image` 按路径真实渲染图片（离等比缩略图最大 620×240，OpenCode 的 `ui.markdown` 不渲染图片），旧笔记中的 `data:image/...` 也兼容；点击图片在应用内全屏弹框预览（默认全屏 surface contain 居中铺满；图片弹框顶部显示操作提示；支持按钮（− / + / 🔍 放大镜 / 适应）、鼠标滚轮/双指滑动缩放、⌘+右键放大/⌘+左键缩小；macOS 原生捏合是 Rune MagnifyEvent，OpenCode 插件 API 暂无 onMagnify，第三方插件无法接收真捏合）
- 权限：`plugin.toml` 申请 `process`（`/usr/bin/osascript` 读取 macOS 剪贴板）和 `workspace-write`（写图片到工作区）；首次升级需在 Settings → Extensions → Plugins 重新批准
- 限制：Windows/Linux 不显示剪贴板图片选项；工作区图片只能选择当前工作区内的文件；图片文件名不自动清理
- 底部「预览 / 返回编辑」切换渲染视图
- 顶部「当前会话 / 全部会话」标签：全部会话为只读跨会话总览，每个会话显示一篇笔记与更新时间，点击会话标题 tag 可直接跳到该会话
- 笔记按会话隔离；旧版的多条笔记/草稿会在升级后自动合并为一篇

## 更新

```bash
git -C ~/.config/opencode/plugins/session-notes pull --ff-only
```

更新后文件 SHA 变化，需要回到 **Settings → Extensions → Plugins** 重新启用/批准一次。

## 权限与存储

- `plugin.toml` 申请 `process`、`workspace-write` 两个 capability
- 存储使用 OpenCode 本地插件 store：
  - `notes`（session 级）：当前会话的一篇笔记 `{ text, updated }`
  - `allNotes`（global 级）：每个会话一篇的跨会话归档，用于「全部会话」总览
- 剪贴板/粘贴图片保存在当前工作区 `.opencode/notes-images/`

## 常见问题

- **克隆失败/仓库不存在**：仓库是私有的，请先让 owner 邀请你为 collaborator，或改用 Public 访问
- **Plugins 里看不到 Session Notes**：确认目录名和路径是 `~/.config/opencode/plugins/session-notes/plugin.toml`，然后重启 OpenCode Desktop
- **改了文件后插件没生效**：文件 SHA 变化导致信任失效，重新启用一次即可
- **`/note` 或快捷键无反应**：确认当前已打开一个会话（`requiresSession: true`）
