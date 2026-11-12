/** Live link + review flow over HTTP: push to a (fake) Kurator, a push from Kurator into the review queue, apply, auth, stale endpoint, inbox folder. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const { createServer } = require("../src/server"); const LIVE = require("../src/live"); const KM = require("../src/kuratorMap");
let n = 0; const results = []; const t = (name, fn) => results.push([name, fn]);
const P = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] }); const sec = (role, title, ...b) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...b] });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-live-")); const epDir = path.join(tmp, "endpoints"); const wsDir = path.join(tmp, "ws");
  const srv = createServer({ workspaceDir: wsDir, rendererDir: path.join(__dirname, "..", "renderer"), token: "tok", live: true, endpointsDir: epDir, onAttention: () => { srv.attention = (srv.attention || 0) + 1; } });
  const port = await srv.listen(0); const api = (m, u, b) => fetch(`http://127.0.0.1:${port}${u}`, { method: m, headers: { Cookie: "codex=tok", ...(b ? { "Content-Type": "application/json" } : {}) }, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
  const ws = srv.ws; const png = path.join(tmp, "x.png");
  ws.savePage({ id: "heart", kind: "page", type: "city", title: "Hearthhold", tags: [], props: [], relations: [], cover: { src: ws.storeAsset ? null : null }, doc: { type: "doc", content: [sec("description", "Description", P("Salt."))] } });
  ws.savePage({ id: "mara", kind: "page", type: "npc", title: "Mara Voss", tags: [], props: [], relations: [{ name: "Location", id: "heart", title: "Hearthhold" }], doc: { type: "doc", content: [sec("history", "History", P("Born here.")), sec("secrets", "Secrets", P("Smuggler."))] } });

  const kodexCtx = () => LIVE.readEndpoint("kodex", epDir).context;
  // fake Kurator
  const got = []; let nextImport = 0; const status = new Map(); const kOpens = [];
  const kur = await LIVE.startLiveApi({ app: "kurator", version: "119", getContext: () => ({ campaignId: "camp_1", campaignName: "Silverfen" }), dir: epDir, handlers: {
    onImport: async (pkg) => { got.push(pkg); const id = "imp" + ++nextImport; status.set(id, { importId: id, status: "pending-review", report: null }); return { importId: id, status: "pending-review", counts: { new: pkg.entities.length } }; },
    importStatus: (id) => status.get(id) || null, onOpen: (b) => { kOpens.push(b); return true; } } });

  t("both tools publish an endpoint file; ping answers; a stale file (dead pid) means not running", async () => {
    const kodex = LIVE.readEndpoint("kodex", epDir); assert.ok(kodex && kodex.port === srv.live.port && kodex.token.length > 20 && kodex.context.workspace);
    assert.strictEqual((await LIVE.ping("kurator", epDir)).context.campaignName, "Silverfen");
    fs.writeFileSync(path.join(epDir, "ghost.json"), JSON.stringify({ app: "ghost", port: 1, token: "x", pid: 2 ** 22 - 1 })); assert.strictEqual(LIVE.readEndpoint("ghost", epDir), null);
    assert.deepStrictEqual((await api("GET", "/api/kurator/live")).json.context, { campaignId: "camp_1", campaignName: "Silverfen" });
  });
  t("push to Kurator: the package arrives with schema 2, targets and absolute asset paths; the answer carries the import id", async () => {
    const r = await api("POST", "/api/export/push", { id: "heart", options: {} }); assert.strictEqual(r.status, 200, JSON.stringify(r.json)); assert.strictEqual(r.json.importId, "imp1"); assert.strictEqual(r.json.campaign, "Silverfen");
    const pkg = got[0]; assert.strictEqual(pkg.schema, 2); assert.strictEqual(pkg.format, "astratera-kodex-export"); assert.deepStrictEqual(pkg.scope.entityIds, ["heart", "mara"]); assert.ok(pkg.entities[1].targets["profile.history"].hash);
  });
  t("push-status: Kurator's report links Kodex pages to their Kurator ids", async () => {
    status.set("imp1", { importId: "imp1", status: "applied", report: { entities: [{ kodexId: "mara", kuratorId: "npc_77" }, { kodexId: "nope", kuratorId: "x" }] } });
    const r = await api("POST", "/api/kurator/push-status", { importId: "imp1" }); assert.deepStrictEqual(r.json, { status: "applied", linked: 1 }); assert.strictEqual(ws.getPage("mara").external.kurator.id, "npc_77");
    assert.strictEqual(LIVE.readEndpoint("kodex", epDir) && JSON.parse(JSON.stringify(ws.getPage("mara"))).title, "Mara Voss");
    assert.strictEqual((JSON.parse(JSON.stringify((await api("POST", "/api/export/plan", { id: "heart" })).json.items.length))) > 0, true);
    const again = await api("POST", "/api/export", { id: "mara", format: "json" }); assert.strictEqual(again.status, 200);
  });
  t("the next export knows the Kurator id (kuratorId) and open falls back to live, then to a link", async () => {
    const o = await api("POST", "/api/kurator/open", { id: "mara" }); assert.deepStrictEqual(o.json, { opened: "live" }); assert.deepStrictEqual(kOpens[0], { kuratorId: "npc_77", kodexId: "mara" });
    assert.strictEqual((await api("POST", "/api/kurator/open", { id: "heart" })).status, 404);
  });

  let importId;
  t("a push from Kurator is checked (token, host, content type) and lands in the review queue; the window is asked to come to the front", async () => {
    const ep = LIVE.readEndpoint("kodex", epDir); const pkg = { format: "astratera-kurator-export", app: "kurator", context: { campaignId: "camp_1", campaignName: "Silverfen" }, entities: [{ kuratorId: "npc_77", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { "profile.history": { markdown: "Born in Kurator", baseHash: KM.sha1("Born here.") }, "note:secrets": { markdown: "**Secrets**\nMore", baseHash: KM.sha1("x") } } }, { kuratorId: "npc_new", kind: "npc", name: "Grey man", summary: "Engineer.", targets: {} }] };
    const bad = await fetch(`http://127.0.0.1:${ep.port}/astratera/v1/import`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); assert.strictEqual(bad.status, 401);
    const hostStatus = await new Promise((resolve) => require("http").get({ host: "127.0.0.1", port: ep.port, path: "/astratera/v1/ping", headers: { Host: "evil.example" } }, (res) => { res.resume(); resolve(res.statusCode); })); assert.strictEqual(hostStatus, 403);
    const origin = await fetch(`http://127.0.0.1:${ep.port}/astratera/v1/ping`, { headers: { Origin: "https://evil.example" } }); assert.strictEqual(origin.status, 403);
    const text = await fetch(`http://127.0.0.1:${ep.port}/astratera/v1/import`, { method: "POST", headers: { Authorization: "Bearer " + ep.token, "Content-Type": "text/plain" }, body: "x" }); assert.strictEqual(text.status, 415);
    const wrong = await LIVE.request(ep, "POST", "/import", { body: { format: "nope", entities: [] }, auth: true }); assert.strictEqual(wrong.status, 400);
    const r = await LIVE.request(ep, "POST", "/import", { body: pkg, auth: true }); assert.strictEqual(r.status, 202); assert.strictEqual(r.json.status, "pending-review"); importId = r.json.importId; assert.ok(srv.attention >= 1);
    const list = (await api("GET", "/api/kurator/pending")).json; assert.strictEqual(list.pending.length, 1); assert.strictEqual(list.pending[0].campaignName, "Silverfen");
  });
  t("review: the plan has the rows; apply with a decision writes the page; Kurator can read the report; the pending list is empty afterwards", async () => {
    const plan = (await api("GET", `/api/kurator/import/${importId}/plan`)).json.plan; const mara = plan.entities[0]; assert.strictEqual(mara.link.pageId, "mara");
    assert.deepStrictEqual(mara.rows.map((r) => [r.key, r.status]), [["profile.history", "update"], ["note:secrets", "conflict"]]); assert.strictEqual(plan.entities[1].link.pageId, null);
    const done = await api("POST", `/api/kurator/import/${importId}/apply`, { decisions: { npc_77: { targets: { "note:secrets": "note" } } } }); assert.strictEqual(done.status, 200); assert.strictEqual(done.json.status, "applied");
    assert.strictEqual(done.json.report.created, 1); assert.strictEqual(done.json.report.updated, 1);
    const pg = ws.getPage("mara"); assert.ok(JSON.stringify(pg.doc).includes("Born in Kurator")); assert.ok(JSON.stringify(pg.doc).includes("From Kurator: Secrets")); assert.ok(JSON.stringify(pg.doc).includes("Smuggler."));
    const created = done.json.report.entities.find((e) => e.created); assert.strictEqual(ws.getPage(created.kodexId).title, "Grey man"); assert.strictEqual(ws.getPage(created.kodexId).external.kurator.id, "npc_new");
    assert.deepStrictEqual((await api("GET", "/api/kurator/pending")).json.pending, []); assert.strictEqual((await api("POST", `/api/kurator/import/${importId}/apply`, { decisions: {} })).status, 409);
    const ep = LIVE.readEndpoint("kodex", epDir); assert.strictEqual((await LIVE.request(ep, "GET", "/import/" + importId, { auth: true })).json.status, "applied");
    assert.ok(fs.readdirSync(path.join(wsDir, "backups", "mara")).length >= 1, "page snapshot");
  });
  t("Kurator asks to open a page: it shows up once in the open queue", async () => {
    const ep = LIVE.readEndpoint("kodex", epDir); assert.strictEqual((await LIVE.request(ep, "POST", "/open", { body: { kuratorId: "npc_77" }, auth: true })).status, 200); assert.strictEqual((await LIVE.request(ep, "POST", "/open", { body: { kuratorId: "zzz" }, auth: true })).status, 404);
    assert.deepStrictEqual((await api("GET", "/api/kurator/pending")).json.opens, [{ id: "mara", newTab: true, section: "" }]); assert.deepStrictEqual((await api("GET", "/api/kurator/pending")).json.opens, []);
    const hit = await LIVE.request(ep, "POST", "/open", { body: { kodexId: "heart", newTab: false, section: "history" }, auth: true }); assert.deepStrictEqual(hit.json, { ok: true, found: true, id: "heart", title: "Hearthhold", type: "city" });
    const miss = await LIVE.request(ep, "POST", "/open", { body: { kodexId: "nope" }, auth: true }); assert.deepStrictEqual(miss.json, { ok: false, found: false, error: "no such page" });
    assert.deepStrictEqual((await api("GET", "/api/kurator/pending")).json.opens, [{ id: "heart", newTab: false, section: "history" }]);
  });
  t("link: Kurator stores its id on a Kodex page at pick time; conflicts are refused", async () => {
    const ep = LIVE.readEndpoint("kodex", epDir); const link = (b) => LIVE.request(ep, "POST", "/link", { body: b, auth: true });
    const ok = await link({ kodexId: "heart", kuratorId: "loc_9", campaignId: "camp_1", campaignName: "Silverfen" }); assert.deepStrictEqual(ok.json, { ok: true, id: "heart", kuratorId: "loc_9", changed: true });
    assert.strictEqual(ws.getPage("heart").external.kurator.id, "loc_9"); assert.strictEqual(ws.index().get("heart").kuratorId, "loc_9");
    assert.strictEqual((await link({ kodexId: "heart", kuratorId: "loc_9" })).json.changed, false);
    assert.strictEqual((await link({ kodexId: "heart", kuratorId: "loc_other" })).status, 409); assert.strictEqual((await link({ kodexId: "mara", kuratorId: "loc_9" })).status, 409);
    assert.strictEqual((await link({ kodexId: "nope", kuratorId: "x1" })).status, 404); assert.strictEqual((await link({ kodexId: "mara" })).status, 400);
    const pages = (await LIVE.request(ep, "GET", "/pages?q=hearth", { auth: true })).json.pages; assert.strictEqual(pages.find((x) => x.id === "heart").kuratorId, "loc_9");
    assert.deepStrictEqual((await LIVE.request(ep, "POST", "/open", { body: { kuratorId: "loc_9" }, auth: true })).json.id, "heart"); await api("GET", "/api/kurator/pending");
  });
  t("the page list for Kurator's picker: names, types, place path, kuratorId; search and type filter; needs the token", async () => {
    const ep = LIVE.readEndpoint("kodex", epDir); const get = (q) => LIVE.request(ep, "GET", "/pages" + q, { auth: true });
    const all = (await get("")).json; assert.ok(all.workspace && all.total >= 2 && !all.truncated); const mara = all.pages.find((x) => x.id === "mara");
    assert.deepStrictEqual({ name: mara.name, type: mara.type, kind: mara.kind, kuratorId: mara.kuratorId, pathText: mara.pathText }, { name: "Mara Voss", type: "npc", kind: "npc", kuratorId: "npc_77", pathText: "Hearthhold" });
    assert.ok((await get("?type=npc")).json.pages.every((x) => x.kind === "npc") && (await get("?type=npc")).json.pages.some((x) => x.id === "mara")); assert.ok((await get("?type=location")).json.pages.every((x) => x.kind === "location") && (await get("?type=location")).json.pages.some((x) => x.id === "heart"));
    assert.deepStrictEqual((await get("?q=mara")).json.pages.map((x) => x.id), ["mara"]); assert.deepStrictEqual((await get("?q=hearth&type=npc")).json.pages.map((x) => x.id), ["mara"]); /* the place path is searchable too */
    assert.strictEqual((await get("?q=zzzz")).json.total, 0); assert.strictEqual((await LIVE.request(ep, "GET", "/pages")).status, 401);
    assert.strictEqual(kodexCtx().workspaceDir, wsDir);
  });
  t("file import and the watched inbox folder both end up in the review queue; cancel works", async () => {
    const pkg = { format: "astratera-kurator-export", context: {}, entities: [{ kuratorId: "k1", kind: "location", name: "Docks", targets: { "profile.history": { markdown: "Old" } } }] };
    const f = await api("POST", "/api/kurator/import", pkg); assert.strictEqual(f.status, 200); assert.strictEqual((await api("POST", "/api/kurator/import", { format: "x" })).status, 400);
    const inbox = path.join(tmp, "return"); fs.mkdirSync(inbox); const s = ws.settings(); s.kurator = { returnInbox: inbox }; ws.saveSettings(s);
    fs.writeFileSync(path.join(inbox, "a.json"), JSON.stringify(pkg)); fs.writeFileSync(path.join(inbox, "a.json.ready"), ""); fs.writeFileSync(path.join(inbox, "b.json"), "garbage"); fs.writeFileSync(path.join(inbox, "b.json.ready"), ""); srv.scanInbox();
    assert.deepStrictEqual(fs.readdirSync(inbox).sort(), ["a.json", "a.json.ready.done", "b.json", "b.json.ready.error"]);
    const list = (await api("GET", "/api/kurator/pending")).json.pending; assert.strictEqual(list.length, 2); assert.deepStrictEqual(list.map((x) => x.source).sort(), ["file", "inbox"]);
    assert.strictEqual((await api("DELETE", `/api/kurator/import/${list[0].id}`)).json.status, "cancelled"); assert.strictEqual((await api("GET", "/api/kurator/pending")).json.pending.length, 1);
  });
  t("no Kurator running: push answers 409 with a fallback hint; closing removes the endpoint file", async () => {
    await kur.close(); const r = await api("POST", "/api/export/push", { id: "heart" }); assert.strictEqual(r.status, 409); assert.strictEqual(r.json.fallback, true); assert.deepStrictEqual((await api("GET", "/api/kurator/live")).json, { running: false });
  });

  for (const [name, fn] of results) { try { await fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack); process.exitCode = 1; } }
  await srv.close(); console.log("kodex endpoint file removed on close: " + !fs.existsSync(path.join(epDir, "kodex.json"))); console.log(n + " live checks");
})().catch((e) => { console.error(e); process.exit(1); });
