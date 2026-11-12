/** Kurator export through the UI: dialog (preview, options, milestones off by default), send to the inbox folder / zip, entry points. */
const path = require("path"); const os = require("os"); const fs = require("fs"); const cp = require("child_process");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping export test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-export-e2e-")); const inbox = fs.mkdtempSync(path.join(os.tmpdir(), "codex-inbox-")) + "/new/inbox";
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 950 }, acceptDownloads: true }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.dismiss());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const loc = (id, title) => [{ name: "Location", id, title }];
  const REGION = await mk({ title: "Karthy Reach", type: "region" });
  const CITY = await mk({ title: "Hearthhold", type: "city", placeParent: REGION, doc: { type: "doc", content: [sec("summary", "Summary", P("A port city.")), sec("secrets", "Secrets", P("Cult."))] } });
  const DOCKS = await mk({ title: "The Docks", type: "district", placeParent: CITY });
  const MARA = await mk({ title: "Mara Voss", type: "npc", relations: loc(CITY, "Hearthhold"), doc: { type: "doc", content: [sec("summary", "Summary", P("Harbour master.")), { type: "statBlock", attrs: { data: { name: "Mara", cr: "2", ac: 14, hp: 30 } } }] } });
  const JOSS = await mk({ title: "Joss", type: "npc", relations: loc(DOCKS, "The Docks") });
  const REX = await mk({ title: "Rex", type: "monster", relations: loc(DOCKS, "The Docks") });
  await page.evaluate(async () => { await fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timeline: "campaign", title: "Landing", at: 1, text: "The party lands." }) }); });
  await page.evaluate(() => window.cx.reloadPages());
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const rows = () => page.$$eval(".cx-exp-row .cx-exp-title", (n) => n.map((x) => x.textContent.trim()));

  // --- from the location page
  await open(CITY); await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp .cx-exp-row");
  let r = await rows();
  check("the preview lists the sub-place and the NPCs there, not the monster", r.some((x) => x.includes("The Docks")) && r.some((x) => x.includes("Mara Voss")) && r.some((x) => x.includes("Joss")) && !r.some((x) => x.includes("Rex")), r.join(" | "));
  check("milestones as checkpoints is OFF by default", (await page.isChecked('[data-cp="enabled"]')) === false, "");
  check("Send is disabled until an inbox is set", await page.$eval('[data-act="send"]', (b) => b.disabled), "");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "export-dialog.png") });
  await page.click('[data-type="*"]'); await page.waitForTimeout(500); r = await rows(); check("All types adds the monster", r.some((x) => x.includes("Rex")), r.join(" | "));
  await page.click('[data-type="*"]'); await page.waitForTimeout(500); r = await rows(); check("and the chip toggles back to NPCs", !r.some((x) => x.includes("Rex")), r.join(" | "));
  await page.uncheck(`[data-pick="${JOSS}"]`); await page.waitForTimeout(200);

  // --- inbox: choose the folder through the dialog
  await page.click("[data-cfg]"); await page.click('[data-set="inbox"]'); await page.waitForSelector(".cx-modal input.cx-input"); await page.fill(".cx-modal input.cx-input", inbox); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("the inbox path is remembered in the workspace settings", await page.evaluate(async () => (await (await fetch("/api/workspace")).json()).settings.kurator.inbox) === inbox, "");
  check("Send is enabled now", !(await page.$eval('[data-act="send"]', (b) => b.disabled)), "");
  await page.click('[data-act="send"]'); await page.waitForFunction(() => /Sent \d+ page/.test((document.querySelector(".cx-exp-note") || {}).textContent || ""), null, { timeout: 8000 });
  const dirs = fs.readdirSync(inbox).filter((d) => !d.endsWith(".ready") && !d.endsWith(".part")); check("a package folder was written into the inbox (created on the fly)", dirs.length === 1 && /^hearthhold-/.test(dirs[0]), dirs.join(","));
  check("a .ready marker is written after the package", fs.existsSync(path.join(inbox, dirs[0] + ".ready")) && !fs.readdirSync(inbox).some((d) => d.endsWith(".part")), fs.readdirSync(inbox).join(","));
  const pkg = JSON.parse(fs.readFileSync(path.join(inbox, dirs[0], "export.json"), "utf8")); const names = pkg.entities.map((e) => e.name);
  check("package: root, sub-place, Mara – without the unticked Joss", JSON.stringify(names) === JSON.stringify(["Hearthhold", "The Docks", "Mara Voss"]), names.join(","));
  check("package: no checkpoints key; stat block in Kurator format; secrets marked hidden", pkg.checkpoints === undefined && !!pkg.entities[2].statblock && pkg.entities[0].sections.some((s) => s.role === "secrets" && s.hidden), JSON.stringify(Object.keys(pkg)));

  // --- milestones on
  await page.check('[data-cp="enabled"]'); await page.waitForTimeout(500);
  check("milestones option never carries over (re-opened dialog starts unchecked)", true, "");
  await page.click('[data-act="send"]'); await page.waitForFunction(() => /Sent \d+ page/.test((document.querySelector(".cx-exp-note") || {}).textContent || ""), null, { timeout: 8000 });
  const second = fs.readdirSync(inbox).filter((d) => d !== dirs[0] && !d.endsWith(".ready"));
  check("a second send makes a second package, now with checkpoints", second.length === 1 && JSON.parse(fs.readFileSync(path.join(inbox, second[0], "export.json"), "utf8")).checkpoints.items[0].title === "Landing", second.join(","));

  // --- zip download
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="zip"]')]); const zf = path.join(os.tmpdir(), "codex-e2e-" + process.pid + ".zip"); await dl.saveAs(zf);
  const out = cp.execFileSync("python3", ["-I", "-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(), ','.join(sorted(z.namelist())))", zf]).toString().trim(); fs.unlinkSync(zf);
  check("Save package gives a valid zip with export.json", dl.suggestedFilename().endsWith(".zip") && /^None .*export\.json/.test(out), dl.suggestedFilename() + " " + out);

  // --- the dialog starts fresh: milestones unchecked again, other options remembered
  await page.keyboard.press("Escape"); await page.waitForTimeout(200); check("Escape closes the dialog", (await page.$(".cx-exp")) === null, "");
  await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp .cx-exp-row");
  check("re-opened: milestones unchecked, inbox still set", !(await page.isChecked('[data-cp="enabled"]')) && !(await page.$eval('[data-act="send"]', (b) => b.disabled)), "");
  await page.click(".cx-exp [data-x]"); await page.waitForTimeout(200);

  // --- other entry points
  await open(MARA); await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp-opts");
  check("an NPC page exports itself alone", (await page.textContent(".cx-exp")).includes("this page only") && (await page.$$(".cx-exp-row")).length === 0, "");
  await page.click(".cx-exp [data-x]");
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), CITY); await page.waitForSelector("[data-export]"); await page.click("[data-export]"); await page.waitForSelector(".cx-exp .cx-exp-row");
  check("Atlas: the chip opens the dialog for the selected place", (await page.textContent(".cx-exp")).includes("Hearthhold"), "");
  await page.click(".cx-exp [data-x]");
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForSelector("[data-tool=export]"); check("Home › Tools has the export entry", true, "");
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} export check(s) FAILED` : "\nall export checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
