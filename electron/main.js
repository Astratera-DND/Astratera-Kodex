/**
 * Astratera Kodex – Electron shell. The window only loads the local web UI served by src/server.js
 * (127.0.0.1, random port, random token), so the exact same UI can later run against a hosted server.
 */
const { restoreBounds, snapshot, nextWinId, sessionFor, saveSessionLater } = require("./windowState");
const { app, BrowserWindow, Menu, dialog, shell, globalShortcut, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { createServer } = require("../src/server");
const WSM = require("../src/workspaces");
const LAY = require("../src/layouts");

const PROTOCOL = "astratera-lore";
const APP_ICON = path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png"); // title bar + taskbar

// The tool was called "Astratera Codex" before: keep the settings folder and the default workspace of existing installs.
(function migrateFromCodex() {
  try {
    const appData = app.getPath("appData"); const oldDir = path.join(appData, "Astratera Codex"), newDir = path.join(appData, "Astratera Kodex");
    if (fs.existsSync(oldDir) && !fs.existsSync(newDir)) fs.renameSync(oldDir, newDir);
  } catch (e) { /* a failed rename only means the settings start fresh */ }
})();
const configFile = () => path.join(app.getPath("userData"), "config.json");
const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile(), "utf8")); } catch (e) { return {}; } };
const writeConfig = (c) => { fs.mkdirSync(path.dirname(configFile()), { recursive: true }); fs.writeFileSync(configFile(), JSON.stringify(c, null, 2)); };

let srv = null; let url = null; const windows = new Set(); let pendingLink = null;
const winIds = new Map(); let quitting = false; // window -> id ("" = the plain tab list); quitting: the session was saved, closing windows no longer changes it

function argValue(name) { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; }

async function startServer(workspaceDir) {
  if (srv) await srv.close();
  fs.mkdirSync(workspaceDir, { recursive: true });
  const token = crypto.randomBytes(24).toString("hex");
  srv = createServer({ workspaceDir, rendererDir: path.join(__dirname, "..", "renderer"), token, live: true, workspaceHost,
    // a push from Kurator (or an "open this page" request) brings the window to the front
    onAttention: () => { const w = [...windows][0]; if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } } });
  // A stable port per workspace: the window's saved state (open tabs, cursor position, scroll, view settings) lives in the browser storage of its address, so a new random port at
  // every start would make the app forget where you were. If the port is taken (a second Kodex on the same workspace) a free one is used.
  const stable = 41000 + (parseInt(crypto.createHash("md5").update(path.resolve(workspaceDir).toLowerCase()).digest("hex").slice(0, 6), 16) % 2000);
  let port; try { port = await srv.listen(stable); } catch (e) { port = await srv.listen(0); }
  url = `http://127.0.0.1:${port}/?token=${token}`;
  const cfg = readConfig(); cfg.workspaceDir = workspaceDir; cfg.recentWorkspaces = WSM.addRecent(cfg.recentWorkspaces, workspaceDir, WSM.nameOf(workspaceDir)); writeConfig(cfg);
}

// ---------------------------------------------------------------- workspaces: switch / new / save as / recent (the logic is src/workspaces.js, tested without Electron)
const currentDir = () => readConfig().workspaceDir;
/** Let every window write its pending changes to the CURRENT workspace before the server moves to another folder. */
async function flushWindows() { await Promise.all([...windows].map((w) => (w.isDestroyed() ? null : w.webContents.executeJavaScript("window.codexApp && window.codexApp.flush ? window.codexApp.flush() : null").catch(() => {})))); }
async function switchTo(dir) {
  await flushWindows(); await startServer(dir); buildMenu();
  if (!windows.size) openWindow(); else windows.forEach((w) => { if (!w.isDestroyed()) w.loadURL(url + (winIds.get(w) ? "&win=" + winIds.get(w) : "")); });
}
async function chooseParent(title) {
  const r = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"], title, defaultPath: app.getPath("documents") });
  return r.canceled ? null : r.filePaths[0];
}
const workspaceHost = {
  openTab: ({ loc, x, y }) => { if (url) openWindow({ tab: loc, x, y }); },
  recent: () => readConfig().recentWorkspaces || [],
  async open(dir) {
    if (!dir) { const r = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"], title: "Open a workspace folder (or choose an empty folder for a new one)", defaultPath: app.getPath("documents") }); if (r.canceled) return; dir = r.filePaths[0]; }
    if (WSM.same(dir, currentDir() || "")) return; await switchTo(dir);
  },
  async create(name) {
    const parent = await chooseParent("Where should the new workspace folder be created?"); if (!parent) return;
    await switchTo(WSM.createWorkspace(parent, name || "New world"));
  },
  async saveAs(name) {
    const parent = await chooseParent("Save a copy of this workspace in which folder?"); if (!parent) return;
    try { await flushWindows(); const r = WSM.copyWorkspace(currentDir(), parent, name); await switchTo(r.dir); dialog.showMessageBox({ message: "Saved as “" + WSM.nameOf(r.dir) + "”", detail: r.dir + "\n" + r.files + " files copied. You are now working in the copy; the original is unchanged and in the Recent list." }); }
    catch (e) { dialog.showErrorBox("Could not save the workspace", String(e && e.message || e)); }
  },
  new: (name) => workspaceHost.create(name),
  /** Import an extracted Notion export (HTML & CSV) into a new workspace folder – File menu and the Home screen button. */
  async importNotion() {
    const src = await dialog.showOpenDialog({ properties: ["openDirectory"], title: "Select the extracted Notion export (HTML & CSV)" }); if (src.canceled) return;
    const dst = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"], title: "Choose an empty folder for the new workspace" }); if (dst.canceled) return;
    try { const { importNotion } = require("../src/importer/notion"); const report = await importNotion({ srcDir: src.filePaths[0], workspaceDir: dst.filePaths[0] }); await startServer(dst.filePaths[0]); windows.forEach((w) => w.loadURL(url));
      dialog.showMessageBox({ message: `Imported ${report.pages} pages`, detail: `${report.unsupported && Object.keys(report.unsupported).length ? "Unsupported blocks: " + JSON.stringify(report.unsupported) : "No unsupported blocks."}\nSee import-report.json in the workspace folder.` });
    } catch (e) { dialog.showErrorBox("Import failed", String(e && e.stack || e)); }
  },
  /** The two global hotkeys (Electron accelerators; "" = off) with their defaults. */
  hotkeys() { const c = readConfig(); return { idea: c.captureHotkey === undefined ? HOTKEY_DEFAULTS.idea : c.captureHotkey, todo: c.todoHotkey === undefined ? HOTKEY_DEFAULTS.todo : c.todoHotkey, defaults: HOTKEY_DEFAULTS }; },
  setHotkeys(patch) {
    const c = readConfig(); if ("idea" in patch) c.captureHotkey = patch.idea; if ("todo" in patch) c.todoHotkey = patch.todo; writeConfig(c);
    const failed = registerHotkeys(); return { ...workspaceHost.hotkeys(), failed };
  },
  /** Window layouts (File › Window layouts): named snapshots of all windows + tabs, kept per workspace in this computer's config file. */
  layouts: {
    list: () => layoutsOf(),
    async save(name) { const cap = await captureWindows(); const r = LAY.save(layoutsOf(), name, cap.windows, cap.focus); setLayouts(r.list); return { layout: r.layout, replaced: r.replaced }; },
    rename(id, name) { setLayouts(LAY.rename(layoutsOf(), id, name)); },
    remove(id) { setLayouts(LAY.remove(layoutsOf(), id)); },
    load: (id) => loadLayout(id),
  },
  forget(dir) { const c = readConfig(); c.recentWorkspaces = WSM.forgetRecent(c.recentWorkspaces, dir); writeConfig(c); buildMenu(); },
  renamed(dir, name) { const c = readConfig(); c.recentWorkspaces = WSM.renameRecent(c.recentWorkspaces, dir, name); writeConfig(c); buildMenu(); },
};
/** Dialogs of the menu open in the window you are working in (else the first one). */
const askRenderer = (js) => { const f = BrowserWindow.getFocusedWindow(); const w = f && windows.has(f) && !f.isDestroyed() ? f : [...windows].find((x) => !x.isDestroyed()); if (w) { w.show(); w.focus(); w.webContents.executeJavaScript(js).catch(() => {}); } };

// ---------------------------------------------------------------- window layouts (the logic is src/layouts.js, tested without Electron)
const layoutKey = () => path.resolve(currentDir() || "").toLowerCase();
const layoutsOf = () => LAY.cleanList((readConfig().layouts || {})[layoutKey()]);
const setLayouts = (list) => { const c = readConfig(); c.layouts = { ...(c.layouts || {}), [layoutKey()]: list }; writeConfig(c); buildMenu(); };
const layoutHost = require("./layoutHost");
const captureWindows = () => layoutHost.capture(windows, snapshot);
async function loadLayout(id) {
  const l = layoutsOf().find((x) => x.id === id); if (!l || !url) return false;
  await layoutHost.load(l, { windows, winIds, flush: flushWindows, openWindow, nextWinId, encodeBoot: LAY.encodeBoot }); return true;
}

/** Remember which windows are open (and where), so the next start brings them all back – each with its own tabs. Not after the quit started: closing the windows then must not empty the list. */
function saveSession() {
  if (quitting) return; const list = [...windows].filter((w) => !w.isDestroyed()).map((w) => ({ win: winIds.get(w) || "", bounds: snapshot(w) }));
  if (!list.length) return; const c = readConfig(); c.windowSession = { dir: currentDir(), list }; writeConfig(c);
}
/**
 * One window. `tab`: a torn-off tab (starts with just that tab). `fresh`: a new empty window (Home tab). `restore`: { win, bounds } from the last session –
 * the window keeps its id, so it finds its own tab list again. `boot`: the tabs to start with (a loaded layout, see src/layouts.js encodeBoot). Every window except the one with id "" has its own tab list (?win=<id>).
 */
function openWindow({ tab = null, x, y, fresh = false, restore = null, boot = "" } = {}) {
  const displays = [screen.getPrimaryDisplay(), ...screen.getAllDisplays().filter((d) => d.id !== screen.getPrimaryDisplay().id)];
  const used = [...winIds.values()];
  const id = restore ? String(restore.win) : (fresh || tab) || used.includes("") ? nextWinId(used) : "";
  const first = !restore && windows.size === 0; // the first window gets the remembered place; extra windows open at the default size
  const st = restore ? restoreBounds(restore.bounds || readConfig().windowState, displays) : restoreBounds(readConfig().windowState, displays);
  const at = tab && Number.isFinite(x) && Number.isFinite(y) ? (() => { const d = screen.getDisplayNearestPoint({ x, y }).workArea; const w = 1100, h = 800; return { x: Math.max(d.x, Math.min(Math.round(x - 120), d.x + d.width - w)), y: Math.max(d.y, Math.min(Math.round(y - 18), d.y + d.height - h)) }; })() : null; // the new window appears where the tab was dropped
  const placed = first || restore;
  const win = new BrowserWindow({ ...(placed ? { width: st.width, height: st.height, ...(st.x !== undefined ? { x: st.x, y: st.y } : {}) } : { width: 1100, height: 800, ...(at || {}) }), minWidth: 360, minHeight: 400, backgroundColor: "#191919", title: "Astratera Kodex", icon: APP_ICON, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  windows.add(win); winIds.set(win, id);
  // closing one of several windows on purpose = it stays closed; but "Close all windows" must not leave only the last one in the session: the update is delayed and skipped when the app quits meanwhile
  win.on("closed", () => { windows.delete(win); winIds.delete(win); saveSessionLater(saveSession, { quitting: () => quitting, count: () => windows.size }); });
  if (placed && st.maximized) win.maximize();
  // remember place + size (debounced while moving / resizing, and once more on close)
  let t = null; const remember = (session = true) => { if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return; if (id === "") { const c = readConfig(); c.windowState = snapshot(win); writeConfig(c); } if (session) saveSession(); };
  const later = () => { clearTimeout(t); t = setTimeout(remember, 600); };
  for (const ev of ["resize", "move", "maximize", "unmaximize"]) win.on(ev, later);
  win.on("close", () => { clearTimeout(t); remember(false); }); // the session is not touched by a closing window (see "closed")
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^(https?:|astratera-[a-z-]+:)/.test(u)) shell.openExternal(u); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, u) => { if (!u.startsWith("http://127.0.0.1:")) { e.preventDefault(); if (/^https?:/.test(u)) shell.openExternal(u); } });
  win.loadURL(url + (id ? `&win=${id}` : "") + (tab ? `&tab=${encodeURIComponent(tab)}` : fresh ? "&fresh=1" : boot ? "&boot=" + boot : ""));
  saveSession();
  return win;
}
/** Start: every window of the last session again (same workspace), else one window. */
function openSessionWindows() {
  const list = sessionFor(readConfig().windowSession, currentDir());
  if (!list.length) return openWindow();
  list.forEach((e) => openWindow({ restore: e }));
}

/**
 * Quick idea from anywhere (also while Kurator has focus): a global hotkey opens a small always-on-top capture window.
 * Pressing it again while the window is open "double taps": the idea goes to the page open in Kodex instead of the Inbox.
 * Quick to-do: its own window (hotkey "todoHotkey", default CommandOrControl+Alt+Shift+T) – the same press again links the page open in Kodex.
 * Configure in <userData>/config.json: { "captureHotkey": "CommandOrControl+Alt+I", "todoHotkey": "…" } ("" turns one off).
 */
let captureWin = null, todoWin = null;
function openCapture(mode = "idea") {
  if (!url) return;
  const todo = mode === "todo"; const existing = todo ? todoWin : captureWin;
  if (existing && !existing.isDestroyed()) { existing.show(); existing.focus(); existing.webContents.executeJavaScript("window.cxTap&&window.cxTap()").catch(() => {}); return; }
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); const w = 580, h = todo ? 330 : 380;
  const win = new BrowserWindow({ width: w, height: h, x: Math.round(workArea.x + (workArea.width - w) / 2), y: Math.round(workArea.y + workArea.height * 0.22), frame: false, resizable: false, minimizable: false, maximizable: false, alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: "#191919", title: todo ? "Quick to-do" : "Quick idea", icon: APP_ICON, webPreferences: { contextIsolation: true, nodeIntegration: false } });
  if (todo) todoWin = win; else captureWin = win;
  win.setAlwaysOnTop(true, "screen-saver");
  win.once("ready-to-show", () => { win.show(); win.focus(); win.webContents.executeJavaScript("window.cxFocus&&window.cxFocus()").catch(() => {}); });
  win.on("blur", () => { /* keep open: the user may be copying text from another app */ });
  win.on("closed", () => { if (todo) todoWin = null; else captureWin = null; });
  win.loadURL(url.replace("/?", "/capture.html?") + (todo ? "&mode=todo" : ""));
}
const HOTKEY_DEFAULTS = { idea: "CommandOrControl+Alt+I", todo: "CommandOrControl+Alt+Shift+T" };
/** Registers the global hotkeys; returns the names of the ones that could not be registered (taken by another app / invalid). */
function registerHotkeys() {
  const failed = []; globalShortcut.unregisterAll();
  const cfg = readConfig(); const key = cfg.captureHotkey === undefined ? "CommandOrControl+Alt+I" : cfg.captureHotkey;
  if (key) try { if (!globalShortcut.register(key, () => openCapture("idea"))) { console.warn("Quick-idea hotkey already taken:", key); failed.push("idea"); } } catch (e) { console.warn("Invalid quick-idea hotkey:", key, e.message); failed.push("idea"); }
  const tkey = cfg.todoHotkey === undefined ? "CommandOrControl+Alt+Shift+T" : cfg.todoHotkey;
  if (tkey) { try { if (!globalShortcut.register(tkey, () => openCapture("todo"))) { console.warn("Quick-to-do hotkey already taken:", tkey); failed.push("todo"); } } catch (e) { console.warn("Invalid quick-to-do hotkey:", tkey, e.message); failed.push("todo"); } }
  return failed;
}

/** astratera-lore://open/<workspace>/<pageId>?section=<role>&focus=0 – used by Kurator. focus=0 never steals focus. */
function handleLink(link) {
  let u; try { u = new URL(link); } catch (e) { return; }
  if (u.protocol !== PROTOCOL + ":" || u.hostname !== "open") return;
  const [, , pageId] = u.pathname.split("/");
  const section = u.searchParams.get("section") || ""; const block = u.searchParams.get("block") || "";
  const focus = u.searchParams.get("focus") !== "0"; const newTab = u.searchParams.get("tab") === "new";
  const win = [...windows][0] || (url ? openWindow() : null);
  if (!win) { pendingLink = link; return; }
  const js = `window.codexApp && window.codexApp.openLink(${JSON.stringify(pageId || "")}, ${JSON.stringify(section)}, { newTab: ${newTab}, block: ${JSON.stringify(block)} })`;
  const run = () => win.webContents.executeJavaScript(js).catch(() => {});
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", run); else run();
  if (focus) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}

function buildMenu() {
  const t = [
    { label: "File", submenu: [
      { label: "New window", accelerator: "CmdOrCtrl+Shift+N", click: () => openWindow({ fresh: true }) },
      { label: "Workspace", submenu: [
        { label: "New workspace…", click: () => askRenderer("window.codexApp.newWorkspace && window.codexApp.newWorkspace()") },
        { label: "Open workspace folder…", click: () => workspaceHost.open(null) },
        { label: "Recent", submenu: (() => { const rec = WSM.describeRecent(readConfig().recentWorkspaces, currentDir()); return rec.length ? rec.map((r) => ({ label: r.name + (r.missing ? " (folder missing)" : ""), type: "checkbox", checked: r.current, enabled: !r.missing && !r.current, click: () => workspaceHost.open(r.dir) })) : [{ label: "(none yet)", enabled: false }]; })() },
        { type: "separator" },
        { label: "Save workspace as…", click: () => askRenderer("window.codexApp.saveWorkspaceAs && window.codexApp.saveWorkspaceAs()") },
        { label: "Rename workspace…", click: () => askRenderer("window.codexApp.renameWorkspace && window.codexApp.renameWorkspace()") },
        { label: "Show workspace folder", click: () => { const d = currentDir(); if (d) shell.openPath(d); } },
      ] },
      { label: "Window layouts", submenu: [
        { label: "Save current layout…", click: () => askRenderer("window.codexApp.saveLayout && window.codexApp.saveLayout()") },
        { label: "Load layout…", click: () => askRenderer("window.codexApp.loadLayout && window.codexApp.loadLayout()") },
        ...(() => { const ls = layoutsOf().slice(0, 12); return ls.length ? [{ type: "separator" }, ...ls.map((l) => ({ label: l.name, click: () => loadLayout(l.id) }))] : []; })(),
      ] },
      { label: "Import Notion export (folder)…", click: () => workspaceHost.importNotion() },
      { label: "Quick idea…", accelerator: "CmdOrCtrl+Alt+I", registerAccelerator: false, click: () => openCapture() },
      { label: "Quick to-do…", accelerator: "CmdOrCtrl+Alt+Shift+T", registerAccelerator: false, click: () => openCapture("todo") },
      { type: "separator" }, { role: "quit" },
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (e, argv) => { const link = argv.find((a) => a.startsWith(PROTOCOL + "://")); if (link) handleLink(link); else { const w = [...windows][0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } } });
  app.on("open-url", (e, link) => { e.preventDefault(); handleLink(link); });
  app.whenReady().then(async () => {
    if (process.platform === "win32") app.setAppUserModelId("de.astratera.kodex"); // own taskbar group + icon
    if (process.defaultApp) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]); else app.setAsDefaultProtocolClient(PROTOCOL);
    const docs = app.getPath("documents"); const oldWs = path.join(docs, "Astratera Codex"), newWs = path.join(docs, "Astratera Kodex");
    const dir = argValue("--workspace") || readConfig().workspaceDir || (fs.existsSync(oldWs) && !fs.existsSync(newWs) ? oldWs : newWs);
    await startServer(dir); buildMenu(); registerHotkeys(); openSessionWindows();
    const link = pendingLink || process.argv.find((a) => a.startsWith(PROTOCOL + "://")); if (link) handleLink(link);
    app.on("activate", () => { if (!windows.size) openWindow(); });
  });
  app.on("before-quit", () => { saveSession(); quitting = true; }); // quitting with several windows open: all of them come back next time
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
