/** History entries written as toggles ("980-900 Jahre - Druck" with the bullets folded inside): one event with the toggle's content, marked, chip shows the range, edits flow through. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-livetg-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const UL = (items) => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [P(t)] })) });
  const TG = (title, ...body) => ({ type: "toggle", attrs: { open: true, level: 0 }, content: [P(title), ...body] });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const folk = await mk({ title: "Iron Faith", type: "folk", doc: { type: "doc", content: [sec("history", "Historie",
    TG("980-900 Jahre - Druck", UL(["Zogen sich nach Rift in Asteroidenhöhlen zurück", "unterirdischen Industriekomplexen", "Erklären sich für unabhängig", "Kompletter Außenkontakt verloren"]), { type: "blockquote", content: [P("Das Universum hört nicht zu")] }, UL(["Beginn Schmiede Doktrin"]), { type: "blockquote", content: [P("Nur was arbeitet, bleibt")] }),
    TG("900 - 800 Jahre - Form", UL(["Die Hallen wachsen"])))] } });
  await page.evaluate(async () => { const r = await fetch("/api/timelines"); const d = await r.json(); const tl = d.timelines.find((t) => t.id === "history"); await fetch("/api/timelines/history", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tracks: [...tl.tracks, { id: "iron", name: "Iron Faith", color: "orange" }] }) }); await window.cx.refreshTimelines(); });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, folk); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(700);
  const select = (a, z) => page.evaluate(({ a, z }) => { const ed = window.codexApp.view.editor; let from = null, to = null; ed.state.doc.descendants((n, pos) => { if (n.isTextblock) { const t = n.textContent; if (from == null && t.startsWith(a)) from = pos + 1; if (t.startsWith(z)) to = pos + 1 + n.content.size; } }); ed.commands.setTextSelection({ from, to }); const r = ed.view.coordsAtPos(from); const el = ed.view.domAtPos(from).node; (el.nodeType === 3 ? el.parentElement : el).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.bottom - 2 })); }, { a, z });
  // like the screenshot: from the toggle title to the last quote inside it
  await select("980-900", "Nur was arbeitet"); await page.waitForSelector(".cx-menu-item"); await page.click(".cx-menu-item:has-text('Add to timeline')"); await page.waitForSelector(".cx-hist");
  check("line mode: ONE entry for the toggle", (await page.$$(".cx-hist-row")).length === 1, String((await page.$$(".cx-hist-row")).length));
  const row = await page.$eval(".cx-hist-row", (r) => ({ title: r.querySelector("[data-k=title]").value, mode: r.querySelector(".cx-kind.is-on").dataset.m, at: r.querySelector("[data-k=at]").value, to: (r.querySelector("[data-k=to]") || {}).value }));
  check("title Druck, range 980 → 900 years ago", row.title === "Druck" && row.mode === "range" && row.at === "980 years ago" && row.to === "900 years ago", JSON.stringify(row));
  check("the track named like the page is preselected", (await page.inputValue("[name=track]")) === "iron", "");
  await page.click(".cx-hist button[type=submit]"); await page.waitForTimeout(900);
  const evs = await page.evaluate(() => window.cx.tl.events.filter((e) => e.origin)); const ev = evs[0];
  check("one linked event on the track", evs.length === 1 && ev.track === "iron" && ev.at === -980 && ev.to === -900 && ev.origin.link && ev.title === "Druck", JSON.stringify(evs.map((e) => [e.title, e.at, e.to, e.track])));
  const dj = JSON.stringify(ev.doc || {});
  check("the event text holds ALL the lines (bullets, quotes) with their formatting", ["Asteroidenhöhlen", "Industriekomplexen", "Außenkontakt", "Universum hört nicht zu", "Schmiede Doktrin", "Nur was arbeitet"].every((w) => dj.includes(w)) && /bulletList/.test(dj) && /blockquote/.test(dj) && !dj.includes("980-900"), dj.slice(0, 300));
  check("the title line is not repeated inside the text", !/"980-900/.test(dj), "");
  check("the toggle is marked, the second one is not", (await page.$$(".cx-prose .cx-xl.cx-xl-tl")).length === 1 && (await page.$$(".cx-prose .cx-xl-chip")).length === 1, String((await page.$$(".cx-prose .cx-xl.cx-xl-tl")).length));
  const chip = await page.$eval(".cx-xl-chip", (c) => c.textContent); check("the chip shows the time range", /980/.test(chip) && /900/.test(chip) && /years ago/.test(chip), chip);
  // edit one bullet on the page: the event follows
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = null; ed.state.doc.descendants((n, p) => { if (pos == null && n.isTextblock && n.textContent === "Erklären sich für unabhängig") pos = p + 1 + n.content.size; }); ed.chain().focus().setTextSelection(pos).insertContent(" und frei").run(); });
  await page.waitForTimeout(2500);
  const ev2 = await page.evaluate(async () => { await window.cx.refreshTimelines(); return window.cx.tl.events.find((e) => e.origin); });
  check("editing a bullet on the page updates the event", /und frei/.test(JSON.stringify(ev2.doc)), JSON.stringify(ev2.doc).slice(0, 200));
  // folding the toggle does not count as a change
  const h1 = ev2.origin.h; await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = null; ed.state.doc.descendants((n, p) => { if (pos == null && n.type.name === "toggle" && !n.attrs.role && n.textContent.startsWith("980")) pos = p; }); const n = ed.state.doc.nodeAt(pos); ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, open: false })); }); await page.waitForTimeout(2000);
  const ev3 = await page.evaluate(async () => { await window.cx.refreshTimelines(); return window.cx.tl.events.find((e) => e.origin); }); check("folding the toggle keeps the same hash", ev3.origin.h === h1, h1 + " vs " + ev3.origin.h);
  // both toggles at once → two entries
  await page.evaluate(async () => { const ed = window.codexApp.view.editor; ed.view.dispatch(ed.state.tr); });
  // the link bar looks like an event block: track colour, where it lives, Edit
  const rowInfo = await page.$eval(".cx-xl-chiprow", (r) => ({ ref: (r.querySelector(".cx-xl-ref") || {}).textContent, edit: !!r.querySelector(".cx-xl-edit"), xl: r.style.getPropertyValue("--xl") }));
  check("the link shows timeline · track, an Edit button and the track colour", /Universe history · Iron Faith/.test(rowInfo.ref) && rowInfo.edit && /orange/.test(rowInfo.xl), JSON.stringify(rowInfo));
  await page.click(".cx-xl-edit"); await page.waitForSelector(".cx-modal"); check("Edit opens the event", /Druck/.test(await page.inputValue(".cx-modal input")), ""); await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  // title first ("Isolation: 1050-900 Jahre zuvor") and "200 - Heute": the entry is found, linked and marked all the same
  const folk2 = await mk({ title: "Shardborn Enclave", type: "folk", doc: { type: "doc", content: [sec("history", "Historie",
    TG("Isolation: 1050-900 Jahre zuvor", UL(["kleine Handelnetzwerke", "kleine Konvois", "Keine Fraktion, nur Personen die noch Routen kannten"])),
    TG("200 - Heute", UL(["Immer mehr Splittergruppen bildeten sich"])),
    TG("Die große Stille", UL(["Niemand weiß wann"])))] } });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage("home"); await new Promise((r) => setTimeout(r, 250)); window.codexApp.openPage(id); }, folk2); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(800);
  const add = async (a, z) => { await select(a, z); await page.waitForSelector(".cx-menu-item"); await page.click(".cx-menu-item:has-text('Add to timeline')"); await page.waitForSelector(".cx-hist"); const r = await page.$eval(".cx-hist-row", (r) => ({ title: r.querySelector("[data-k=title]").value, at: r.querySelector("[data-k=at]").value, to: (r.querySelector("[data-k=to]") || {}).value })); const sub = await page.textContent(".cx-hist-sub"); const keep = !!(await page.$("[name=keep]")); await page.click(".cx-hist button[type=submit]"); await page.waitForTimeout(900); return { ...r, sub, keep }; };
  const iso = await add("Isolation", "Keine Fraktion");
  check("title first: read as one entry (title Isolation, 1050 → 900 years ago), offered as a live link", iso.title === "Isolation" && iso.at === "1050 years ago" && iso.to === "900 years ago" && iso.keep && /everything below it/.test(iso.sub), JSON.stringify(iso));
  let marks = await page.$$eval(".cx-prose .cx-xl.cx-xl-tl", (e) => e.map((x) => x.textContent.slice(0, 12))); check("…and its toggle is marked on the page", marks.length === 1 && /Isolation/.test(marks[0]), marks.join());
  const isoEv = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "Isolation")); check("…the event has the bullets and is linked", isoEv && isoEv.origin.link && /Konvois/.test(JSON.stringify(isoEv.doc)) && !/1050/.test(JSON.stringify(isoEv.doc)), JSON.stringify(isoEv || {}).slice(0, 300));
  const heute = await add("200 - Heute", "Immer mehr");
  check("'200 - Heute': 200 years ago → now, linked", heute.at === "200 years ago" && /now/i.test(heute.to || "") && heute.keep, JSON.stringify(heute));
  marks = await page.$$eval(".cx-prose .cx-xl.cx-xl-tl", (e) => e.length); check("…marked as well", marks === 2, String(marks));
  const still = await add("Die große Stille", "Niemand weiß");
  check("no year at all: still one linked entry (the time is set in the dialog)", still.keep && /Die große Stille/.test(still.title), JSON.stringify(still));
  marks = await page.$$eval(".cx-prose .cx-xl.cx-xl-tl", (e) => e.length); check("…marked as well", marks === 3, String(marks));
  // editing the title-first line later keeps the time in sync
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = null; ed.state.doc.descendants((n, p) => { if (pos == null && n.isTextblock && n.textContent.startsWith("Isolation: 1050")) pos = p + 1; }); ed.chain().focus().setTextSelection({ from: pos + 11, to: pos + 15 }).insertContent("1100").run(); }); await page.waitForTimeout(2500);
  const isoEv2 = await page.evaluate(async () => { await window.cx.refreshTimelines(); return window.cx.tl.events.find((e) => e.title === "Isolation"); }); check("changing the year in a title-first line moves the event", isoEv2 && isoEv2.at === -1100 && isoEv2.to === -900, JSON.stringify([isoEv2 && isoEv2.at, isoEv2 && isoEv2.to]));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  check("no page errors", errs.length === 0, errs.join(" | "));
  console.log(failed ? `\n${failed} failed` : "\nlive link toggle ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
