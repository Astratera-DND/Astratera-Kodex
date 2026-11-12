/**
 * Workspace management without Electron: the list of recent workspaces, creating a new one, "Save as" (copy) and renaming.
 * Pure Node (fs/path) so it can be tested; electron/main.js only adds the dialogs and restarts the server on the new folder.
 * A workspace is a folder (codex.json + pages/ + assets/). Its display name lives in codex.json ("name"); the folder keeps its own name.
 */
const fs = require("fs");
const path = require("path");

const MAX_RECENT = 12;
const same = (a, b) => (process.platform === "win32" || process.platform === "darwin" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));
const isInside = (child, parent) => { const r = path.relative(path.resolve(parent), path.resolve(child)); return !!r && !r.startsWith("..") && !path.isAbsolute(r); };

/** Is this folder a workspace (has codex.json)? */
const isWorkspace = (dir) => { try { return fs.existsSync(path.join(dir, "codex.json")); } catch (e) { return false; } };

/** The display name of the workspace in `dir` (codex.json › name), else the folder name. */
function nameOf(dir) {
  try { const n = JSON.parse(fs.readFileSync(path.join(dir, "codex.json"), "utf8")).name; if (n && String(n).trim()) return String(n).trim(); } catch (e) { /* no or broken codex.json */ }
  return path.basename(path.resolve(dir));
}

/** A name for a folder: no characters Windows refuses, no dots/spaces at the end, never empty. */
function safeFolderName(name) {
  const s = String(name == null ? "" : name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  return s.slice(0, 80) || "Workspace";
}
/** `base`/`name`, or `base`/`name 2` … when that exists already. */
function freeFolder(base, name) {
  const n = safeFolderName(name); let dir = path.join(base, n), i = 2;
  while (fs.existsSync(dir)) dir = path.join(base, n + " " + i++);
  return dir;
}

/** Recent list handling – always returns a new array: newest first, no duplicates, at most MAX_RECENT. */
function addRecent(list, dir, name, now = Date.now()) {
  const rest = (Array.isArray(list) ? list : []).filter((r) => r && r.dir && !same(r.dir, dir));
  return [{ dir: path.resolve(dir), name: String(name || nameOf(dir)), openedAt: now }, ...rest].slice(0, MAX_RECENT);
}
const forgetRecent = (list, dir) => (Array.isArray(list) ? list : []).filter((r) => r && r.dir && !same(r.dir, dir));
const renameRecent = (list, dir, name) => (Array.isArray(list) ? list : []).map((r) => (r && same(r.dir, dir) ? { ...r, name: String(name) } : r));
/** For the menu: each entry gets its current name (from codex.json) and `missing` when the folder is gone. */
function describeRecent(list, currentDir) {
  return (Array.isArray(list) ? list : []).filter((r) => r && r.dir).map((r) => {
    const missing = !isWorkspace(r.dir);
    return { dir: r.dir, name: missing ? r.name || path.basename(r.dir) : nameOf(r.dir), missing, current: !!currentDir && same(r.dir, currentDir), openedAt: r.openedAt || 0 };
  });
}

function writeName(dir, name) {
  const f = path.join(dir, "codex.json"); let cur = {}; try { cur = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { /* new */ }
  cur.name = name; fs.writeFileSync(f + ".tmp", JSON.stringify(cur, null, 2)); fs.renameSync(f + ".tmp", f);
}

/** New empty workspace named `name` in a fresh folder inside `parent`. Returns the folder. */
function createWorkspace(parent, name) {
  const { Workspace } = require("./store");
  const nm = String(name || "").trim() || "New world"; fs.mkdirSync(parent, { recursive: true });
  const dir = freeFolder(parent, nm); new Workspace(dir).init(nm); return dir;
}

/**
 * "Save as": copy the whole workspace (pages, assets, backups, settings) to a new folder `name` inside `parent` and give the copy that name.
 * The original is untouched. Refuses to copy a workspace into itself. Returns { dir, files }.
 */
function copyWorkspace(src, parent, name) {
  if (!isWorkspace(src)) throw new Error("The source is not a workspace");
  if (same(src, parent) || isInside(parent, src)) throw new Error("Choose a folder outside the workspace");
  const nm = String(name || "").trim() || nameOf(src) + " (copy)"; fs.mkdirSync(parent, { recursive: true });
  const dir = freeFolder(parent, nm); let files = 0;
  fs.cpSync(src, dir, { recursive: true, filter: (f) => { const b = path.basename(f); if (/\.tmp$/i.test(b) || b === ".lock" || b === ".sync") return false; try { if (fs.statSync(f).isFile()) files++; } catch (e) { /* vanished */ } return true; } });
  writeName(dir, nm); return { dir, files };
}

module.exports = { MAX_RECENT, same, isInside, isWorkspace, nameOf, safeFolderName, freeFolder, addRecent, forgetRecent, renameRecent, describeRecent, createWorkspace, copyWorkspace, writeName };
