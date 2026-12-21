# 安装教程

> 适用于 OpenCode Desktop V2（GUI 插件 API，`contract = "1.22"`）。

## 前置条件

- 已安装 OpenCode Desktop（当前验证版本 v2.6.4）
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

- **当前会话**：单栏 Markdown 编辑器，输入即自动保存；`⌘+Enter`（Windows/Linux：`Ctrl+Enter`）记为一条笔记
- 工具栏：加粗、斜体、标题、列表、引用、行内代码、链接
- 底部「预览 / 返回编辑」切换渲染视图
- 顶部「当前会话 / 全部会话」标签：全部会话为只读跨会话总览，草稿带「草稿」标签，点击会话标题 tag 可直接跳到该会话
- 已保存笔记和草稿都按会话隔离；全部会话总览会同时显示草稿（带「草稿」标签）

## 更新

```bash
git -C ~/.config/opencode/plugins/session-notes pull --ff-only
```

更新后文件 SHA 变化，需要回到 **Settings → Extensions → Plugins** 重新启用/批准一次。

## 权限与存储

- `plugin.toml` 不申请任何特权 `capabilities`（不使用 embeds / network / process 等）
- 存储仅使用 OpenCode 本地插件 store：
  - `notes`（session 级）：当前会话的草稿和笔记
  - `allNotes`（global 级）：已保存笔记与草稿的跨会话归档，用于「全部会话」总览

## 常见问题

- **克隆失败/仓库不存在**：仓库是私有的，请先让 owner 邀请你为 collaborator，或改用 Public 访问
- **Plugins 里看不到 Session Notes**：确认目录名和路径是 `~/.config/opencode/plugins/session-notes/plugin.toml`，然后重启 OpenCode Desktop
- **改了文件后插件没生效**：文件 SHA 变化导致信任失效，重新启用一次即可
- **`/note` 或快捷键无反应**：确认当前已打开一个会话（`requiresSession: true`）
