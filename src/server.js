/**
 * Local server for the Kodex UI. The Electron app starts it on 127.0.0.1 and opens a window on it;
 * the same file runs standalone for browser testing (scripts/devserver.js). The renderer only ever talks
 * to this HTTP API, which is also the seed of a later hosted/synced version.
 *
 * Safety: binds to 127.0.0.1, checks the Host header (DNS rebinding) and requires a random token that
 * is handed over once as a cookie. Other web pages in the user's browser cannot read the workspace.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { refsOf, expandSynced } = require("./synced");
const { presentHere, locationTags } = require("./places");
const AM = require("./atlasMap");
const { mergeRoles, detectSections } = require("./editor/roles");
const { Workspace } = require("./store");
const { docText } = require("./docText");
const { findStatBlocks, toKurator } = require("./statblock");
const { convertStatsDoc } = require("./statText");
const CN = require("./concepts");
const EXP = require("./export");
const NL = require("./nameList");
const KI = require("./kuratorImport");
const PB = require("./pageBlocks");
const { mdToBlocks } = require("./mdDoc");
const LIVE = require("./live");
const WSM = require("./workspaces");
const APP_VERSION = (() => { try { return require("../package.json").version; } catch (e) { return null; } })();

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".pdf": "application/pdf" };

const fold = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function createServer({ workspaceDir, rendererDir, token = crypto.randomBytes(16).toString("hex"), live = false, endpointsDir = undefined, onAttention = null, workspaceHost = null }) {
  const ws = new Workspace(workspaceDir).init();
  let current = null; // id of the page open in the main window (for the quick-capture window)
  let backlinks = null; // target id -> [source ids], built lazily
  const invalidate = () => { backlinks = null; };
  let syncRun = null, syncLast = null; const syncOf = () => { const SYM = require("./sync"); return new SYM.Sync(ws.dir); };
  const buildBacklinks = () => {
    backlinks = new Map();
    for (const m of ws.listPages()) {
      let pg = ws.getPage(m.id); if (!pg) continue;
      if (refsOf(pg.doc).length) pg = { ...pg, doc: expandSynced(pg.doc, (sid) => ws.getSynced(sid)) }; // mentions inside synced blocks count for every page that shows them
      (function walk(n) {
        if (n.type === "pageMention" || n.type === "pageLink" || n.type === "pageCard") { const t = n.attrs.id; if (t && t !== m.id) { const a = backlinks.get(t) || new Set(); a.add(m.id); backlinks.set(t, a); } }
        for (const c of n.content || []) walk(c);
      })(pg.doc);
    }
  };

  // the workspace as the export module wants it
  const exportSource = () => ({ name: ws.settings().name || path.basename(ws.dir), appVersion: APP_VERSION, ensureDialogKeys: (id) => ws.ensureDialogKeys(id), listPages: () => ws.listPages(), getPage: (id) => ws.getPage(id), settings: () => ws.settings(), timelineData: () => ws.timelineData(), getSynced: (id) => ws.getSynced(id), dcChecks: () => ws.dcChecks() });
  const kuratorCfg = () => { const k = ws.settings().kurator || {}; return { inbox: typeof k.inbox === "string" ? k.inbox.trim() : "", mode: k.mode === "zip" ? "zip" : "folder", openUrl: typeof k.openUrl === "string" ? k.openUrl.trim() : "", returnInbox: typeof k.returnInbox === "string" ? k.returnInbox.trim() : "" }; };
  // ---- Kurator -> Kodex imports waiting for review (file, inbox folder or live push) and "open this page" requests from Kurator
  const imports = new Map(); const opens = []; let liveApi = null; let watchTimer = null;
  // changes the live API made to pages (ids given out, blocks inserted): the open editors replay them (GET /api/live/events?since=N), so nothing they have typed is lost
  const events = []; let eventSeq = 0; const inserted = new Map(); const INSERT_TTL = 10 * 60 * 1000;
  function pushEvent(e) { events.push({ seq: ++eventSeq, at: Date.now(), ...e }); while (events.length > 200) events.shift(); if (onAttention && e.kind === "insert") { try { onAttention(); } catch (err) { /* no window */ } } }
  const applyEnv = () => ({ src: exportSource(), ws });
  function addPending(pkg, source) {
    const plan = KI.planImport(exportSource(), pkg); if (!plan.ok) throw Object.assign(new Error(plan.error), { status: 400 });
    const id = crypto.randomBytes(6).toString("hex"); imports.set(id, { id, source, receivedAt: new Date().toISOString(), status: "pending-review", pkg, context: plan.context || {}, counts: plan.counts, report: null });
    if (onAttention) { try { onAttention(); } catch (e) { /* no window */ } }
    return { importId: id, status: "pending-review", counts: plan.counts, message: "Waiting for review in Kodex", ids: {} };
  }
  const importInfo = (i) => ({ id: i.id, source: i.source, receivedAt: i.receivedAt, status: i.status, campaignName: (i.context || {}).campaignName || "", counts: i.counts, report: i.report });
  const pageOfOpen = (b) => { if (b && b.kodexId && ws.index().has(String(b.kodexId))) return String(b.kodexId); if (b && b.kuratorId) { const m = ws.listPages().find((x) => x.kuratorId === b.kuratorId); if (m) return m.id; } return null; };
  const liveHandlers = { onImport: async (pkg) => addPending(pkg, "push"), importStatus: (id) => { const i = imports.get(id); return i ? { importId: i.id, status: i.status, report: i.report, ids: Object.fromEntries(((i.report && i.report.entities) || []).filter((x) => x.kodexId).map((x) => [x.kuratorId, x.kodexId])) } : null; }, onOpen: (b) => { const id = pageOfOpen(b); if (!id) return false; const m = ws.index().get(id) || {}; opens.push({ id, newTab: !b || b.newTab !== false, section: b && b.section ? String(b.section) : "" }); if (onAttention) { try { onAttention(); } catch (e) { /* no window */ } } return { id, title: m.title || "", type: m.type || "page" }; },
    onLink: (b) => {
      const kid = String((b && b.kuratorId) || "").trim(), id = String((b && b.kodexId) || "").trim(); if (!kid || !id) throw Object.assign(new Error("kodexId and kuratorId are needed"), { status: 400 });
      const pg = ws.getPage(id); if (!pg) throw Object.assign(new Error("no such page"), { status: 404, extra: { found: false } });
      const other = ws.listPages().find((m) => m.kuratorId === kid && m.id !== id); if (other) throw Object.assign(new Error("that Kurator entity is already linked to another page"), { status: 409, extra: { kodexId: other.id, title: other.title } });
      const cur = pg.external && pg.external.kurator; if (cur && cur.id && cur.id !== kid) throw Object.assign(new Error("this page is linked to another Kurator entity"), { status: 409, extra: { kuratorId: cur.id } });
      if (cur && cur.id === kid) return { id, kuratorId: kid, changed: false };
      pg.external = { ...(pg.external || {}), kurator: { ...(cur || {}), id: kid, campaignId: (b && b.campaignId) || null, campaignName: (b && b.campaignName) || null, linkedAt: new Date().toISOString() } }; ws.savePage(pg); invalidate();
      return { id, kuratorId: kid, changed: true };
    },
    // "Push to Kodex" from Kurator: the blocks of a page (stable ids) and "put these blocks after block X"
    pageOutline: (pageId) => {
      const pg = ws.getPage(pageId); if (!pg) throw Object.assign(new Error("no such page"), { status: 404, extra: { found: false } });
      if (!pg.doc || !Array.isArray(pg.doc.content)) pg.doc = { type: "doc", content: [] };
      const o = PB.outline(pg.doc, { nameOf: (id) => { const m = ws.index().get(String(id)); return m ? m.title || "" : ""; } });
      if (o.assigned.length) { ws.savePage(pg); pushEvent({ kind: "bids", pageId, assigned: o.assigned }); } // ids are stored without touching updatedAt; an open editor gets them too
      return { found: true, pageId, title: pg.title || "", blocks: o.blocks, truncated: o.truncated };
    },
    pageInsert: (pageId, b) => {
      b = b || {}; const rid = typeof b.requestId === "string" ? b.requestId.slice(0, 80) : "";
      const after = b.after == null ? "end" : b.after; const md = typeof b.markdown === "string" ? b.markdown : "";
      if (typeof after !== "string" || !after.trim() || after.length > 80) throw Object.assign(new Error("\"after\" must be a block id, \"start\" or \"end\""), { status: 400 });
      if (!md.trim()) throw Object.assign(new Error("markdown is empty"), { status: 400 });
      const key = pageId + "|" + rid; const old = rid ? inserted.get(key) : null; if (old && Date.now() - old.at < INSERT_TTL) return old.result; // a retry of the same push: the first answer, nothing inserted twice
      const pg = ws.getPage(pageId); if (!pg) throw Object.assign(new Error("no such page"), { status: 404, extra: { found: false } });
      const blocks = mdToBlocks(md); if (!blocks.length) throw Object.assign(new Error("markdown is empty"), { status: 400 });
      if (!pg.doc || !Array.isArray(pg.doc.content)) pg.doc = { type: "doc", content: [] };
      const plan = PB.planInsert(pg.doc, after.trim(), blocks); // throws 409 when the block is gone: nothing was changed
      PB.applyOps(pg.doc, plan.ops); pg.updatedAt = new Date().toISOString(); ws.savePage(pg); invalidate();
      pushEvent({ kind: "insert", pageId, ops: plan.ops, assigned: plan.assigned, requestId: rid });
      const result = { ok: true, inserted: plan.count, firstBlockId: plan.first, lastBlockId: plan.last };
      if (rid) { inserted.set(key, { at: Date.now(), result }); for (const [k, v] of inserted) if (Date.now() - v.at > INSERT_TTL) inserted.delete(k); }
      return result;
    },
    listPages: (o) => ({ workspace: ws.settings().name || path.basename(ws.dir), ...require("./pageList").listPages(ws.listPages(), o) }) };
  // an optional folder Kurator writes its packages into: <name>.json (or <name>/export.json) + an empty <name>.json.ready / <name>.ready
  function scanInbox() {
    const dir = (ws.settings().kurator || {}).returnInbox; if (!dir || !fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".ready")) continue; const target = path.join(dir, f.slice(0, -6)); let file = target; try { if (fs.statSync(target).isDirectory()) file = path.join(target, "export.json"); } catch (e) { continue; }
      try { addPending(JSON.parse(fs.readFileSync(file, "utf8")), "inbox"); fs.renameSync(path.join(dir, f), path.join(dir, f + ".done")); } catch (e) { try { fs.renameSync(path.join(dir, f), path.join(dir, f + ".error")); } catch (e2) { /* leave it */ } }
    }
  }
  const liveInfo = async () => { const pg = await LIVE.ping("kurator", endpointsDir); return pg ? { running: true, app: "kurator", version: pg.version, context: pg.context || {} } : { running: false }; };
  function json(res, code, obj) { const b = JSON.stringify(obj); res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(b); }
  function body(req, limit = 64 * 1024 * 1024) {
    return new Promise((resolve, reject) => { const chunks = []; let n = 0; req.on("data", (c) => { n += c.length; if (n > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); }); req.on("end", () => resolve(Buffer.concat(chunks))); req.on("error", reject); });
  }
  function serveFile(res, file, req) {
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end("not found"); }
      const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
      if (range && (range[1] || range[2])) {
        const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2])); const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
        res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
      res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Accept-Ranges": "bytes", "Cache-Control": file.includes(path.sep + "assets" + path.sep) ? "max-age=31536000, immutable" : "no-cache" });
      fs.createReadStream(file).pipe(res);
    });
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      const host = (req.headers.host || "").split(":")[0];
      if (host !== "127.0.0.1" && host !== "localhost") { res.writeHead(403); return res.end("bad host"); }
      // first visit: ?token=... sets the cookie, then everything else needs it
      if (url.searchParams.get("token") === token) {
        const rest = new URLSearchParams(url.searchParams); rest.delete("token"); // other parameters (e.g. mode=todo of the capture window) survive the redirect
        res.writeHead(302, { "Set-Cookie": `codex=${token}; HttpOnly; SameSite=Strict; Path=/`, Location: url.pathname + (rest.toString() ? "?" + rest.toString() : "") }); return res.end();
      }
      if (!(req.headers.cookie || "").split(/;\s*/).includes("codex=" + token)) { res.writeHead(401); return res.end("unauthorized"); }

      const p = decodeURIComponent(url.pathname);
      if (p.startsWith("/assets/")) { const abs = ws.assetPath(p.slice(1)); return abs ? serveFile(res, abs, req) : (res.writeHead(404), res.end()); }

      if (p.startsWith("/api/")) {
        const route = p.slice(5);
        if (route === "workspace" && req.method === "GET") return json(res, 200, { name: ws.settings().name, settings: ws.settings(), pages: ws.listPages() });
        if (route === "settings" && req.method === "PUT") {
          const b = JSON.parse((await body(req)).toString());
          // { patch, remove }: change only those top-level keys of the current file (a stale window cannot undo other changes); a bare object replaces everything (old clients)
          if (b && typeof b === "object" && (b.patch || b.remove)) { const cur = { ...ws.settings(), ...(b.patch || {}) }; for (const k of b.remove || []) delete cur[k]; ws.saveSettings(cur); } else ws.saveSettings(b);
          return json(res, 200, { ok: true });
        }
        let m;
        if ((m = /^page\/([\w-]+)$/.exec(route))) {
          if (req.method === "GET") { const pg = ws.getPage(m[1]); return pg ? json(res, 200, pg) : json(res, 404, { error: "no such page" }); }
          if (req.method === "PUT") { const pg = JSON.parse((await body(req)).toString()); pg.id = m[1]; pg.updatedAt = new Date().toISOString(); ws.savePage(pg); invalidate(); return json(res, 200, ws.index().get(pg.id)); }
          if (req.method === "DELETE") { const r = ws.trashPage(m[1]); invalidate(); return json(res, 200, { ok: !!r, ids: r ? r.ids : [] }); }
          if (req.method === "PATCH") {
            // change header fields without touching the document (used by the Atlas drag & drop)
            const patch = JSON.parse((await body(req)).toString()); const pg = ws.getPage(m[1]); if (!pg) return json(res, 404, { error: "no such page" });
            for (const k of ["title", "type", "tags", "icon", "cover", "order", "placeParent", "placed", "relations", "props"]) if (k in patch) pg[k] = patch[k];
            if ("conceptCat" in patch) { if (typeof patch.conceptCat === "string" && patch.conceptCat) pg.conceptCat = patch.conceptCat.slice(0, 40); else delete pg.conceptCat; }
            // Atlas map: where the place is on its parent's canvas, and its own canvas (null removes)
            if ("map" in patch) { const v = AM.normMap(patch.map); if (v) pg.map = v; else delete pg.map; }
            if ("routes" in patch) { const v = AM.normRoutes(patch.routes); if (v.length) pg.routes = v; else delete pg.routes; }
            if ("space" in patch) { const v = AM.normSpace(patch.space); if (v) pg.space = v; else delete pg.space; }
            ws.savePage(pg); invalidate(); return json(res, 200, ws.index().get(pg.id));
          }
        }
        // sidebar drag & drop: move one or many pages under a parent, before a sibling
        if (route === "pages/move" && req.method === "POST") {
          const { ids, parentId, beforeId } = JSON.parse((await body(req)).toString() || "{}");
          const moved = Array.isArray(ids) ? ws.movePages(ids.map(String), parentId ? String(parentId) : null, beforeId ? String(beforeId) : null) : null;
          if (!moved) return json(res, 400, { error: "cannot move there" });
          invalidate(); return json(res, 200, { moved, pages: moved.map((id) => ws.index().get(id)) });
        }
        // the first stat block of a page in Kurator's format (npc.characterCard.statblock), for the Kurator export
        if ((m = /^page\/([\w-]+)\/kurator$/.exec(route)) && req.method === "GET") {
          const pg = ws.getPage(m[1]); const sb = pg && findStatBlocks(pg.doc)[0]; if (!sb) return json(res, 404, { error: "no stat block on this page" });
          return json(res, 200, { name: pg.title, characterCard: { statblock: toKurator(sb) } });
        }
        // Kurator export: preview (what would go in), download (json / zip) and "send" (drop it in the Kurator inbox folder)
        if (route === "export/plan" && req.method === "POST") {
          const b = JSON.parse((await body(req)).toString() || "{}");
          try { return json(res, 200, { ...EXP.planExport(exportSource(), String(b.id), b.options), kurator: kuratorCfg() }); } catch (e) { return json(res, 404, { error: e.message }); }
        }
        if ((route === "export" || route === "export/send") && req.method === "POST") {
          const b = JSON.parse((await body(req)).toString() || "{}"); let pkg;
          try { pkg = EXP.buildPackage(exportSource(), String(b.id), b.options); } catch (e) { return json(res, 404, { error: e.message }); }
          const readAsset = (rel) => { const abs = ws.assetPath(rel); return abs && fs.existsSync(abs) ? fs.readFileSync(abs) : null; };
          const base = EXP.fileBase(pkg);
          if (route === "export") {
            if (b.format === "zip") { const z = EXP.packageZip(pkg, readAsset); res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${base}.zip"`, "X-Missing-Assets": String(z.missing.length), "Cache-Control": "no-store" }); return res.end(z.buffer); }
            res.writeHead(200, { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${base}.json"`, "Cache-Control": "no-store" }); return res.end(JSON.stringify(pkg, null, 2));
          }
          const cfg = kuratorCfg(); const free = (name, ext) => { let n = 1, f; do { f = path.join(cfg.inbox, name + (n > 1 ? "-" + n : "") + ext); n++; } while (fs.existsSync(f)); return f; }; if (!cfg.inbox) return json(res, 400, { error: "No Kurator inbox folder is set (Settings › Kurator)." });
          try {
            fs.mkdirSync(cfg.inbox, { recursive: true }); let target, missing = [];
            // written under a temporary name and renamed, then an empty "<name>.ready" next to it: a watcher never reads half a package
            if (cfg.mode === "zip") { const z = EXP.packageZip(pkg, readAsset); missing = z.missing; target = free(base, ".zip"); fs.writeFileSync(target + ".part", z.buffer); fs.renameSync(target + ".part", target); }
            else {
              target = free(base, ""); const tmp = target + ".part"; fs.mkdirSync(tmp, { recursive: true }); fs.writeFileSync(path.join(tmp, "export.json"), JSON.stringify(pkg, null, 2));
              for (const { src: rel } of pkg.assets) { const buf = readAsset(rel); if (!buf) { missing.push(rel); continue; } const out = path.join(tmp, ...rel.split("/")); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, buf); }
              fs.renameSync(tmp, target);
            }
            fs.writeFileSync(target + ".ready", "");
            const open = cfg.openUrl ? cfg.openUrl.replace(/\{file\}/g, encodeURIComponent(path.join(target, cfg.mode === "zip" ? "" : "export.json"))) : null;
            return json(res, 200, { ok: true, path: target, mode: cfg.mode, entities: pkg.entities.length, assets: pkg.assets.length - missing.length, missing, warnings: pkg.warnings, open });
          } catch (e) { return json(res, 500, { error: "Could not write to the inbox: " + e.message }); }
        }
        // Kurator <-> Kodex: live link, push, packages waiting for review
        if (route === "kurator/live" && req.method === "GET") return json(res, 200, await liveInfo());
        if (route === "live/events" && req.method === "GET") { const since = Number(url.searchParams.get("since")); return json(res, 200, { seq: eventSeq, events: Number.isFinite(since) && url.searchParams.has("since") ? events.filter((e) => e.seq > since) : [] }); }
        if (route === "kurator/pending" && req.method === "GET") return json(res, 200, { pending: [...imports.values()].filter((i) => i.status === "pending-review").map(importInfo), opens: opens.splice(0) });
        if (route === "kurator/import" && req.method === "POST") { try { return json(res, 200, addPending(JSON.parse((await body(req)).toString()), "file")); } catch (e) { return json(res, e.status || 400, { error: e.status ? e.message : "That is not a readable package file." }); } }
        if ((m = /^kurator\/import\/([\w-]+)(?:\/(plan|apply))?$/.exec(route))) {
          const imp = imports.get(m[1]); if (!imp) return json(res, 404, { error: "no such import" });
          if (m[2] === "plan" && req.method === "GET") return json(res, 200, { ...importInfo(imp), plan: KI.planImport(exportSource(), imp.pkg) });
          if (m[2] === "apply" && req.method === "POST") {
            if (imp.status !== "pending-review") return json(res, 409, { error: "already " + imp.status });
            const b = JSON.parse((await body(req)).toString() || "{}"); const r = KI.applyImport(applyEnv(), imp.pkg, b.decisions || {}); if (!r.ok) return json(res, 400, { error: r.error });
            invalidate(); imp.status = "applied"; imp.report = { created: r.created, updated: r.updated, skipped: r.skipped, entities: r.entities.map((x) => ({ kuratorId: x.kuratorId, kodexId: x.kodexId, created: x.created, applied: x.applied, skipped: x.skipped, targets: x.targets })) }; imp.pkg = null; return json(res, 200, importInfo(imp));
          }
          if (!m[2] && req.method === "DELETE") { imp.status = "cancelled"; imp.pkg = null; return json(res, 200, importInfo(imp)); }
        }
        if (route === "export/push" && req.method === "POST") {
          const b = JSON.parse((await body(req)).toString() || "{}"); let pkg; try { pkg = EXP.buildPackage(exportSource(), String(b.id), b.options); } catch (e) { return json(res, 404, { error: e.message }); }
          const ep = LIVE.readEndpoint("kurator", endpointsDir); const alive = ep && await LIVE.ping("kurator", endpointsDir);
          if (!alive) return json(res, 409, { error: "Kurator is not running (or its live link is switched off).", fallback: true });
          pkg.assets = pkg.assets.map((a) => ({ ...a, path: ws.assetPath(a.src) || null })); const abs = new Map(pkg.assets.map((a) => [a.src, a.path])); for (const e of pkg.entities) if (e.image && abs.get(e.image.file)) e.image = { ...e.image, path: abs.get(e.image.file) };
          try { const r = await LIVE.request(ep, "POST", "/import", { body: pkg, auth: true, timeout: 20000 }); const okR = r.status >= 200 && r.status < 300; return json(res, okR ? 200 : 502, okR ? { ...r.json, campaign: (alive.context || {}).campaignName || "", entities: pkg.entities.length } : { error: (r.json && r.json.error) || "Kurator refused the package (" + r.status + ")" }); } catch (e) { return json(res, 502, { error: "Could not reach Kurator: " + e.message, fallback: true }); }
        }
        if (route === "kurator/push-status" && req.method === "POST") {
          const b = JSON.parse((await body(req)).toString() || "{}"); const ep = LIVE.readEndpoint("kurator", endpointsDir); if (!ep) return json(res, 409, { error: "Kurator is not running" });
          try { const r = await LIVE.request(ep, "GET", "/import/" + encodeURIComponent(String(b.importId)), { auth: true }); const rep = r.json && r.json.report; let linked = 0;
            const idMap = (r.json && r.json.ids) || (rep && rep.ids) || null; const list = idMap ? Object.entries(idMap).map(([kuratorId, kodexId]) => ({ kuratorId, kodexId })) : (rep && (rep.entities || rep.links)) || [];
            for (const x of list) { if (!x || !x.kodexId || !x.kuratorId) continue; const pg = ws.getPage(String(x.kodexId)); if (!pg) continue; pg.external = { ...(pg.external || {}), kurator: { ...((pg.external || {}).kurator || {}), id: x.kuratorId, importedAt: new Date().toISOString() } }; ws.savePage(pg); linked++; }
            if (linked) invalidate(); return json(res, 200, { status: r.json && r.json.status, linked }); } catch (e) { return json(res, 502, { error: e.message }); }
        }
        if (route === "kurator/open" && req.method === "POST") {
          const b = JSON.parse((await body(req)).toString() || "{}"); const pg = ws.getPage(String(b.id)); const k = pg && pg.external && pg.external.kurator; if (!k || !k.id) return json(res, 404, { error: "This page is not linked to Kurator yet." });
          const ep = LIVE.readEndpoint("kurator", endpointsDir); if (ep && await LIVE.ping("kurator", endpointsDir)) { try { const r = await LIVE.request(ep, "POST", "/open", { body: { kuratorId: k.id, kodexId: pg.id }, auth: true }); if (r.status === 200) return json(res, 200, { opened: "live" }); } catch (e) { /* fall through to the link */ } }
          return json(res, 200, { opened: "link", url: `astratera-kurator://open/${encodeURIComponent(k.campaignId || "")}/${encodeURIComponent(k.id)}` });
        }
        if ((m = /^page\/([\w-]+)\/trash-preview$/.exec(route)) && req.method === "GET") { const r = ws.trashPreview(m[1]); return r ? json(res, 200, r) : json(res, 404, { error: "no such page" }); }
        if (route === "trash" && req.method === "GET") return json(res, 200, ws.trashList());
        if ((m = /^trash\/([\w-]+)\/restore$/.exec(route)) && req.method === "POST") { const ids = ws.restorePage(m[1]); invalidate(); return ids ? json(res, 200, { ok: true, ids }) : json(res, 404, { error: "not in the trash" }); }
        if ((m = /^trash\/([\w-]+)$/.exec(route)) && req.method === "DELETE") return json(res, 200, { ok: true, removed: ws.purgeTrash(m[1]) });
        // synced (shared) blocks
        if (route === "synced" && req.method === "GET") return json(res, 200, ws.syncedList());
        if (route === "synced" && req.method === "POST") return json(res, 200, ws.createSynced(JSON.parse((await body(req)).toString() || "{}")));
        if ((m = /^synced\/([\w-]+)\/versions$/.exec(route)) && req.method === "GET") return json(res, 200, ws.syncedVersions(m[1]));
        if ((m = /^synced\/([\w-]+)\/restore$/.exec(route)) && req.method === "POST") { const b = ws.restoreSynced(m[1], JSON.parse((await body(req)).toString() || "{}").t); invalidate(); return b ? json(res, 200, { id: b.id, updatedAt: b.updatedAt }) : json(res, 404, { error: "no such version" }); }
        if ((m = /^synced\/([\w-]+)\/unsync-all$/.exec(route)) && req.method === "POST") { const r = ws.unsyncAll(m[1]); invalidate(); return r ? json(res, 200, r) : json(res, 404, { error: "no such block" }); }
        if ((m = /^synced\/([\w-]+)$/.exec(route))) {
          if (req.method === "GET") { const b = ws.getSynced(m[1]); return b ? json(res, 200, { ...b, refs: ws.syncedRefs(m[1]) }) : json(res, 404, { error: "no such block" }); }
          if (req.method === "PUT") { const b = ws.saveSynced(m[1], JSON.parse((await body(req)).toString() || "{}")); invalidate(); return b ? json(res, 200, { id: b.id, name: b.name, updatedAt: b.updatedAt }) : json(res, 404, { error: "no such block" }); }
          if (req.method === "DELETE") { const r = ws.deleteSynced(m[1]); return json(res, r.ok ? 200 : r.error === "in use" ? 409 : 404, r); }
        }
        // timelines (campaign, universe history, …) with their tracks and events
        // to-do lists: the whole document, operations on it, and the checkboxes written in pages
        if (route === "todos" && req.method === "GET") return json(res, 200, ws.todos());
        if (route === "todos/ops" && req.method === "POST") { const b = JSON.parse((await body(req)).toString() || "{}"); return json(res, 200, ws.todoOps(b.ops)); }
        if (route === "todos/pagetasks" && req.method === "GET") return json(res, 200, ws.pageTasks());
        if (route === "todos/pagetask" && req.method === "POST") { const b = JSON.parse((await body(req)).toString() || "{}"); const ok = ws.setPageTask(String(b.pageId), String(b.key), !!b.checked); if (ok) invalidate(); return json(res, ok ? 200 : 409, { ok }); }
        // NPC names (categorised by Folk)
        if (route === "names" && req.method === "GET") return json(res, 200, ws.names());
        if (route === "names" && req.method === "POST") { const b = JSON.parse((await body(req)).toString() || "{}"); return json(res, 200, ws.addNames(b.names, b.folk)); }
        if (route === "names/bulk" && req.method === "POST") { const b = JSON.parse((await body(req)).toString() || "{}"); return json(res, 200, ws.bulkNames(b.ids, b.action, b.folk)); }
        if (route === "names/collect" && req.method === "POST") {
          const b = JSON.parse((await body(req)).toString() || "{}"); const metas = ws.listPages(); const byId = new Map(metas.map((x) => [x.id, x]));
          const pages = metas.filter((x) => x.type === "npc").map((x) => { const pg = ws.getPage(x.id); const rel = ((pg && pg.relations) || []).find((r) => byId.get(r.id) && byId.get(r.id).type === "folk"); return { id: x.id, title: x.title, folk: rel ? rel.id : "" }; });
          const plan = NL.planCollect(ws.names(), pages, new Set(metas.map((x) => x.id)));
          if (b.dry) return json(res, 200, { dry: true, added: plan.add.length, marked: plan.mark.length, released: plan.release.length });
          return json(res, 200, ws.applyCollect(plan));
        }
        if ((m = /^names\/([\w-]+)$/.exec(route))) {
          if (req.method === "PATCH") { const n = ws.updateName(m[1], JSON.parse((await body(req)).toString() || "{}")); return n ? json(res, 200, n) : json(res, 404, { error: "no such name" }); }
          if (req.method === "DELETE") return json(res, 200, { ok: ws.deleteName(m[1]) });
        }
        if (route === "lore" && req.method === "GET") return json(res, 200, ws.loreData());
        if (route === "lore/entries" && req.method === "GET") return json(res, 200, ws.loreEntries());
        if (route === "lore" && req.method === "POST") return json(res, 200, ws.addLore(JSON.parse((await body(req)).toString() || "{}")));
        if ((m = /^lore\/([\w-]+)$/.exec(route))) {
          if (req.method === "PUT") { const e = ws.updateLore(m[1], JSON.parse((await body(req)).toString() || "{}")); return e ? json(res, 200, e) : json(res, 404, { error: "no such lore entry" }); }
          if (req.method === "DELETE") { const e = ws.deleteLore(m[1]); return e ? json(res, 200, e) : json(res, 404, { error: "no such lore entry" }); }
        }
        if (route === "players" && req.method === "PUT") return json(res, 200, ws.savePlayers(JSON.parse((await body(req)).toString() || "{}").players));
        if (route === "timelines" && req.method === "GET") return json(res, 200, ws.timelineData());
        if (route === "timelines" && req.method === "POST") return json(res, 200, ws.createTimeline(JSON.parse((await body(req)).toString() || "{}")));
        if ((m = /^timelines\/([\w-]+)$/.exec(route))) {
          if (req.method === "PUT") { const t = ws.saveTimeline(m[1], JSON.parse((await body(req)).toString() || "{}")); return t ? json(res, 200, t) : json(res, 404, { error: "no such timeline" }); }
          if (req.method === "DELETE") { const r = ws.deleteTimeline(m[1]); return json(res, r.ok ? 200 : r.error === "built in" ? 409 : 404, r); }
        }
        if (route === "events" && req.method === "POST") return json(res, 200, ws.addEvent(JSON.parse((await body(req)).toString() || "{}")));
        if (route === "events/restore" && req.method === "POST") { const e = ws.restoreEvent(JSON.parse((await body(req)).toString() || "{}")); return e ? json(res, 200, e) : json(res, 400, { error: "nothing to restore" }); }
        if ((m = /^events\/([\w-]+)\/copies$/.exec(route)) && req.method === "GET") return json(res, 200, { pages: ws.copiesOf(m[1]) });
        if ((m = /^events\/([\w-]+)\/remove$/.exec(route)) && req.method === "POST") { const b = JSON.parse((await body(req)).toString() || "{}"); const r = ws.removeEvent(m[1], { mode: b.mode === "timeline" ? "timeline" : "all" }); return r ? json(res, 200, r) : json(res, 404, { error: "no such event" }); }
        if ((m = /^events\/([\w-]+)$/.exec(route))) {
          if (req.method === "PUT") { const e = ws.updateEvent(m[1], JSON.parse((await body(req)).toString() || "{}")); return e ? json(res, 200, e) : json(res, 404, { error: "no such event" }); }
          if (req.method === "DELETE") { const e = ws.deleteEvent(m[1]); return e ? json(res, 200, e) : json(res, 404, { error: "no such event" }); }
        }
        if (route === "page" && req.method === "POST") {
          const pg = JSON.parse((await body(req)).toString());
          pg.id = pg.id || crypto.randomUUID(); pg.createdAt = pg.updatedAt = new Date().toISOString();
          pg.doc = pg.doc || { type: "doc", content: [{ type: "paragraph" }] };
          ws.savePage(pg); invalidate(); return json(res, 200, ws.index().get(pg.id));
        }
        // ideas inbox (global when pageId is null, otherwise attached to a page) and "which page is open" for the capture window
        if (route === "ideas" && req.method === "GET") return json(res, 200, ws.ideas());
        if (route === "ideas" && req.method === "POST") { const idea = ws.addIdea(JSON.parse((await body(req)).toString() || "{}")); return idea ? json(res, 200, idea) : json(res, 400, { error: "text is empty" }); }
        if (route === "ideas/rename-group" && req.method === "POST") { const b = JSON.parse((await body(req)).toString() || "{}"); return json(res, 200, { changed: ws.renameIdeaGroup(b.from, b.to) }); }
        if ((m = /^ideas\/([\w-]+)$/.exec(route))) {
          if (req.method === "PATCH") { const idea = ws.updateIdea(m[1], JSON.parse((await body(req)).toString() || "{}")); return idea ? json(res, 200, idea) : json(res, 404, { error: "no such idea" }); }
          if (req.method === "DELETE") return json(res, 200, { ok: ws.deleteIdea(m[1]) });
        }
        if (route === "current") { if (req.method === "PUT") { current = (JSON.parse((await body(req)).toString() || "{}").id || null); return json(res, 200, { ok: true }); } if (req.method === "GET") return json(res, 200, { id: current, title: current && ws.index().get(current) ? ws.index().get(current).title : null }); }
        // bulk tool: give top-level toggles titled "Visuell", "Historie", "Geheim" … a section role (only sets the role attribute; every page is snapshotted first)
        if (route === "tools/detect-sections" && req.method === "POST") {
          const { apply } = JSON.parse((await body(req)).toString() || "{}"); const roles = mergeRoles(ws.settings().sectionRoles);
          const byRole = {}, unmatched = {}; let pages = 0, sections = 0;
          for (const meta of ws.listPages()) {
            if (meta.kind === "database") continue; const pg = ws.getPage(meta.id); if (!pg || !pg.doc) continue;
            const r = detectSections(pg.doc, roles); for (const t of r.unmatched) { const k = t.trim().toLowerCase().slice(0, 40); if (k) unmatched[k] = (unmatched[k] || 0) + 1; }
            if (!r.found.length) continue; pages++; sections += r.found.length; for (const f of r.found) byRole[f.role] = (byRole[f.role] || 0) + 1;
            if (apply) ws.savePage(pg, { flush: false });
          }
          if (apply) { ws.flushIndex(); invalidate(); }
          return json(res, 200, { applied: !!apply, pages, sections, byRole, unmatched: Object.entries(unmatched).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([title, n]) => ({ title, n })) });
        }
        // bulk tool: old "Stats" sections that hold text (D&D Beyond paste, book text) become a stat block (preview first; every page is snapshotted before it is changed)
        if (route === "tools/convert-stats" && req.method === "POST") {
          const { apply } = JSON.parse((await body(req)).toString() || "{}"); const items = []; let pages = 0, converted = 0;
          for (const meta of ws.listPages()) {
            if (meta.kind === "database") continue; const pg = ws.getPage(meta.id); if (!pg || !pg.doc) continue;
            const r = convertStatsDoc(pg.doc, { title: pg.title, apply: !!apply });
            const real = r.items.filter((i) => i.status === "converted" || i.status === "unreadable"); if (!real.length) continue;
            for (const i of real) items.push({ id: pg.id, title: pg.title, type: pg.type, status: i.status, name: i.name || "", warnings: i.warnings.slice(0, 4) });
            const ok = real.filter((i) => i.status === "converted").length; if (!ok) continue; pages++; converted += ok;
            if (apply) { ws.snapshotPage(pg.id); ws.savePage(pg, { flush: false }); }
          }
          if (apply) { ws.flushIndex(); invalidate(); }
          return json(res, 200, { applied: !!apply, pages, converted, unreadable: items.filter((i) => i.status === "unreadable").length, items });
        }
        // bulk tool: split an old "Concepts" page – every top-level toggle becomes a concept page (in the "Concepts" sidebar folder) with a suggested category. The source page is never changed.
        if (route === "tools/split-concepts" && req.method === "POST") {
          const { sourceId, apply, choices } = JSON.parse((await body(req)).toString() || "{}");
          const src = sourceId ? ws.getPage(String(sourceId)) : null; if (!src) return json(res, 404, { error: "no such page" });
          const list = CN.cats(ws.settings());
          const made = new Set(ws.listPages().filter((m) => m.splitFrom).map((m) => m.splitFrom));
          const plan = CN.planSplit(src, list, made); const ch = choices && typeof choices === "object" ? choices : {};
          const items = plan.map((p) => ({ index: p.index, title: p.title, chars: p.chars, cat: p.cat, existing: p.existing }));
          if (!apply) return json(res, 200, { applied: false, source: { id: src.id, title: src.title }, cats: list.map((c) => ({ id: c.id, name: c.name, parent: c.parent })), items });
          // the "Concepts" sidebar folder (made on first use, like every type folder)
          let group = ws.listPages().find((m) => m.typeGroup === "concept" && m.kind === "page");
          if (!group) { const g = { id: crypto.randomUUID(), title: "Concepts", kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], icon: "🗂", cover: null, order: Date.now(), typeGroup: "concept", doc: { type: "doc", content: [{ type: "paragraph" }] }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; ws.savePage(g, { flush: false }); group = ws.index().get(g.id); }
          let n = 0, skipped = 0; const ids = []; const base = Date.now();
          for (const p of plan) {
            const c = ch[String(p.index)] || {}; if (p.existing || c.skip) { skipped++; continue; }
            const cat = "cat" in c ? (c.cat && list.some((x) => x.id === c.cat) ? c.cat : null) : p.cat; const title = typeof c.title === "string" && c.title.trim() ? c.title.trim().slice(0, 200) : p.title;
            const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: group.id, type: "concept", tags: [], props: [], relations: [], icon: null, cover: null, order: base + n, doc: p.doc, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), splitFrom: src.id + "#" + p.index };
            if (cat) pg.conceptCat = cat; ws.savePage(pg, { flush: false }); ids.push(pg.id); n++;
          }
          ws.flushIndex(); invalidate(); return json(res, 200, { applied: true, made: n, skipped, ids });
        }
        // bulk tool: tag places (and the NPCs etc. located in them) with the name of their location – "root" = top place of the chain, "own" = the place itself / the page's location
        if (route === "tools/tag-locations" && req.method === "POST") {
          const { apply, mode, skipSpace } = JSON.parse((await body(req)).toString() || "{}");
          const items = locationTags(ws.listPages(), { mode: mode === "own" ? "own" : "root", skipSpace: skipSpace !== false });
          const cfg = ws.settings(); const colors = cfg.tagColors || {}; const labels = {};
          for (const i of items) labels[i.label] = (labels[i.label] || 0) + 1;
          if (apply) {
            // every new location tag gets a colour of its own (a fixed pick from the name, never grey)
            const palette = ["orange", "yellow", "green", "blue", "purple", "pink", "red"]; let added = false;
            for (const l of Object.keys(labels)) if (!colors[l]) { let h = 0; for (const ch of l) h = (h * 31 + ch.charCodeAt(0)) >>> 0; colors[l] = palette[h % palette.length]; added = true; }
            if (added) ws.saveSettings({ ...cfg, tagColors: colors });
            for (const i of items) {
              const pg = ws.getPage(i.id); if (!pg) continue;
              ws.snapshotPage(pg.id); pg.tags = [...(pg.tags || []), { label: i.label, ...(colors[i.label] ? { color: colors[i.label] } : {}) }];
              ws.savePage(pg, { flush: false });
            }
            ws.flushIndex(); invalidate();
          }
          return json(res, 200, { applied: !!apply, pages: items.length, labels, items: items.slice(0, 300) });
        }
        // ---- online sync (desktop only – the browser build stubs ./sync out)
        if (route === "sync" || route.startsWith("sync/")) {
          const SYM = require("./sync"); if (!SYM || !SYM.Sync) return json(res, 404, { error: "Sync is only available in the desktop app" });
          const sy = syncOf(); const cfgOut = () => { const c = sy.config() || {}; return { configured: sy.configured(), url: c.url || "", campaign: c.campaign || "", hasKey: !!c.key, lastSync: sy.state().lastSync, running: !!syncRun, progress: syncRun ? syncRun.progress : null }; };
          const fail = (e) => json(res, e && e.code === "conflict" ? 409 : 502, { error: e && e.message || String(e), code: e && e.code });
          if (route === "sync" && req.method === "GET") return json(res, 200, cfgOut());
          if (route === "sync/config" && req.method === "POST") { sy.saveConfig(JSON.parse((await body(req)).toString() || "{}")); return json(res, 200, cfgOut()); }
          if (route === "sync/key" && req.method === "POST") { const key = SYM.generateKey(); sy.saveConfig({ key }); return json(res, 200, { key, ...cfgOut() }); }
          if (route === "sync/test" && req.method === "POST") {
            try { const b = JSON.parse((await body(req)).toString() || "{}"); if (b.url || b.key) sy.saveConfig(b); const camps = await sy.campaigns(); let info = null; const c = sy.config(); if (c.campaign || camps.length === 1) { if (!c.campaign && camps.length === 1) sy.saveConfig({ campaign: camps[0].dir }); info = await sy.ping(); } return json(res, 200, { ok: true, campaigns: camps, ...cfgOut(), campaignName: info && info.name }); } catch (e) { return fail(e); }
          }
          if (route === "sync/status" && req.method === "GET") { if (!sy.configured()) return json(res, 200, { configured: false }); if (syncRun) return json(res, 200, { running: true, progress: syncRun.progress }); try { return json(res, 200, { configured: true, ...(await sy.status()) }); } catch (e) { return fail(e); } }
          if (route === "sync/changes" && req.method === "GET") { if (!sy.configured()) return json(res, 200, { items: [] }); try { return json(res, 200, await sy.changes()); } catch (e) { return fail(e); } }
          if (route === "sync/diff" && req.method === "POST") { try { const b = JSON.parse((await body(req)).toString() || "{}"); return json(res, 200, await sy.diff(String(b.path || ""), b.kind)); } catch (e) { return fail(e); } }
          if (route === "sync/progress" && req.method === "GET") return json(res, 200, { running: !!syncRun, progress: syncRun ? syncRun.progress : null, last: syncLast });
          if (route === "sync/run" && req.method === "POST") {
            if (syncRun) return json(res, 409, { error: "A sync is already running" });
            const runner = new SYM.Sync(ws.dir, { onProgress: (p) => { if (syncRun) syncRun.progress = p; } }); syncRun = { progress: null };
            try { const rb = JSON.parse((await body(req)).toString() || "{}"); const r = await runner.run({ ws, choices: rb.choices && typeof rb.choices === "object" ? rb.choices : {} }); invalidate(); syncLast = { at: new Date().toISOString(), pushed: r.pushed, pulled: r.pulled, merged: r.merged.length, errors: r.errors.length }; return json(res, 200, r); }
            catch (e) { return fail(e); } finally { syncRun = null; }
          }
          return json(res, 404, { error: "unknown sync route" });
        }
        // workspaces: the list for the switcher, and switching / creating / saving as (the host = Electron, which restarts this server on the other folder AFTER answering)
        if (route === "workspaces" && req.method === "GET") return json(res, 200, { dir: ws.dir, name: ws.settings().name || path.basename(ws.dir), canSwitch: !!workspaceHost, recent: workspaceHost ? WSM.describeRecent(workspaceHost.recent(), ws.dir) : [] });
        if (route === "workspaces/rename" && req.method === "POST") {
          const { name } = JSON.parse((await body(req)).toString() || "{}"); const nm = String(name || "").trim(); if (!nm) return json(res, 400, { error: "name is empty" });
          ws.saveSettings({ ...ws.settings(), name: nm }); if (workspaceHost && workspaceHost.renamed) workspaceHost.renamed(ws.dir, nm); return json(res, 200, { ok: true, name: nm });
        }
        if ((m = /^workspaces\/(open|new|save-as|forget)$/.exec(route)) && req.method === "POST") {
          if (!workspaceHost) return json(res, 400, { error: "This version cannot switch workspaces" });
          const b = JSON.parse((await body(req)).toString() || "{}"); const act = m[1];
          if (act === "forget") { workspaceHost.forget(b.dir); return json(res, 200, { ok: true }); }
          if (act === "open" && b.dir && !WSM.isWorkspace(b.dir)) return json(res, 404, { error: "That folder is gone or is not a workspace" });
          json(res, 202, { ok: true }); setTimeout(() => { Promise.resolve(workspaceHost[act === "save-as" ? "saveAs" : act](act === "open" ? b.dir || null : String(b.name || "").trim())).catch((e) => console.error("workspace switch failed", e)); }, 60); return;
        }
        // Notion import: the desktop app asks for the two folders itself (File › Import Notion export…); this is the Home screen button
        if (route === "import-notion" && req.method === "POST") {
          if (!workspaceHost || !workspaceHost.importNotion) return json(res, 400, { error: "The Notion import is part of the desktop app (File › Import Notion export…)." });
          json(res, 202, { ok: true }); setTimeout(() => { Promise.resolve(workspaceHost.importNotion()).catch((e) => console.error("notion import failed", e)); }, 60); return;
        }
        // window layouts of the desktop app (File › Window layouts): named snapshots of all windows + tabs; the host (Electron) captures, stores and brings them back
        if (route === "layouts" && req.method === "GET") return json(res, 200, workspaceHost && workspaceHost.layouts ? { available: true, layouts: workspaceHost.layouts.list() } : { available: false, layouts: [] });
        if ((m = /^layouts\/(save|rename|delete|load)$/.exec(route)) && req.method === "POST") {
          const L = workspaceHost && workspaceHost.layouts; if (!L) return json(res, 400, { error: "Window layouts are part of the desktop app." });
          const b = JSON.parse((await body(req)).toString() || "{}"); const act = m[1];
          try {
            if (act === "save") return json(res, 200, { ok: true, ...(await L.save(b.name)) });
            if (act === "rename") { L.rename(String(b.id || ""), b.name); return json(res, 200, { ok: true }); }
            if (act === "delete") { L.remove(String(b.id || "")); return json(res, 200, { ok: true }); }
            if (!L.list().some((x) => x.id === b.id)) return json(res, 404, { error: "That layout is gone" });
            json(res, 202, { ok: true }); setTimeout(() => { Promise.resolve(L.load(b.id)).catch((e) => console.error("loading a layout failed", e)); }, 60); return; // answers first: the window that asked is about to be closed
          } catch (e) { return json(res, 400, { error: String((e && e.message) || e) }); }
        }
        // global hotkeys of the desktop app (quick idea / quick to-do from anywhere) – the host (Electron) keeps them in its config file
        if (route === "hotkeys" && req.method === "GET") return json(res, 200, workspaceHost && workspaceHost.hotkeys ? { available: true, ...workspaceHost.hotkeys() } : { available: false });
        if (route === "hotkeys" && req.method === "POST") {
          if (!workspaceHost || !workspaceHost.setHotkeys) return json(res, 400, { error: "Global hotkeys are only available in the desktop app" });
          const b = JSON.parse((await body(req)).toString() || "{}"); const patch = {}; for (const k of ["idea", "todo"]) if (typeof b[k] === "string") patch[k] = b[k].trim().slice(0, 60);
          return json(res, 200, { ok: true, ...workspaceHost.setHotkeys(patch) });
        }
        // a tab dragged out of the top bar: the desktop app opens it in a window of its own
        if (route === "window" && req.method === "POST") {
          if (!workspaceHost || !workspaceHost.openTab) return json(res, 400, { error: "Separate windows are only available in the desktop app" });
          const b = JSON.parse((await body(req)).toString() || "{}"); const loc = String(b.loc || "home").slice(0, 200); const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : undefined);
          workspaceHost.openTab({ loc, x: num(b.x), y: num(b.y) }); return json(res, 200, { ok: true });
        }
        // DC checks (workspace-level, Kurator's model – src/dcCheck.js)
        if (route === "dcchecks" && req.method === "GET") return json(res, 200, { checks: ws.dcChecks(), usage: ws.dcCheckUsage() });
        if (route === "dcchecks" && req.method === "POST") return json(res, 200, ws.saveDcCheck({ ...JSON.parse((await body(req)).toString() || "{}"), id: undefined }));
        if ((m = /^dcchecks\/([\w-]+)$/.exec(route))) {
          if (req.method === "PUT") return json(res, 200, ws.saveDcCheck({ ...JSON.parse((await body(req)).toString() || "{}"), id: m[1] }));
          if (req.method === "DELETE") return json(res, 200, { ok: ws.deleteDcCheck(m[1]) });
        }
        if (route === "roles" && req.method === "GET") return json(res, 200, { roles: mergeRoles(ws.settings().sectionRoles), templates: ws.settings().sectionTemplates || null });
        if ((m = /^present\/([\w-]+)$/.exec(route))) {
          const deep = url.searchParams.get("deep") !== "0";
          return json(res, 200, presentHere(ws.listPages(), m[1], { deep }).map((r) => ({ id: r.page.id, title: r.page.title, type: r.page.type, via: { id: r.via.id, title: r.via.title }, also: r.also.map((x) => ({ id: x.id, title: x.title })) })));
        }
        if ((m = /^backlinks\/([\w-]+)$/.exec(route))) {
          if (!backlinks) buildBacklinks();
          return json(res, 200, [...(backlinks.get(m[1]) || [])].map((id) => ws.index().get(id)).filter(Boolean));
        }
        if (route === "asset" && req.method === "POST") {
          const buf = await body(req); const rel = ws.addAsset(buf, url.searchParams.get("name") || "file"); return json(res, 200, { rel });
        }
        // which page holds the block with this id (a linked block that was moved to another page)
        if ((m = /^block\/([\w-]+)$/.exec(route)) && req.method === "GET") {
          const needle = '"bid":"' + m[1] + '"';
          for (const meta of ws.listPages()) { const pg = ws.getPage(meta.id); if (pg && JSON.stringify(pg.doc || {}).includes(needle)) return json(res, 200, { id: meta.id }); }
          return json(res, 404, { error: "no such block" });
        }
        if (route === "search") {
          const q = fold(url.searchParams.get("q") || ""); const type = url.searchParams.get("type"); const limit = Number(url.searchParams.get("limit") || 40);
          if (!q) return json(res, 200, []);
          const terms = q.split(/\s+/).filter(Boolean); const out = [];
          for (const meta of ws.listPages()) {
            if (type && meta.type !== type) continue;
            const title = fold(meta.title);
            const text = fold(ws.textOf(meta.id, docText));
            if (!terms.every((t) => text.includes(t))) continue;
            const inTitle = terms.every((t) => title.includes(t));
            const i = text.indexOf(terms[0]); const snippet = inTitle ? "" : text.slice(Math.max(0, i - 40), i + 80).replace(/\s+/g, " ");
            out.push({ meta, score: (title === q ? 0 : inTitle ? 1 : 2), snippet });
          }
          out.sort((a, b) => a.score - b.score || a.meta.title.localeCompare(b.meta.title));
          return json(res, 200, out.slice(0, limit).map((o) => ({ ...o.meta, snippet: o.snippet })));
        }
        return json(res, 404, { error: "unknown route" });
      }

      // renderer files
      const rel = p === "/" ? "index.html" : p.slice(1);
      const abs = path.resolve(rendererDir, rel);
      if (!abs.startsWith(path.resolve(rendererDir) + path.sep)) { res.writeHead(403); return res.end(); }
      return serveFile(res, abs, req);
    } catch (e) {
      json(res, 500, { error: String(e && e.message || e) });
    }
  };
  const server = http.createServer(handler);

  return {
    server, handler, ws, token, imports,
    get live() { return liveApi; },
    listen: async (port = 0) => {
      const p = await new Promise((resolve, reject) => { const fail = (e) => reject(e); server.once("error", fail); server.listen(port, "127.0.0.1", () => { server.removeListener("error", fail); resolve(server.address().port); }); });
      if (live) { try { liveApi = await LIVE.startLiveApi({ app: "kodex", version: APP_VERSION, features: ["page-outline", "page-insert"], getContext: () => ({ workspace: ws.settings().name || path.basename(ws.dir), workspaceDir: ws.dir }), handlers: liveHandlers, dir: endpointsDir }); } catch (e) { liveApi = null; } }
      watchTimer = setInterval(() => { try { scanInbox(); } catch (e) { /* ignore */ } }, 5000); if (watchTimer.unref) watchTimer.unref();
      return p;
    },
    scanInbox,
    close: async () => { clearInterval(watchTimer); if (liveApi) { await liveApi.close(); liveApi = null; } await new Promise((r) => server.close(r)); },
  };
}

module.exports = { createServer };
