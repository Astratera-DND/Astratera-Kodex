/**
 * Window layouts: a named snapshot of every open window – its place and size, and its tabs (with their back/forward history).
 * Pure (no Electron, no DOM) so the desktop shell, the dialogs and the tests share it.
 *
 * layout = { id, name, savedAt, focus, windows: [{ bounds: { x, y, width, height, maximized }, tabs: [{ hist: [location…], i }], active }] }
 * A location is what a tab shows: a page id, "home", "timeline:<id>", "type:<key>" …
 */
const MAX = { layouts: 100, windows: 12, tabs: 40, hist: 40, name: 60, loc: 300 };
const num = (n) => typeof n === "number" && Number.isFinite(n);

/** Tabs as the window keeps them → tidy copy (only text locations, a valid position in the history, limits). null when nothing usable is left. */
function cleanTabs(tabs, active) {
  if (!Array.isArray(tabs)) return null; const out = [];
  for (const t of tabs.slice(0, MAX.tabs)) {
    if (!t || !Array.isArray(t.hist)) continue;
    const want = Number.isInteger(t.i) ? t.i : t.hist.length - 1; let hist = [], i = 0;
    t.hist.forEach((l, k) => { if (typeof l === "string" && l && l.length <= MAX.loc) { if (k <= want) i = hist.length; hist.push(l); } });
    if (!hist.length) continue;
    if (hist.length > MAX.hist) { const drop = hist.length - MAX.hist; hist = hist.slice(drop); i = Math.max(0, i - drop); }
    out.push({ hist, i: Math.min(i, hist.length - 1) });
  }
  if (!out.length) return null;
  return { tabs: out, active: Number.isInteger(active) ? Math.min(Math.max(active, 0), out.length - 1) : 0 };
}
function cleanBounds(b) {
  if (!b || !num(b.width) || !num(b.height)) return null;
  const o = { width: Math.round(b.width), height: Math.round(b.height), maximized: !!b.maximized };
  if (num(b.x) && num(b.y)) { o.x = Math.round(b.x); o.y = Math.round(b.y); }
  return o;
}
function cleanWindow(w) {
  const t = w && cleanTabs(w.tabs, w.active); if (!t) return null;
  return { bounds: cleanBounds(w.bounds), tabs: t.tabs, active: t.active };
}
const cleanName = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, MAX.name);
const newId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** One stored layout → tidy copy, or null when it has no window with a tab. */
function cleanLayout(l) {
  if (!l || typeof l !== "object") return null; const name = cleanName(l.name); if (!name) return null;
  const windows = (Array.isArray(l.windows) ? l.windows : []).map(cleanWindow).filter(Boolean).slice(0, MAX.windows); if (!windows.length) return null;
  return { id: typeof l.id === "string" && l.id ? l.id.slice(0, 40) : newId(), name, savedAt: num(l.savedAt) ? l.savedAt : Date.now(), focus: Number.isInteger(l.focus) ? Math.min(Math.max(l.focus, 0), windows.length - 1) : 0, windows };
}
/** The list as stored (any garbage dropped, ids and names unique, newest-saved first is NOT forced – the order is the person's). */
function cleanList(list) {
  const out = [], ids = new Set(), names = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const l = cleanLayout(raw); if (!l) continue; const k = l.name.toLowerCase();
    if (ids.has(l.id)) l.id = newId(); if (names.has(k)) continue; ids.add(l.id); names.add(k); out.push(l);
  }
  return out.slice(0, MAX.layouts);
}
const sameName = (a, b) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase();
const byName = (list, name) => list.find((l) => sameName(l.name, name)) || null;

/** Save: a layout with the same name (any capitals) is replaced and keeps its id, its name as written and its place in the list. → { list, layout, replaced } */
function save(list, name, windows, focus = 0, now = Date.now()) {
  const nm = cleanName(name); if (!nm) throw new Error("Give the layout a name");
  const l = cleanLayout({ name: nm, windows, focus, savedAt: now }); if (!l) throw new Error("There is no window with a tab to save");
  const cur = cleanList(list); const old = byName(cur, nm);
  if (old) { l.id = old.id; l.name = old.name; return { list: cur.map((x) => (x.id === old.id ? l : x)), layout: l, replaced: true }; }
  if (cur.length >= MAX.layouts) throw new Error("That is a lot of layouts – delete one first");
  return { list: [...cur, l], layout: l, replaced: false };
}
function rename(list, id, name) {
  const nm = cleanName(name); if (!nm) throw new Error("Give the layout a name");
  const cur = cleanList(list); const l = cur.find((x) => x.id === id); if (!l) throw new Error("That layout is gone");
  const other = byName(cur, nm); if (other && other.id !== id) throw new Error("There already is a layout called “" + other.name + "”");
  return cur.map((x) => (x.id === id ? { ...x, name: nm } : x));
}
const remove = (list, id) => cleanList(list).filter((x) => x.id !== id);

/** Words describing a layout, for the list and for searching: { windows, tabs, lines: ["Timeline · Mira", …] (one per window), text }. `titleOf(location)` gives a tab its name. */
function describe(layout, titleOf = (l) => l) {
  const lines = layout.windows.map((w) => w.tabs.map((t) => String(titleOf(t.hist[t.i]) || t.hist[t.i])).join(" · "));
  return { windows: layout.windows.length, tabs: layout.windows.reduce((n, w) => n + w.tabs.length, 0), lines, text: layout.name + " " + lines.join(" ") };
}
/** Search: every word has to appear in the name or in a tab title (any capitals, accents ignored by `fold`); name hits first, then the list order. */
function search(list, query, titleOf, fold = (s) => String(s).toLowerCase()) {
  const words = fold(query).split(/\s+/).filter(Boolean); if (!words.length) return list.slice();
  const out = [];
  list.forEach((l, i) => { const nm = fold(l.name), all = fold(describe(l, titleOf).text); if (words.every((w) => all.includes(w))) out.push({ l, i, hit: words.every((w) => nm.includes(w)) ? 0 : 1 }); });
  return out.sort((a, b) => a.hit - b.hit || a.i - b.i).map((x) => x.l);
}

/** Tabs of a window → the text that is put into the address of the new window (`boot`), and back. URL-safe base64 of UTF-8 JSON; works in Node and in the browser. */
function encodeBoot(tabs, active) {
  const t = cleanTabs(tabs, active); if (!t) return ""; const json = JSON.stringify(t);
  if (typeof Buffer !== "undefined") return Buffer.from(json, "utf8").toString("base64url");
  const bytes = new TextEncoder().encode(json); let s = ""; bytes.forEach((b) => (s += String.fromCharCode(b))); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeBoot(text) {
  try {
    const b64 = String(text || "").replace(/-/g, "+").replace(/_/g, "/"); let json;
    if (typeof Buffer !== "undefined") json = Buffer.from(b64, "base64").toString("utf8");
    else { const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); json = new TextDecoder().decode(bytes); }
    const o = JSON.parse(json); return o ? cleanTabs(o.tabs, o.active) : null;
  } catch (e) { return null; }
}

module.exports = { MAX, cleanTabs, cleanBounds, cleanWindow, cleanLayout, cleanList, cleanName, save, rename, remove, byName, describe, search, encodeBoot, decodeBoot, newId };
