/**
 * Online mode: an in-memory "file system" for the Kodex engine running in the browser.
 * The whole workspace (except pictures and backups, which are only listed) is loaded once from the server; every write
 * lands in memory at once and is sent to the PHP store a moment later (in order, retried when the connection drops).
 * Only the calls store.js / server.js really use are implemented.
 */
const path = require("path");
const ROOT = "/ws";
const files = new Map(); // abs path -> { t: "text", v: string } | { t: "bin", v: Uint8Array } | { t: "stub", size }
const dirs = new Set([ROOT]);
let cfg = { api: "api.php", csrf: "" }; let rev = 0, locked = false, single = false;
const queue = []; let timer = null, flushing = false, lastError = "", retryTimer = null, savedOnce = false;

const enoent = (p) => Object.assign(new Error("ENOENT: no such file or directory, " + p), { code: "ENOENT" });
const norm = (p) => path.resolve(String(p));
const inside = (a) => a === ROOT || a.startsWith(ROOT + "/");
const guard = (a) => { if (!inside(a)) throw Object.assign(new Error("EACCES: not available online (outside the workspace): " + a), { code: "EACCES" }); return a; };
const rel = (abs) => abs.slice(ROOT.length + 1);
const addDirs = (abs) => { for (let d = path.dirname(abs); d.length >= ROOT.length && !dirs.has(d); d = path.dirname(d)) dirs.add(d); };
const isDir = (abs) => { if (dirs.has(abs)) return true; const pre = abs + "/"; for (const k of files.keys()) if (k.startsWith(pre)) return true; return false; };

// ---- sync indicator -------------------------------------------------------------------------------------------------
function status() { return { pending: queue.length + (flushing ? 1 : 0), error: lastError, saved: savedOnce }; }
function notify() { try { window.dispatchEvent(new CustomEvent("kodex-sync", { detail: status() })); } catch (e) { /* no window */ } }
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };

function enqueue(op) {
  // a temp file that is renamed straight away (atomic writes) becomes one write of the final file
  if (op.o === "r") { const i = queue.findIndex((q) => q.o === "w" && q.p === op.p); if (i >= 0 && !flushingHas(queue[i])) { const w = queue.splice(i, 1)[0]; w.p = op.to; drop(op.to); queue.push(w); schedule(); return; } }
  if (op.o === "w" || op.o === "d") drop(op.p, true);
  queue.push(op); schedule();
}
let inFlight = [];
const flushingHas = (op) => inFlight.includes(op);
// an older, not yet sent write of the same file is replaced by the newer one
function drop(p, keepOrderForDelete) { for (let i = queue.length - 1; i >= 0; i--) if (queue[i].o === "w" && queue[i].p === p && !flushingHas(queue[i])) queue.splice(i, 1); }
function schedule() { if (locked) return notify(); clearTimeout(timer); timer = setTimeout(flush, 350); notify(); }
async function post(ops) {
  const r = await fetch(cfg.api + "?op=batch&w=" + encodeURIComponent(cfg.ws || ""), { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Kodex-Csrf": cfg.csrf }, body: JSON.stringify({ ops, rev }) });
  if (r.status === 409) { locked = true; throw Object.assign(new Error("This workspace was changed in another tab or device – reload the page to continue (your last edits here are not saved)."), { fatal: true }); }
  if (r.status === 400) { const m = (await r.json().catch(() => ({}))).error || "rejected"; throw Object.assign(new Error("The server rejected a change (" + m + ")"), { rejected: true }); }
  if (r.status === 401) throw Object.assign(new Error("Your login has expired – log in again in another tab, then this retries."), { auth: true });
  if (!r.ok) throw new Error("Server said " + r.status + (await r.text().catch(() => "")).slice(0, 120));
  const j = await r.json().catch(() => ({})); if (j.rev != null) rev = j.rev;
}
async function flush() {
  if (flushing) return; flushing = true; notify();
  try {
    while (queue.length) {
      const batch = []; let size = 0;
      while (queue.length && size < 1.5e6 && !(single && batch.length)) { const op = queue[0]; const n = (op.t || op.b || "").length; if (batch.length && n > 1e6) break; batch.push(queue.shift()); size += n; }
      inFlight = batch;
      try { await post(batch); } catch (e) { inFlight = []; if (e.rejected) { if (batch.length > 1) { queue.unshift(...batch); single = true; continue; } lastError = e.message + " – that change was skipped"; continue; } queue.unshift(...batch); throw e; }
      inFlight = [];
    }
    single = false; if (!lastError || !/skipped$/.test(lastError)) lastError = ""; savedOnce = true;
  } catch (e) {
    lastError = String(e && e.message || e); clearTimeout(retryTimer); if (!e.fatal) retryTimer = setTimeout(flush, 5000);
  }
  flushing = false; notify();
}
function pull(abs) {
  const x = new XMLHttpRequest(); x.open("GET", cfg.api + "?w=" + encodeURIComponent(cfg.ws || "") + "&op=read&path=" + encodeURIComponent(rel(abs)), false); x.send(null); // rare (backups): synchronous on purpose, store.js is synchronous
  if (x.status !== 200) throw enoent(abs);
  const j = JSON.parse(x.responseText); return j.b64 != null ? { t: "bin", v: unb64(j.b64) } : { t: "text", v: j.text };
}
function entry(abs) { let e = files.get(abs); if (!e) return null; if (e.t === "stub") { e = pull(abs); files.set(abs, e); } return e; }
const toBytes = (data) => (typeof data === "string" ? null : data instanceof Uint8Array ? data : new Uint8Array(data));

const fs = {
  __load(snapshot, config) {
    cfg = { ...cfg, ...config }; rev = snapshot.rev || 0;
    for (const [p, text] of Object.entries(snapshot.files || {})) { const abs = ROOT + "/" + p; files.set(abs, { t: "text", v: text }); addDirs(abs); }
    for (const [p, size] of Object.entries(snapshot.stubs || {})) { const abs = ROOT + "/" + p; files.set(abs, { t: "stub", size }); addDirs(abs); }
  },
  __status: status, __flush: flush,
  existsSync(p) { const a = norm(p); return files.has(a) || isDir(a); },
  readFileSync(p, enc) {
    const a = norm(p); const e = entry(a); if (!e) throw enoent(p);
    if (e.t === "text") return enc ? e.v : Buffer.from(e.v, "utf8");
    return enc ? new TextDecoder().decode(e.v) : Buffer.from(e.v);
  },
  writeFileSync(p, data) {
    const a = guard(norm(p)); addDirs(a);
    const u8 = toBytes(data);
    if (u8 === null) { files.set(a, { t: "text", v: data }); enqueue({ o: "w", p: rel(a), t: data }); }
    else { files.set(a, { t: "bin", v: u8 }); enqueue({ o: "w", p: rel(a), b: b64(u8) }); }
  },
  appendFileSync(p, data) { const cur = files.has(norm(p)) ? fs.readFileSync(p, "utf8") : ""; fs.writeFileSync(p, cur + data); },
  mkdirSync(p) { const a = guard(norm(p)); dirs.add(a); addDirs(a); },
  readdirSync(p, opts) {
    const a = norm(p); if (!isDir(a)) throw enoent(p);
    const pre = a + "/"; const names = new Map();
    for (const k of files.keys()) if (k.startsWith(pre)) { const rest = k.slice(pre.length); const i = rest.indexOf("/"); names.set(i < 0 ? rest : rest.slice(0, i), i >= 0); }
    for (const d of dirs) if (d.startsWith(pre)) { const rest = d.slice(pre.length); const i = rest.indexOf("/"); names.set(i < 0 ? rest : rest.slice(0, i), true); }
    const list = [...names.keys()].sort();
    return opts && opts.withFileTypes ? list.map((name) => ({ name, isDirectory: () => names.get(name), isFile: () => !names.get(name) })) : list;
  },
  statSync(p) {
    const a = norm(p); const e = files.get(a);
    if (e) { const size = e.t === "stub" ? e.size : e.t === "text" ? e.v.length : e.v.length; return { isFile: () => true, isDirectory: () => false, size, mtimeMs: Date.now() }; }
    if (isDir(a)) return { isFile: () => false, isDirectory: () => true, size: 0, mtimeMs: Date.now() };
    throw enoent(p);
  },
  stat(p, cb) { try { cb(null, fs.statSync(p)); } catch (e) { cb(e); } },
  unlinkSync(p) { const a = guard(norm(p)); if (!files.has(a)) throw enoent(p); files.delete(a); enqueue({ o: "d", p: rel(a) }); },
  rmSync(p, o) { const a = norm(p); const pre = a + "/"; let any = files.delete(a); for (const k of [...files.keys()]) if (k.startsWith(pre)) { files.delete(k); any = true; } for (const d of [...dirs]) if (d === a || d.startsWith(pre)) dirs.delete(d); if (any) enqueue({ o: "d", p: rel(a) }); else if (!(o && o.force)) throw enoent(p); },
  renameSync(from, to) {
    const a = guard(norm(from)), b = guard(norm(to)); const e = files.get(a); if (!e) throw enoent(from);
    files.delete(a); files.set(b, e); addDirs(b); enqueue({ o: "r", p: rel(a), to: rel(b) });
  },
  copyFileSync(from, to) { const e = entry(norm(from)); if (!e) throw enoent(from); const b = guard(norm(to)); addDirs(b); files.set(b, e); enqueue(e.t === "text" ? { o: "w", p: rel(b), t: e.v } : { o: "w", p: rel(b), b: b64(e.v) }); },
  createReadStream() { throw new Error("not available online"); },
};
module.exports = fs;
