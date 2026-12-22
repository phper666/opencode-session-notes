// Session-scoped notes for OpenCode Desktop: one auto-saved Markdown note per session,
// plus a read-only all-sessions archive. Entries: composer pill, /note (mod+shift+m).

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const PANE_H = 400;
const MUTED = Object.freeze({ size: 12, color: "text-muted" });
const ROW = Object.freeze({ gap: 8, align: "center" });
const TOOL = Object.freeze({ size: 12, px: 8, py: 4, radius: 6, variant: "ghost" });
const CARD = Object.freeze({ gap: 4, py: 8, px: 10, border: "border-weak", borderWidth: 1, radius: 8 });
const LIST = Object.freeze({ w: "full", scrollY: true, grow: 1, minH: 0, gap: 8, pr: 4 });
const PREVIEW = Object.freeze({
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
});
const TABS = Object.freeze([
  { id: "current", label: "当前会话" },
  { id: "all", label: "全部会话" },
]);
const clean = (x) => (typeof x === "string" ? x : "");
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const CLIPBOARD_PNG_SCRIPT = [
  'ObjC.import("AppKit");',
  'ObjC.import("Foundation");',
  'function has(x) { return !!x && !(x.isNil && x.isNil()); }',
  'var pb = $.NSPasteboard.generalPasteboard;',
  'var data = pb.dataForType("public.png");',
  'if (!has(data)) {',
  '  data = null;',
  '  var raw = pb.dataForType("public.tiff");',
  '  if (!has(raw)) raw = pb.dataForType("public.jpeg");',
  '  if (has(raw)) {',
  '    var rep = $.NSBitmapImageRep.imageRepWithData(raw);',
  '    if (has(rep)) data = rep.representationUsingTypeProperties($.NSPNGFileType, $({}));',
  '  }',
  '}',
  'if (!has(data)) throw new Error("clipboard has no image");',
  'var b64 = ObjC.unwrap(data.base64EncodedStringWithOptions(0));',
  'if (!b64) throw new Error("clipboard has no image");',
  'var out = $(b64 + "\\n").dataUsingEncoding($.NSUTF8StringEncoding);',
  '$.NSFileHandle.fileHandleWithStandardOutput.writeData(out);',
].join("\n");

function base64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out +=
      B64[(n >> 18) & 63] +
      B64[(n >> 12) & 63] +
      (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") +
      (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

function formatTime(ms) {
  const n = num(ms);
  if (!n) return "";
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return "";
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

module.exports = plugin.defineWindow((ctx) => {
  const Sessions = ctx.GetService("Sessions");
  const Store = ctx.GetService("Store");
  const Toast = ctx.GetService("Toast");
  const Dialog = ctx.GetService("Dialog");
  const Tabs = ctx.GetService("Tabs");
  const Workspace = ctx.GetService("Workspace");
  const App = ctx.GetService("App");
  const Process = ctx.GetService("Process");

  const notes = Store.SessionValue("notes", { text: "", updated: 0 });
  const archive = Store.Value("allNotes", { items: [] });
  const editor = ctx.CreateEditor("");
  const dirty = ctx.CreateSignal();

  let activeSession = "";
  let loading = false;
  let preview = false;
  let tab = "current";
  let migrated = false;

  const routed = () => {
    const s = Sessions.Routed();
    return s ? s.id : "";
  };
  const targetSession = () => activeSession || routed();
  const put = (session, note) => notes.Set(session, note);
  const archiveItems = () => {
    const raw = archive.Get();
    return raw && Array.isArray(raw.items) ? raw.items : [];
  };

  const isNewNote = (raw) => raw && typeof raw.text === "string" && typeof raw.updated === "number";

  // Migrate the old per-session `{ items, draft }` shape into one document.
  function normalizeNote(raw) {
    if (isNewNote(raw)) return { text: raw.text, updated: num(raw.updated) };
    const parts = [];
    let updated = 0;
    if (raw && Array.isArray(raw.items)) {
      for (const n of raw.items) {
        if (!n) continue;
        const t = clean(n.text);
        if (t) parts.push(t);
        updated = Math.max(updated, num(n.created));
      }
    }
    const draft = clean(raw && raw.draft);
    if (draft) parts.push(draft);
    const text = parts.join("\n\n");
    return { text, updated: text ? updated || Date.now() : 0 };
  }

  function loadSession(session) {
    const raw = notes.Get(session);
    const note = normalizeNote(raw);
    if (!isNewNote(raw)) put(session, note);
    return note;
  }

  // Migrate the old archive `{ items: [{ id, sessionId, sessionTitle, text, created, draft? }] }`
  // shape into one entry per session.
  function migrateArchive() {
    const items = archiveItems();
    if (!items.length || items.every((x) => x && typeof x.text === "string" && typeof x.updated === "number")) return;
    const bySession = new Map();
    for (const it of items) {
      if (!it) continue;
      const sid = clean(it.sessionId);
      let rec = bySession.get(sid);
      if (!rec) {
        rec = { sessionId: sid, sessionTitle: clean(it.sessionTitle), parts: [], updated: 0 };
        bySession.set(sid, rec);
      }
      if (!rec.sessionTitle) rec.sessionTitle = clean(it.sessionTitle);
      if (typeof it.text === "string" && it.text) rec.parts.push(it.text);
      rec.updated = Math.max(rec.updated, num(it.created), num(it.updated));
    }
    const next = [];
    for (const rec of bySession.values()) {
      const text = rec.parts.join("\n\n");
      if (text) next.push({ sessionId: rec.sessionId, sessionTitle: rec.sessionTitle, text, updated: rec.updated || Date.now() });
    }
    archive.Set({ items: next });
  }

  function sessionTitle(id, fallback) {
    let title = "";
    try {
      const s = id && Sessions.Get(id);
      title = s && typeof s.title === "string" ? s.title.trim() : "";
    } catch (err) {}
    return title || fallback || "未命名会话";
  }

  function syncArchive(session) {
    if (!session) return;
    const prev = archiveItems();
    const old = prev.find((x) => x && x.sessionId === session);
    const title = sessionTitle(session, (old && old.sessionTitle) || "");
    const note = normalizeNote(notes.Get(session));
    const next = prev.filter((x) => x && x.sessionId !== session);
    if (note.text) {
      next.push({ sessionId: session, sessionTitle: title, text: note.text, updated: note.updated || Date.now() });
    }
    archive.Set({ items: next });
  }

  // One-time import of legacy per-session notes into the archive.
  function discoverArchive() {
    if (migrated) return;
    migrated = true;
    let sessions = [];
    try {
      sessions = Sessions.List() || [];
    } catch (err) {}
    sessions = sessions
      .filter((s) => s && typeof s.id === "string" && s.id)
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
    const next = archiveItems().slice();
    const known = new Set(next.map((x) => x && x.sessionId));
    let changed = false;
    for (const s of sessions) {
      if (known.has(s.id)) continue;
      let raw;
      try {
        raw = notes.Get(s.id);
      } catch (err) {
        continue;
      }
      const note = normalizeNote(raw);
      if (!note.text) continue;
      const title = (typeof s.title === "string" && s.title.trim()) || sessionTitle(s.id, "");
      next.push({
        sessionId: s.id,
        sessionTitle: title,
        text: note.text,
        updated: note.updated || num(s.updated) || num(s.created) || Date.now(),
      });
      known.add(s.id);
      changed = true;
    }
    if (changed) archive.Set({ items: next });
  }

  const allNotes = () => archiveItems().filter((x) => x && typeof x.text === "string" && x.text).sort((a, b) => num(b.updated) - num(a.updated));

  function focusEditor() {
    task.defer(() => editor.Focus());
  }

  function loadEditor(text) {
    loading = true;
    editor.SetText(text);
    loading = false;
  }

  editor.Changed.Connect((text) => {
    if (loading) return;
    const session = targetSession();
    if (session) put(session, { text, updated: Date.now() });
    dirty.Fire();
  });

  // Formatting helpers operate on the active UTF-16 selection; Editor.Insert
  // replaces it, records undo, and fires Changed (which auto-saves).
  const selection = () => {
    const text = String(editor.Text() || "");
    const sel = editor.SelectionUtf16();
    return [text, sel.start, sel.stop];
  };

  function wrap(before, after, placeholder) {
    const [text, a, b] = selection();
    const picked = text.slice(a, b) || placeholder;
    editor.Insert(before + picked + after);
    editor.SetSelectionUtf16(a + before.length, a + before.length + picked.length);
    focusEditor();
  }

  function prefixLines(prefix) {
    const [text, a, b] = selection();
    const start = a === 0 ? 0 : text.lastIndexOf("\n", a - 1) + 1;
    const next = text.indexOf("\n", b);
    const end = next >= 0 ? next : text.length;
    const block = text.slice(start, end).split("\n").map((line) => prefix + line).join("\n");
    editor.SetSelectionUtf16(start, end);
    editor.Insert(block);
    focusEditor();
  }

  async function readClipboardImage() {
    try {
      const out = await Process.RunAsync({
        program: "/usr/bin/osascript",
        args: ["-l", "JavaScript", "-e", CLIPBOARD_PNG_SCRIPT],
        timeout: 10,
      });
      if (!out || !out.ok) {
        const detail = String((out && (out.error || out.stderr)) || "").trim();
        Toast.Error("读取剪贴板失败", detail.includes("clipboard has no image") ? "剪贴板里没有图片，先截图或复制图片再试" : detail || "先截图或复制图片再试");
        return "";
      }
      const b64 = String(out.stdout || "").replace(/\s+/g, "");
      if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new Error("剪贴板图片解析失败");
      const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
      if (Math.floor((b64.length * 3) / 4) - padding > 4 * 1024 * 1024) {
        Toast.Error("图片太大", "单张图片最大 4MB");
        return "";
      }
      return b64;
    } catch (err) {
      Toast.Error("读取剪贴板图片失败", String((err && err.message) || err));
      return "";
    }
  }

  async function insertImage() {
    const options = [
      { value: "clipboard", label: "剪贴板图片", description: "读取当前剪贴板里的截图或图片（macOS）" },
      { value: "file", label: "工作区图片文件", description: "从当前工作区选择本地图片（最大 4MB）" },
      { value: "url", label: "图片链接", description: "https://... 或 data:image/..." },
    ];
    const mac = App.Platform === "macos";
    const choice = await Dialog.SelectAsync({
      title: "插入图片",
      options: mac ? options : options.slice(1),
    });
    if (!choice) return;
    let src = "";
    let alt = "图片";
    if (choice === "clipboard") {
      const b64 = await readClipboardImage();
      if (!b64) return;
      src = `data:image/png;base64,${b64}`;
      alt = "剪贴板图片";
    } else if (choice === "url") {
      const url = await Dialog.PromptAsync({
        title: "图片链接",
        placeholder: "https://example.com/image.png",
        confirmLabel: "插入",
      });
      if (!url || !url.trim()) return;
      src = url.trim();
    } else {
      let paths = null;
      try {
        paths = await Workspace.PickFileAsync({
          title: "选择图片",
          multiple: false,
          extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"],
        });
      } catch (err) {}
      if (!paths || !paths.length) return;
      const path = paths[0];
      alt = String(path).split("/").pop() || "图片";
      let bytes = null;
      try {
        bytes = await Workspace.ReadBytesAsync(path);
      } catch (err) {}
      if (!bytes) {
        Toast.Error("读取图片失败", "只能选择当前工作区内的图片，或改用图片链接");
        return;
      }
      if (bytes.length > 4 * 1024 * 1024) {
        Toast.Error("图片太大", "单张图片最大 4MB");
        return;
      }
      const m = /\.([a-z0-9]+)$/i.exec(path);
      const ext = m ? m[1].toLowerCase() : "png";
      const mime =
        { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp" }[ext] ||
        "image/png";
      src = `data:${mime};base64,${base64(bytes)}`;
    }
    editor.Insert(`![${alt.replace(/[\[\]]/g, "")}](${src})`);
    focusEditor();
  }

  const TOOLS = [
    ["B", "加粗 **文本**", () => wrap("**", "**", "文本")],
    ["I", "斜体 *文本*", () => wrap("*", "*", "文本")],
    ["H", "标题 ## ", () => prefixLines("## ")],
    ["•", "列表 - ", () => prefixLines("- ")],
    ["1.", "有序列表 1. ", () => prefixLines("1. ")],
    [">", "引用 > ", () => prefixLines("> ")],
    ["<>", "行内代码 `代码`", () => wrap("`", "`", "代码")],
    ["🔗", "链接 [文本](url)", () => wrap("[", "](https://)", "文本")],
    ["🖼", "插入图片", insertImage],
  ];
  const toolButton = (text, help, onPress) => ui.button({ text, help, onPress, ...TOOL });
  const card = (key, children, fill) => ui.col({ ...CARD, key, fill }, children);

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
    if (!Tabs.Open({ sessionId, focus: true })) Toast.Info("无法打开该会话");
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
    preview = false;
    tab = "current";
    let note = loadSession(session);
    if (!note.text) {
      const archived = archiveItems().find((x) => x && x.sessionId === session && x.text);
      if (archived) {
        note = { text: archived.text, updated: num(archived.updated) };
        put(session, note);
      }
    }
    syncArchive(session);
    loadEditor(note.text);
    dirty.Fire();
    Dialog.Open("notes", { sessionId: session });
    focusEditor();
  }

  migrateArchive();

  ctx.AddDialog({
    id: "notes",
    title: "会话笔记",
    size: "large",
    layer: "standard",
    radius: 12,
    onDismiss: () => {
      if (activeSession) syncArchive(activeSession);
      preview = false;
      tab = "current";
    },
    render: (view, props) => {
      const session = (props.data && props.data.sessionId) || routed();
      const note = normalizeNote(notes.Get(session));
      const all = allNotes();
      const version = `${dirty.Version()}:${session}:${preview ? 1 : 0}:${tab}:${archive.Version()}:${editor.Version()}`;
      return view.Memo(`notes-dialog-${session}`, version, () => {
        if (!session) {
          return ui.frame({ direction: "col", w: "full", h: "full" }, [
            ui.dialogHeader({ title: "会话笔记", closeLabel: "关闭" }),
            ui.col({ w: "full", px: 16, pb: 16 }, [ui.text("请先在主界面打开一个会话，再打开笔记。", MUTED)]),
          ]);
        }

        const allList = all.length
          ? all.map((item) => {
              const title = sessionTitle(item.sessionId, item.sessionTitle);
              const label = title.length > 28 ? `${title.slice(0, 27)}…` : title;
              const same = item.sessionId === session;
              return card(
                `all-${item.sessionId}`,
                [
                  ui.row({ gap: 8, align: "center", wrap: true }, [
                    ui.pill({ text: label, icon: "notes:logo", help: "打开对应会话", onPress: () => openSession(item.sessionId) }),
                    ui.text(formatTime(item.updated), MUTED),
                    same ? ui.text("当前会话", MUTED) : ui.text(""),
                  ]),
                  ui.markdown({ source: item.text || "", size: "small" }),
                ],
                same ? "surface-2" : undefined
              );
            })
          : [ui.text("还没有任何会话的笔记。回到「当前会话」写一条吧。", MUTED)];

        const previewText = String(editor.Text() || "") || "*（空）*";
        const hint = preview ? "预览模式 · 点「返回编辑」继续写" : "输入即自动保存 · 点「预览」查看渲染效果";
        const currentView = ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, [
          preview ? ui.text("") : ui.row({ gap: 6, wrap: true }, TOOLS.map(([t, h, fn]) => toolButton(t, h, fn))),
          preview
            ? ui.col(PREVIEW, [ui.markdown({ source: previewText, size: "small" })])
            : ui.col({ key: "notes-editor-hit", w: "full", h: PANE_H, cursor: "text", onPress: focusEditor }, [
                ui.field({
                  key: "notes-editor",
                  editor,
                  multiline: true,
                  mono: true,
                  w: "full",
                  h: PANE_H,
                  placeholder: "记下待追问的问题…  输入即自动保存",
                  onPaste: (e) => {
                    if (e && e.hasImage) {
                      Toast.Info(
                        "不支持直接粘贴截图",
                        App.Platform === "macos"
                          ? "点工具栏「🖼」→「剪贴板图片」插入当前截图，或选工作区文件/图片链接"
                          : "先把图片保存到工作区，再点工具栏「🖼」选择，或改用图片链接"
                      );
                    }
                  },
                }),
              ]),
          ui.row(ROW, [ui.button({ text: preview ? "返回编辑" : "预览", onPress: togglePreview }), ui.text(hint, MUTED)]),
        ]);

        const allView = ui.col({ ...LIST, key: "notes-all-list" }, allList);
        return ui.frame({ direction: "col", w: "full", h: "full" }, [
          ui.dialogHeader({
            title: "会话笔记",
            description: tab === "all" ? `${all.length} 个会话 · 只读总览` : "仅当前会话可见 · 输入即自动保存",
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
                tab === "all" ? `${all.length} 个会话 · 点会话标题跳转` : `${note.text ? "已保存" : "暂无笔记"} · 自动保存`,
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
    show: () => ({ icon: "notes:logo", label: "笔记", title: "打开会话笔记" }),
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
