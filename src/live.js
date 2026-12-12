/**
 * Live link between Astratera tools on the same computer (KURATOR-KODEX-INTERFACE §9, phase C).
 * Every tool, while it is open, runs a tiny loopback-only HTTP API and publishes where it is in
 *   <endpoints dir>/<app>.json   = { app, apiVersion, port, token, pid, startedAt, context }
 * (Windows %APPDATA%\Astratera\endpoints, otherwise ~/.config/astratera/endpoints; env ASTRATERA_ENDPOINTS_DIR overrides).
 *   GET  /astratera/v1/ping                         -> { app, version, apiVersion, context }
 *   POST /astratera/v1/import   (Bearer token)      -> body = package JSON; makes a pending import for review -> { importId, status, counts }
 *   GET  /astratera/v1/import/<id>  (Bearer)        -> { status, report? }
 *   POST /astratera/v1/open     (Bearer)            -> { kodexId | kuratorId, newTab?: true, section? } jump to that entity: 200 { ok, found: true, id, title, type } or 404 { ok: false, found: false, error }
 *   POST /astratera/v1/link     (Bearer)            -> { kodexId, kuratorId, campaignId?, campaignName? } store the Kurator id on that page ("Open in Kurator" and the next send/import then match it): 200 { ok, id, kuratorId, changed } / 404 no such page / 409 already linked to something else
 *   GET  /astratera/v1/page/<id>/outline  (Bearer)  -> { found, pageId, title, blocks: [{ id, type, depth, text, section? }], truncated }  (ids are stable; 404 { found: false })
 *   POST /astratera/v1/page/<id>/insert   (Bearer)  -> { after: blockId|"start"|"end", markdown, source?, requestId? } 200 { ok, inserted, firstBlockId, lastBlockId } / 404 / 409 anchor block gone / 400 (insert only: nothing is ever edited or removed)
 *   GET  /astratera/v1/pages?q=&type=&limit=  (Bearer) -> { workspace, total, truncated, pages: [{ id, name, type, kind, icon, kuratorId, path: [{id,name}], pathText }] }  (read-only; for pickers)
 * Loopback only, Host / Origin checked, no CORS, a new token at every launch. A push never writes anything: it ends in the review dialog.
 */
const http = require("http"); const fs = require("fs"); const os = require("os"); const path = require("path"); const crypto = require("crypto");
const API_VERSION = 1; const BASE = "/astratera/v1";

function endpointsDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.ASTRATERA_ENDPOINTS_DIR) return env.ASTRATERA_ENDPOINTS_DIR;
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Astratera", "endpoints");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "astratera", "endpoints");
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** The published endpoint of another tool, or null when there is none / its process is gone. (Not proof it answers: use ping.) */
function readEndpoint(app, dir = endpointsDir()) {
  try { const e = JSON.parse(fs.readFileSync(path.join(dir, app + ".json"), "utf8")); if (!e || !e.port || !e.token) return null; if (e.pid && !alive(e.pid)) return null; return e; } catch (e) { return null; }
}

/** Small JSON request to a loopback endpoint. Resolves { status, json } or rejects (connection refused, timeout). */
function request(ep, method, route, { body = null, auth = false, timeout = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({ host: "127.0.0.1", port: ep.port, path: BASE + route, method, timeout, headers: { ...(data ? { "Content-Type": "application/json", "Content-Length": data.length } : {}), ...(auth ? { Authorization: "Bearer " + ep.token } : {}) } }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c)); res.on("end", () => { let j = null; try { j = JSON.parse(Buffer.concat(chunks).toString() || "null"); } catch (e) { /* not json */ } resolve({ status: res.statusCode, json: j }); });
    });
    req.on("timeout", () => req.destroy(new Error("timeout"))); req.on("error", reject); if (data) req.write(data); req.end();
  });
}
/** Is the tool really running? -> { app, version, apiVersion, context } or null. */
async function ping(app, dir) { const ep = readEndpoint(app, dir); if (!ep) return null; try { const r = await request(ep, "GET", "/ping", { timeout: 1500 }); return r.status === 200 && r.json && r.json.app === app ? { ...r.json, endpoint: ep } : null; } catch (e) { return null; } }

/**
 * Start the loopback API. handlers: { onImport(pkg) -> { importId, status, counts } (throw an Error with .status for a refusal), importStatus(id) -> {...}|null, onOpen(body) -> bool }.
 * Returns { port, token, file, close() } – close removes the endpoint file.
 */
function startLiveApi({ app, version, features = [], getContext = () => ({}), handlers, dir = endpointsDir(), jsonLimit = 50 * 1024 * 1024 }) {
  const token = crypto.randomBytes(24).toString("hex");
  const send = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(b); };
  const loopback = (h) => /^(127\.0\.0\.1|localhost|\[::1\])$/.test(String(h || "").replace(/:\d+$/, ""));
  const authed = (req) => { const h = String(req.headers.authorization || ""); const m = /^Bearer (.+)$/.exec(h); if (!m) return false; const a = Buffer.from(m[1]), b = Buffer.from(token); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const readBody = (req) => new Promise((resolve, reject) => { const chunks = []; let n = 0; req.on("data", (c) => { n += c.length; if (n > jsonLimit) { reject(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } else chunks.push(c); }); req.on("end", () => resolve(Buffer.concat(chunks))); req.on("error", reject); });
  const server = http.createServer(async (req, res) => {
    try {
      if (!loopback(req.headers.host)) return send(res, 403, { error: "bad host" });
      if (req.headers.origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin)) return send(res, 403, { error: "bad origin" });
      const url = new URL(req.url, "http://x"); const p = url.pathname; if (!p.startsWith(BASE + "/")) return send(res, 404, { error: "unknown route" }); const route = p.slice(BASE.length);
      if (route === "/ping" && req.method === "GET") return send(res, 200, { app, version, apiVersion: API_VERSION, ...(features.length ? { features } : {}), context: getContext() });
      if (!authed(req)) return send(res, 401, { error: "missing or wrong token" });
      if (route === "/import" && req.method === "POST") {
        if (!/json/i.test(req.headers["content-type"] || "")) return send(res, 415, { error: "send the package as JSON (a zip is not supported here)" });
        let pkg; try { pkg = JSON.parse((await readBody(req)).toString()); } catch (e) { return e.status ? send(res, e.status, { error: e.message }) : send(res, 400, { error: "not valid JSON" }); }
        try { return send(res, 202, await handlers.onImport(pkg)); } catch (e) { return send(res, e.status || 400, { error: e.message }); }
      }
      let m; if ((m = /^\/import\/([\w-]+)$/.exec(route)) && req.method === "GET") { const s = handlers.importStatus(m[1]); return s ? send(res, 200, s) : send(res, 404, { error: "no such import" }); }
      if (route === "/open" && req.method === "POST") { let b = {}; try { b = JSON.parse((await readBody(req)).toString() || "{}"); } catch (e) { return send(res, 400, { ok: false, found: false, error: "not valid JSON" }); } const r = handlers.onOpen(b); return r ? send(res, 200, { ok: true, found: true, ...(r === true ? {} : r) }) : send(res, 404, { ok: false, found: false, error: "no such page" }); }
      if (route === "/link" && req.method === "POST" && handlers.onLink) { let b = {}; try { b = JSON.parse((await readBody(req)).toString() || "{}"); } catch (e) { return send(res, 400, { ok: false, error: "not valid JSON" }); } try { return send(res, 200, { ok: true, ...handlers.onLink(b) }); } catch (e) { return send(res, e.status || 400, { ok: false, error: e.message, ...(e.extra || {}) }); } }
      if ((m = /^\/page\/([\w-]+)\/outline$/.exec(route)) && req.method === "GET" && handlers.pageOutline) { try { return send(res, 200, handlers.pageOutline(m[1])); } catch (e) { return send(res, e.status || 500, { ok: false, error: e.message, ...(e.extra || {}) }); } }
      if ((m = /^\/page\/([\w-]+)\/insert$/.exec(route)) && req.method === "POST" && handlers.pageInsert) {
        let b; try { b = JSON.parse((await readBody(req)).toString() || "{}"); } catch (e) { return send(res, e.status || 400, { ok: false, error: e.status ? e.message : "not valid JSON" }); }
        try { return send(res, 200, handlers.pageInsert(m[1], b)); } catch (e) { return send(res, e.status || 500, { ok: false, error: e.message, ...(e.extra || {}) }); }
      }
      if (route === "/pages" && req.method === "GET" && handlers.listPages) return send(res, 200, handlers.listPages({ q: url.searchParams.get("q") || "", type: url.searchParams.get("type") || "", limit: url.searchParams.get("limit") || 500 }));
      return send(res, 404, { error: "unknown route" });
    } catch (e) { send(res, 500, { error: String(e && e.message || e) }); }
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port; const file = path.join(dir, app + ".json");
      const write = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ app, apiVersion: API_VERSION, ...(features.length ? { features } : {}), port, token, pid: process.pid, startedAt: new Date().toISOString(), context: getContext() }, null, 1), { mode: 0o600 }); };
      try { write(); } catch (e) { /* no endpoints file: the API still works for those who know the port */ }
      resolve({ port, token, file, refresh: () => { try { write(); } catch (e) { /* ignore */ } }, close: () => new Promise((r) => { try { const cur = JSON.parse(fs.readFileSync(file, "utf8")); if (cur.port === port) fs.unlinkSync(file); } catch (e) { /* gone */ } server.close(() => r()); }) });
    });
  });
}

module.exports = { API_VERSION, endpointsDir, readEndpoint, request, ping, startLiveApi };
