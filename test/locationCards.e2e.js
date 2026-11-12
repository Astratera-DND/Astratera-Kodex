/** Location cards: a place written inside a place (nested cards), NPC cards in them, export tree, quotes -> Dialog with Resolve selection (Alt+R). */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping location card test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-loccards-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 1100 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.dismiss());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await (await fetch("/api/page/" + id)).json()), id);
  const metaOf = (title) => page.evaluate((t) => [...window.cx.pages.values()].find((p) => p.title === t) || null, title);
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const slash = async (cmd, name) => { await page.keyboard.type("/" + cmd); await page.waitForTimeout(450); await page.keyboard.press("Enter"); if (name) { await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", name); await page.keyboard.press("Enter"); } await page.waitForTimeout(900); };
  const focusIn = async (sel) => { await page.evaluate((sel) => { const e = document.querySelector(sel + " .ProseMirror").editor; e.commands.focus("end"); }, sel); await page.waitForTimeout(250); };

  const GATE = await mk({ title: "Liminal Gate", type: "city" }); await page.evaluate(() => window.cx.reloadPages()); await open(GATE);
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.commands.focus("end"); }); await page.waitForTimeout(250);
  await page.keyboard.type("Gate text."); await page.keyboard.press("Enter");
  await slash("location card", "Hospital");
  const hosp = await metaOf("Hospital");
  check("a location card creates a place page inside this place (Atlas hierarchy)", hosp && hosp.placeParent === GATE && hosp.type === "district" && hosp.placed === true, JSON.stringify(hosp));
  check("its card opens in Full mode, ready to write", (await page.$$eval('.cx-pcard[data-mode="full"]', (n) => n.length)) === 1 && (await page.$eval(".cx-pcard", (n) => n.dataset.kind)) === "place", "");

  // inside the Hospital card: an NPC card (Location = Hospital, not the Gate) and a location card
  await focusIn(".cx-pcard .cx-pc-body"); await page.keyboard.type("White corridors."); await page.keyboard.press("Enter");
  await slash("npc card", "Doctor");
  const doc = await metaOf("Doctor"); const dp = doc && await get(doc.id);
  check("an NPC card made inside the Hospital card belongs to the Hospital", dp && dp.relations.some((r) => r.name === "Location" && r.id === hosp.id) && !dp.relations.some((r) => r.id === GATE), JSON.stringify(dp && dp.relations));
  await page.evaluate(() => { const ed = document.querySelector(".cx-pcard .cx-pc-body .ProseMirror").editor; ed.commands.focus("end"); }); await page.waitForTimeout(200);
  await page.keyboard.press("Enter"); await slash("location card", "Patient Room");
  const room = await metaOf("Patient Room");
  check("a location card inside a location card is a sub-place of that place", room && room.placeParent === hosp.id && room.type === "venue", JSON.stringify(room));
  check("cards nest on the page: Hospital > Patient Room", (await page.$$eval(".cx-pcard .cx-pcard", (n) => n.length)) >= 1, "");
  // inside the Patient Room card: the Doctor again (existing page) + a new Nurse
  const roomCard = '.cx-pcard .cx-pcard[data-pid="' + room.id + '"] .cx-pc-body';
  await focusIn(roomCard); await page.keyboard.type("A bed."); await page.keyboard.press("Enter");
  await page.keyboard.type("/page card"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("Doctor"); await page.waitForTimeout(300); await page.keyboard.press("Enter"); await page.waitForTimeout(900);
  await focusIn(roomCard); await page.keyboard.press("Enter"); await slash("npc card", "Nurse");
  const nurse = await metaOf("Nurse"); const np = nurse && await get(nurse.id);
  check("Nurse made in the Patient Room card is located there", np && np.relations.some((r) => r.id === room.id), JSON.stringify(np && np.relations));
  check("three levels deep on one page", (await page.$$eval(".cx-pcard .cx-pcard .cx-pcard", (n) => n.length)) >= 2, "");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "loc-cards.png"), fullPage: true });
  await page.waitForTimeout(1500);

  // export: tree + presence
  const plan = await page.evaluate(async (id) => (await fetch("/api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, format: "json" }) })).json(), GATE);
  const E = (n) => plan.entities.find((e) => e.name === n);
  check("the export knows the structure: Gate > Hospital > Patient Room", E("Hospital").parentId === GATE && E("Patient Room").parentId === hosp.id && E("Liminal Gate").children.includes(hosp.id), JSON.stringify(plan.groups));
  check("Doctor is present in Hospital and in the Patient Room, Nurse only in the room", E("Hospital").presentHere.includes(doc.id) && E("Patient Room").presentHere.includes(doc.id) && E("Patient Room").presentHere.includes(nurse.id) && !E("Hospital").presentHere.includes(nurse.id), JSON.stringify([E("Hospital").presentHere, E("Patient Room").presentHere]));

  // quotes: in an NPC card (owner = that NPC) – select the quote, Alt+R
  const docCard = '.cx-pcard[data-pid="' + doc.id + '"] .cx-pc-body';
  await page.waitForSelector(docCard); await focusIn(docCard); await page.keyboard.press("Enter"); await page.keyboard.type("He nods slowly."); await page.keyboard.press("Enter"); await page.keyboard.type("\"Breathe in.\""); await page.keyboard.press("Enter"); await page.keyboard.type("„Atme aus.“");
  await page.evaluate((sel) => { const e = document.querySelector(sel + " .ProseMirror").editor; let from = null; e.state.doc.descendants((n, pos) => { if (from == null && n.type.name === "paragraph" && n.textContent.includes("Breathe in")) from = pos + 1; }); e.commands.setTextSelection({ from, to: e.state.doc.content.size - 1 }); }, docCard); await page.waitForTimeout(200);
  await page.keyboard.press("Alt+r"); await page.waitForTimeout(1500);
  const dd = JSON.stringify((await get(doc.id)).doc);
  check("quotes selected inside an NPC card become a Dialog section in that card", /"role":"dialog"/.test(dd) && /Breathe in/.test(dd) && /Atme aus/.test(dd) && /He nods slowly/.test(dd), dd.slice(0, 600));
  const top = (await get(doc.id)).doc.content; const dialog = top.find((n) => n.type === "toggle" && n.attrs.role === "dialog");
  check("both lines in one section where they were, no speaker needed (it is the NPC's own card)", dialog && !dialog.attrs.who && dialog.content.length === 3 && !top.some((n) => n.type === "paragraph" && JSON.stringify(n).includes("Breathe")) && top.findIndex((n) => JSON.stringify(n).includes("He nods")) < top.indexOf(dialog), JSON.stringify(top).slice(0, 500));
  check("the toast says so", (await page.textContent(".cx-toast, .cx-toasts")).match(/→ (.* › )?Dialog/), await page.textContent(".cx-toast, .cx-toasts"));

  // quotes in a location page next to an NPC card: asked whose they are (the card above is the default)
  await open(GATE); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(600);
  await page.evaluate((id) => { const e = window.codexApp.view.editor; e.commands.focus("end"); }, doc.id);
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.chain().focus("end").insertContent([{ type: "paragraph", content: [{ type: "text", text: "\"Next patient, please.\"" }] }]).run(); });
  await page.waitForTimeout(300);
  await page.evaluate(() => { const e = window.codexApp.view.editor; const { doc } = e.state; let last = null; doc.descendants((n, pos) => { if (n.type.name === "paragraph" && n.textContent.includes("Next patient")) last = { pos, n }; }); e.commands.setTextSelection({ from: last.pos + 1, to: last.pos + last.n.nodeSize - 1 }); });
  // no NPC card on the Gate page itself yet -> asks to choose a page
  await page.keyboard.press("Alt+r"); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("Doctor"); await page.waitForTimeout(300); await page.keyboard.press("Enter"); await page.waitForTimeout(1500);
  const gd = (await get(GATE)).doc; const gsec = gd.content.find((n) => n.type === "toggle" && n.attrs.role === "dialog");
  check("a quote on a non-NPC page stays there as a Dialog section assigned to the NPC that was picked", gsec && gsec.attrs.who === doc.id && /Next patient/.test(JSON.stringify(gsec)) && !/Next patient/.test(JSON.stringify((await get(doc.id)).doc)), JSON.stringify(gd).slice(0, 400));
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} location card check(s) FAILED` : "\nall location card checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
