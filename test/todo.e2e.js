/** To-do lists: create from a template, type / indent / decisions / headers, paste a messy list, done + auto-archive, drag to another list, calendar + top chip, "have you done that?", page links and page checkboxes. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-todo-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(800);
  const T = () => page.evaluate(() => JSON.parse(JSON.stringify(window.cx.todos)));
  const file = () => { const f = path.join(dir, "todos.json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };
  const settle = () => page.waitForTimeout(450);
  const ymd = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const mkPage = (title, content) => page.evaluate(async ([title, content]) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content } }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); return pg.id; }, [title, content]);

  // --- sidebar entry, empty state, new list from the template
  await page.click('[data-nav="todo"]'); await page.waitForSelector(".cx-td-rail"); await settle();
  check("sidebar has a To-do entry and the view opens on the Inbox", (await page.textContent(".cx-td-main h1")) === "Inbox", await page.textContent(".cx-td-main h1"));
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "sessions", value: { id: "s14", date: (() => { const d = new Date(); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); const t = new Date(d.getFullYear(), d.getMonth(), Math.min(d.getDate() + 9, last), 12); return t.toISOString().slice(0, 10); })(), title: "Session 14" } }])); await settle();
  { const n = new Date(); const away = Math.min(9, new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate() - n.getDate()); check("top chip: days to the next session", new RegExp((away === 1 ? "1 day|tomorrow" : away === 0 ? "today|0 days" : away + " days") + "[^]*Session 14", "i").test(await page.textContent("#btn-cal")), await page.textContent("#btn-cal")); }
  await page.click("[data-new]"); await page.waitForSelector(".cx-tdm-tpls");
  check("new list dialog offers the five templates + blank", (await page.$$(".cx-tdm-tpl")).length === 6, "");
  check("due defaults to the next session", (await page.inputValue("[data-due]")) === "s:s14", await page.inputValue("[data-due]"));
  await page.fill("[data-name]", "Session 14 prep"); await page.uncheck('[data-g="g_sfx"]'); await page.fill("[data-extra]", "Intro scene, Finale"); await page.click("[data-ok]"); await page.waitForSelector(".cx-td-list h1"); await settle();
  let t = await T(); const L = t.lists[0];
  check("list created from 'Session prep' with its colour", L && L.name === "Session 14 prep" && L.color === "purple" && L.templateId === "tpl_session", JSON.stringify(L && L.name));
  check("the unticked optional group is left out, the others + own groups are there", !L.groups.some((g) => g.name === "SFX") && L.groups.some((g) => g.name === "Music" && g.kind === "music") && L.groups.some((g) => g.name === "Finale"), JSON.stringify(L.groups.map((g) => g.name)));
  check("it follows the session date", L.due.mode === "session" && L.due.session === "s14", JSON.stringify(L.due));
  check("rail shows the list with the session", /Session 14 prep/.test(await page.textContent(".cx-td-rail")) && /Session 14/.test(await page.textContent(".cx-td-rail")), "");

  // --- typing items into the Music group
  const musicAdd = '.cx-td-group:has(.cx-td-gname:text-is("Music")) .cx-td-addin';
  await page.click(musicAdd); await page.keyboard.type("Epic boss theme"); await page.keyboard.press("Enter"); await settle();
  await page.keyboard.type("Rhex leitmotif?"); await page.keyboard.press("Enter"); await settle();
  await page.keyboard.type("Variants:"); await page.keyboard.press("Enter"); await settle();
  await page.keyboard.type("calm version"); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await settle(); await page.keyboard.press("Escape"); await settle();
  t = await T(); const mg = t.lists[0].groups.find((g) => g.name === "Music"); const mi = t.items.filter((i) => i.group === mg.id).sort((a, b) => a.order - b.order);
  check("typed items land in the group, in order", mi.map((i) => i.text).join("|") === "Epic boss theme|Rhex leitmotif?|Variants|calm version", mi.map((i) => i.text).join("|"));
  check("a trailing ? makes a decision, a trailing : a header", mi[1].type === "decision" && mi[2].type === "head", mi.map((i) => i.type).join());
  check("Tab indents (the item after a header)", mi[3].level === 1, String(mi[3].level));
  check("kind colour: the group has the music kind", mg.kind === "music", "");

  // --- done / later / focus
  await page.click('.cx-td-row:has-text("Epic boss theme") [data-act=chk]'); await settle(); t = await T();
  check("checking marks it done (and it folds into 'Done')", t.items.find((i) => i.text === "Epic boss theme").done === true && (await page.$$(".cx-td-row.is-done")).length === 0, "");
  await page.click('.cx-td-row:has-text("Rhex leitmotif") [data-act=now]'); await settle(); await page.click('[data-act=focus]'); await settle();
  check("Focus mode shows only the starred item", (await page.$$(".cx-td-row")).length === 1 && /Rhex leitmotif/.test(await page.textContent(".cx-td-row")), String((await page.$$(".cx-td-row")).length));
  await page.click('[data-act=focus]'); await settle();

  // --- paste a messy Notion list into the Inbox
  await page.click('.cx-td-rl[data-sel="inbox"]'); await page.waitForSelector(".cx-td-addin"); await settle();
  await page.click(".cx-td-addin");
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "Synod music + sfx?\n* DM Tool\n   * Blacklist not working anymore?\n   * ~~Log Musik~~\nSessionPrep:\nKompletter AKT 01\n* \n"); document.querySelector(".cx-td-addin").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }); await settle();
  t = await T(); const inbox = t.items.filter((i) => i.list === "inbox").sort((a, b) => a.order - b.order);
  check("paste: one item per line, indentation = level, ~~x~~ done, header, decision", inbox.map((i) => i.text + "|" + i.type + "|" + i.level + "|" + (i.done ? "d" : "")).join(";") === "Synod music + sfx?|decision|0|;DM Tool|task|0|;Blacklist not working anymore?|decision|1|;Log Musik|task|1|d;SessionPrep|head|0|;Kompletter AKT 01|task|0|", inbox.map((i) => i.text + "|" + i.type + "|" + i.level).join(";"));

  // --- drag an inbox item onto a list in the rail
  const src = '.cx-td-row:has-text("Kompletter AKT 01") .cx-td-grip'; await page.hover('.cx-td-row:has-text("Kompletter AKT 01")'); await page.dragAndDrop(src, '.cx-td-rl:has-text("Session 14 prep")'); await settle();
  t = await T(); check("drag onto a list in the rail moves the item there", t.items.find((i) => i.text === "Kompletter AKT 01").list === t.lists[0].id, JSON.stringify(t.items.find((i) => i.text === "Kompletter AKT 01")));

  // --- page link: the to-do shows on the page
  const pid = await mkPage("Rhex Voss", [{ type: "paragraph", content: [{ type: "text", text: "NPC" }] }, { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [{ type: "text", text: "Karte zeichnen" }] }] }, { type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Stats" }] }] }] }]);
  await page.evaluate(([pid]) => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "linked1", list: "inbox", text: "Rhex Stats einfügen ⟦" + pid + "⟧", type: "task" } }]), [pid]); await settle();
  check("a linked to-do shows as @Page in the list", /@Rhex Voss/.test(await page.textContent('.cx-td-row[data-id="linked1"]')), await page.textContent('.cx-td-row[data-id="linked1"]'));
  await page.evaluate((id) => window.cx.openPage(id), pid); await page.waitForSelector(".cx-pgtd-row"); await settle();
  check("…and on that page in 'To-do for this page'", /Rhex Stats einfügen/.test(await page.textContent(".cx-pgtd")), "");
  await page.click(".cx-pgtd-row [data-chk]"); await settle();
  check("checking it there marks it done and the panel empties", (await T()).items.find((i) => i.id === "linked1").done === true && (await page.$$(".cx-pgtd-row")).length === 0, "");

  // --- checkboxes written in pages
  await page.click('[data-nav="todo"]'); await page.waitForSelector(".cx-td-rail"); await page.click('.cx-td-rl[data-sel="pages"]'); await page.waitForSelector(".cx-td-row[data-pgkey]"); await settle();
  check("checkboxes of pages are listed (open ones)", (await page.textContent(".cx-td-main")).includes("Karte zeichnen") && !(await page.textContent(".cx-td-main")).includes("Stats"), "");
  await page.click('.cx-td-row[data-pgkey] [data-act=pgchk]'); await page.waitForTimeout(900);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "pages", pid + ".json"), "utf8")); check("ticking it here ticks it in the page file", saved.doc.content[1].content[0].attrs.checked === true, JSON.stringify(saved.doc.content[1].content[0].attrs));

  // --- calendar
  await page.click("#btn-cal"); await page.waitForSelector(".cx-tdcal"); await settle();
  check("calendar marks the session day (purple) and today", (await page.$$(".cx-tdcal-c.is-session")).length === 1 && (await page.$$(".cx-tdcal-c.is-today")).length === 1, "");
  check("the list that follows the session has its colour dot on that day", (await page.$$(".cx-tdcal-c.is-session i b")).length === 1, "");
  await page.click(".cx-tdcal-c.is-session"); await settle(); check("clicking the day lists the session and the list", /Session 14/.test(await page.textContent(".cx-tdcal-day")) && /Session 14 prep/.test(await page.textContent(".cx-tdcal-day")), "");
  await page.keyboard.press("Escape"); await settle();

  // --- done lists archive themselves
  await page.evaluate(() => { const t = window.cx.todos; const L = t.lists[0]; window.cx.todoOps([...t.items.filter((i) => i.list === L.id && (i.type === "task" || i.type === "decision") && !i.done).map((i) => ({ op: "put", coll: "items", value: { id: i.id, done: true } }))]); });
  await settle(); t = await T(); check("(setup) every task of the list is ticked but it is NOT archived by a bulk change", !t.lists[0].archived, "");
  await page.click('.cx-td-rl:has-text("Session 14 prep")'); await page.waitForSelector(".cx-td-list h1"); await settle();
  await page.evaluate(() => { const t = window.cx.todos; window.cx.todoOps([{ op: "put", coll: "items", value: { id: "lastone", list: t.lists[0].id, text: "last", type: "task" } }]); }); await settle();
  await page.click('.cx-td-row[data-id="lastone"] [data-act=chk]'); await settle(); t = await T();
  check("ticking the last open item archives the list (toast with Undo)", t.lists[0].archived === true && (await page.$$(".cx-toast")).length >= 1, "");
  check("it moved to the Archive in the rail", /Archive \(1\)/.test(await page.textContent(".cx-td-rail")), "");

  // --- past due: have you done that?
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "old1", name: "Old prep", color: "orange", icon: "🖌️", due: { mode: "date", date: (() => { const d = new Date(); d.setDate(d.getDate() - 2); return d.toISOString().slice(0, 10); })() } } }, { op: "put", coll: "items", value: { id: "oi1", list: "old1", text: "paint cube", type: "task" } }]));
  await settle(); await page.reload(); await page.waitForSelector(".cx-tdrev", { timeout: 8000 });
  check("a list past its date asks 'Have you done that?' on start", /Have you done that/.test(await page.textContent(".cx-modal-title")) && /Old prep/.test(await page.textContent(".cx-tdrev")), "");
  check("offers: archive / next session / new date / later", (await page.$$(".cx-tdrev-acts [data-a]")).length === 4, String((await page.$$(".cx-tdrev-acts [data-a]")).length));
  await page.click('[data-a="next"]'); await settle(); t = await T(); const old = t.lists.find((l) => l.id === "old1");
  check("'move it to the next session' re-follows the next session (open items stay)", old.due.mode === "session" && old.due.session === "s14" && t.items.some((i) => i.id === "oi1" && !i.done), JSON.stringify(old.due));

  // --- template editor: an outline you build by selecting + "Add", drag to nest, multi-select, copy & paste
  await page.click('[data-nav="todo"]'); await page.waitForSelector(".cx-td-rail"); await page.click("[data-tpl]"); await page.waitForSelector(".cx-tdm-tlist"); await settle();
  await page.click(".cx-tdm-tlist [data-new]"); await settle();
  const row = (n) => `.cx-tdm-tn:has(.cx-tdm-nm:text-is("${n}"))`;
  const addNamed = async (name) => { await page.click('[data-a="add"]'); await page.waitForSelector(".cx-tdm-ren"); await page.keyboard.type(name); await page.keyboard.press("Enter"); await settle(); };
  const outline = async () => page.$$eval(".cx-tdm-tn", (rs) => rs.map((r) => { let d = 0, e = r.parentElement; while (e && !e.classList.contains("cx-tdm-tree")) { if (e.classList.contains("cx-tdm-kids")) d++; e = e.parentElement; } return "  ".repeat(d) + r.querySelector(".cx-tdm-nm").textContent; }).join("|"));
  await addNamed("Main"); await page.click(row("Main")); await addNamed("Sub01"); await addNamed("Sub02");
  await page.click(row("Sub01")); await addNamed("subsub01"); await page.click(row("Sub02")); await addNamed("subsub02");
  await page.click(row("subsub02")); await addNamed("subsub03"); await addNamed("subsub04");
  check("select a group, click Add: sub-groups of any depth, repeated Add makes siblings", (await outline()) === "Main|  Sub01|    subsub01|  Sub02|    subsub02|      subsub03|      subsub04", await outline());
  await page.dblclick(row("subsub04")); await page.waitForSelector(".cx-tdm-ren"); await page.keyboard.press("Control+a"); await page.keyboard.type("subsub04x"); await page.keyboard.press("Enter"); await settle();
  check("double-clicking a row renames it", (await outline()).endsWith("subsub04x"), await outline());
  await page.dblclick(row("subsub04x")); await page.waitForSelector(".cx-tdm-ren"); await page.keyboard.press("Control+a"); await page.keyboard.type("subsub04"); await page.keyboard.press("Enter"); await settle();
  await page.dragAndDrop(row("subsub01") , row("Sub02")); await settle();
  check("drag a group onto another one nests it", (await outline()) === "Main|  Sub01|  Sub02|    subsub02|      subsub03|      subsub04|    subsub01", await outline());
  const hn = await page.locator(row("Sub02")).boundingBox(); await page.mouse.move(0, 0);
  await page.dragAndDrop(row("subsub01"), row("Sub01"), { targetPosition: { x: 40, y: 3 } }); await settle();
  check("dropping on the upper edge of a row puts it before that row (same level as it)", (await outline()) === "Main|  subsub01|  Sub01|  Sub02|    subsub02|      subsub03|      subsub04", await outline());
  await page.click(row("subsub03")); await page.click(row("subsub04"), { modifiers: ["Control"] });
  check("Ctrl-click selects several", (await page.$$(".cx-tdm-tn.is-sel")).length === 2, "");
  await page.keyboard.press("Control+c"); await page.click(row("Sub01")); await page.keyboard.press("Control+v"); await settle();
  check("copy several, paste into another group: same names, originals stay", (await outline()) === "Main|  subsub01|  Sub01|    subsub03|    subsub04|  Sub02|    subsub02|      subsub03|      subsub04", await outline());
  const ids = await page.evaluate(() => { const t = window.cx.todos.templates.at(-1); const f = (n, o = []) => { o.push(n); n.children.forEach((c) => f(c, o)); return o; }; return t.groups.flatMap((g) => f(g)).map((n) => n.id); });
  check("pasted groups have their own ids", new Set(ids).size === ids.length, ids.join());
  await page.click(row("Main")); await page.click('[data-kind="music"]'); await settle();
  await page.click(row("Sub01")); await page.click("[data-off]"); await settle();
  const dev = (await T()).templates.at(-1); const nn = (n) => { const f = (x) => [x, ...x.children.flatMap(f)]; return dev.groups.flatMap(f).find((g) => g.name === n); };
  check("work kind is set from the inspector (sub-groups inherit it) and 'off by default' sticks", nn("Main").kind === "music" && nn("Sub01").off === true, JSON.stringify([nn("Main").kind, nn("Sub01").off]));
  const before = await outline(); await page.click(row("Sub02")); await page.keyboard.press("Tab"); await settle(); const tabbed = await outline();
  await page.keyboard.press("Shift+Tab"); await settle();
  check("Tab indents into the previous sibling, Shift+Tab takes it out again", tabbed.includes("|    Sub02|      subsub02") && (await outline()) === before, tabbed + " // " + (await outline()));
  // colours of groups and sub-groups, freely chosen (children inherit)
  await page.click(row("Sub02")); await page.click('[data-gcolor="red"]'); await settle();
  const dev2 = (await T()).templates.at(-1); const nn2 = (n) => { const f = (x) => [x, ...x.children.flatMap(f)]; return dev2.groups.flatMap(f).find((g) => g.name === n); };
  check("a group gets its own colour (separate from the kind)", nn2("Sub02").color === "red" && nn2("Main").color === null, JSON.stringify([nn2("Sub02").color, nn2("Main").color]));
  check("its sub-groups show that colour in the tree", (await page.$eval(row("subsub02"), (e) => e.getAttribute("style"))).includes("--c-red"), await page.$eval(row("subsub02"), (e) => e.getAttribute("style")));
  // the view keeps its place: a template with many groups, scroll, click one far down
  await page.click(".cx-tdm-tlist [data-new]"); await settle();
  for (let i = 0; i < 14; i++) await addNamed("Filler " + i);
  const sc = async () => page.evaluate(() => { const b = document.querySelector(".cx-tdm-body"), t = document.querySelector(".cx-tdm-tree"); return [Math.round(b ? b.scrollTop : 0), Math.round(t ? t.scrollTop : 0)]; });
  const clickDom = (n) => page.evaluate((name) => { const r = [...document.querySelectorAll(".cx-tdm-tn")].find((x) => x.querySelector(".cx-tdm-nm") && x.querySelector(".cx-tdm-nm").textContent === name); r.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); }, n);
  await page.evaluate(() => { const t = document.querySelector(".cx-tdm-tree"); t.scrollTop = 140; }); await page.waitForTimeout(100);
  const s0 = await sc(); await clickDom("Filler 9"); await settle(); const s1 = await sc();
  check("clicking a group in the outline keeps the scroll position", s0[1] > 0 && s1[0] === s0[0] && s1[1] === s0[1] && (await page.$$(".cx-tdm-tn.is-sel")).length === 1, JSON.stringify([s0, s1]));
  await clickDom("Filler 11"); await settle();
  check("…and again after another click", JSON.stringify(await sc()) === JSON.stringify(s0), JSON.stringify(await sc()));
  await page.click("[data-deltpl]"); await settle();
  await page.click(".cx-modal-wrap [data-x]"); await settle();
  await page.click("[data-new]"); await page.waitForSelector(".cx-tdm-tpls");
  const tplBtns = await page.$$(".cx-tdm-tpl[data-t]"); await tplBtns[tplBtns.length - 2].click(); await settle();
  const gl = await page.textContent(".cx-tdm-groups");
  check("new list dialog shows the tree as a nested checklist; 'off by default' starts unticked", /Main/.test(gl) && /subsub02/.test(gl) && (await page.$$(".cx-tdm-gnk .cx-tdm-gnk")).length >= 1 && (await page.$('.cx-tdm-gn:has(> label:has-text("Sub01")) > label input:not(:checked)')) !== null, gl);
  await page.uncheck('.cx-tdm-gn:has(> label:has-text("Sub02")) > label input'); await page.fill("[data-name]", "Tool work"); await page.click("[data-ok]"); await page.waitForSelector(".cx-td-list h1"); await settle();
  const tw = (await T()).lists.find((l) => l.name === "Tool work"); const gn = (n) => tw.groups.find((g) => g.name === n);
  check("the list gets the nested groups with parents; an unticked group leaves out everything below it; kinds are inherited", gn("Main") && gn("subsub01") && !gn("Sub01") && !gn("Sub02") && !gn("subsub02") && gn("subsub01").parent === gn("Main").id && gn("subsub01").kind === "music", JSON.stringify(tw.groups.map((g) => g.name + "<" + g.parent + ":" + g.kind)));
  await page.hover('.cx-td-group[data-g="' + gn("Main").id + '"] > .cx-td-gh'); await page.click('.cx-td-group[data-g="' + gn("Main").id + '"] > .cx-td-gh [data-act=gadd]'); await settle(); await page.fill(".cx-modal input", "Sub of Main"); await page.keyboard.press("Enter"); await settle();
  const sub = (await T()).lists.find((l) => l.name === "Tool work").groups.find((g) => g.name === "Sub of Main");
  check("a sub-group can be added to a group in the list and is shown inside it", sub && sub.parent === gn("Main").id && (await page.$$('.cx-td-group[data-g="' + gn("Main").id + '"] .cx-td-group')).length >= 2, JSON.stringify(sub));

  // --- multiline, rich to-dos (Shift+Enter, formatting, lists, toggles, @links)
  await page.click('.cx-td-rl[data-sel="inbox"]'); await page.waitForSelector(".cx-td-addin"); await settle();
  const nBefore = (await T()).items.filter((i) => i.list === "inbox").length;
  await page.click(".cx-td-addin"); await page.keyboard.type("Prepare the harbour scene"); await page.keyboard.press("Shift+Enter"); await settle();
  check("Shift+Enter in the add row creates the item and keeps editing it on a new line", (await page.$$(".cx-td-edit .ProseMirror")).length === 1, "");
  await page.keyboard.type("map, tokens, music"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("**bold bit** and more"); await page.keyboard.press("Enter"); await settle();
  let rt = await T(); let ri = rt.items.find((i) => /harbour/.test(i.text));
  check("Enter finishes the item and opens the next; Shift+Enter made lines inside", ri && /harbour scene\nmap, tokens, music\n/.test(ri.text) && !!ri.doc && (await page.$$(".cx-td-edit .ProseMirror")).length === 1 && rt.items.filter((i) => i.list === "inbox").length === nBefore + 2, ri ? JSON.stringify(ri.text) : "no item");
  await page.keyboard.press("Escape"); await settle();
  check("Escape on the empty new item removes it again", (await T()).items.filter((i) => i.list === "inbox").length === nBefore + 1, "");
  check("the item shows as several lines", (await page.$$eval('.cx-td-row[data-id="' + ri.id + '"] .cx-td-rich p', (ps) => ps.length)) >= 1 && /map, tokens, music/.test(await page.textContent('.cx-td-row[data-id="' + ri.id + '"]')), "");
  // formatting + a bullet list + a toggle in one item
  await page.click('.cx-td-row[data-id="' + ri.id + '"] .cx-td-text'); await page.waitForSelector(".cx-td-edit .ProseMirror"); await page.keyboard.press("Control+End");
  await page.keyboard.press("Shift+Enter"); await page.keyboard.press("Control+b"); await page.keyboard.type("bold"); await page.keyboard.press("Control+b"); await page.keyboard.type(" then plain");
  await page.keyboard.press("Shift+Enter"); await page.keyboard.type("- one"); await page.keyboard.press("Enter"); await page.keyboard.type("two"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await settle();
  await page.keyboard.type("> toggle title"); await page.keyboard.press("Enter"); await settle();
  rt = await T(); ri = rt.items.find((i) => i.id === ri.id);
  const j = JSON.stringify(ri.doc || {});
  check("bold, a bullet list and a toggle are stored in the item", /"bold"/.test(j) && /"bulletList"/.test(j) && /"toggle"/.test(j) && (await page.$$('.cx-td-row[data-id="' + ri.id + '"] .cx-td-rich ul')).length === 1 && (await page.$$('.cx-td-row[data-id="' + ri.id + '"] .cx-td-rich b')).length >= 1, j.slice(0, 300));
  check("the plain text of a rich item is kept (for search, lists, the page panel)", /• one/.test(ri.text) && /• two/.test(ri.text), JSON.stringify(ri.text));
  await page.keyboard.press("Escape"); await settle();
  // a mention inside a multiline item links the page
  const mp = await mkPage("Harbourmaster Kell", [{ type: "paragraph", content: [{ type: "text", text: "NPC" }] }]);
  await page.evaluate(([id, pid]) => window.cx.todoOps([{ op: "put", coll: "items", value: { id, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Ask " }, { type: "pageMention", attrs: { id: pid, label: "Harbourmaster Kell" } }, { type: "hardBreak" }, { type: "text", text: "about the ship" }] }] } } }]), [ri.id, mp]); await settle();
  rt = await T(); ri = rt.items.find((i) => i.id === ri.id);
  check("a page mention in a rich item is a link of the to-do (shown on that page)", ri.pages.includes(mp) && /@Harbourmaster Kell/.test(await page.textContent('.cx-td-row[data-id="' + ri.id + '"]')), JSON.stringify(ri.pages));
  // checkboxes typed inside a to-do: after leaving the field they sit in front of their text, same size, not on top of it
  await page.click('.cx-td-row[data-id="' + ri.id + '"] .cx-td-text'); await page.waitForSelector(".cx-td-edit .ProseMirror"); await page.keyboard.press("Control+End"); await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("[ ] Mining place CG Model"); await page.keyboard.press("Enter"); await page.keyboard.type("Mining Place FX Sim"); await page.keyboard.press("Enter"); await page.keyboard.type("Mining Comp"); await settle();
  await page.click('.cx-td-edit li[data-checked] input >> nth=0'); await settle(); await page.click(".cx-td-addin"); await settle(); await page.keyboard.press("Escape"); await settle();
  const geo = await page.$$eval('.cx-td-row[data-id="' + ri.id + '"] .cx-td-rich ul.cx-td-tl li', (lis) => lis.map((li) => { const r = li.getBoundingClientRect(), p = li.querySelector(":scope > p").getBoundingClientRect(), b = getComputedStyle(li, "::before"); return { top: Math.round(p.top - r.top), w: b.width, h: b.height, left: Math.round(p.left - r.left) }; }));
  check("rendered checkboxes: three, text beside the box (not below it), box 15px", geo.length === 3 && geo.every((g) => g.top <= 3 && g.w === "15px" && g.h === "15px" && g.left >= 15), JSON.stringify(geo));
  check("the ticked one is marked", (await page.$$('.cx-td-row[data-id="' + ri.id + '"] .cx-td-rich ul.cx-td-tl li.is-on')).length === 1, "");
  // back to one plain line: no doc is stored
  await page.click('.cx-td-row[data-id="' + ri.id + '"] .cx-td-text', { position: { x: 3, y: 6 } }); await page.waitForSelector(".cx-td-edit .ProseMirror"); await page.keyboard.press("Control+a"); await page.keyboard.type("single line again"); await page.keyboard.press("Enter"); await settle(); await page.keyboard.press("Escape"); await settle();
  ri = (await T()).items.find((i) => i.id === ri.id);
  check("an item reduced to one plain line stores no document", ri.text === "single line again" && !ri.doc && ri.pages.length === 0, JSON.stringify(ri));

  // --- priority steps: raise / lower, shown as chevrons, sorted ★ > higher > normal > lower; drag takes over the level
  await page.evaluate(() => window.cx.todoOps([1, 2, 3].map((n) => ({ op: "put", coll: "items", value: { id: "pr" + n, list: "inbox", text: "Prio item " + n, type: "task", order: 900 + n } })))); await settle();
  const prOrder = () => page.$$eval(".cx-td-row[data-id^=pr]", (rs) => rs.map((r) => r.dataset.id).join(","));
  check("(setup) three items in manual order", (await prOrder()) === "pr1,pr2,pr3", await prOrder());
  await page.hover('.cx-td-row[data-id="pr3"]'); await page.click('.cx-td-row[data-id="pr3"] [data-act=pup]'); await settle();
  check("▲ raises an item one step: it moves up and shows a chevron", (await prOrder()) === "pr3,pr1,pr2" && /▲/.test(await page.textContent('.cx-td-row[data-id="pr3"] .cx-td-prio')) && (await T()).items.find((i) => i.id === "pr3").prio === 1, await prOrder());
  await page.click('.cx-td-row[data-id="pr1"] .cx-td-text'); await page.waitForSelector(".cx-td-edit .ProseMirror"); await page.keyboard.press("Alt+ArrowUp"); await page.keyboard.press("Alt+ArrowUp"); await settle();
  check("Alt+↑ while editing raises it (again and again) and keeps editing", (await T()).items.find((i) => i.id === "pr1").prio === 2 && (await prOrder()) === "pr1,pr3,pr2" && (await page.$$(".cx-td-edit .ProseMirror")).length === 1, await prOrder());
  await page.keyboard.press("Alt+Shift+ArrowUp"); await settle(); await page.keyboard.press("Alt+ArrowUp"); await settle();
  check("Alt+Shift+↑ goes to the top step and no further", (await T()).items.find((i) => i.id === "pr1").prio === 3, String((await T()).items.find((i) => i.id === "pr1").prio));
  await page.keyboard.press("Escape"); await settle();
  await page.hover('.cx-td-row[data-id="pr2"]'); await page.click('.cx-td-row[data-id="pr2"] [data-act=pdown]'); await settle();
  check("▼ lowers: below the normal ones, with a ▼ marker", (await T()).items.find((i) => i.id === "pr2").prio === -1 && /▼/.test(await page.textContent('.cx-td-row[data-id="pr2"] .cx-td-prio')), await prOrder());
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "pr2", now: true } }])); await settle();
  check("★ goes above every priority step", (await prOrder()) === "pr2,pr1,pr3", await prOrder());
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "pr2", now: false } }])); await settle();
  await page.hover('.cx-td-row[data-id="pr2"]'); await page.dragAndDrop('.cx-td-row[data-id="pr2"] .cx-td-grip', '.cx-td-row[data-id="pr3"]', { targetPosition: { x: 60, y: 3 } }); await settle();
  check("dropping an item next to another one takes over its priority step", (await T()).items.find((i) => i.id === "pr2").prio === 1 && (await prOrder()) === "pr1,pr2,pr3", JSON.stringify([(await T()).items.find((i) => i.id === "pr2").prio, await prOrder()]));
  await page.evaluate(() => window.cx.todoOps(["pr1", "pr2", "pr3"].map((id) => ({ op: "del", coll: "items", id })))); await settle();

  // --- move groups of a list by dragging their header (with everything inside)
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "dl", name: "Drag test", groups: [{ id: "da", name: "GA", parent: null, order: 0 }, { id: "db", name: "GB", parent: null, order: 1 }, { id: "dc", name: "GC", parent: null, order: 2 }, { id: "dc1", name: "GC1", parent: "dc", order: 0 }] } }, { op: "put", coll: "items", value: { id: "dbi", list: "dl", group: "db", text: "item in GB", type: "task" } }])); await settle();
  await page.click('.cx-td-rl[data-sel="dl"]'); await settle();
  const gh = (id) => `.cx-td-gh[data-gh="${id}"]`; const gOutline = async () => (await T()).lists.find((l) => l.id === "dl").groups.slice().sort((a, b) => a.order - b.order).map((g) => g.name + "<" + (g.parent || "")).join(" ");
  await page.dragAndDrop(gh("db"), gh("da"), { targetPosition: { x: 80, y: 14 } }); await settle();
  let dg = (await T()).lists.find((l) => l.id === "dl").groups.find((g) => g.id === "db");
  check("dragging a group onto the middle of another nests it (its items go with it)", dg.parent === "da" && (await T()).items.find((i) => i.id === "dbi").group === "db" && (await page.$$(`.cx-td-group[data-g="da"] .cx-td-group[data-g="db"]`)).length === 1, JSON.stringify(dg));
  await page.dragAndDrop(gh("dc"), gh("da"), { targetPosition: { x: 80, y: 2 } }); await settle();
  let dc = (await T()).lists.find((l) => l.id === "dl").groups; const gcOrder = dc.filter((g) => !g.parent).sort((a, b) => a.order - b.order).map((g) => g.name).join(",");
  check("dropping on the upper edge puts it before that group (sub-groups travel along)", gcOrder === "GC,GA" && dc.find((g) => g.id === "dc1").parent === "dc", gcOrder);
  await page.dragAndDrop(gh("db"), ".cx-td-addgroup"); await settle();
  dg = (await T()).lists.find((l) => l.id === "dl").groups.find((g) => g.id === "db");
  check("dropping on '＋ Group' takes a group out to the top level, at the end", dg.parent === null && dg.order === 2, JSON.stringify(dg));
  await page.evaluate(() => window.cx.todoOps([{ op: "del", coll: "lists", id: "dl" }])); await settle();

  // --- "By kind" options: group by, only high priority, ignore the kind
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "kl", name: "Kinds test", groups: [{ id: "km", name: "KM", parent: null, order: 0, kind: "music" }, { id: "kp", name: "KP", parent: null, order: 1, kind: "craft" }] } },
    ...[["ka", "km", "music low", 0], ["kb", "kp", "paint high", 2], ["kc", "km", "music top", 3], ["kd", "kp", "paint normal", 0]].map(([id, g, text, prio], i) => ({ op: "put", coll: "items", value: { id, list: "kl", group: g, text, type: "task", prio, order: i } }))])); await settle();
  await page.click('.cx-td-rl[data-sel="kinds"]'); await settle();
  const kRows = () => page.$$eval(".cx-td-row[data-id^=k]", (rs) => rs.map((r) => r.dataset.id).join(","));
  check("By kind: one block per kind, items inside sorted by priority", (await page.$$(".cx-td-main .cx-td-group")).length >= 2 && (await kRows()) === "kc,ka,kb,kd", await kRows());
  await page.click('[data-act=kopt][data-k=mode][data-v=flat]'); await settle();
  check("'Nothing – by priority': one list ordered by priority whatever the kind", (await page.textContent(".cx-td-main h1")) === "By priority" && (await kRows()) === "kc,kb,ka,kd" && (await page.$$(".cx-td-main .cx-td-group")).length === 0, await kRows());
  await page.click('[data-act=kopt][data-k=high]'); await settle();
  check("only high priority shows just the raised ones", (await kRows()) === "kc,kb", await kRows());
  await page.click('[data-act=kopt][data-k=mode][data-v=list]'); await settle();
  check("group by list works with the filter", (await page.textContent(".cx-td-main h1")) === "By list" && (await kRows()) === "kc,kb", await kRows());
  await page.click("[data-act=kreset]"); await settle();
  check("Reset brings everything back", (await page.textContent(".cx-td-main h1")) === "By kind" && (await kRows()) === "kc,ka,kb,kd", await kRows());
  await page.evaluate(() => window.cx.todoOps([{ op: "del", coll: "lists", id: "kl" }])); await settle();

  // --- Ctrl+F in the To-do view: this list, pressed again all to-dos; the hit is revealed
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "fa", name: "Find A", groups: [{ id: "fga", name: "Hidden group", parent: null, order: 0 }] } }, { op: "put", coll: "lists", value: { id: "fb", name: "Find B", groups: [] } },
    { op: "put", coll: "items", value: { id: "fi1", list: "fa", group: "fga", text: "Zebra crossing scene", type: "task", order: 1 } }, { op: "put", coll: "items", value: { id: "fi2", list: "fa", text: "Zebra paint", type: "task", done: true, order: 2 } },
    { op: "put", coll: "items", value: { id: "fi3", list: "fb", text: "Zebra stripes in list B", type: "task", order: 1 } }])); await settle();
  await page.click('.cx-td-rl[data-sel="fa"]'); await settle();
  await page.evaluate(() => { const g = JSON.parse(localStorage.getItem("cx.todo.collapsed") || "[]"); g.push("fga"); localStorage.setItem("cx.todo.collapsed", JSON.stringify(g)); }); await page.click('.cx-td-rl[data-sel="fb"]'); await page.click('.cx-td-rl[data-sel="fa"]'); await settle();
  await page.keyboard.press("Control+f"); await page.waitForSelector(".cx-search-input"); await page.keyboard.type("zebra"); await page.waitForTimeout(250);
  const hits = () => page.$$eval(".cx-search-item .cx-search-main", (n) => n.map((x) => x.textContent.trim()));
  check("Ctrl+F in a list searches this list only (done ones too, open first)", (await page.textContent(".cx-search-scopes .is-on")).includes("Find A") && (await hits()).length === 2 && /Zebra crossing/.test((await hits())[0]) && !(await hits()).some((h) => /list B/.test(h)), JSON.stringify(await hits()));
  await page.keyboard.press("Control+f"); await page.waitForTimeout(250);
  check("pressed again it searches all to-dos", /All to-dos/.test(await page.textContent(".cx-search-scopes .is-on")) && (await hits()).some((h) => /list B/.test(h)) && (await hits()).length === 3, JSON.stringify(await hits()));
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await settle();
  check("picking a hit in another list opens it and lights up the item", (await page.textContent(".cx-td-main h1")) === "Find B" && (await page.$$('.cx-td-row[data-id="fi3"].is-flash')).length === 1, await page.textContent(".cx-td-main h1"));
  await page.keyboard.press("Control+f"); await page.waitForSelector(".cx-search-input"); await page.keyboard.press("Control+f"); await page.keyboard.type("crossing"); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await settle();
  check("a hit inside a collapsed group is unfolded and shown", (await page.textContent(".cx-td-main h1")) === "Find A" && (await page.$$('.cx-td-row[data-id="fi1"]')).length === 1, await page.textContent(".cx-td-main h1"));
  await page.evaluate(() => window.cx.todoOps(["fa", "fb"].map((id) => ({ op: "del", coll: "lists", id })))); await settle();

  // --- a to-do linked into another list: shown there, one item, no doubles in the overviews
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "pa", name: "Paint minis", groups: [{ id: "pg1", name: "Big miniature", parent: null, order: 0 }] } }, { op: "put", coll: "lists", value: { id: "pb", name: "Session 20", groups: [{ id: "pg2", name: "Prep", parent: null, order: 0 }] } },
    { op: "put", coll: "items", value: { id: "pi1", list: "pa", group: "pg1", text: "Base-coat the dragon", type: "task", order: 1 } }, { op: "put", coll: "items", value: { id: "pi2", list: "pb", group: "pg2", text: "Own prep item", type: "task", order: 1 } }])); await settle();
  await page.click('.cx-td-rl[data-sel="pa"]'); await settle();
  await page.hover('.cx-td-row[data-id="pi1"]'); await page.click('.cx-td-row[data-id="pi1"] [data-act="menu"]'); await page.waitForSelector(".cx-menu >> text=Also show in another list"); await page.click(".cx-menu >> text=Also show in another list");
  await page.waitForSelector(".cx-tdm-places"); await page.keyboard.type("s20 pre"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await settle();
  const pi1 = (await T()).items.find((i) => i.id === "pi1");
  check("the item now also lives in Session 20 › Prep", pi1.also.length === 1 && pi1.also[0].list === "pb" && pi1.also[0].group === "pg2", JSON.stringify((await T()).items.find((i) => i.id === "pi1")));
  check("…and still only once in the data", (await T()).items.filter((i) => /dragon/.test(i.text)).length === 1, "");
  await page.click('.cx-td-rl[data-sel="pb"]'); await settle();
  check("it is shown in the other list as a linked row (with a ↗ chip to the original)", (await page.$$('.cx-td-row.is-ref[data-id="pi1"] .cx-td-from')).length === 1 && /Paint minis/.test(await page.textContent('.cx-td-row.is-ref[data-id="pi1"] .cx-td-from')), "");
  check("that list counts it (2 open) – the rail count too", /2 open|2/.test(await page.textContent('.cx-td-rl[data-sel="pb"]')) && /2 \/ 2|0 \/ 2/.test(await page.textContent(".cx-td-lsub")), await page.textContent(".cx-td-lsub"));
  await page.click('.cx-td-rl[data-sel="kinds"]'); await settle();
  check("the By kind overview shows the linked to-do once", (await page.$$('.cx-td-row[data-id="pi1"]')).length === 1, (await page.$$('.cx-td-row[data-id="pi1"]')).length);
  await page.click('.cx-td-rl[data-sel="pb"]'); await settle();
  await page.click('.cx-td-row[data-id="pi1"] [data-act="chk"]'); await settle();
  check("ticking it in the linked list ticks the one item", (await T()).items.find((i) => i.id === "pi1").done === true, "");
  check("…and that finished its home list, which was archived as usual", (await T()).lists.find((l) => l.id === "pa").archived === true, "");
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "pi1", done: false } }, { op: "put", coll: "lists", value: { id: "pa", archived: false } }])); await settle();
  await page.click('.cx-td-rl[data-sel="pb"]'); await settle(); await page.hover('.cx-td-row.is-ref[data-id="pi1"]'); await page.click('.cx-td-row.is-ref[data-id="pi1"] [data-act="menu"]'); await page.waitForSelector(".cx-menu >> text=Remove this link"); await page.click(".cx-menu >> text=Remove this link"); await settle();
  check("Remove this link takes it out of the second list only", (await page.$$('.cx-td-row[data-id="pi1"]')).length === 0 && !(await T()).items.find((i) => i.id === "pi1").also && !!(await T()).items.find((i) => i.id === "pi1"), "");
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "pi1", also: [{ list: "pb", group: null }] } }])); await settle();
  await page.keyboard.press("Control+f"); await page.waitForSelector(".cx-search-input"); await page.keyboard.type("dragon"); await page.waitForTimeout(250);
  check("Ctrl+F in the second list finds the linked item (once)", (await page.$$(".cx-search-item")).length === 1, (await page.$$(".cx-search-item")).length); await page.keyboard.press("Escape");
  await page.evaluate(() => window.cx.todoOps(["pa", "pb"].map((id) => ({ op: "del", coll: "lists", id })))); await settle();

  // --- persisted
  const f = file(); check("everything is in todos.json", f && f.lists.length >= 3 && f.items.length > 8 && f.sessions.length === 1, f ? f.lists.length + "/" + f.items.length : "no file");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nto-do ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
