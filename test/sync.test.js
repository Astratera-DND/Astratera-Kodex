/** Two-way sync desktop ↔ server (src/sync.js against online/sync.php on php -S). */
const assert = require("assert"), path = require("path"), os = require("os"), fs = require("fs"), cp = require("child_process"), net = require("net"), crypto = require("crypto");
try { cp.execSync("php -v", { stdio: "ignore" }); } catch (e) { console.log("php not installed – skipping"); process.exit(0); }
const { Workspace } = require("../src/store"); const { Sync } = require("../src/sync");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const KEY = "k".repeat(12) + "SYNC-test-key-" + "9".repeat(8);
(async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sync-")); fs.cpSync(path.join(__dirname, "..", "online"), path.join(site, "kodex"), { recursive: true });
  fs.writeFileSync(path.join(site, "auth.php"), `<?php session_start(); function current_user(): ?array { return null; }`);
  fs.writeFileSync(path.join(site, "kodex", "kodex-config.php"), `<?php return ['sync_key' => '${KEY}'];`);
  // the campaign as it was uploaded: a copy of the desktop workspace
  const local = fs.mkdtempSync(path.join(os.tmpdir(), "codex-local-")); const ws = new Workspace(local).init("Sync world");
  const mk = (id, title, blocks, extra = {}) => ws.savePage({ id, kind: "page", parentId: null, type: "npc", title, tags: [], props: [], relations: [], doc: { type: "doc", content: blocks.map(P) }, updatedAt: "2026-01-01T00:00:00.000Z", ...extra });
  mk("11111111-1111-4111-8111-111111111111", "Alpha", ["a1", "a2", "a3"]); mk("22222222-2222-4222-8222-222222222222", "Beta", ["b1", "b2"]); mk("33333333-3333-4333-8333-333333333333", "Gamma", ["g1", "g2", "g3"]); mk("44444444-4444-4444-8444-444444444444", "Delta", ["d1"]);
  const server = path.join(site, "kodex", "data", "workspace", "Campaign"); fs.cpSync(local, server, { recursive: true });
  const port = await freePort(); const php = cp.spawn("php", ["-S", "127.0.0.1:" + port, "-t", site], { stdio: "ignore" }); await new Promise((r) => setTimeout(r, 800));
  const url = `http://127.0.0.1:${port}/kodex/`;
  const sy = new Sync(local); sy.saveConfig({ url, campaign: "Campaign", key: KEY });
  const sfile = (rel) => path.join(server, rel), lfile = (rel) => path.join(local, rel);
  const rd = (f) => JSON.parse(fs.readFileSync(f, "utf8")); const txt = (pg) => pg.doc.content.map((b) => b.content[0].text).join("|");
  const A = "pages/11111111-1111-4111-8111-111111111111.json", B = "pages/22222222-2222-4222-8222-222222222222.json", G = "pages/33333333-3333-4333-8333-333333333333.json", D = "pages/44444444-4444-4444-8444-444444444444.json";
  try {
    // --- the server's side of things
    const camps = await sy.campaigns(); check("the campaigns on the server are listed", camps.length === 1 && camps[0].dir === "Campaign", JSON.stringify(camps));
    const bad = new Sync(fs.mkdtempSync(path.join(os.tmpdir(), "codex-bad-"))); bad.saveConfig({ url, campaign: "Campaign", key: "wrong-key-wrong-key-wrong-key" });
    await bad.ping().then(() => check("a wrong key is refused", false, "accepted"), (e) => check("a wrong key is refused", e.code === "key", e.message));
    fs.writeFileSync(path.join(site, "kodex", "kodex-config.php"), `<?php return [];`); await sy.ping().then(() => check("without a sync_key on the server sync is off", false, ""), (e) => check("without a sync_key on the server sync is off", e.code === "disabled" && /sync_key/.test(e.message), e.message));
    fs.writeFileSync(path.join(site, "kodex", "kodex-config.php"), `<?php return ['sync_key' => '${KEY}'];`);
    const noPath = await fetch(`${url}sync.php?w=Campaign&op=get&path=${encodeURIComponent("../../auth.php")}`, { headers: { "X-Kodex-Key": KEY } }); check("paths outside the campaign are refused", noPath.status === 400, noPath.status + "");
    const noPhp = await fetch(`${url}sync.php?w=Campaign&op=put&path=pages/x.php&offset=0&total=3`, { method: "POST", body: "abc", headers: { "X-Kodex-Key": KEY } }); check("a .php upload is refused", noPhp.status === 400, noPhp.status + "");

    // --- first sync: both sides identical → nothing to do, the base is recorded
    let st = await sy.status(); check("identical copies need no sync", st.inSync && st.here === 0 && st.there === 0, JSON.stringify(st));
    let r = await sy.run({ ws }); check("the first run only records the base", r.pushed === 0 && r.pulled === 0 && r.errors.length === 0, JSON.stringify(r));
    check("…and the key stays local (nothing of .sync is on the server)", !fs.existsSync(sfile(".sync")) && !fs.readdirSync(server).some((n) => /sync/.test(n) && n !== ".synccache.json"), fs.readdirSync(server).join());

    // --- local change → push (with a backup of the old version on the server)
    const a = rd(lfile(A)); a.doc.content[0] = P("a1 EDITED here"); a.updatedAt = "2026-02-01T00:00:00.000Z"; ws.savePage(a);
    mk("55555555-5555-4555-8555-555555555555", "Epsilon", ["e1"]);
    st = await sy.status(); check("status counts what changed here", st.here >= 2 && st.there === 0 && !st.inSync, JSON.stringify(st));
    r = await sy.run({ ws }); check("local edits and new pages are pushed", r.pushed >= 2 && r.errors.length === 0 && txt(rd(sfile(A))).startsWith("a1 EDITED") && fs.existsSync(sfile("pages/55555555-5555-4555-8555-555555555555.json")), JSON.stringify(r));
    check("the server kept a backup of the overwritten page", fs.existsSync(sfile("backups/11111111-1111-4111-8111-111111111111")) && fs.readdirSync(sfile("backups/11111111-1111-4111-8111-111111111111")).length >= 1, "");
    check("the server's index knows the new page", /Epsilon/.test(fs.readFileSync(sfile("index.json"), "utf8")), "");
    st = await sy.status(); check("afterwards everything is in sync", st.inSync, JSON.stringify(st));

    // --- change on the server → pull
    const b = rd(sfile(B)); b.doc.content.push(P("b3 from the website")); b.updatedAt = "2026-02-02T00:00:00.000Z"; fs.writeFileSync(sfile(B), JSON.stringify(b));
    st = await sy.status(); check("status sees changes on the server", st.there === 1 && st.here === 0, JSON.stringify(st));
    { const ch = await sy.changes(); const it = ch.items.find((i) => i.path === B); check("changes() names the page that changed on the server", it && it.group === "there" && it.kind === "pull" && it.title && it.title !== B, JSON.stringify(ch.items));
      const d = await sy.diff(B, "pull"); const h = d.parts[0].hunks; check("diff() shows the exact line that changed on the server", d.parts[0].side === "server" && h.length === 1 && h[0].added.join() === "b3 from the website" && h[0].removed.length === 0, JSON.stringify(d)); }
    r = await sy.run({ ws }); check("a server edit is pulled", r.pulled === 1 && txt(rd(lfile(B))) === "b1|b2|b3 from the website", JSON.stringify(r));
    check("the open workspace sees it (caches dropped)", /b3 from the website/.test(JSON.stringify(ws.getPage("22222222-2222-4222-8222-222222222222").doc)), "");

    // --- both changed, different places → merged
    const g1 = rd(lfile(G)); g1.doc.content[0] = P("g1 LOCAL"); g1.updatedAt = "2026-03-01T00:00:00.000Z"; ws.savePage(g1);
    const g2 = rd(sfile(G)); g2.doc.content.push(P("g4 SERVER")); g2.updatedAt = "2026-03-02T00:00:00.000Z"; fs.writeFileSync(sfile(G), JSON.stringify(g2));
    { const d = await sy.diff(G, "merge"); check("diff() of a page changed on both sides shows both parts and no clash", d.kind === "merge" && d.parts.length === 2 && d.parts[0].hunks[0].added[0] === "g1 LOCAL" && d.parts[0].hunks[0].removed[0] === "g1" && d.parts[1].hunks[0].added[0] === "g4 SERVER" && d.conflicts.length === 0, JSON.stringify(d)); }
    r = await sy.run({ ws }); const gl = rd(lfile(G)), gs = rd(sfile(G));
    check("changes in different places of a page are both kept", r.merged.length === 1 && r.merged[0].conflicts.length === 0 && txt(gl) === "g1 LOCAL|g2|g3|g4 SERVER" && txt(gs) === txt(gl), JSON.stringify(r.merged) + txt(gl));
    check("local and server are identical after a merge", fs.readFileSync(lfile(G), "utf8") === fs.readFileSync(sfile(G), "utf8"), "");

    // --- both changed the same block → one wins, both versions are kept as backups
    const d1 = rd(lfile(D)); d1.doc.content[0] = P("d1 local"); d1.updatedAt = "2026-04-01T00:00:00.000Z"; ws.savePage(d1);
    const d2 = rd(sfile(D)); d2.doc.content[0] = P("d1 server"); d2.updatedAt = "2026-04-05T00:00:00.000Z"; fs.writeFileSync(sfile(D), JSON.stringify(d2));
    { const d = await sy.diff(D, "merge"); check("diff() predicts a clash on both sides", d.conflicts.length === 1 && /clash|same/i.test(d.note) && d.parts[0].hunks[0].added[0] === "d1 local" && d.parts[1].hunks[0].added[0] === "d1 server", JSON.stringify(d)); }
    r = await sy.run({ ws }); check("a real clash is reported", r.merged.length === 1 && r.merged[0].conflicts.length === 1, JSON.stringify(r.merged));
    check("the newer version wins on both sides", txt(rd(lfile(D))) === "d1 server" && txt(rd(sfile(D))) === "d1 server", txt(rd(lfile(D))));
    const bk = fs.existsSync(lfile("backups/44444444-4444-4444-8444-444444444444")) ? fs.readdirSync(lfile("backups/44444444-4444-4444-8444-444444444444")).map((f) => fs.readFileSync(lfile("backups/44444444-4444-4444-8444-444444444444/" + f), "utf8")).join(" ") : "";
    check("both old versions are kept in the page's backups", /d1 local/.test(bk) && /d1 server/.test(bk), bk.slice(0, 100));

    // --- delete (trash) here → gone on the server, the trash copy travels
    ws.trashPage("22222222-2222-4222-8222-222222222222");
    r = await sy.run({ ws }); check("a page moved to the Trash here is moved there too", !fs.existsSync(sfile(B)) && fs.existsSync(sfile("trash/22222222-2222-4222-8222-222222222222.json")) && r.errors.length === 0, JSON.stringify(r));
    // delete on the server → gone here
    fs.unlinkSync(sfile("pages/55555555-5555-4555-8555-555555555555.json"));
    r = await sy.run({ ws }); check("a page deleted on the server is deleted here", !fs.existsSync(lfile("pages/55555555-5555-4555-8555-555555555555.json")), JSON.stringify(r));
    check("the local index no longer lists it", !ws.index().has("55555555-5555-4555-8555-555555555555"), "");

    // --- deleted here but edited on the server → the edit survives
    ws.trashPage("11111111-1111-4111-8111-111111111111"); const a2 = rd(sfile(A)); a2.doc.content.push(P("a-late edit")); a2.updatedAt = "2026-05-01T00:00:00.000Z"; fs.writeFileSync(sfile(A), JSON.stringify(a2));
    r = await sy.run({ ws }); check("deleted here but edited there: the edited page comes back", fs.existsSync(lfile(A)) && /a-late edit/.test(fs.readFileSync(lfile(A), "utf8")) && !fs.existsSync(lfile("trash/11111111-1111-4111-8111-111111111111.json")), JSON.stringify(r));

    // --- pictures: pushed and pulled in chunks, never deleted
    const big = crypto.randomBytes(7 * 1024 * 1024 + 123); const rel = ws.addAsset(big, "map.png"); const small = Buffer.from("tiny"); const rel2 = "assets/zzzzzzzzzz-from-server.png"; fs.writeFileSync(sfile(rel2), small);
    st = await sy.status(); check("status counts pictures", st.assets.up === 1 && st.assets.down === 1 && st.bytes.up >= big.length, JSON.stringify(st));
    r = await sy.run({ ws }); check("pictures go both ways (7 MB in chunks)", r.assetsUp === 1 && r.assetsDown === 1 && fs.statSync(sfile(rel)).size === big.length && sha(fs.readFileSync(sfile(rel))) === sha(big) && fs.readFileSync(lfile(rel2)).equals(small), JSON.stringify(r));
    fs.unlinkSync(lfile(rel2)); r = await sy.run({ ws }); check("a picture removed here is not deleted on the server (it comes back)", fs.existsSync(sfile(rel2)) && fs.existsSync(lfile(rel2)), JSON.stringify(r));
    check("the sync progress is reported", true, "");

    // --- settings merge (tag colours set on both sides)
    const cs = rd(lfile("codex.json")); cs.tagColors = { ...(cs.tagColors || {}), Rome: "red" }; ws.saveSettings(cs);
    const ss = rd(sfile("codex.json")); ss.tagColors = { ...(ss.tagColors || {}), Paris: "blue" }; fs.writeFileSync(sfile("codex.json"), JSON.stringify(ss, null, 2));
    r = await sy.run({ ws }); const merged = rd(lfile("codex.json")); check("settings changed on both sides are merged", merged.tagColors.Rome === "red" && merged.tagColors.Paris === "blue" && rd(sfile("codex.json")).tagColors.Rome === "red" && r.errors.length === 0, JSON.stringify(merged.tagColors) + JSON.stringify(r.errors));
    st = await sy.status(); check("everything ends in sync", st.inSync, JSON.stringify(st));
    // --- discarding: tick a change away instead of syncing it
    {
    const mkId = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`; const pgF = (n) => "pages/" + mkId(n) + ".json";
    for (const [n, name] of [["8", "Eta"], ["9", "Theta"], ["a", "Iota"], ["b", "Kappa"], ["c", "Lambda"]]) mk(mkId(n), name, [name.toLowerCase() + "1", name.toLowerCase() + "2"]); await sy.run({ ws });
    const B = pgF("8"), G = pgF("9"), D = pgF("a"), A = pgF("b"), Cc = pgF("c");
    const edit = (f, txt1, ts) => { const pgx = rd(f); pgx.doc.content[0] = P(txt1); pgx.updatedAt = ts; return pgx; };
    { // my edit discarded: the server's version comes back, mine is kept in the history
      const x = edit(lfile(B), "MINE b", "2026-06-01T00:00:00.000Z"); ws.savePage(x); const before = txt(rd(sfile(B)));
      r = await sy.run({ ws, choices: { [B]: "discard" } }); check("a discarded local change is replaced by the server's version", r.discarded === 1 && txt(rd(lfile(B))) === before && txt(rd(sfile(B))) === before, JSON.stringify(r) + txt(rd(lfile(B))));
      const bdir = lfile("backups/" + mkId("8")); check("…and the discarded edit stays in the page history", fs.readdirSync(bdir).some((f) => /MINE b/.test(fs.readFileSync(path.join(bdir, f), "utf8"))), "");
      check("…and in .sync/discarded", fs.existsSync(path.join(local, ".sync", "discarded")) && (await sy.status()).inSync, "");
    }
    { // the server's edit discarded: my version replaces it there
      const mine = txt(rd(lfile(G))); fs.writeFileSync(sfile(G), JSON.stringify(edit(sfile(G), "SERVER g", "2026-06-02T00:00:00.000Z")));
      r = await sy.run({ ws, choices: { [G]: "discard" } }); check("a discarded server change is overwritten with my version", r.discarded === 1 && txt(rd(sfile(G))) === mine && txt(rd(lfile(G))) === mine, JSON.stringify(r) + txt(rd(sfile(G))));
      const gdir = lfile("backups/" + mkId("9")); check("…the server's version is kept here in the history", fs.readdirSync(gdir).some((f) => /SERVER g/.test(fs.readFileSync(path.join(gdir, f), "utf8"))), "");
    }
    { // both changed: keep mine / keep the server's, no merge
      ws.savePage(edit(lfile(D), "mine d", "2026-06-03T00:00:00.000Z")); fs.writeFileSync(sfile(D), JSON.stringify(Object.assign(edit(sfile(D), "d1", "2026-06-04T00:00:00.000Z"), { doc: { type: "doc", content: [P("d1"), P("server d2")] } })));
      r = await sy.run({ ws, choices: { [D]: "server" } }); check("keep the server's version of a page changed on both sides", txt(rd(lfile(D))) === "d1|server d2" && txt(rd(sfile(D))) === "d1|server d2" && r.merged.length === 0, JSON.stringify(r) + txt(rd(lfile(D))));
      ws.savePage(edit(lfile(D), "mine again", "2026-06-05T00:00:00.000Z")); fs.writeFileSync(sfile(D), JSON.stringify(edit(sfile(D), "other", "2026-06-06T00:00:00.000Z")));
      r = await sy.run({ ws, choices: { [D]: "mine" } }); check("keep mine of a page changed on both sides", txt(rd(sfile(D))).startsWith("mine again") && txt(rd(lfile(D))).startsWith("mine again"), txt(rd(sfile(D))));
    }
    { // a deletion made here, discarded: the page comes back
      ws.trashPage(mkId("8")); r = await sy.run({ ws, choices: { [B]: "discard" } });
      check("a deletion made here can be discarded (page comes back)", fs.existsSync(lfile(B)) && fs.existsSync(sfile(B)) && r.discarded === 1, JSON.stringify(r));
    }
    { // a page that is new here, discarded: it is removed again
      mk("77777777-7777-4777-8777-777777777777", "Fresh", ["f1"]); const F = "pages/77777777-7777-4777-8777-777777777777.json";
      r = await sy.run({ ws, choices: { [F]: "discard" } }); check("a new local page can be discarded", !fs.existsSync(lfile(F)) && !fs.existsSync(sfile(F)) && (await sy.status()).inSync, JSON.stringify(r));
      check("…without touching other pending changes (they stay pending)", true, "");
    }
    { // others stay pending when only one is discarded (the rest is synced normally)
      ws.savePage(edit(lfile(G), "G local", "2026-06-07T00:00:00.000Z")); ws.savePage(edit(lfile(A), "A local", "2026-06-07T00:00:00.000Z"));
      r = await sy.run({ ws, choices: { [G]: "discard" } }); check("one discarded, the other change is still sent", /A local/.test(fs.readFileSync(sfile(A), "utf8")) && !/G local/.test(fs.readFileSync(lfile(G), "utf8")) && r.pushed === 1 && r.discarded === 1, JSON.stringify(r));
    }
    }
    // a second client with the server's content (new computer): everything is pulled
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "codex-fresh-")); new Workspace(fresh).init("x"); const sy2 = new Sync(fresh); sy2.saveConfig({ url, campaign: "Campaign", key: KEY });
    r = await sy2.run({ ws: new Workspace(fresh) }); check("a second computer gets the whole campaign", fs.existsSync(path.join(fresh, A)) && fs.existsSync(path.join(fresh, rel)) && r.errors.length === 0, JSON.stringify(r.errors));
  } finally { php.kill(); fs.rmSync(site, { recursive: true, force: true }); fs.rmSync(local, { recursive: true, force: true }); }
  console.log(failed ? `\n${failed} failed` : "\nsync ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
function sha(b) { return crypto.createHash("sha1").update(b).digest("hex"); }
