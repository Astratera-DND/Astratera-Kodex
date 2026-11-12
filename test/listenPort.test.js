/** listen(port): a taken port rejects (so the desktop app can fall back to a free one) – a free one works. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"); const { createServer } = require("../src/server");
(async () => {
  const mk = () => createServer({ workspaceDir: fs.mkdtempSync(path.join(os.tmpdir(), "codex-port-")), rendererDir: path.join(__dirname, "..", "renderer"), token: "t" });
  const a = mk(); const port = await a.listen(0); assert.ok(port > 0); console.log("  ok   a free port works");
  const b = mk(); let err = null; try { await b.listen(port); } catch (e) { err = e; } assert.ok(err && err.code === "EADDRINUSE"); console.log("  ok   a taken port rejects with EADDRINUSE");
  const p2 = await b.listen(0); assert.ok(p2 > 0 && p2 !== port); console.log("  ok   the same server then listens on a free port");
  await a.close(); await b.close(); console.log("listen port checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
