/**
 * The window part of the layouts feature, with everything it needs handed in – so it can be tested with fake windows (Electron cannot run in the tests).
 * main.js passes the real thing. See src/layouts.js for the data.
 */

/** Every window as it is now: its place and size and its tabs (asked from the window itself, so nothing has to be saved first). → { windows, focus } */
async function capture(windows, snapshot) {
  const out = []; let focus = 0;
  for (const w of [...windows]) {
    if (w.isDestroyed()) continue;
    let st = null; try { st = await w.webContents.executeJavaScript("window.codexApp && window.codexApp.tabState ? window.codexApp.tabState() : null"); } catch (e) { /* still loading */ }
    if (!st || !Array.isArray(st.tabs)) continue;
    if (w.isFocused()) focus = out.length;
    out.push({ bounds: snapshot(w), tabs: st.tabs, active: st.active });
  }
  return { windows: out, focus };
}

/**
 * Bring a layout back. The new windows are opened FIRST (each starts with its tabs, given in its address), only then the old ones are closed:
 * the app never has zero windows (which would quit it), and no old window can write its tab list over a new one – the new ones get ids that are not in use.
 * Returns the new windows (in the layout's order).
 */
async function load(layout, { windows, winIds, flush, openWindow, nextWinId, encodeBoot, delay = setTimeout }) {
  await flush();
  const old = [...windows].filter((w) => !w.isDestroyed()); const taken = [...winIds.values()]; const fresh = [];
  const opened = layout.windows.map((lw) => { const id = nextWinId([...taken, ...fresh]); fresh.push(id); return openWindow({ restore: { win: id, bounds: lw.bounds }, boot: encodeBoot(lw.tabs, lw.active) }); });
  old.forEach((w) => { try { w.close(); } catch (e) { /* already gone */ } });
  const f = opened[layout.focus] || opened[0];
  delay(() => { if (f && !f.isDestroyed()) { if (f.isMinimized()) f.restore(); f.show(); f.focus(); } }, 400);
  return opened;
}
module.exports = { capture, load };
