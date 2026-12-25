# 安装教程

> **仅适用于 OpenCode Desktop V2**（GUI 插件 API，`contract = "1.22"`，已在 v2.6.4 验证）。不支持 OpenCode CLI / TUI、OpenCode V1 或其他编辑器。

## 前置条件

- 已安装 OpenCode Desktop V2 与 Git（方式一需可用的 `bash`）
- 可访问 GitHub 仓库 `https://github.com/phper666/opencode-session-notes`（已公开）

## 方式一：安装脚本（推荐）

```bash
d=$(mktemp -d) && git clone https://github.com/phper666/opencode-session-notes.git "$d" \
  && bash "$d/scripts/install.sh" && rm -rf "$d"
```

脚本会备份旧目录、克隆或快进更新到 `~/.config/opencode/plugins/session-notes`、校验必需文件并执行 `node --check init.js`。

让 AI 帮你安装时，把上面命令和下面一句发给它：

```text
运行上面的安装命令，然后提示我在 Settings → Extensions → Plugins 启用/批准 Session Notes；不要自动修改信任状态。
```

**首次启用必须你本人在 OpenCode Desktop 里点击批准**（审批绑定文件 SHA-256，无法由 CLI 代点）。打开 **Settings → Extensions → Plugins**，找到 **Session Notes (notes)** 打开并批准；未出现则重启 Desktop。

## 方式二：手动安装

```bash
git clone https://github.com/phper666/opencode-session-notes.git \
  ~/.config/opencode/plugins/session-notes
```

然后在 Settings → Extensions → Plugins 启用并批准，点输入框上方「笔记」胶囊、按 `⌘+Shift+M`（Windows/Linux `Ctrl+Shift+M`）或输入 `/note`。

## 使用、权限与限制

功能说明、权限（`process`、`workspace-write`）、存储与限制见 [README.md](./README.md)。

## 更新

```bash
git -C ~/.config/opencode/plugins/session-notes pull --ff-only
```

或重跑方式一命令。更新后文件 SHA 变化，需要重新启用/批准一次。

## 常见问题

- **克隆失败/仓库不存在**：确认网络可访问 GitHub，并检查仓库地址 `https://github.com/phper666/opencode-session-notes.git`。
- **Plugins 里看不到 Session Notes**：确认 `~/.config/opencode/plugins/session-notes/plugin.toml` 存在，然后重启 Desktop。
- **`/note` 或快捷键无反应**：当前需已打开一个会话（`requiresSession: true`）。
