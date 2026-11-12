/**
 * Atlas: the location hierarchy (Universe > System > Planet > Region > City > District > Venue).
 *  - Left: tree. Click = show in the centre, Ctrl/Shift-click = multi-select, drag (one or many) onto a row to move,
 *    onto "All systems" to put them at the top level, onto "Unsorted" to take them out again. Right-click for bulk actions.
 *  - Centre: board of the selected place. Clicking a card opens the page in the side panel (peek).
 * A place is "unsorted" while it is a generic Location that was never placed (no parent, not placed, no sub-places).
 * Clicking never changes membership – only drag, menu actions and the tag wizard do.
 */
import { cx, api, askText, esc, fold, TYPES, PLACE_TYPES, PLACE_LEVEL, CHILD_TYPE, isPlace } from "../cx.js";
import { pickPage } from "./picker.js";
import { popMenu } from "./menu.js";
import { tagWizard } from "./atlas-tags.js";
import { openExportDialog } from "./export.js";
import { mountAtlasMap } from "./atlasMap.js";

// state that survives redraws and re-navigation inside the Atlas
let dragIds = [];
let selection = new Set(); let anchor = null;
let treeScroll = 0; let filterQ = ""; let peekId = null;
const store = { get(k, d) { try { const v = localStorage.getItem("codex." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem("codex." + k, JSON.stringify(v)); } catch (e) { /* ignore */ } } };
window.addEventListener("cx-peek", (e) => { peekId = e.detail || null; document.querySelectorAll(".cx-at-card, .cx-at-resitem").forEach((c) => c.classList.toggle("is-peek", !!peekId && (c.dataset.id || c.dataset.peek) === peekId)); });

const hasParent = (p) => !!(p.placeParent && cx.pages.has(p.placeParent));
export const isUnsorted = (p) => p.type === "location" && !p.placed && !hasParent(p) && !cx.subPlaces(p.id).length;

/** Move a place under `parent` (null = top level). `placed` marks it as deliberately part of the Atlas. */
async function move(id, parent, placed = true) {
  if (!id || id === parent) return false;
  if (parent && cx.isInside(parent, id)) return false; // never create a cycle
  const m = cx.pages.get(id); if (!m) return false;
  if ((m.placeParent || null) === (parent || null) && !!m.placed === !!placed) return false;
  const reparent = (m.placeParent || null) !== (parent || null); // a position on the old parent's map means nothing on the new one
  cx.upsertMeta(await api.patchPage(id, { placeParent: parent || null, placed: !!placed, ...(reparent && m.map ? { map: null, routes: null } : {}) })); return true;
}
async function setType(id, type) { const m = cx.pages.get(id); if (!m || m.type === type) return false; cx.upsertMeta(await api.patchPage(id, { type, placed: true })); return true; }
async function create(name, type, parentId = null) {
  const pg = { id: crypto.randomUUID(), title: name, kind: "page", parentId: await cx.typeGroupId(type), type, tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now(), placeParent: parentId || null, placed: true };
  cx.upsertMeta(await api.createPage(pg)); return pg.id;
}
async function addPlace(parentId, type) {
  const parent = parentId ? cx.pages.get(parentId) : null;
  const t = type || (parent ? CHILD_TYPE[parent.type] || "location" : "system");
  const name = await askText("New " + TYPES[t].label + (parent ? " in " + (parent.title || "this place") : ""), "Name"); if (!name) return null;
  return create(name, t, parentId);
}

const count = (id) => { let n = 0; const walk = (i) => { for (const c of cx.subPlaces(i)) { n++; walk(c.id); } }; walk(id); return n; };
const byName = (a, b) => String(a.title).localeCompare(String(b.title));
const chip = (p) => `<a class="cx-rel" href="#" data-peek="${p.id}">${esc(p.icon || "")} ${esc(p.title || "Untitled")}</a>`;

export function renderAtlas(box, selectedId) {
  const open = new Set(store.get("atlas.open", [])); let status = "";
  const sel = selectedId && cx.pages.get(selectedId) && isPlace(cx.pages.get(selectedId).type) ? cx.pages.get(selectedId) : null;
  if (sel) { for (const a of cx.placeChain(sel.id)) open.add(a.id); open.add(sel.id); }
  const saveOpen = () => store.set("atlas.open", [...open]);

  // ---- tree
  const q = () => fold(filterQ.trim());
  const matches = (p) => fold(p.title).includes(q());
  const anyMatch = (p) => matches(p) || cx.subPlaces(p.id).some(anyMatch);
  const shown = (p) => !q() || anyMatch(p);
  function row(p, depth) {
    const subs = cx.subPlaces(p.id).filter(shown); const all = cx.subPlaces(p.id); const t = TYPES[p.type] || TYPES.page; const isOpen = q() ? true : open.has(p.id);
    return `<div class="cx-at-row${sel && sel.id === p.id ? " is-active" : ""}${selection.has(p.id) ? " is-selected" : ""}" data-id="${p.id}" draggable="true" style="padding-left:${6 + depth * 16}px"><button type="button" class="cx-caret${all.length ? "" : " is-empty"}" data-caret="${p.id}">${isOpen ? "▾" : "▸"}</button><span class="cx-dot cx-dot-${t.color}" title="${esc(t.label)}"></span><span class="cx-node-title">${esc(p.title || "Untitled")}</span>${all.length ? `<span class="cx-side-n">${count(p.id)}</span>` : ""}</div>${isOpen ? subs.map((c) => row(c, depth + 1)).join("") : ""}`;
  }
  const roots = () => [...cx.pages.values()].filter((p) => isPlace(p.type) && !hasParent(p)).sort((a, b) => (PLACE_LEVEL[a.type] - PLACE_LEVEL[b.type]) || byName(a, b));

  // ---- board
  function card(p) {
    const t = TYPES[p.type] || TYPES.page; const subs = count(p.id); const res = cx.presentHere(p.id, true).length;
    return `<div class="cx-at-card${peekId === p.id ? " is-peek" : ""}" data-id="${p.id}" draggable="true" title="Click: open in side panel · Ctrl+click: new tab"><span class="cx-dot cx-dot-${t.color}"></span><span class="cx-at-card-title">${esc(p.icon ? p.icon + " " : "")}${esc(p.title || "Untitled")}</span>${subs ? `<span class="cx-at-meta" title="places inside">◎ ${subs}</span>` : ""}${res ? `<span class="cx-at-meta" title="pages present here (including places inside)">☺ ${res}</span>` : ""}</div>`;
  }
  function column(p, label, cards, key) {
    const t = p ? TYPES[p.type] || TYPES.page : null;
    return `<div class="cx-at-col" data-drop="${p ? p.id : ""}" data-col="${key}"><div class="cx-at-colhead">${p ? `<button type="button" class="cx-at-coltitle" data-select="${p.id}" title="Show this place in the centre"><span class="cx-dot cx-dot-${t.color}"></span>${esc(p.title || "Untitled")}</button><span class="cx-side-n">${cards.length}</span><button type="button" class="cx-iconbtn" data-peek="${p.id}" title="Open in side panel">◧</button><button type="button" class="cx-iconbtn" data-full="${p.id}" title="Open page full screen">↗</button>` : `<span class="cx-at-coltitle is-plain">${esc(label)}</span><span class="cx-side-n">${cards.length}</span>`}<button type="button" class="cx-iconbtn" data-add="${p ? p.id : ""}" data-addtype="${p ? "" : "planet"}" title="Add">+</button></div><div class="cx-at-cards">${cards.map(card).join("") || '<div class="cx-dim cx-at-empty">Drop places here</div>'}</div></div>`;
  }

  /** Residents view: everything that says it is located here (optionally including places inside), grouped by type or by place. */
  function residentsPanel(place) {
    const deep = store.get("atlas.resDeep", true), by = store.get("atlas.resBy", "type");
    const list = cx.presentHere(place.id, deep); const groups = new Map();
    for (const r of list) {
      const key = by === "place" ? r.via.id : r.page.type; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r);
    }
    const typeKeys = Object.keys(TYPES);
    const keys = [...groups.keys()].sort((a, b) => by === "place" ? ((a === place.id ? -1 : 0) - (b === place.id ? -1 : 0)) || (PLACE_LEVEL[(cx.pages.get(a) || {}).type] - PLACE_LEVEL[(cx.pages.get(b) || {}).type]) || byName(cx.pages.get(a) || {}, cx.pages.get(b) || {}) : typeKeys.indexOf(a) - typeKeys.indexOf(b));
    const item = (r) => { const t = TYPES[r.page.type] || TYPES.page; const where = by === "type" && r.via.id !== place.id ? `<span class="cx-dim">in ${esc(r.via.title || "Untitled")}${r.also.length ? " +" + r.also.length : ""}</span>` : ""; return `<div class="cx-at-resitem${peekId === r.page.id ? " is-peek" : ""}" data-peek="${r.page.id}">${by === "place" ? `<span class="cx-tag cx-tag-${t.color}">${esc(t.label)}</span>` : `<span class="cx-dot cx-dot-${t.color}"></span>`}<span class="cx-at-card-title">${esc(r.page.icon ? r.page.icon + " " : "")}${esc(r.page.title || "Untitled")}</span>${where}</div>`; };
    const head = (k) => { if (by === "place") { const pl = cx.pages.get(k) || {}; const t = TYPES[pl.type] || TYPES.page; return `<span class="cx-dot cx-dot-${t.color}"></span>${k === place.id ? "Directly here" : esc(pl.title || "Untitled")}`; } const t = TYPES[k] || TYPES.page; return `<span class="cx-dot cx-dot-${t.color}"></span>${esc(t.label)}`; };
    return `<div class="cx-at-res"><div class="cx-at-restools"><label class="cx-check"><input type="checkbox" data-resdeep${deep ? " checked" : ""} /> Include places inside</label><span class="cx-spacer"></span><span class="cx-dim">Group by</span><button type="button" class="cx-chip${by === "type" ? " is-on" : ""}" data-resby="type">Type</button><button type="button" class="cx-chip${by === "place" ? " is-on" : ""}" data-resby="place">Place</button></div>
      ${keys.length ? `<div class="cx-at-resgroups">${keys.map((k) => `<div class="cx-at-resgroup"><div class="cx-at-reshead">${head(k)}<span class="cx-side-n">${groups.get(k).length}</span></div>${groups.get(k).sort((a, b) => byName(a.page, b.page)).map(item).join("")}</div>`).join("")}</div>` : `<div class="cx-empty">Nobody is located here${deep ? "" : " (directly)"}. Pages say where they are with their <b>Location</b> field.</div>`}</div>`;
  }

  function draw() {
    const keepScroll = box.querySelector(".cx-at-tree"); if (keepScroll) treeScroll = keepScroll.scrollTop;
    const hadFilterFocus = document.activeElement && document.activeElement.matches && document.activeElement.matches(".cx-at-filter");
    let cols = ""; let mode = store.get("atlas.mode", "board"); if (!sel && mode === "residents") mode = "board";
    if (mode === "map") cols = "";
    else if (sel && mode === "residents") cols = residentsPanel(sel);
    else if (sel) {
      const subs = cx.subPlaces(sel.id);
      cols = subs.map((s) => column(s, "", cx.subPlaces(s.id), s.id)).join("");
      if (!subs.length) cols = `<div class="cx-empty">No places inside yet. Use “+ ${esc(TYPES[CHILD_TYPE[sel.type]].label)}” above, or drag places in from the tree.</div>`;
    } else {
      const systems = [...cx.pages.values()].filter((p) => p.type === "system").sort(byName);
      const loose = [...cx.pages.values()].filter((p) => isPlace(p.type) && p.type !== "system" && p.type !== "universe" && !isUnsorted(p) && !cx.placeChain(p.id).some((a) => a.type === "system") && (!hasParent(p) || (cx.pages.get(p.placeParent) || {}).type === "universe")).sort(byName);
      cols = systems.map((s) => column(s, "", cx.subPlaces(s.id), s.id)).join("") + column(null, "Places without a system", loose, "loose");
    }
    const all = roots().filter(shown); const unsorted = all.filter(isUnsorted); const structured = all.filter((p) => !isUnsorted(p));
    const unsortedOpen = q() ? true : open.has("__unsorted");
    const nHere = sel ? cx.presentHere(sel.id, true).length : 0;
    const chain = sel ? cx.placeChain(sel.id) : [];
    const t = sel ? TYPES[sel.type] || TYPES.page : null;
    const nSel = selection.size;
    box.innerHTML = `<div class="cx-atlas"><aside class="cx-at-tree"><div class="cx-at-treehead"><span>Atlas</span><button type="button" class="cx-link" data-fill title="Group the unsorted places by their tags and sort them in">Sort by tags…</button><button type="button" class="cx-iconbtn" data-add="" data-addtype="" title="New top-level place">+</button></div>
      <input class="cx-input cx-at-filter" placeholder="Filter places…" value="${esc(filterQ)}" />
      <div class="cx-at-row cx-at-all${sel ? "" : " is-active"}" data-all="1" title="Drop places here to put them at the top level"><span class="cx-node-ico">🪐</span><span class="cx-node-title">All systems</span></div>
      <div class="cx-at-tree-rows">${structured.map((p) => row(p, 0)).join("")}</div>
      ${unsorted.length ? `<div class="cx-at-row cx-at-group" data-group="1" title="Places that were never put into the Atlas. Drop here to take a place out again."><button type="button" class="cx-caret">${unsortedOpen ? "▾" : "▸"}</button><span class="cx-node-title">Unsorted places</span><span class="cx-side-n">${unsorted.length}</span></div>${unsortedOpen ? unsorted.map((p) => row(p, 1)).join("") : ""}` : ""}
      <div class="cx-dim cx-at-status">${esc(status || (nSel > 1 ? `${nSel} selected – drag onto “All systems” or a place, or right-click` : "Ctrl/Shift+click to select several"))}</div></aside>
      <section class="cx-at-main"><div class="cx-at-head">${sel ? `<div class="cx-taglist">${chain.map((a) => `<a class="cx-rel" href="#" data-select="${a.id}">${esc(a.icon || "")} ${esc(a.title || "Untitled")}</a>`).join('<span class="cx-sep">›</span>')}${chain.length ? '<span class="cx-sep">›</span>' : ""}</div><h1>${esc(sel.icon || "")} ${esc(sel.title || "Untitled")} <span class="cx-tag cx-tag-${t.color}">${esc(t.label)}</span></h1><div class="cx-taglist"><button type="button" class="cx-chip is-on" data-full="${sel.id}">Open page ↗</button><button type="button" class="cx-chip" data-peek="${sel.id}">Side panel</button><button type="button" class="cx-chip" data-export="${sel.id}" title="Send this place with its sub-places and NPCs to Kurator">Export to Kurator…</button><button type="button" class="cx-chip" data-add="${sel.id}" data-addtype="">+ ${esc(TYPES[CHILD_TYPE[sel.type]].label)}</button></div><div class="cx-taglist cx-at-modes"><button type="button" class="cx-chip${mode === "board" ? " is-on" : ""}" data-mode="board">Board</button><button type="button" class="cx-chip${mode === "map" ? " is-on" : ""}" data-mode="map" title="Place the sub-places on a map, with distances">Map</button><button type="button" class="cx-chip${mode === "residents" ? " is-on" : ""}" data-mode="residents" title="NPCs, factions, items … located here">Residents ${nHere}</button></div>` : `<h1>All systems</h1><div class="cx-taglist cx-at-modes"><button type="button" class="cx-chip${mode === "board" ? " is-on" : ""}" data-mode="board">Board</button><button type="button" class="cx-chip${mode === "map" ? " is-on" : ""}" data-mode="map" title="Place the top-level places on a map">Map</button></div>${mode === "map" ? "" : `<div class="cx-dim">Click a card to read it in the side panel. Drag a planet card into another system to move it. Select a place in the tree to see what is inside.</div>`}`}</div>
      <div class="${mode === "map" ? "cx-at-mapbox" : sel && mode === "residents" ? "cx-at-resbox" : "cx-at-board"}">${cols}</div></section></div>`;
    const tree = box.querySelector(".cx-at-tree"); tree.scrollTop = treeScroll; tree.addEventListener("scroll", () => { treeScroll = tree.scrollTop; });
    wire();
    if (offMap) { offMap(); offMap = null; }
    const mapBox = box.querySelector(".cx-at-mapbox"); if (mapBox) offMap = mountAtlasMap(mapBox, { rootId: sel ? sel.id : null, peek, go, create: (name, type, parentId) => create(name, type, parentId) });
    if (hadFilterFocus) { const f = box.querySelector(".cx-at-filter"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }

  // ---- actions
  const go = (id) => cx.openPage(id ? "atlas:" + id : "atlas");
  const peek = (id, e) => { if (e && (e.ctrlKey || e.metaKey)) cx.openPage(id, { newTab: true }); else cx.openPage(id, { peek: true }); };
  const rowOrder = () => [...box.querySelectorAll(".cx-at-row[data-id]")].map((r) => r.dataset.id);
  const targetsOf = (id) => (selection.has(id) ? [...selection] : [id]);
  async function applyAll(ids, fn) { let n = 0; for (const id of ids) if (await fn(id)) n++; return n; }

  function rowMenu(e, id) {
    e.preventDefault();
    if (!selection.has(id)) { selection = new Set([id]); anchor = id; draw(); }
    const ids = [...selection]; const n = ids.length; const many = n > 1; const lab = many ? `${n} places` : "place";
    popMenu(e.clientX, e.clientY, [
      { head: many ? `${n} selected` : (cx.pages.get(id) || {}).title || "Place" },
      { label: "Open in side panel", fn: () => peek(ids[0]) }, { label: "Open page", fn: () => cx.openPage(ids[0]) }, { label: "Open in new tab", fn: () => cx.openPage(ids[0], { newTab: true }) },
      { head: "Organise" },
      { label: `Move ${lab} into…`, fn: async () => { const t = await pickPage({ title: `Move ${lab} into…`, filter: (p) => isPlace(p.type) && !ids.includes(p.id), allowNone: true, noneLabel: "All systems (top level)" }); if (t === null) return; const k = await applyAll(ids, (i) => move(i, t || null, true)); status = k ? `${k} moved.` : "Nothing moved."; draw(); } },
      { label: `Put ${lab} at the top level (All systems)`, fn: async () => { const k = await applyAll(ids, (i) => move(i, null, true)); status = k ? `${k} placed at the top level.` : "Already there."; draw(); } },
      { label: `Take ${lab} out of the Atlas (back to Unsorted)`, fn: async () => { const k = await applyAll(ids.filter((i) => (cx.pages.get(i) || {}).type === "location" && !cx.subPlaces(i).length), (i) => move(i, null, false)); status = k ? `${k} back in Unsorted.` : "Only generic locations without sub-places can go back to Unsorted."; draw(); } },
      { head: "Set type" },
      ...PLACE_TYPES.map((t) => ({ label: TYPES[t].label, fn: async () => { const k = await applyAll(ids, (i) => setType(i, t)); status = k ? `${k} set to ${TYPES[t].label}.` : "Nothing changed."; draw(); } })),
    ]);
  }

  function wire() {
    box.querySelectorAll("[data-caret]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const id = b.dataset.caret; open.has(id) ? open.delete(id) : open.add(id); saveOpen(); draw(); }));
    // selecting never moves anything
    box.querySelectorAll(".cx-at-row[data-id]").forEach((r) => {
      r.onclick = (e) => {
        if (e.target.closest("[data-caret]")) return; const id = r.dataset.id;
        if (e.ctrlKey || e.metaKey) { selection.has(id) ? selection.delete(id) : selection.add(id); anchor = id; draw(); return; }
        if (e.shiftKey && anchor) { const o = rowOrder(); const a = o.indexOf(anchor), b = o.indexOf(id); if (a >= 0 && b >= 0) { selection = new Set(o.slice(Math.min(a, b), Math.max(a, b) + 1)); draw(); return; } }
        selection = new Set([id]); anchor = id; go(id);
      };
      r.oncontextmenu = (e) => rowMenu(e, r.dataset.id);
    });
    box.querySelector("[data-all]").onclick = () => { selection = new Set(); go(null); };
    const grp = box.querySelector("[data-group]"); if (grp) grp.onclick = () => { open.has("__unsorted") ? open.delete("__unsorted") : open.add("__unsorted"); saveOpen(); draw(); };
    box.querySelectorAll("[data-select]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); go(b.dataset.select); }));
    box.querySelectorAll("[data-export]").forEach((b) => (b.onclick = () => openExportDialog(b.dataset.export)));
    box.querySelectorAll("[data-peek]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); peek(a.dataset.peek, e); }));
    box.querySelectorAll("[data-full]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); cx.openPage(a.dataset.full, { newTab: e.ctrlKey || e.metaKey }); }));
    box.querySelectorAll(".cx-at-card").forEach((c) => (c.onclick = (e) => peek(c.dataset.id, e)));
    box.querySelectorAll("[data-add]").forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); const id = await addPlace(b.dataset.add || null, b.dataset.addtype || undefined); if (id && b.dataset.add) { open.add(b.dataset.add); saveOpen(); } }));
    box.querySelector("[data-fill]").onclick = async () => {
      const list = [...cx.pages.values()].filter((p) => isPlace(p.type) && isUnsorted(p));
      const r = await tagWizard(list, { move, setType, create }); if (r) { status = r; draw(); }
    };
    box.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { store.set("atlas.mode", b.dataset.mode); draw(); }));
    box.querySelectorAll("[data-resby]").forEach((b) => (b.onclick = () => { store.set("atlas.resBy", b.dataset.resby); draw(); }));
    const rd = box.querySelector("[data-resdeep]"); if (rd) rd.onchange = () => { store.set("atlas.resDeep", rd.checked); draw(); };
    const f = box.querySelector(".cx-at-filter"); f.oninput = () => { filterQ = f.value; draw(); };

    // ---- drag & drop (one or many rows; cards drag alone)
    box.querySelectorAll(".cx-at-row[data-id], .cx-at-card").forEach((el) => {
      el.addEventListener("dragstart", (e) => {
        const id = el.dataset.id; dragIds = el.classList.contains("cx-at-row") ? targetsOf(id) : [id];
        e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragIds.join(","));
        if (dragIds.length > 1) { const g = document.createElement("div"); g.className = "cx-at-ghost"; g.textContent = `${dragIds.length} places`; document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0); }
        el.classList.add("is-dragging");
      });
      el.addEventListener("dragend", () => { dragIds = []; el.classList.remove("is-dragging"); box.querySelectorAll(".is-drop").forEach((x) => x.classList.remove("is-drop")); });
    });
    const drops = [
      ...[...box.querySelectorAll(".cx-at-row[data-id]")].map((el) => ({ el, kind: "into", id: el.dataset.id })),
      ...[...box.querySelectorAll(".cx-at-col")].map((el) => ({ el, kind: el.dataset.drop ? "into" : "top", id: el.dataset.drop || null })),
      { el: box.querySelector("[data-all]"), kind: "top", id: null },
      ...(grp ? [{ el: grp, kind: "unsort", id: null }] : []),
    ];
    for (const d of drops) {
      const ok = () => dragIds.length && (d.kind === "into" ? !dragIds.every((x) => x === d.id || cx.isInside(d.id, x)) : d.kind === "unsort" ? dragIds.some((x) => (cx.pages.get(x) || {}).type === "location" && !cx.subPlaces(x).length) : true);
      d.el.addEventListener("dragover", (e) => { if (!ok()) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; d.el.classList.add("is-drop"); });
      d.el.addEventListener("dragleave", (e) => { if (!d.el.contains(e.relatedTarget)) d.el.classList.remove("is-drop"); });
      d.el.addEventListener("drop", async (e) => {
        e.preventDefault(); e.stopPropagation(); d.el.classList.remove("is-drop"); const ids = dragIds; dragIds = [];
        let n = 0;
        if (d.kind === "unsort") n = await applyAll(ids.filter((x) => (cx.pages.get(x) || {}).type === "location" && !cx.subPlaces(x).length), (x) => move(x, null, false));
        else n = await applyAll(ids, (x) => move(x, d.id, true));
        if (d.kind === "into" && d.id && n) { open.add(d.id); saveOpen(); }
        status = n ? `${n} ${d.kind === "top" ? "placed at the top level" : d.kind === "unsort" ? "back in Unsorted" : "moved"}.` : ""; draw();
      });
    }
  }

  let offMap = null; let raf = 0; const off = cx.on((w) => { if (w === "pages") { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); } });
  draw();
  return () => { off(); cancelAnimationFrame(raf); if (offMap) offMap(); };
}
