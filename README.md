# Session Notes

Session-scoped Markdown notes for OpenCode Desktop V2 (plugin contract 1.22).

## Features

- Composer pill and `/note` command (`mod+shift+m`) to open the notes dialog
- Current-session Markdown editor with formatting toolbar and auto-save
- Bottom `预览 / 返回编辑` toggle for rendered Markdown
- `Mod+Enter` records the draft as a note (or finishes editing an existing note)
- Tabs: `当前会话` (editable session notes) and `全部会话` (read-only cross-session overview)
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
