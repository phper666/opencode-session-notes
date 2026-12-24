// Session-scoped notes for OpenCode Desktop: one auto-saved Markdown note per session,
// plus a read-only all-sessions archive. Entries: composer pill, /note (mod+shift+m).

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const PANE_H = 400;
const IMAGE_DIR = ".opencode/notes-images";
const MUTED = Object.freeze({ size: 12, color: "text-muted" });
const ROW = Object.freeze({ gap: 8, align: "center" });
const TOOL = Object.freeze({ size: 12, px: 8, py: 4, radius: 6, variant: "ghost" });
const CARD = Object.freeze({ w: "full", minW: 0, gap: 4, py: 8, px: 10, border: "border-weak", borderWidth: 1, radius: 8 });
const LIST = Object.freeze({ w: "full", minW: 0, scrollY: true, grow: 1, minH: 0, gap: 8, pr: 4 });
const PREVIEW = Object.freeze({
  key: "notes-preview",
  w: "full",
  h: PANE_H,
  scrollY: true,
  minW: 0,
  minH: 0,
  pad: 8,
  border: "border-weak",
  borderWidth: 1,
  radius: 6,
  fill: "surface-2",
  gap: 6,
});
const TABS = Object.freeze([
  { id: "current", label: "当前会话" },
  { id: "all", label: "全部会话" },
]);
const clean = (x) => (typeof x === "string" ? x : "");
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < B64.length; i++) table[B64.charCodeAt(i)] = i;
  return table;
})();
function fromBase64(value) {
  const s = String(value || "").replace(/[^A-Za-z0-9+/=]/g, "");
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  const out = new Uint8Array(Math.max(0, (s.length * 3) / 4 - pad));
  let p = 0;
  for (let i = 0; i < s.length; i += 4) {
    const a = B64_LOOKUP[s.charCodeAt(i)];
    const b = B64_LOOKUP[s.charCodeAt(i + 1)];
    const c = s.charCodeAt(i + 2) === 61 ? 0 : B64_LOOKUP[s.charCodeAt(i + 2)];
    const d = s.charCodeAt(i + 3) === 61 ? 0 : B64_LOOKUP[s.charCodeAt(i + 3)];
    out[p++] = (a << 2) | (b >> 4);
    if (p < out.length) out[p++] = ((b & 15) << 4) | (c >> 2);
    if (p < out.length) out[p++] = ((c & 3) << 6) | d;
  }
  return out;
}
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
const CLIPBOARD_PS_SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms",
  "Add-Type -AssemblyName System.Drawing",
  "$img = [System.Windows.Forms.Clipboard]::GetImage()",
  'if ($null -eq $img) { [Console]::Error.WriteLine("clipboard has no image"); exit 1 }',
  "$ms = New-Object System.IO.MemoryStream",
  "$img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)",
  "[Convert]::ToBase64String($ms.ToArray())",
].join("\n");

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
  const Images = ctx.GetService("Images");
  const System = ctx.GetService("System");
  const MOD_LABEL = App.Platform === "macos" ? "⌘" : "Ctrl";

  const notes = Store.SessionValue("notes", { text: "", updated: 0 });
  const archive = Store.Value("allNotes", { items: [] });
  const editor = ctx.CreateEditor("");
  const dirty = ctx.CreateSignal();

  let activeSession = "";
  let loading = false;
  let preview = false;
  let livePreview = true;
  let dialogSize = "large";
  let tab = "current";
  let migrated = false;
  let imageViewer = null;
  const expandedAll = new Set();
  const rawAll = new Set();
  const rawEditors = new Map();
  const externalImages = new Map();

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

  function sessionDirectory(id) {
    try {
      const s = id && Sessions.Get(id);
      return s && typeof s.directory === "string" ? s.directory : "";
    } catch (err) {}
    return "";
  }

  function syncArchive(session) {
    if (!session) return;
    const prev = archiveItems();
    const old = prev.find((x) => x && x.sessionId === session);
    const title = sessionTitle(session, (old && old.sessionTitle) || "");
    const note = normalizeNote(notes.Get(session));
    if (!note.text && !old) return;
    const updated = note.updated || Date.now();
    if (old && old.text === note.text && old.sessionTitle === title && old.updated === updated) return;
    const next = prev.filter((x) => x && x.sessionId !== session);
    if (note.text) next.push({ sessionId: session, sessionTitle: title, text: note.text, updated });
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

  let lastEditorText = "";
  let continuingList = false;

  function loadEditor(text) {
    lastEditorText = String(text || "");
    loading = true;
    editor.SetText(text);
    loading = false;
  }

  function nextListPrefix(line) {
    const bullet = /^(\s*)([-*+])\s+(.*)$/.exec(line);
    if (bullet) return bullet[3].trim() ? `${bullet[1]}${bullet[2]} ` : "";
    const ordered = /^(\s*)(\d+)([.)、）．])\s*(.*)$/.exec(line);
    if (!ordered || !ordered[4].trim()) return "";
    return `${ordered[1]}${parseInt(ordered[2], 10) + 1}${ordered[3]} `;
  }

  function insertedNewlineIndex(prev, next) {
    const a = String(prev || "");
    const b = String(next || "");
    if (b.length !== a.length + 1) return -1;
    let p = 0;
    while (p < a.length && a[p] === b[p]) p++;
    if (b[p] !== "\n" || b.slice(p + 1) !== a.slice(p)) return -1;
    return p;
  }

  editor.Changed.Connect((text) => {
    if (loading) return;
    const nextText = String(text || "");
    if (!continuingList) {
      const at = insertedNewlineIndex(lastEditorText, nextText);
      if (at >= 0) {
        const lineStart = lastEditorText.lastIndexOf("\n", at - 1) + 1;
        const prefix = nextListPrefix(lastEditorText.slice(lineStart, at));
        if (prefix) {
          continuingList = true;
          try {
            editor.SetSelectionUtf16(at + 1, at + 1);
            editor.Insert(prefix);
            editor.SetSelectionUtf16(at + 1 + prefix.length, at + 1 + prefix.length);
          } finally {
            continuingList = false;
          }
        }
      }
    }
    lastEditorText = String(editor.Text() || nextText);
    const session = targetSession();
    if (session) put(session, { text: lastEditorText, updated: Date.now() });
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

  function clipboardCommand() {
    if (App.Platform === "macos") {
      return { program: "/usr/bin/osascript", args: ["-l", "JavaScript", "-e", CLIPBOARD_PNG_SCRIPT] };
    }
    if (App.Platform === "windows") {
      return { program: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-STA", "-Command", CLIPBOARD_PS_SCRIPT] };
    }
    return null;
  }

  async function readClipboardImage() {
    const command = clipboardCommand();
    if (!command) {
      Toast.Info("不支持读取剪贴板", "先把图片保存到工作区，再点工具栏「🖼」选择，或改用图片链接");
      return "";
    }
    try {
      const out = await Process.RunAsync({
        program: command.program,
        args: command.args,
        timeout: 15,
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

  async function saveWorkspaceImage(bytes, kind, ext) {
    const name = `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${ext || "png"}`;
    const rel = `${IMAGE_DIR}/${name}`;
    let result = null;
    try {
      result = await Workspace.WriteFileAsync(rel, bytes, { createDirs: true });
    } catch (err) {
      Toast.Error("保存图片失败", String((err && err.message) || err));
      return "";
    }
    if (!result || !result.ok) {
      Toast.Error("保存图片失败", (result && result.error) || "无法写入工作区");
      return "";
    }
    return rel;
  }

  function insertMarkdownBlock(block) {
    const [text, a, b] = selection();
    const before = a > 0 && text[a - 1] !== "\n" ? "\n" : "";
    const after = b < text.length && text[b] !== "\n" ? "\n" : "";
    editor.Insert(before + block + after);
    editor.SetSelectionUtf16(a + before.length + block.length, a + before.length + block.length);
    focusEditor();
  }

  function insertImageMarkdown(alt, src) {
    const safeAlt = String(alt || "图片").replace(/[\[\]]/g, "");
    const target = /\s/.test(src) && !/^</.test(src) ? `<${src}>` : src;
    insertMarkdownBlock(`![${safeAlt}](${target})`);
  }

  async function insertClipboardImage() {
    if (!clipboardCommand()) {
      Toast.Info("不支持读取剪贴板", "先把图片保存到工作区，再点工具栏「🖼」选择，或改用图片链接");
      return;
    }
    const b64 = await readClipboardImage();
    if (!b64) return;
    const bytes = fromBase64(b64);
    if (!bytes.length) {
      Toast.Error("读取剪贴板图片失败", "剪贴板图片数据为空");
      return;
    }
    const rel = await saveWorkspaceImage(bytes, "clipboard");
    if (!rel) return;
    insertImageMarkdown("剪贴板图片", rel);
  }

  async function insertImage() {
    const options = [
      { value: "clipboard", label: "剪贴板图片", description: "读取剪贴板截图并保存到工作区（macOS / Windows）" },
      { value: "file", label: "工作区图片文件", description: "选择当前工作区的本地图片，按路径插入" },
      { value: "url", label: "图片链接", description: "https://... 或 data:image/..." },
    ];
    const canClipboard = App.Platform === "macos" || App.Platform === "windows";
    const choice = await Dialog.SelectAsync({
      title: "插入图片",
      options: canClipboard ? options : options.slice(1),
    });
    if (!choice) return;
    if (choice === "clipboard") {
      await insertClipboardImage();
      return;
    }
    if (choice === "url") {
      const url = await Dialog.PromptAsync({
        title: "图片链接",
        placeholder: "https://example.com/image.png",
        confirmLabel: "插入",
      });
      if (!url || !url.trim()) return;
      insertImageMarkdown("图片", url.trim());
      return;
    }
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
    const session = Sessions.Routed();
    const dir = session && session.directory;
    let rel = "";
    try {
      rel = dir ? Workspace.Relative(path, dir) || "" : "";
    } catch (err) {}
    if (!rel) {
      Toast.Error("读取图片失败", "只能选择当前工作区内的图片，或改用图片链接");
      return;
    }
    const alt = String(rel).split("/").pop() || "图片";
    insertImageMarkdown(alt, rel);
  }

  const TOOLS = [
    ["B", "加粗 **文本**", () => wrap("**", "**", "文本")],
    ["I", "斜体 *文本*", () => wrap("*", "*", "文本")],
    ["S", "删除线 ~~文本~~", () => wrap("~~", "~~", "文本")],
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

  function toggleLivePreview() {
    livePreview = !livePreview;
    dirty.Fire();
  }

  const dialogIdForSize = (size) => (size === "fullscreen" ? "notes-fullscreen" : "notes");

  function setDialogSize(size) {
    if (dialogSize === size) return;
    dialogSize = size;
    const session = activeSession || routed();
    if (session) Dialog.Open(dialogIdForSize(size), { sessionId: session });
    dirty.Fire();
  }

  function openDialog(sessionId, opts) {
    const session = sessionId || routed();
    if (!session) {
      Toast.Info("请先打开一个会话");
      return;
    }
    activeSession = session;
    preview = !!(opts && opts.preview);
    tab = opts && opts.tab === "all" ? "all" : "current";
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
    Dialog.Open(dialogIdForSize(dialogSize), { sessionId: session });
    if (!preview) focusEditor();
  }

  migrateArchive();

  const IMAGE_LINE = /^\s*!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))\)\s*$/;

  function previewBlocks(text) {
    const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let buf = [];
    let fence = false;
    const flush = () => {
      if (!buf.length) return;
      const src = buf.join("\n");
      if (src.trim()) blocks.push({ type: "text", src });
      buf = [];
    };
    for (const line of lines) {
      if (/^```/.test(line.trim())) {
        fence = !fence;
        buf.push(line);
        continue;
      }
      if (!fence) {
        const m = IMAGE_LINE.exec(line);
        if (m) {
          flush();
          blocks.push({ type: "image", alt: m[1] || "图片", src: m[2] || m[3] || "" });
          continue;
        }
      }
      buf.push(line);
    }
    flush();
    return blocks;
  }

  const isRelativeImageSrc = (src) => src !== "" && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(src);

  function externalImagePath(baseDir, src) {
    if (!baseDir) return "";
    const rel = src.replace(/^\.\//, "");
    if (!rel || rel.split("/").includes("..")) return "";
    return `${baseDir.replace(/[\\/]+$/, "")}/${rel}`;
  }

  function imageReadCommand(abs) {
    if (App.Platform === "windows") {
      const escaped = abs.replace(/'/g, "''");
      return {
        program: "powershell.exe",
        args: ["-NoProfile", "-NonInteractive", "-Command", `[Convert]::ToBase64String([IO.File]::ReadAllBytes('${escaped}'))`],
      };
    }
    if (App.Platform === "macos") return { program: "/usr/bin/base64", args: ["-i", abs] };
    return { program: "base64", args: ["-w0", abs] };
  }

  async function loadExternalImage(abs) {
    const rec = externalImages.get(abs);
    if (!rec) return;
    try {
      const out = await Process.RunAsync({ ...imageReadCommand(abs), timeout: 15 });
      if (!out || !out.ok) throw new Error("read failed");
      const bytes = fromBase64(String(out.stdout || ""));
      const id = bytes.length ? Images.FromEncoded(bytes) : null;
      if (!id) throw new Error("decode failed");
      rec.id = id;
      rec.status = "ready";
    } catch (err) {
      rec.status = "error";
    }
    dirty.Fire();
  }

  function externalImage(baseDir, src) {
    const abs = externalImagePath(baseDir, src);
    if (!abs) return { status: "error", id: null };
    let rec = externalImages.get(abs);
    if (!rec) {
      rec = { status: "loading", id: null };
      externalImages.set(abs, rec);
      void loadExternalImage(abs);
    }
    return rec;
  }

  function previewImageId(src, maxSize) {
    const opts = { maxSize: maxSize || 1400 };
    if (isRelativeImageSrc(src)) return Images.LoadWorkspace(src.replace(/^\.\//, ""), opts);
    return Images.Load(src, opts);
  }

  function previewImageVersion(text) {
    return previewBlocks(text)
      .filter((b) => b.type === "image" && b.src)
      .map((b) => {
        try {
          const id = previewImageId(b.src.trim());
          if (!id) return "none";
          const state = Images.State(id);
          return state ? `${state.status}:${state.width || 0}x${state.height || 0}` : "?";
        } catch (err) {
          return "err";
        }
      })
      .join(",");
  }

  function imageBox(image, maxH, maxW) {
    try {
      const state = Images.State(image);
      if (state && state.status === "loaded" && state.width > 0 && state.height > 0) {
        const scale = Math.min(1, (maxW || 620) / state.width, maxH / state.height);
        return {
          w: Math.max(1, Math.round(state.width * scale)),
          h: Math.max(1, Math.round(state.height * scale)),
        };
      }
    } catch (err) {}
    return null;
  }

  function openImageDialog(src, alt, existingImage) {
    const value = String(src || "").trim();
    let image = existingImage || null;
    if (!image) {
      try {
        image = previewImageId(value);
      } catch (err) {}
    }
    imageViewer = {
      src: value,
      image,
      alt: alt || "图片",
      zoom: 1,
      returnSession: targetSession(),
      returnPreview: preview,
      returnTab: tab,
    };
    Dialog.Open("notes-image", {});
  }

  function returnToNotes() {
    const view = imageViewer;
    if (!view) return;
    imageViewer = null;
    const session = view.returnSession || routed();
    if (session) openDialog(session, { preview: view.returnPreview, tab: view.returnTab });
    else dirty.Fire();
  }

  function viewerNaturalSize(image) {
    let nw = 600;
    let nh = 300;
    try {
      const state = Images.State(image);
      if (state && state.width > 0 && state.height > 0) {
        nw = state.width;
        nh = state.height;
      }
    } catch (err) {}
    return [nw, nh];
  }

  function clampViewerPan(item) {
    const [nw, nh] = viewerNaturalSize(item.image);
    const stageW = item.stageW || 1600;
    const stageH = item.stageH || 860;
    const fit = Math.min(stageW / nw, stageH / nh);
    const w = nw * fit * item.zoom;
    const h = nh * fit * item.zoom;
    const maxX = Math.max(0, (w - stageW) / 2);
    const maxY = Math.max(0, (h - stageH) / 2);
    const panX = maxX > 0 ? Math.max(-maxX, Math.min(maxX, item.panX || 0)) : 0;
    const panY = maxY > 0 ? Math.max(-maxY, Math.min(maxY, item.panY || 0)) : 0;
    return { ...item, panX, panY };
  }

  function captureViewerStage(event) {
    if (!imageViewer || !event) return;
    if (Number.isFinite(event.width) && event.width > 0 && Number.isFinite(event.height) && event.height > 0) {
      if (imageViewer.stageW !== event.width || imageViewer.stageH !== event.height) {
        imageViewer = clampViewerPan({ ...imageViewer, stageW: event.width, stageH: event.height });
      }
    }
  }

  function zoomViewerAt(factor, event) {
    if (!imageViewer) return;
    const item = imageViewer;
    const [nw, nh] = viewerNaturalSize(item.image);
    let stageW = item.stageW || 1600;
    let stageH = item.stageH || 860;
    let nx = 0.5;
    let ny = 0.5;
    let anchored = false;
    if (event && Number.isFinite(event.width) && event.width > 0 && Number.isFinite(event.height) && event.height > 0) {
      stageW = event.width;
      stageH = event.height;
      const fit0 = Math.min(stageW / nw, stageH / nh);
      const w0 = nw * fit0 * item.zoom;
      const h0 = nh * fit0 * item.zoom;
      const left = (stageW - w0) / 2 + (item.panX || 0);
      const top = (stageH - h0) / 2 + (item.panY || 0);
      const px = Number(event.x);
      const py = Number(event.y);
      if (w0 > 0 && h0 > 0 && Number.isFinite(px) && Number.isFinite(py)) {
        const ax = (px - left) / w0;
        const ay = (py - top) / h0;
        if (ax >= 0 && ax <= 1 && ay >= 0 && ay <= 1) {
          nx = ax;
          ny = ay;
          anchored = true;
        }
      }
    }
    const fit = Math.min(stageW / nw, stageH / nh);
    const w1 = nw * fit * item.zoom;
    const h1 = nh * fit * item.zoom;
    if (!anchored) {
      // Keep the viewport centre fixed when no pointer anchor was given.
      nx = Math.max(0, Math.min(1, 0.5 - (item.panX || 0) / Math.max(1, w1)));
      ny = Math.max(0, Math.min(1, 0.5 - (item.panY || 0) / Math.max(1, h1)));
    }
    const nextZoom = Math.min(4, Math.max(0.5, Math.round(item.zoom * factor * 1000) / 1000));
    const w2 = nw * fit * nextZoom;
    const h2 = nh * fit * nextZoom;
    const next = {
      ...item,
      zoom: nextZoom,
      stageW,
      stageH,
      panX: (item.panX || 0) + (nx - 0.5) * (w1 - w2),
      panY: (item.panY || 0) + (ny - 0.5) * (h1 - h2),
    };
    if (nextZoom === 1) {
      next.panX = 0;
      next.panY = 0;
    }
    imageViewer = clampViewerPan(next);
    dirty.Fire();
  }

  function setViewerZoom(next) {
    if (!imageViewer) return;
    zoomViewerAt(next / imageViewer.zoom, null);
  }

  function viewerPanScroll(event) {
    if (!imageViewer || imageViewer.zoom <= 1) return;
    const item = imageViewer;
    const dx = Number(event && event.dx) || 0;
    const dy = Number(event && event.dy) || 0;
    if (!dx && !dy) return;
    const next = { ...item };
    if (event && Number.isFinite(event.width) && event.width > 0 && Number.isFinite(event.height) && event.height > 0) {
      next.stageW = event.width;
      next.stageH = event.height;
    }
    next.panX = (next.panX || 0) + dx;
    next.panY = (next.panY || 0) + dy;
    imageViewer = clampViewerPan(next);
    dirty.Fire();
  }

  function viewerPointerDown(event) {
    if (!imageViewer || !event) return;
    captureViewerStage(event);
    const mod = !!(event.mod || event.meta || event.ctrl);
    if (!mod) return;
    if (event.button === "right") zoomViewerAt(1.5, event);
  }

  function viewerLeftPress(event) {
    if (!imageViewer || !event) return;
    captureViewerStage(event);
    const mod = !!(event.mod || event.meta || event.ctrl);
    if (mod) zoomViewerAt(1 / 1.5, null);
  }

  function imageViewerNodes() {
    const item = imageViewer;
    if (!item) return ui.col({ pad: 16 }, [ui.text("图片预览已关闭", MUTED)]);
    let image = item.image || null;
    if (!image) {
      try {
        image = previewImageId(item.src);
      } catch (err) {}
    }
    if (!image) {
      return ui.frame({ direction: "col", w: "full", h: "full" }, [
        ui.dialogHeader({ title: item.alt || "图片预览", closeLabel: "关闭" }),
        ui.col({ w: "full", px: 16, pb: 16 }, [ui.text("图片无法加载", MUTED)]),
      ]);
    }
    const [nw, nh] = viewerNaturalSize(image);
    const stageW = item.stageW || 1600;
    const stageH = item.stageH || 860;
    const fit = Math.min(stageW / nw, stageH / nh);
    const scale = fit * item.zoom;
    const w = Math.max(1, Math.round(nw * scale));
    const h = Math.max(1, Math.round(nh * scale));
    const fitted = item.zoom === 1;
    const boxLeft = Math.round((stageW - w) / 2 + (item.panX || 0));
    const boxTop = Math.round((stageH - h) / 2 + (item.panY || 0));
    const stageChildren = fitted
      ? [
          ui.surface({
            key: "viewer-image",
            image,
            w: "full",
            h: "full",
            grow: 1,
            fit: "contain",
            radius: 6,
            label: item.alt || "图片",
            onPointerDown: viewerPointerDown,
            onPointerMove: captureViewerStage,
          }),
        ]
      : [
          ui.col({ key: "viewer-image-box", pin: { left: boxLeft, top: boxTop }, w, h, border: "border-weak", borderWidth: 1, radius: 8, clip: 8 }, [
            ui.image({ key: "viewer-image", image, w: "full", h: "full", fit: "contain", radius: 6, label: item.alt || "图片" }),
          ]),
          ui.surface({
            key: "viewer-wheel",
            pin: { top: 0, left: 0, right: 0, bottom: 0 },
            w: "full",
            h: "full",
            onScroll: viewerPanScroll,
            onPointerDown: viewerPointerDown,
            onPointerMove: captureViewerStage,
          }),
        ];
    return ui.frame({ direction: "col", w: "full", h: "full" }, [
      ui.dialogHeader({
        title: item.alt || "图片预览",
        description: `${MOD_LABEL}+右键点击位置放大 · ${MOD_LABEL}+左键缩小 · 🔍 切换 200% · 双指滑动平移`,
        closeLabel: "关闭",
      }),
      ui.col({ w: "full", minW: 0, grow: 1, minH: 0, gap: 8, px: 16, pb: 16 }, [
        ui.row({ w: "full", gap: 6, align: "center" }, [
          ui.button({ text: "−", help: "缩小", onPress: () => setViewerZoom(item.zoom / 1.25), ...TOOL }),
          ui.text(`${Math.round(item.zoom * 100)}%`, MUTED),
          ui.button({ text: "+", help: "放大", onPress: () => setViewerZoom(item.zoom * 1.25), ...TOOL }),
          ui.button({
            text: "🔍",
            help: "放大镜：点击放大到 200%，再点还原 100%",
            onPress: () => setViewerZoom(item.zoom < 2 ? 2 : 1),
            ...TOOL,
          }),
          ui.button({ text: "适应", help: "适应窗口", onPress: () => setViewerZoom(1), ...TOOL }),
          ui.button({ text: "关闭", help: "关闭图片预览", onPress: returnToNotes, ...TOOL }),
          ui.text(`${MOD_LABEL}+右键点击处放大 · ${MOD_LABEL}+左键缩小 · 双指滑动平移`, MUTED),
        ]),
        ui.col({
          key: "viewer-stage",
          w: "full",
          grow: 1,
          minH: 0,
          clip: true,
          fill: "surface-2",
          radius: 8,
          border: "border-weak",
          borderWidth: 1,
          onPress: viewerLeftPress,
        }, stageChildren),
      ]),
    ]);
  }

  function previewNodes(text, imageH, imageW, baseDir, activeDir) {
    const blocks = previewBlocks(text);
    if (!blocks.length) {
      return [ui.col({ key: "md-empty" }, [ui.markdown({ source: "*（空）*", size: "small" })])];
    }
    const maxH = typeof imageH === "number" ? imageH : 420;
    const maxW = typeof imageW === "number" ? imageW : 620;
    return blocks.map((b, i) => {
      if (b.type === "text") return ui.markdown({ key: `md-${i}`, source: b.src, size: "small", selectable: true, w: "full", shrink: true, cursor: "text" });
      const alt = b.alt || "图片";
      const src = String(b.src || "").trim();
      const otherWorkspace = isRelativeImageSrc(src) && baseDir && activeDir && baseDir !== activeDir;
      let image = null;
      if (otherWorkspace) {
        const rec = externalImage(baseDir, src);
        if (rec.status === "loading") {
          return ui.col({ key: `img-loading-${i}` }, [ui.text(`正在加载图片：${src}`, MUTED)]);
        }
        if (rec.status !== "ready" || !rec.id) {
          return ui.col({ key: `img-other-${i}` }, [ui.text(`图片无法加载：${src}`, MUTED)]);
        }
        image = rec.id;
      } else {
        try {
          image = previewImageId(src);
        } catch (err) {}
      }
      if (!image) return ui.col({ key: `img-${i}` }, [ui.text(`图片无法加载：${src}`, MUTED)]);
      const box = imageBox(image, maxH, maxW) || { w: "full", h: maxH };
      return ui.row({
        key: `img-${i}`,
        w: "full",
        minW: 0,
        shrink: true,
        justify: "center",
        role: "button",
        label: `${alt}（点击查看大图）`,
        cursor: "zoom-in",
        onPress: () => openImageDialog(src, alt, image),
      }, [
        ui.image({ image, ...box, fit: "contain", radius: 8, border: "border-weak", borderWidth: 1, label: alt }),
      ]);
    });
  }

  function noteSummary(text) {
    const raw = String(text || "")
      .replace(/!\[[^\]]*\]\((?:<[^>]+>|[^)\s]+)\)/g, " ")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`~-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return raw.length > 140 ? raw.slice(0, 140).trimEnd() + "…" : raw;
  }

  function toggleAll(sessionId) {
    if (expandedAll.has(sessionId)) expandedAll.delete(sessionId);
    else expandedAll.add(sessionId);
    dirty.Fire();
  }

  function toggleRaw(sessionId, text) {
    if (rawAll.has(sessionId)) {
      rawAll.delete(sessionId);
    } else {
      rawAll.add(sessionId);
      let ed = rawEditors.get(sessionId);
      if (!ed) {
        ed = ctx.CreateEditor("");
        rawEditors.set(sessionId, ed);
      }
      ed.SetText(text || "");
    }
    dirty.Fire();
  }

  function allThumbNodes(text, baseDir, activeDir) {
    const images = previewBlocks(text).filter((b) => b.type === "image" && b.src);
    if (!images.length) return null;
    const thumbs = [];
    let pending = 0;
    images.slice(0, 3).forEach((img, i) => {
      const src = img.src.trim();
      const otherWorkspace = isRelativeImageSrc(src) && baseDir && activeDir && baseDir !== activeDir;
      let id = null;
      if (otherWorkspace) {
        const rec = externalImage(baseDir, src);
        if (rec.status === "loading") pending++;
        else if (rec.status === "ready") id = rec.id;
      } else {
        try {
          id = previewImageId(src, 180);
        } catch (err) {}
      }
      if (!id) return;
      thumbs.push(
        ui.col(
          {
            key: `thumb-${i}`,
            w: 72,
            h: 48,
            border: "border-weak",
            borderWidth: 1,
            radius: 5,
            clip: 5,
            role: "button",
            label: `${img.alt || "图片"}（点击查看大图）`,
            cursor: "zoom-in",
            onPress: () => openImageDialog(src, img.alt || "图片", id),
          },
          [ui.image({ image: id, w: "full", h: "full", fit: "contain", radius: 4 })]
        )
      );
    });
    if (!thumbs.length) {
      if (pending) return ui.text(`正在加载 ${images.length} 张图片…`, MUTED);
      return null;
    }
    const rest = images.length - thumbs.length;
    return ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
      ...thumbs,
      ui.text(`${images.length} 张图片${rest > 0 ? `（另有 ${rest} 张未显示）` : ""}`, MUTED),
    ]);
  }

  ctx.AddDialog({
    id: "notes-image",
    title: "图片预览",
    size: "fullscreen",
    layer: "standard",
    radius: 12,
    onDismiss: () => returnToNotes(),
    render: (view) => {
      const base = dirty.Version();
      let status = "";
      if (imageViewer && imageViewer.image) {
        try {
          const state = Images.State(imageViewer.image);
          if (state) status = `${state.status}:${state.width || 0}x${state.height || 0}`;
        } catch (err) {}
      }
      const version = `${base}:${imageViewer ? `${imageViewer.src}:${imageViewer.zoom}` : "none"}:${status}`;
      return view.Memo("notes-image-viewer", version, () => imageViewerNodes());
    },
  });

  const resetNotesDialog = () => {
    if (activeSession) syncArchive(activeSession);
    preview = false;
    tab = "current";
  };

  const notesHeader = (description) => {
    const titleRow = ui.row({ w: "full", gap: 8, align: "center", minW: 0 }, [
      ui.text("会话笔记", { size: 15, weight: "semibold", grow: 1, minW: 0 }),
      ui.row({ gap: 2, align: "center", shrink: false, mt: -6 }, [
        ui.iconButton({
          key: "notes-dialog-size",
          icon: dialogSize === "fullscreen" ? "collapse" : "outline-maximize",
          label: dialogSize === "fullscreen" ? "还原弹框" : "全屏",
          help: dialogSize === "fullscreen" ? "还原弹框大小" : "全屏显示笔记弹框",
          variant: "ghost",
          onPress: () => setDialogSize(dialogSize === "fullscreen" ? "large" : "fullscreen"),
        }),
        ui.iconButton({
          key: "notes-dialog-close",
          icon: "close",
          label: "关闭",
          help: "关闭",
          variant: "ghost",
          onPress: () => {
            resetNotesDialog();
            Dialog.Close();
          },
        }),
      ]),
    ]);
    return ui.col({ w: "full", pl: 16, pr: 8, pt: 13, pb: 8, gap: 4 }, description ? [titleRow, ui.text(description, MUTED)] : [titleRow]);
  };

  const notesDialog = {
    title: "会话笔记",
    layer: "standard",
    radius: 12,
    onDismiss: resetNotesDialog,
    render: (view, props) => {
      const session = (props.data && props.data.sessionId) || routed();
      const note = normalizeNote(notes.Get(session));
      const all = allNotes();
      const routedSession = Sessions.Routed();
      const activeDir = (routedSession && routedSession.directory) || sessionDirectory(session);
      const imageStates =
        tab === "all"
          ? all.map((item) => previewImageVersion(item.text || "")).join(";")
          : preview || livePreview
            ? previewImageVersion(String(editor.Text() || ""))
            : "";
      const version = `${dirty.Version()}:${session}:${preview ? 1 : 0}:${livePreview ? 1 : 0}:${tab}:${archive.Version()}:${editor.Version()}:${imageStates}`;
      return view.Memo(`notes-dialog-${session}`, version, () => {
        if (!session) {
          return ui.frame({ direction: "col", w: "full", h: "full" }, [
            notesHeader(""),
            ui.col({ w: "full", px: 16, pb: 16 }, [ui.text("请先在主界面打开一个会话，再打开笔记。", MUTED)]),
          ]);
        }

        const allList = all.length
          ? all.map((item) => {
              const title = sessionTitle(item.sessionId, item.sessionTitle);
              const label = title.length > 28 ? `${title.slice(0, 27)}…` : title;
              const same = item.sessionId === session;
              const expanded = expandedAll.has(item.sessionId);
              const raw = rawAll.has(item.sessionId);
              const itemDir = sessionDirectory(item.sessionId);
              const summary = noteSummary(item.text || "");
              const thumbs = allThumbNodes(item.text || "", itemDir, activeDir);
              const collapsed = [ui.text(summary || "（无文字内容）", { size: 12, color: "text-muted", selectable: true, wrap: true, w: "full", minW: 0, shrink: true, cursor: "text" })];
              if (thumbs) collapsed.push(thumbs);
              const body = raw
                ? ui.col({ w: "full", minW: 0, shrink: true, gap: 4 }, [
                    ui.field({
                      key: `all-raw-${item.sessionId}`,
                      editor: rawEditors.get(item.sessionId),
                      readOnly: true,
                      multiline: true,
                      mono: true,
                      w: "full",
                      minW: 0,
                      shrink: true,
                      h: 240,
                    }),
                  ])
                : expanded
                  ? ui.col({ w: "full", minW: 0, shrink: true, gap: 4 }, previewNodes(item.text || "", 420, 560, itemDir, activeDir))
                  : ui.col({ w: "full", minW: 0, shrink: true, gap: 6 }, collapsed);
              return card(
                `all-${item.sessionId}`,
                [
                  ui.row({ w: "full", gap: 8, align: "center", wrap: true, minW: 0, shrink: true }, [
                    ui.pill({ text: label, icon: "notes:logo", help: "打开对应会话", shrink: true, onPress: () => openSession(item.sessionId) }),
                    ui.text(formatTime(item.updated), MUTED),
                    same ? ui.text("当前会话", MUTED) : ui.text(""),
                  ]),
                  ui.row({ w: "full", gap: 6, align: "center", wrap: true, justify: "end", minW: 0, shrink: true }, [
                    ui.button({
                      text: "复制",
                      help: "复制这篇笔记的 Markdown 原文",
                      onPress: () => {
                        System.CopyText(item.text || "");
                        Toast.Info("已复制", "笔记原文已复制到剪贴板");
                      },
                      ...TOOL,
                    }),
                    ui.button({
                      text: raw ? "渲染" : "原文",
                      help: raw ? "显示渲染结果和图片" : "显示可整段选择复制的 Markdown 原文",
                      onPress: () => toggleRaw(item.sessionId, item.text || ""),
                      ...TOOL,
                    }),
                    !raw && ui.button({
                      text: expanded ? "收起" : "展开",
                      help: expanded ? "收起全文" : "展开全文",
                      onPress: () => toggleAll(item.sessionId),
                      ...TOOL,
                    }),
                  ]),
                  body,
                ],
                same ? "surface-2" : undefined
              );
            })
          : [ui.text("还没有任何会话的笔记。回到「当前会话」写一条吧。", MUTED)];

        const previewText = String(editor.Text() || "") || "*（空）*";
        const live = !preview && livePreview;
        const liveH = 180;
        const editH = live ? PANE_H - liveH - 8 : PANE_H;
        const hint = preview
          ? "预览模式 · 点「返回编辑」继续写"
          : live
            ? "实时预览 · 输入即自动保存"
            : "输入即自动保存 · 点「预览」查看渲染效果";
        const currentView = ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, [
          preview ? ui.text("") : ui.row({ gap: 6, wrap: true }, TOOLS.map(([t, h, fn]) => toolButton(t, h, fn))),
          preview ? ui.col(PREVIEW, previewNodes(previewText))
            : ui.col({ key: "notes-editor-hit", w: "full", minW: 0, h: editH, cursor: "text", onPress: focusEditor }, [
                ui.field({
                  key: "notes-editor",
                  editor,
                  multiline: true,
                  mono: true,
                  w: "full",
                  h: editH,
                  placeholder: "记下待追问的问题…  输入即自动保存",
                  onPaste: (e) => {
                    if (e && e.hasImage) void insertClipboardImage();
                  },
                }),
              ]),
          live ? ui.col({ ...PREVIEW, h: liveH }, previewNodes(previewText)) : null,
          ui.row(ROW, [
            ui.button({ text: preview ? "返回编辑" : "预览", onPress: togglePreview }),
            ui.button({
              text: livePreview ? "实时预览：开" : "实时预览：关",
              help: "边编辑边查看 Markdown 渲染效果（含删除线、列表等）",
              onPress: toggleLivePreview,
            }),
            ui.text(hint, MUTED),
          ]),
        ]);

        const allView = ui.col({ ...LIST, key: "notes-all-list" }, allList);
        const dialogChildren = [
          notesHeader(tab === "all" ? `${all.length} 个会话 · 只读总览` : "仅当前会话可见 · 输入即自动保存"),
          ui.col({ w: "full", minW: 0, grow: 1, minH: 0, gap: 8, px: 16, pb: 16 }, [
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
        ];
        return ui.frame({ direction: "col", w: "full", h: "full", minW: 0 }, dialogChildren);
      });
    },
  };
  for (const [size, id] of [["large", "notes"], ["fullscreen", "notes-fullscreen"]]) {
    ctx.AddDialog({ ...notesDialog, id, size });
  }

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
