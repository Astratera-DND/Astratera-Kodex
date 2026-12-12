/** "Push to Kodex": the outline of a page and inserting blocks after a block (src/pageBlocks.js). */
const PB = require("../src/pageBlocks"); const { mdToBlocks } = require("../src/mdDoc"); const schema = require("../src/editor/schema");
let failed = 0; const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + JSON.stringify(a) + " != " + JSON.stringify(b))); if (!ok) failed++; };
const t = (s) => ({ type: "text", text: s }); const p = (s) => ({ type: "paragraph", content: [t(s)] });
const li = (s, ...sub) => ({ type: "listItem", content: [p(s), ...sub] }); const ul = (...items) => ({ type: "bulletList", content: items });
const mkdoc = () => ({ type: "doc", content: [
  p("A market built into the old gantry…"), p("Second paragraph"), { type: "heading", attrs: { level: 2 }, content: [t("Hooks")] },
  ul(li("Smells of solder", ul(li("and frying oil"))), li("Loud")), p("Fourth"),
  { type: "toggle", attrs: { role: "dialog", who: "npc1" }, content: [p("Dialog"), p("“Hello”"), ul(li("ask about the ship"))] },
  { type: "toggle", attrs: { role: "history" }, content: [p("History"), p("Built 900 years ago")] },
  { type: "horizontalRule" }, { type: "columnList", content: [{ type: "column", content: [p("left")] }, { type: "column", content: [p("right")] }] },
  { type: "blockquote", content: [p("DM: careful")] }, { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p("a")] }, { type: "tableCell", content: [p("b")] }] }] },
] });
const ids = (r) => r.blocks.map((b) => b.id);
let seq = 0; const mk = () => "b_t" + String(++seq).padStart(3, "0");

// outline
const doc = mkdoc(); const o = PB.outline(doc, { nameOf: (id) => (id === "npc1" ? "Rhex Calder" : "") });
eq("outline: texts, types and depth", o.blocks.map((b) => `${b.type}:${b.depth}:${b.text}`), [
  "paragraph:0:A market built into the old gantry…", "paragraph:0:Second paragraph", "heading:0:Hooks", "bullet:0:Smells of solder", "bullet:1:and frying oil", "bullet:0:Loud", "paragraph:0:Fourth",
  "dialog:0:Dialog: Rhex Calder", "paragraph:1:“Hello”", "bullet:1:ask about the ship", "toggle:0:History", "paragraph:1:Built 900 years ago", "paragraph:0:left", "paragraph:0:right", "quote:0:DM: careful", "table:0:a b"]);
eq("outline: blocks inside a role section say which", o.blocks.filter((b) => b.section).map((b) => b.section + ":" + b.text), ["dialog:Dialog: Rhex Calder", "dialog:“Hello”", "dialog:ask about the ship", "history:History", "history:Built 900 years ago"]);
eq("outline: every block got an id, all different", new Set(ids(o)).size === o.blocks.length && ids(o).every((i) => /^b_/.test(i)), true);
eq("outline: nothing that cannot carry an id (rule, columns) is listed", o.blocks.length, 16);
eq("outline: the new ids are reported with their path", o.assigned.length, 16);
eq("outline: not truncated", o.truncated, false);
const again = PB.outline(doc); eq("a second outline gives the same ids and assigns nothing", [ids(again).join(), again.assigned.length], [ids(o).join(), 0]);
doc.content.splice(1, 0, p("inserted by the DM")); const third = PB.outline(doc);
eq("ids survive edits elsewhere (a block was added above)", ids(third).filter((i) => ids(o).includes(i)).length, 16);
eq("…and only the new block got a new id", third.assigned.length, 1);
doc.content[0].content[0].text = "A market, edited"; eq("ids survive editing the block itself", PB.outline(doc).blocks[0].id, ids(o)[0]);
const big = { type: "doc", content: Array.from({ length: 350 }, (_, i) => p("line " + i)) }; const bo = PB.outline(big, { max: 300 });
eq("outline: at most 300 and says truncated", [bo.blocks.length, bo.truncated], [300, true]);
const dup = { type: "doc", content: [{ ...p("one"), attrs: { bid: "b_x" } }, { ...p("two"), attrs: { bid: "b_x" } }] }; const du = PB.outline(dup);
eq("a duplicated id (split block) is renewed in the later block", [du.blocks[0].id, du.blocks[1].id !== "b_x"], ["b_x", true]);
eq("a rule, a title line and columns are not blocks", PB.blocksOf({ type: "doc", content: [{ type: "horizontalRule" }, { type: "columnList", content: [] }] }).length, 0);
eq("the id types match the schema's (plus list items)", [...PB.BID_TYPES].sort().join(), [...schema.INDENT_TYPES, "listItem", "taskItem"].sort().join());

// insert
const D = () => { const d = mkdoc(); const r = PB.outline(d, { nameOf: (x) => (x === "npc1" ? "Rhex Calder" : "") }); return { d, r, id: (txt) => r.blocks.find((b) => b.text === txt).id }; };
const md = (s) => mdToBlocks(s);
{ const { d, id } = D(); const pl = PB.planInsert(d, id("Second paragraph"), md("Met **Mira**\n\n- a\n  - b"), { mk }); PB.applyOps(d, pl.ops);
  eq("after a paragraph: the new blocks come right after it", PB.outline(d).blocks.slice(0, 8).map((b) => b.depth + b.text.slice(0, 8)), ["0A market ", "0Second p", "0Met Mira", "0a", "1b", "0Hooks", "0Smells o", "1and fryi"].map((x, i) => (i === 3 ? "0a" : x)) && PB.outline(d).blocks.slice(0, 8).map((b) => b.depth + b.text.slice(0, 8)));
  eq("…as a paragraph, a bullet and a nested bullet (3 blocks)", [pl.count, d.content[2].type, d.content[3].type], [3, "paragraph", "bulletList"]);
  eq("first / last id are those of the first and last new block", [pl.first, pl.last], [PB.outline(d).blocks[2].id, PB.outline(d).blocks[4].id]);
  eq("the rest of the page is untouched", PB.outline(d).blocks.filter((b) => !["Met Mira", "a", "b"].includes(b.text)).length, 16); }
{ const { d } = D(); const pl = PB.planInsert(d, "start", md("First!"), { mk }); PB.applyOps(d, pl.ops); eq("start: at the very top", d.content[0].content[0].text, "First!"); }
{ const { d } = D(); const pl = PB.planInsert(d, "end", md("Last."), { mk }); PB.applyOps(d, pl.ops); eq("end: at the very end", d.content[d.content.length - 1].content[0].text, "Last."); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("Smells of solder"), md("- one\n- two"), { mk }); PB.applyOps(d, pl.ops);
  eq("after a bullet, bullets join the list (right after that item and its sub items)", d.content[3].content.map((x) => x.content[0].content[0].text), ["Smells of solder", "one", "two", "Loud"]); eq("…as 2 blocks", pl.count, 2); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("Smells of solder"), md("A paragraph"), { mk }); PB.applyOps(d, pl.ops);
  eq("after a bullet, a paragraph cuts the list in two", d.content.slice(3, 6).map((n) => n.type + ":" + (n.content[0].type === "listItem" ? n.content.length : n.content[0].text)), ["bulletList:1", "paragraph:A paragraph", "bulletList:1"]);
  eq("…the second list is a new list without an id of the first one", !((d.content[5].attrs || {}).bid), true); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("and frying oil"), md("After the nested one"), { mk }); PB.applyOps(d, pl.ops);
  eq("after a nested bullet, a paragraph goes after the item of the top-level list it sits in", d.content.slice(3, 6).map((n) => n.type), ["bulletList", "paragraph", "bulletList"]);
  eq("…the first list keeps the item with its nested list", d.content[3].content.length === 1 && d.content[3].content[0].content.length === 2, true); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("Loud"), md("Tail"), { mk }); PB.applyOps(d, pl.ops); eq("after the last bullet: no empty second list", d.content.slice(3, 5).map((n) => n.type), ["bulletList", "paragraph"]); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("Dialog: Rhex Calder"), md("After the whole section"), { mk }); PB.applyOps(d, pl.ops);
  eq("after a Dialog block: after the whole section", d.content[6].type + ":" + d.content[6].content[0].text, "paragraph:After the whole section"); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("“Hello”"), md("Inside the dialog"), { mk }); PB.applyOps(d, pl.ops);
  eq("after a block inside a section: inside that section", d.content[5].content.map((n) => n.type + ":" + (n.content[0].type === "text" ? n.content[0].text : "")).slice(0, 3), ["paragraph:Dialog", "paragraph:“Hello”", "paragraph:Inside the dialog"]); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("right"), md("in column"), { mk }); PB.applyOps(d, pl.ops); eq("after a block in a column: in that column", d.content[8].content[1].content.length, 2); }
{ const { d } = D(); const before = JSON.stringify(d); let st = 0; try { PB.planInsert(d, "b_gone", md("x"), { mk }); } catch (e) { st = e.status; } eq("a block that does not exist: 409 and nothing is changed", [st, JSON.stringify(d) === before], [409, true]);
  st = 0; try { PB.applyOps(d, [{ op: "after", anchor: "b_gone", nodes: [p("x")] }]); } catch (e) { st = e.status; } eq("applyOps refuses an unknown block too", st, 409); }
{ const { d, id } = D(); const pl = PB.planInsert(d, id("Loud"), md("- x"), { mk }); const ids2 = PB.blocksOf({ type: "doc", content: pl.nodes }).map((e) => e.node.attrs.bid);
  eq("new blocks have ids of their own, none used on the page yet", ids2.every((i) => !JSON.stringify(d).includes('"' + i + '"')) && new Set(ids2).size === ids2.length, true); }
{ const { d, id } = D(); const a = PB.planInsert(d, id("Second paragraph"), md("one"), { mk }); const d2 = JSON.parse(JSON.stringify(d)); PB.applyOps(d, a.ops); PB.applyOps(d2, a.ops);
  eq("the same ops give the same result on a copy (what the open editor replays)", JSON.stringify(d), JSON.stringify(d2)); }
{ const orderedDoc = { type: "doc", content: [{ type: "orderedList", attrs: { start: 1 }, content: [li("one"), li("two"), li("three")] }] }; const r = PB.outline(orderedDoc); const pl = PB.planInsert(orderedDoc, r.blocks[0].id, md("para"), { mk }); PB.applyOps(orderedDoc, pl.ops);
  eq("a cut numbered list goes on counting (start 2)", [orderedDoc.content[0].content.length, orderedDoc.content[2].attrs.start, orderedDoc.content[2].content.length], [1, 2, 2]); }
console.log(failed ? `\n${failed} FAILED` : "\nall ok"); process.exit(failed ? 1 : 0);
