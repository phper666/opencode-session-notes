import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const manifest = read("plugin.toml");
const source = read("init.js");
const readme = read("README.md");
const installDoc = read("INSTALL.md");

function loadPlugin() {
  const require = createRequire(import.meta.url);
  const origLoad = require("node:module")._load;
  const registrations = { dialogs: [], pills: [], commands: [] };
  const opened = [];
  let routed = "sess-1";
  const values = new Map();
  const sessionValues = new Map();

  const signal = () => ({ version: 0, Fire() { this.version++; }, Version() { return this.version; } });
  const storeValue = (map, initial) => ({
    Get(key) { return key === undefined ? map.get("") ?? initial : map.get(key); },
    Set(key, value) { if (key === undefined) map.set("", value); else map.set(key, value); },
    Version() { return 1; },
  });
  let changedHandler = null;
  let sel = { start: 0, stop: 0 };
  const editor = {
    text: "",
    Changed: { Connect(fn) { changedHandler = fn; } },
    Version: () => 1,
    Text() { return this.text; },
    Focus() {},
    SetText(v) {
      this.text = String(v);
      sel = { start: this.text.length, stop: this.text.length };
      if (changedHandler) changedHandler(this.text);
    },
    SetSelectionUtf16(a, b) {
      sel = { start: a, stop: b };
      return true;
    },
    SelectionUtf16: () => ({ ...sel }),
    Insert(value) {
      const inserted = String(value);
      this.text = this.text.slice(0, sel.start) + inserted + this.text.slice(sel.stop);
      const pos = sel.start + inserted.length;
      sel = { start: pos, stop: pos };
      if (changedHandler) changedHandler(this.text);
    },
  };
  globalThis.task = { defer: (fn) => fn() };
  const plugin = { defineWindow: (cb) => ({ cb }) };
  const ui = new Proxy({}, { get: () => (props) => props });
  require("node:module")._load = function (request, parent, isMain) {
    if (request === "@opencode/plugin") return plugin;
    if (request === "@opencode/ui") return ui;
    return origLoad.call(this, request, parent, isMain);
  };
  let exported;
  try {
    exported = require(path.join(root, "init.js"));
  } finally {
    require("node:module")._load = origLoad;
  }
  const services = {
    Sessions: { Routed: () => ({ id: routed, directory: "/tmp/ws" }), Get: () => ({ title: "t" }), List: () => [] },
    Store: {
      SessionValue: () => storeValue(sessionValues, { text: "", updated: 0 }),
      Value: () => storeValue(values, { items: [] }),
    },
    Toast: { Info() {}, Error() {} },
    Dialog: { Open: (id, data) => opened.push([id, data]), Close() {}, SelectAsync: async () => "", PromptAsync: async () => "" },
    Tabs: { Open: () => true },
    Workspace: { WriteFileAsync: async () => ({ ok: true }), PickFileAsync: async () => [], Relative: () => "" },
    App: { Platform: "macos" },
    Process: { RunAsync: async () => ({ ok: true, stdout: "" }) },
    Images: { Load: () => "img", LoadWorkspace: () => "img", FromEncoded: () => "img", State: () => null },
    System: { CopyText() {} },
  };
  const ctx = {
    GetService: (name) => services[name],
    CreateEditor: () => editor,
    CreateSignal: signal,
    AddDialog: (d) => registrations.dialogs.push(d),
    AddComposerPill: (p) => registrations.pills.push(p),
    AddCommand: (c) => registrations.commands.push(c),
  };
  exported.cb(ctx);
  return { registrations, opened, editor, setRouted: (id) => { routed = id; } };
}

test("manifest and docs agree on contract and entry", () => {
  assert.match(manifest, /^id = "notes"$/m);
  assert.match(manifest, /^version = "\d+\.\d+\.\d+"$/m);
  assert.match(manifest, /^contract = "1\.22"$/m);
  assert.match(manifest, /^entry = "init\.js"$/m);
  assert.match(manifest, /^capabilities = \["process", "workspace-write"\]$/m);
  assert.match(readme, /contract 1\.22/);
  assert.match(installDoc, /contract\s*=\s*"1\.22"/);
  for (const file of ["plugin.toml", "init.js", "icons/logo.svg"]) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} missing`);
  }
});

test("plugin registers expected dialogs, command, shortcut, slash and pill", () => {
  const { registrations, opened, setRouted } = loadPlugin();
  assert.deepEqual(registrations.dialogs.map((d) => [d.id, d.size]), [
    ["notes-image", "fullscreen"],
    ["notes", "large"],
    ["notes-fullscreen", "fullscreen"],
  ]);
  assert.equal(registrations.pills.length, 1);
  assert.equal(registrations.pills[0].show().label, "笔记");
  assert.equal(registrations.commands.length, 1);
  const cmd = registrations.commands[0];
  assert.equal(cmd.bind, "mod+shift+m");
  assert.equal(cmd.slash.name, "note");
  assert.equal(cmd.requiresSession, true);
  cmd.run();
  assert.equal(opened.at(-1)[0], "notes");
  setRouted("");
  opened.length = 0;
  cmd.run();
  assert.equal(opened.length, 0);
});

test("Enter continues ordered and unordered lists", () => {
  const { registrations, editor } = loadPlugin();
  registrations.commands[0].run();
  editor.Insert("1. 第一项");
  editor.Insert("\n");
  assert.equal(editor.Text(), "1. 第一项\n2. ");
  editor.Insert("第二项");
  editor.Insert("\n");
  assert.equal(editor.Text(), "1. 第一项\n2. 第二项\n3. ");
  editor.Insert("第三项");
  editor.Insert("\n");
  assert.equal(editor.Text(), "1. 第一项\n2. 第二项\n3. 第三项\n4. ");

  editor.SetText("  - 子项");
  editor.SetSelectionUtf16(editor.Text().length, editor.Text().length);
  editor.Insert("\n");
  assert.equal(editor.Text(), "  - 子项\n  - ");
});

test("code invariants documented to users", () => {
  assert.match(source, /const IMAGE_DIR = "\.opencode\/notes-images";/);
  assert.match(source, /4 \* 1024 \* 1024/);
  assert.match(source, /program: "\/usr\/bin\/osascript"/);
  assert.match(source, /program: "powershell\.exe"/);
  assert.match(source, /App\.Platform === "windows"/);
  assert.match(source, /canClipboard \? options : options\.slice\(1\)/);
  assert.match(source, /const maxH = typeof imageH === "number" \? imageH : 420;/);
  assert.match(source, /const maxW = typeof imageW === "number" \? imageW : 620;/);
  assert.doesNotMatch(source, /onMagnify/);
  assert.doesNotMatch(source, /onWheel/);
  assert.match(source, /onScroll: viewerPanScroll/);
  assert.match(source, /ui\.markdown\(\{ key: `md-\$\{i\}`, source: b\.src, size: "small", selectable: true, w: "full", shrink: true, cursor: "text" \}\)/);
  assert.match(source, /System\.CopyText\(/);
  assert.match(source, /wrap\("~~", "~~", "文本"\)/);
  assert.match(source, /function toggleLivePreview\(\)/);
  assert.match(source, /livePreview \? "实时预览：开" : "实时预览：关"/);
  assert.match(source, /dialogIdForSize/);
  assert.match(source, /notes-fullscreen/);
  assert.match(source, /key: "notes-dialog-close"/);
  assert.doesNotMatch(source, /pin: \{ top: \d+, right: \d+ \}/);
  assert.match(source, /outline-maximize/);
  assert.match(source, /ui\.iconButton\(\{/);
  assert.doesNotMatch(source, /notes-small|outline-magnifier-minus|outline-reset/);
  assert.match(source, /readOnly: true/);
  assert.match(source, /Images\.FromEncoded\(/);
  assert.match(source, /正在加载图片/);
  assert.match(readme, /620×420/);
  assert.match(source, /previewNodes\(item\.text \|\| "", 420, 560, itemDir, activeDir\)/);
  assert.match(source, /selectable: true, wrap: true, w: "full", minW: 0, shrink: true, cursor: "text"/);
  assert.match(source, /justify: "end", minW: 0, shrink: true/);
  assert.doesNotMatch(readme + installDoc, /620×160/);
  assert.match(installDoc, /scripts\/install\.sh/);
});

test("install script installs, verifies, updates and backs up non-git dirs", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "notes-install-"));
  const origin = path.join(tmp, "origin");
  const dest = path.join(tmp, "dest");
  const script = path.join(root, "scripts/install.sh");
  fs.mkdirSync(origin);
  for (const file of ["plugin.toml", "init.js", "icons/logo.svg", "scripts/install.sh"]) {
    fs.mkdirSync(path.dirname(path.join(origin, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(origin, file));
  }
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  git(origin, "init");
  git(origin, "config", "user.email", "t@example.com");
  git(origin, "config", "user.name", "t");
  git(origin, "add", ".");
  git(origin, "commit", "-m", "init");

  const run = (src, target) => execFileSync("bash", [script, src], {
    env: { ...process.env, HOME: path.join(tmp, "home"), OPENCODE_PLUGIN_DIR: target },
    encoding: "utf8",
  });
  run(origin, dest);
  assert.ok(fs.existsSync(path.join(dest, "init.js")));
  assert.match(run(origin, dest), /Installed to/);

  fs.appendFileSync(path.join(origin, "README.md"), "next\n");
  git(origin, "add", ".");
  git(origin, "commit", "-m", "next");
  run(origin, dest);
  assert.match(fs.readFileSync(path.join(dest, "README.md"), "utf8"), /next/);

  const existing = path.join(tmp, "existing");
  fs.mkdirSync(existing);
  fs.writeFileSync(path.join(existing, "old.txt"), "old");
  run(origin, existing);
  assert.ok(fs.existsSync(path.join(existing, "plugin.toml")));
  assert.ok(fs.readdirSync(tmp).some((n) => n.startsWith("existing.bak-")));
});
