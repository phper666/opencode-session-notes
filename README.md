# Session Notes

OpenCode Desktop V2（GUI 插件 contract `1.22`）的会话笔记插件：把随手记的 Markdown 笔记按会话分开保存，同时提供跨会话总览。

## 项目简介（中文）

Session Notes 是给 OpenCode Desktop 用的原生 GUI 插件，不依赖内嵌网页或外部编辑器。它把笔记入口放在每个会话输入框上方的「笔记」胶囊、标题栏外的 `/note` 命令以及 `mod+shift+m` 快捷键里，弹框打开即可直接输入。

输入内容会自动保存为当前会话的草稿，关闭弹框或重启应用都不会丢；按 `Mod+Enter` 会把它记成一条正式笔记。编辑器带常用 Markdown 格式工具栏（加粗、斜体、标题、列表、有序列表、引用、行内代码、链接），底部有「预览 / 返回编辑」切换渲染效果。顶部两个标签分别管理「当前会话」和「全部会话」：

- **当前会话**：编辑当前会话的草稿和已保存笔记，可继续编辑或删除笔记
- **全部会话**：只读总览所有会话的已保存笔记和草稿，草稿带「草稿」标签；每条笔记显示所属会话标题（tag）和时间，点击会话标题可直接跳到对应会话

旧版本或未打开过笔记弹框的会话会在首次进入「全部会话」时自动扫描并归档，草稿也会一并显示。

## Features

- Composer pill and `/note` command (`mod+shift+m`) to open the notes dialog
- Current-session Markdown editor with formatting toolbar and auto-save
- Bottom `预览 / 返回编辑` toggle for rendered Markdown
- `Mod+Enter` records the draft as a note (or finishes editing an existing note)
- Tabs: `当前会话` (editable session notes + draft) and `全部会话` (read-only cross-session overview including drafts)
- Click a session title tag in `全部会话` to open and focus that session
- Notes and drafts survive restarts; per-session store plus a global archive (`allNotes`)

## Install (local development)

Copy this folder to `~/.config/opencode/plugins/session-notes`, then enable it in
OpenCode Desktop: **Settings → Extensions → Plugins → Session Notes**.

中文安装教程（含 AI 安装 prompt）见 [INSTALL.md](./INSTALL.md)。

## Files

- `plugin.toml` — GUI plugin manifest (`notes`, contract 1.22)
- `init.js` — plugin implementation
- `icons/logo.svg` — composer pill and session tag icon

## Storage

- `notes` (session scope): `{ items: [{ id, text, created }], draft }`
- `allNotes` (global scope): archived copies of saved notes and drafts used by the `全部会话` tab
