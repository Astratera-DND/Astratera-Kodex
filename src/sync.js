/**
 * Two-way sync of a workspace with its copy on the Kodex online server (online/sync.php). Desktop side (Node).
 * Local-first and manual: `status()` only looks, `run()` does it. Files are compared with the state at the last sync (`.sync/state.json`,
 * plus a copy of every synced text file in `.sync/base/` for merging):
 *   only local changed → push · only the server changed → pull · both changed → three-way merge (src/merge3.js) · deleted on one side → deleted on the other
 * Pictures / audio (assets/, content addressed by name) are only ever copied, never deleted. Backups are not synced (pages keep their own backups on each side).
 * Nothing in `.sync/` is synced – the key and the server address stay on this computer.
 */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { merge3 } = require("./merge3");
const DD = require("./docDiff");

const ROOT_FILES = ["codex.json", "names.json", "ideas.json", "timelines.json", "dcchecks.json", "lore.json", "todos.json"];
const DERIVED = ["index.json", "index.version", "index.dirty"];
const DIRS = ["pages", "synced", "trash", "assets"];
const OK_EXT = new Set(["json", "png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "mp3", "ogg", "wav", "m4a", "flac", "mp4", "webm", "pdf", "txt", "md"]); // what the server accepts
const CHUNK = 3 * 1024 * 1024;
const isAsset = (p) => p.startsWith("assets/");
const sha1 = (buf) => crypto.createHash("sha1").update(buf).digest("hex");

class SyncError extends Error { constructor(msg, code) { super(msg); this.code = code || "sync"; } }

class Sync {
  constructor(dir, { fetch: f = globalThis.fetch, onProgress = null } = {}) { this.dir = dir; this.fetch = f; this.onProgress = onProgress; this.sd = path.join(dir, ".sync"); }
  // ------------------------------------------------------------------ config + state (local only)
  config() { try { const c = JSON.parse(fs.readFileSync(path.join(this.sd, "config.json"), "utf8")); return c && c.url && c.key ? c : (c && c.url ? c : null); } catch (e) { return null; } }
  saveConfig(c) {
    const cur = this.config() || {}; const next = { url: String(c.url != null ? c.url : cur.url || "").trim(), campaign: String(c.campaign != null ? c.campaign : cur.campaign || "").trim(), key: c.key != null && c.key !== "" ? String(c.key).trim() : cur.key || "" };
    if (next.url && !/^https?:\/\//i.test(next.url)) next.url = "https://" + next.url;
    fs.mkdirSync(this.sd, { recursive: true }); fs.writeFileSync(path.join(this.sd, "config.json"), JSON.stringify(next, null, 2), { mode: 0o600 }); return next;
  }
  configured() { const c = this.config(); return !!(c && c.url && c.key); }
  state() { try { const s = JSON.parse(fs.readFileSync(path.join(this.sd, "state.json"), "utf8")); if (s && s.files) return s; } catch (e) { /* first sync */ } return { files: {}, lastSync: null, server: null }; }
  _saveState(s) { fs.mkdirSync(this.sd, { recursive: true }); fs.writeFileSync(path.join(this.sd, "state.json"), JSON.stringify(s)); }
  _basePath(rel) { return path.join(this.sd, "base", rel); }
  _base(rel) { try { return fs.readFileSync(this._basePath(rel), "utf8"); } catch (e) { return null; } }
  _saveBase(rel, buf) { const f = this._basePath(rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); }
  _abs(rel) { return path.join(this.dir, ...rel.split("/")); }

  // ------------------------------------------------------------------ local files
  /** { path: { h, z } } of everything the sync covers. Text files: sha1 of the content; pictures / audio: "s<size>". Returns { files, skipped }. */
  scanLocal() {
    const files = {}; let skipped = 0;
    const add = (rel) => {
      const f = this._abs(rel); let st; try { st = fs.statSync(f); } catch (e) { return; } if (!st.isFile()) return;
      const ext = path.extname(rel).slice(1).toLowerCase(); if (ext && !OK_EXT.has(ext)) { skipped++; return; }
      files[rel] = { h: isAsset(rel) ? "s" + st.size : sha1(fs.readFileSync(f)), z: st.size };
    };
    for (const r of ROOT_FILES) add(r);
    for (const d of DIRS) { let list = []; try { list = fs.readdirSync(path.join(this.dir, d)); } catch (e) { continue; } for (const n of list) if (n[0] !== "." && !/\.(tmp|part)$/.test(n)) add(d + "/" + n); }
    return { files, skipped };
  }

  /**
   * Same result as scanLocal(), but through the asynchronous file functions (the program stays responsive while hundreds of files are looked at)
   * and with the hash of an unchanged text file (same size and modification time) remembered, so a check only reads what changed.
   */
  async scanLocalAsync() {
    const fsp = fs.promises; const cache = this._hc || (this._hc = new Map()); const jobs = [...ROOT_FILES];
    for (const d of DIRS) { let list = []; try { list = await fsp.readdir(path.join(this.dir, d)); } catch (e) { continue; } for (const n of list) if (n[0] !== "." && !/\.(tmp|part)$/.test(n)) jobs.push(d + "/" + n); }
    const res = new Array(jobs.length); let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const k = next++; const rel = jobs[k]; const f = this._abs(rel); let st; try { st = await fsp.stat(f); } catch (e) { continue; } if (!st.isFile()) continue;
        const ext = path.extname(rel).slice(1).toLowerCase(); if (ext && !OK_EXT.has(ext)) { res[k] = "skip"; continue; }
        if (isAsset(rel)) { res[k] = { h: "s" + st.size, z: st.size }; continue; }
        const c = cache.get(rel); if (c && c.m === st.mtimeMs && c.z === st.size) { res[k] = { h: c.h, z: st.size }; continue; }
        let buf; try { buf = await fsp.readFile(f); } catch (e) { continue; } const h = sha1(buf); cache.set(rel, { m: st.mtimeMs, z: st.size, h }); res[k] = { h, z: st.size };
      }
    };
    await Promise.all(Array.from({ length: 16 }, worker));
    const files = {}; let skipped = 0; res.forEach((r, k) => { if (r === "skip") skipped++; else if (r) files[jobs[k]] = r; });
    return { files, skipped };
  }

  // ------------------------------------------------------------------ the server
  _url(op, params = {}) {
    const c = this.config(); if (!c || !c.url) throw new SyncError("Sync is not set up yet", "config");
    const u = new URL("sync.php", c.url.endsWith("/") ? c.url : c.url + "/"); if (op !== "campaigns" || c.campaign) u.searchParams.set("w", c.campaign || ""); u.searchParams.set("op", op);
    for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v)); return u;
  }
  async _rq(op, params = {}, { method = "GET", body = null, raw = false, timeout = 120000 } = {}) {
    const c = this.config(); const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
    let res; try { res = await this.fetch(this._url(op, params), { method, body, headers: { "X-Kodex-Key": c.key, ...(body ? { "Content-Type": "application/octet-stream" } : {}) }, signal: ctl.signal }); }
    catch (e) { clearTimeout(t); throw new SyncError(e && e.name === "AbortError" ? "The server did not answer in time" : "Cannot reach the server (" + (e && e.cause && e.cause.code || e.message) + ")", "offline"); }
    clearTimeout(t);
    if (!res.ok) {
      const text = await res.text().catch(() => ""); let j = null; try { j = JSON.parse(text); } catch (e) { /* a web page, not our JSON */ }
      const snippet = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
      if (j && j.error) {
        let msg = j.error;
        if (res.status === 401 && j.received === 0) msg = "The server did not receive the key at all – the web host may be removing the custom header (HTTP 401)";
        else if (res.status === 401 && j.received != null && j.received !== j.expected) msg = `The key differs in length (the server's key has ${j.expected} characters, this computer sent ${j.received}) – check kodex-config.php for stray characters or a different key`;
        throw new SyncError(msg, res.status === 401 ? "key" : res.status === 409 ? "conflict" : res.status === 403 && /sync_key/.test(j.error) ? "disabled" : "server");
      }
      throw new SyncError(`The address answered HTTP ${res.status} but not like Kodex sync${snippet ? ': “' + snippet + '”' : ""}. Is sync.php uploaded into the kodex folder, and does the address end with /kodex/?`, "server");
    }
    if (raw) return res;
    const rtext = await res.text(); try { return JSON.parse(rtext); } catch (e) { throw new SyncError("The address did not answer like Kodex sync (it sent a web page – maybe a login or redirect): " + rtext.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 100), "server"); }
  }
  /** The campaigns on the server: [{ dir, name }] (needs no campaign chosen yet). */
  async campaigns() { const j = await this._rq("campaigns", {}, { timeout: 20000 }); return Object.entries(j.campaigns || {}).map(([dir, name]) => ({ dir, name })); }
  async ping() { return this._rq("ping", {}, { timeout: 20000 }); }
  async remoteManifest() { const j = await this._rq("manifest", {}, { timeout: 180000 }); const files = {}; for (const [p, v] of Object.entries(j.files || {})) if (!DERIVED.includes(p)) files[p] = v; return { files, rev: j.rev }; }

  // ------------------------------------------------------------------ planning
  /** Compare local, server and last-synced state. Returns { actions, counts, bytes, skipped, inSync } without changing anything. */
  async plan() {
    const local = await this.scanLocalAsync(); const remote = await this.remoteManifest(); const base = this.state().files;
    const actions = []; const paths = new Set([...Object.keys(local.files), ...Object.keys(remote.files), ...Object.keys(base)]);
    for (const p of [...paths].sort()) {
      if (DERIVED.includes(p)) continue;
      const L = local.files[p] ? local.files[p].h : null, R = remote.files[p] ? remote.files[p].h : null, B = base[p] ? base[p].h : null; const z = 0;
      if (L === R) continue; // same on both sides (the base is refreshed after the run)
      const a = (kind, extra = {}) => actions.push({ path: p, kind, z: kind === "push" ? (local.files[p] || {}).z || 0 : (remote.files[p] || {}).z || 0, ...extra });
      if (isAsset(p)) { if (L && !R) a("push"); else if (R && !L) a("pull"); continue; } // pictures: only copied
      if (B == null) { if (L && !R) a("push"); else if (R && !L) a("pull"); else a("merge", { noBase: true }); continue; }
      if (L === B) { if (R == null) a("delete-local"); else a("pull"); continue; }
      if (R === B) { if (L == null) a("delete-remote", { ifHash: R }); else a("push", { ifHash: R }); continue; }
      if (L == null) a("pull", { restored: true }); else if (R == null) a("push", { ifHash: null, recreated: true }); else a("merge");
    }
    const counts = {}; const bytes = { up: 0, down: 0 }; let inSync = true;
    for (const x of actions) { counts[x.kind] = (counts[x.kind] || 0) + 1; inSync = false; if (x.kind === "push") bytes.up += x.z; if (x.kind === "pull") bytes.down += x.z; }
    const assets = { up: actions.filter((x) => x.kind === "push" && isAsset(x.path)).length, down: actions.filter((x) => x.kind === "pull" && isAsset(x.path)).length };
    return { actions, counts, bytes, assets, skipped: local.skipped, inSync, rev: remote.rev, local: local.files, remote: remote.files };
  }
  /** A short summary for the status line: what changed here, what changed on the server. */
  async status() {
    const p = await this.plan(); let here = 0, there = 0, both = 0;
    for (const x of p.actions) { if (x.kind === "push" || x.kind === "delete-remote") here++; else if (x.kind === "pull" || x.kind === "delete-local") there++; else both++; }
    return { inSync: p.inSync, here, there, both, counts: p.counts, bytes: p.bytes, assets: p.assets, skipped: p.skipped, lastSync: this.state().lastSync };
  }


  // ------------------------------------------------------------------ previews: what exactly changed
  /** Every change that a sync would make, with a readable name: [{ path, kind, group: "here"|"there"|"both"|"pictures", title, label, type, icon, size }]. */
  async changes() {
    const pl = await this.plan(); const out = []; const need = [];
    const FILE = { "codex.json": "Settings & tags", "names.json": "NPC names", "ideas.json": "Ideas", "timelines.json": "Timelines", "dcchecks.json": "DC checks", "lore.json": "Culture lore", "todos.json": "To-do lists" };
    for (const x of pl.actions) {
      const p = x.path; const pic = isAsset(p); const group = pic ? "pictures" : x.kind === "push" || x.kind === "delete-remote" ? "here" : x.kind === "pull" || x.kind === "delete-local" ? "there" : "both";
      const it = { path: p, kind: x.kind, group, title: pic ? p.replace(/^assets\/[0-9a-f]+-/, "") : FILE[p] || null, label: FILE[p] || (/^synced\//.test(p) ? "Synced block" : /^trash\//.test(p) ? "Trash" : pic ? "Picture" : "Page"), size: x.z || 0, restored: !!x.restored, recreated: !!x.recreated };
      if (!pic && !FILE[p]) { const meta = this._metaOf(p, x.kind); if (meta) Object.assign(it, meta); else need.push(it); }
      out.push(it);
    }
    // pages that only exist on the server: read their names from there (a few at a time)
    const todo = need.slice(0, 80); let i = 0;
    const worker = async () => { while (i < todo.length) { const it = todo[i++]; try { const j = JSON.parse((await this._pull_tmp(it.path)).toString("utf8")); Object.assign(it, this._pick(j)); } catch (e) { /* keep path */ } } };
    await Promise.all([worker(), worker(), worker(), worker()]);
    for (const it of out) if (!it.title) it.title = it.path.replace(/^.*\//, "").replace(/\.json$/, "");
    const rank = { here: 0, there: 1, both: 2, pictures: 3 }; out.sort((a, b) => rank[a.group] - rank[b.group] || String(a.title).localeCompare(String(b.title)));
    return { items: out, rev: pl.rev, skipped: pl.skipped };
  }
  _pick(j) { return j && typeof j === "object" ? { title: j.title || j.name || null, type: j.type || null, icon: j.icon || null } : {}; }
  _readJson(p) { try { return JSON.parse(fs.readFileSync(this._abs(p), "utf8")); } catch (e) { return null; } }
  _baseJson(p) { try { const t = this._base(p); return t == null ? null : JSON.parse(t); } catch (e) { return null; } }
  _metaOf(p, kind) { const j = kind === "pull" ? null : kind === "delete-remote" ? this._baseJson(p) : this._readJson(p) || this._baseJson(p); const m = j ? this._pick(j) : null; return m && m.title ? m : null; }
  async _remoteJson(p) { try { return JSON.parse((await this._pull_tmp(p)).toString("utf8")); } catch (e) { return null; } }
  _delta(p, a, b, side, label) {
    const page = /^(pages|synced|trash)\//.test(p);
    if (page) { const d = DD.diffPages(a, b); return { side, label, fields: d.fields, hunks: d.hunks, tooLarge: !!d.tooLarge, same: !d.fields.length && !d.hunks.length && !d.tooLarge }; }
    const entries = DD.diffJson(a, b); return { side, label, entries, same: !entries.length };
  }
  /** The details of one change: { path, title, kind, parts: [{ side: "here"|"server", label, fields, hunks | entries }], conflicts? }. Changes nothing. */
  async diff(p, kind) {
    if (!/^[\w./-]+$/.test(p) || p.includes("..")) throw new SyncError("bad path", "bad");
    const pl = await this.plan(); const x = pl.actions.find((a) => a.path === p); if (!x) return { path: p, kind: "none", parts: [], title: p, note: "Nothing to do for this any more." };
    kind = x.kind; const res = { path: p, kind, parts: [], title: p };
    if (isAsset(p)) { res.title = p.replace(/^assets\/[0-9a-f]+-/, ""); res.size = x.z; return res; }
    const loc = this._readJson(p), base = this._baseJson(p);
    const titleOf = (j) => (j && (j.title || j.name)) || null;
    if (kind === "push") { res.title = titleOf(loc) || p; if (x.recreated) res.note = "The server copy was deleted – it will be put back."; const was = base || (pl.remote[p] ? await this._remoteJson(p) : null); res.parts.push(this._delta(p, was, loc, "here", base ? "Changed here since the last sync" : was ? "Differs from the server" : "New here")); }
    else if (kind === "pull") { const rem = await this._remoteJson(p); res.title = titleOf(rem) || p; if (x.restored) res.note = "You deleted this here, but it changed on the server – it will come back."; const was = base || loc; res.parts.push(this._delta(p, was, rem, "server", base ? "Changed on the server since the last sync" : loc ? "Differs from here" : "New on the server")); }
    else if (kind === "delete-remote") { res.title = titleOf(base) || p; res.note = "Deleted here – it will also be deleted on the server (a backup stays there)."; }
    else if (kind === "delete-local") { res.title = titleOf(loc) || p; res.note = "Deleted on the server – it will also be deleted here."; }
    else { // both changed
      const rem = await this._remoteJson(p); res.title = titleOf(loc) || titleOf(rem) || p;
      if (base) { res.parts.push(this._delta(p, base, loc, "here", "Changed here")); res.parts.push(this._delta(p, base, rem, "server", "Changed on the server")); const r = merge3(base, loc, rem, {}); res.conflicts = r.conflicts || []; res.note = res.conflicts.length ? "Both sides changed the same spot – the newer version wins there; both old versions stay as backups." : "The changes do not overlap – they will be combined."; }
      else { res.parts.push(this._delta(p, rem, loc, "here", "Differs from the server (here = +)")); res.note = "No common starting point – the newer version is kept, the other one stays as a backup."; }
    }
    return res;
  }

  // ------------------------------------------------------------------ doing it
  _progress(done, total, label) { if (this.onProgress) this.onProgress({ done, total, label }); }
  async _push(p, ifHash) {
    const f = this._abs(p); const total = fs.statSync(f).size; const fd = fs.openSync(f, "r");
    try {
      const sha = isAsset(p) ? null : sha1(fs.readFileSync(f)); let off = 0; let res = null;
      do {
        const len = Math.min(CHUNK, total - off); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, off);
        res = await this._rq("put", { path: p, offset: off, total, sha1: sha, ...(off === 0 && ifHash !== undefined ? { if: ifHash === null ? "none" : ifHash } : {}) }, { method: "POST", body: buf, timeout: 300000 });
        off += len;
      } while (off < total);
      if (total === 0) res = await this._rq("put", { path: p, offset: 0, total: 0, sha1: sha, ...(ifHash !== undefined ? { if: ifHash === null ? "none" : ifHash } : {}) }, { method: "POST", body: Buffer.alloc(0) });
      return res && res.h;
    } finally { fs.closeSync(fd); }
  }
  async _pull(p, expectedSize) {
    const res = await this._rq("get", { path: p }, { raw: true, timeout: 600000 }); const f = this._abs(p); fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + "." + process.pid + ".tmp"; const buf = Buffer.from(await res.arrayBuffer());
    if (expectedSize != null && buf.length !== expectedSize) throw new SyncError("Download of " + p + " was incomplete", "server");
    fs.writeFileSync(tmp, buf); fs.renameSync(tmp, f); return buf;
  }
  _backup(rel, text, ts) { const m = /^pages\/([0-9a-zA-Z-]+)\.json$/.exec(rel); if (!m) return; const d = path.join(this.dir, "backups", m[1]); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, ts + ".json"), text); }
  async _merge(x, remoteH) {
    const p = x.path; const localText = fs.readFileSync(this._abs(p), "utf8"); const remoteBuf = await this._pull_tmp(p); const remoteText = remoteBuf.toString("utf8");
    let local, remote; try { local = JSON.parse(localText); remote = JSON.parse(remoteText); } catch (e) { throw new SyncError("A file is damaged and cannot be merged: " + p, "server"); }
    const baseText = this._base(p); const now = Date.now(); const out = { path: p, title: (local && local.title) || (remote && remote.title) || p, conflicts: [] };
    const newer = remote && local && String(remote.updatedAt || "") > String(local.updatedAt || "");
    let merged;
    if (baseText == null && /^(pages|synced|trash)\//.test(p)) { merged = newer ? remote : local; out.noBase = true; if (!isEqualJson(local, remote)) out.conflicts.push("whole page (no common version to merge from)"); }
    else { const r = merge3(baseText == null ? {} : JSON.parse(baseText), local, remote, { prefer: newer ? "b" : "a" }); merged = r.value; out.conflicts = r.conflicts; }
    const text = p === "codex.json" ? JSON.stringify(merged, null, 2) : JSON.stringify(merged);
    // both old versions stay recoverable
    if (out.conflicts.length) { this._backup(p, localText, now); this._backup(p, remoteText, now + 1); }
    fs.writeFileSync(this._abs(p) + ".tmp", text); fs.renameSync(this._abs(p) + ".tmp", this._abs(p));
    await this._push(p, remoteH);
    return out;
  }
  async _pull_tmp(p) { const res = await this._rq("get", { path: p }, { raw: true }); return Buffer.from(await res.arrayBuffer()); }

  /**
   * Do what plan() found. `ws` (optional) = the open Workspace: its caches are dropped afterwards and its index rebuilt.
   * Returns { pushed, pulled, merged: [{path,title,conflicts}], deleted, errors: [...] }.
   */
  /**
   * What a "discard" does with one planned action. choices[path]: "discard" (drop the change on the side it happened: my edit when it was made here,
   * the server's edit when it was made there) or, for a page changed on both sides, "mine" / "server" (keep that whole version instead of merging).
   * The result is an ordinary action that makes both sides equal again; `keep` = a side that is overwritten and should be saved first.
   */
  _discard(x, choice, pl) {
    const L = pl.local[x.path], R = pl.remote[x.path]; const rh = R ? R.h : null;
    const mk = (kind, extra = {}) => ({ path: x.path, kind, z: kind === "pull" ? (R || {}).z || 0 : (L || {}).z || 0, discarded: true, ...extra });
    if (isAsset(x.path)) return x; // pictures are only ever copied
    if (x.kind === "merge") return choice === "mine" ? mk("push", { ifHash: rh, keepRemote: true }) : choice === "server" ? mk("pull", { keepLocal: true }) : x;
    if (choice !== "discard") return x;
    if (x.kind === "push") return R ? mk("pull", { keepLocal: true }) : mk("delete-local", { keepLocal: true });
    if (x.kind === "delete-remote") return mk("pull");
    if (x.kind === "pull") return L ? mk("push", { ifHash: rh, keepRemote: !!R }) : mk("delete-remote", { ifHash: rh, keepRemote: true });
    if (x.kind === "delete-local") return mk("push", { ifHash: null });
    return x;
  }
  /** Before something is overwritten or deleted on purpose: the old content is kept (page history for pages, .sync/discarded/<time>/… for all). */
  async _keepCopy(x, stamp) {
    const save = (buf) => { const f = path.join(this.sd, "discarded", String(stamp), ...x.path.split("/")); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); this._backup(x.path, buf.toString("utf8"), stamp + (x.keepRemote ? 1 : 0)); };
    if (x.keepLocal) { try { save(fs.readFileSync(this._abs(x.path))); } catch (e) { /* nothing here */ } }
    if (x.keepRemote) { try { save(await this._pull_tmp(x.path)); } catch (e) { /* gone already */ } }
  }
  async run({ ws = null, choices = {} } = {}) {
    const pl = await this.plan(); const remoteH = (p) => (pl.remote[p] ? pl.remote[p].h : null);
    const res = { pushed: 0, pulled: 0, merged: [], deleted: 0, errors: [], assetsUp: 0, assetsDown: 0, discarded: 0 };
    if (!pl.actions.length && this.state().lastSync) { return { ...res, nothing: true }; }
    pl.actions = pl.actions.map((x) => (choices && choices[x.path] ? this._discard(x, choices[x.path], pl) : x));
    const stamp = Date.now();
    await this._rq("begin");
    const order = (x) => (isAsset(x.path) ? 0 : x.kind === "pull" ? 1 : x.kind === "merge" ? 2 : x.kind === "push" ? 3 : 4);
    const todo = [...pl.actions].sort((a, b) => order(a) - order(b)); let n = 0; const total = todo.length; const changedText = new Set();
    const finalRemote = {}; // path → hash on the server after this run (null = gone)
    for (const x of todo) {
      this._progress(n++, total, (x.kind === "pull" ? "Downloading " : x.kind === "push" ? "Uploading " : x.kind === "merge" ? "Merging " : "Cleaning up ") + x.path.replace(/^pages\//, "").slice(0, 40));
      try {
        if (x.discarded) { await this._keepCopy(x, stamp); res.discarded++; }
        if (x.kind === "pull") { const buf = await this._pull(x.path, x.z); res.pulled++; if (isAsset(x.path)) res.assetsDown++; else { changedText.add(x.path); finalRemote[x.path] = sha1(buf); } if (isAsset(x.path)) finalRemote[x.path] = "s" + buf.length; if (x.restored) { const id = /^pages\/(.+)\.json$/.exec(x.path); if (id) { try { fs.unlinkSync(this._abs("trash/" + id[1] + ".json")); } catch (e) { /* none */ } } } }
        else if (x.kind === "push") { const h = await this._push(x.path, x.ifHash === undefined ? (remoteH(x.path) == null ? null : undefined) : x.ifHash); res.pushed++; if (isAsset(x.path)) res.assetsUp++; else changedText.add(x.path); finalRemote[x.path] = h || (isAsset(x.path) ? "s" + fs.statSync(this._abs(x.path)).size : sha1(fs.readFileSync(this._abs(x.path)))); }
        else if (x.kind === "merge") { const m = await this._merge(x, remoteH(x.path)); res.merged.push(m); changedText.add(x.path); finalRemote[x.path] = sha1(fs.readFileSync(this._abs(x.path))); }
        else if (x.kind === "delete-remote") { await this._rq("delete", { path: x.path, if: x.ifHash }, { method: "POST" }); res.deleted++; finalRemote[x.path] = null; changedText.add(x.path); }
        else if (x.kind === "delete-local") { try { fs.unlinkSync(this._abs(x.path)); } catch (e) { /* gone */ } res.deleted++; finalRemote[x.path] = null; changedText.add(x.path); }
      } catch (e) { res.errors.push({ path: x.path, error: e.message, code: e.code }); if (e.code === "offline" || e.code === "key" || e.code === "disabled") break; }
    }
    // the index is derived: drop the caches, rebuild, and give the server the fresh one
    if (changedText.size) {
      if (ws && ws.reloadFromDisk) ws.reloadFromDisk(); else for (const d of DERIVED) { try { fs.unlinkSync(this._abs(d)); } catch (e) { /* none */ } }
      if (ws && ws.flushIndex) { try { ws.flushIndex(); } catch (e) { /* rebuilt lazily */ } }
      for (const d of DERIVED) { try { if (fs.existsSync(this._abs(d))) await this._push(d); } catch (e) { res.errors.push({ path: d, error: e.message }); } }
    }
    try { await this._rq("done"); } catch (e) { /* the revision bump is a courtesy */ }
    // new base = what both sides now agree on
    const st = this.state(); const files = { ...st.files }; const local = (await this.scanLocalAsync()).files; const failed = new Set(res.errors.map((e) => e.path));
    for (const p of new Set([...Object.keys(pl.local), ...Object.keys(pl.remote), ...Object.keys(files)])) {
      if (failed.has(p) || DERIVED.includes(p)) continue;
      const L = local[p] ? local[p].h : null; const R = p in finalRemote ? finalRemote[p] : (pl.remote[p] ? pl.remote[p].h : null);
      if (L === R) { if (L == null) delete files[p]; else { files[p] = { h: L }; if (!isAsset(p) && (changedText.has(p) || !fs.existsSync(this._basePath(p)))) this._saveBase(p, fs.readFileSync(this._abs(p))); } if (L == null) { try { fs.unlinkSync(this._basePath(p)); } catch (e) { /* none */ } } }
    }
    this._saveState({ files, lastSync: new Date().toISOString(), server: (this.config() || {}).url });
    this._progress(total, total, "Done");
    return res;
  }
}
function isEqualJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/** A key for kodex-config.php: 32 random characters. */
function generateKey() { return crypto.randomBytes(24).toString("base64url"); }

module.exports = { Sync, SyncError, generateKey, ROOT_FILES, DIRS };
