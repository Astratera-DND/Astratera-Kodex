/** The window part of layouts (electron/layoutHost.js) with fake windows: capture and load (new windows first, old ones closed after, ids, focus). */
const assert = require("assert"); const H = require("../electron/layoutHost"); const LAY = require("../src/layouts"); const { nextWinId } = require("../electron/windowState");
let failed = 0; const t = async (name, fn) => { try { await fn(); console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e && e.stack || e)); } };
const log = [];
const fake = (name, state, { focused = false, gone = false, bad = false } = {}) => ({ name, destroyed: gone, focused, minimized: false,
  isDestroyed() { return this.destroyed; }, isFocused() { return this.focused; }, isMinimized() { return this.minimized; }, restore() { log.push("restore " + name); }, show() { log.push("show " + name); }, focus() { log.push("focus " + name); },
  close() { log.push("close " + name); this.destroyed = true; }, webContents: { executeJavaScript: async () => { if (bad) throw new Error("loading"); return state; } } });
const snap = (w) => ({ x: 1, y: 2, width: 800, height: 600, maximized: w.name === "B" });

(async () => {
  await t("capture asks every window for its tabs, skips unusable ones, remembers the focused one", async () => {
    const A = fake("A", { tabs: [{ hist: ["home"], i: 0 }], active: 0 }), B = fake("B", { tabs: [{ hist: ["p1"], i: 0 }, { hist: ["p2"], i: 0 }], active: 1 }, { focused: true });
    const C = fake("C", null), D = fake("D", { tabs: [] }, { bad: true }), E = fake("E", {}, { gone: true });
    const r = await H.capture(new Set([A, C, B, D, E]), snap);
    assert.strictEqual(r.windows.length, 2); assert.strictEqual(r.focus, 1); assert.strictEqual(r.windows[1].bounds.maximized, true); assert.strictEqual(r.windows[1].active, 1);
    const saved = LAY.save([], "x", r.windows, r.focus); assert.strictEqual(saved.layout.windows.length, 2);
  });
  await t("load opens the new windows first with fresh ids and their tabs, then closes the old ones, then focuses the saved one", async () => {
    log.length = 0; const old1 = fake("old1"), old2 = fake("old2"); const windows = new Set([old1, old2]); const winIds = new Map([[old1, ""], [old2, "2"]]); const opened = [];
    const layout = LAY.save([], "Playing", [{ bounds: { x: 0, y: 0, width: 900, height: 700 }, tabs: [{ hist: ["a"], i: 0 }], active: 0 }, { bounds: { x: 900, y: 0, width: 900, height: 700 }, tabs: [{ hist: ["b", "c"], i: 1 }, { hist: ["d"], i: 0 }], active: 1 }], 1).layout;
    let timer = null;
    const r = await H.load(layout, { windows, winIds, flush: async () => log.push("flush"), nextWinId, encodeBoot: LAY.encodeBoot, delay: (fn) => { timer = fn; },
      openWindow: ({ restore, boot }) => { const w = fake("new" + restore.win); opened.push({ restore, boot }); windows.add(w); winIds.set(w, restore.win); log.push("open " + restore.win); return w; } });
    assert.deepStrictEqual(log, ["flush", "open 3", "open 4", "close old1", "close old2"]); // never zero windows
    assert.deepStrictEqual(opened.map((o) => o.restore.win), ["3", "4"]); assert.ok(!["", "2"].includes(opened[0].restore.win)); assert.strictEqual(opened[1].restore.bounds.x, 900);
    assert.deepStrictEqual(LAY.decodeBoot(opened[1].boot), { tabs: [{ hist: ["b", "c"], i: 1 }, { hist: ["d"], i: 0 }], active: 1 });
    assert.strictEqual(r.length, 2); log.length = 0; timer(); assert.deepStrictEqual(log, ["show new4", "focus new4"]); // the layout's focus index = 1
  });
  await t("a minimised focus window is restored; a window that vanished meanwhile is left alone", async () => {
    log.length = 0; const w1 = fake("w1"); const windows = new Set([w1]); const winIds = new Map([[w1, ""]]); let timer; let nw;
    const layout = LAY.save([], "x", [{ bounds: null, tabs: [{ hist: ["a"], i: 0 }], active: 0 }], 0).layout;
    await H.load(layout, { windows, winIds, flush: async () => {}, nextWinId, encodeBoot: LAY.encodeBoot, delay: (fn) => { timer = fn; }, openWindow: ({ restore }) => { nw = fake("n"); nw.minimized = true; return nw; } });
    log.length = 0; timer(); assert.deepStrictEqual(log, ["restore n", "show n", "focus n"]);
    nw.destroyed = true; log.length = 0; timer(); assert.deepStrictEqual(log, []);
  });
  console.log(failed ? `\n${failed} FAILED` : "\nall ok"); process.exit(failed ? 1 : 0);
})();
