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
module.exports = { restoreBounds, snapshot, overlap };
