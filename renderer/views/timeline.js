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
const wireChips = (root) => root.querySelectorAll("[data-open]").forEach((a) => { a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); cx.openPage(a.dataset.open, { newTab: e.ctrlKey || e.metaKey }); }; });
const whenOf = (tl, ev) => TL.fmtRange(tl, ev, cx.eventsOf(tl.id));
const KIND_LABEL = { normal: "Normal", player: "👥 Player related", rumor: "🗣 Rumor" };
export const kindIcons = (ev) => (ev.kinds || []).map((k) => (k === "player" ? "👥" : k === "rumor" ? "🗣" : "")).join("");
const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const trackOf = (tl, id) => tl.tracks.find((t) => t.id === id) || tl.tracks[0];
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
/** The extra lanes for history entries, one per page type, in a fixed order. */
const histLanes = (events) => { const types = [...new Set(events.filter(TL.isHistEntry).map(histType))].sort((a, b) => Object.keys(TYPES).indexOf(a) - Object.keys(TYPES).indexOf(b)); return types.map((ty) => ({ id: "hist:" + ty, name: "History · " + histLabel(ty), color: (TYPES[ty] || {}).color || "gray", pageId: null, virtual: true, type: ty })); };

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
export function openEventEditor(opts = {}) {
  return new Promise((resolve) => {
    const existing = opts.id ? cx.tl.events.find((e) => e.id === opts.id) : null;
    const tls = cx.tl.timelines; if (!tls.length) return resolve(null);
    const tl0 = (existing && cx.timeline(existing.timeline)) || cx.timeline(opts.timelineId) || tls[0];
    const st = { timeline: tl0.id, track: (existing && existing.track) || opts.trackId || null, pages: [...((existing && existing.pages) || opts.pages || [])], kinds: [...((existing && existing.kinds) || opts.kinds || ["normal"])], color: (existing && existing.color) || null, players: [...((existing && existing.players) || [])] };
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<form class="cx-modal cx-ev"><div class="cx-modal-title">${existing ? "Edit event" : "New event"}</div>
      <input class="cx-input" name="title" placeholder="What happened?" autocomplete="off">
      <div class="cx-ev-kinds"><span class="cx-dim">Type</span>${TL.KINDS.map((k) => `<button type="button" class="cx-kind" data-k="${k}">${KIND_LABEL[k]}</button>`).join("")}<span class="cx-spacer"></span><span class="cx-dim">Colour</span><button type="button" class="cx-tr-dot" data-a="color" title="Colour of this event"></button><span class="cx-dim cx-ev-ctext"></span></div>
      <div class="cx-ev-players"><span class="cx-dim">Players</span><span class="cx-ev-pchips"></span><button type="button" class="cx-btn cx-sb-mini" data-a="players">Manage players…</button></div>
      <div class="cx-ev-row"><label class="cx-sb-f"><span>Timeline</span><select class="cx-input" name="timeline"></select></label><label class="cx-sb-f"><span>Track</span><select class="cx-input" name="track"></select></label></div>
      <div class="cx-ev-time"></div>
      <div class="cx-ev-text"></div>
      <div class="cx-ev-pages"><span class="cx-dim">Linked pages</span><span class="cx-ev-chips"></span><button type="button" class="cx-btn cx-sb-mini" data-addpage>+ Link page</button></div>
      <div class="cx-modal-actions">${existing ? `<button type="button" class="cx-btn cx-btn-danger-ghost" data-act="delete">Delete</button>` : ""}<span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Save</button></div></form>`;
    const f = wrap.querySelector("form"); const title = f.elements.title; title.value = existing ? existing.title : (opts.title || "");
    if (existing && existing.origin && existing.origin.link) { const n = document.createElement("div"); n.className = "cx-dim cx-ev-linknote"; n.textContent = `🔗 Linked to the text on “${(cx.pages.get(existing.origin.page) || {}).title || "its page"}” – when that text changes, title, time and text here follow it. Edit it there.`; title.after(n); }
    const tlSel = f.elements.timeline, trSel = f.elements.track, timeBox = wrap.querySelector(".cx-ev-time");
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
    wrap.querySelectorAll(".cx-kind[data-k]").forEach((b) => (b.onclick = () => { const k = b.dataset.k; st.kinds = st.kinds.includes(k) ? st.kinds.filter((x) => x !== k) : [...st.kinds, k]; if (!st.kinds.length) st.kinds = ["normal"]; drawKinds(); }));
    const dot = wrap.querySelector('[data-a="color"]');
    const drawColor = () => { const tl = curTl(); const tr = tl.tracks.find((t) => t.id === trSel.value) || tl.tracks[0]; dot.style.background = colorVar(st.color || (tr && tr.color)); wrap.querySelector(".cx-ev-ctext").textContent = st.color ? "" : "(track colour)"; };
    dot.onclick = async () => { const c = await pickColor(dot, st.color, { allowReset: true }); if (c === undefined) return; st.color = c || null; drawColor(); };
    const drawTracks = () => { const tl = curTl(); if (!tl.tracks.some((t) => t.id === st.track)) st.track = tl.tracks[0].id; trSel.innerHTML = tl.tracks.map((t) => `<option value="${t.id}"${t.id === st.track ? " selected" : ""}>${esc(t.name)}</option>`).join(""); drawColor(); };
    trSel.onchange = () => { st.track = trSel.value; drawColor(); };
    const drawChips = () => { wrap.querySelector(".cx-ev-chips").innerHTML = st.pages.map((id) => `<span class="cx-tl-chip">${pageIconHtml(cx.pages.get(id))} ${esc(cx.pageTitle(id) || "(deleted page)")} <button type="button" class="cx-sb-x" data-rm="${id}" title="Unlink">✕</button></span>`).join(""); wrap.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { st.pages = st.pages.filter((x) => x !== b.dataset.rm); drawChips(); })); };
    const drawTime = () => {
      const tl = curTl(); const same = existing && existing.timeline === tl.id;
      if (tl.scale === "ordinal") {
        const evs = cx.eventsOf(tl.id).filter((e) => !existing || e.id !== existing.id); const opt = (v, l, sel) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(l)}</option>`;
        timeBox.innerHTML = `<div class="cx-ev-row"><label class="cx-sb-f"><span>Position</span><select class="cx-input" name="pos">${same ? opt("keep", "Keep position (" + TL.fmtAt(tl, existing.at, cx.eventsOf(tl.id)) + ")", true) : ""}${opt("start", "At the start", false)}${evs.map((e) => opt("after:" + e.id, "After: " + e.title, false)).join("")}${opt("end", "At the end", !same)}</select></label>
          <label class="cx-sb-f"><span>Until (optional range)</span><select class="cx-input" name="until"><option value="">—</option>${evs.map((e) => `<option value="${e.at}"${same && existing.to != null && existing.to === e.at ? " selected" : ""}>${esc(e.title)}</option>`).join("")}</select></label></div>`;
      } else {
        const unit = tl.unit || "year";
        timeBox.innerHTML = `<div class="cx-ev-row"><label class="cx-sb-f"><span>When</span><input class="cx-input" name="when" placeholder="e.g. 300 ${unit}s ago · now · in 5" value="${esc(existing && same ? TL.fmtAt(tl, existing.at) : opts.at != null ? TL.fmtAt(tl, opts.at) : "")}"></label>
          <label class="cx-sb-f"><span>Until (optional range)</span><input class="cx-input" name="until" placeholder="e.g. 250 ${unit}s ago" value="${esc(existing && same && existing.to != null ? TL.fmtAt(tl, existing.to) : !existing && opts.to != null ? TL.fmtAt(tl, opts.to) : "")}"></label></div><div class="cx-dim cx-ev-hint">“Now” is year 0 – the past counts backwards: <i>300 ${unit}s ago</i> or <i>-300</i>.</div>`;
      }
    };
    tlSel.onchange = () => { st.timeline = tlSel.value; drawTracks(); drawTime(); };
    drawKinds(); drawTracks(); drawTime(); drawChips();
    const done = (v) => { document.removeEventListener("keydown", onKey, true); mini.destroy(); wrap.remove(); resolve(v); };
    const err = (msg) => { cx.toast(msg); };
    f.onsubmit = async (e) => {
      e.preventDefault(); const tl = curTl(); const d = { title: title.value.trim() || "Untitled event", timeline: tl.id, track: trSel.value, pages: st.pages, doc: mini.doc(), kinds: st.kinds, color: st.color, players: st.kinds.includes("player") ? st.players.filter((id) => (cx.tl.players || []).some((p) => p.id === id)) : [] };
      if (tl.scale === "ordinal") {
        const pos = f.elements.pos.value; const all = cx.eventsOf(tl.id).filter((x) => !existing || x.id !== existing.id);
        d.at = pos === "keep" ? existing.at : pos === "start" ? TL.atAfter(all, null) : pos === "end" ? TL.atAfter(all, "end") : TL.atAfter(all, pos.slice(6));
        const u = f.elements.until.value; d.to = u === "" ? null : Number(u); if (d.to != null && d.to <= d.at) d.to = null;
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
    const del = wrap.querySelector("[data-act=delete]");
    if (del) del.onclick = async () => {
      if (!(await confirmBox({ title: `Delete “${existing.title}”?`, body: "The event is removed from the timeline. You can undo this right afterwards.", ok: "Delete", danger: true }))) return;
      const gone = await cx.removeEvent(existing.id); done(null);
      cx.toast("Event deleted", { action: { label: "Undo", fn: async () => { await cx.saveEvent({ ...gone, doc: gone.doc }); cx.toast("Restored"); } } });
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    // Escape / Ctrl+Enter work even when the focus has slipped out of the dialog (e.g. after a double click), but only for the topmost dialog
    const onKey = (e) => { if (document.querySelector(".cx-colorpop")) return; const top = [...document.querySelectorAll(".cx-modal-wrap")].pop(); if (top !== wrap) return; if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); f.requestSubmit(); } };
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
    const st = { name: tl.name, unit: tl.unit, tracks: tl.tracks.map((t) => ({ ...t })) };
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    const draw = () => {
      wrap.innerHTML = `<form class="cx-modal cx-ev"><div class="cx-modal-title">Timeline settings</div>
        <div class="cx-ev-row"><label class="cx-sb-f"><span>Name</span><input class="cx-input" name="name" value="${esc(st.name)}"></label>${tl.kind === "history" ? `<label class="cx-sb-f"><span>Unit</span><input class="cx-input" name="unit" value="${esc(st.unit)}" placeholder="year"></label>` : ""}</div>
        <div class="cx-dim">Tracks are the lanes – one per party, faction or person you want to follow. Click the dot to change a colour.</div>
        <div class="cx-tr-list">${st.tracks.map((t, i) => `<div class="cx-tr-row" data-i="${i}"><button type="button" class="cx-tr-dot" style="background:${colorVar(t.color)}" data-a="color" title="Change colour"></button><input class="cx-input" data-a="name" value="${esc(t.name)}"><button type="button" class="cx-btn cx-sb-mini" data-a="page" title="Link a page, e.g. the faction">${t.pageId ? esc((cx.pages.get(t.pageId) || {}).icon || "📄") + " " + esc(cx.pageTitle(t.pageId) || "?") : "Link page"}</button><button type="button" class="cx-sb-x" data-a="up" title="Move up">▲</button><button type="button" class="cx-sb-x" data-a="down" title="Move down">▼</button><button type="button" class="cx-sb-x" data-a="del" title="Remove track"${st.tracks.length < 2 ? " disabled" : ""}>✕</button></div>`).join("")}</div>
        <button type="button" class="cx-btn cx-sb-mini" data-a="add">+ Add track</button>
        <div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-danger-ghost" data-act="delete">Delete timeline…</button><span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Save</button></div></form>`;
      const f = wrap.querySelector("form");
      f.elements.name.oninput = (e) => (st.name = e.target.value); if (f.elements.unit) f.elements.unit.oninput = (e) => (st.unit = e.target.value);
      wrap.querySelectorAll(".cx-tr-row").forEach((row) => {
        const i = Number(row.dataset.i);
        row.querySelector('[data-a="name"]').oninput = (e) => (st.tracks[i].name = e.target.value);
        row.onclick = async (e) => {
          const b = e.target.closest("[data-a]"); if (!b || b.dataset.a === "name") return; const a = b.dataset.a;
          if (a === "color") { const c = await pickColor(b, st.tracks[i].color); if (c === undefined || c === "") return; st.tracks[i].color = c; }
          else if (a === "up" && i > 0) [st.tracks[i - 1], st.tracks[i]] = [st.tracks[i], st.tracks[i - 1]];
          else if (a === "down" && i < st.tracks.length - 1) [st.tracks[i + 1], st.tracks[i]] = [st.tracks[i], st.tracks[i + 1]];
          else if (a === "del") st.tracks.splice(i, 1);
          else if (a === "page") { const id = await pickPage({ title: "Link a page to this track", allowNone: true, noneLabel: "No page" }); if (id === null) return; st.tracks[i].pageId = id || null; }
          draw();
        };
      });
      wrap.querySelector('[data-a="add"]').onclick = () => { st.tracks.push({ id: "track-" + Date.now().toString(36), name: "New track", color: TL.COLORS[st.tracks.length % TL.COLORS.length], pageId: null }); draw(); const l = wrap.querySelectorAll('[data-a="name"]'); l[l.length - 1].select(); };
      const done = (v) => { wrap.remove(); resolve(v); };
      f.onsubmit = async (e) => { e.preventDefault(); await api.timelineSave(tl.id, { name: st.name, unit: st.unit, tracks: st.tracks }); await cx.refreshTimelines(); done(true); };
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
let selectedTl = "campaign"; const zoomOf = {}; let modeChoice = null;
const pinOf = {}; // timeline id -> the year the DM pinned with a click (history view)
const expanded = new Set((() => { try { return JSON.parse(lsGet("cx.tl.exp") || "[]"); } catch (e) { return []; } })()); // "<timeline>/<track>" rows whose long texts are shown in full
const saveExpanded = () => lsSet("cx.tl.exp", JSON.stringify([...expanded]));
const CAP_H = 230; // a card with text grows with its text up to this height; longer texts fade out (the arrow at the track name opens the whole row)
let CARD_W = 176, ROW_H = 58; const PAD_L = 24, LABEL_W = 132, RANGE_H = 24;

export function renderTimelineView(box, { timelineId = null } = {}) {
  if (timelineId) selectedTl = timelineId;
  let dead = false, busy = false, scrollState = { left: 0, top: 0 }; let pane = null;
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
    const tl = cx.timeline(selectedTl); const allEv = cx.eventsOf(tl.id); const histN = allEv.filter(TL.isHistEntry).length; const events = allEv.filter((e) => ui.hist || !TL.isHistEntry(e)); const narrow = box.clientWidth < 720; const mode = modeChoice || (narrow ? "list" : "lanes");
    const ordinal = tl.scale === "ordinal"; const cur = ordinal && tl.current && events.find((e) => e.id === tl.current);
    head.innerHTML = `<h1>🕰 Timeline</h1><div class="cx-tlv-bar"><div class="cx-tlv-tabs">${tls.map((t) => `<button type="button" class="cx-tlv-tab${t.id === tl.id ? " is-on" : ""}" data-tl="${t.id}">${esc(t.name)}</button>`).join("")}<button type="button" class="cx-tlv-tab cx-tlv-plus" data-new title="New timeline">+</button></div><span class="cx-spacer"></span>
      ${mode === "lanes" && !ordinal ? `<span class="cx-tlv-zoom"><button type="button" class="cx-btn cx-sb-mini" data-z="out" title="Zoom out">−</button><button type="button" class="cx-btn cx-sb-mini" data-z="in" title="Zoom in">+</button><button type="button" class="cx-btn cx-sb-mini" data-z="fit" title="Fit everything">Fit</button></span>` : ""}
      ${mode === "lanes" ? `<span class="cx-tlv-modes" title="How much of the text the cards show"><button type="button" class="cx-tlv-tab${!ui.text ? " is-on" : ""}" data-text="0">Titles</button><button type="button" class="cx-tlv-tab${ui.text ? " is-on" : ""}" data-text="1">With text</button></span>` : ""}
      <span class="cx-tlv-modes"><button type="button" class="cx-tlv-tab${mode === "lanes" ? " is-on" : ""}" data-mode="lanes">Lanes</button><button type="button" class="cx-tlv-tab${mode === "list" ? " is-on" : ""}" data-mode="list">List</button></span>
      ${ordinal ? `<button type="button" class="cx-btn${ui.panel ? " is-on" : ""}" data-a="panel" title="Show what is valid today">Today</button>` : ""}
      ${ordinal ? "" : `<button type="button" class="cx-btn${ui.hist ? " is-on" : ""}" data-a="hist" title="Entries added from History sections with “Add to timeline”. They sit in their own lanes at the bottom, grouped by page type.">Show history entries${histN ? ` <span class="cx-side-n">${histN}</span>` : ""}</button>`}<button type="button" class="cx-btn" data-a="ranges">Ranges…</button><button type="button" class="cx-btn${ui.edit ? " is-on" : ""}" data-a="edit" title="Drag to move events, drag the edges to stretch or shorten them"${mode === "list" ? " disabled" : ""}>✎ Edit</button>
      <button type="button" class="cx-btn" data-a="players">Players…</button><button type="button" class="cx-btn" data-a="settings">Tracks…</button><button type="button" class="cx-btn cx-btn-primary" data-a="add">+ Event</button></div>
      <div class="cx-dim cx-tlv-sub">${ordinal ? (cur ? `Today: <b>${esc(TL.fmtAt(tl, cur.at, events))} – ${esc(cur.title)}</b> · drag the playhead to move “today”.` : events.length ? "Drag the playhead to the milestone the party has reached." : "No milestones yet.") : `Years count from now (0). ${events.length} event${events.length === 1 ? "" : "s"}.`}${ui.edit ? ` <b class="cx-edit-note">Edit mode: drag cards to move them, drag their edges to stretch or shorten.</b>` : ""}</div>`;
    head.querySelectorAll("[data-tl]").forEach((b) => { b.onclick = () => { selectedTl = b.dataset.tl; draw(); };
      b.oncontextmenu = (e) => { e.preventDefault(); const t = cx.timeline(b.dataset.tl); popMenu(e.clientX, e.clientY, [{ head: t.name }, { label: "Settings & tracks…", fn: async () => { selectedTl = t.id; await openTimelineSettings(t.id); draw(); } }, { label: "Delete timeline…", fn: async () => { if (await deleteTimelineFlow(t)) draw(); } }]); }; });
    head.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { modeChoice = b.dataset.mode; draw(); }));
    head.querySelectorAll("[data-text]").forEach((b) => (b.onclick = () => { ui.text = b.dataset.text === "1"; lsSet("cx.tl.text", ui.text ? "1" : "0"); draw(); }));
    head.querySelector("[data-new]").onclick = newTimeline;
    head.querySelector('[data-a="add"]').onclick = () => openEventEditor({ timelineId: tl.id });
    head.querySelector('[data-a="ranges"]').onclick = async () => { await openRangesDialog(tl.id); draw(); };
    head.querySelector('[data-a="players"]').onclick = async () => { await openPlayersDialog(); draw(); };
    const hb = head.querySelector('[data-a="hist"]'); if (hb) hb.onclick = () => { ui.hist = !ui.hist; lsSet("cx.tl.hist", ui.hist ? "1" : "0"); draw(); };
    head.querySelector('[data-a="edit"]').onclick = () => { ui.edit = !ui.edit; draw(); };
    const pb = head.querySelector('[data-a="panel"]'); if (pb) pb.onclick = () => { ui.panel = !ui.panel; lsSet("cx.tl.panel", ui.panel ? "1" : "0"); draw(); };
    head.querySelector('[data-a="settings"]').onclick = async () => { const r = await openTimelineSettings(tl.id); if (r === "deleted") selectedTl = ""; draw(); };
    head.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => { const cz = zoomOf[tl.id]; zoomOf[tl.id] = b.dataset.z === "fit" ? null : (cz || fitPpu(tl, events)) * (b.dataset.z === "in" ? 1.5 : 1 / 1.5); draw(); }));
    const showPanel = ordinal && ui.panel;
    body.innerHTML = `<div class="cx-tlv-pane"></div>${showPanel ? `<aside class="cx-tlv-side"></aside>` : ""}`; pane = body.querySelector(".cx-tlv-pane");
    if (mode === "list") drawList(tl, events); else drawLanes(tl, events);
    if (showPanel) drawSide(tl, events, body.querySelector(".cx-tlv-side"));
    const sc = pane.querySelector(".cx-tl-scroll"); if (sc) { sc.scrollLeft = scrollState.left; sc.scrollTop = scrollState.top; }
  };

  const setPlayhead = async (tl, evId) => { await api.timelineSave(tl.id, { current: evId }); await cx.refreshTimelines(); };
  const eventMenu = (e, ev, tl) => {
    e.preventDefault(); e.stopPropagation();
    popMenu(e.clientX, e.clientY, [{ head: ev.title }, { label: "Edit…", fn: () => openEventEditor({ id: ev.id }) },
      ...(ev.origin && cx.pages.has(ev.origin.page) ? [{ label: ev.origin.link ? "Open the linked text on its page" : "Open the page it came from", fn: () => cx.openAt && cx.openAt(ev.origin.page, ev.origin.quote) }] : []),
      ...(tl.scale === "ordinal" ? [{ label: "Move the playhead here", fn: () => setPlayhead(tl, ev.id) }] : []),
      { label: ev.read ? "Mark as not used yet" : "Mark as used at the table", fn: () => cx.saveEvent({ id: ev.id, read: !ev.read }) },
      { label: "Colour…", fn: async () => { const c = await pickColor({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, ev.color, { allowReset: true }); if (c !== undefined) await cx.saveEvent({ id: ev.id, color: c || null }); } },
      { label: "Delete…", fn: async () => { if (!(await confirmBox({ title: `Delete “${ev.title}”?`, body: "You can undo this right afterwards.", ok: "Delete", danger: true }))) return; const gone = await cx.removeEvent(ev.id); cx.toast("Event deleted", { action: { label: "Undo", fn: async () => { await cx.saveEvent(gone); cx.toast("Restored"); } } }); } }]);
  };

  // ---- the "Today" side panel: what is valid at the playhead + what happened until then
  function drawSide(tl, events, el) {
    const cur = tl.current && events.find((e) => e.id === tl.current);
    const item = (ev, withKinds) => `<div class="cx-side-it${ev.read ? " is-read" : ""}${kindClass(ev)}" data-id="${ev.id}"><input type="checkbox" class="cx-read" ${ev.read ? "checked" : ""} title="Tick when you have used this at the table"><div class="cx-side-main"><div class="cx-side-t">${withKinds ? `<span class="cx-side-k">${kindIcons(ev)}</span>` : ""}${esc(ev.title)} ${playerDots(ev)}</div><div class="cx-dim cx-side-w">${esc(whenOf(tl, ev))}${trackOf(tl, ev.track) && tl.tracks.length > 1 ? " · " + esc(trackOf(tl, ev.track).name) : ""}</div>${ev.text ? `<div class="cx-side-x">${esc(first(ev.text)).slice(0, 140)}</div>` : ""}</div></div>`;
    if (!cur) { el.innerHTML = `<div class="cx-side-h">Today</div><div class="cx-dim cx-side-empty">Drag the playhead to the milestone the party has reached – rumors, player-related items and recent milestones then show up here.</div>`; return; }
    const now = TL.validNow(tl, events); const players = now.filter((e) => e.kinds.includes("player")); const rumors = now.filter((e) => e.kinds.includes("rumor") && !e.kinds.includes("player"));
    const past = TL.untilToday(tl, events, ui.until); const moreCount = events.filter((e) => (e.to == null ? e.at : e.to) < cur.at).length - past.length;
    el.innerHTML = `<div class="cx-side-h">Today <span class="cx-dim">${esc(TL.fmtAt(tl, cur.at, events))}</span></div>
      <div class="cx-side-sec">👥 Player related</div>${players.map((e) => item(e, true)).join("") || `<div class="cx-dim cx-side-empty">Nothing right now.</div>`}
      <div class="cx-side-sec">🗣 Rumors</div>${rumors.map((e) => item(e, true)).join("") || `<div class="cx-dim cx-side-empty">Nothing right now.</div>`}
      <div class="cx-side-sec">Until today</div>${past.map((e) => item(e, true)).join("") || `<div class="cx-dim cx-side-empty">Nothing before this milestone.</div>`}${moreCount > 0 ? `<button type="button" class="cx-btn cx-sb-mini" data-more>Show ${Math.min(moreCount, 20)} more</button>` : ""}`;
    el.querySelectorAll(".cx-side-it").forEach((row) => {
      const ev = events.find((x) => x.id === row.dataset.id);
      row.querySelector(".cx-read").onclick = (e) => { e.stopPropagation(); cx.saveEvent({ id: ev.id, read: e.target.checked }); };
      row.querySelector(".cx-side-main").onclick = () => openEventEditor({ id: ev.id });
    });
    const more = el.querySelector("[data-more]"); if (more) more.onclick = () => { ui.until += 20; draw(); };
  }

  // ---- list mode (also the narrow-window layout)
  function drawList(tl, events) {
    const hlanes = histLanes(events); const normal = events.filter((e) => !TL.isHistEntry(e));
    const ordered = [...normal, ...hlanes.flatMap((h) => events.filter((e) => TL.isHistEntry(e) && histType(e) === h.type).map((e, i) => (i === 0 ? { ...e, _head: h.name } : e)))];
    pane.innerHTML = `<div class="cx-tl-scroll"><div class="cx-tl-list">${ordered.map((ev) => {
      let ph = TL.phase(tl, ev, events); if (tl.scale !== "ordinal") ph = ph === "ahead" ? "ahead" : ""; const t = trackOf(tl, ev.track); const linked = (ev.linked || ev.pages || []).filter((id) => cx.pages.has(id));
      return `${ev._head ? `<div class="cx-tl-group">${esc(ev._head)}</div>` : ""}<div class="cx-tl-row is-${ph.replace("_unknown", "")}" data-id="${ev.id}"><span class="cx-tl-bar" style="background:${colorVar(evColor(tl, ev))}"></span><div class="cx-tl-when">${esc(whenOf(tl, ev))}</div><div class="cx-tl-main"><div class="cx-tl-title">${tl.current === ev.id ? `<span class="cx-tl-cur" title="Today (playhead)">▶ </span>` : ""}${kindIcons(ev) ? `<span class="cx-tl-kinds">${kindIcons(ev)}</span> ` : ""}${esc(ev.title)} ${playerDots(ev)}</div><div class="cx-dim cx-tl-prev">${esc(first(ev.text)).slice(0, 160)}</div><div class="cx-tl-chips"><span class="cx-tl-track" style="--tc:${colorVar(t.color)}">${esc(t.name)}</span>${linked.map(pageChip).join("")}</div></div>${tl.scale === "ordinal" ? `<button type="button" class="cx-btn cx-sb-mini" data-cur title="Move the playhead here">${tl.current === ev.id ? "Today" : "Today here"}</button>` : ""}</div>`;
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
  const fitPpu = (tl, events) => { setCard(); const vals = events.flatMap((e) => [e.at, e.to == null ? e.at : e.to]).concat([0]); const lo = Math.min(...vals), hi = Math.max(...vals); const w = Math.max(400, box.clientWidth - LABEL_W - PAD_L * 2 - CARD_W); return w / Math.max(hi - lo, 4); };
  function drawLanes(tl, events) {
    setCard(); const ordinal = tl.scale === "ordinal"; const lay = TL.layout(tl, events);
    const R = TL.ranks(events); const idxAt = (v) => { let k = 0; for (let i = 0; i < R.length; i++) if (R[i] <= v) k = i; return k; };
    let ppu = 0, min = 0, xOf;
    if (ordinal) { ppu = CARD_W + 14; xOf = (pos) => PAD_L + pos * ppu; }
    else {
      const vals = events.flatMap((e) => [e.at, e.to == null ? e.at : e.to]).concat([0], (tl.ranges || []).flatMap((g) => [g.from, g.to])); const lo = Math.min(...vals), hi = Math.max(...vals); const span = Math.max(hi - lo, 4); min = lo - span * 0.03;
      ppu = zoomOf[tl.id] || fitPpu(tl, events); xOf = (v) => PAD_L + (v - min) * ppu;
    }
    const curEv = ordinal && tl.current && events.find((e) => e.id === tl.current);
    const nowX = ordinal ? (curEv ? xOf(idxAt(curEv.at)) + CARD_W / 2 : R.length ? xOf(0) + CARD_W / 2 : null) : xOf(0);
    let right = PAD_L + CARD_W; const placed = new Map();
    const laneEvents = (t) => (t.virtual ? events.filter((e) => TL.isHistEntry(e) && histType(e) === t.type) : events.filter((e) => e.track === t.id && !TL.isHistEntry(e)));
    const allTracks = [...tl.tracks, ...(ui.hist ? histLanes(events) : [])];
    const lanes = allTracks.map((t) => {
      const items = laneEvents(t).map((e) => {
        const l = lay.get(e.id); const x0 = xOf(l.x0), xr = xOf(l.x1); const isRange = e.to != null;
        // history: the span of a range is drawn to scale at every zoom (`exact`); the card is at least readable (`w`) – a thin bar along its top edge always shows the true extent
        const exact = isRange && !ordinal ? Math.max(xr - x0, 3) : 0; const minW = ui.text ? CARD_W : CARD_W * 0.8;
        const w = !isRange ? CARD_W : ordinal ? Math.max(xr - x0 + CARD_W, minW) : Math.max(exact, minW); right = Math.max(right, x0 + w + PAD_L);
        return { id: e.id, x0, x1: x0 + w, w, isRange, exact };
      });
      const rows = TL.packRows(items, 8); const nRows = Math.max(1, ...[...rows.values()].map((r) => r + 1));
      for (const it of items) placed.set(it.id, { ...it, row: rows.get(it.id) });
      return { t, nRows };
    });
    // ranges band: overlapping ranges are stacked
    const rItems = (tl.ranges || []).map((g) => { const x0 = xOf(ordinal ? idxAt(g.from) : g.from); const x1 = ordinal ? xOf(idxAt(g.to)) + CARD_W : Math.max(xOf(g.to), x0 + 6); right = Math.max(right, x1 + PAD_L); return { id: g.id, x0, x1, g }; });
    const rRows = TL.packRows(rItems.map((r) => ({ id: r.id, x0: r.x0, x1: r.x1 })), 6); const nR = rItems.length ? Math.max(...rRows.values()) + 1 : 0;
    const total = Math.max(right, ordinal ? xOf(Math.max(R.length - 1, 0)) + CARD_W + PAD_L : 0);
    const axis = ordinal ? R.map((r, i) => `<span class="cx-tl-tick" style="left:${xOf(i)}px">#${i + 1}</span>`).join("")
      : TL.ticks(min, (total - PAD_L) / ppu + min, ppu, 90).map((v) => `<span class="cx-tl-tick" style="left:${xOf(v)}px">${esc(TL.fmtAt(tl, v))}</span>`).join("");
    const handles = ui.edit ? `<i class="cx-h cx-h-l" data-h="start"></i><i class="cx-h cx-h-r" data-h="end"></i>` : "";
    pane.innerHTML = `<div class="cx-tl-scroll"><div class="cx-tl-canvas${ui.edit ? " is-edit" : ""}${ui.text ? " is-text" : ""}"${ordinal ? " data-ordinal" : ""} style="width:${LABEL_W + total}px"><div class="cx-tl-axis"><div class="cx-tl-axis-pad" style="width:${LABEL_W}px"></div><div class="cx-tl-axis-line" style="width:${total}px">${axis}</div></div>
      ${nR ? `<div class="cx-tl-rcols">${rItems.map((r) => `<i class="cx-tl-rcol" data-rid="${r.g.id}" style="left:${LABEL_W + r.x0}px;width:${Math.max(r.x1 - r.x0, 8)}px;--tc:${colorVar(r.g.color)}"></i>`).join("")}</div>` : ""}
      ${nR ? `<div class="cx-tl-ranges" style="height:${nR * RANGE_H + 8}px"><div class="cx-tl-lane-label cx-tl-rlabel"><span class="cx-dim">Ranges</span></div><div class="cx-tl-lane-body" style="width:${total}px">${rItems.map((r) => `<div class="cx-tl-range" data-rid="${r.g.id}" style="left:${r.x0}px;width:${Math.max(r.x1 - r.x0, 8)}px;top:${4 + rRows.get(r.id) * RANGE_H}px;--tc:${colorVar(r.g.color)}" title="${esc(r.g.name)}: ${esc(TL.fmtAt(tl, r.g.from, events))} → ${esc(TL.fmtAt(tl, r.g.to, events))}"><span class="cx-rg-name">${esc(r.g.name)}</span>${handles}</div>`).join("")}</div></div>` : ""}
      ${lanes.map(({ t, nRows }) => `<div class="cx-tl-lane${t.virtual ? " is-hist" : ""}" data-track="${t.id}" style="height:${nRows * ROW_H + 14}px;--tc:${colorVar(t.color)}"><div class="cx-tl-lane-label" style="--tc:${colorVar(t.color)}"><span class="cx-tl-dot"></span><span>${t.pageId && cx.pages.has(t.pageId) ? `<a href="#" data-open="${t.pageId}">${esc(t.name)}</a>` : esc(t.name)}</span>${ui.text && !t.virtual ? `<button type="button" class="cx-tl-lane-x" data-exp="${esc(t.id)}" hidden></button>` : ""}</div><div class="cx-tl-lane-body" style="width:${total}px">${laneEvents(t).map((ev) => {
        const p = placed.get(ev.id); let ph = TL.phase(tl, ev, events).replace("_unknown", ""); if (!ordinal && ph !== "ahead") ph = "now"; // history: only the future looks different
        const tip = whenOf(tl, ev) + (ev.to != null && !ordinal ? " (" + Math.abs(ev.to - ev.at) + " years)" : "") + (ev.text ? "\n\n" + ev.text.slice(0, 500) : "");
        return `<div class="cx-tl-ev ${p.isRange ? "is-range" : "is-ms"} is-${ph}${kindClass(ev)}${tl.current === ev.id ? " is-current" : ""}${ev.read ? " is-read" : ""}" data-id="${ev.id}" data-row="${p.row}" style="left:${p.x0}px;top:${7 + p.row * ROW_H}px;width:${p.w}px;height:${ROW_H - 12}px;--tc:${colorVar(evColor(tl, ev))};--nb:${playersOf(ev).length}" title="${esc(tip)}">${bandsHtml(ev)}<span class="cx-tl-ev-when">${esc(whenOf(tl, ev))}${kindIcons(ev) ? `<span class="cx-tl-kinds">${kindIcons(ev)}</span>` : ""}</span><span class="cx-tl-ev-title">${esc(ev.title)}</span>${ui.text && ev.text ? `<div class="cx-tl-ev-text">${previewHtml(ev)}</div>` : ""}${handles}</div>${p.exact ? `<i class="cx-tl-span" data-for="${ev.id}" style="left:${p.x0}px;top:${7 + p.row * ROW_H}px;width:${p.exact}px;--tc:${colorVar(evColor(tl, ev))}"></i>` : ""}`;
      }).join("")}</div></div>`).join("")}
      ${!ordinal && pinOf[tl.id] != null ? `<div class="cx-tl-pin" style="left:${LABEL_W + xOf(pinOf[tl.id])}px"><span class="cx-tl-pin-lab">📍 ${esc(TL.fmtAt(tl, pinOf[tl.id]))} <button type="button" data-unpin title="Remove the marker">×</button></span></div>` : ""}${!ordinal ? `<div class="cx-tl-hover" hidden><span></span></div>` : ""}
      ${nowX != null ? `<div class="cx-tl-now${ordinal && !curEv ? " is-unset" : ""}" style="left:${LABEL_W + nowX}px"><span class="cx-tl-play"${ordinal ? ` data-play title="Drag to move today"` : ""}>${ordinal ? "▼ Today" : "Now"}</span></div>` : ""}</div></div>`;
    const canvas = pane.querySelector(".cx-tl-canvas");
    wireChips(pane);
    // ---- "with text": every card is as tall as its text (up to CAP_H, then it fades out); the arrow at the track name opens the whole row
    const fitLanes = () => {
      canvas.querySelectorAll(".cx-tl-lane").forEach((laneEl) => {
        const nodes = [...laneEl.querySelectorAll(".cx-tl-ev")]; const x = laneEl.querySelector(".cx-tl-lane-x"); if (!nodes.length) { if (x) x.hidden = true; return; }
        const open = expanded.has(tl.id + "/" + laneEl.dataset.track);
        nodes.forEach((n) => { n.classList.add("is-measure"); n.style.height = "auto"; });
        const nat = new Map(nodes.map((n) => [n, Math.max(n.offsetHeight, ROW_H - 12)])); nodes.forEach((n) => n.classList.remove("is-measure"));
        const rows = new Map(); nodes.forEach((n) => { const r = Number(n.dataset.row); (rows.get(r) || rows.set(r, []).get(r)).push(n); });
        let top = 7, anyCut = false;
        for (const r of [...rows.keys()].sort((a, b) => a - b)) {
          let rowH = 0;
          for (const n of rows.get(r)) { const h = open ? nat.get(n) : Math.min(nat.get(n), CAP_H); const cut = nat.get(n) > h + 1; n.style.height = h + "px"; n.style.top = top + "px"; const sp = laneEl.querySelector(`.cx-tl-span[data-for="${n.dataset.id}"]`); if (sp) sp.style.top = top + "px"; n.classList.toggle("is-cut", cut); anyCut = anyCut || cut; rowH = Math.max(rowH, h); }
          top += rowH + 12;
        }
        laneEl.style.height = Math.max(top, 58) + "px";
        if (x) { x.hidden = !(anyCut || open); x.textContent = open ? "▾" : "▸"; x.title = open ? "Fold the long texts of this track again" : "Show the full text of every event in this track"; }
      });
    };
    if (ui.text) { fitLanes(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!dead && canvas.isConnected) fitLanes(); }); }
    canvas.querySelectorAll("[data-exp]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const k = tl.id + "/" + b.dataset.exp; if (expanded.has(k)) expanded.delete(k); else expanded.add(k); saveExpanded(); fitLanes(); }));
    // ---- history: the year under the cursor, and a marker pinned by a click
    if (!ordinal) {
      const hover = canvas.querySelector(".cx-tl-hover"); const yearAt = (clientX) => { const r = canvas.getBoundingClientRect(); const px = clientX - r.left - LABEL_W; return px < 0 ? null : (px - PAD_L) / ppu + min; };
      const round = (v) => (ppu >= 30 ? Math.round(v * 10) / 10 : Math.round(v)); // zoomed far in: a tenth of a year
      canvas.onpointermove = (e) => { if (busy || e.pointerType === "touch") return; const v = yearAt(e.clientX); if (v == null || e.target.closest(".cx-tl-lane-label")) { hover.hidden = true; return; } hover.hidden = false; hover.style.left = LABEL_W + xOf(round(v)) + "px"; hover.firstChild.textContent = TL.fmtAt(tl, round(v)); };
      canvas.onpointerleave = () => { hover.hidden = true; };
      canvas.onclick = (e) => {
        if (e.target.closest(".cx-tl-ev, .cx-tl-range, .cx-tl-lane-label, .cx-tl-now, a, button, input")) { const u = e.target.closest("[data-unpin]"); if (u) { delete pinOf[tl.id]; draw(); } return; }
        const v = yearAt(e.clientX); if (v == null) return; pinOf[tl.id] = round(v); draw();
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
      n.onpointerdown = (e) => { if (ui.edit && e.button === 0) dragItem(e, n, { kind: "range", g }); };
    });
    if (!ordinal) pane.querySelectorAll(".cx-tl-lane-body").forEach((lb) => { lb.ondblclick = (e) => { if (e.target.closest(".cx-tl-ev") || lb.parentNode.dataset.track.startsWith("hist:")) return; const r = lb.getBoundingClientRect(); const v = Math.round((e.clientX - r.left - PAD_L) / ppu + min); openEventEditor({ timelineId: tl.id, trackId: lb.parentNode.dataset.track, at: v }); }; });
    const sc = pane.querySelector(".cx-tl-scroll"); sc.onwheel = (e) => { if (!ordinal && e.ctrlKey) { e.preventDefault(); const off = e.clientX - sc.getBoundingClientRect().left; const v = (sc.scrollLeft + off - LABEL_W - PAD_L) / ppu + min; // the year under the cursor stays under the cursor
      const p2 = (zoomOf[tl.id] || ppu) * (e.deltaY < 0 ? 1.15 : 1 / 1.15); zoomOf[tl.id] = p2; const top = sc.scrollTop; draw(); const s2 = pane.querySelector(".cx-tl-scroll"); if (s2) { s2.scrollLeft = LABEL_W + PAD_L + (v - min) * p2 - off; s2.scrollTop = top; } } };

    // ---- the playhead (milestone timelines): drag it, it snaps to a milestone
    const play = pane.querySelector("[data-play]");
    if (play && R.length) play.onpointerdown = (e) => {
      e.preventDefault(); busy = true; const line = play.parentNode; play.setPointerCapture(e.pointerId); line.classList.add("is-drag"); let k = curEv ? idxAt(curEv.at) : 0;
      const move = (m) => { const rect = canvas.getBoundingClientRect(); const px = m.clientX - rect.left - LABEL_W; k = Math.max(0, Math.min(R.length - 1, Math.round((px - PAD_L - CARD_W / 2) / ppu))); line.style.left = LABEL_W + xOf(k) + CARD_W / 2 + "px"; };
      const up = async () => { play.removeEventListener("pointermove", move); play.removeEventListener("pointerup", up); busy = false; line.classList.remove("is-drag");
        const target = TL.sortEvents(events.filter((x) => x.at === R[k]))[0]; if (target && target.id !== tl.current) await setPlayhead(tl, target.id); else draw(); };
      play.addEventListener("pointermove", move); play.addEventListener("pointerup", up);
    };

    // ---- edit mode: drag events / ranges, stretch their edges
    function dragItem(e, node, what) {
      const handle = (e.target.dataset && e.target.dataset.h) || "move"; const x0 = e.clientX; let moved = false, result = null, trackId = what.kind === "event" ? what.ev.track : null;
      const item = what.kind === "event" ? what.ev : { at: what.g.from, to: what.g.to };
      const isMs = what.kind === "event" && item.to == null;
      const baseLeft = parseFloat(node.style.left), baseW = parseFloat(node.style.width);
      const lo0 = ordinal ? idxAt(item.at) : item.at, hi0 = ordinal ? idxAt(item.to == null ? item.at : item.to) : (item.to == null ? item.at : item.to);
      const step = ordinal ? 1 : Math.max(1, Math.pow(10, Math.floor(Math.log10(8 / ppu))));
      node.setPointerCapture(e.pointerId); busy = true;
      const compute = (dx) => {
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
        if (what.kind === "event" && handle === "move") { const lane = document.elementsFromPoint(m.clientX, m.clientY).find((el) => el.classList && el.classList.contains("cx-tl-lane")); pane.querySelectorAll(".cx-tl-lane").forEach((l) => l.classList.toggle("is-drop", l === lane)); trackId = lane && !TL.isHistEntry(what.ev) && !lane.dataset.track.startsWith("hist:") ? lane.dataset.track : trackId; }
      };
      const up = async () => {
        node.removeEventListener("pointermove", mv); node.removeEventListener("pointerup", up); busy = false; pane.querySelectorAll(".is-drop").forEach((l) => l.classList.remove("is-drop"));
        if (!moved) return; node._dragged = true; setTimeout(() => (node._dragged = false), 0);
        if (what.kind === "event") await cx.saveEvent({ id: what.ev.id, ...result.patch, track: trackId });
        else { const ranges = tl.ranges.map((g) => (g.id === what.g.id ? { ...g, from: result.patch.at, to: result.patch.to == null ? result.patch.at : result.patch.to } : g)); await api.timelineSave(tl.id, { ranges }); await cx.refreshTimelines(); }
      };
      node.addEventListener("pointermove", mv); node.addEventListener("pointerup", up);
    }
  }

  const off = cx.on((w) => { if (w === "timeline" || w === "pages") draw(); });
  cx.refreshTimelines().then(draw); draw();
  return () => { dead = true; off(); };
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
  const id = () => io.attrs().eventId; const get = () => cx.tl.events.find((e) => e.id === id()) || null;
  const saveDoc = () => { timer = null; if (pendingDoc && get()) cx.saveEvent({ id: id(), doc: pendingDoc }); pendingDoc = null; };
  const saveTitle = () => { titleTimer = null; const ev = get(); if (ev && title.value.trim() !== (ev.title === "Untitled event" ? "" : ev.title)) cx.saveEvent({ id: id(), title: title.value.trim() }); };
  const draw = () => {
    const ev = get();
    if (!ev) {
      if (mini) { mini.destroy(); mini = null; }
      dom.classList.add("is-missing"); dom.dataset.id = id();
      dom.innerHTML = cx.tl.loaded === false || !cx.tl.loaded ? `<div class="cx-dim">Loading event …</div>` : `<div class="cx-tle-gone"><span>🕰 This event no longer exists in the timeline.</span>${io.editable() ? `<button type="button" class="cx-synced-btn" data-a="remove">Remove block</button>` : ""}</div>`;
      const r = dom.querySelector('[data-a="remove"]'); if (r) r.onclick = () => io.remove(); return;
    }
    dom.classList.remove("is-missing"); dom.dataset.id = ev.id; const tl = cx.timeline(ev.timeline);
    dom.style.setProperty("--tc", colorVar(tl ? evColor(tl, ev) : "gray"));
    dom.className = "cx-tle" + kindClass(ev); dom.style.setProperty("--nb", playersOf(ev).length); $(".cx-tle-dots").innerHTML = playerDots(ev);
    dom.querySelectorAll(".cx-bands").forEach((n) => n.remove()); dom.insertAdjacentHTML("afterbegin", bandsHtml(ev));
    $(".cx-tle-kinds").textContent = kindIcons(ev); $(".cx-tle-when").textContent = tl ? whenOf(tl, ev) : "?"; $(".cx-tle-tl").textContent = tl ? tl.name + (tl.tracks.length > 1 ? " · " + ((tl.tracks.find((t) => t.id === ev.track) || {}).name || "") : "") : "";
    if (document.activeElement !== title) title.value = ev.title === "Untitled event" ? "" : ev.title;
    if (!mini) { mini = mountMiniEditor(body, { doc: ideaDoc({ doc: ev.doc, text: ev.text }), editable: io.editable(), placeholder: "Write what happened … (type @ to link a page)", onUpdate: (doc) => { lastDoc = JSON.stringify(doc); pendingDoc = doc; clearTimeout(timer); timer = setTimeout(saveDoc, 600); } }); lastDoc = JSON.stringify(mini.doc()); }
    else if (!mini.isFocused() && !pendingDoc) { const next = ideaDoc({ doc: ev.doc, text: ev.text }); if (JSON.stringify(next) !== lastDoc && JSON.stringify(ev.doc || null) !== lastDoc) { mini.editor.commands.setContent(next); lastDoc = JSON.stringify(mini.doc()); } }
  };
  const edit = async () => { const ev = get(); if (ev) await openEventEditor({ id: ev.id }); };
  dom.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]"); if (!b || !dom.contains(b)) return; const a = b.dataset.a; const ev = get(); if (!ev) return;
    if (a === "edit") edit();
    else if (a === "more") { const r = b.getBoundingClientRect(); popMenu(r.left, r.bottom + 2, [{ head: "Timeline event" }, { label: "Edit time, type, colour …", fn: edit }, { label: "Show in the timeline", fn: () => cx.openPage("timeline:" + ev.timeline) },
      ...(io.editable() ? [{ label: "Sort the events of this section by time", fn: () => io.sort() }, { label: "Remove this block (the event stays in the timeline)", fn: () => io.remove() },
        { label: "Delete the event…", fn: async () => { if (!(await confirmBox({ title: `Delete “${ev.title}” from the timeline?`, body: "The block disappears from the page too. You can undo this right afterwards.", ok: "Delete", danger: true }))) return; const gone = await cx.removeEvent(ev.id); cx.toast("Event deleted", { action: { label: "Undo", fn: async () => { await cx.saveEvent(gone); cx.toast("Restored"); } } }); } }] : [])]); }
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
    const list = pid ? TL.eventsForPage(cx.tl.events, pid, a.timelineId) : [];
    dom.innerHTML = `<div class="cx-tlb-bar"><span class="cx-synced-tag">🕰</span><span class="cx-tlb-name">Events of this page</span><span class="cx-dim">show</span>${io.editable() ? `<select class="cx-tlb-sel" title="Only changes what is listed here – it does not change which timeline an event belongs to">${[["", "all timelines"], ...cx.tl.timelines.map((t) => [t.id, t.name])].map(([v, l]) => `<option value="${esc(v)}"${v === (a.timelineId || "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>` : `<span class="cx-dim">${esc(tl ? tl.name : "all timelines")}</span>`}<span class="cx-spacer"></span><button type="button" class="cx-synced-btn" data-a="open">Open timeline</button>${io.editable() ? `<button type="button" class="cx-synced-btn" data-a="add">+ Event</button>` : ""}</div>
      <div class="cx-tlb-list">${list.map((ev) => { const t = cx.timeline(ev.timeline); return `<div class="cx-tlb-row" data-id="${ev.id}"><span class="cx-tl-bar" style="background:${colorVar(t ? evColor(t, ev) : "gray")}"></span><span class="cx-tl-when">${esc(t ? whenOf(t, ev) : "")}</span><span class="cx-tlb-title">${kindIcons(ev) ? kindIcons(ev) + " " : ""}${esc(ev.title)}</span><span class="cx-dim cx-tlb-tl">${esc(t ? t.name : "")}</span></div>`; }).join("") || `<div class="cx-dim cx-tlb-empty">${pid ? "No events are linked to this page yet." : "Save this page first."} Events show up here when they link to this page or @mention it.</div>`}</div>`;
    const sel = dom.querySelector(".cx-tlb-sel"); if (sel) sel.onchange = () => io.setAttrs({ timelineId: sel.value });
    dom.querySelector('[data-a="open"]').onclick = () => cx.openPage("timeline" + (a.timelineId ? ":" + a.timelineId : ""));
    const add = dom.querySelector('[data-a="add"]'); if (add) add.onclick = () => openEventEditor({ timelineId: a.timelineId || undefined, pages: pid ? [pid] : [] });
    dom.querySelectorAll(".cx-tlb-row").forEach((r) => (r.onclick = () => openEventEditor({ id: r.dataset.id })));
  };
  draw(); const off = cx.on((w) => { if (w === "timeline" || w === "pages") draw(); }); cx.refreshTimelines();
  return { redraw: draw, destroy: off };
}
