/** Timelines at the module and store level: formatting, parsing, ordering, packing, ticks, persistence, validation. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const T = require("../src/timeline"); const { Workspace } = require("../src/store");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.message); process.exitCode = 1; } };
const [CAMP, HIST] = T.defaultTimelines();

t("the two example timelines exist", () => { assert.deepStrictEqual([CAMP.id, HIST.id], ["campaign", "history"]); assert.strictEqual(CAMP.scale, "ordinal"); assert.strictEqual(HIST.scale, "linear"); });
t("history labels count from now", () => { assert.strictEqual(T.fmtAt(HIST, 0), "Now"); assert.strictEqual(T.fmtAt(HIST, -300), "300 years ago"); assert.strictEqual(T.fmtAt(HIST, -1), "1 year ago"); assert.strictEqual(T.fmtAt(HIST, 5), "in 5 years"); assert.strictEqual(T.fmtAt({ ...HIST, unit: "cycle" }, -2), "2 cycles ago"); });
t("typed text -> number", () => { const c = { "now": 0, "-300": -300, "300 ago": -300, "300 years ago": -300, "in 5": 5, "+5": 5, "12": 12, "−40": -40, "1,5 years ago": -1.5, "": null, "banana": null, "ago": null }; for (const [k, v] of Object.entries(c)) assert.strictEqual(T.parseAt(k), v, "parseAt(" + JSON.stringify(k) + ")"); });
t("campaign milestones are labelled by rank, simultaneous ones share a step", () => {
  const ev = [{ at: 5 }, { at: 2 }, { at: 2 }, { at: 9 }]; assert.strictEqual(T.fmtAt(CAMP, 2, ev), "Milestone 1"); assert.strictEqual(T.fmtAt(CAMP, 9, ev), "Milestone 3");
  assert.strictEqual(T.fmtRange(CAMP, { at: 2, to: 9 }, ev), "Milestone 1 → Milestone 3");
});
const E = (id, at, to = null, extra = {}) => ({ id, timeline: "campaign", track: "party", title: id, at, to, createdAt: "2026-01-01", ...extra });
t("insert positions: after an event, at the start, at the end", () => {
  const evs = [E("a", 1), E("b", 2), E("c", 3)];
  assert.strictEqual(T.atAfter(evs, "a"), 1.5); assert.strictEqual(T.atAfter(evs, "c"), 4); assert.strictEqual(T.atAfter(evs, null), 0); assert.strictEqual(T.atAfter(evs, "end"), 4); assert.strictEqual(T.atAfter([], "end"), 1);
  assert.strictEqual(T.atAfter([E("a", 1), E("b", 1), E("c", 2)], "a"), 1.5, "after a step with two events goes behind the whole step");
});
t("renumber keeps order and equal steps", () => assert.deepStrictEqual(T.renumber([E("a", 0.25), E("b", 0.5), E("c", 0.5), E("d", 7)]), { a: 1, b: 2, c: 2, d: 3 }));
t("layout: ordinal uses ranks (ranges end on the last milestone inside), linear uses the values", () => {
  const evs = [E("a", 10), E("b", 20), E("c", 30), E("r", 10, 25)]; const L = T.layout(CAMP, evs);
  assert.deepStrictEqual(L.get("b"), { x0: 1, x1: 1 }); assert.deepStrictEqual(L.get("r"), { x0: 0, x1: 1 });
  const H = T.layout(HIST, [{ id: "x", at: -300, to: -250 }, { id: "y", at: -10, to: null }]); assert.deepStrictEqual(H.get("x"), { x0: -300, x1: -250 }); assert.deepStrictEqual(H.get("y"), { x0: -10, x1: -10 });
});
t("packRows puts overlapping items on separate rows and reuses free rows", () => {
  const r = T.packRows([{ id: "a", x0: 0, x1: 100 }, { id: "b", x0: 50, x1: 150 }, { id: "c", x0: 120, x1: 200 }, { id: "d", x0: 300, x1: 320 }]);
  assert.strictEqual(r.get("a"), 0); assert.strictEqual(r.get("b"), 1); assert.strictEqual(r.get("c"), 0); assert.strictEqual(r.get("d"), 0);
  assert.strictEqual(T.packRows([{ id: "a", x0: 0, x1: 100 }, { id: "b", x0: 103, x1: 150 }], 6).get("b"), 1, "the gap counts");
});
t("phase relative to the current milestone / to now", () => {
  const evs = [E("a", 1), E("b", 2), E("c", 3), E("r", 1, 3)]; const tl = { ...CAMP, current: "b" };
  assert.deepStrictEqual(["a", "b", "c", "r"].map((id) => T.phase(tl, evs.find((e) => e.id === id), evs)), ["past", "now", "ahead", "now"]);
  assert.strictEqual(T.phase(CAMP, evs[0], evs), "ahead_unknown");
  assert.deepStrictEqual([{ at: -100 }, { at: 0 }, { at: 40 }, { at: -5, to: 5 }].map((e) => T.phase(HIST, e, [])), ["past", "now", "ahead", "now"]);
});
t("axis ticks are round numbers with enough room", () => {
  const k = T.ticks(-1000, 0, 0.5, 80); assert.ok(k.length >= 5 && k.every((v) => v % 100 === 0 || v % 200 === 0 || v % 500 === 0), JSON.stringify(k)); assert.ok(k.includes(0) && k.includes(-1000));
  assert.deepStrictEqual(T.ticks(0, 10, 100, 80).slice(0, 3), [0, 1, 2]); assert.deepStrictEqual(T.ticks(5, 5, 1), []);
});
t("normalizeEvent repairs unknown tracks, swapped ranges and empty titles", () => {
  const tls = [CAMP]; const e = T.normalizeEvent({ id: "x", timeline: "nope", track: "nope", title: "  ", at: "7", to: 3, pages: ["p", "p", ""] }, tls);
  assert.strictEqual(e.timeline, "campaign"); assert.strictEqual(e.track, "party"); assert.strictEqual(e.title, "Untitled event"); assert.strictEqual(e.at, 7); assert.strictEqual(e.to, null); assert.deepStrictEqual(e.pages, ["p"]);
  assert.strictEqual(T.normalizeEvent({ at: 1, to: 1 }, tls).to, null); assert.strictEqual(T.normalizeEvent({ at: 1, to: 4 }, tls).to, 4); assert.doesNotThrow(() => T.normalizeEvent(null, []));
});
t("normalizeTimeline keeps at least one track and unique track ids", () => {
  const x = T.normalizeTimeline({ id: "war", name: "War", kind: "history", tracks: [{ id: "a", name: "A" }, { id: "a", name: "B" }] }); assert.deepStrictEqual(x.tracks.map((q) => q.id), ["a", "a-2"]);
  assert.ok(T.normalizeTimeline({ kind: "campaign", tracks: [] }).tracks.length === 1); assert.strictEqual(T.normalizeTimeline({ kind: "campaign" }).scale, "ordinal");
});
t("mentions and page filter", () => {
  assert.deepStrictEqual(T.mentionsOf({ type: "doc", content: [{ type: "paragraph", content: [{ type: "pageMention", attrs: { id: "m1", label: "M" } }, { type: "pageMention", attrs: { id: "m1", label: "M" } }] }, { type: "pageLink", attrs: { id: "m2" } }] }), ["m1", "m2"]);
  const evs = [{ id: "1", timeline: "campaign", linked: ["p"] }, { id: "2", timeline: "history", pages: ["p"] }, { id: "3", timeline: "history", linked: ["q"] }];
  assert.deepStrictEqual(T.eventsForPage(evs, "p").map((e) => e.id), ["1", "2"]); assert.deepStrictEqual(T.eventsForPage(evs, "p", "history").map((e) => e.id), ["2"]);
});

// ---- store
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl-")); const ws = new Workspace(dir).init();
const P = (x) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: x }] }] });
t("a fresh workspace has both timelines and writes nothing yet", () => { const d = ws.timelineData(); assert.deepStrictEqual(d.timelines.map((x) => x.id), ["campaign", "history"]); assert.strictEqual(d.events.length, 0); assert.ok(!fs.existsSync(path.join(dir, "timelines.json"))); });
let ev1, ev2, ev3;
t("add events (milestone, range) and read them back sorted by the client", () => {
  ev1 = ws.addEvent({ timeline: "history", track: "world", title: "The Rift", at: -300, doc: P("The sky tore open."), pages: ["page-a"] });
  ev2 = ws.addEvent({ timeline: "history", title: "Long war", at: -120, to: -80 });
  ev3 = ws.addEvent({ timeline: "campaign", title: "Arrival", at: 1 });
  assert.ok(ev1.id && ev1.text === "The sky tore open." && ev2.to === -80); assert.ok(fs.existsSync(path.join(dir, "timelines.json"))); assert.strictEqual(ws.timelineData().events.length, 3);
});
t("@mentions in the text link the event to that page (linked = picked + mentioned)", () => {
  const e = ws.updateEvent(ev1.id, { doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "pageMention", attrs: { id: "page-b", label: "B" } }] }] } });
  assert.deepStrictEqual(e.pages, ["page-a"]); assert.deepStrictEqual(e.linked.sort(), ["page-a", "page-b"]);
});
t("update keeps id and creation time", () => { const e = ws.updateEvent(ev3.id, { title: "Arrival at Kessel", at: 2 }); assert.strictEqual(e.id, ev3.id); assert.strictEqual(e.title, "Arrival at Kessel"); assert.strictEqual(e.createdAt, ev3.createdAt); assert.strictEqual(ws.updateEvent("nope", {}), null); });
t("data survives a restart", () => { const ws2 = new Workspace(dir); const d = ws2.timelineData(); assert.strictEqual(d.events.length, 3); assert.strictEqual(d.events.find((e) => e.id === ev2.id).to, -80); });
t("current milestone must belong to the timeline and is cleared when its event goes", () => {
  assert.strictEqual(ws.saveTimeline("campaign", { current: ev1.id }).current, null, "an event of another timeline is refused");
  assert.strictEqual(ws.saveTimeline("campaign", { current: ev3.id }).current, ev3.id);
  const gone = ws.deleteEvent(ev3.id); assert.strictEqual(gone.id, ev3.id); assert.strictEqual(ws.timelineData().timelines.find((x) => x.id === "campaign").current, null);
});
t("delete returns the event, so Undo can add it back with the same id", () => { const back = ws.addEvent(gone()); assert.strictEqual(back.id, ev3.id); function gone() { return { ...ev3 }; } assert.strictEqual(ws.timelineData().events.length, 3); });
t("removing a track moves its events to the first track", () => {
  ws.saveTimeline("history", { tracks: [{ id: "world", name: "World", color: "gray" }, { id: "guild", name: "Guild", color: "red" }] });
  ws.updateEvent(ev2.id, { track: "guild" }); assert.strictEqual(ws.timelineData().events.find((e) => e.id === ev2.id).track, "guild");
  ws.saveTimeline("history", { tracks: [{ id: "world", name: "World" }] }); assert.strictEqual(ws.timelineData().events.find((e) => e.id === ev2.id).track, "world");
});
t("custom timelines can be created and deleted, built-in ones cannot", () => {
  const c = ws.createTimeline({ name: "Guild wars", kind: "history" }); assert.strictEqual(c.id, "guild-wars"); assert.strictEqual(ws.createTimeline({ name: "Guild wars" }).id, "guild-wars-2");
  ws.addEvent({ timeline: "guild-wars", title: "Siege", at: -5 }); const r = ws.deleteTimeline("guild-wars"); assert.strictEqual(r.ok, true); assert.strictEqual(r.events.length, 1); assert.ok(!ws.timelineData().events.some((e) => e.timeline === "guild-wars"));
  assert.strictEqual(ws.deleteTimeline("nope").ok, false);
});
t("inserting squeezed milestones renumbers the campaign instead of losing order", () => {
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl2-"))).init(); const a = w.addEvent({ timeline: "campaign", title: "A", at: 1 }); w.addEvent({ timeline: "campaign", title: "B", at: 2 });
  for (let i = 0; i < 30; i++) w.addEvent({ timeline: "campaign", title: "m" + i, at: T.atAfter(w.timelineData().events, a.id) }); // always right behind A
  const ev = w.timelineData().events; const order = T.sortEvents(ev).map((e) => e.title);
  assert.deepStrictEqual(order.slice(0, 3), ["A", "m29", "m28"]); assert.strictEqual(order[order.length - 1], "B"); assert.strictEqual(new Set(ev.map((e) => e.at)).size, ev.length);
  assert.ok(!T.needsRenumber(ev), "values never get closer than 1e-6"); assert.ok(ev.some((e) => Number.isInteger(e.at) && e.at > 5), "it was renumbered on the way");
});
t("every change keeps a backup of the previous file", () => assert.ok(fs.existsSync(path.join(dir, "backups", "timelines"))));
t("export helper lists campaign milestones in order with the current one flagged", () => {
  const tl = { ...CAMP, current: "b" }; const m = T.milestonesForExport(tl, [E("c", 3), E("a", 1), E("b", 2), { ...E("h", 0), timeline: "history" }]);
  assert.deepStrictEqual(m.map((x) => [x.id, x.rank, x.current]), [["a", 1, false], ["b", 2, true], ["c", 3, false]]);
});

t("a stale end value (no milestone there any more) reads as the milestone before it", () => assert.strictEqual(T.fmtAt(CAMP, 6, [{ at: 1 }, { at: 4 }, { at: 7 }]), "Milestone 2"));
// ---- v0.9: kinds, read, colours, ranges, playhead, deletable defaults
t("event kinds: normal by default, any combination of normal/player/rumor, unknown ones dropped", () => {
  const tls = T.defaultTimelines(); assert.deepStrictEqual(T.normalizeEvent({ id: "a" }, tls).kinds, ["normal"]);
  assert.deepStrictEqual(T.normalizeEvent({ id: "a", kinds: ["rumor", "player", "zzz"] }, tls).kinds, ["player", "rumor"]);
  assert.deepStrictEqual(T.normalizeEvent({ id: "a", kinds: [] }, tls).kinds, ["normal"]);
});
t("colours: palette names and #rrggbb accepted for events and tracks, junk dropped", () => {
  const tls = T.defaultTimelines(); assert.strictEqual(T.normalizeEvent({ id: "a", color: "#aa00cc" }, tls).color, "#aa00cc"); assert.strictEqual(T.normalizeEvent({ id: "a", color: "red" }, tls).color, "red");
  assert.strictEqual(T.normalizeEvent({ id: "a", color: "javascript:1" }, tls).color, null); assert.strictEqual(T.normalizeTrack({ name: "X", color: "#112233" }).color, "#112233");
});
t("ranges are normalised (swapped ends, unique ids, colours)", () => {
  const tl = T.normalizeTimeline({ id: "x", kind: "campaign", ranges: [{ name: "Siege", from: 5, to: 2, color: "#ff0000" }, { id: "range-1", name: "", from: 1, to: 3 }, { id: "range-1", from: 0, to: 0 }] });
  assert.strictEqual(tl.ranges.length, 3); assert.deepStrictEqual([tl.ranges[0].from, tl.ranges[0].to], [5, 5]); assert.strictEqual(new Set(tl.ranges.map((r) => r.id)).size, 3); assert.ok(tl.ranges[1].name);
});
t("overlapping ranges stack in rows, separate ones share a row", () => {
  const rows = T.stackRanges([{ id: "a", from: 1, to: 5 }, { id: "b", from: 3, to: 8 }, { id: "c", from: 6, to: 9 }, { id: "d", from: 20, to: 22 }]);
  assert.strictEqual(rows.get("a"), 0); assert.strictEqual(rows.get("b"), 1); assert.strictEqual(rows.get("c"), 0); assert.strictEqual(rows.get("d"), 0);
});
t("playhead: valid-now lists player/rumor items in effect, until-today lists what ended before", () => {
  const evs = [E("a", 1, null, { kinds: ["normal"] }), E("b", 2, null, { kinds: ["rumor"] }), E("c", 2, 5, { kinds: ["player"] }), E("d", 3, null, { kinds: ["rumor"] }), E("e", 4, null, { kinds: ["normal"] }), E("f", 5, null, { kinds: ["normal"] })];
  const tl = { ...CAMP, current: "d" }; assert.strictEqual(T.nowAt(tl, evs), 3);
  assert.deepStrictEqual(T.validNow(tl, evs).map((e) => e.id), ["c", "d"]);
  assert.deepStrictEqual(T.untilToday(tl, evs, 10).map((e) => e.id), ["b", "a"], "b ends at 2, a at 1; c is still running");
  assert.deepStrictEqual(T.validNow({ ...CAMP, current: null }, evs), []); assert.strictEqual(T.nowAt(HIST, []), 0);
});
t("dragging: move shifts both ends, resizing keeps start <= end and collapses to a milestone", () => {
  const ev = { at: 4, to: 8 };
  assert.deepStrictEqual(T.dragEvent(ev, "move", -2), { at: 2, to: 6 }); assert.deepStrictEqual(T.dragEvent(ev, "end", -10), { at: 4, to: null }); assert.deepStrictEqual(T.dragEvent(ev, "start", 10), { at: 8, to: null });
  assert.deepStrictEqual(T.dragEvent({ at: 4, to: null }, "move", 3), { at: 7, to: null }); assert.deepStrictEqual(T.dragEvent({ at: 4, to: null }, "end", 2), { at: 4, to: 6 });
});
t("renumbering keeps ranges attached to their milestones", () => {
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl2-"))).init();
  const a = w.addEvent({ timeline: "campaign", title: "A", at: 1 }), b = w.addEvent({ timeline: "campaign", title: "B", at: 2 }), c = w.addEvent({ timeline: "campaign", title: "C", at: 3 });
  w.saveTimeline("campaign", { ranges: [{ id: "r1", name: "Act 1", from: 2, to: 3, color: "red" }] });
  let at = T.atAfter(w.timelineData().events.filter((e) => e.timeline === "campaign"), a.id); for (let i = 0; i < 25; i++) { const evs = w.timelineData().events.filter((e) => e.timeline === "campaign"); w.addEvent({ timeline: "campaign", title: "x" + i, at: T.atAfter(evs, a.id) }); }
  const d = w.timelineData(); const r = d.timelines.find((x) => x.id === "campaign").ranges[0]; const evs = d.events.filter((e) => e.timeline === "campaign");
  assert.strictEqual(r.from, evs.find((e) => e.id === b.id).at, "range start follows B"); assert.strictEqual(r.to, evs.find((e) => e.id === c.id).at, "range end follows C");
});
t("any timeline can be deleted, also the examples; an existing file is never refilled with the examples", () => {
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl3-"))).init(); assert.strictEqual(w.deleteTimeline("campaign").ok, true); assert.strictEqual(w.deleteTimeline("history").ok, true);
  assert.deepStrictEqual(new Workspace(w.dir).timelineData().timelines, []);
});
t("events written into a page as blocks are searchable through the page", () => {
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl4-"))).init();
  const ev = w.addEvent({ timeline: "history", title: "The Rift opens", at: -300, doc: P("The sky tore open over Kessel.") });
  const pg = { id: "p1", kind: "page", title: "History", type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "timelineEvent", attrs: { eventId: ev.id } }] } };
  w.savePage(pg); const { docText } = require("../src/docText");
  assert.ok(w.textOf("p1", docText).includes("sky tore open"), "event text is part of the page search text");
  w.updateEvent(ev.id, { doc: P("A scar of light.") }); assert.ok(w.textOf("p1", docText).includes("scar of light") && !w.textOf("p1", docText).includes("sky tore"), "and follows later edits");
  assert.deepStrictEqual(T.eventBlocksOf(pg.doc), [ev.id]);
});
t("players: normalised with colours, saved at workspace level, removed players leave the events", () => {
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl5-"))).init();
  const ps = w.savePlayers([{ id: "a", name: "Aria", color: "#ff0000" }, { id: "a", name: "" }, { name: "Brom" }]); assert.strictEqual(ps.length, 3); assert.strictEqual(new Set(ps.map((p) => p.id)).size, 3); assert.strictEqual(ps[0].color, "#ff0000"); assert.ok(ps[1].name);
  const ev = w.addEvent({ timeline: "campaign", title: "x", at: 1, kinds: ["player"], players: ["a", ps[2].id, "a"] }); assert.deepStrictEqual(ev.players, ["a", ps[2].id]);
  w.savePlayers([ps[0]]); assert.deepStrictEqual(w.timelineData().events[0].players, ["a"]); assert.strictEqual(new Workspace(w.dir).timelineData().players.length, 1, "persisted");
});
t("history lines are read: ranges, German / English, past / future, rest of the line", () => {
  const eq = (a, b) => assert.deepStrictEqual(a, b);
  eq(T.parseTimeLine("200-300 Jahre"), { at: -300, to: -200, rest: "" });
  eq(T.parseTimeLine("200–300 Jahre (years) Der große Krieg"), { at: -300, to: -200, rest: "Der große Krieg" });
  eq(T.parseTimeLine("vor 300 Jahren: Der Riss öffnet sich"), { at: -300, to: null, rest: "Der Riss öffnet sich" });
  eq(T.parseTimeLine("300 years ago – The Rift opens."), { at: -300, to: null, rest: "The Rift opens." });
  eq(T.parseTimeLine("in 5 Jahren"), { at: 5, to: null, rest: "" });
  eq(T.parseTimeLine("10 years later: Peace"), { at: 10, to: null, rest: "Peace" });
  eq(T.parseTimeLine("1,5 Jahre her"), { at: -1.5, to: null, rest: "" });
  eq(T.parseTimeLine("+20 Jahre Ausblick"), { at: 20, to: null, rest: "Ausblick" });
  for (const bad of ["5 Jungs im Hof", "Der Riss", "Jahr 300", "", "300"]) assert.strictEqual(T.parseTimeLine(bad), null, bad);
  assert.strictEqual(T.titleFromRest("The sky tore open. Nothing was the same."), "The sky tore open"); assert.ok(T.titleFromRest("x ".repeat(100)).endsWith("…"));
});
t("findTimes reads spans anywhere in a text", () => {
  const f = T.findTimes("Vor 300 Jahren fiel der Riss. Der Krieg dauerte 200-300 Jahre, in 5 Jahren endet er. 10 years later: Frieden. 5 Jungs, 3 Jahreszeiten.");
  assert.deepStrictEqual(f.map((x) => [x.at, x.to]), [[-300, null], [-300, -200], [5, null], [10, null]]);
  assert.strictEqual(f[0].text, "Vor 300 Jahren"); assert.ok(f[0].index === 0 && f[1].index > f[0].index);
  assert.deepStrictEqual(T.findTimes("Nichts hier"), []); assert.deepStrictEqual(T.findTimes("Es geschah vor 1,5 Jahren").map((x) => x.at), [-1.5]);
  assert.strictEqual(T.findTimes("Mehr als 40\u00a0Jahre alt").length, 1);
});
t("events keep their origin (history section) and drop junk", () => {
  const tls = T.defaultTimelines();
  const ev = T.normalizeEvent({ id: "a", timeline: "history", title: "x", at: -5, origin: { page: "p1", quote: "q", extra: 1 } }, tls); assert.deepStrictEqual(ev.origin, { page: "p1", quote: "q", lane: "type" }); assert.ok(T.isHistEntry(ev)); assert.deepStrictEqual(T.normalizeEvent({ id: "l", title: "l", origin: { page: "p", lane: "track", link: true, h: "x1" } }, tls).origin, { page: "p", quote: "", lane: "track", link: true, h: "x1" }); assert.ok(!T.isHistEntry(T.normalizeEvent({ id: "l", title: "l", origin: { page: "p", lane: "track" } }, tls)));
  assert.strictEqual(T.normalizeEvent({ id: "b", title: "y", origin: { quote: "no page" } }, tls).origin, null); assert.strictEqual(T.normalizeEvent({ id: "c", title: "z" }, tls).origin, null);
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl6-"))).init(); const e = w.addEvent({ timeline: "history", title: "h", at: -9, origin: { page: "p9", quote: "Vor 9 Jahren" } });
  assert.deepStrictEqual(new Workspace(w.dir).timelineData().events.find((x) => x.id === e.id).origin, { page: "p9", quote: "Vor 9 Jahren", lane: "type" });
  assert.deepStrictEqual(w.updateEvent(e.id, { title: "h2" }).origin, { page: "p9", quote: "Vor 9 Jahren", lane: "type" }, "kept on edit");
});
t("subtracks: normalized, ordered, shaded; events fall back to the main row", () => {
  const tls = T.defaultTimelines(); const tl = tls.find((x) => x.kind === "campaign"); const tr = tl.tracks[0];
  assert.deepStrictEqual(T.normalizeTrack(tr).subs, [], "no subtracks by default");
  const n = T.normalizeTrack({ id: "a", name: "A", color: "blue", subs: [{ id: "s1", name: "One" }, { name: "Two", shade: 9, color: "#112233" }, { id: "s1", name: "Dup", color: "nonsense" }] });
  assert.deepStrictEqual(n.subs.map((x) => x.id), ["s1", "sub-2", "s1-2"]); assert.strictEqual(n.subs[1].shade, T.SHADE_MAX, "shade is clamped"); assert.strictEqual(n.subs[1].color, "#112233"); assert.strictEqual(n.subs[2].color, null);
  assert.ok(n.subs.every((x) => Math.abs(x.shade) <= T.SHADE_MAX));
  for (let i = 0; i < 20; i++) { const v = T.pickShade(n.subs); assert.ok(Math.abs(v) <= T.SHADE_MAX); }
  const rnd = [0.5, 0.9, 0.1]; let k = 0; assert.ok(Math.abs(T.pickShade([{ shade: 0.3 }], () => rnd[k++ % 3]) - 0.3) >= 0.05, "keeps away from existing shades");
  assert.strictEqual(T.shadeCss("red", 0), "red"); assert.ok(/#fff 20%/.test(T.shadeCss("red", 0.2))); assert.ok(/#000 30%/.test(T.shadeCss("red", -0.3)));
  assert.strictEqual(T.normalizeTrack({ subs: Array.from({ length: 40 }, (_, i) => ({ name: "x" + i })) }).subs.length, T.MAX_SUBS);
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-sub-"))).init(); const ctl = w.timelineData().timelines.find((x) => x.kind === "campaign"); const t0 = ctl.tracks[0].id;
  w.saveTimeline(ctl.id, { tracks: ctl.tracks.map((x) => (x.id === t0 ? { ...x, subs: [{ id: "s1", name: "Heist" }, { id: "s2", name: "Chase" }] } : x)) });
  const e = w.addEvent({ timeline: ctl.id, track: t0, sub: "s2", title: "Roof", at: 1 }); assert.strictEqual(e.sub, "s2");
  assert.strictEqual(w.addEvent({ timeline: ctl.id, track: t0, sub: "nope", title: "x", at: 2 }).sub, null, "an unknown sub is dropped");
  assert.strictEqual(new Workspace(w.dir).timelineData().events.find((x) => x.id === e.id).sub, "s2", "persisted");
  w.saveTimeline(ctl.id, { tracks: w.timelineData().timelines.find((x) => x.id === ctl.id).tracks.map((x) => (x.id === t0 ? { ...x, subs: x.subs.filter((y) => y.id !== "s2") } : x)) });
  assert.strictEqual(w.timelineData().events.find((x) => x.id === e.id).sub, null, "events of a removed subtrack go back to the main row");
  const other = w.timelineData().timelines.find((x) => x.id === ctl.id).tracks[1]; if (other) assert.strictEqual(w.updateEvent(w.addEvent({ timeline: ctl.id, track: t0, sub: "s1", title: "y", at: 5 }).id, { track: other.id }).sub, null, "moving to another track clears the sub");
});
t("days: any two of start / length / end give the third; texts are read", () => {
  assert.strictEqual(T.parseDays("2 weeks"), 14); assert.strictEqual(T.parseDays("1,5"), 1.5); assert.strictEqual(T.parseDays("Day 18"), 18); assert.strictEqual(T.parseDays("36h"), 1.5); assert.strictEqual(T.parseDays("Tage"), null); assert.strictEqual(T.parseDays(""), null);
  assert.deepStrictEqual(T.normalizeDays({ day: 0, len: 14 }), { day: 0, len: 14, dayEnd: 14 });
  assert.deepStrictEqual(T.normalizeDays({ day: 4, dayEnd: 18 }), { day: 4, len: 14, dayEnd: 18 });
  assert.deepStrictEqual(T.normalizeDays({ dayEnd: 18, len: 4 }), { day: 14, len: 4, dayEnd: 18 });
  assert.deepStrictEqual(T.normalizeDays({ len: 3 }), { day: null, len: 3, dayEnd: null }); assert.deepStrictEqual(T.normalizeDays({ day: 5, dayEnd: 2 }), { day: 5, len: 0, dayEnd: 5 });
  assert.deepStrictEqual(T.normalizeDays({ day: 1, len: 2, dayEnd: 99 }), { day: 1, len: 2, dayEnd: 3 }, "start + length win");
  const tls = T.defaultTimelines(); const camp = tls.find((x) => x.kind === "campaign"), hist = tls.find((x) => x.kind === "history");
  const e = T.normalizeEvent({ id: "a", timeline: camp.id, title: "x", at: 1, day: "3", len: "2 days", major: 1 }, tls); assert.deepStrictEqual([e.day, e.len, e.dayEnd, e.major], [3, 2, 5, true]);
  const h = T.normalizeEvent({ id: "b", timeline: hist.id, title: "y", at: -5, day: 3, major: true }, tls); assert.deepStrictEqual([h.day, h.len, h.dayEnd, h.major], [null, null, null, false], "history events have no days");
  assert.strictEqual(T.fmtEventDays(e), "Day 3–5"); assert.strictEqual(T.fmtEventDays(e, true), "Day 3–5 · 2 days"); assert.strictEqual(T.fmtEventDays({ day: 4, len: null, dayEnd: null }), "From day 4"); assert.strictEqual(T.fmtEventDays({ day: null, len: 1, dayEnd: null }), "Lasts 1 day"); assert.strictEqual(T.fmtEventDays({ day: null, len: null, dayEnd: null }), "");
});
t("days: the calendar of all tracks – playhead, guesses, major events, conflicts", () => {
  const tl = T.normalizeTimeline({ id: "c", kind: "campaign", tracks: [{ id: "a", name: "A" }, { id: "b", name: "B" }] });
  const mk = (id, at, x = {}, track = "a") => T.normalizeEvent({ id, timeline: "c", track, title: id, at, ...x }, [tl]);
  const ev = [mk("first", 1, { day: 0, len: 0, major: true }), mk("travel", 2, { day: 0, len: 14 }), mk("camp", 3, {}, "b"), mk("next", 4, { day: 25 }, "b"), mk("rift", 5, { day: 30, major: true }), mk("later", 6)];
  assert.strictEqual(T.timeAt([mk("u", 1), mk("v", 2)], 0), null, "nothing timed: no calendar");
  let i = T.timeAt(ev, 0); assert.ok(i.exact && i.lo === 0); assert.strictEqual(T.fmtDayNow(i), "Day 0");
  i = T.timeAt(ev, 2); assert.ok(!i.exact && i.lo === 14 && i.hi === 25, JSON.stringify(i)); assert.strictEqual(T.fmtDayNow(i), "Day 14+"); assert.strictEqual(T.fmtDayNow(i, true), "≈ Day 19.5"); assert.strictEqual(T.fmtSinceStart(i), "14+ days since the beginning"); assert.strictEqual(T.fmtSinceMajor(i), "14+ days since “first”");
  i = T.timeAt(ev, 3); assert.ok(i.exact && i.lo === 25); assert.strictEqual(T.fmtSinceStart(i), "25 days since the beginning"); assert.strictEqual(T.fmtSinceMajor(i), "25 days since “first”");
  i = T.timeAt(ev, 4); assert.strictEqual(T.fmtSinceMajor(i), "0 days since “rift”", "a major event restarts the count"); assert.strictEqual(i.major.title, "rift");
  i = T.timeAt(ev, 5); assert.strictEqual(T.fmtDayNow(i), "Day 30+"); assert.strictEqual(T.timeAt(ev, 3.5).est, 27.5);
  const cols = T.dayColumns(ev); assert.deepStrictEqual(T.columnDayLabel(cols, 1), { text: "Day 0–14", gap: null }); assert.deepStrictEqual(T.columnDayLabel(cols, 3), { text: "Day 25", gap: 11 }); assert.strictEqual(T.columnDayLabel(cols, 2).text, "");
  assert.deepStrictEqual([...T.dayConflicts(ev.concat([mk("bad", 7, { day: 3 })]))], ["bad"]); assert.strictEqual(T.dayConflicts(ev).size, 0);
  // a milestone with only a length follows the one before it
  const chain = [mk("c1", 1, { day: 0 }), mk("c2", 2, { len: 14 }), mk("c3", 3), mk("c4", 4, { len: 3 }), mk("c5", 5, { day: 40 })]; const rd = T.withDays(chain);
  assert.deepStrictEqual(rd.map((e) => [e.day, e.len, e.dayEnd, !!e.dayImplied]), [[0, null, null, false], [0, 14, 14, true], [null, null, null, false], [14, 3, 17, true], [40, null, null, false]], "length only: starts at the latest known end before it");
  assert.strictEqual(T.fmtEventDays(rd[1]), "Day 0–14"); assert.strictEqual(T.fmtDayNow(T.timeAt(chain, 2)), "Day 14+", "the milestone after a 14-day one is at least day 14"); assert.ok(T.timeAt(chain, 1).exact);
  assert.deepStrictEqual(T.withDays([mk("f1", 1, { len: 5 })]).map((e) => [e.day, e.dayEnd]), [[0, 5]], "the first milestone with a length starts at day 0"); assert.deepStrictEqual(T.withDays([mk("g1", 1), mk("g2", 2, { len: 5 })]).map((e) => e.day), [null, null], "nothing known before: stays open");
  const only = [mk("a1", 1, { dayEnd: 10 }), mk("a2", 2)]; i = T.timeAt(only, 1); assert.strictEqual(T.fmtDayNow(i), "Day 10+", "an end alone is a lower bound for what follows");
  const m = T.milestonesForExport(tl, ev); assert.deepStrictEqual([m[1].day, m[1].length, m[1].dayEnd, m[0].major], [0, 14, 14, true]); assert.strictEqual(m[2].day, undefined);
});
t("days: links, per-track chains, the to-scale layout and joining a column", () => {
  const tl = T.normalizeTimeline({ id: "c", kind: "campaign", tracks: [{ id: "a", name: "A" }, { id: "b", name: "B" }] });
  const mk = (id, at, x = {}, track = "a") => T.normalizeEvent({ id, timeline: "c", track, title: id, at, ...x }, [tl]);
  const ev = [mk("e1", 1, { len: 5 }), mk("e2", 2, { len: 14, after: "e1" }), mk("e3", 3, { len: 3, after: "e2" }), mk("f1", 2, { len: 2, after: "e1" }, "b"), mk("f2", 3, { len: 3, after: "f1" }, "b")];
  const rd = Object.fromEntries(T.withDays(ev).map((e) => [e.id, [e.day, e.dayEnd]]));
  assert.deepStrictEqual(rd, { e1: [0, 5], e2: [5, 19], e3: [19, 22], f1: [5, 7], f2: [7, 10] }, "events start when the one they follow ends – also on another track");
  assert.strictEqual(T.withDays([mk("a", 1, { day: 0, len: 2 }), mk("x", 2, { day: 30, after: "a" })])[1].day, 30, "explicit days beat a link");
  assert.doesNotThrow(() => T.withDays([mk("p", 1, { after: "q", len: 1 }), mk("q", 2, { after: "p", len: 1 })])); assert.strictEqual(T.withDays([mk("p", 1, { after: "q", len: 1 }), mk("q", 2, { after: "p", len: 1 })])[1].day, null, "a cycle stays open");
  assert.strictEqual(T.normalizeEvent({ id: "z", timeline: "c", title: "z", after: "e1" }, [tl]).after, "e1"); assert.strictEqual(T.normalizeEvent({ id: "z", timeline: T.defaultTimelines().find((x) => x.kind === "history").id, title: "z", at: -5, after: "e1" }, T.defaultTimelines()).after, null, "no links on history");
  const ch = T.withDays([mk("a1", 1, { len: 10 }), mk("b1", 2, { len: 3 }, "b"), mk("a2", 3, { len: 4 })]).map((e) => [e.day, e.dayEnd]);
  assert.deepStrictEqual(ch, [[0, 10], [10, 13], [10, 14]], "a length alone follows the earlier milestones of its own track, else of all");
  const L = T.dayLayout([mk("k1", 1, { day: 0, len: 4 }), mk("u1", 2), mk("u2", 3), mk("k2", 4, { day: 12 }), mk("u3", 5)]);
  assert.deepStrictEqual([...L.map].map(([id, o]) => [id, o.s, o.f, o.est]), [["k1", 0, 4, false], ["u1", 6.667, 6.667, true], ["u2", 9.333, 9.333, true], ["k2", 12, 12, false], ["u3", 15, 15, true]], JSON.stringify([...L.map]));
  assert.ok(L.lo === 0 && L.hi === 15);
  const base = [mk("m1", 1, {}), mk("m2", 2, {})];
  assert.strictEqual(T.atJoin(base, "m1", "b"), 2, "another track joins the next column"); assert.strictEqual(T.atJoin(base, "m1", "a"), 1.5, "the same track gets a column of its own"); assert.strictEqual(T.atJoin(base, "m2", "b"), 3, "after the last one: a new column");
  assert.strictEqual(T.fmtSinceMajorAtDay([mk("r", 1, { day: 10, major: true })], 14), "4 days since “r”"); assert.strictEqual(T.fmtSinceMajorAtDay([mk("r", 1, { day: 10, major: true })], 5), "");
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-after-"))).init(); const ct = w.timelineData().timelines.find((x) => x.kind === "campaign"); const t0 = ct.tracks[0].id;
  const a = w.addEvent({ timeline: ct.id, track: t0, title: "a", at: 1 }); const b = w.addEvent({ timeline: ct.id, track: t0, title: "b", at: 2, after: a.id });
  assert.strictEqual(b.after, a.id); assert.strictEqual(w.addEvent({ timeline: ct.id, track: t0, title: "c", at: 3, after: "ghost" }).after, null, "an unknown event is dropped"); assert.strictEqual(new Workspace(w.dir).timelineData().events.find((x) => x.id === b.id).after, a.id, "persisted");
  w.deleteEvent(a.id); assert.strictEqual(w.timelineData().events.find((x) => x.id === b.id).after, null, "deleting the event it follows removes the link");
});
t("playhead on a day, player tracks", () => {
  const tl = T.normalizeTimeline({ id: "c", kind: "campaign", tracks: [{ id: "a", name: "A" }, { id: "p", name: "P", type: "player" }, { id: "x", name: "X", type: "bogus" }], current: "e1", currentDay: "12" });
  assert.deepStrictEqual(tl.tracks.map((x) => x.type), ["normal", "player", "normal"]); assert.strictEqual(tl.currentDay, 12);
  assert.strictEqual(T.normalizeTimeline({ id: "h", kind: "history", currentDay: 3 }).currentDay, null, "history has no days"); assert.strictEqual(T.normalizeTimeline({ id: "c", kind: "campaign", currentDay: 3 }).currentDay, null, "no playhead, no day");
  const mk = (id, at, x = {}) => T.normalizeEvent({ id, timeline: "c", track: "a", title: id, at, ...x }, [tl]);
  const ev = [mk("e1", 1, { day: 0, len: 10 }), mk("e2", 2, { day: 20, len: 10 }), mk("e3", 3, { day: 40 })];
  assert.strictEqual(T.eventAtDay(ev, 5).id, "e1"); assert.strictEqual(T.eventAtDay(ev, 10).id, "e1", "the end day still belongs to it"); assert.strictEqual(T.eventAtDay(ev, 15).id, "e1", "in a gap: the latest that started"); assert.strictEqual(T.eventAtDay(ev, 25).id, "e2"); assert.strictEqual(T.eventAtDay(ev, 99).id, "e3"); assert.strictEqual(T.eventAtDay(ev, -5).id, "e1", "before everything: the first"); assert.strictEqual(T.eventAtDay([], 3), null);
  const par = [mk("a1", 1, { day: 0, len: 100 }), mk("b1", 2, { day: 30, len: 2 })]; assert.strictEqual(T.eventAtDay(par, 50).id, "a1", "a long running milestone beats an ended small one");
  assert.strictEqual(T.playDay({ current: "e2", currentDay: 25 }, ev), 25); assert.strictEqual(T.playDay({ current: "e1", currentDay: 25 }, ev), null, "the day left the milestone (it moved): back to its start"); assert.strictEqual(T.playDay({ current: null, currentDay: 25 }, ev), null);
  const info = T.infoAtDay([mk("m", 1, { day: 5, major: true }), mk("n", 2, { day: 30 })], 12); assert.strictEqual(T.fmtSinceStart(info), "12 days since the beginning"); assert.strictEqual(T.fmtSinceMajor(info), "7 days since “m”"); assert.strictEqual(T.fmtDayNow(info), "Day 12");
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-pt-"))).init(); const ct = w.timelineData().timelines.find((x) => x.kind === "campaign"); const t0 = ct.tracks[0].id;
  w.saveTimeline(ct.id, { tracks: [ct.tracks[0], { id: "pl", name: "Players", type: "player" }] });
  assert.deepStrictEqual(w.addEvent({ timeline: ct.id, track: "pl", title: "p", at: 1 }).kinds, ["player"], "a player track defaults to player-related"); assert.deepStrictEqual(w.addEvent({ timeline: ct.id, track: "pl", title: "q", at: 2, kinds: ["rumor"] }).kinds, ["rumor"], "unless told otherwise"); assert.deepStrictEqual(w.addEvent({ timeline: ct.id, track: t0, title: "n", at: 3 }).kinds, ["normal"]);
  const a = w.addEvent({ timeline: ct.id, track: t0, title: "a", at: 4, day: 0, len: 5 }), b = w.addEvent({ timeline: ct.id, track: t0, title: "b", at: 5, day: 10, len: 5 });
  w.saveTimeline(ct.id, { current: b.id, currentDay: 12 }); assert.strictEqual(w.timelineData().timelines.find((x) => x.id === ct.id).currentDay, 12);
  w.saveTimeline(ct.id, { name: "Renamed" }); assert.strictEqual(w.timelineData().timelines.find((x) => x.id === ct.id).currentDay, 12, "kept across unrelated saves");
  w.saveTimeline(ct.id, { current: a.id }); assert.strictEqual(w.timelineData().timelines.find((x) => x.id === ct.id).currentDay, null, "another milestone without a day resets it");
  w.saveTimeline(ct.id, { current: b.id, currentDay: 11 }); w.deleteEvent(b.id); assert.strictEqual(w.timelineData().timelines.find((x) => x.id === ct.id).currentDay, null, "deleting the milestone drops the day");
});
t("links to a start, play state by days", () => {
  const tl = T.normalizeTimeline({ id: "c", kind: "campaign", tracks: [{ id: "a", name: "A" }, { id: "b", name: "B" }] });
  const mk = (id, at, x = {}, track = "a") => T.normalizeEvent({ id, timeline: "c", track, title: id, at, ...x }, [tl]);
  assert.strictEqual(mk("x", 1, { after: "y" }).afterAt, "end"); assert.strictEqual(mk("x", 1, { after: "y", afterAt: "start" }).afterAt, "start"); assert.strictEqual(mk("x", 1, { afterAt: "start" }).afterAt, null, "no link, no mode");
  const ev = [mk("e1", 1, { day: 10, len: 5 }), mk("e2", 2, { afterAt: "start", after: "e1", len: 3 }, "b"), mk("e3", 3, { after: "e1", len: 2 })];
  const rd = Object.fromEntries(T.withDays(ev).map((e) => [e.id, [e.day, e.dayEnd]])); assert.deepStrictEqual(rd, { e1: [10, 15], e2: [10, 13], e3: [15, 17] }, "start link = same start, end link = after it");
  // play state: by days when there are some
  const pl = [mk("a", 1, { day: 0, len: 5 }), mk("b", 2, { day: 5, len: 10 }), mk("c", 3, { day: 20, len: 1 }), mk("d", 4, { day: 8, len: 2 }, "b")]; const cur = { ...tl, current: "d", currentDay: 9 };
  const ps = T.playState(cur, pl); assert.deepStrictEqual(["a", "b", "c", "d"].map((i) => ps.get(i).state), ["past", "now", "ahead", "now"], "d has a later rank than b but is running on day 9"); assert.strictEqual(ps.get("a").age, 4);
  const noDay = T.playState({ ...tl, current: "b" }, pl); assert.strictEqual(noDay.get("d").state, "ahead", "without a day the playhead sits at the start of b (day 5)"); assert.strictEqual(noDay.get("a").state, "now", "a ends exactly there");
  const ord = [mk("o1", 1), mk("o2", 2), mk("o3", 3)]; const po = T.playState({ ...tl, current: "o2" }, ord); assert.deepStrictEqual(["o1", "o2", "o3"].map((i) => po.get(i).state), ["past", "now", "ahead"]); assert.strictEqual(T.playState({ ...tl, current: null }, ord).size, 0);
  const w = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-af-"))).init(); const ct = w.timelineData().timelines.find((x) => x.kind === "campaign"); const t0 = ct.tracks[0].id;
  const a = w.addEvent({ timeline: ct.id, track: t0, title: "a", at: 1 }); const b = w.addEvent({ timeline: ct.id, track: t0, title: "b", at: 2, after: a.id, afterAt: "start" }); assert.strictEqual(b.afterAt, "start");
  assert.strictEqual(w.updateEvent(b.id, { after: null }).afterAt, null, "removing the link removes the mode"); const c = w.addEvent({ timeline: ct.id, track: t0, title: "c", at: 3, after: a.id, afterAt: "start" }); w.deleteEvent(a.id); const c2 = w.timelineData().events.find((x) => x.id === c.id); assert.ok(c2.after === null && c2.afterAt === null, "deleting the event it follows clears the link");
});
{ const d = T.kindColors(undefined); assert.deepStrictEqual(d, { player: "#d9a21b", rumor: "#cc18ac" }, "defaults"); assert.strictEqual(T.kindColors({ rumor: "#12ab34" }).rumor, "#12ab34"); assert.strictEqual(T.kindColors({ rumor: "red", player: "#12" }).rumor, "#cc18ac", "only #rrggbb is taken"); assert.strictEqual(T.kindColors({ player: 5 }).player, "#d9a21b"); n++; }
console.log(n + " timeline checks passed");
