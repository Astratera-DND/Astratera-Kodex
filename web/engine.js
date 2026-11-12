/**
 * Kodex online: the same engine as the desktop app, running in the browser.
 * It loads the workspace from the PHP store, answers the UI's /api/... calls itself (fetch is intercepted) and
 * sends every change back to the store. Pictures are served by asset.php.
 */
const fs = require("fs");
const cfg = window.KODEX_ONLINE || { api: "api.php", assets: "asset.php?f=", csrf: "" };

function badge() {
  const el = document.createElement("div"); el.id = "kodex-sync";
  el.style.cssText = "position:fixed;right:12px;bottom:10px;z-index:9999;font:12px ui-sans-serif,system-ui,sans-serif;padding:4px 10px;border-radius:12px;background:rgba(40,40,40,.85);color:#ddd;pointer-events:none;transition:opacity .3s";
  document.body.appendChild(el);
  const draw = (s) => {
    el.style.opacity = s.pending || s.error ? "1" : "0.55";
    el.style.background = s.error ? "rgba(160,50,40,.92)" : "rgba(40,40,40,.85)";
    el.textContent = s.error ? "⚠ Not saved yet – retrying… " + s.error : s.pending ? "Saving…" : "✓ Saved";
    el.style.pointerEvents = s.error ? "auto" : "none";
  };
  window.addEventListener("kodex-sync", (e) => draw(e.detail)); draw(fs.__status());
  window.addEventListener("beforeunload", (e) => { const s = fs.__status(); if (s.pending || s.error) { e.preventDefault(); e.returnValue = ""; } });
  window.addEventListener("pagehide", () => { if (fs.__status().pending) fs.__flush(); });
}

function fakeReq(method, url, headers, buf) {
  let onData = null, onEnd = null;
  return { method, url, headers, destroy() {}, on(ev, fn) { if (ev === "data") onData = fn; else if (ev === "end") { onEnd = fn; setTimeout(() => { if (buf.length && onData) onData(buf); onEnd(); }, 0); } return this; } };
}
function installFetch(handler) {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url, location.href);
    if (u.origin !== location.origin || !u.pathname.startsWith("/api/")) return real(input, init);
    const method = (init.method || (input.method) || "GET").toUpperCase(); let body = init.body;
    let buf = Buffer.alloc(0);
    if (typeof body === "string") buf = Buffer.from(body, "utf8"); else if (body instanceof Blob) buf = Buffer.from(await body.arrayBuffer()); else if (body && body.byteLength != null) buf = Buffer.from(body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
    const req = fakeReq(method, u.pathname + u.search, { host: "127.0.0.1", cookie: "codex=t" }, buf);
    return await new Promise((resolve) => {
      const res = { status: 200, headers: {}, writeHead(c, h) { this.status = c; this.headers = h || {}; }, end(d) { resolve(new Response(d == null || this.status === 204 ? null : d, { status: this.status, headers: this.headers })); }, write() {} };
      Promise.resolve(handler(req, res)).catch((e) => resolve(new Response(JSON.stringify({ error: String(e && e.message || e) }), { status: 500 })));
    });
  };
}

(async function boot() {
  const msg = document.getElementById("kodex-boot");
  try {
    const r = await fetch(cfg.api + "?op=load&w=" + encodeURIComponent(cfg.ws || ""), { credentials: "same-origin" });
    if (r.status === 401) { location.href = cfg.login || "/index.php"; return; }
    if (!r.ok) { let why = ""; try { why = (await r.json()).error || ""; } catch (e) { /* not json */ } throw new Error(why || "The server answered " + r.status); }
    fs.__load(await r.json(), cfg);
    const { createServer } = require("../src/server");
    const srv = createServer({ workspaceDir: "/ws", rendererDir: "/r", token: "t" });
    window.__kodexServer = srv; installFetch(srv.handler); badge();
    const s = document.createElement("script"); s.src = cfg.bundle || "dist/bundle.js"; document.body.appendChild(s);
    if (msg) msg.remove();
  } catch (e) { if (msg) msg.textContent = "Kodex could not start: " + (e && e.message || e); console.error(e); }
})();
