// Session-scoped notes for OpenCode Desktop (native editor + preview toggle + tabs).
// Current-session tab edits ui.field Markdown; All-sessions tab lists archived notes.
// Entries: composer pill, /note command (mod+shift+m).
// Drafts and notes live in Store.SessionValue per session; archive mirrors both
// saved notes and drafts in a global Store.Value so other sessions can be browsed.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const MUTED = Object.freeze({ size: 12, color: "text-muted" });
const ROW = Object.freeze({ gap: 8, align: "center" });
const TOOL = Object.freeze({ size: 12, px: 8, py: 4, radius: 6, variant: "ghost" });
const PANE_H = 300;
const TABS = Object.freeze([
  { id: "current", label: "当前会话" },
  { id: "all", label: "全部会话" },
]);

module.exports = plugin.defineWindow((ctx) => {
  const Sessions = ctx.GetService("Sessions");
  const Store = ctx.GetService("Store");
  const Toast = ctx.GetService("Toast");
  const Dialog = ctx.GetService("Dialog");
  const Tabs = ctx.GetService("Tabs");

  const notes = Store.SessionValue("notes", { items: [], draft: "" });
  const archive = Store.Value("allNotes", { items: [] });
  const editor = ctx.CreateEditor("");
  // Structural updates and text redraws. The field keeps a stable key so focus
  // and selection survive the redraw on each keystroke.
  const dirty = ctx.CreateSignal();

  let seq = 0;
  let editingId = null;
  let activeSession = "";
  let loading = false;
  let preview = false;
  let tab = "current";
  let migrated = false;

  function get(session) {
    const v = notes.Get(session);
    return {
      items: v && Array.isArray(v.items) ? v.items : [],
      draft: v && typeof v.draft === "string" ? v.draft : "",
    };
  }

  function put(session, v) {
    notes.Set(session, v);
  }

  function routed() {
    const s = Sessions.Routed();
    return s ? s.id : "";
  }

  function targetSession() {
    return activeSession || routed();
  }

  function archiveItems() {
    const v = archive.Get();
    return v && Array.isArray(v.items) ? v.items : [];
  }

  function sessionTitle(id, fallback) {
    let title = "";
    if (id) {
      try {
        const s = Sessions.Get(id);
        if (s && typeof s.title === "string") title = s.title.trim();
      } catch (err) {}
    }
    return title || fallback || "未命名会话";
  }

  // Mirror this session's notes and draft into the global archive, replacing its
  // previous entries. Drafts carry draft: true so they are not re-imported as notes.
  function syncArchive(session) {
    if (!session) return;
    const prev = archiveItems();
    const prevSession = prev.filter((x) => x && x.sessionId === session);
    const prevTitle = (prevSession[0] || {}).sessionTitle || "";
    const prevDraft = prevSession.find((x) => x && x.draft);
    const title = sessionTitle(session, prevTitle);
    const next = prev.filter((x) => x && x.sessionId !== session);
    const v = get(session);
    for (const n of v.items) {
      if (!n || typeof n.id !== "string") continue;
      next.push({
        id: n.id,
        sessionId: session,
        sessionTitle: title,
        text: typeof n.text === "string" ? n.text : "",
        created: typeof n.created === "number" ? n.created : 0,
      });
    }
    if (v.draft) {
      next.push({
        id: "__draft__",
        sessionId: session,
        sessionTitle: title,
        text: v.draft,
        created: prevDraft && typeof prevDraft.created === "number" ? prevDraft.created : Date.now(),
        draft: true,
      });
    }
    archive.Set({ items: next });
  }

  // Restore notes/draft from the archive when the per-session store has none
  // (for example after the 50-session session-store window evicted it).
  function hydrateSession(session) {
    if (!session) return;
    const v = get(session);
    const entries = archiveItems().filter((x) => x && x.sessionId === session);
    if (!entries.length) return;
    const archivedItems = entries
      .filter((x) => !x.draft && typeof x.id === "string")
      .map((x) => ({
        id: x.id,
        text: typeof x.text === "string" ? x.text : "",
        created: typeof x.created === "number" ? x.created : 0,
      }));
    const draftEntry = entries.find((x) => x && x.draft && typeof x.text === "string");
    const items = v.items.length ? v.items : archivedItems;
    const draft = v.draft ? v.draft : draftEntry ? draftEntry.text : "";
    if (items !== v.items || draft !== v.draft) put(session, { items, draft });
  }

  // One-time import of notes/drafts written before the global archive existed.
  // Scans known sessions once; later changes arrive through syncArchive calls.
  function discoverArchive() {
    if (migrated) return;
    migrated = true;
    let sessions = [];
    try {
      sessions = Sessions.List() || [];
    } catch (err) {
      sessions = [];
    }
    sessions = sessions
      .filter((s) => s && typeof s.id === "string" && s.id)
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
    const next = archiveItems().slice();
    const known = new Set(next.map((x) => x && x.sessionId));
    let changed = false;
    for (const s of sessions) {
      if (known.has(s.id)) continue;
      let v;
      try {
        v = notes.Get(s.id);
      } catch (err) {
        continue;
      }
      const items = v && Array.isArray(v.items) ? v.items : [];
      const draft = v && typeof v.draft === "string" ? v.draft : "";
      if (!items.length && !draft) continue;
      const title = (typeof s.title === "string" && s.title.trim()) || sessionTitle(s.id, "");
      for (const n of items) {
        if (!n || typeof n.id !== "string") continue;
        next.push({
          id: n.id,
          sessionId: s.id,
          sessionTitle: title,
          text: typeof n.text === "string" ? n.text : "",
          created: typeof n.created === "number" ? n.created : 0,
        });
      }
      if (draft) {
        next.push({
          id: "__draft__",
          sessionId: s.id,
          sessionTitle: title,
          text: draft,
          created: typeof s.updated === "number" ? s.updated : typeof s.created === "number" ? s.created : 0,
          draft: true,
        });
      }
      known.add(s.id);
      changed = true;
    }
    if (changed) archive.Set({ items: next });
  }

  function allNotes() {
    return archiveItems()
      .filter((x) => x && typeof x.text === "string")
      .sort((a, b) => (b.created || 0) - (a.created || 0));
  }

  function switchTab(next, session) {
    if (session) activeSession = session;
    if (next === "all") {
      discoverArchive();
      syncArchive(targetSession());
    }
    tab = next === "all" ? "all" : "current";
    dirty.Fire();
    if (tab === "current" && !preview) focusEditor();
  }

  function openSession(sessionId) {
    if (!sessionId) return;
    Dialog.Close();
    if (!Tabs.Open({ sessionId, focus: true })) {
      Toast.Info("无法打开该会话");
    }
  }

  function focusEditor() {
    task.defer(() => editor.Focus());
  }

  function loadEditor(text) {
    loading = true;
    editor.SetText(text);
    loading = false;
  }

  function saveDraft(session, text) {
    if (!session) return;
    const v = get(session);
    if (editingId) {
      v.items = v.items.map((n) => (n && n.id === editingId ? { ...n, text } : n));
    } else {
      v.draft = text;
    }
    put(session, v);
  }

  editor.Changed.Connect((text) => {
    if (loading) return;
    saveDraft(targetSession(), text);
    dirty.Fire();
  });

  editor.Submitted.Connect(() => {
    const session = targetSession();
    const text = String(editor.Text() || "").trim();
    if (!session || !text) return;
    const v = get(session);
    if (editingId) {
      v.items = v.items.map((n) => (n && n.id === editingId ? { ...n, text } : n));
      editingId = null;
      put(session, v);
      syncArchive(session);
      dirty.Fire();
      Toast.Success("已更新");
      loadEditor(v.draft);
      focusEditor();
    } else {
      v.items.push({ id: `${Date.now()}-${seq++}`, text, created: Date.now() });
      v.draft = "";
      put(session, v);
      syncArchive(session);
      dirty.Fire();
      Toast.Success("已记下");
      loadEditor("");
      focusEditor();
    }
  });

  // Rich-text helpers operating on the active selection (UTF-16 offsets).
  // Editor.Insert replaces the selection, records undo, and emits Changed.
  function wrap(before, after, placeholder) {
    const text = String(editor.Text() || "");
    const sel = editor.SelectionUtf16();
    const a = sel.start;
    const b = sel.stop;
    const picked = text.slice(a, b) || placeholder;
    editor.Insert(before + picked + after);
    editor.SetSelectionUtf16(a + before.length, a + before.length + picked.length);
    focusEditor();
  }

  function prefixLines(prefix) {
    const text = String(editor.Text() || "");
    const sel = editor.SelectionUtf16();
    const start = sel.start === 0 ? 0 : text.lastIndexOf("\n", sel.start - 1) + 1;
    const next = text.indexOf("\n", sel.stop);
    const end = next >= 0 ? next : text.length;
    const block = text
      .slice(start, end)
      .split("\n")
      .map((line) => prefix + line)
      .join("\n");
    editor.SetSelectionUtf16(start, end);
    editor.Insert(block);
    focusEditor();
  }

  function toolButton(label, tip, onPress) {
    return ui.button({ text: label, help: tip, onPress, ...TOOL });
  }

  function removeNote(session, id) {
    const v = get(session);
    const wasEditing = editingId === id;
    v.items = v.items.filter((n) => !n || n.id !== id);
    if (wasEditing) editingId = null;
    put(session, v);
    syncArchive(session);
    if (wasEditing) loadEditor(v.draft);
    dirty.Fire();
    if (wasEditing) focusEditor();
  }

  function editNote(session, n) {
    activeSession = session;
    editingId = n.id;
    preview = false;
    loadEditor(n.text || "");
    dirty.Fire();
    focusEditor();
  }

  function backToDraft(session) {
    activeSession = session;
    editingId = null;
    preview = false;
    syncArchive(session);
    loadEditor(get(session).draft);
    dirty.Fire();
    focusEditor();
  }

  function togglePreview() {
    preview = !preview;
    dirty.Fire();
    if (!preview) focusEditor();
  }

  function openDialog(sessionId) {
    const session = sessionId || routed();
    if (!session) {
      Toast.Info("请先打开一个会话");
      return;
    }
    activeSession = session;
    editingId = null;
    preview = false;
    tab = "current";
    hydrateSession(session);
    syncArchive(session);
    loadEditor(get(session).draft);
    dirty.Fire();
    Dialog.Open("notes", { sessionId: session });
    focusEditor();
  }

  ctx.AddDialog({
    id: "notes",
    title: "会话笔记",
    size: "large",
    layer: "standard",
    radius: 12,
    onDismiss: () => {
      if (activeSession) syncArchive(activeSession);
      editingId = null;
      preview = false;
      tab = "current";
    },
    render: (view, props) => {
      const session = (props.data && props.data.sessionId) || routed();
      const v = get(session);
      const all = allNotes();
      const allSessions = new Set(all.map((x) => x && x.sessionId).filter(Boolean)).size;
      const version = `${dirty.Version()}:${session}:${editingId || ""}:${preview ? 1 : 0}:${tab}:${archive.Version()}:${editor.Version()}`;
      return view.Memo(`notes-dialog-${session}`, version, () => {
        if (!session) {
          return ui.frame({ direction: "col", w: "full", h: "full" }, [
            ui.dialogHeader({ title: "会话笔记", closeLabel: "关闭" }),
            ui.col({ w: "full", px: 16, pb: 16 }, [
              ui.text("请先在主界面打开一个会话，再打开笔记。", MUTED),
            ]),
          ]);
        }

        const notesList = [];
        if (!v.items.length) {
          notesList.push(ui.text("还没有笔记。输入即自动保存，Mod+Enter 记为一条。", MUTED));
        }
        for (const n of v.items) {
          notesList.push(
            ui.col(
              {
                key: n.id,
                gap: 4,
                py: 8,
                border: "border-weak",
                borderWidth: 1,
                radius: 8,
                px: 10,
                fill: editingId === n.id ? "surface-2" : undefined,
              },
              [
                ui.row(ROW, [
                  ui.text(new Date(n.created).toLocaleString(), MUTED),
                  ui.button({ text: "编辑", onPress: () => editNote(session, n) }),
                  ui.button({ text: "删除", onPress: () => removeNote(session, n.id) }),
                ]),
                ui.markdown({ source: n.text || "", size: "small" }),
              ]
            )
          );
        }

        const allList = [];
        if (!all.length) {
          allList.push(ui.text("还没有任何会话的笔记。回到「当前会话」写一条吧。", MUTED));
        }
        for (const item of all) {
          const title = sessionTitle(item.sessionId, item.sessionTitle);
          const label = title.length > 28 ? `${title.slice(0, 27)}…` : title;
          allList.push(
            ui.col(
              {
                key: `all-${item.sessionId}-${item.id}`,
                gap: 4,
                py: 8,
                border: "border-weak",
                borderWidth: 1,
                radius: 8,
                px: 10,
                fill: item.sessionId === session ? "surface-2" : undefined,
              },
              [
                ui.row({ gap: 8, align: "center", wrap: true }, [
                  ui.pill({
                    text: label,
                    icon: "notes:logo",
                    help: "打开对应会话",
                    onPress: () => openSession(item.sessionId),
                  }),
                  item.draft ? ui.pill({ text: "草稿" }) : ui.text(""),
                  ui.text(new Date(item.created || 0).toLocaleString(), MUTED),
                  item.sessionId === session ? ui.text("当前会话", MUTED) : ui.text(""),
                ]),
                ui.markdown({ source: item.text || "", size: "small" }),
              ]
            )
          );
        }

        const previewText = String(editor.Text() || "") || "*（空）*";

        const currentView = ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, [
          preview
            ? ui.text("")
            : ui.row({ gap: 6, wrap: true }, [
                toolButton("B", "加粗 **文本**", () => wrap("**", "**", "文本")),
                toolButton("I", "斜体 *文本*", () => wrap("*", "*", "文本")),
                toolButton("H", "标题 ## ", () => prefixLines("## ")),
                toolButton("•", "列表 - ", () => prefixLines("- ")),
                toolButton("1.", "有序列表 1. ", () => prefixLines("1. ")),
                toolButton(">", "引用 > ", () => prefixLines("> ")),
                toolButton("<>", "行内代码 `代码`", () => wrap("`", "`", "代码")),
                toolButton("🔗", "链接 [文本](url)", () => wrap("[", "](https://)", "文本")),
              ]),
          preview
            ? ui.col(
                {
                  key: "notes-preview",
                  w: "full",
                  h: PANE_H,
                  scrollY: true,
                  minH: 0,
                  gap: 4,
                  p: 10,
                  pr: 8,
                  border: "border-weak",
                  borderWidth: 1,
                  radius: 6,
                  fill: "surface-2",
                },
                [ui.markdown({ source: previewText, size: "small" })]
              )
            : ui.col(
                {
                  key: "notes-editor-hit",
                  w: "full",
                  h: PANE_H,
                  cursor: "text",
                  onPress: focusEditor,
                },
                [
                  ui.field({
                    key: "notes-editor",
                    editor,
                    multiline: true,
                    mono: true,
                    w: "full",
                    h: PANE_H,
                    placeholder: editingId
                      ? "正在编辑这条笔记（自动保存）…  Mod+Enter 完成"
                      : "记下待追问的问题…  输入即自动保存，Mod+Enter 记为一条",
                  }),
                ]
              ),
          ui.row(ROW, [
            ui.button({ text: preview ? "返回编辑" : "预览", onPress: togglePreview }),
            editingId
              ? ui.button({ text: "返回草稿", onPress: () => backToDraft(session) })
              : ui.text(""),
            ui.text(
              preview
                ? "预览模式 · 点「返回编辑」继续写"
                : editingId
                  ? "编辑笔记中 · 自动保存 · Mod+Enter 完成"
                  : "输入即自动保存 · Mod+Enter 记为一条",
              MUTED
            ),
          ]),
          ui.col({ w: "full", scrollY: true, grow: 1, minH: 0, gap: 8, pr: 4 }, notesList),
        ]);

        const allView = ui.col(
          { key: "notes-all-list", w: "full", scrollY: true, grow: 1, minH: 0, gap: 8, pr: 4 },
          allList
        );

        return ui.frame({ direction: "col", w: "full", h: "full" }, [
          ui.dialogHeader({
            title: "会话笔记",
            description:
              tab === "all"
                ? `${all.length} 条 · ${allSessions} 个会话 · 只读总览`
                : `${v.items.length} 条 · 仅当前会话可见 · 输入即自动保存`,
            closeLabel: "关闭",
          }),
          ui.col({ w: "full", grow: 1, minH: 0, gap: 8, px: 16, pb: 16 }, [
            ui.row({ w: "full", gap: 10, align: "center", wrap: true }, [
              ui.segmented({
                items: TABS,
                value: tab,
                showLabels: true,
                onChange: (e) => switchTab(e && e.value, session),
              }),
              ui.text(
                tab === "all"
                  ? `${all.length} 条笔记 · ${allSessions} 个会话 · 点会话标题跳转`
                  : `${v.items.length} 条笔记 · 仅当前会话`,
                MUTED
              ),
            ]),
            tab === "all" ? allView : currentView,
          ]),
        ]);
      });
    },
  });

  ctx.AddComposerPill({
    id: "open",
    show: (props) => {
      const n = get(props.sessionId).items.length;
      return {
        icon: "notes:logo",
        label: n ? `笔记 ${n}` : "笔记",
        title: "打开会话笔记",
      };
    },
    run: (props) => openDialog(props && props.sessionId),
  });

  ctx.AddCommand({
    id: "open",
    title: "笔记: 打开会话笔记",
    description: "打开当前会话的笔记弹框",
    bind: "mod+shift+m",
    slash: { name: "note" },
    requiresSession: true,
    editable: true,
    run: () => openDialog(routed()),
  });
});
