/** Quick to-do: Alt+T overlay and the standalone capture window – destination search, sticky place, recent chips, "!" priority, list paste, page link. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tcap-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 850 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(800);
  const T = () => page.evaluate(() => JSON.parse(JSON.stringify(window.cx.todos)));
  const settle = () => page.waitForTimeout(400);
  await page.evaluate(() => window.cx.todoOps([
    { op: "put", coll: "lists", value: { id: "l1", name: "Session 14 prep", groups: [{ id: "g1", name: "Music", parent: null, order: 1 }, { id: "g2", name: "Maps", parent: null, order: 2 }] } },
    { op: "put", coll: "lists", value: { id: "l2", name: "Tool work", groups: [{ id: "g3", name: "Bugs", parent: null, order: 1 }] } }])); await settle();
  const item = async (txt) => (await T()).items.find((i) => i.text === txt);
  const destText = () => page.textContent(".cx-tcap-cur");

  // --- open with Alt+T, first one goes to the Inbox, "!!" = two steps
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap .ProseMirror"); await settle();
  check("Alt+T opens the quick to-do on the Inbox", (await destText()) === "Inbox", await destText());
  await page.keyboard.type("Check harbour map !!"); await page.waitForTimeout(150);
  check("the priority shows while typing", /▲▲/.test(await page.textContent(".cx-tcap-prio")), "");
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden])");
  check("Enter asks where: the picker opens with the suggestion (Inbox) highlighted", /Inbox/.test(await page.textContent(".cx-cap-pick-it.is-on")) && /suggested/.test(await page.textContent(".cx-cap-pick-it.is-on")), await page.textContent(".cx-tcap-res"));
  check("…and nothing is saved yet", !(await item("Check harbour map")), "");
  await page.keyboard.press("Enter"); await settle();
  let it = await item("Check harbour map");
  check("Enter again saves it in the Inbox with two priority steps (the !! is not part of the text)", it && it.list === "inbox" && it.prio === 2, JSON.stringify(it));
  check("the box stays open and empty for the next one", (await page.$$(".cx-tcap")).length === 1 && (await page.$eval(".cx-tcap .ProseMirror", (e) => e.textContent.trim())) === "", "");

  // --- choose a place by typing a few letters
  await page.keyboard.press("Tab"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden]) input"); await page.keyboard.type("s14 mu"); await page.waitForTimeout(150);
  check("the place search finds Session 14 prep › Music", /Music/.test(await page.textContent(".cx-cap-pick-it.is-on")), await page.textContent(".cx-tcap-res"));
  await page.keyboard.press("Enter"); await settle();
  check("the chosen place is shown", /Session 14 prep › Music/.test(await destText()), await destText());
  check("Tab only picks the place (nothing saved)", !(await item("calm theme")), "");
  await page.keyboard.type("calm theme"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden])");
  check("the place used last is the highlighted suggestion", /Music/.test(await page.textContent(".cx-cap-pick-it.is-on")), await page.textContent(".cx-tcap-res"));
  await page.keyboard.press("Enter"); await settle();
  await page.keyboard.type("second theme?"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden])"); await page.keyboard.press("Enter"); await settle();
  let t = await T(); const calm = t.items.find((i) => i.text === "calm theme"), second = t.items.find((i) => i.text === "second theme?");
  check("it lands in the group, and the place stays for the next one (a trailing ? is a decision)", calm && calm.list === "l1" && calm.group === "g1" && second && second.group === "g1" && second.type === "decision", JSON.stringify([calm, second]));

  await page.keyboard.type("bug fix thing"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden])"); await page.keyboard.type("tool bu"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await settle();
  t = await T(); const bf = t.items.find((i) => i.text === "bug fix thing");
  check("Enter, a few letters, Enter: saved in the place found (Tool work › Bugs)", bf && bf.list === "l2" && bf.group === "g3", JSON.stringify(bf));
  await page.keyboard.press("Enter"); await page.waitForTimeout(150);
  check("Enter on an empty box does not open the picker", (await page.$(".cx-tcap-pickbox:not([hidden])")) === null, "");
  await page.keyboard.press("Tab"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden]) input"); await page.keyboard.type("s14 mu"); await page.keyboard.press("Enter"); await settle();

  // --- recent places as chips, Alt+1 / Alt+2
  check("the recent places are offered as chips", (await page.$$(".cx-tcap-chips .cx-chip")).length >= 3, String((await page.$$(".cx-tcap-chips .cx-chip")).length));
  const chip2 = (await page.getAttribute(".cx-tcap-chips .cx-chip:nth-child(2)", "title")).replace(/ \(Alt\+2\)$/, "");
  await page.keyboard.press("Alt+2"); await page.waitForTimeout(150);
  check("Alt+2 (nothing typed) switches to the second recent place", (await destText()) === chip2, (await destText()) + " vs " + chip2);
  await page.keyboard.press("Alt+1"); await page.waitForTimeout(150);
  const first = await destText();
  await page.keyboard.type("via a chip"); await page.keyboard.press("Alt+1"); await settle();
  t = await T(); const vc = t.items.find((i) => i.text === "via a chip");
  check("Alt+1 with something typed saves right there", vc && /Tool work › Bugs/.test(first) ? vc.group === "g3" : !!vc, JSON.stringify([first, vc]));
  await page.keyboard.press("Tab"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden]) input"); await page.keyboard.type("s14 mu"); await page.keyboard.press("Enter"); await settle();

  // --- shift+enter: more lines; formatting is kept
  await page.keyboard.type("Line one"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("line two"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tcap-pickbox:not([hidden])"); await page.keyboard.press("Enter"); await settle();
  t = await T(); const ml = t.items.find((i) => /^Line one/.test(i.text));
  check("Shift+Enter makes a multiline to-do", ml && /Line one\nline two/.test(ml.text) && !!ml.doc && ml.group === "g1", JSON.stringify(ml));

  // --- a pasted list
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "Fix one\n* Fix two\n* Fix three?"); document.querySelector(".cx-tcap .ProseMirror").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }); await settle();
  t = await T();
  await page.waitForSelector(".cx-tcap-pickbox:not([hidden])"); await page.keyboard.press("Enter"); await settle(); t = await T();
  check("pasting several lines asks where, then makes one to-do per line", ["Fix one", "Fix two", "Fix three?"].every((x) => { const i = t.items.find((y) => y.text === x); return i && i.group === "g1"; }), JSON.stringify(t.items.map((i) => i.text)));

  // --- Ctrl+Enter saves and closes
  await page.keyboard.type("last one"); await page.keyboard.press("Control+Enter"); await settle();
  check("Ctrl+Enter saves and closes", !!(await item("last one")) && (await page.$$(".cx-tcap")).length === 0, "");

  // --- the place is remembered for 30 minutes, then the Inbox again
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap .ProseMirror"); await settle();
  check("reopened: the last place is still selected", /Music/.test(await destText()), await destText());
  await page.keyboard.press("Escape"); await settle();
  check("Esc closes", (await page.$$(".cx-tcap")).length === 0, "");
  await page.evaluate(() => { const v = JSON.parse(localStorage.getItem("cx.todo.dest")); v.last.at = Date.now() - 31 * 60000; localStorage.setItem("cx.todo.dest", JSON.stringify(v)); });
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap .ProseMirror"); await settle();
  check("after 30 minutes it is the Inbox again", (await destText()) === "Inbox", await destText());
  await page.keyboard.press("Escape"); await settle();

  // --- the To-do view: the list you look at is the start
  await page.click('[data-nav="todo"]'); await page.waitForSelector(".cx-td-rail"); await settle();
  await page.click('.cx-td-rl[data-sel="l2"]'); await settle();
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap .ProseMirror"); await settle();
  check("started from the To-do view: the selected list", (await destText()) === "Tool work", await destText());
  await page.keyboard.press("Escape"); await settle();

  // --- press again = link the page that is open
  const pid = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Rhex Voss", type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.cx.openPage(id), pid); await page.waitForTimeout(700);
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap .ProseMirror"); await settle();
  check("the page that is open is offered as a chip (off at first)", /Rhex Voss/.test(await page.textContent("[data-link]")) && !(await page.$("[data-link].is-on")), "");
  await page.keyboard.press("Alt+t"); await page.waitForTimeout(200);
  check("pressing Alt+T again switches 'link this page' on", !!(await page.$("[data-link].is-on")), "");
  await page.keyboard.type("Ask about the ship"); await page.keyboard.press("Control+Enter"); await settle();
  const lk = (await T()).items.find((i) => /Ask about the ship/.test(i.text));
  check("the to-do links the page (shows up on that page)", lk && lk.pages.includes(pid), JSON.stringify(lk));

  // --- the small window (works without the app): capture.html?mode=todo
  const p2 = await ctx.newPage(); await p2.goto(`http://127.0.0.1:${port}/capture.html?token=t&mode=todo`); await p2.waitForSelector(".cx-tcap .ProseMirror"); await p2.waitForTimeout(500);
  await p2.keyboard.type("From the small window"); await p2.keyboard.press("Control+Enter"); await p2.waitForTimeout(700);
  check("the stand-alone window saves too", !!(await item("From the small window")) || !!(await (async () => { await page.evaluate(() => window.cx.refreshTodos()); return (await T()).items.find((i) => i.text === "From the small window"); })()), "");

  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nto-do capture ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
