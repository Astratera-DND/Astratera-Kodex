/** Stat block from text in the UI: paste (D&D Beyond), Resolve, the card menu (paste text, delete), the Home tool for old Stats sections. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const ZOMBIE = `[Zombie](https://www.dndbeyond.com/monsters/17077-zombie)\nMedium Undead, Neutral Evil\nArmor Class 8\nHit Points 22 (3d8 + 9)\nSpeed 20 ft.\nSTR\nDEX\nCON\nINT\nWIS\nCHA\n13 (+1)\n6 (-2)\n16 (+3)\n3 (-4)\n6 (-2)\n5 (-3)\nSaving Throws WIS +0\nDamage Immunities Poison\nCondition Immunities [Poisoned](https://www.dndbeyond.com/x#Poisoned)\nSenses [Darkvision](https://www.dndbeyond.com/y) 60 ft., Passive Perception 8\nLanguages understands the languages it knew in life but can't speak\nChallenge 1/4 (50 XP)\nProficiency Bonus +2\nTraits\nUndead Fortitude. If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw.\nActions\nSlam. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage.`;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-st-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 1000 } }); await ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.accept());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (title, content) => page.evaluate(async ([title, content]) => { const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content } }; const r = await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); if (!r.ok) throw new Error("create failed " + r.status); await window.cx.reloadPages(); return pg.id; }, [title, content]);
  const P = (t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : undefined });
  const blocks = () => page.evaluate(() => { const out = []; const walk = (n) => { if (!n) return; if (n.type === "statBlock") out.push(n.attrs.data); (n.content || []).forEach(walk); }; walk(window.codexApp.view.editor.getJSON()); return out; });
  const getPg = (id) => page.evaluate(async (id) => (await fetch('/api/page/' + id)).json(), id);
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const pasteText = (text) => page.evaluate((text) => { const el = document.querySelector(".cx-prose"); const dt = new DataTransfer(); dt.setData("text/plain", text); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);

  // ---- 1. paste
  const a = await mk("Grave Rot", [P("")]); await open(a);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await pasteText(ZOMBIE); await page.waitForTimeout(700);
  let bl = await blocks();
  check("pasting a D&D Beyond block makes a stat block", bl.length === 1 && bl[0].name === "Zombie" && bl[0].hp === 22 && bl[0].abilities.con === 16 && bl[0].cr === "1/4", JSON.stringify(bl.map((x) => [x.name, x.hp])));
  check("…inside a Stats section", (await page.$$eval('[data-role="stats"] .cx-statblock', (e) => e.length)) === 1);
  check("…shown as a card, not in edit mode", (await page.$$eval(".cx-statblock .cx-sb-card", (e) => e.length)) === 1 && (await page.$$eval(".cx-statblock.is-editing", (e) => e.length)) === 0);
  check("no raw text left on the page", !(await page.evaluate(() => window.codexApp.view.editor.getText())).includes("Armor Class 8"));
  // undo
  await page.evaluate(() => window.codexApp.view.editor.commands.undo()); await page.waitForTimeout(300);
  check("Ctrl+Z removes it again", (await blocks()).length === 0);
  // plain text still pastes as text
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await pasteText("Armor Class matters little. Hit points even less.\nJust some prose about a zombie that is long enough to pass sixty characters.");
  await page.waitForTimeout(300); check("ordinary text is not turned into a block", (await blocks()).length === 0);

  // ---- 2. setting off
  const hasCx = await page.evaluate(() => !!window.cx);
  await page.evaluate(() => { window.cx.settings.pasteStatBlocks = false; });
  const c = await mk("Off", [P("")]); await open(c); await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await pasteText(ZOMBIE); await page.waitForTimeout(500);
  check("with the setting off a paste stays text", hasCx && (await blocks()).length === 0);
  await page.evaluate(() => { delete window.cx.settings.pasteStatBlocks; });

  // ---- 3. Resolve on text already on the page, inside an old Stats section
  const d = await mk("Rotter", [{ type: "toggle", attrs: { open: true, level: 0, role: "stats" }, content: [P("Stats"), ...ZOMBIE.split("\n").map(P)] }]); await open(d);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; const doc = ed.state.doc; let first = -1, last = -1; doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === "Zombie" ) { /* title line of the block */ } }); const sec = doc.firstChild; const a = 1 + sec.firstChild.nodeSize + 1; ed.commands.setTextSelection({ from: a, to: doc.firstChild.nodeSize - 2 }); });
  await page.evaluate(() => { document.querySelector(".cx-prose").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 400, clientY: 300 })); }); await page.waitForSelector(".cx-at-menu");
  const items = await page.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent)); check("right-click offers Resolve → stat block", items.some((x) => x.includes("→ stat block")), items.join());
  await page.locator(".cx-at-menu .cx-menu-item", { hasText: "→ stat block" }).click(); await page.waitForTimeout(700);
  bl = await blocks(); check("Resolve turns the selected text into a stat block", bl.length === 1 && bl[0].name === "Zombie", JSON.stringify(bl.map((x) => x.name)));
  const txt = await page.evaluate(() => window.codexApp.view.editor.getText()); check("the old text is gone", !txt.includes("Armor Class 8") && !txt.includes("Undead Fortitude"), txt.slice(0, 120));

  // ---- 4. card menu: paste text, delete
  await page.click(".cx-statblock [data-a=more]"); await page.waitForSelector(".cx-at-menu");
  const mi = await page.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent)); check("the card menu has paste-from-text and Delete", mi.includes("Paste from D&D Beyond / text…") && mi.includes("Delete stat block"), mi.join());
  await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Delete stat block" }).click(); await page.waitForTimeout(500);
  check("Delete stat block removes it", (await blocks()).length === 0 && (await page.$$eval(".cx-statblock", (e) => e.length)) === 0);
  await page.evaluate(() => window.codexApp.view.editor.commands.undo()); await page.waitForTimeout(400); check("…and Undo brings it back", (await blocks()).length === 1);
  await page.click(".cx-statblock [data-a=more]"); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Paste from D&D Beyond" }).click(); await page.waitForSelector("textarea");
  await page.fill("textarea", "Goblin\nSmall humanoid (goblinoid), neutral evil\nArmor Class 15 (leather armor, shield)\nHit Points 7 (2d6)\nSpeed 30 ft.\nSTR DEX CON INT WIS CHA\n8 (-1) 14 (+2) 10 (+0) 10 (+0) 8 (-1) 8 (-1)\nChallenge 1/4 (50 XP)\nActions\nScimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.");
  await page.locator(".cx-modal .cx-btn-primary").click(); await page.waitForTimeout(600);
  bl = await blocks(); check("‘Paste from text’ replaces the block", bl.length === 1 && bl[0].name === "Goblin" && bl[0].ac === 15, JSON.stringify(bl.map((x) => [x.name, x.ac])));

  // ---- 5. Home tool: old Stats sections
  const e1 = await mk("Old Zombie", [{ type: "toggle", attrs: { open: true, level: 0, role: "stats" }, content: [P("Stats"), ...ZOMBIE.split("\n").map(P)] }]);
  const e2 = await mk("Old Notes", [{ type: "toggle", attrs: { open: true, level: 0, role: "stats" }, content: [P("Stats"), P("Hits hard. Tough.")] }]);
  const e3 = await mk("Has Block", [{ type: "toggle", attrs: { open: true, level: 0, role: "stats" }, content: [P("Stats"), { type: "statBlock", attrs: { data: { name: "Keep", ac: 11, hp: 5 } } }] }]);
  await page.evaluate(() => window.codexApp.openPage("home")).catch(() => {}); await page.reload(); await page.waitForSelector(".cx-home");
  await page.click("[data-tool=stats]"); await page.waitForSelector("[data-apply]");
  const listed = await page.$$eval(".cx-conv-row", (r) => r.map((x) => x.textContent));
  check("the preview lists the convertible page and the unreadable one", listed.some((t) => t.includes("Old Zombie") && t.includes("Zombie")) && listed.some((t) => t.includes("Old Notes") && t.includes("could not be read")) && !listed.some((t) => t.includes("Has Block")), listed.join(" | "));
  const before = await getPg(e1);
  check("the preview changes nothing", !JSON.stringify(before.doc).includes('"statBlock"'));
  await page.click("[data-apply]"); await page.waitForTimeout(800);
  const after = await getPg(e1); const notes = await getPg(e2); const keep = await getPg(e3);
  const sbOf = (pg) => { let f = null; const w = (n) => { if (n.type === "statBlock") f = n.attrs.data; (n.content || []).forEach(w); }; w(pg.doc); return f; };
  check("applying converts the readable Stats section", sbOf(after) && sbOf(after).name === "Zombie" && sbOf(after).hp === 22, JSON.stringify(sbOf(after)));
  check("the unreadable one and the existing block are untouched", !sbOf(notes) && JSON.stringify(notes.doc).includes("Hits hard") && sbOf(keep).name === "Keep");
  const snaps = fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).includes(e1) && /backup|snapshot|history/i.test(String(f)));
  check("a backup snapshot of the page was kept", snaps.length >= 1, fs.readdirSync(dir).join());
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all stat text checks passed"); process.exit(failed ? 1 : 0);
})();
