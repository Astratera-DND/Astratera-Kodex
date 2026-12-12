/**
 * Timelines in the app:
 *  - renderTimelineView: the "Timeline" page – tabs per timeline, lanes (tracks) drawn to scale / in equal steps, or a plain list.
 *      Milestone timelines have a draggable playhead ("today"), a side panel with what is valid now + what happened until today,
 *      named ranges (stacked bands at the top) and an Edit mode to drag / stretch events and ranges.
 *  - openEventEditor:    the dialog to add / edit an event (title, type, colour, track, time, rich text, linked pages)
 *  - mountTimelineBlock: the page block that lists the events linked to the current page
 * Data and maths: src/timeline.js (shared with the future Kurator export).
 */
import * as TL from "../../src/timeline.js";
import { pageIconHtml, cx, api, esc, confirmBox, askText, askChoice, TYPES } from "../cx.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";
import { mountMiniEditor, ideaDoc } from "./idea-editor.js";

const colorVar = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : `var(--c-${c || "gray"}, var(--c-gray))`);
const first = (t) => String(t || "").split("\n").map((x) => x.trim()).find(Boolean) || "";
const pageChip = (id) => { const m = cx.pages.get(id); return m ? `<a class="cx-tl-chip" href="#" data-open="${id}">${pageIconHtml(m)} ${esc(m.title || "Untitled")}</a>` : ""; };
const wireChips = (root) => root.querySelectorAll("[data-open]:not(.cx-toggle)").forEach((a) => { a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); cx.openPage(a.dataset.open, { newTab: e.ctrlKey || e.metaKey }); }; });
/** The event with the days the order implies (a milestone that only has a length starts when the one before it ends) – see TL.withDays. */
let dayCache = { src: null, id: null, map: null };
const resolvedEv = (tl, ev) => { if (tl.scale !== "ordinal") return ev; if (dayCache.src !== cx.tl.events || dayCache.id !== tl.id) dayCache = { src: cx.tl.events, id: tl.id, map: new Map(TL.withDays(cx.eventsOf(tl.id)).map((e) => [e.id, e])) }; return dayCache.map.get(ev.id) || ev; };
const whenOf = (tl, ev) => { const w = TL.fmtRange(tl, ev, cx.eventsOf(tl.id)); const d = tl.scale === "ordinal" ? TL.fmtEventDays(resolvedEv(tl, ev)) : ""; return d ? w + " · " + d : w; };
/** "18 days since the beginning · 4 days since “Rift”" for what the calendar knows at a point (see TL.timeAt). */
const playheadText = (info) => (info ? [TL.fmtSinceStart(info), TL.fmtSinceMajor(info)].filter(Boolean).join(" · ") : "");
/** The calendar info at the playhead of a milestone timeline (null when nothing is timed or there is no playhead). */
const headInfo = (tl, events) => { const cur = tl.current && events.find((e) => e.id === tl.current); if (!cur || !TL.hasTimes(events)) return null; const pd = TL.playDay(tl, events); if (pd != null) return TL.infoAtDay(events, pd); const R = TL.ranks(events); let k = 0; for (let i = 0; i < R.length; i++) if (R[i] <= cur.at) k = i; return TL.timeAt(events, k); };
const KIND_LABEL = { normal: "Normal", player: "👥 Player related", rumor: "🗣 Rumor" };
export const kindIcons = (ev) => (ev.kinds || []).map((k) => (k === "player" ? "👥" : k === "rumor" ? "🗣" : "")).join("") + (ev.major ? "⚑" : "");
const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const trackOf = (tl, id) => tl.tracks.find((t) => t.id === id) || tl.tracks[0];
// ---- hidden / folded tracks and rows (view state, remembered per timeline): keys "<track>" and "<track>/<sub>"
const rowsAll = (() => { try { return JSON.parse(lsGet("cx.tl.rows") || "{}") || {}; } catch { return {}; } })();
const rowsOf = (tlId) => { const r = rowsAll[tlId] || {}; return { hide: new Set(r.hide || []), fold: new Set(r.fold || []) }; };
const saveRows = (tlId, rv) => { rowsAll[tlId] = { hide: [...rv.hide], fold: [...rv.fold] }; lsSet("cx.tl.rows", JSON.stringify(rowsAll)); };
/** Is the event on a row that is shown (its track and its subtrack are not hidden)? Hidden rows also vanish from the Today panel and the list. */
/** The "Rows" popover: show / hide (eye) and fold (arrow) every track and subtrack of a timeline; hidden rows also leave the Today panel and the list. */
function openRowsMenu(x, y, tlId, redraw) {
  document.querySelectorAll(".cx-rowsmenu").forEach((n) => n.remove()); const m = document.createElement("div"); m.className = "cx-rowsmenu"; document.body.appendChild(m);
  const place = () => { const r = m.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px"; m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px"; };
  const close = () => { m.remove(); document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", key, true); };
  const away = (e) => { if (!m.contains(e.target) && !e.target.closest('[data-a="rows"]')) close(); }; const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", key, true);
  const render = () => {
    const tl = cx.timeline(tlId); if (!tl) return close(); const rv = rowsOf(tlId); const evs = cx.eventsOf(tlId).filter((e) => !TL.isHistEntry(e));
    const row = (k, name, color, n, sub, typ) => `<div class="cx-rm-row${sub ? " is-sub" : ""}${rv.hide.has(k) ? " is-off" : ""}" data-k="${esc(k)}"><button type="button" class="cx-rm-eye" data-a="eye" title="${rv.hide.has(k) ? "Show" : "Hide"} – hidden rows also leave the Today panel">${rv.hide.has(k) ? "○" : "●"}</button><span class="cx-rm-dot" style="background:${color}"></span><span class="cx-rm-name">${typ === "player" ? "👥 " : ""}${esc(name)}</span><span class="cx-rm-n">${n}</span><button type="button" class="cx-rm-fold${rv.fold.has(k) ? " is-on" : ""}" data-a="fold" title="${rv.fold.has(k) ? "Expand" : "Collapse into a thin row"}">${rv.fold.has(k) ? "▸" : "▾"}</button></div>`;
    m.innerHTML = `<div class="cx-rm-h">Rows <span class="cx-dim">– ${esc(tl.name)}</span></div>${tl.tracks.map((t) => row(t.id, t.name, colorVar(t.color), evs.filter((e) => e.track === t.id).length, false, t.type) + (t.subs || []).map((sb) => row(t.id + "/" + sb.id, sb.name, subCss(t, sb), evs.filter((e) => e.track === t.id && e.sub === sb.id).length, true)).join("")).join("")}<div class="cx-rm-foot"><button type="button" class="cx-btn cx-sb-mini" data-a="showall">Show all</button><button type="button" class="cx-btn cx-sb-mini" data-a="foldall">Collapse all</button><button type="button" class="cx-btn cx-sb-mini" data-a="unfoldall">Expand all</button></div>`;
    m.querySelectorAll(".cx-rm-row [data-a]").forEach((b) => (b.onclick = () => { const k = b.closest(".cx-rm-row").dataset.k, r = rowsOf(tlId); const set = b.dataset.a === "eye" ? r.hide : r.fold; if (set.has(k)) set.delete(k); else set.add(k); saveRows(tlId, r); render(); redraw(); }));
    m.querySelectorAll(".cx-rm-foot [data-a]").forEach((b) => (b.onclick = () => { const r = rowsOf(tlId); const all = tl.tracks.flatMap((t) => [t.id, ...(t.subs || []).map((sb) => t.id + "/" + sb.id)]); if (b.dataset.a === "showall") r.hide.clear(); else if (b.dataset.a === "foldall") all.forEach((k) => r.fold.add(k)); else r.fold.clear(); saveRows(tlId, r); render(); redraw(); }));
    place();
  };
  render();
}
const evShown = (ev, rv) => TL.isHistEntry(ev) || (!rv.hide.has(ev.track) && !(ev.sub && rv.hide.has(ev.track + "/" + ev.sub)));
// the Today panel: view, filter chips, folded track groups (remembered); the text filter and "show more" counters are not
const sideUi = (() => { try { const o = JSON.parse(lsGet("cx.tl.side") || "{}") || {}; return { view: o.view === "track" ? "track" : "time", f: Array.isArray(o.f) ? o.f : [], fold: Array.isArray(o.fold) ? o.fold : [] }; } catch { return { view: "time", f: [], fold: [] }; } })();
const saveSide = () => lsSet("cx.tl.side", JSON.stringify(sideUi)); let sideQ = ""; const gMore = {};
/** Players an event is about (only for player-related events): objects from cx.tl.players. */
export const playersOf = (ev) => ((ev.kinds || []).includes("player") ? (ev.players || []).map((id) => (cx.tl.players || []).find((p) => p.id === id)).filter(Boolean) : []);
/** Coloured bands down both sides of a card / block, one per player. */
export const bandsHtml = (ev) => { const ps = playersOf(ev); if (!ps.length) return ""; const b = ps.map((p) => `<span class="cx-band" style="background:${colorVar(p.color)}" title="${esc(p.name)}"></span>`).join(""); return `<span class="cx-bands cx-bands-l">${b}</span><span class="cx-bands cx-bands-r">${b}</span>`; };
export const playerDots = (ev) => playersOf(ev).map((p) => `<span class="cx-pdot" style="background:${colorVar(p.color)}" title="${esc(p.name)}"></span>`).join("");
export const kindClass = (ev) => (ev.kinds || []).filter((k) => k !== "normal").map((k) => " k-" + k).join("");
/** The page type an event from a History section belongs to (what it is grouped by): "folk", "location" …, or "other". */
export const histType = (ev) => { const m = ev.origin && cx.pages.get(ev.origin.page); return (m && m.type) || "other"; };
const histLabel = (type) => (type === "other" ? "Other pages" : (TYPES[type] || {}).label || type);
export const evColor = (tl, ev) => ev.color || (TL.isHistEntry(ev) ? (TYPES[histType(ev)] || {}).color : (trackOf(tl, ev.track) || {}).color) || "gray";
/** CSS colour of a subtrack: its own colour, else the track colour made brighter / darker by the sub's shade. */
export const subCss = (t, sub) => (sub.color ? colorVar(sub.color) : TL.shadeCss(colorVar(t.color), sub.shade));
/** CSS colour of an event on the timeline (its own colour, else its subtrack's, else its track's / page type's). */
export const evCss = (tl, ev) => {
  if (!ev.color && !ev.sub && !TL.isHistEntry(ev)) return colorVar(evColor(tl, ev));
  if (!ev.color && ev.sub && !TL.isHistEntry(ev)) { const t = trackOf(tl, ev.track); const sub = t && (t.subs || []).find((x) => x.id === ev.sub); if (sub) return subCss(t, sub); }
  return colorVar(evColor(tl, ev));
};
/** The extra lanes for history entries, one per page type, in a fixed order. */
const histLanes = (events) => { const types = [...new Set(events.filter(TL.isHistEntry).map(histType))].sort((a, b) => Object.keys(TYPES).indexOf(a) - Object.keys(TYPES).indexOf(b)); return types.map((ty) => ({ id: "hist:" + ty, name: "History · " + histLabel(ty), color: (TYPES[ty] || {}).color || "gray", pageId: null, virtual: true, type: ty })); };

// ------------------------------------------------------------------------------------------------- kind colours
/** Player-related and rumor events have their own colour (workspace setting `kindColors`); put them on the page as CSS variables. */
/** #rrggbb of a picked colour (a palette name is looked up in the theme); null when nothing was picked. */
function hexOf(c) { if (!c) return null; if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase(); const v = getComputedStyle(document.documentElement).getPropertyValue("--c-" + c).trim(); if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase(); const m = v.match(/(\d+)[ ,]+(\d+)[ ,]+(\d+)/); return m ? "#" + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("") : null; }
export function applyKindColors() { const c = TL.kindColors(cx.settings.kindColors); const st = document.documentElement.style; st.setProperty("--k-player", c.player); st.setProperty("--k-rumor", c.rumor); return c; }

// ------------------------------------------------------------------------------------------------- colour picker
/** Small popover: palette + a real colour input. Resolves a palette name, "#rrggbb", "" (= reset, only with allowReset) or undefined (closed). */
export function pickColor(anchor, current, { allowReset = false, resetLabel = "Use the track colour" } = {}) {
  return new Promise((resolve) => {
    document.querySelectorAll(".cx-colorpop").forEach((m) => m.remove());
    const m = document.createElement("div"); m.className = "cx-menu cx-colorpop"; m.style.display = "block";
    const hex = /^#/.test(current || "") ? current : "#5e87c9";
    m.innerHTML = `<div class="cx-cp-grid">${TL.COLORS.map((c) => `<button type="button" class="cx-cp-sw${c === current ? " is-on" : ""}" data-c="${c}" style="background:${colorVar(c)}" title="${c}"></button>`).join("")}</div>
      <label class="cx-cp-custom"><span>Custom</span><input type="color" value="${hex}" data-custom></label>${allowReset ? `<button type="button" class="cx-btn cx-sb-mini" data-reset>${esc(resetLabel)}</button>` : ""}`;
    document.body.appendChild(m); const r = anchor.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px"; m.style.top = Math.max(4, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + "px";
    const close = (v) => { m.remove(); document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", onKey, true); resolve(v); };
    const away = (e) => { if (!m.contains(e.target)) close(undefined); }; const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(undefined); } };
    document.addEventListener("mousedown", away, true); document.addEventListener("keydown", onKey, true);
    m.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => close(b.dataset.c)));
    m.querySelector("[data-custom]").onchange = (e) => close(e.target.value);
    const rs = m.querySelector("[data-reset]"); if (rs) rs.onclick = () => close("");
  });
}

// ------------------------------------------------------------------------------------------------- event editor
/**
 * Add or edit an event. opts: { id } to edit; or { timelineId, trackId, pages, at, to, kinds, title, doc | text } as defaults for a new one.
 * Resolves the saved event, or null when cancelled / deleted.
 */
/** The three day fields of the editor: what is typed, and which two were typed last (the third one is calculated from them). */
const fmtD = (v) => (v == null ? "" : String(Math.round(v * 1000) / 1000));
function dayState(ev) {
  const d = { s: fmtD(ev && ev.day), l: fmtD(ev && ev.len), e: fmtD(ev && ev.dayEnd), order: [] };
  for (const k of ["s", "l", "e"]) if (d[k] !== "") d.order.push(k); if (d.order.length > 2) d.order = ["s", "l"]; // all three known: start and length are the two, the end follows
  return d;
}
/** Drag to reorder with a grip handle (pointer based): `items` = the children of `container` matching itemSel; onDrop(from, to) with indices among them. A line shows where it lands. */
function sortable(container, itemSel, gripSel, onDrop) {
  container.querySelectorAll(gripSel).forEach((grip) => grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return; e.preventDefault(); const items = [...container.children].filter((c) => c.matches(itemSel)); const item = grip.closest(itemSel); const from = items.indexOf(item); if (from < 0 || items.length < 2) return;
    const rects = items.map((n) => n.getBoundingClientRect()); const cr = container.getBoundingClientRect(); const y0 = e.clientY; const others = items.filter((n) => n !== item); let slot = from;
    grip.setPointerCapture(e.pointerId); item.classList.add("is-dragging"); const line = document.createElement("div"); line.className = "cx-drop-line"; container.appendChild(line);
    const move = (m) => {
      item.style.transform = `translateY(${m.clientY - y0}px)`; slot = others.filter((n) => { const r = rects[items.indexOf(n)]; return r.top + r.height / 2 < m.clientY; }).length;
      const y = slot < others.length ? rects[items.indexOf(others[slot])].top : rects[items.indexOf(others[others.length - 1])].bottom; line.style.top = y - cr.top + container.scrollTop + "px";
    };
    const up = () => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); item.classList.remove("is-dragging"); item.style.transform = ""; line.remove(); if (slot !== from) onDrop(from, slot); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up); move(e);
  }));
}
/**
 * Pick an event by clicking it on the timeline that is open behind the editor. `modes` ([{k,label}], 2+) asks "start or end?" in a small menu afterwards.
 * Resolves { id, mode } · null (cancelled) · undefined (that timeline is not on screen – use pickEventDialog).
 */
function pickOnTimeline(timelineId, { exclude = null, modes = [], hint = "Click an event on the timeline" } = {}) {
  const cv = document.querySelector(`.cx-tl-canvas[data-tl="${timelineId}"]`); if (!cv) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const bar = document.createElement("div"); bar.className = "cx-pickbar"; bar.innerHTML = `<b>${esc(hint)}</b><span class="cx-dim"> · Esc cancels</span><span class="cx-spacer"></span><button type="button" class="cx-btn cx-sb-mini" data-x>Cancel</button>`; document.body.appendChild(bar); document.body.classList.add("cx-picking");
    const end = (v) => { document.removeEventListener("click", onClick, true); document.removeEventListener("pointerdown", block, true); document.removeEventListener("mousedown", block, true); document.removeEventListener("keydown", onKey, true); bar.remove(); setTimeout(() => document.body.classList.remove("cx-picking"), 0); resolve(v); };
    const evOf = (t) => { const n = t.closest && t.closest(".cx-tl-ev"); return n && cv.contains(n) ? n : null; };
    const block = (e) => { if (evOf(e.target)) { e.stopPropagation(); } };
    const onClick = (e) => { const n = evOf(e.target); if (!n) return; e.preventDefault(); e.stopPropagation(); if (n.dataset.id === exclude) { cx.toast("That is the event you are editing."); return; }
      const id = n.dataset.id; if (modes.length > 1) popMenu(e.clientX, e.clientY, [{ head: (cx.tl.events.find((x) => x.id === id) || {}).title || "" }, ...modes.map((m) => ({ label: m.label, fn: () => end({ id, mode: m.k }) }))]); else end({ id, mode: modes[0] ? modes[0].k : null }); };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(null); } };
    bar.querySelector("[data-x]").onclick = () => end(null);
    document.addEventListener("click", onClick, true); document.addEventListener("pointerdown", block, true); document.addEventListener("mousedown", block, true); document.addEventListener("keydown", onKey, true);
  });
}
/** A searchable list of the events of a timeline, by track and sorted by time. Resolves { id, mode } or null. With `modes` every row has a button per mode. */
function pickEventDialog(timelineId, { exclude = null, modes = [], title = "Choose an event" } = {}) {
  return new Promise((resolve) => {
    const tl = cx.timeline(timelineId); if (!tl) return resolve(null); const events = cx.eventsOf(tl.id).filter((e) => !TL.isHistEntry(e)); const L = tl.scale === "ordinal" && TL.hasTimes(events) ? TL.dayLayout(events) : null; const key = (e) => (L ? L.map.get(e.id).s : e.at);
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.innerHTML = `<div class="cx-modal cx-pkdlg"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" name="q" placeholder="Search by title, track or text…" autocomplete="off"><div class="cx-pk-evs"></div><div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>Cancel</button></div></div>`;
    const listEl = wrap.querySelector(".cx-pk-evs"); const done = (v) => { document.removeEventListener("keydown", onKey, true); wrap.remove(); resolve(v); };
    const draw = () => {
      const q = wrap.querySelector("input").value.trim().toLowerCase();
      listEl.innerHTML = tl.tracks.map((t) => { const evs = events.filter((e) => e.track === t.id && e.id !== exclude && (!q || (e.title + " " + t.name + " " + (e.text || "")).toLowerCase().includes(q))).sort((a, b) => key(a) - key(b) || a.at - b.at); if (!evs.length) return "";
        return `<div class="cx-pk-g" style="--tc:${colorVar(t.color)}"><span class="cx-tl-dot"></span>${esc(t.name)}</div>${evs.map((e) => { const sb = e.sub && (t.subs || []).find((x) => x.id === e.sub); return `<div class="cx-pkev" data-id="${e.id}"><span class="cx-pkev-t">${kindIcons(e)} ${esc(e.title)}</span><span class="cx-dim cx-pkev-w">${esc(whenOf(tl, e))}${sb ? " · " + esc(sb.name) : ""}</span>${modes.map((m) => `<button type="button" class="cx-btn cx-sb-mini" data-m="${m.k}">${esc(m.label)}</button>`).join("")}</div>`; }).join("")}`; }).join("") || `<div class="cx-dim cx-side-empty">No event found.</div>`;
      listEl.querySelectorAll(".cx-pkev").forEach((r) => { r.onclick = (e) => { const b = e.target.closest("[data-m]"); if (modes.length && !b) return; done({ id: r.dataset.id, mode: b ? b.dataset.m : null }); }; });
    };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); } };
    wrap.querySelector("input").oninput = draw; wrap.querySelector("[data-x]").onclick = () => done(null); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); document.addEventListener("keydown", onKey, true);
    document.body.appendChild(wrap); draw(); wrap.querySelector("input").focus();
  });
}
/**
 * Deleting an event. Without `all` only the copy you are on goes: on the timeline it is taken off the timeline, and pages that show it keep their copy.
 * `all` removes it everywhere. Says what will happen first; Ctrl+Z and the toast's Undo bring it back. Resolves true when something was removed.
 */
export async function deleteEventFlow(ev, { all = false } = {}) {
  let copies = []; try { copies = (await api.eventCopies(ev.id)).pages || []; } catch (e) { copies = []; }
  const offTl = !cx.tl.events.some((e) => e.id === ev.id); const names = copies.map((p) => `<b>${esc(p.title)}</b>`); const list = names.length > 6 ? names.slice(0, 6).join(", ") + ` and ${names.length - 6} more` : names.join(", ");
  let mode = null;
  if (!copies.length) { if (await confirmBox({ title: `Delete “${ev.title || "Untitled event"}”?`, body: "It is not shown anywhere else. You can undo this with Ctrl+Z right afterwards.", ok: "Delete", danger: true })) mode = "all"; }
  else if (all || offTl) { if (await confirmBox({ title: `Delete all copies of “${ev.title || "Untitled event"}”?`, body: `It is removed ${offTl ? "from" : "from the timeline and from"} ${copies.length === 1 ? "this page" : "these pages"}: ${list}. A block that shows it stays behind as a small note you can remove. You can undo this with Ctrl+Z right afterwards.`, ok: "Delete all copies", danger: true })) mode = "all"; }
  else mode = await askChoice({ title: `Remove “${ev.title || "Untitled event"}” from the timeline?`, body: `It stays on ${list}, with its text. You can undo this with Ctrl+Z right afterwards.<br><br><span class="cx-dim">“Delete all copies” removes it from ${copies.length === 1 ? "that page" : "those pages"} too.</span>`, choices: [{ label: "Remove from the timeline", value: "timeline", primary: true }, { label: "Delete all copies", value: "all", danger: true }] });
  if (!mode) return false;
  const r = await cx.removeEventCopy(ev.id, mode);
  cx.toast(r.detached ? `Removed from the timeline – still on ${copies.length} page${copies.length === 1 ? "" : "s"}` : "Event deleted", { action: { label: "Undo", fn: () => cx.runUndo(r.entry) } });
  return true;
}

export function openEventEditor(opts = {}) {
  return new Promise((resolve) => {
    const existing = opts.id ? cx.eventById(opts.id) : null; const offTl = !!existing && !cx.tl.events.some((e) => e.id === existing.id); // offTl: only lives on pages
    const tls = cx.tl.timelines; if (!tls.length) return resolve(null);
    const tl0 = (existing && cx.timeline(existing.timeline)) || cx.timeline(opts.timelineId) || tls[0];
    const st = { timeline: tl0.id, track: (existing && existing.track) || opts.trackId || null, sub: (existing && existing.sub) || opts.subId || null, pages: [...((existing && existing.pages) || opts.pages || [])], kinds: [...((existing && existing.kinds) || opts.kinds || ["normal"])], color: (existing && existing.color) || null, players: [...((existing && existing.players) || [])], major: !!(existing && existing.major), days: dayState(existing || (opts.day != null ? { day: opts.day } : null)), kindsTouched: !!(existing || opts.kinds) };
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<form class="cx-modal cx-ev"><div class="cx-modal-title">${existing ? "Edit event" : "New event"}</div>
      <input class="cx-input" name="title" placeholder="What happened?" autocomplete="off">
      <div class="cx-ev-kinds"><span class="cx-dim">Type</span>${TL.KINDS.map((k) => `<button type="button" class="cx-kind" data-k="${k}">${KIND_LABEL[k]}</button>`).join("")}<span class="cx-spacer"></span><span class="cx-dim">Colour</span><button type="button" class="cx-tr-dot" data-a="color" title="Colour of this event"></button><span class="cx-dim cx-ev-ctext"></span></div>
      <div class="cx-ev-players"><span class="cx-dim">Players</span><span class="cx-ev-pchips"></span><button type="button" class="cx-btn cx-sb-mini" data-a="players">Manage players…</button></div>
      <div class="cx-ev-row"><label class="cx-sb-f"><span>Timeline</span><select class="cx-input" name="timeline"></select></label><label class="cx-sb-f"><span>Track</span><select class="cx-input" name="track"></select></label><label class="cx-sb-f cx-ev-subf" hidden><span>Subtrack</span><select class="cx-input" name="sub"></select></label></div>
      <div class="cx-ev-time"></div>
      <div class="cx-ev-text"></div>
      <div class="cx-ev-pages"><span class="cx-dim">Linked pages</span><span class="cx-ev-chips"></span><button type="button" class="cx-btn cx-sb-mini" data-addpage>+ Link page</button></div>
      <div class="cx-modal-actions">${existing ? `<button type="button" class="cx-btn cx-btn-danger-ghost" data-act="delete" title="${opts.here ? "Only this copy: the event stays everywhere else" : offTl ? "It only lives on pages: this deletes it" : "Takes it off the timeline. Pages that show it keep their copy"}">${esc(opts.here ? opts.here.label : offTl ? "Delete" : "Delete")}</button><button type="button" class="cx-btn cx-btn-danger-ghost" data-act="deleteall" hidden title="The timeline and every page that shows it">Delete all copies</button>${offTl ? `<button type="button" class="cx-btn" data-act="putback">Put back on the timeline</button>` : ""}` : ""}<span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Save</button></div></form>`;
    const f = wrap.querySelector("form"); const title = f.elements.title; title.value = existing ? existing.title : (opts.title || "");
    if (offTl) { const n = document.createElement("div"); n.className = "cx-dim cx-ev-linknote"; n.textContent = `Not on a timeline any more${existing.off && existing.off.when ? " (it was " + existing.off.when + (existing.off.name ? " on “" + existing.off.name + "”" : "") + ")" : ""}. It stays on the pages that show it.`; title.after(n); }
    if (existing && existing.origin && existing.origin.link) { const n = document.createElement("div"); n.className = "cx-dim cx-ev-linknote"; n.textContent = `🔗 Linked to the text on “${(cx.pages.get(existing.origin.page) || {}).title || "its page"}” – when that text changes, title, time and text here follow it. Edit it there.`; title.after(n); }
    const tlSel = f.elements.timeline, trSel = f.elements.track, subSel = f.elements.sub, subBox = wrap.querySelector(".cx-ev-subf"), timeBox = wrap.querySelector(".cx-ev-time");
    tlSel.innerHTML = tls.map((t) => `<option value="${t.id}"${t.id === st.timeline ? " selected" : ""}>${esc(t.name)}</option>`).join("");
    const mini = mountMiniEditor(wrap.querySelector(".cx-ev-text"), { doc: existing ? ideaDoc({ doc: existing.doc, text: existing.text }) : opts.doc ? opts.doc : opts.text ? ideaDoc({ text: opts.text }) : null, placeholder: "Details … (type @ to link a page)" });
    const curTl = () => cx.timeline(st.timeline);
    const drawPlayers = () => {
      const box = wrap.querySelector(".cx-ev-players"); box.style.display = st.kinds.includes("player") ? "" : "none"; const ps = cx.tl.players || [];
      wrap.querySelector(".cx-ev-pchips").innerHTML = ps.map((p) => `<button type="button" class="cx-kind cx-pchip${st.players.includes(p.id) ? " is-on" : ""}" data-p="${esc(p.id)}"><span class="cx-pdot" style="background:${colorVar(p.color)}"></span>${esc(p.name)}</button>`).join("") || `<span class="cx-dim">none yet – leave empty for “the whole party”</span>`;
      wrap.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => { st.players = st.players.includes(b.dataset.p) ? st.players.filter((x) => x !== b.dataset.p) : [...st.players, b.dataset.p]; drawPlayers(); }));
    };
    wrap.querySelector('[data-a="players"]').onclick = async () => { await openPlayersDialog(); drawPlayers(); };
    const drawKinds = () => { wrap.querySelectorAll(".cx-kind[data-k]").forEach((b) => b.classList.toggle("is-on", st.kinds.includes(b.dataset.k))); drawPlayers(); };
    wrap.querySelectorAll(".cx-kind[data-k]").forEach((b) => (b.onclick = () => { st.kindsTouched = true; const k = b.dataset.k; st.kinds = st.kinds.includes(k) ? st.kinds.filter((x) => x !== k) : [...st.kinds, k]; if (!st.kinds.length) st.kinds = ["normal"]; drawKinds(); }));
    const dot = wrap.querySelector('[data-a="color"]');
    const drawColor = () => { const tl = curTl(); const tr = tl.tracks.find((t) => t.id === trSel.value) || tl.tracks[0]; const sb = tr && (tr.subs || []).find((x) => x.id === subSel.value); dot.style.background = st.color ? colorVar(st.color) : sb ? subCss(tr, sb) : colorVar(tr && tr.color); wrap.querySelector(".cx-ev-ctext").textContent = st.color ? "" : "(track colour)"; };
    dot.onclick = async () => { const c = await pickColor(dot, st.color, { allowReset: true }); if (c === undefined) return; st.color = c || null; drawColor(); };
    const drawTracks = () => { const tl = curTl(); if (!tl.tracks.some((t) => t.id === st.track)) st.track = tl.tracks[0].id; trSel.innerHTML = tl.tracks.map((t) => `<option value="${t.id}"${t.id === st.track ? " selected" : ""}>${esc(t.name)}</option>`).join(""); drawSubs(); };
    const drawSubs = () => { const tl = curTl(); const tr = tl.tracks.find((t) => t.id === trSel.value) || tl.tracks[0]; const subs = (tr && tr.subs) || []; if (!subs.some((x) => x.id === st.sub)) st.sub = null; subBox.hidden = !subs.length; subSel.innerHTML = `<option value="">Main row</option>` + subs.map((x) => `<option value="${esc(x.id)}"${x.id === st.sub ? " selected" : ""}>${esc(x.name)}</option>`).join(""); drawColor(); };
    trSel.onchange = () => { st.track = trSel.value; st.sub = null; drawSubs(); autoKinds(); };
    /** A new event in a player track is player related – until the kind was chosen by hand. */
    const autoKinds = () => { if (existing || st.kindsTouched) return; const tr = curTl().tracks.find((t) => t.id === trSel.value); const want = tr && tr.type === "player" ? ["player"] : ["normal"]; if (st.kinds.join() !== want.join()) { st.kinds = want; drawKinds(); } };
    subSel.onchange = () => { st.sub = subSel.value || null; drawColor(); };
    const drawChips = () => { wrap.querySelector(".cx-ev-chips").innerHTML = st.pages.map((id) => `<span class="cx-tl-chip">${pageIconHtml(cx.pages.get(id))} ${esc(cx.pageTitle(id) || "(deleted page)")} <button type="button" class="cx-sb-x" data-rm="${id}" title="Unlink">✕</button></span>`).join(""); wrap.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { st.pages = st.pages.filter((x) => x !== b.dataset.rm); drawChips(); })); };
    let clearLink = () => {};
    const drawTime = () => {
      const tl = curTl(); const same = existing && existing.timeline === tl.id;
      if (tl.scale === "ordinal") {
        const evs = cx.eventsOf(tl.id).filter((e) => !existing || e.id !== existing.id); const opt = (v, l, sel) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(l)}</option>`;
        const clickedAt = !existing && opts.at != null && tl.id === opts.timelineId ? opts.at : null; // a plus-click put it here
        if (!st.posInit || st.posInit !== tl.id) { st.posInit = tl.id; const ln = same && existing.after && evs.find((e) => e.id === existing.after); st.link = ln ? { id: ln.id, at: existing.afterAt === "start" ? "start" : "end" } : null; st.until = same && existing.to != null ? existing.to : !existing && opts.to != null ? opts.to : null; st.pos = st.link ? "link" : same ? "keep" : clickedAt != null ? "at:" + clickedAt : "end"; }
        timeBox.innerHTML = `<div class="cx-ev-row"><div class="cx-sb-f"><span>Position</span><select class="cx-input" name="pos"></select><div class="cx-ev-pk"><button type="button" class="cx-btn cx-sb-mini" data-pk="tl" title="The window hides – click the event this one should follow, then choose its start or end">Pick on the timeline</button><button type="button" class="cx-btn cx-sb-mini" data-pk="list" title="Search the events by track and time">Choose from a list…</button></div></div>
          <div class="cx-sb-f"><span>Until (optional range)</span><div class="cx-ev-until"><span class="cx-ev-until-t"></span></div><div class="cx-ev-pk"><button type="button" class="cx-btn cx-sb-mini" data-pu="tl">Pick on the timeline</button><button type="button" class="cx-btn cx-sb-mini" data-pu="list">Choose from a list…</button><button type="button" class="cx-btn cx-sb-mini" data-pu="clear" title="No range">✕</button></div></div></div>
          <div class="cx-ev-days"><div class="cx-ev-row"><label class="cx-sb-f"><span>Starts on day</span><input class="cx-input" name="dstart" autocomplete="off" placeholder="e.g. 0 · 18"></label><label class="cx-sb-f"><span>Lasts</span><input class="cx-input" name="dlen" autocomplete="off" placeholder="e.g. 14 · 2 weeks"></label><label class="cx-sb-f"><span>Ends on day</span><input class="cx-input" name="dend" autocomplete="off" placeholder="e.g. 14"></label></div>
          <label class="cx-ev-major"><input type="checkbox" name="major"${st.major ? " checked" : ""}> <b>Major event</b> – the playhead then counts the days since this event as well</label>
          <div class="cx-dim cx-ev-hint">Time is optional – a milestone without days only keeps its place in the order. Fill in any two of start, length and end and the third follows. “After: …” links the milestone to the end of that one: it starts when that one ends and keeps following it. A milestone with only a length (and no link) starts when the ones before it end.</div></div>`;
        const dIn = { s: f.elements.dstart, l: f.elements.dlen, e: f.elements.dend }; const dv = (k) => TL.parseDays(dIn[k].value);
        const showDays = () => { const set = st.days.order.slice(-2); for (const k of ["s", "l", "e"]) { if (document.activeElement !== dIn[k]) dIn[k].value = st.days[k]; dIn[k].classList.toggle("is-derived", st.days.order.length >= 2 && !set.includes(k) && st.days[k] !== ""); } };
        const onDay = (k) => {
          const d = st.days; d[k] = dIn[k].value.trim(); d.order = d.order.filter((x) => x !== k); if (d[k] !== "") d.order.push(k);
          if (d.order.length >= 2) { const set = d.order.slice(-2); const other = ["s", "l", "e"].find((x) => !set.includes(x)); const n = (x) => TL.parseDays(d[x]);
            const [a, b] = [n(set[0]), n(set[1])]; const has = (x) => set.includes(x);
            if (a != null && b != null) { const sv = has("s") ? n("s") : null, lv = has("l") ? n("l") : null, ev = has("e") ? n("e") : null; let out = null;
              if (other === "e") out = sv + lv; else if (other === "l") out = ev - sv; else out = ev - lv;
              d[other] = out != null && Number.isFinite(out) && !(other === "l" && out < 0) ? fmtD(out) : ""; } }
          if (st.link && st.days.s !== "") clearLink(); // an own start day replaces the link
          showDays();
        };
        for (const k of ["s", "l", "e"]) { dIn[k].value = st.days[k]; dIn[k].oninput = () => onDay(k); dIn[k].onblur = showDays; } showDays();
        f.elements.major.onchange = (e) => (st.major = e.target.checked);
        // ---- position: select + a link to another event (picked by clicking it, or from a list); the link and the start day exclude each other
        const posSel = f.elements.pos, tName = (e) => e.title + (tl.tracks.length > 1 && trackOf(tl, e.track) ? " · " + trackOf(tl, e.track).name : ""), opt2 = (v, l) => `<option value="${esc(v)}"${st.pos === v ? " selected" : ""}>${esc(l)}</option>`;
        const drawPos = () => { const lk = st.link && evs.find((e) => e.id === st.link.id); if (!lk) st.link = null; if (!st.link && st.pos === "link") st.pos = same ? "keep" : clickedAt != null ? "at:" + clickedAt : "end";
          posSel.innerHTML = (st.link ? opt2("link", `Linked: starts when “${tName(lk)}” ${st.link.at === "start" ? "starts" : "ends"}`) : "") + (same ? opt2("keep", (st.link ? "Keep the place, remove the link (" : "Keep position (") + TL.fmtAt(tl, existing.at, cx.eventsOf(tl.id)) + ")") : "") + (clickedAt != null ? opt2("at:" + clickedAt, "Where you clicked") : "") + opt2("start", "At the start") + opt2("end", "At the end");
          const u = st.until != null ? evs.find((e) => e.at === st.until) : null; wrap.querySelector(".cx-ev-until-t").textContent = u ? `“${u.title}” (${TL.fmtAt(tl, u.at, cx.eventsOf(tl.id))})` : st.until != null ? TL.fmtAt(tl, st.until, cx.eventsOf(tl.id)) : "—"; };
        posSel.onchange = () => { st.pos = posSel.value; if (st.pos !== "link") st.link = null; drawPos(); };
        clearLink = () => { st.link = null; st.pos = same ? "keep" : clickedAt != null ? "at:" + clickedAt : "end"; drawPos(); };
        const setLink = (id, mode) => { st.link = { id, at: mode === "start" ? "start" : "end" }; st.pos = "link"; st.days.s = ""; if (st.days.l !== "") st.days.e = ""; st.days.order = st.days.order.filter((k) => st.days[k] !== ""); showDays(); drawPos(); };
        const pick = async (via, what) => {
          const modes = what === "pos" ? [{ k: "end", label: "Starts when it ends" }, { k: "start", label: "Starts when it starts" }] : []; const ex = existing ? existing.id : null;
          const hint = what === "pos" ? "Click the event this one should follow" : "Click the event where the range should end";
          let r; if (via === "tl") { wrap.style.display = "none"; r = await pickOnTimeline(tl.id, { exclude: ex, modes, hint }); wrap.style.display = ""; if (r === undefined) { cx.toast("That timeline is not open behind this window – choose from the list instead."); r = await pickEventDialog(tl.id, { exclude: ex, modes, title: hint.replace("Click", "Choose") }); } }
          else r = await pickEventDialog(tl.id, { exclude: ex, modes, title: hint.replace("Click", "Choose") });
          if (!r) return; if (what === "pos") setLink(r.id, r.mode); else { const e = evs.find((x) => x.id === r.id); st.until = e ? e.at : null; drawPos(); }
        };
        wrap.querySelectorAll("[data-pk]").forEach((b) => (b.onclick = () => pick(b.dataset.pk, "pos")));
        wrap.querySelectorAll("[data-pu]").forEach((b) => (b.onclick = () => { if (b.dataset.pu === "clear") { st.until = null; drawPos(); } else pick(b.dataset.pu, "until"); }));
        drawPos();
      } else {
        const unit = tl.unit || "year";
        timeBox.innerHTML = `<div class="cx-ev-row"><label class="cx-sb-f"><span>When</span><input class="cx-input" name="when" placeholder="e.g. 300 ${unit}s ago · now · in 5" value="${esc(existing && same ? TL.fmtAt(tl, existing.at) : opts.at != null ? TL.fmtAt(tl, opts.at) : "")}"></label>
          <label class="cx-sb-f"><span>Until (optional range)</span><input class="cx-input" name="until" placeholder="e.g. 250 ${unit}s ago" value="${esc(existing && same && existing.to != null ? TL.fmtAt(tl, existing.to) : !existing && opts.to != null ? TL.fmtAt(tl, opts.to) : "")}"></label></div><div class="cx-dim cx-ev-hint">“Now” is year 0 – the past counts backwards: <i>300 ${unit}s ago</i> or <i>-300</i>.</div>`;
      }
    };
    tlSel.onchange = () => { st.timeline = tlSel.value; drawTracks(); autoKinds(); drawTime(); };
    drawKinds(); drawTracks(); autoKinds(); drawTime(); drawChips();
    const done = (v) => { document.removeEventListener("keydown", onKey, true); mini.destroy(); wrap.remove(); resolve(v); };
    const err = (msg) => { cx.toast(msg); };
    f.onsubmit = async (e) => {
      e.preventDefault(); const tl = curTl(); const d = { title: title.value.trim() || "Untitled event", timeline: tl.id, track: trSel.value, sub: subSel.value || null, pages: st.pages, doc: mini.doc(), kinds: st.kinds, color: st.color, players: st.kinds.includes("player") ? st.players.filter((id) => (cx.tl.players || []).some((p) => p.id === id)) : [] };
      if (tl.scale === "ordinal") {
        const pos = f.elements.pos.value; const all = cx.eventsOf(tl.id).filter((x) => !existing || x.id !== existing.id);
        const same = existing && existing.timeline === tl.id; d.after = null; d.afterAt = null;
        if (pos === "keep") d.at = existing.at;
        else if (pos.startsWith("at:")) d.at = Number(pos.slice(3)); // where the plus-click put it
        else if (pos === "start") d.at = TL.atAfter(all, null);
        else if (pos === "end") d.at = TL.atAfter(all, "end");
        else if (pos === "link" && st.link) { d.after = st.link.id; d.afterAt = st.link.at; d.at = same && existing.after === st.link.id && (existing.afterAt || "end") === st.link.at ? existing.at : st.link.at === "start" ? (all.find((x) => x.id === st.link.id) || { at: TL.atAfter(all, "end") }).at : TL.atJoin(all, st.link.id, trSel.value); } // linked: it starts when that event ends / starts; it joins a column instead of pushing a gap into the other tracks
        d.to = st.until != null ? st.until : null; if (d.to != null && d.to <= d.at) d.to = null;
        for (const [k, name, label] of [["day", "dstart", "start"], ["len", "dlen", "length"], ["dayEnd", "dend", "end"]]) { const raw = f.elements[name].value.trim(); const v = raw === "" ? null : TL.parseDays(raw); if (raw !== "" && v == null) { f.elements[name].focus(); return err(`Could not read the ${label} – try “14”, “2 weeks” or “36 h”`); } d[k] = v; }
        if (d.day != null && d.dayEnd != null && d.dayEnd < d.day) { f.elements.dend.focus(); return err("The end day is before the start day"); }
        d.major = !!f.elements.major.checked;
      } else {
        const at = TL.parseAt(f.elements.when.value); if (at == null) { f.elements.when.focus(); return err("Could not read the time – try “300 years ago”, “now” or “-300”"); }
        d.at = at; const u = f.elements.until.value.trim(); if (u) { const to = TL.parseAt(u); if (to == null) { f.elements.until.focus(); return err("Could not read the end of the range"); } d.to = to; } else d.to = null;
        if (d.to != null && d.to < d.at) { const x = d.at; d.at = d.to; d.to = x; }
      }
      let saved; try { saved = await cx.saveEvent({ ...(existing ? { id: existing.id } : {}), ...d }); } catch (er) { return err("Could not save the event"); }
      done(saved);
    };
    wrap.querySelector("[data-addpage]").onclick = async () => { const id = await pickPage({ title: "Link a page to this event" }); if (id && !st.pages.includes(id)) { st.pages.push(id); drawChips(); } };
    wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    const del = wrap.querySelector("[data-act=delete]"), delAll = wrap.querySelector("[data-act=deleteall]"), putBack = wrap.querySelector("[data-act=putback]");
    if (del) del.onclick = async () => {
      if (opts.here) { done(null); await opts.here.fn(); return; } // "this copy" = the one on the page you came from
      if (await deleteEventFlow(existing)) done(null);
    };
    if (delAll) delAll.onclick = async () => { if (await deleteEventFlow(existing, { all: true })) done(null); };
    if (putBack) putBack.onclick = async () => { await cx.putBackOnTimeline(existing.id); done(null); cx.toast("Put back on “" + ((cx.timeline(existing.timeline) || {}).name || "the timeline") + "”"); };
    if (existing && delAll) api.eventCopies(existing.id).then((r) => { if ((r.pages || []).length && (opts.here || !offTl)) delAll.hidden = false; else if (opts.here) delAll.hidden = false; }).catch(() => { if (opts.here) delAll.hidden = false; });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    // Escape / Ctrl+Enter work even when the focus has slipped out of the dialog (e.g. after a double click), but only for the topmost dialog
    const onKey = (e) => { if (document.querySelector(".cx-colorpop") || document.body.classList.contains("cx-picking")) return; const top = [...document.querySelectorAll(".cx-modal-wrap")].pop(); if (top !== wrap) return; if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); f.requestSubmit(); } };
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(wrap); title.focus(); setTimeout(() => { if (wrap.isConnected && !wrap.contains(document.activeElement)) title.focus(); }, 50);
  });
}

/** A light read-only HTML preview of an event's rich text (paragraphs, lists, bold/italic/…, page names) for the cards; falls back to the plain text. */
function previewHtml(ev) {
  const doc = ev && ev.doc && ev.doc.type === "doc" ? ev.doc : null; if (!doc) return esc(String((ev && ev.text) || "").trim()).replace(/\n/g, "<br>");
  const inline = (n) => {
    if (n.type === "text") { let h = esc(n.text || ""); for (const m of n.marks || []) { const t = { bold: "strong", italic: "em", strike: "s", underline: "u", code: "code" }[m.type]; if (t) h = `<${t}>${h}</${t}>`; } return h; }
    if (n.type === "pageMention") return `<span class="cx-tl-mention">${esc((n.attrs && n.attrs.label) || "")}</span>`;
    if (n.type === "hardBreak") return "<br>";
    return (n.content || []).map(inline).join("");
  };
  const block = (n) => {
    switch (n.type) {
      case "paragraph": return `<p>${(n.content || []).map(inline).join("")}</p>`;
      case "heading": return `<p><strong>${(n.content || []).map(inline).join("")}</strong></p>`;
      case "bulletList": case "taskList": return `<ul>${(n.content || []).map(block).join("")}</ul>`;
      case "orderedList": return `<ol>${(n.content || []).map(block).join("")}</ol>`;
      case "listItem": case "taskItem": return `<li>${(n.content || []).map(block).join("")}</li>`;
      case "blockquote": return `<blockquote>${(n.content || []).map(block).join("")}</blockquote>`;
      default: return (n.content || []).some((c) => c.type === "text" || c.type === "pageMention") ? `<p>${(n.content || []).map(inline).join("")}</p>` : (n.content || []).map(block).join("");
    }
  };
  return (doc.content || []).map(block).join("");
}

// ------------------------------------------------------------------------------------------------- delete a timeline
async function deleteTimelineFlow(tl) {
  const n = cx.tl.events.filter((e) => e.timeline === tl.id).length;
  if (!(await confirmBox({ title: `Delete the timeline “${tl.name}”?`, body: `${n} event${n === 1 ? "" : "s"} will be removed with it. (A copy stays in backups/timelines.)`, ok: "Delete timeline", danger: true }))) return false;
  await api.timelineDelete(tl.id); await cx.refreshTimelines(); return true;
}

// ------------------------------------------------------------------------------------------------- tracks / settings dialog
function openTimelineSettings(tlId) {
  return new Promise((resolve) => {
    const tl = cx.timeline(tlId); if (!tl) return resolve(false);
    const st = { name: tl.name, unit: tl.unit, kc: TL.kindColors(cx.settings.kindColors), tracks: tl.tracks.map((t) => ({ ...t, subs: (t.subs || []).map((x) => ({ ...x })) })) };
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    const draw = () => {
      wrap.innerHTML = `<form class="cx-modal cx-ev"><div class="cx-modal-title">Timeline settings</div>
        <div class="cx-ev-row"><label class="cx-sb-f"><span>Name</span><input class="cx-input" name="name" value="${esc(st.name)}"></label>${tl.kind === "history" ? `<label class="cx-sb-f"><span>Unit</span><input class="cx-input" name="unit" value="${esc(st.unit)}" placeholder="year"></label>` : ""}</div>
        <div class="cx-ev-row cx-kc-row"><span class="cx-kc-lbl">Event colours <span class="cx-dim">(all timelines)</span></span><button type="button" class="cx-kc" data-kc="player" title="Colour of player-related events"><i style="background:${st.kc.player}"></i>Player related</button><button type="button" class="cx-kc" data-kc="rumor" title="Colour of rumors"><i style="background:${st.kc.rumor}"></i>Rumor</button><button type="button" class="cx-btn cx-sb-mini" data-a="kcreset" title="Back to the default colours"${st.kc.player === TL.KIND_COLORS.player && st.kc.rumor === TL.KIND_COLORS.rumor ? " disabled" : ""}>Reset</button></div>
        <div class="cx-dim">Tracks are the lanes – one per party, faction or person you want to follow. Click the dot to change a colour. A track can have subtracks: extra rows inside the lane, shown in a shade of the track colour (change the brightness or pick an own colour).</div>
        <div class="cx-tr-list">${st.tracks.map((t, i) => `<div class="cx-tr-block" data-i="${i}"><div class="cx-tr-row" data-i="${i}"><span class="cx-grip" title="Drag to reorder – the subtracks go with the track">⠿</span><button type="button" class="cx-tr-dot" style="background:${colorVar(t.color)}" data-a="color" title="Change colour"></button><input class="cx-input" data-a="name" value="${esc(t.name)}"><button type="button" class="cx-btn cx-sb-mini" data-a="page" title="Link a page, e.g. the faction">${t.pageId ? esc((cx.pages.get(t.pageId) || {}).icon || "📄") + " " + esc(cx.pageTitle(t.pageId) || "?") : "Link page"}</button><button type="button" class="cx-btn cx-sb-mini cx-tr-ptype${t.type === "player" ? " is-on" : ""}" data-a="ptype" title="A player track: every new event in it is marked as player related (you can still change that per event)">👥 Player track</button><button type="button" class="cx-sb-x" data-a="del" title="Remove track"${st.tracks.length < 2 ? " disabled" : ""}>✕</button></div>${(t.subs || []).map((x, j) => `<div class="cx-sub-row" data-i="${i}" data-j="${j}"><span class="cx-grip" title="Drag to reorder this row">⠿</span><button type="button" class="cx-tr-dot" style="background:${subCss(t, x)}" data-a="scolor" title="Change colour (the track colour shaded by default)"></button><input class="cx-input" data-a="sname" value="${esc(x.name)}" title="Name of the row"><label class="cx-sub-shade" title="Brightness compared to the track colour${x.color ? " (not used while the row has its own colour)" : ""}"><span>☀</span><input type="range" min="-40" max="40" step="2" data-a="sshade" value="${Math.round(x.shade * 100)}"${x.color ? " disabled" : ""}></label><button type="button" class="cx-sb-x" data-a="sdel" title="Remove this subtrack – its events go back to the main row">✕</button></div>`).join("")}<div class="cx-sub-add"><button type="button" class="cx-btn cx-sb-mini" data-a="sadd" data-i="${i}"${(t.subs || []).length >= TL.MAX_SUBS ? " disabled" : ""}>+ Subtrack</button></div></div>`).join("")}</div>
        <button type="button" class="cx-btn cx-sb-mini" data-a="add">+ Add track</button>
        <div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-danger-ghost" data-act="delete">Delete timeline…</button><span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Save</button></div></form>`;
      const f = wrap.querySelector("form");
      f.elements.name.oninput = (e) => (st.name = e.target.value); if (f.elements.unit) f.elements.unit.oninput = (e) => (st.unit = e.target.value);
      wrap.querySelectorAll("[data-kc]").forEach((b) => (b.onclick = async () => { const c = await pickColor(b, st.kc[b.dataset.kc]); const h = hexOf(c); if (h) { st.kc[b.dataset.kc] = h; draw(); } }));
      wrap.querySelector('[data-a="kcreset"]').onclick = () => { st.kc = { ...TL.KIND_COLORS }; draw(); };
      wrap.querySelectorAll(".cx-tr-row").forEach((row) => {
        const i = Number(row.dataset.i);
        row.querySelector('[data-a="name"]').oninput = (e) => (st.tracks[i].name = e.target.value);
        row.onclick = async (e) => {
          const b = e.target.closest("[data-a]"); if (!b || b.dataset.a === "name") return; const a = b.dataset.a;
          if (a === "color") { const c = await pickColor(b, st.tracks[i].color); if (c === undefined || c === "") return; st.tracks[i].color = c; }
          else if (a === "del") st.tracks.splice(i, 1);
          else if (a === "ptype") st.tracks[i].type = st.tracks[i].type === "player" ? "normal" : "player";
          else if (a === "page") { const id = await pickPage({ title: "Link a page to this track", allowNone: true, noneLabel: "No page" }); if (id === null) return; st.tracks[i].pageId = id || null; }
          draw();
        };
      });
      const mv = (arr, a, b) => { const [x] = arr.splice(a, 1); arr.splice(b, 0, x); };
      sortable(wrap.querySelector(".cx-tr-list"), ".cx-tr-block", ".cx-tr-row > .cx-grip", (a, b) => { mv(st.tracks, a, b); draw(); }); // tracks (with their subtracks)
      wrap.querySelectorAll(".cx-tr-block").forEach((blk) => sortable(blk, ".cx-sub-row", ".cx-sub-row > .cx-grip", (a, b) => { mv(st.tracks[Number(blk.dataset.i)].subs, a, b); draw(); })); // subtracks of one track
      wrap.querySelectorAll(".cx-sub-row").forEach((row) => {
        const t = st.tracks[Number(row.dataset.i)], j = Number(row.dataset.j), x = t.subs[j];
        row.querySelector('[data-a="sname"]').oninput = (e) => (x.name = e.target.value);
        const dotEl = row.querySelector('[data-a="scolor"]');
        row.querySelector('[data-a="sshade"]').oninput = (e) => { x.shade = Number(e.target.value) / 100; dotEl.style.background = subCss(t, x); };
        row.onclick = async (e) => {
          const b = e.target.closest("button[data-a]"); if (!b) return; const a = b.dataset.a;
          if (a === "scolor") { const c = await pickColor(b, x.color, { allowReset: true, resetLabel: "Shade of the track colour" }); if (c === undefined) return; x.color = c || null; }
          else if (a === "sdel") t.subs.splice(j, 1);
          else return;
          draw();
        };
      });
      wrap.querySelectorAll('[data-a="sadd"]').forEach((b) => (b.onclick = () => { const t = st.tracks[Number(b.dataset.i)]; t.subs = t.subs || []; t.subs.push({ id: "sub-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: "Row " + (t.subs.length + 2), shade: TL.pickShade(t.subs), color: null }); draw(); const l = wrap.querySelectorAll(`.cx-sub-row[data-i="${b.dataset.i}"] [data-a="sname"]`); l[l.length - 1].select(); }));
      wrap.querySelector('[data-a="add"]').onclick = () => { st.tracks.push({ id: "track-" + Date.now().toString(36), name: "New track", color: TL.COLORS[st.tracks.length % TL.COLORS.length], pageId: null, subs: [], type: "normal" }); draw(); const l = wrap.querySelectorAll('[data-a="name"]'); l[l.length - 1].select(); };
      const done = (v) => { wrap.remove(); resolve(v); };
      f.onsubmit = async (e) => { e.preventDefault(); await api.timelineSave(tl.id, { name: st.name, unit: st.unit, tracks: st.tracks });
        const same = st.kc.player === TL.kindColors(cx.settings.kindColors).player && st.kc.rumor === TL.kindColors(cx.settings.kindColors).rumor;
        if (!same) { const d = st.kc.player === TL.KIND_COLORS.player && st.kc.rumor === TL.KIND_COLORS.rumor; if (d) delete cx.settings.kindColors; else cx.settings.kindColors = { ...st.kc }; await api.saveSettings(cx.settings); applyKindColors(); }
        await cx.refreshTimelines(); done(true); };
      wrap.querySelector("[data-act=cancel]").onclick = () => done(false);
      wrap.querySelector("[data-act=delete]").onclick = async () => { if (await deleteTimelineFlow(tl)) done("deleted"); };
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) wrap.remove(), resolve(false); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.querySelector(".cx-colorpop")) { e.stopPropagation(); wrap.remove(); resolve(false); } });
    draw(); document.body.appendChild(wrap);
  });
}

// ------------------------------------------------------------------------------------------------- players dialog
/** The players that player-related events can name. Each gets a colour: a band down both sides of their events. */
export function openPlayersDialog() {
  return new Promise((resolve) => {
    const st = { players: (cx.tl.players || []).map((p) => ({ ...p })) }; const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    const draw = () => {
      const avail = [...cx.pages.values()].filter((m) => m.type === "player" && !st.players.some((p) => p.pageId === m.id));
      wrap.innerHTML = `<form class="cx-modal cx-ev"><div class="cx-modal-title">Players</div><div class="cx-dim">Mark a player-related event with the players it concerns: each player gets a colour band on both sides of the event.</div>
        <div class="cx-tr-list">${st.players.map((p, i) => `<div class="cx-tr-row" data-i="${i}"><button type="button" class="cx-tr-dot" style="background:${colorVar(p.color)}" data-a="color" title="Change colour"></button><input class="cx-input" data-a="name" value="${esc(p.name)}"><button type="button" class="cx-btn cx-sb-mini" data-a="page">${p.pageId ? esc(cx.pageTitle(p.pageId) || "?") : "Link page"}</button><button type="button" class="cx-sb-x" data-a="del" title="Remove">✕</button></div>`).join("") || `<div class="cx-dim">No players yet.</div>`}</div>
        <div class="cx-ev-row"><button type="button" class="cx-btn cx-sb-mini" data-a="add">+ Add player</button>${avail.length ? `<button type="button" class="cx-btn cx-sb-mini" data-a="import">+ ${avail.length} page${avail.length === 1 ? "" : "s"} of type Player</button>` : ""}</div>
        <div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Save</button></div></form>`;
      wrap.querySelectorAll(".cx-tr-row").forEach((row) => {
        const i = Number(row.dataset.i); row.querySelector('[data-a="name"]').oninput = (e) => (st.players[i].name = e.target.value);
        row.onclick = async (e) => { const b = e.target.closest("[data-a]"); if (!b || b.dataset.a === "name") return; const a = b.dataset.a;
          if (a === "color") { const c = await pickColor(b, st.players[i].color); if (!c) return; st.players[i].color = c; }
          else if (a === "del") st.players.splice(i, 1);
          else if (a === "page") { const id = await pickPage({ title: "Link the player's page", allowNone: true, noneLabel: "No page" }); if (id === null) return; st.players[i].pageId = id || null; if (id && /^player \d+$/i.test(st.players[i].name)) st.players[i].name = cx.pageTitle(id) || st.players[i].name; }
          draw(); };
      });
      const nextColor = () => TL.COLORS[(st.players.length + 4) % TL.COLORS.length];
      wrap.querySelector('[data-a="add"]').onclick = () => { st.players.push({ id: "player-" + Date.now().toString(36), name: "Player " + (st.players.length + 1), color: nextColor(), pageId: null }); draw(); const l = wrap.querySelectorAll('[data-a="name"]'); l[l.length - 1].select(); };
      const im = wrap.querySelector('[data-a="import"]'); if (im) im.onclick = () => { for (const m of avail) st.players.push({ id: "player-" + m.id.slice(0, 8), name: m.title || "Player", color: nextColor(), pageId: m.id }); draw(); };
      const done = (v) => { wrap.remove(); resolve(v); };
      wrap.querySelector("form").onsubmit = async (e) => { e.preventDefault(); await api.playersSave(st.players); await cx.refreshTimelines(); done(true); };
      wrap.querySelector("[data-act=cancel]").onclick = () => done(false);
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) wrap.remove(), resolve(false); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.querySelector(".cx-colorpop")) { e.stopPropagation(); wrap.remove(); resolve(false); } });
    draw(); document.body.appendChild(wrap);
  });
}

// ------------------------------------------------------------------------------------------------- ranges dialog
/** Named stretches of time ("The Siege of Kessel", "Act 2") shown as bands at the top of the timeline. */
function openRangesDialog(tlId) {
  return new Promise((resolve) => {
    const tl = cx.timeline(tlId); if (!tl) return resolve(false);
    const events = cx.eventsOf(tl.id); const R = TL.ranks(events); const ordinal = tl.scale === "ordinal";
    const st = { ranges: (tl.ranges || []).map((r) => ({ ...r })) };
    const snap = (v) => { let k = 0; for (let i = 0; i < R.length; i++) if (R[i] <= v) k = i; return R[k]; };
    const opts = (val) => R.map((r, i) => `<option value="${r}"${snap(val) === r ? " selected" : ""}>#${i + 1} · ${esc(events.filter((e) => e.at === r).map((e) => e.title).join(", ").slice(0, 46))}</option>`).join("");
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    const draw = () => {
      wrap.innerHTML = `<form class="cx-modal cx-ev"><div class="cx-modal-title">Ranges</div>
        <div class="cx-dim">Ranges are named stretches – an act, a war, a season. Overlapping ranges are stacked under each other at the top of the timeline.</div>
        <div class="cx-tr-list">${st.ranges.map((g, i) => `<div class="cx-tr-row cx-rg-row" data-i="${i}"><button type="button" class="cx-tr-dot" style="background:${colorVar(g.color)}" data-a="color" title="Change colour"></button><input class="cx-input" data-a="name" value="${esc(g.name)}" placeholder="Name">
          ${ordinal ? `<select class="cx-input" data-a="from" title="Start">${opts(g.from)}</select><span class="cx-dim">→</span><select class="cx-input" data-a="to" title="End">${opts(g.to)}</select>` : `<input class="cx-input" data-a="from" value="${esc(TL.fmtAt(tl, g.from))}" title="Start"><span class="cx-dim">→</span><input class="cx-input" data-a="to" value="${esc(TL.fmtAt(tl, g.to))}" title="End">`}<button type="button" class="cx-sb-x" data-a="del" title="Remove range">✕</button></div>`).join("") || `<div class="cx-dim">No ranges yet.</div>`}</div>
        <button type="button" class="cx-btn cx-sb-mini" data-a="add"${ordinal && !R.length ? " disabled title=\"Add a milestone first\"" : ""}>+ Add range</button>
        <div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Save</button></div></form>`;
      const f = wrap.querySelector("form");
      wrap.querySelectorAll(".cx-rg-row").forEach((row) => {
        const i = Number(row.dataset.i); const g = st.ranges[i];
        row.querySelector('[data-a="name"]').oninput = (e) => (g.name = e.target.value);
        for (const k of ["from", "to"]) { const el = row.querySelector(`[data-a="${k}"]`); el.onchange = () => { if (ordinal) g[k] = Number(el.value); else { const v = TL.parseAt(el.value); if (v == null) { cx.toast("Could not read that time"); el.value = TL.fmtAt(tl, g[k]); return; } g[k] = v; } if (g.to < g.from) { if (k === "from") g.to = g.from; else g.from = g.to; draw(); } }; }
        row.querySelector('[data-a="color"]').onclick = async (e) => { const c = await pickColor(e.currentTarget, g.color); if (c === undefined || c === "") return; g.color = c; draw(); };
        row.querySelector('[data-a="del"]').onclick = () => { st.ranges.splice(i, 1); draw(); };
      });
      wrap.querySelector('[data-a="add"]').onclick = () => { const a = ordinal ? R[0] : -10, b = ordinal ? R[Math.min(1, R.length - 1)] : 0; st.ranges.push({ id: "range-" + Date.now().toString(36), name: "New range", from: a, to: b, color: TL.COLORS[(st.ranges.length + 3) % TL.COLORS.length] }); draw(); const l = wrap.querySelectorAll('[data-a="name"]'); l[l.length - 1].select(); };
      const done = (v) => { wrap.remove(); resolve(v); };
      f.onsubmit = async (e) => { e.preventDefault(); await api.timelineSave(tl.id, { ranges: st.ranges }); await cx.refreshTimelines(); done(true); };
      wrap.querySelector("[data-act=cancel]").onclick = () => done(false);
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) wrap.remove(), resolve(false); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.querySelector(".cx-colorpop")) { e.stopPropagation(); wrap.remove(); resolve(false); } });
    draw(); document.body.appendChild(wrap);
  });
}

// ------------------------------------------------------------------------------------------------- the Timeline page
const dayModes = (() => { try { return JSON.parse(lsGet("cx.tl.days") || "{}"); } catch (e) { return {}; } })(); // milestone timelines: true = to scale by days (default once days exist), false = equal steps in the order
const dayModeOf = (id) => dayModes[id] !== false;
// the last state of the page (which timeline, Lanes / List, zoom, pins, scroll) is kept in localStorage, so a new window or a restart finds it again
const jsonOf = (k) => { try { const o = JSON.parse(lsGet(k) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
let selectedTl = lsGet("cx.tl.sel") || "campaign"; let modeChoice = ["lanes", "list"].includes(lsGet("cx.tl.mode")) ? lsGet("cx.tl.mode") : null;
const zoomOf = jsonOf("cx.tl.zoom"); // key (timeline id, or id:d when drawn by days) -> pixels per unit; absent = fit
const pinOf = jsonOf("cx.tl.pin"); // timeline id -> the year the DM pinned with a click (history view)
const lastScroll = jsonOf("cx.tl.scroll"); // timeline id -> { left, top }
const saveView = () => { lsSet("cx.tl.sel", selectedTl || ""); lsSet("cx.tl.mode", modeChoice || ""); const z = {}; for (const k of Object.keys(zoomOf)) if (Number.isFinite(zoomOf[k])) z[k] = zoomOf[k]; lsSet("cx.tl.zoom", JSON.stringify(z)); const pn = {}; for (const k of Object.keys(pinOf)) if (Number.isFinite(pinOf[k])) pn[k] = pinOf[k]; lsSet("cx.tl.pin", JSON.stringify(pn)); lsSet("cx.tl.scroll", JSON.stringify(lastScroll)); };
const expanded = new Set((() => { try { return JSON.parse(lsGet("cx.tl.exp") || "[]"); } catch (e) { return []; } })()); // "<timeline>/<track>" rows whose long texts are shown in full
const saveExpanded = () => lsSet("cx.tl.exp", JSON.stringify([...expanded]));
const CAP_H = 230; // a card with text grows with its text up to this height; longer texts fade out (the arrow at the track name opens the whole row)
let CARD_W = 176, ROW_H = 58; const PAD_L = 24, LABEL_W = 132, RANGE_H = 24;

export function renderTimelineView(box, { timelineId = null, onSelect = null } = {}) {
  if (timelineId) selectedTl = timelineId; // each tab keeps its own timeline: `onSelect` writes the choice into the tab's location (timeline:<id>)
  let reported = null;
  let ctrlDown = false; const setCtrl = (on) => { ctrlDown = on; if (pane) pane.classList.toggle("is-ctrl", on); };
  const onCtrlKey = (e) => { if (e.key === "Control" || e.key === "Meta") setCtrl(e.type === "keydown"); }; const onCtrlOff = () => setCtrl(false);
  window.addEventListener("keydown", onCtrlKey); window.addEventListener("keyup", onCtrlKey); window.addEventListener("blur", onCtrlOff);
  let dead = false, busy = false, scrollState = (selectedTl && lastScroll[selectedTl]) || { left: 0, top: 0 }; let pane = null;
  const ui = { hist: lsGet("cx.tl.hist") === "1", text: lsGet("cx.tl.text") === "1", panel: lsGet("cx.tl.panel") !== "0", edit: false, until: 12 };
  box.innerHTML = `<div class="cx-tlv"><div class="cx-tlv-head"></div><div class="cx-tlv-body"></div></div>`;
  const head = box.querySelector(".cx-tlv-head"), body = box.querySelector(".cx-tlv-body");

  const newTimeline = async () => {
    const name = await askText("New timeline", "e.g. Guild wars"); if (!name) return;
    const kind = await askChoice({ title: "What kind of timeline?", body: "<b>Years</b> are drawn to scale (like a universe history). <b>Milestones</b> are ordered steps with a playhead for “today” (like the campaign).", choices: [{ label: "Years", value: "history", primary: true }, { label: "Milestones", value: "campaign" }] });
    if (!kind) return;
    const t = await api.timelineNew({ name, kind }); await cx.refreshTimelines(); selectedTl = t.id; draw();
  };

  const draw = () => {
    if (dead || busy) return; const old = body.querySelector(".cx-tl-scroll"); if (old) scrollState = { left: old.scrollLeft, top: old.scrollTop };
    const tls = cx.tl.timelines;
    if (!tls.length) { head.innerHTML = `<h1>🕰 Timeline</h1>`; body.innerHTML = `<div class="cx-trash-empty"><div class="cx-dim">${cx.tl.loaded ? "No timelines yet." : "Loading…"}</div><p><button type="button" class="cx-btn cx-btn-primary" data-new>+ New timeline</button></p></div>`; const b = body.querySelector("[data-new]"); if (b) b.onclick = newTimeline; return; }
    if (!cx.timeline(selectedTl)) selectedTl = tls[0].id;
    const tl = cx.timeline(selectedTl); if (onSelect && reported !== tl.id) { reported = tl.id; onSelect(tl.id); } const allEv = cx.eventsOf(tl.id); const histN = allEv.filter(TL.isHistEntry).length; const events = allEv.filter((e) => ui.hist || !TL.isHistEntry(e)); const narrow = box.clientWidth < 720; const mode = modeChoice || (narrow ? "list" : "lanes");
    const ordinal = tl.scale === "ordinal"; const cur = ordinal && tl.current && events.find((e) => e.id === tl.current);
    head.innerHTML = `<h1>🕰 Timeline</h1><div class="cx-tlv-bar"><div class="cx-tlv-tabs">${tls.map((t) => `<button type="button" class="cx-tlv-tab${t.id === tl.id ? " is-on" : ""}" data-tl="${t.id}">${esc(t.name)}</button>`).join("")}<button type="button" class="cx-tlv-tab cx-tlv-plus" data-new title="New timeline">+</button></div><span class="cx-spacer"></span>
      ${mode === "lanes" && ordinal && TL.hasTimes(events) ? `<span class="cx-tlv-modes" title="Equal steps in the order of the milestones, or drawn to scale by days (like the history)"><button type="button" class="cx-tlv-tab${!dayModeOf(tl.id) ? " is-on" : ""}" data-scale="0">Order</button><button type="button" class="cx-tlv-tab${dayModeOf(tl.id) ? " is-on" : ""}" data-scale="1">Days</button></span>` : ""}
      ${mode === "lanes" ? `<span class="cx-tlv-zoom"><button type="button" class="cx-btn cx-sb-mini" data-z="out" title="Zoom out">−</button><button type="button" class="cx-btn cx-sb-mini" data-z="in" title="Zoom in">+</button><button type="button" class="cx-btn cx-sb-mini" data-z="fit" title="Fit everything">Fit</button></span>` : ""}
      ${mode === "lanes" ? `<span class="cx-tlv-modes" title="How much of the text the cards show"><button type="button" class="cx-tlv-tab${!ui.text ? " is-on" : ""}" data-text="0">Titles</button><button type="button" class="cx-tlv-tab${ui.text ? " is-on" : ""}" data-text="1">With text</button></span>` : ""}
      <span class="cx-tlv-modes"><button type="button" class="cx-tlv-tab${mode === "lanes" ? " is-on" : ""}" data-mode="lanes">Lanes</button><button type="button" class="cx-tlv-tab${mode === "list" ? " is-on" : ""}" data-mode="list">List</button></span>
      ${ordinal ? `<button type="button" class="cx-btn${ui.panel ? " is-on" : ""}" data-a="panel" title="Show what is valid today">Today</button>` : ""}
      ${ordinal ? "" : `<button type="button" class="cx-btn${ui.hist ? " is-on" : ""}" data-a="hist" title="Entries added from History sections with “Add to timeline”. They sit in their own lanes at the bottom, grouped by page type.">Show history entries${histN ? ` <span class="cx-side-n">${histN}</span>` : ""}</button>`}<button type="button" class="cx-btn${rowsOf(tl.id).hide.size ? " is-on" : ""}" data-a="rows" title="Show, hide and collapse tracks and subtracks">Rows${rowsOf(tl.id).hide.size ? ` <span class="cx-side-n">${rowsOf(tl.id).hide.size} hidden</span>` : ""}</button><button type="button" class="cx-btn" data-a="ranges">Ranges…</button><button type="button" class="cx-btn${ui.edit ? " is-on" : ""}" data-a="edit" title="Drag to move events, drag the edges to stretch or shorten them"${mode === "list" ? " disabled" : ""}>✎ Edit</button>
      <button type="button" class="cx-btn" data-a="players">Players…</button><button type="button" class="cx-btn" data-a="settings">Tracks…</button><button type="button" class="cx-btn cx-btn-primary" data-a="add">+ Event</button></div>
      <div class="cx-dim cx-tlv-sub">${ordinal ? (cur ? `Today: <b>${esc(TL.fmtAt(tl, cur.at, events))} – ${esc(cur.title)}</b>${headInfo(tl, events) ? ` · <b class="cx-tlv-days">${esc(playheadText(headInfo(tl, events)))}</b>` : ""} · drag the playhead to move “today”.` : events.length ? "Drag the playhead to the milestone the party has reached." : "No milestones yet.") : `Years count from now (0). ${events.length} event${events.length === 1 ? "" : "s"}.`}${ui.edit ? ` <b class="cx-edit-note">Edit mode: drag cards to move them, drag their edges to stretch or shorten.</b>` : ""}</div>`;
    head.querySelectorAll("[data-tl]").forEach((b) => { b.onclick = () => { selectedTl = b.dataset.tl; draw(); };
      b.oncontextmenu = (e) => { e.preventDefault(); const t = cx.timeline(b.dataset.tl); popMenu(e.clientX, e.clientY, [{ head: t.name }, { label: "Settings & tracks…", fn: async () => { selectedTl = t.id; await openTimelineSettings(t.id); draw(); } }, { label: "Delete timeline…", fn: async () => { if (await deleteTimelineFlow(t)) draw(); } }]); }; });
    head.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { modeChoice = b.dataset.mode; draw(); }));
    head.querySelectorAll("[data-text]").forEach((b) => (b.onclick = () => { ui.text = b.dataset.text === "1"; lsSet("cx.tl.text", ui.text ? "1" : "0"); draw(); }));
    head.querySelector("[data-new]").onclick = newTimeline;
    head.querySelector('[data-a="add"]').onclick = () => openEventEditor({ timelineId: tl.id });
    head.querySelector('[data-a="rows"]').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); openRowsMenu(r.left, r.bottom + 4, tl.id, draw); };
    head.querySelector('[data-a="ranges"]').onclick = async () => { await openRangesDialog(tl.id); draw(); };
    head.querySelector('[data-a="players"]').onclick = async () => { await openPlayersDialog(); draw(); };
    const hb = head.querySelector('[data-a="hist"]'); if (hb) hb.onclick = () => { ui.hist = !ui.hist; lsSet("cx.tl.hist", ui.hist ? "1" : "0"); draw(); };
    head.querySelector('[data-a="edit"]').onclick = () => { ui.edit = !ui.edit; draw(); };
    const pb = head.querySelector('[data-a="panel"]'); if (pb) pb.onclick = () => { ui.panel = !ui.panel; lsSet("cx.tl.panel", ui.panel ? "1" : "0"); draw(); };
    head.querySelector('[data-a="settings"]').onclick = async () => { const r = await openTimelineSettings(tl.id); if (r === "deleted") selectedTl = ""; draw(); };
    head.querySelectorAll("[data-scale]").forEach((b) => (b.onclick = () => { dayModes[tl.id] = b.dataset.scale === "1"; lsSet("cx.tl.days", JSON.stringify(dayModes)); delete pinOf[tl.id]; draw(); }));
    head.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => { if (b.dataset.z === "fit") { zoomOf[tl.id] = null; zoomOf[tl.id + ":d"] = null; draw(); } else doZoom(b.dataset.z === "in" ? 1.5 : 1 / 1.5, null); }));
    const showPanel = ordinal && ui.panel;
    body.innerHTML = `<div class="cx-tlv-pane"></div>${showPanel ? `<aside class="cx-tlv-side"></aside>` : ""}`; pane = body.querySelector(".cx-tlv-pane");
    if (mode === "list") drawList(tl, events); else drawLanes(tl, events);
    if (showPanel) drawSide(tl, events, body.querySelector(".cx-tlv-side"));
    const sc = pane.querySelector(".cx-tl-scroll");
    if (sc) { sc.scrollLeft = scrollState.left; sc.scrollTop = scrollState.top; let st = 0; sc.addEventListener("scroll", () => { clearTimeout(st); st = setTimeout(() => { lastScroll[tl.id] = { left: Math.round(sc.scrollLeft), top: Math.round(sc.scrollTop) }; saveView(); }, 250); }, { passive: true }); }
    saveView();
  };

  const setPlayhead = async (tl, evId) => { await api.timelineSave(tl.id, { current: evId }); await cx.refreshTimelines(); };
  const eventMenu = (e, ev, tl) => {
    e.preventDefault(); e.stopPropagation();
    popMenu(e.clientX, e.clientY, [{ head: ev.title }, { label: "Edit…", fn: () => openEventEditor({ id: ev.id }) },
      ...(ev.origin && cx.pages.has(ev.origin.page) ? [{ label: ev.origin.link ? "Open the linked text on its page" : "Open the page it came from", fn: () => cx.openAt && cx.openAt(ev.origin.page, ev.origin.quote) }] : []),
      ...(tl.scale === "ordinal" ? [{ label: "Move the playhead here", fn: () => setPlayhead(tl, ev.id) }] : []),
      { label: ev.read ? "Mark as not used yet" : "Mark as used at the table", fn: () => cx.saveEvent({ id: ev.id, read: !ev.read }) },
      { label: "Colour…", fn: async () => { const c = await pickColor({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, ev.color, { allowReset: true }); if (c !== undefined) await cx.saveEvent({ id: ev.id, color: c || null }); } },
      { label: "Delete…", fn: () => deleteEventFlow(ev) }, { label: "Delete all copies…", fn: () => deleteEventFlow(ev, { all: true }) }]);
  };

  // ---- the "Today" side panel: what is in effect at the playhead ("Now") and what lies behind it – sorted by time (days when there are any), fading with age;
  //      "By time" or "By track", filter chips and a text filter; rows hidden in the Rows menu are not listed
  function drawSide(tl, events, el) {
    const cur = tl.current && events.find((e) => e.id === tl.current);
    if (!cur) { el.innerHTML = `<div class="cx-side-h">Today</div><div class="cx-dim cx-side-empty">Drag the playhead to the milestone (or day) the party has reached – what is in effect and what came before then show up here.</div>`; return; }
    const rv = rowsOf(tl.id); const ps = TL.playState(tl, events); const kindsOf = (e) => e.kinds || [];
    const hi = headInfo(tl, events); const days = hi ? [TL.fmtDayNow(hi), ...[TL.fmtSinceStart(hi), TL.fmtSinceMajor(hi)]].filter(Boolean) : [];
    const chips = [["now", "Now only"], ["players", "👥 Players"], ["rumors", "🗣 Rumors"], ["unread", "Unused"], ["newest", "Newest per track"]];
    el.innerHTML = `<div class="cx-side-h">Today <span class="cx-dim">${esc(TL.fmtAt(tl, cur.at, events))}</span></div>${days.length ? `<div class="cx-side-days"><b>${esc(days[0])}</b>${days.slice(1).map((d) => `<div>${esc(d)}</div>`).join("")}</div>` : ""}
      <div class="cx-side-tools"><span class="cx-tlv-modes"><button type="button" class="cx-tlv-tab${sideUi.view === "time" ? " is-on" : ""}" data-sv="time">By time</button><button type="button" class="cx-tlv-tab${sideUi.view === "track" ? " is-on" : ""}" data-sv="track">By track</button></span>
        <div class="cx-side-chips">${chips.map(([k, l]) => `<button type="button" class="cx-side-chip${sideUi.f.includes(k) ? " is-on" : ""}" data-sf="${k}">${l}</button>`).join("")}</div>
        <input class="cx-input cx-side-q" placeholder="Filter…" value="${esc(sideQ)}"></div><div class="cx-side-list"></div>`;
    const list = el.querySelector(".cx-side-list");
    const item = (ev, i, withTrack) => { const st = ps.get(ev.id); const tr = trackOf(tl, ev.track); const sb = ev.sub && (tr.subs || []).find((x) => x.id === ev.sub); const where = [withTrack && tl.tracks.length > 1 ? tr.name : null, sb && sb.name].filter(Boolean).join(" · ");
      return `<div class="cx-side-it is-${st.state}${ev.read ? " is-read" : ""}${kindClass(ev)}" data-id="${ev.id}" style="--f:${st.state === "now" ? 1 : Math.max(0.5, 0.92 - i * 0.04).toFixed(2)};--sc:${evCss(tl, ev)}"><input type="checkbox" class="cx-read" ${ev.read ? "checked" : ""} title="Tick when you have used this at the table"><div class="cx-side-main"><div class="cx-side-t"><span class="cx-side-k">${kindIcons(ev)}</span>${esc(ev.title)} ${playerDots(ev)}</div><div class="cx-dim cx-side-w">${esc(whenOf(tl, ev))}${where ? " · " + esc(where) : ""}${st.state === "past" && st.age > 0 ? ` · ${esc(String(Math.round(st.age * 10) / 10))} ${TL.hasTimes(events) ? "d" : "col."} ago` : ""}</div>${ev.text ? `<div class="cx-side-x">${esc(first(ev.text)).slice(0, 140)}</div>` : ""}</div></div>`; };
    const paint = () => {
      const F = new Set(sideUi.f); let pool = events.filter((e) => { const st = ps.get(e.id); return st && st.state !== "ahead" && evShown(e, rv); });
      if (F.has("players")) pool = pool.filter((e) => kindsOf(e).includes("player")); if (F.has("rumors")) pool = pool.filter((e) => kindsOf(e).includes("rumor"));
      if (F.has("now")) pool = pool.filter((e) => ps.get(e.id).state === "now"); if (F.has("unread")) pool = pool.filter((e) => !e.read);
      const q = sideQ.trim().toLowerCase(); if (q) pool = pool.filter((e) => (e.title + " " + (e.text || "") + " " + trackOf(tl, e.track).name).toLowerCase().includes(q));
      const pk = (e) => (kindsOf(e).includes("player") ? 0 : kindsOf(e).includes("rumor") ? 1 : 2);
      pool.sort((a, b) => { const A = ps.get(a.id), B = ps.get(b.id); if (A.state !== B.state) return A.state === "now" ? -1 : 1; if (A.state === "now") return pk(a) - pk(b) || B.s - A.s || b.at - a.at; return A.age - B.age || B.s - A.s || b.at - a.at; });
      if (F.has("newest")) { const seen = new Set(); pool = pool.filter((e) => (seen.has(e.track) ? false : (seen.add(e.track), true))); }
      let html = "";
      if (sideUi.view === "time") {
        const now = pool.filter((e) => ps.get(e.id).state === "now"), past = pool.filter((e) => ps.get(e.id).state === "past");
        html = `<div class="cx-side-sec">● Now <span class="cx-side-n">${now.length}</span></div>${now.map((e, i) => item(e, i, true)).join("") || `<div class="cx-dim cx-side-empty">Nothing in effect right now.</div>`}
          <div class="cx-side-sec">Earlier <span class="cx-side-n">${past.length}</span></div>${past.slice(0, ui.until).map((e, i) => item(e, i, true)).join("") || `<div class="cx-dim cx-side-empty">Nothing before this point.</div>`}${past.length > ui.until ? `<button type="button" class="cx-btn cx-sb-mini" data-more>Show ${Math.min(past.length - ui.until, 20)} more</button>` : ""}`;
      } else {
        html = tl.tracks.filter((t) => !rv.hide.has(t.id)).map((t) => {
          const its = pool.filter((e) => e.track === t.id); if (!its.length && (F.size || q)) return ""; const open = !sideUi.fold.includes(tl.id + "/" + t.id); const lim = 5 + (gMore[tl.id + "/" + t.id] || 0);
          return `<div class="cx-side-grp" data-g="${esc(t.id)}"><button type="button" class="cx-side-gh" data-gf="${esc(t.id)}" style="--tc:${colorVar(t.color)}"><span class="cx-side-gar">${open ? "▾" : "▸"}</span><span class="cx-tl-dot"></span>${t.type === "player" ? "👥 " : ""}${esc(t.name)} <span class="cx-side-n">${its.length}</span></button>${open ? its.slice(0, lim).map((e, i) => item(e, i, false)).join("") + (its.length > lim ? `<button type="button" class="cx-btn cx-sb-mini" data-gm="${esc(t.id)}">Show ${Math.min(its.length - lim, 10)} more</button>` : "") || `<div class="cx-dim cx-side-empty">Nothing yet.</div>` : ""}</div>`;
        }).join("") || `<div class="cx-dim cx-side-empty">Nothing matches.</div>`;
      }
      list.innerHTML = html;
      list.querySelectorAll(".cx-side-it").forEach((row) => {
        const ev = events.find((x) => x.id === row.dataset.id);
        row.querySelector(".cx-read").onclick = (e) => { e.stopPropagation(); cx.saveEvent({ id: ev.id, read: e.target.checked }); };
        row.querySelector(".cx-side-main").onclick = () => openEventEditor({ id: ev.id });
      });
      const more = list.querySelector("[data-more]"); if (more) more.onclick = () => { ui.until += 20; draw(); };
      list.querySelectorAll("[data-gf]").forEach((b) => (b.onclick = () => { const k = tl.id + "/" + b.dataset.gf; sideUi.fold = sideUi.fold.includes(k) ? sideUi.fold.filter((x) => x !== k) : [...sideUi.fold, k]; saveSide(); paint(); }));
      list.querySelectorAll("[data-gm]").forEach((b) => (b.onclick = () => { const k = tl.id + "/" + b.dataset.gm; gMore[k] = (gMore[k] || 0) + 10; paint(); }));
    };
    el.querySelectorAll("[data-sv]").forEach((b) => (b.onclick = () => { sideUi.view = b.dataset.sv; saveSide(); drawSide(tl, events, el); }));
    el.querySelectorAll("[data-sf]").forEach((b) => (b.onclick = () => { const k = b.dataset.sf; sideUi.f = sideUi.f.includes(k) ? sideUi.f.filter((x) => x !== k) : [...sideUi.f, k]; saveSide(); drawSide(tl, events, el); }));
    el.querySelector(".cx-side-q").oninput = (e) => { sideQ = e.target.value; paint(); };
    paint();
  }

  // ---- list mode (also the narrow-window layout)
  function drawList(tl, events) {
    const hlanes = histLanes(events); const rvL = rowsOf(tl.id); const normal = events.filter((e) => !TL.isHistEntry(e) && evShown(e, rvL));
    const ordered = [...normal, ...hlanes.flatMap((h) => events.filter((e) => TL.isHistEntry(e) && histType(e) === h.type).map((e, i) => (i === 0 ? { ...e, _head: h.name } : e)))];
    pane.innerHTML = `<div class="cx-tl-scroll"><div class="cx-tl-list">${ordered.map((ev) => {
      let ph = TL.phase(tl, ev, events); if (tl.scale !== "ordinal") ph = ph === "ahead" ? "ahead" : ""; const t = trackOf(tl, ev.track); const linked = (ev.linked || ev.pages || []).filter((id) => cx.pages.has(id));
      return `${ev._head ? `<div class="cx-tl-group">${esc(ev._head)}</div>` : ""}<div class="cx-tl-row is-${ph.replace("_unknown", "")}" data-id="${ev.id}"><span class="cx-tl-bar" style="background:${evCss(tl, ev)}"></span><div class="cx-tl-when">${esc(whenOf(tl, ev))}</div><div class="cx-tl-main"><div class="cx-tl-title">${tl.current === ev.id ? `<span class="cx-tl-cur" title="Today (playhead)">▶ </span>` : ""}${kindIcons(ev) ? `<span class="cx-tl-kinds">${kindIcons(ev)}</span> ` : ""}${esc(ev.title)} ${playerDots(ev)}</div><div class="cx-dim cx-tl-prev">${esc(first(ev.text)).slice(0, 160)}</div><div class="cx-tl-chips"><span class="cx-tl-track" style="--tc:${(() => { const sb = ev.sub && (t.subs || []).find((x) => x.id === ev.sub); return sb ? subCss(t, sb) : colorVar(t.color); })()}">${esc(t.name)}${ev.sub && (t.subs || []).some((x) => x.id === ev.sub) ? " · " + esc(t.subs.find((x) => x.id === ev.sub).name) : ""}</span>${linked.map(pageChip).join("")}</div></div>${tl.scale === "ordinal" ? `<button type="button" class="cx-btn cx-sb-mini" data-cur title="Move the playhead here">${tl.current === ev.id ? "Today" : "Today here"}</button>` : ""}</div>`;
    }).join("") || `<div class="cx-dim cx-trash-empty">No events yet. Use “+ Event” to add the first one.</div>`}</div></div>`;
    pane.querySelectorAll(".cx-tl-row").forEach((row) => {
      const ev = events.find((x) => x.id === row.dataset.id);
      row.onclick = () => openEventEditor({ id: ev.id }); row.oncontextmenu = (e) => eventMenu(e, ev, tl);
      const b = row.querySelector("[data-cur]"); if (b) b.onclick = (e) => { e.stopPropagation(); setPlayhead(tl, ev.id); };
      wireChips(row);
    });
  }

  // ---- lanes
  const setCard = () => { CARD_W = ui.text ? 236 : 176; ROW_H = ui.text ? 128 : 58; };
  const cardWAt = (p) => Math.min(ui.text ? 236 : 176, Math.max(96, p - 14)); // milestone card width for a column spacing
  let zoomCtx = null; // what the zoom needs to know about the lanes on screen (set by drawLanes)
  /** Zoom the lanes by `factor`. The point that stays where it is: the sample marker if there is one, else the playhead (when on screen), else the mouse. */
  const doZoom = (factor, clientX) => {
    const z = zoomCtx, sc = pane && pane.querySelector(".cx-tl-scroll"); if (!z || !sc) return; const rect = sc.getBoundingClientRect(); const tl = z.tl;
    const a = z.anchor(); const ax = a.px - sc.scrollLeft; let val, off;
    if (ax > LABEL_W + 4 && ax < sc.clientWidth - 4) { val = a.v; off = ax; }
    else { off = clientX != null ? clientX - rect.left : LABEL_W + (sc.clientWidth - LABEL_W) / 2; val = z.valAt(sc.scrollLeft + off, z.ppu); }
    const p2 = Math.max(z.ordinal ? 110 : 0.01, Math.min(z.ordinal ? 900 : 5000, (zoomOf[z.key] || z.ppu) * factor)); zoomOf[z.key] = p2; const top = sc.scrollTop; draw();
    const s2 = pane.querySelector(".cx-tl-scroll"); if (s2) { s2.scrollLeft = Math.max(0, z.pxOf(val, p2) - off); s2.scrollTop = top; }
  };
  const fitPpu = (tl, events) => { setCard(); const vals = events.flatMap((e) => [e.at, e.to == null ? e.at : e.to]).concat([0]); const lo = Math.min(...vals), hi = Math.max(...vals); const w = Math.max(400, box.clientWidth - LABEL_W - PAD_L * 2 - CARD_W); return w / Math.max(hi - lo, 4); };
  function drawLanes(tl, events) {
    setCard(); const ordinal = tl.scale === "ordinal"; const timed = ordinal && TL.hasTimes(events); const scaled = timed && dayModeOf(tl.id); // scaled: milestones drawn to scale by their days
    const dl = scaled ? TL.dayLayout(events) : null; const lay = scaled ? null : TL.layout(tl, events); const lin = !ordinal || scaled; // lin: plain numbers on the axis (years / days)
    const R = TL.ranks(events); const idxAt = (v) => { let k = 0; for (let i = 0; i < R.length; i++) if (R[i] <= v) k = i; return k; };
    let ppu = 0, min = 0, xOf; const zkey = scaled ? tl.id + ":d" : tl.id;
    if (scaled) { const span = Math.max(dl.hi - dl.lo, 4); min = dl.lo - span * 0.03; ppu = zoomOf[zkey] || Math.max(400, ((pane && pane.clientWidth) || box.clientWidth) - LABEL_W - PAD_L * 2 - CARD_W) / span; xOf = (v) => PAD_L + (v - min) * ppu; } /* fit to the lanes, not to the side panel too */
    else if (ordinal) { ppu = zoomOf[tl.id] || CARD_W + 14; CARD_W = cardWAt(ppu); xOf = (pos) => PAD_L + pos * ppu; } // zoomed out the cards get narrower, zoomed in the gaps grow
    else {
      const vals = events.flatMap((e) => [e.at, e.to == null ? e.at : e.to]).concat([0], (tl.ranges || []).flatMap((g) => [g.from, g.to])); const lo = Math.min(...vals), hi = Math.max(...vals); const span = Math.max(hi - lo, 4); min = lo - span * 0.03;
      ppu = zoomOf[tl.id] || fitPpu(tl, events); xOf = (v) => PAD_L + (v - min) * ppu;
    }
    const curEv = ordinal && tl.current && events.find((e) => e.id === tl.current); const curS = scaled && curEv ? dl.map.get(curEv.id) : null; const pd = ordinal && timed ? TL.playDay(tl, events) : null; // pd: the day the playhead was dropped on
    const nowX = scaled ? xOf(pd != null ? pd : curS ? curS.s : dl.lo) : ordinal ? (curEv ? xOf(idxAt(curEv.at)) + CARD_W / 2 : R.length ? xOf(0) + CARD_W / 2 : null) : xOf(0);
    const dcols = timed && !scaled ? TL.dayColumns(events) : null; const conflicts = timed ? TL.dayConflicts(events) : new Set();
    const plX = scaled ? () => nowX : ordinal ? () => xOf(curEv ? idxAt(curEv.at) : 0) + CARD_W / 2 : () => xOf(0); // the playhead (history: now)
    zoomCtx = { tl, key: zkey, ordinal: ordinal && !scaled, ppu, valAt: (px, p) => (ordinal && !scaled ? (px - LABEL_W - PAD_L - cardWAt(p) / 2) / p : (px - LABEL_W - PAD_L) / p + min), pxOf: (v, p) => LABEL_W + PAD_L + (ordinal && !scaled ? v * p + cardWAt(p) / 2 : (v - min) * p),
      anchor: () => { const pin = pinOf[tl.id]; if (pin != null && (!ordinal || timed)) return { v: pin, px: LABEL_W + (ordinal && !scaled ? xOf(pin) + CARD_W / 2 : xOf(pin)) }; return { v: scaled ? (pd != null ? pd : curS ? curS.s : dl.lo) : ordinal ? (curEv ? idxAt(curEv.at) : 0) : 0, px: LABEL_W + plX() }; } };
    let right = PAD_L + CARD_W; const placed = new Map();
    const rv = rowsOf(tl.id); // hidden / folded rows
    const laneEvents = (t) => (t.virtual ? events.filter((e) => TL.isHistEntry(e) && histType(e) === t.type) : events.filter((e) => e.track === t.id && !TL.isHistEntry(e) && !(e.sub && rv.hide.has(t.id + "/" + e.sub))));
    const allTracks = [...tl.tracks.filter((t) => !rv.hide.has(t.id)), ...(ui.hist ? histLanes(events) : [])];
    const lanes = allTracks.map((t) => {
      const folded = !t.virtual && rv.fold.has(t.id); // a folded track: one thin row with small markers
      const evs = laneEvents(t); const groups = t.virtual ? [{ id: null }] : folded ? [{ id: null, all: true }] : [{ id: null }, ...(t.subs || []).filter((x) => !rv.hide.has(t.id + "/" + x.id))]; // the main row, then one row group per subtrack
      let off = 0; const gs = [];
      for (const g of groups) {
        const gfold = folded || !!(g.id && rv.fold.has(t.id + "/" + g.id));
        const items = evs.filter((e) => g.all || (e.sub || null) === g.id).map((e) => {
          const dd = scaled ? dl.map.get(e.id) : null; const l = scaled ? { x0: dd.s, x1: dd.f } : lay.get(e.id); const x0 = xOf(l.x0), xr = xOf(l.x1); const isRange = scaled ? dd.f > dd.s : e.to != null;
          // history: the span of a range is drawn to scale at every zoom (`exact`); the card is at least readable (`w`) – a thin bar along its top edge always shows the true extent
          const exact = isRange && lin ? Math.max(xr - x0, 3) : 0; const minW = ui.text ? CARD_W : CARD_W * 0.8;
          const w = !isRange ? CARD_W : !lin ? Math.max(xr - x0 + CARD_W, minW) : Math.max(exact, minW); right = Math.max(right, x0 + w + PAD_L);
          return { id: e.id, x0, x1: x0 + w, w, isRange, exact };
        });
        const rows = gfold ? new Map(items.map((it) => [it.id, 0])) : TL.packRows(items, 8); const n = gfold ? 0.5 : Math.max(1, ...[...rows.values()].map((r) => r + 1));
        for (const it of items) placed.set(it.id, { ...it, row: off + rows.get(it.id), mini: gfold });
        gs.push({ g, off, n, fold: gfold }); off += n;
      }
      return { t, nRows: off, gs };
    });
    // ranges band: overlapping ranges are stacked
    const colEnd = (i) => (dl.cols[i] && dl.cols[i].fin != null ? dl.cols[i].fin : dl.colEst[i]);
    const rItems = (tl.ranges || []).map((g) => { const x0 = xOf(scaled ? dl.colEst[idxAt(g.from)] : ordinal ? idxAt(g.from) : g.from); const x1 = scaled ? Math.max(xOf(colEnd(idxAt(g.to))), x0 + 6) : ordinal ? xOf(idxAt(g.to)) + CARD_W : Math.max(xOf(g.to), x0 + 6); right = Math.max(right, x1 + PAD_L); return { id: g.id, x0, x1, g }; });
    const rRows = TL.packRows(rItems.map((r) => ({ id: r.id, x0: r.x0, x1: r.x1 })), 6); const nR = rItems.length ? Math.max(...rRows.values()) + 1 : 0;
    const total = Math.max(right, ordinal && !scaled ? xOf(Math.max(R.length - 1, 0)) + CARD_W + PAD_L : 0);
    const infoAt = (x) => (ordinal && timed ? TL.timeAt(events, x) : null); const curInfo = pd != null ? TL.infoAtDay(events, pd) : infoAt(ordinal ? (curEv ? idxAt(curEv.at) : 0) : 0);
    /** The nearest whole day – or the edge of a milestone with a known time when one is within a few pixels (hit = true). Only on the to-scale axis. */
    const snapD = (d, skipId) => { let best = null, bd = 6 / ppu; if (scaled) for (const [id, o] of dl.map) { if (id === skipId || o.est) continue; for (const v of [o.s, o.f]) { const dist = Math.abs(v - d); if (dist < bd - 1e-12) { bd = dist; best = v; } } } return best != null ? { v: best, hit: true } : { v: Math.round(d), hit: false }; };
    const dayTxt = (v) => "Day " + (Math.round(v * 100) / 100);
    const sampleText = (v) => { if (!ordinal) return TL.fmtAt(tl, v); if (scaled) return [dayTxt(v), TL.fmtSinceMajorAtDay(events, v)].filter(Boolean).join(" · "); const i = infoAt(v); return [TL.fmtDayNow(i, true), TL.fmtSinceMajor(i, true)].filter(Boolean).join(" · "); };
    const axis = ordinal && !scaled ? R.map((r, i) => { const dy = dcols ? TL.columnDayLabel(dcols, i) : null; return `<span class="cx-tl-tick" style="left:${xOf(i)}px">#${i + 1}${dy && dy.text ? `<small title="${dy.gap ? `Starts ${dy.gap} day${dy.gap === 1 ? "" : "s"} after the previous known end` : ""}">${esc(dy.text)}${dy.gap ? ` <i>+${dy.gap}d</i>` : ""}</small>` : ""}</span>`; }).join("")
      : TL.ticks(min, (total - PAD_L) / ppu + min, ppu, 90).map((v) => `<span class="cx-tl-tick" style="left:${xOf(v)}px">${esc(scaled ? dayTxt(v) : TL.fmtAt(tl, v))}</span>`).join("");
    const handles = ui.edit ? `<i class="cx-h cx-h-l" data-h="start"></i><i class="cx-h cx-h-r" data-h="end"></i>` : ""; const handlesR = ui.edit && !scaled ? handles : ""; // ranges cannot be stretched on the to-scale axis
    pane.innerHTML = `<div class="cx-tl-scroll"><div class="cx-tl-canvas${ui.edit ? " is-edit" : ""}${ui.text ? " is-text" : ""}${timed && !scaled ? " has-days" : ""}${scaled ? " is-scaled" : ""}"${ordinal ? " data-ordinal" : ""} data-tl="${tl.id}" style="width:${LABEL_W + total}px"><div class="cx-tl-axis"><div class="cx-tl-axis-pad" style="width:${LABEL_W}px"></div><div class="cx-tl-axis-line" style="width:${total}px">${axis}</div></div>
      ${nR ? `<div class="cx-tl-rcols">${rItems.map((r) => `<i class="cx-tl-rcol" data-rid="${r.g.id}" style="left:${LABEL_W + r.x0}px;width:${Math.max(r.x1 - r.x0, 8)}px;--tc:${colorVar(r.g.color)}"></i>`).join("")}</div>` : ""}
      ${nR ? `<div class="cx-tl-ranges" style="height:${nR * RANGE_H + 8}px"><div class="cx-tl-lane-label cx-tl-rlabel"><span class="cx-dim">Ranges</span></div><div class="cx-tl-lane-body" style="width:${total}px">${rItems.map((r) => `<div class="cx-tl-range" data-rid="${r.g.id}" style="left:${r.x0}px;width:${Math.max(r.x1 - r.x0, 8)}px;top:${4 + rRows.get(r.id) * RANGE_H}px;--tc:${colorVar(r.g.color)}" title="${esc(r.g.name)}: ${esc(TL.fmtAt(tl, r.g.from, events))} → ${esc(TL.fmtAt(tl, r.g.to, events))}"><span class="cx-rg-name">${esc(r.g.name)}</span>${handlesR}</div>`).join("")}</div></div>` : ""}
      ${lanes.map(({ t, nRows, gs }) => `<div class="cx-tl-lane${t.virtual ? " is-hist" : ""}${gs.length > 1 ? " has-subs" : ""}" data-track="${t.id}" data-nrows="${nRows}" style="height:${nRows * ROW_H + 14}px;--tc:${colorVar(t.color)}"><div class="cx-tl-lane-label" style="--tc:${colorVar(t.color)}">${t.virtual ? "" : `<button type="button" class="cx-tl-fold" data-fold="${esc(t.id)}" title="${rv.fold.has(t.id) ? "Expand this track" : "Collapse this track (right-click for more)"}">${rv.fold.has(t.id) ? "▸" : "▾"}</button>`}<span class="cx-tl-dot"></span>${t.type === "player" ? `<span class="cx-tl-ptag" title="Player track – new events here are player related">👥</span>` : ""}<span>${t.pageId && cx.pages.has(t.pageId) ? `<a href="#" data-open="${t.pageId}">${esc(t.name)}</a>` : esc(t.name)}</span>${ui.text && !t.virtual ? `<button type="button" class="cx-tl-lane-x" data-exp="${esc(t.id)}" hidden></button>` : ""}${gs.length > 1 ? gs.slice(1).map(({ g, off, fold }) => `<div class="cx-tl-sub" data-r0="${off}" data-sub="${esc(g.id)}" style="top:${off * ROW_H}px;--tc:${subCss(t, g)}" title="${esc(g.name)}"><button type="button" class="cx-tl-fold" data-fold="${esc(t.id + "/" + g.id)}" title="${fold ? "Expand this row" : "Collapse this row"}">${fold ? "▸" : "▾"}</button><span class="cx-tl-dot"></span><span>${esc(g.name)}</span></div>`).join("") : ""}</div><div class="cx-tl-lane-body" style="width:${total}px">${gs.length > 1 ? gs.map(({ g, off, n }, i) => `<div class="cx-tl-band${i ? " is-sub" : ""}" data-sub="${esc(g.id || "")}" data-r0="${off}" style="top:${off * ROW_H}px;height:${n * ROW_H + (i === gs.length - 1 ? 14 : 0)}px;--tc:${i ? subCss(t, g) : colorVar(t.color)}"></div>`).join("") : ""}${laneEvents(t).map((ev) => {
        const p = placed.get(ev.id); let ph = TL.phase(tl, ev, events).replace("_unknown", ""); if (!ordinal && ph !== "ahead") ph = "now"; // history: only the future looks different
        const tip = (ordinal && conflicts.has(ev.id) ? "⚠ Its day is earlier than a milestone that comes before it in the order\n" : "") + whenOf(tl, ev) + (ordinal && TL.fmtEventDays(resolvedEv(tl, ev), true).includes("·") ? " · " + TL.fmtEventDays(resolvedEv(tl, ev), true).split(" · ")[1] : "") + (ordinal && resolvedEv(tl, ev).dayImplied ? " (start follows from the milestones before it)" : "") + (scaled && dl.map.get(ev.id).est ? "\n(no time set – placed by its order)" : "") + (ev.major ? " · major event" : "") + (ev.to != null && !ordinal ? " (" + Math.abs(ev.to - ev.at) + " years)" : "") + (ev.text ? "\n\n" + ev.text.slice(0, 500) : "");
        return `<div class="cx-tl-ev ${p.isRange ? "is-range" : "is-ms"} is-${ph}${kindClass(ev)}${tl.current === ev.id ? " is-current" : ""}${ev.read ? " is-read" : ""}${scaled && dl.map.get(ev.id).est ? " is-est" : ""}${p.mini ? " is-mini" : ""}" data-id="${ev.id}" data-row="${p.row}" style="left:${p.x0}px;top:${7 + p.row * ROW_H}px;width:${p.mini ? Math.max(p.exact || 0, 14) : p.w}px;height:${p.mini ? 14 : ROW_H - 12}px;--tc:${evCss(tl, ev)};--nb:${playersOf(ev).length}" title="${esc(tip)}">${bandsHtml(ev)}<span class="cx-tl-ev-when">${esc(whenOf(tl, ev))}${kindIcons(ev) ? `<span class="cx-tl-kinds">${kindIcons(ev)}</span>` : ""}</span><span class="cx-tl-ev-title">${esc(ev.title)}</span>${ui.text && ev.text ? `<div class="cx-tl-ev-text">${previewHtml(ev)}</div>` : ""}${handles}</div>${p.exact ? `<i class="cx-tl-span" data-for="${ev.id}" style="left:${p.x0}px;top:${7 + p.row * ROW_H}px;width:${p.exact}px;--tc:${evCss(tl, ev)}"></i>` : ""}`;
      }).join("")}</div></div>`).join("")}
      ${(!ordinal || timed) && pinOf[tl.id] != null ? `<div class="cx-tl-pin" style="left:${LABEL_W + (ordinal && !scaled ? xOf(pinOf[tl.id]) + CARD_W / 2 : xOf(pinOf[tl.id]))}px"><span class="cx-tl-pin-lab">📍 ${esc(sampleText(pinOf[tl.id]))} <button type="button" data-unpin title="Remove the marker">×</button></span></div>` : ""}${!ordinal || timed ? `<div class="cx-tl-hover" hidden><span></span></div>` : ""}
      ${nowX != null ? `<div class="cx-tl-now${ordinal && !curEv ? " is-unset" : ""}" style="left:${LABEL_W + nowX}px"><span class="cx-tl-play"${ordinal ? ` data-play title="${esc(ordinal && curInfo ? playheadText(curInfo) || "Drag to move today" : "Drag to move today")}"` : ""}>${ordinal ? (scaled && curS ? "▼ " + (pd == null && curS.est ? "≈ " : "") + esc(dayTxt(pd != null ? pd : curS.s)) : curInfo && curInfo.lo != null ? "▼ " + esc(TL.fmtDayNow(curInfo)) : "▼ Today") : "Now"}</span></div>` : ""}</div></div>`;
    const canvas = pane.querySelector(".cx-tl-canvas");
    wireChips(pane);
    // ---- "with text": every card is as tall as its text (up to CAP_H, then it fades out); the arrow at the track name opens the whole row
    const fitLanes = () => {
      canvas.querySelectorAll(".cx-tl-lane").forEach((laneEl) => {
        const nodes = [...laneEl.querySelectorAll(".cx-tl-ev")]; const x = laneEl.querySelector(".cx-tl-lane-x"); if (!nodes.length || laneEl.querySelector(".is-mini")) { if (x) x.hidden = true; return; }
        const open = expanded.has(tl.id + "/" + laneEl.dataset.track);
        nodes.forEach((n) => { n.classList.add("is-measure"); n.style.height = "auto"; });
        const nat = new Map(nodes.map((n) => [n, Math.max(n.offsetHeight, ROW_H - 12)])); nodes.forEach((n) => n.classList.remove("is-measure"));
        const rows = new Map(); nodes.forEach((n) => { const r = Number(n.dataset.row); (rows.get(r) || rows.set(r, []).get(r)).push(n); });
        let top = 7, anyCut = false; const tops = [];
        for (let r = 0; r < Number(laneEl.dataset.nrows || 1); r++) {
          let rowH = ROW_H - 12; tops[r] = top; // an empty row keeps its normal height
          for (const n of rows.get(r) || []) { const h = open ? nat.get(n) : Math.min(nat.get(n), CAP_H); const cut = nat.get(n) > h + 1; n.style.height = h + "px"; n.style.top = top + "px"; const sp = laneEl.querySelector(`.cx-tl-span[data-for="${n.dataset.id}"]`); if (sp) sp.style.top = top + "px"; n.classList.toggle("is-cut", cut); anyCut = anyCut || cut; rowH = Math.max(rowH, h); }
          top += rowH + 12;
        }
        laneEl.style.height = Math.max(top, 58) + "px";
        const bands = [...laneEl.querySelectorAll(".cx-tl-band")]; // subtrack rows follow the card heights
        bands.forEach((bd, i) => { const edge = (b) => (Number(b.dataset.r0) === 0 ? 0 : tops[Number(b.dataset.r0)] - 6); const t0 = edge(bd), t1 = i + 1 < bands.length ? edge(bands[i + 1]) : Math.max(top, 58); bd.style.top = t0 + "px"; bd.style.height = t1 - t0 + "px"; const lb = laneEl.querySelector(`.cx-tl-sub[data-r0="${bd.dataset.r0}"]`); if (lb) lb.style.top = t0 + "px"; });
        if (x) { x.hidden = !(anyCut || open); x.textContent = open ? "▾" : "▸"; x.title = open ? "Fold the long texts of this track again" : "Show the full text of every event in this track"; }
      });
    };
    if (ui.text) { fitLanes(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!dead && canvas.isConnected) fitLanes(); }); }
    canvas.querySelectorAll("[data-exp]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const k = tl.id + "/" + b.dataset.exp; if (expanded.has(k)) expanded.delete(k); else expanded.add(k); saveExpanded(); fitLanes(); }));
    // ---- the day (history: year) under the cursor, and a marker pinned by a click
    if (!ordinal || timed) {
      const hover = canvas.querySelector(".cx-tl-hover");
      const at = (clientX) => { const r = canvas.getBoundingClientRect(); const px = clientX - r.left - LABEL_W; return px < 0 ? null : ordinal && !scaled ? (px - PAD_L - CARD_W / 2) / ppu : (px - PAD_L) / ppu + min; }; // history: a year · milestones: a (fractional) column
      const round = (v) => (ordinal && !scaled ? Math.round(Math.max(-0.5, Math.min(R.length - 0.5, v)) * 20) / 20 : ppu >= 30 ? Math.round(v * 10) / 10 : Math.round(v)); // zoomed far in: a tenth of a year
      const xAt = (v) => LABEL_W + (ordinal && !scaled ? xOf(v) + CARD_W / 2 : xOf(v));
      canvas.onpointermove = (e) => { if (busy || e.pointerType === "touch") return; const v = at(e.clientX); const t = v == null ? "" : sampleText(round(v)); if (v == null || !t || e.target.closest(".cx-tl-lane-label")) { hover.hidden = true; return; } hover.hidden = false; hover.style.left = xAt(round(v)) + "px"; hover.firstChild.textContent = t; };
      canvas.onpointerleave = () => { hover.hidden = true; };
      canvas.onclick = (e) => {
        if (e.target.closest(".cx-tl-ev, .cx-tl-range, .cx-tl-lane-label, .cx-tl-now, a, button, input")) { const u = e.target.closest("[data-unpin]"); if (u) { delete pinOf[tl.id]; draw(); } return; }
        const v = at(e.clientX); if (v == null || !sampleText(round(v))) return; pinOf[tl.id] = round(v); draw();
      };
    }
    pane.querySelectorAll(".cx-tl-ev").forEach((n) => {
      const ev = events.find((x) => x.id === n.dataset.id);
      n.onclick = () => { if (n._dragged) return; openEventEditor({ id: ev.id }); }; n.oncontextmenu = (e) => eventMenu(e, ev, tl);
      n.onpointerdown = (e) => { if (ui.edit && e.button === 0) dragItem(e, n, { kind: "event", ev }); };
    });
    pane.querySelectorAll(".cx-tl-range").forEach((n) => {
      const g = tl.ranges.find((x) => x.id === n.dataset.rid);
      n.onclick = async () => { if (n._dragged) return; await openRangesDialog(tl.id); draw(); };
      n.onpointerdown = (e) => { if (ui.edit && !scaled && e.button === 0) dragItem(e, n, { kind: "range", g }); };
    });
    if (!ordinal) pane.querySelectorAll(".cx-tl-lane-body").forEach((lb) => { lb.ondblclick = (e) => { if (e.target.closest(".cx-tl-ev") || lb.parentNode.dataset.track.startsWith("hist:")) return; const r = lb.getBoundingClientRect(); const v = Math.round((e.clientX - r.left - PAD_L) / ppu + min); openEventEditor({ timelineId: tl.id, trackId: lb.parentNode.dataset.track, at: v }); }; });
    // ---- Ctrl + click on a lane (the cursor turns into a plus): a new event right there – in that track and row, at the clicked time – and its editor opens
    pane.classList.toggle("is-ctrl", ctrlDown); pane.addEventListener("pointermove", (e) => { const on = e.ctrlKey || e.metaKey; if (on !== ctrlDown) setCtrl(on); });
    pane.querySelectorAll(".cx-tl-lane > .cx-tl-lane-body").forEach((lb) => lb.addEventListener("click", (e) => {
      if (!(e.ctrlKey || e.metaKey) || busy || e.target.closest(".cx-tl-ev, .cx-tl-range, button, a, input")) return; const lane = lb.parentNode; const trackId = lane.dataset.track; if (trackId.startsWith("hist:")) return;
      e.stopPropagation(); e.preventDefault(); const r = lb.getBoundingClientRect(); const band = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList && el.classList.contains("cx-tl-band") && lane.contains(el)); const o = { timelineId: tl.id, trackId, subId: band ? band.dataset.sub || null : null };
      if (!ordinal) { const x = (e.clientX - r.left - PAD_L) / ppu + min; o.at = ppu >= 30 ? Math.round(x * 10) / 10 : Math.round(x); }
      else if (scaled) { const d = snapD((e.clientX - r.left - PAD_L) / ppu + min).v; o.day = d; const near = TL.eventAtDay(events, d); const oo = near && dl.map.get(near.id); o.at = !near ? 1 : d < oo.s - 1e-9 ? TL.atAfter(events, null) : d <= oo.f + 1e-9 ? near.at : TL.atJoin(events, near.id, trackId); }
      else o.at = R.length ? R[Math.max(0, Math.min(R.length - 1, Math.round((e.clientX - r.left - PAD_L - CARD_W / 2) / ppu)))] : 1;
      openEventEditor(o);
    }));
    // ---- fold / hide rows: the arrow at a row name, right-click on a name, or the "Rows" button
    pane.querySelectorAll("[data-fold]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const k = b.dataset.fold, r = rowsOf(tl.id); if (r.fold.has(k)) r.fold.delete(k); else r.fold.add(k); saveRows(tl.id, r); draw(); }));
    pane.querySelectorAll(".cx-tl-lane > .cx-tl-lane-label").forEach((lab) => (lab.oncontextmenu = (e) => {
      const tid = lab.parentNode.dataset.track; if (tid.startsWith("hist:")) return; e.preventDefault(); const se = e.target.closest(".cx-tl-sub"); const k = se ? tid + "/" + se.dataset.sub : tid; const r = rowsOf(tl.id); const tr = tl.tracks.find((t) => t.id === tid); const nm = se ? ((tr.subs || []).find((x) => x.id === se.dataset.sub) || {}).name : tr.name;
      popMenu(e.clientX, e.clientY, [{ head: nm }, { label: r.fold.has(k) ? "Expand" : "Collapse into a thin row", fn: () => { if (r.fold.has(k)) r.fold.delete(k); else r.fold.add(k); saveRows(tl.id, r); draw(); } }, { label: "Hide (also in the Today panel)", fn: () => { r.hide.add(k); saveRows(tl.id, r); draw(); } }, { label: "Rows…", fn: () => openRowsMenu(e.clientX, e.clientY, tl.id, draw) }]);
    }));
    const sc = pane.querySelector(".cx-tl-scroll"); sc.onwheel = (e) => { if (e.ctrlKey) { e.preventDefault(); doZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX); } };

    // ---- the playhead (milestone timelines): drag it, it snaps to a milestone
    const play = pane.querySelector("[data-play]");
    if (play && R.length) play.onpointerdown = (e) => {
      e.preventDefault(); busy = true; const line = play.parentNode; play.setPointerCapture(e.pointerId); line.classList.add("is-drag"); let k = curEv ? idxAt(curEv.at) : 0, pickDay = null;
      const move = (m) => { const rect = canvas.getBoundingClientRect(); const px = m.clientX - rect.left - LABEL_W;
        if (scaled) { pickDay = snapD((px - PAD_L) / ppu + min).v; line.style.left = LABEL_W + xOf(pickDay) + "px"; play.textContent = "▼ " + dayTxt(pickDay); return; } // the playhead snaps to days (and to the edges of timed milestones)
        k = Math.max(0, Math.min(R.length - 1, Math.round((px - PAD_L - CARD_W / 2) / ppu))); line.style.left = LABEL_W + xOf(k) + CARD_W / 2 + "px"; };
      const up = async () => { play.removeEventListener("pointermove", move); play.removeEventListener("pointerup", up); busy = false; line.classList.remove("is-drag");
        if (scaled) { if (pickDay == null) return draw(); const e = TL.eventAtDay(events, pickDay); if (e && (e.id !== tl.current || pickDay !== pd)) { await api.timelineSave(tl.id, { current: e.id, currentDay: pickDay }); await cx.refreshTimelines(); } else draw(); return; }
        const target = TL.sortEvents(events.filter((x) => x.at === R[k]))[0]; if (target && target.id !== tl.current) await setPlayhead(tl, target.id); else draw(); };
      play.addEventListener("pointermove", move); play.addEventListener("pointerup", up);
    };

    // ---- edit mode: drag events / ranges, stretch their edges
    function dragItem(e, node, what) {
      const handle = (e.target.dataset && e.target.dataset.h) || "move"; const x0 = e.clientX; let moved = false, result = null, trackId = what.kind === "event" ? what.ev.track : null, subId = what.kind === "event" ? what.ev.sub || null : null;
      const item = what.kind === "event" ? what.ev : { at: what.g.from, to: what.g.to };
      const isMs = what.kind === "event" && item.to == null;
      const baseLeft = parseFloat(node.style.left), baseW = parseFloat(node.style.width);
      const lo0 = ordinal ? idxAt(item.at) : item.at, hi0 = ordinal ? idxAt(item.to == null ? item.at : item.to) : (item.to == null ? item.at : item.to);
      const step = ordinal ? 1 : Math.max(1, Math.pow(10, Math.floor(Math.log10(8 / ppu))));
      node.setPointerCapture(e.pointerId); busy = true;
      const compute = (dx) => {
        if (scaled) { // days: the card moves / stretches along the day axis (whole days; it snaps to the edges of other timed milestones)
          if (what.kind !== "event") return { left: baseLeft, width: baseW, patch: {} };
          const o = dl.map.get(what.ev.id), len0 = o.f - o.s, raw = dx / ppu, r3 = (v) => Math.round(v * 1000) / 1000; let s = o.s, f = o.f;
          if (handle === "move") { const a = snapD(o.s + raw, what.ev.id), b = snapD(o.f + raw, what.ev.id); s = a.hit ? a.v : b.hit ? b.v - len0 : Math.round(o.s + raw); f = s + len0; }
          else if (handle === "start") { s = Math.min(snapD(o.s + raw, what.ev.id).v, o.f); } else { f = Math.max(snapD(o.f + raw, what.ev.id).v, o.s); }
          s = r3(s); f = r3(f); const exact = f > s ? Math.max((f - s) * ppu, 3) : 0; const left = xOf(s), width = f > s ? Math.max(exact, ui.text ? CARD_W : CARD_W * 0.8) : CARD_W; let patch = {};
          if (Math.abs(s - o.s) > 1e-9 || Math.abs(f - o.f) > 1e-9) {
            if (handle === "move") patch = { day: s, len: f > s ? r3(f - s) : null, dayEnd: null, after: null };
            else if (handle === "start") patch = { day: s, len: null, dayEnd: f, after: null };
            else patch = resolvedEv(tl, what.ev).dayImplied && what.ev.day == null && what.ev.dayEnd == null && !o.est ? { day: null, len: r3(f - o.s), dayEnd: null } : { day: o.s, len: r3(f - o.s), dayEnd: null };
          }
          return { left, width, exact, patch };
        }
        if (ordinal) {
          const n = R.length;
          if (handle === "move" && isMs) { // a milestone may also be dropped between two columns
            const u = Math.max(-0.5, Math.min(n - 0.5, Math.round((lo0 + dx / ppu) * 2) / 2)); const k = Number.isInteger(u) ? null : u + 0.5;
            let at; if (Number.isInteger(u)) at = R[u]; else if (k === 0) at = R[0] - 1; else if (k === n) at = R[n - 1] + 1; else at = (R[k - 1] + R[k]) / 2;
            return { left: xOf(u), width: baseW, patch: { at, to: null } };
          }
          let a = lo0, b = hi0; const d = Math.round(dx / ppu);
          if (handle === "move") { const dd = Math.max(-lo0, Math.min(n - 1 - hi0, d)); a = lo0 + dd; b = hi0 + dd; }
          else if (handle === "start") a = Math.max(0, Math.min(hi0, lo0 + d)); else b = Math.max(lo0, Math.min(n - 1, hi0 + d));
          const single = a === b && !(what.kind === "range");
          return { left: xOf(a), width: (b - a) * ppu + CARD_W, patch: { at: R[a], to: single ? null : R[b] } };
        }
        const delta = Math.round(dx / ppu / step) * step; const raw = what.kind === "range" ? { at: item.at, to: item.to } : item; const r = TL.dragEvent(raw, handle, delta); const rr = (v) => Math.round(v * 1000) / 1000;
        const at = rr(r.at), to = r.to == null ? null : rr(r.to); const end = to == null ? at : to;
        const exactW = Math.max((end - at) * ppu, 3); return { left: xOf(at), exact: to == null ? 0 : exactW, width: what.kind === "range" ? Math.max(exactW, 8) : Math.max(to == null ? CARD_W : exactW, ui.text ? CARD_W : CARD_W * 0.8), patch: { at, to } };
      };
      const mv = (m) => {
        const dx = m.clientX - x0; if (!moved && Math.abs(dx) < 4 && Math.abs(m.clientY - e.clientY) < 4) return; moved = true; node.classList.add("is-drag");
        result = compute(dx); node.style.left = result.left + "px"; node.style.width = result.width + "px"; if (node.dataset.rid) { const col = pane.querySelector(`.cx-tl-rcol[data-rid="${node.dataset.rid}"]`); if (col) { col.style.left = LABEL_W + result.left + "px"; col.style.width = result.width + "px"; } }
        const sp = node.parentNode.querySelector(`.cx-tl-span[data-for="${node.dataset.id}"]`); if (sp) { sp.style.left = result.left + "px"; if (result.exact) sp.style.width = result.exact + "px"; }
        if (what.kind === "event" && handle === "move") { const lane = document.elementsFromPoint(m.clientX, m.clientY).find((el) => el.classList && el.classList.contains("cx-tl-lane")); pane.querySelectorAll(".cx-tl-lane").forEach((l) => l.classList.toggle("is-drop", l === lane)); if (lane && !TL.isHistEntry(what.ev) && !lane.dataset.track.startsWith("hist:")) { if (lane.dataset.track !== trackId) subId = null; trackId = lane.dataset.track; const band = document.elementsFromPoint(m.clientX, m.clientY).find((el) => el.classList && el.classList.contains("cx-tl-band") && lane.contains(el)); if (band) subId = band.dataset.sub || null; else if (!lane.querySelector(".cx-tl-band")) subId = null; } }
      };
      const up = async () => {
        node.removeEventListener("pointermove", mv); node.removeEventListener("pointerup", up); busy = false; pane.querySelectorAll(".is-drop").forEach((l) => l.classList.remove("is-drop"));
        if (!moved) return; node._dragged = true; setTimeout(() => (node._dragged = false), 0);
        if (what.kind === "event") await cx.saveEvent({ id: what.ev.id, ...result.patch, track: trackId, sub: TL.isHistEntry(what.ev) ? null : subId });
        else { const ranges = tl.ranges.map((g) => (g.id === what.g.id ? { ...g, from: result.patch.at, to: result.patch.to == null ? result.patch.at : result.patch.to } : g)); await api.timelineSave(tl.id, { ranges }); await cx.refreshTimelines(); }
      };
      node.addEventListener("pointermove", mv); node.addEventListener("pointerup", up);
    }
  }

  const off = cx.on((w) => { if (w === "timeline" || w === "pages") draw(); });
  cx.refreshTimelines().then(draw); draw();
  return () => { dead = true; off(); window.removeEventListener("keydown", onCtrlKey); window.removeEventListener("keyup", onCtrlKey); window.removeEventListener("blur", onCtrlOff); };
}

// ------------------------------------------------------------------------------------------------- blocks in page text
/** Pick one existing event (any timeline). Resolves the event id or null. */
export function pickEvent({ title = "Add an event from a timeline", pageId = null } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" placeholder="Search events …" /><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let items = [], idx = 0;
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const q = (input.value || "").toLowerCase().trim();
      items = TL.sortEvents(cx.tl.events).filter((e) => !q || (e.title + " " + e.text).toLowerCase().includes(q)).sort((a, b) => cx.tl.timelines.findIndex((t) => t.id === a.timeline) - cx.tl.timelines.findIndex((t) => t.id === b.timeline)).slice(0, 80);
      if (idx >= items.length) idx = Math.max(0, items.length - 1);
      list.innerHTML = items.map((e, i) => { const t = cx.timeline(e.timeline); return `<div class="cx-picker-item${i === idx ? " is-on" : ""}" data-i="${i}"><span class="cx-tl-bar" style="background:${colorVar(t ? evColor(t, e) : "gray")};width:4px;height:16px;display:inline-block;border-radius:2px"></span> <b>${esc(e.title)}</b> <span class="cx-dim">${kindIcons(e)} ${esc(t ? whenOf(t, e) : "")} · ${esc(t ? t.name : "")}${pageId && (e.pages || []).includes(pageId) ? " · already linked" : ""}</span></div>`; }).join("") || `<div class="cx-dim cx-picker-empty">No events found. Write a new one instead.</div>`;
      list.querySelectorAll(".cx-picker-item").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); done(items[Number(n.dataset.i)].id); }));
    };
    input.oninput = () => { idx = 0; draw(); };
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); } else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); } else if (e.key === "Enter") { e.preventDefault(); if (items[idx]) done(items[idx].id); } });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    draw(); document.body.appendChild(wrap); input.focus();
  });
}

/** Create the event for a fresh "write it here" block: same timeline / track as the last event of this page, linked to the page. */
export async function newEventForPage(pageId) {
  if (!cx.tl.timelines.length) { cx.toast("Create a timeline first (Timeline page → +)"); return null; }
  const mine = pageId ? cx.tl.events.filter((e) => (e.pages || []).includes(pageId)).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) : [];
  const tl = (mine[0] && cx.timeline(mine[0].timeline)) || cx.timeline(lsGet("cx.tl.last")) || cx.tl.timelines[0];
  const track = (mine[0] && mine[0].timeline === tl.id && mine[0].track) || (tl.tracks.find((t) => t.pageId === pageId) || tl.tracks[0]).id;
  const all = cx.eventsOf(tl.id); const at = tl.scale === "ordinal" ? TL.atAfter(all, "end") : (mine.find((e) => e.timeline === tl.id) ? (mine.find((e) => e.timeline === tl.id).at) : 0);
  const ev = await cx.saveEvent({ timeline: tl.id, track, title: "", at, pages: pageId ? [pageId] : [], kinds: ["normal"] }); lsSet("cx.tl.last", tl.id); return ev;
}

/** Reorder the timeline blocks of the section (or page) the cursor is in by their time; the other content stays where it is. */
export function sortTimelineBlocks(editor) {
  const { state } = editor; const $f = state.selection.$from; let cont = state.doc, base = 0;
  for (let d = $f.depth; d > 0; d--) { const n = $f.node(d); if (n.type.name === "toggle" && n.attrs.role) { cont = n; base = $f.start(d); break; } }
  const slots = []; cont.descendants((n, pos) => { if (n.type.name === "timelineEvent") slots.push({ pos: base + pos, node: n }); });
  if (slots.length < 2) { cx.toast("Nothing to sort – add at least two timeline events"); return; }
  const tlIdx = (id) => cx.tl.timelines.findIndex((t) => t.id === id); const ev = (n) => cx.tl.events.find((e) => e.id === n.attrs.eventId);
  const sorted = [...slots].sort((a, b) => { const x = ev(a.node), y = ev(b.node); if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1); return tlIdx(x.timeline) - tlIdx(y.timeline) || x.at - y.at || (x.to == null ? x.at : x.to) - (y.to == null ? y.at : y.to) || String(x.createdAt).localeCompare(String(y.createdAt)); });
  if (sorted.every((s2, i) => s2 === slots[i])) { cx.toast("Already in order"); return; }
  const tr = state.tr; slots.forEach((slot, i) => tr.replaceWith(slot.pos, slot.pos + slot.node.nodeSize, sorted[i].node)); editor.view.dispatch(tr.scrollIntoView());
  cx.toast("Sorted " + slots.length + " events by time");
}

/** The block itself: title, time, edit button and the full text, written right here. The event lives in the timeline. */
export function mountTimelineEvent(dom, io) {
  dom.innerHTML = `<div class="cx-tle-head"><button type="button" class="cx-tle-when" data-a="edit" title="Change when this happened"></button><span class="cx-tle-kinds"></span><input class="cx-tle-title" placeholder="Event title" spellcheck="false"><span class="cx-tle-dots"></span><span class="cx-dim cx-tle-tl"></span><button type="button" class="cx-synced-btn" data-a="edit">Edit</button><button type="button" class="cx-synced-btn" data-a="more" title="More">⋯</button></div><div class="cx-tle-body"></div>`;
  const $ = (q) => dom.querySelector(q); const title = $(".cx-tle-title"); const body = $(".cx-tle-body"); let mini = null, lastDoc = ""; let timer = null, pendingDoc = null, titleTimer = null;
  const id = () => io.attrs().eventId; const get = () => cx.eventById(id());
  const saveDoc = () => { timer = null; if (pendingDoc && get()) cx.saveEvent({ id: id(), doc: pendingDoc }); pendingDoc = null; };
  const saveTitle = () => { titleTimer = null; const ev = get(); if (ev && title.value.trim() !== (ev.title === "Untitled event" ? "" : ev.title)) cx.saveEvent({ id: id(), title: title.value.trim() }); };
  const draw = () => {
    const ev = get();
    if (!ev) {
      if (mini) { mini.destroy(); mini = null; }
      dom.className = "cx-tle is-missing"; dom.dataset.id = id(); // the head / body stay in the DOM (hidden), so the block comes back to life when the event does (Undo)
      let g = dom.querySelector(".cx-tle-gone-wrap"); if (!g) { g = document.createElement("div"); g.className = "cx-tle-gone-wrap"; dom.appendChild(g); }
      g.innerHTML = cx.tl.loaded === false || !cx.tl.loaded ? `<div class="cx-dim">Loading event …</div>` : `<div class="cx-tle-gone"><span>🕰 This event no longer exists in the timeline.</span>${io.editable() ? `<button type="button" class="cx-synced-btn" data-a="remove">Remove block</button>` : ""}</div>`;
      const r = g.querySelector('[data-a="remove"]'); if (r) r.onclick = () => io.remove(); return;
    }
    { const g = dom.querySelector(".cx-tle-gone-wrap"); if (g) g.remove(); } dom.classList.remove("is-missing"); dom.dataset.id = ev.id; const tl = cx.timeline(ev.timeline);
    dom.style.setProperty("--tc", tl ? evCss(tl, ev) : colorVar("gray"));
    const offTl = !cx.tl.events.some((e) => e.id === ev.id); dom.className = "cx-tle" + kindClass(ev) + (offTl ? " is-off" : ""); dom.style.setProperty("--nb", playersOf(ev).length); $(".cx-tle-dots").innerHTML = playerDots(ev);
    dom.querySelectorAll(".cx-bands").forEach((n) => n.remove()); dom.insertAdjacentHTML("afterbegin", bandsHtml(ev));
    $(".cx-tle-kinds").textContent = kindIcons(ev); $(".cx-tle-when").textContent = offTl ? "Off the timeline" : tl ? whenOf(tl, ev) : "?"; $(".cx-tle-when").title = offTl ? `Taken off ${ev.off && ev.off.name ? "“" + ev.off.name + "”" : "the timeline"}${ev.off && ev.off.when ? " (was " + ev.off.when + ")" : ""}. This copy stays on the page.` : "Change when this happened"; $(".cx-tle-tl").textContent = offTl ? (ev.off && ev.off.when ? ev.off.when + (ev.off.name ? " · " + ev.off.name : "") : "") : tl ? tl.name + (tl.tracks.length > 1 ? " · " + ((tl.tracks.find((t) => t.id === ev.track) || {}).name || "") : "") : "";
    if (document.activeElement !== title) title.value = ev.title === "Untitled event" ? "" : ev.title;
    if (!mini) { mini = mountMiniEditor(body, { doc: ideaDoc({ doc: ev.doc, text: ev.text }), editable: io.editable(), placeholder: "Write what happened … (type @ to link a page)", onUpdate: (doc) => { lastDoc = JSON.stringify(doc); pendingDoc = doc; clearTimeout(timer); timer = setTimeout(saveDoc, 600); } }); lastDoc = JSON.stringify(mini.doc()); }
    else if (!mini.isFocused() && !pendingDoc) { const next = ideaDoc({ doc: ev.doc, text: ev.text }); if (JSON.stringify(next) !== lastDoc && JSON.stringify(ev.doc || null) !== lastDoc) { mini.editor.commands.setContent(next); lastDoc = JSON.stringify(mini.doc()); } }
  };
  const edit = async () => { const ev = get(); if (ev) await openEventEditor({ id: ev.id, here: io.editable() ? { label: "Remove from this page", fn: () => io.remove() } : undefined }); };
  dom.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]"); if (!b || !dom.contains(b)) return; const a = b.dataset.a; const ev = get(); if (!ev) return;
    if (a === "edit") edit();
    else if (a === "more") { const r = b.getBoundingClientRect(); popMenu(r.left, r.bottom + 2, [{ head: "Timeline event" }, { label: "Edit time, type, colour …", fn: edit }, ...(!cx.tl.events.some((e) => e.id === ev.id) ? [{ label: "Put back on the timeline", fn: async () => { await cx.putBackOnTimeline(ev.id); cx.toast("Put back on the timeline"); } }] : [{ label: "Show in the timeline", fn: () => cx.openPage("timeline:" + ev.timeline) }]),
      ...(io.editable() ? [{ label: "Sort the events of this section by time", fn: () => io.sort() }, { label: "Remove this block (the event stays elsewhere)", fn: () => io.remove() },
        { label: "Delete all copies…", fn: () => deleteEventFlow(ev, { all: true }) }] : [])]); }
  });
  title.oninput = () => { clearTimeout(titleTimer); titleTimer = setTimeout(saveTitle, 500); }; title.readOnly = !io.editable();
  title.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); saveTitle(); if (mini) mini.focus(); } };
  title.onblur = () => { clearTimeout(titleTimer); saveTitle(); };
  draw(); const off = cx.on((w) => { if (w === "timeline") draw(); }); cx.refreshTimelines();
  return { redraw: draw, destroy: () => { off(); clearTimeout(timer); clearTimeout(titleTimer); if (pendingDoc) saveDoc(); if (mini) mini.destroy(); } };
}

// ------------------------------------------------------------------------------------------------- page block: events of this page (a list)
export function mountTimelineBlock(dom, io) {
  const pageId = () => (cx.currentPageId && cx.currentPageId()) || null;
  const draw = () => {
    const a = io.attrs(); const tl = a.timelineId ? cx.timeline(a.timelineId) : null; const pid = pageId();
    const list = pid ? TL.eventsForPage([...cx.tl.events, ...(cx.tl.detached || [])], pid, a.timelineId) : [];
    dom.innerHTML = `<div class="cx-tlb-bar"><span class="cx-synced-tag">🕰</span><span class="cx-tlb-name">Events of this page</span><span class="cx-dim">show</span>${io.editable() ? `<select class="cx-tlb-sel" title="Only changes what is listed here – it does not change which timeline an event belongs to">${[["", "all timelines"], ...cx.tl.timelines.map((t) => [t.id, t.name])].map(([v, l]) => `<option value="${esc(v)}"${v === (a.timelineId || "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>` : `<span class="cx-dim">${esc(tl ? tl.name : "all timelines")}</span>`}<span class="cx-spacer"></span><button type="button" class="cx-synced-btn" data-a="open">Open timeline</button>${io.editable() ? `<button type="button" class="cx-synced-btn" data-a="add">+ Event</button>` : ""}</div>
      <div class="cx-tlb-list">${list.map((ev) => { const t = cx.timeline(ev.timeline); return `<div class="cx-tlb-row" data-id="${ev.id}"><span class="cx-tl-bar" style="background:${colorVar(t ? evColor(t, ev) : "gray")}"></span><span class="cx-tl-when">${esc(!cx.tl.events.some((x) => x.id === ev.id) ? "Off the timeline" : t ? whenOf(t, ev) : "")}</span><span class="cx-tlb-title">${kindIcons(ev) ? kindIcons(ev) + " " : ""}${esc(ev.title)}</span><span class="cx-dim cx-tlb-tl">${esc(t ? t.name : "")}</span></div>`; }).join("") || `<div class="cx-dim cx-tlb-empty">${pid ? "No events are linked to this page yet." : "Save this page first."} Events show up here when they link to this page or @mention it.</div>`}</div>`;
    const sel = dom.querySelector(".cx-tlb-sel"); if (sel) sel.onchange = () => io.setAttrs({ timelineId: sel.value });
    dom.querySelector('[data-a="open"]').onclick = () => cx.openPage("timeline" + (a.timelineId ? ":" + a.timelineId : ""));
    const add = dom.querySelector('[data-a="add"]'); if (add) add.onclick = () => openEventEditor({ timelineId: a.timelineId || undefined, pages: pid ? [pid] : [] });
    dom.querySelectorAll(".cx-tlb-row").forEach((r) => (r.onclick = () => { const ev = cx.eventById(r.dataset.id); openEventEditor({ id: r.dataset.id, here: io.editable() && pid && ev && (ev.pages || []).includes(pid) ? { label: "Remove from this page", fn: async () => { await cx.saveEvent({ id: ev.id, pages: ev.pages.filter((x) => x !== pid) }); cx.toast("Removed from this page"); } } : undefined }); }));
  };
  draw(); const off = cx.on((w) => { if (w === "timeline" || w === "pages") draw(); }); cx.refreshTimelines();
  return { redraw: draw, destroy: off };
}
