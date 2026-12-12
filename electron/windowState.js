/** Window position / size memory. Pure helpers (testable without Electron) – main.js stores the result in config.json as `windowState`. */
const MIN_W = 360, MIN_H = 400;
const num = (n) => typeof n === "number" && Number.isFinite(n);

/** Intersection area of two rectangles. */
function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
/**
 * Bounds to open with: the saved ones when they still land on a connected display (a monitor that was unplugged since must not hide the window),
 * otherwise the defaults. `displays` = [{ workArea:{x,y,width,height} }]. Returns { width, height, x?, y?, maximized }.
 */
function restoreBounds(saved, displays, defaults = { width: 1100, height: 800 }) {
  const out = { width: defaults.width, height: defaults.height, maximized: false };
  if (!saved || !num(saved.width) || !num(saved.height)) return out;
  const b = { width: Math.max(MIN_W, Math.round(saved.width)), height: Math.max(MIN_H, Math.round(saved.height)) };
  if (num(saved.x) && num(saved.y)) {
    const r = { x: Math.round(saved.x), y: Math.round(saved.y), ...b };
    // at least a 120 x 60 piece of the window has to be on a screen, so it can be grabbed
    const ok = (displays || []).some((d) => { const wa = d.workArea; const o = overlap(r, wa); return o >= Math.min(120 * 60, b.width * b.height) && overlap({ x: r.x, y: r.y, width: b.width, height: 60 }, wa) > 0; });
    if (ok) { b.x = r.x; b.y = r.y; } else if (displays && displays.length) { // keep the size, centre it on the primary display
      const wa = displays[0].workArea; b.width = Math.min(b.width, wa.width); b.height = Math.min(b.height, wa.height); b.x = Math.round(wa.x + (wa.width - b.width) / 2); b.y = Math.round(wa.y + (wa.height - b.height) / 2);
    }
  }
  return { ...b, maximized: !!saved.maximized };
}
/** What to store for a window: the normal (not maximised / full screen) bounds + whether it was maximised. */
function snapshot(win) {
  const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
  return { x: b.x, y: b.y, width: b.width, height: b.height, maximized: !!win.isMaximized() };
}

/** Window ids: "" is the window that uses the plain tab list; every other window has a small number ("2", "3" …) and its own tab list (localStorage `tabs.w<id>`). The lowest number not in use. */
function nextWinId(used) { const u = new Set([...used].map(String)); let n = 2; while (u.has(String(n))) n++; return String(n); }
/** The set of windows to bring back at the next start: [{ win, bounds }] for the workspace `dir`; entries without a usable id are dropped, ids are unique. */
function sessionFor(saved, dir) {
  if (!saved || saved.dir !== dir || !Array.isArray(saved.list)) return [];
  const seen = new Set(); const out = [];
  for (const e of saved.list) { const id = e && e.win != null ? String(e.win).replace(/\W/g, "") : null; if (id === null || seen.has(id)) continue; seen.add(id); out.push({ win: id, bounds: e.bounds || null }); }
  return out.slice(0, 12);
}
/**
 * "Close all windows" closes them one after the other: if every close rewrote the session, only the last window would be remembered.
 * So a window that was closed only updates the session a moment later – and not at all when the app quits meanwhile (`quitting()`) or nothing is left (`count()`).
 * Returns the timer.
 */
function saveSessionLater(save, { delay = 1500, quitting = () => false, count = () => 1 } = {}) {
  const t = setTimeout(() => { if (!quitting() && count() > 0) save(); }, delay); if (t && t.unref) t.unref(); return t;
}
module.exports = { restoreBounds, snapshot, overlap, nextWinId, sessionFor, saveSessionLater };
