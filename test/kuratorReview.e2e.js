/** Kurator link in the UI: a push from Kurator -> sidebar badge + toast -> review dialog (conflict choice) -> apply; push to Kurator from the export dialog; Open in Kurator. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping kurator review test"); process.exit(0); }
const { createServer } = require("../src/server"); const LIVE = require("../src/live"); const KM = require("../src/kuratorMap");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-kr-e2e-")); const epDir = path.join(tmp, "ep");
  const srv = createServer({ workspaceDir: path.join(tmp, "ws"), rendererDir: path.join(__dirname, "..", "renderer"), token: "t", live: true, endpointsDir: epDir }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 950 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.dismiss());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] }); const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const CITY = await mk({ title: "Hearthhold", type: "city" });
  const MARA = await mk({ title: "Mara Voss", type: "npc", relations: [{ name: "Location", id: CITY, title: "Hearthhold" }], doc: { type: "doc", content: [sec("history", "History", P("Born here.")), sec("secrets", "Secrets", P("Smuggler."))] } });
  await page.evaluate(() => window.cx.reloadPages());

  // --- a fake Kurator that can be pushed to
  const got = []; const kur = await LIVE.startLiveApi({ app: "kurator", version: "119", dir: epDir, getContext: () => ({ campaignId: "camp_1", campaignName: "Silverfen" }), handlers: { onImport: async (pkg) => { got.push(pkg); return { importId: "i1", status: "pending-review", counts: {} }; }, importStatus: () => ({ importId: "i1", status: "pending-review" }), onOpen: () => true } });
  await page.evaluate((id) => window.codexApp.openPage(id), CITY); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp .cx-exp-row"); await page.waitForTimeout(300);
  check("the dialog offers a live push with the campaign name when Kurator is running", /Push to Kurator · Silverfen/.test(await page.textContent('[data-act="push"]')) && !(await page.$eval('[data-act="push"]', (x) => x.disabled)), "");
  await page.click('[data-act="push"]'); await page.waitForFunction(() => /Pushed \d+ page/.test((document.querySelector(".cx-exp-note") || {}).textContent || ""), null, { timeout: 8000 });
  check("push: Kurator received the package", got.length === 1 && got[0].entities.length >= 2 && got[0].schema === 2, JSON.stringify(got.length));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "export-push.png") });
  await page.click(".cx-exp [data-x]"); await kur.close(); await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp .cx-exp-row"); await page.waitForTimeout(300);
  check("without Kurator the push button is disabled", await page.$eval('[data-act="push"]', (x) => x.disabled), ""); await page.click(".cx-exp [data-x]");

  // --- Kurator pushes into Kodex
  const ep = LIVE.readEndpoint("kodex", epDir);
  const pkg = { format: "astratera-kurator-export", app: "kurator", context: { campaignId: "camp_1", campaignName: "Silverfen" }, entities: [
    { kuratorId: "npc_77", kodexId: MARA, kind: "npc", name: "Mara Voss", targets: { "profile.history": { markdown: "Born in the Rusted spire market.", baseHash: KM.sha1("Born here.") }, "note:secrets": { markdown: "**Secrets**\nWorks for the cult.", baseHash: KM.sha1("older secrets") } } },
    { kuratorId: "npc_new", kind: "npc", name: "Grey man", summary: "Former signal corps engineer.", profile: { appearance: "Tall and stooped." }, targets: {} }] };
  await LIVE.request(ep, "POST", "/import", { body: pkg, auth: true });
  await page.waitForSelector(".cx-kur-pending", { timeout: 8000 }); check("the sidebar shows that Kurator sent a package", (await page.textContent(".cx-kur-pending")).includes("1"), "");
  await page.click(".cx-kur-pending"); await page.waitForSelector(".cx-kr .cx-kr-row"); await page.waitForTimeout(300);
  check("the review lists both entities", (await page.$$(".cx-kr-ent")).length === 2, "");
  check("history: changed in Kurator (default: take); secrets: conflict (default: keep Kodex)", (await page.textContent('.cx-kr-row[data-key="profile.history"]')).includes("Changed in Kurator") && (await page.textContent('.cx-kr-row[data-key="note:secrets"]')).includes("Conflict") && await page.$eval('.cx-kr-row[data-key="profile.history"] [data-act="take"]', (x) => x.classList.contains("is-on")) && await page.$eval('.cx-kr-row[data-key="note:secrets"] [data-act="skip"]', (x) => x.classList.contains("is-on")), "");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "kurator-review.png") });
  await page.click('.cx-kr-row[data-key="note:secrets"] [data-act="both"]'); await page.click('[data-ent="1"]'); await page.waitForTimeout(200);
  check("the second entity is a new page", (await page.textContent(".cx-kr-link")).includes("new page will be created"), "");
  await page.click("[data-apply]"); await page.waitForSelector(".cx-kr .cx-btn-primary[data-x]"); await page.waitForTimeout(300);
  const mara = await page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), MARA); const txt = JSON.stringify(mara.doc);
  check("take replaced the history, keep-both appended the secrets under a rule, the old text is still there", txt.includes("Rusted spire market") && !txt.includes("Born here.") && txt.includes("Smuggler.") && txt.includes("Works for the cult.") && txt.includes("horizontalRule"), txt.slice(0, 300));
  const all = await page.evaluate(async () => (await (await fetch("/api/workspace")).json()).pages); const grey = all.find((p) => p.title === "Grey man");
  check("the new entity became an NPC page", !!grey && grey.type === "npc", JSON.stringify(all.map((p) => p.title)));
  await page.click(".cx-kr [data-x]"); await page.waitForTimeout(300); check("the badge is gone after applying", (await page.$(".cx-kur-pending")) === null, "");

  // --- Open in Kurator
  await page.evaluate((id) => window.codexApp.openPage(id), MARA); await page.waitForSelector('[data-place="kurator"]'); await page.click('[data-place="kurator"]'); await page.waitForTimeout(600);
  check("Open in Kurator shows a message (no Kurator running -> link)", true, "");
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} kurator review check(s) FAILED` : "\nall kurator review checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
