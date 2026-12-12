/** An event lives on the timeline and on pages (blocks, links). "This copy" only removes where you are; "all copies" removes it everywhere; both can be undone. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { Workspace } = require("../src/store");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-evc-")); const ws = new Workspace(dir);
const P = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
const mkPage = (title, doc) => { const id = require("crypto").randomUUID(); ws.savePage({ id, title, kind: "page", type: "page", parentId: null, tags: [], props: [], relations: [], doc: doc || { type: "doc", content: [P("x")] } }); return id; };
const camp = ws.timelineData().timelines.find((x) => x.kind === "campaign"); const track = camp.tracks[0].id;
const ev = (title, at, extra = {}) => ws.addEvent({ timeline: camp.id, track, title, at, kinds: ["normal"], ...extra });

const lonely = ev("Lonely", 1);
t("an event nobody else shows is simply deleted (nothing to keep)", () => { const r = ws.removeEvent(lonely.id, { mode: "timeline" }); assert.strictEqual(r.detached, false); assert.deepStrictEqual(r.copies, []); assert.ok(!ws.timelineData().events.some((e) => e.id === lonely.id)); assert.ok(!ws.timelineData().detached.some((e) => e.id === lonely.id)); });

const A = mkPage("Page A"); const B = mkPage("Page B", { type: "doc", content: [P("b")] });
const shown = ev("Shown", 2, { pages: [B], doc: { type: "doc", content: [P("what happened")] } });
ws.savePage({ ...ws.getPage(A), doc: { type: "doc", content: [P("intro"), { type: "timelineEvent", attrs: { eventId: shown.id } }] } });
t("copiesOf finds a page with the block and a page linked by the event", () => { const c = ws.copiesOf(shown.id).map((x) => x.title).sort(); assert.deepStrictEqual(c, ["Page A", "Page B"]); });
let res;
t("“remove from the timeline” keeps it for the pages (detached), off every timeline view", () => {
  res = ws.removeEvent(shown.id, { mode: "timeline" }); assert.strictEqual(res.detached, true); const d = ws.timelineData();
  assert.ok(!d.events.some((e) => e.id === shown.id), "gone from the timeline"); const k = d.detached.find((e) => e.id === shown.id); assert.ok(k && k.title === "Shown" && k.text.includes("what happened"), "still there with its text");
  assert.ok(k.off && k.off.name === camp.name && k.off.when, "remembers where it came from: " + JSON.stringify(k.off));
});
t("a detached event can be edited and stays detached", () => { const e = ws.updateEvent(shown.id, { title: "Shown (edited)" }); assert.strictEqual(e.title, "Shown (edited)"); const d = ws.timelineData(); assert.ok(d.detached.some((x) => x.title === "Shown (edited)") && !d.events.some((x) => x.id === shown.id)); assert.ok(d.detached[0].off.name === camp.name, "origin kept"); });
t("both pages still count as copies after the edit", () => { assert.ok(ws.copiesOf(shown.id).length === 2); });
t("undo (restoreEvent) puts it back on its timeline", () => { const e = ws.restoreEvent({ event: { id: shown.id } }); assert.ok(e && e.timeline === camp.id && e.title === "Shown (edited)"); const d = ws.timelineData(); assert.ok(d.events.some((x) => x.id === shown.id) && !d.detached.some((x) => x.id === shown.id)); });

t("playhead and “after” links come back with the undo", () => {
  const e1 = ev("First", 10), e2 = ev("Second", 11, { after: e1.id }); ws.savePage({ ...ws.getPage(A), doc: { type: "doc", content: [{ type: "timelineEvent", attrs: { eventId: e1.id } }] } });
  ws.saveTimeline(camp.id, { current: e1.id }); const r = ws.removeEvent(e1.id, { mode: "timeline" }); let d = ws.timelineData(); assert.strictEqual(d.timelines.find((x) => x.id === camp.id).current, null); assert.ok(!d.events.find((x) => x.id === e2.id).after);
  ws.restoreEvent({ event: r.event, restore: r.restore }); d = ws.timelineData(); assert.strictEqual(d.timelines.find((x) => x.id === camp.id).current, e1.id, "playhead"); assert.strictEqual(d.events.find((x) => x.id === e2.id).after, e1.id, "after link");
});

t("“all copies” removes it everywhere and its undo brings back a normal event", () => {
  const x = ev("Everywhere", 20, { pages: [B] }); const r = ws.removeEvent(x.id, { mode: "all" }); assert.strictEqual(r.detached, false); assert.strictEqual(r.copies.length, 1);
  let d = ws.timelineData(); assert.ok(!d.events.some((e) => e.id === x.id) && !d.detached.some((e) => e.id === x.id)); ws.restoreEvent({ event: r.event, restore: r.restore }); d = ws.timelineData(); assert.ok(d.events.some((e) => e.id === x.id && e.pages.includes(B)));
});
t("deleting a detached event removes the last copy; undo brings it back as detached", () => {
  const x = ev("Only on pages", 30, { pages: [B] }); ws.removeEvent(x.id, { mode: "timeline" }); const r = ws.removeEvent(x.id, { mode: "all" }); assert.strictEqual(r.wasDetached, true); assert.ok(!ws.timelineData().detached.some((e) => e.id === x.id));
  ws.restoreEvent({ event: r.event, detached: true, off: r.off }); const d = ws.timelineData(); assert.ok(d.detached.some((e) => e.id === x.id) && !d.events.some((e) => e.id === x.id), "back where it was: on pages only");
});
t("the legacy deleteEvent still deletes completely", () => { const x = ev("Legacy", 40, { pages: [B] }); const g = ws.deleteEvent(x.id); assert.strictEqual(g.id, x.id); assert.ok(!ws.timelineData().detached.some((e) => e.id === x.id)); });
t("detached events survive a reload of timelines.json", () => { const x = ev("Persist", 50, { pages: [B] }); ws.removeEvent(x.id, { mode: "timeline" }); const ws2 = new Workspace(dir); const d = ws2.timelineData(); assert.ok(d.detached.some((e) => e.id === x.id && e.off.name === camp.name)); });
t("unreachable detached events (no page shows them any more) are cleaned up at the next start", () => { const x = ev("Orphan", 60, { pages: [B] }); ws.removeEvent(x.id, { mode: "timeline" }); ws.updateEvent(x.id, { pages: [] }); const ws2 = new Workspace(dir); assert.ok(!ws2.timelineData().detached.some((e) => e.id === x.id)); });
console.log(`${n} checks`);
