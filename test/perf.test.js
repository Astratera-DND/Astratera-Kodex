/** Speed work must not change answers: the fast name-clash engine against the v0.59.0 reference, chunked scan, prepared lookups, cached sync scan, memoised page scans. */
const fs = require("fs"), path = require("path"), os = require("os"), assert = require("assert");
const OLD = require("./fixtures/nameClash.reference.js"), NEW = require("../src/nameClash.js"); const { Workspace } = require("../src/store"); const { Sync } = require("../src/sync");
let failed = 0; const t = async (name, fn) => { try { await fn(); console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e && e.stack || e)); } };
let seed = 987654; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const pick = (a) => a[Math.floor(r() * a.length)];
const syl = ["ka", "ro", "vel", "dan", "mi", "tor", "sha", "lin", "bre", "gar", "ix", "ul", "ven", "or", "zan", "el", "mar", "thi", "so", "ran", "sch", "ph", "ck", "gh", "wei", "ber", "ei", "ou", "ys", "qu", "ce", "ge"];
const titles = ["", "", "", "Captain ", "Mr. ", "Dr. ", "Lord "], tail = ["", "", "", " Hold", " Station", "s", " Reach", " Wake"];
const mk = () => { let s = ""; for (let i = 0, k = 1 + Math.floor(r() * 3); i < k; i++) s += pick(syl); return s[0].toUpperCase() + s.slice(1); };
const mutate = (n) => { const c = [...n]; const k = Math.floor(r() * 4), i = Math.floor(r() * c.length); if (k === 0) c.splice(i, 1); else if (k === 1) c.splice(i, 0, pick("aeioubdgktsvfmnrlh".split(""))); else if (k === 2) c[i] = pick("aeioubdgktsvfmnrlhcz".split("")); else if (i < c.length - 1) { const x = c[i]; c[i] = c[i + 1]; c[i + 1] = x; } return c.join(""); };
const full = (b) => pick(titles) + b + pick(tail) + (r() < 0.2 ? " " + mk() : "");

(async () => {
  await t("fast compare() = reference compare() on 40,000 random pairs (a third of them real near misses)", () => {
    let hits = 0; for (let k = 0; k < 40000; k++) { const a = mk(), b = r() < 0.6 ? mutate(a) : mk(); const A = full(a), B = full(b); const o = OLD.compare(A, B), w = NEW.compare(A, B); if (o) hits++; assert.deepStrictEqual(w, o, `${A} | ${B}`); }
    assert.ok(hits > 5000, "the sample has to contain real matches (" + hits + ")");
  });
  const pages = []; const types = ["npc", "npc", "npc", "city", "faction", "monster", "district"];
  for (let i = 0; i < 260; i++) { const base = mk(); pages.push({ id: "p" + i, title: full(r() < 0.3 && pages.length ? mutate(pages[Math.floor(r() * pages.length)].title.replace(/^\S+\. |^Captain |^Lord /, "")) : base), type: pick(types), placeParent: i > 10 && r() < 0.5 ? "p" + Math.floor(r() * 10) : null }); }
  await t("scan(), scanAsync() and the reference engine list the same pairs in the same order", async () => {
    const a = OLD.scan(pages, {}), b = NEW.scan(pages, {}), c = await NEW.scanAsync(pages, {}, { budget: 1 });
    assert.ok(a.length > 20, "pairs " + a.length); assert.deepStrictEqual(b, a); assert.deepStrictEqual(c, a);
  });
  await t("scanAsync hands the thread back (many small slices) and can be abandoned", async () => {
    let slices = 0; const c = await NEW.scanAsync(pages, {}, { budget: 1, onProgress: () => slices++ }); assert.ok(c.length > 0 && slices >= 3, "slices " + slices);
    let n = 0; const cut = await NEW.scanAsync(pages, {}, { budget: 1, stop: () => ++n > 1 }); assert.strictEqual(cut, null);
  });
  await t("similarTo with prepared lookups = similarTo on the page list = reference", () => {
    const ctx = NEW.prepare(pages); for (let k = 0; k < 40; k++) { const nm = full(mutate(pages[Math.floor(r() * pages.length)].title.replace(/^\S+\. /, ""))); const self = r() < 0.5 ? pages[Math.floor(r() * pages.length)].id : null;
      const o = OLD.similarTo(nm, pages, { selfId: self, limit: 8 }); assert.deepStrictEqual(NEW.similarTo(nm, ctx, { selfId: self, limit: 8 }), o, nm); assert.deepStrictEqual(NEW.similarTo(nm, pages, { selfId: self, limit: 8 }), o, nm); }
  });
  await t("the whole scan of 400 names is fast (under 1.5 s even on a slow machine)", () => {
    const many = []; for (let i = 0; i < 400; i++) many.push({ id: "q" + i, title: mk() + " " + mk(), type: "npc" }); const t0 = Date.now(); NEW.scan(many, {}); const ms = Date.now() - t0; assert.ok(ms < 1500, ms + " ms");
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-perf-")); const ws = new Workspace(dir); ws.init("perf");
  const P = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
  const save = (id, doc, extra = {}) => ws.savePage({ id, kind: "page", type: "page", title: id, tags: [], props: [], relations: [], doc, ...extra });
  await t("page scans (checkbox list, culture sections, DC usage) are remembered until a page changes", () => {
    save("a", { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [P("buy dice")] }] }] }); save("b", { type: "doc", content: [P("plain")] });
    const one = ws.pageTasks(); assert.strictEqual(one.length, 1); assert.strictEqual(ws.pageTasks(), one, "same object = served from memory");
    save("b", { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [P("paint")] }] }] }); const two = ws.pageTasks(); assert.notStrictEqual(two, one); assert.strictEqual(two.length, 2);
    ws.trashPage("a"); assert.strictEqual(ws.pageTasks().length, 1, "a deleted page leaves the list");
    assert.strictEqual(ws.dcCheckUsage(), ws.dcCheckUsage()); assert.deepStrictEqual(ws.loreData().sections, ws.loreData().sections);
  });
  await t("the index is written a moment after saving, and at the latest when the program ends", async () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "codex-perf2-")); const w2 = new Workspace(d2); w2.init("x"); const n = () => JSON.parse(fs.readFileSync(path.join(d2, "index.json"), "utf8")).length;
    for (const id of ["m", "n", "o"]) w2.savePage({ id, kind: "page", type: "page", title: id, tags: [], props: [], relations: [], doc: { type: "doc", content: [P("x")] } });
    assert.ok(n() < 3, "not written for every save"); assert.ok(fs.existsSync(path.join(d2, "index.dirty")), "marker while the write is pending");
    const w3 = new Workspace(d2); assert.strictEqual(w3.index().size, 3, "a crash before the write: the next start rebuilds from the page files"); await new Promise((res) => setTimeout(res, 900)); assert.strictEqual(n(), 3); assert.ok(!fs.existsSync(path.join(d2, "index.dirty")), "marker removed after the write");
  });
  await t("sync: the asynchronous scan finds exactly what the synchronous one finds, and re-uses hashes of unchanged files", async () => {
    fs.mkdirSync(path.join(dir, "assets"), { recursive: true }); for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(dir, "assets", "0000000" + i + "-p" + i + ".png"), Buffer.alloc(100 + i)); fs.writeFileSync(path.join(dir, "assets", "x.exe"), "nope");
    const sy = new Sync(dir); const a = sy.scanLocal(); const b = await sy.scanLocalAsync(); assert.deepStrictEqual(b, a); assert.ok(Object.keys(a.files).length > 30 && a.skipped === 1);
    const before = sy._hc.size; assert.ok(before > 0); const c = await sy.scanLocalAsync(); assert.deepStrictEqual(c, a);
    const f = path.join(dir, "pages", "b.json"); const txt = fs.readFileSync(f, "utf8"); fs.writeFileSync(f, txt.replace('"title":"b"', '"title":"B2"')); const d = await sy.scanLocalAsync(); assert.notStrictEqual(d.files["pages/b.json"].h, a.files["pages/b.json"].h, "a changed file is hashed again");
  });
  console.log(failed ? `\n${failed} FAILED` : "\nall ok"); process.exit(failed ? 1 : 0);
})();
