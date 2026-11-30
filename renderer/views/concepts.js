/**
 * Concepts viewer: "how things work" (money, communication, weapon rules, ship combat …) to read quickly in a session.
 * Three panes: main categories | the level you are in (sub-categories, with a back button, and the concepts of that level) | the content,
 * which shows ALL concepts of the selected category and everything below it, one after the other, in the category's colour.
 * Concepts are normal pages (type "concept") kept in the "Concepts" sidebar folder; the category tree lives in the settings (src/concepts.js).
 * Search (top of the content) looks through the full text of every concept; Alt+K searches concepts from anywhere.
 */
import * as CN from "../../src/concepts.js";
import { cx, api, esc, fold, askText, confirmBox } from "../cx.js";
import { iconHtml } from "../icons.js";
import { popMenu } from "./menu.js";
import { pickIcon } from "./iconPicker.js";
import { mountMiniEditor } from "./idea-editor.js";
import { editPage } from "./pagecard.js";

const LS = "cx.cv";
const lsGet = () => { try { return JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch { return {}; } };
const lsSet = (v) => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch { /* private window */ } };
const PIN = "__pins";

export const conceptPins = () => (Array.isArray(cx.settings.conceptPins) ? cx.settings.conceptPins : []).filter((id) => cx.pages.has(id));
export async function toggleConceptPin(id) {
  const cur = Array.isArray(cx.settings.conceptPins) ? cx.settings.conceptPins : []; const on = cur.includes(id);
  cx.settings.conceptPins = on ? cur.filter((x) => x !== id) : [...cur, id]; await api.saveSettings(cx.settings); cx.emit("conceptcats", {}); return !on;
}

/** A flat menu of every category (with its path), "Unsorted" last. Resolves the chosen id (null = unsorted) or undefined when cancelled. */
export function chooseCategory(x, y, { current = undefined, title = "Move to category" } = {}) {
  const list = cx.conceptCats();
  return new Promise((resolve) => {
    const walk = (parent, depth) => CN.childrenOf(list, parent).flatMap((c) => [{ label: " ".repeat(depth) + c.name, color: `var(--c-${CN.colorOf(list, c.id)})`, fn: () => resolve(c.id), mark: c.id === current }, ...walk(c.id, depth + 1)]);
    const items = [{ head: title }, ...walk(null, 0), { label: "Unsorted", fn: () => resolve(null) }];
    popMenu(x, y, items, { onCancel: () => resolve(undefined) });
  });
}
export async function setConceptCat(id, cat) {
  await api.patchPage(id, { conceptCat: cat || null }); const m = cx.pages.get(id); if (m) { const n = { ...m }; if (cat) n.conceptCat = cat; else delete n.conceptCat; cx.upsertMeta(n); }
}

/** Create a concept in the "Concepts" folder (made on first use) and return its id. */
export async function createConcept({ title = "", cat = null } = {}) {
  const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: await cx.typeGroupId("concept"), type: "concept", tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now() };
  if (cat) pg.conceptCat = cat; cx.upsertMeta(await api.createPage(pg)); return pg.id;
}

export function renderConceptsView(box, { focus = null } = {}) {
  let dead = false; const saved = lsGet();
  const ui = { main: saved.main || "*", trail: Array.isArray(saved.trail) ? saved.trail : [], pick: saved.pick || null, nav: saved.nav !== false, only: !!saved.only, editing: false, q: "", hits: null, folded: new Set(), focusNew: null, jump: null };
  if (focus === "*" || focus === "" || focus === PIN) { ui.main = focus; ui.trail = []; ui.pick = null; } else if (focus && CN.find(cx.conceptCats(), focus)) { const p = CN.pathOf(cx.conceptCats(), focus); ui.main = p[0]; ui.trail = []; ui.pick = null; if (p.length > 1) { const kids = CN.childrenOf(cx.conceptCats(), focus); ui.trail = p.slice(1, kids.length ? undefined : -1); ui.pick = kids.length ? null : focus; } }
  const save = () => lsSet({ main: ui.main, trail: ui.trail, pick: ui.pick, nav: ui.nav, only: ui.only });
  box.innerHTML = `<div class="cx-cv"><aside class="cx-cv-nav1"></aside><aside class="cx-cv-nav2"></aside><section class="cx-cv-main"><header class="cx-cv-head"></header><div class="cx-cv-body"></div></section></div>`;
  const root = box.firstElementChild, nav1 = root.querySelector(".cx-cv-nav1"), nav2 = root.querySelector(".cx-cv-nav2"), head = root.querySelector(".cx-cv-head"), body = root.querySelector(".cx-cv-body");

  const list = () => cx.conceptCats();
  const all = () => CN.conceptsOf(cx.pages.values());
  const validCat = (id) => !!CN.find(list(), id);
  const cur = () => (ui.pick && validCat(ui.pick) ? ui.pick : ui.trail.length && validCat(ui.trail[ui.trail.length - 1]) ? ui.trail[ui.trail.length - 1] : ui.main);
  const level = () => (ui.trail.length && validCat(ui.trail[ui.trail.length - 1]) ? ui.trail[ui.trail.length - 1] : ui.main); // the category whose children column 2 lists
  const real = (id) => !!id && id !== "*" && id !== PIN && validCat(id);
  const colorOf = (id) => (real(id) ? CN.colorOf(list(), id) : id === PIN ? "yellow" : "gray");
  const label = (id) => (id === "*" ? "All concepts" : id === PIN ? "Pinned" : id === "" ? "Unsorted" : (CN.find(list(), id) || {}).name || "Concepts");

  // ---- which concepts the content shows
  const treeOrder = () => { const out = []; const walk = (p) => { for (const c of CN.childrenOf(list(), p)) { out.push(c.id); walk(c.id); } }; walk(null); return out; };
  const sorted = (pages) => { const ord = treeOrder(); const rank = (p) => { const c = CN.catOf(list(), p); const i = c ? ord.indexOf(c) : ord.length; return i < 0 ? ord.length : i; }; return [...pages].sort((a, b) => rank(a) - rank(b) || CN.sortPages(a, b)); };
  const shown = () => {
    const c = cur();
    if (ui.hits) return ui.hits.map((id) => cx.pages.get(id)).filter((m) => m && m.type === "concept").filter((m) => !ui.only || c === "*" || (real(c) ? CN.subtreeIds(list(), c).includes(CN.catOf(list(), m)) : c === "" ? !CN.catOf(list(), m) : conceptPins().includes(m.id)));
    if (c === "*") return sorted(all());
    if (c === PIN) return conceptPins().map((id) => cx.pages.get(id)).filter(Boolean);
    if (c === "") return sorted(CN.inCategory(all(), list(), null));
    return sorted(CN.inTree(all(), list(), c));
  };

  // ---- category menu (same for both columns)
  const catMenu = (id, x, y) => {
    const l = list(); const c = CN.find(l, id); if (!c) return;
    popMenu(x, y, [
      { head: c.name },
      { label: "Rename…", fn: async () => { const n = await askText("Rename category", "Name", c.name); if (n) await cx.setConceptCats(CN.updateCat(list(), id, { name: n })); } },
      { label: "Change icon…", fn: async () => { const v = await pickIcon({ current: c.icon || "", title: "Icon of " + c.name, removable: true }); if (v !== null) await cx.setConceptCats(CN.updateCat(list(), id, { icon: v || null })); } },
      { label: "Colour…", fn: () => colourMenu(id, x, y) },
      { label: "Add sub-category…", fn: () => addCat(id) },
      { label: "Move up", fn: () => cx.setConceptCats(CN.nudgeCat(list(), id, -1)) },
      { label: "Move down", fn: () => cx.setConceptCats(CN.nudgeCat(list(), id, 1)) },
      { label: "Move under…", fn: () => { const ch = CN.parentChoices(list(), id); popMenu(x, y, [{ head: "Move “" + c.name + "” under" }, { label: "Top level", fn: () => cx.setConceptCats(CN.updateCat(list(), id, { parent: null })) }, ...ch.map((p) => ({ label: CN.labelOf(list(), p.id), color: `var(--c-${CN.colorOf(list(), p.id)})`, fn: () => cx.setConceptCats(CN.updateCat(list(), id, { parent: p.id })) }))]); } },
      { label: "Delete category…", fn: () => delCat(id) },
    ]);
  };
  const colourMenu = (id, x, y) => popMenu(x, y, [{ head: "Colour" }, ...CN.COLORS.map((k) => ({ label: k[0].toUpperCase() + k.slice(1), color: `var(--c-${k})`, fn: () => cx.setConceptCats(CN.updateCat(list(), id, { color: k })) }))]);
  const addCat = async (parent = null) => {
    const name = await askText(parent ? "New sub-category of " + label(parent) : "New category", "Name"); if (!name) return;
    const r = CN.addCat(list(), { name, parent, icon: parent ? null : ":atom-2:", color: parent ? null : ["blue", "green", "orange", "pink", "purple", "red", "yellow"][list().filter((c) => !c.parent).length % 7] });
    if (!r.id) { cx.toast("Could not add the category (too deep?)"); return; }
    if (parent) { ui.main = CN.pathOf(r.list, parent)[0]; ui.trail = CN.pathOf(r.list, parent).slice(1); ui.pick = null; } else { ui.main = r.id; ui.trail = []; ui.pick = null; }
    await cx.setConceptCats(r.list); save();
  };
  const delCat = async (id) => {
    const l = list(); const c = CN.find(l, id); if (!c) return; const n = CN.counts(all(), l)[id].all; const up = c.parent ? CN.find(l, c.parent).name : "Unsorted";
    if (!(await confirmBox({ title: "Delete “" + c.name + "”?", body: `Its ${n} concept${n === 1 ? "" : "s"} and any sub-categories move up to <b>${esc(up)}</b>. No page is deleted.`, ok: "Delete category", danger: true }))) return;
    const r = CN.removeCat(l, id);
    for (const m of all().filter((p) => p.conceptCat === id)) await setConceptCat(m.id, r.moveTo);
    if (ui.main === id) { ui.main = c.parent ? CN.pathOf(l, c.parent)[0] : "*"; ui.trail = []; ui.pick = null; } else { ui.trail = ui.trail.filter((x) => x !== id); if (ui.pick === id) ui.pick = null; }
    await cx.setConceptCats(r.list); save();
  };

  // ---- navigation
  const catRow = (id, { name, icon, color, n, active, extra = "", menu = true, depth = 0 }) => `<div class="cx-cv-cat${active ? " is-active" : ""}" data-id="${esc(id)}" data-c="${color}" tabindex="0" style="--d:${depth}"><span class="cx-cv-ic" style="--ik:var(--c-${color})">${iconHtml(icon)}</span><span class="cx-cv-name">${esc(name)}</span><span class="cx-cv-n">${n}</span>${menu ? `<button type="button" class="cx-cv-more" data-more="${esc(id)}" title="Rename, icon, colour, add sub-category …">⋯</button>` : ""}${extra}</div>`;
  const drawNav = () => {
    const l = list(); const cn = CN.counts(all(), l); const pins = conceptPins(); const c = cur();
    nav1.innerHTML = `<div class="cx-cv-navhead">Concepts</div>
      ${pins.length ? catRow(PIN, { name: "Pinned", icon: ":pin:", color: "yellow", n: pins.length, active: ui.main === PIN, menu: false }) : ""}
      ${catRow("*", { name: "All concepts", icon: ":books:", color: "gray", n: cn["*"].own, active: ui.main === "*", menu: false })}
      ${CN.childrenOf(l, null).map((k) => catRow(k.id, { name: k.name, icon: CN.iconOf(l, k.id), color: CN.colorOf(l, k.id), n: cn[k.id].all, active: ui.main === k.id })).join("")}
      ${cn[""].own ? catRow("", { name: "Unsorted", icon: ":inbox:", color: "gray", n: cn[""].own, active: ui.main === "", menu: false }) : ""}
      <button type="button" class="cx-cv-add" data-addcat>+ Add category</button>`;
    // column 2: the level you are in
    const lv = level(); const isCat = real(lv); const kids = isCat ? CN.childrenOf(l, lv) : [];
    const here = isCat ? sorted(CN.inTree(all(), l, lv)) : lv === "*" ? sorted(all()) : lv === "" ? sorted(CN.inCategory(all(), l, null)) : lv === PIN ? pins.map((id) => cx.pages.get(id)).filter(Boolean) : [];
    const back = ui.trail.length ? (ui.trail.length > 1 ? label(ui.trail[ui.trail.length - 2]) : label(ui.main)) : "";
    nav2.innerHTML = `${ui.trail.length ? `<button type="button" class="cx-cv-back" data-back>‹ ${esc(back)}</button>` : ""}
      <div class="cx-cv-navhead" data-c="${colorOf(lv)}"><span class="cx-cv-ic" style="--ik:var(--c-${colorOf(lv)})">${iconHtml(isCat ? CN.iconOf(l, lv) : lv === PIN ? ":pin:" : lv === "" ? ":inbox:" : ":books:")}</span>${esc(label(lv))}</div>
      ${isCat ? catRow("@all:" + lv, { name: "Everything in " + label(lv), icon: ":stars:", color: colorOf(lv), n: cn[lv].all, active: !ui.pick && c === lv, menu: false }) : ""}
      ${kids.map((k) => catRow(k.id, { name: k.name, icon: CN.iconOf(l, k.id), color: CN.colorOf(l, k.id), n: cn[k.id].all, active: ui.pick === k.id, extra: CN.childrenOf(l, k.id).length ? `<span class="cx-cv-go">›</span>` : "" })).join("")}
      ${isCat ? `<button type="button" class="cx-cv-add" data-addsub="${esc(lv)}">+ Add sub-category</button>` : ""}
      ${here.length ? `<div class="cx-cv-sep">${isCat ? "All in " + esc(label(lv)) : "Concepts"}</div>${here.map((p) => `<div class="cx-cv-page" draggable="true" data-pid="${esc(p.id)}"><span class="cx-cv-pdot" data-c="${colorOf(CN.catOf(l, p) || lv)}"></span><span class="cx-cv-pname">${esc(p.title || "Untitled")}</span>${CN.catOf(l, p) && CN.catOf(l, p) !== lv ? `<span class="cx-cv-psub">${esc((CN.find(l, CN.catOf(l, p)) || {}).name || "")}</span>` : ""}</div>`).join("")}` : ""}`;
    wireNav();
  };
  const select = (id, fromCol2) => {
    ui.q = ""; ui.hits = null;
    if (!fromCol2) { ui.main = id; ui.trail = []; ui.pick = null; }
    else if (id.startsWith("@all:")) { ui.pick = null; }
    else { const hasKids = CN.childrenOf(list(), id).length > 0; if (hasKids) { ui.trail = [...ui.trail, id]; ui.pick = null; } else ui.pick = id; }
    save(); drawAll();
  };
  const moveConcept = async (pid, cat) => { const m = cx.pages.get(pid); if (!m || m.type !== "concept") return; await setConceptCat(pid, cat); cx.toast(`Moved “${m.title || "Untitled"}” to ${cat ? CN.labelOf(list(), cat) : "Unsorted"}`); };
  function wireNav() {
    const wire = (host, col2) => host.querySelectorAll(".cx-cv-cat").forEach((r) => {
      r.onclick = (e) => { if (e.target.closest("[data-more]")) return; select(r.dataset.id, col2); };
      r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(r.dataset.id, col2); } };
      r.oncontextmenu = (e) => { const id = r.dataset.id; if (CN.find(list(), id)) { e.preventDefault(); catMenu(id, e.clientX, e.clientY); } };
      r.ondragover = (e) => { if ([...e.dataTransfer.types].includes("text/cx-concept") && (CN.find(list(), r.dataset.id) || r.dataset.id === "")) { e.preventDefault(); r.classList.add("is-drop"); } };
      r.ondragleave = () => r.classList.remove("is-drop");
      r.ondrop = (e) => { r.classList.remove("is-drop"); const pid = e.dataTransfer.getData("text/cx-concept"); if (pid) { e.preventDefault(); moveConcept(pid, r.dataset.id || null); } };
    });
    wire(nav1, false); wire(nav2, true);
    root.querySelectorAll("[data-more]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); catMenu(b.dataset.more, r.left, r.bottom + 2); }));
    root.querySelectorAll("[data-addcat]").forEach((b) => (b.onclick = () => addCat(null)));
    root.querySelectorAll("[data-addsub]").forEach((b) => (b.onclick = () => addCat(b.dataset.addsub)));
    const bk = nav2.querySelector("[data-back]"); if (bk) bk.onclick = () => { ui.trail = ui.trail.slice(0, -1); ui.pick = null; ui.q = ""; ui.hits = null; save(); drawAll(); };
    nav2.querySelectorAll(".cx-cv-page").forEach((r) => {
      r.onclick = () => jumpTo(r.dataset.pid);
      r.ondragstart = (e) => { e.dataTransfer.setData("text/cx-concept", r.dataset.pid); e.dataTransfer.effectAllowed = "move"; };
    });
  }
  const jumpTo = (pid) => {
    ui.jump = pid; if (!shown().some((p) => p.id === pid)) { ui.q = ""; ui.hits = null; ui.pick = null; if (!shown().some((p) => p.id === pid)) { ui.main = "*"; ui.trail = []; } save(); drawAll(); }
    const el = body.querySelector(`.cx-cv-item[data-id="${CSS.escape(pid)}"]`); if (el) { ui.folded.delete(pid); el.classList.remove("is-folded"); el.scrollIntoView({ block: "start", behavior: "smooth" }); el.classList.add("is-flash"); setTimeout(() => el.classList.remove("is-flash"), 1400); }
  };

  // ---- header
  const drawHead = () => {
    const c = cur(); const l = list(); const crumbs = real(c) ? CN.pathOf(l, c).map((id) => `<button type="button" class="cx-cv-crumb" data-crumb="${esc(id)}">${esc(label(id))}</button>`).join(" › ") : `<span class="cx-cv-crumb is-plain">${esc(label(c))}</span>`;
    const n = shown().length; const hasSearch = !!ui.hits;
    head.innerHTML = `<div class="cx-cv-row1"><button type="button" class="cx-iconbtn" data-navtoggle title="${ui.nav ? "Hide navigation" : "Show navigation"}">${iconHtml(":menu-2:")}</button><div class="cx-cv-crumbs">${crumbs}</div><span class="cx-spacer"></span>
      <button type="button" class="cx-btn cx-sb-mini" data-foldall title="Fold / unfold all">Fold all</button>
      <button type="button" class="cx-btn cx-sb-mini${ui.editing ? " cx-btn-primary" : ""}" data-edit title="Edit the texts right here">${ui.editing ? "Done editing" : "Edit"}</button>
      <button type="button" class="cx-btn cx-btn-primary cx-sb-mini" data-new>+ New concept</button></div>
      <div class="cx-cv-row2"><input class="cx-input cx-cv-q" type="search" placeholder="Search all concepts (full text) …  Alt+K from anywhere" value="${esc(ui.q)}">${real(c) || c === PIN ? `<label class="cx-cv-only"><input type="checkbox" data-only${ui.only ? " checked" : ""}> only in ${esc(label(c))}</label>` : ""}<span class="cx-dim cx-cv-count">${hasSearch ? `${n} found` : `${n} concept${n === 1 ? "" : "s"}`}</span></div>`;
    root.classList.toggle("is-nav-off", !ui.nav);
    head.querySelector("[data-navtoggle]").onclick = () => { ui.nav = !ui.nav; save(); drawHead(); };
    head.querySelectorAll("[data-crumb]").forEach((b) => (b.onclick = () => { const p = CN.pathOf(l, b.dataset.crumb); ui.main = p[0]; ui.trail = p.slice(1); ui.pick = null; ui.q = ""; ui.hits = null; save(); drawAll(); }));
    head.querySelector("[data-foldall]").onclick = () => { const ids = shown().map((p) => p.id); const every = ids.every((id) => ui.folded.has(id)); ui.folded = every ? new Set() : new Set(ids); drawBody(); };
    head.querySelector("[data-edit]").onclick = () => { ui.editing = !ui.editing; drawHead(); drawBody(); };
    head.querySelector("[data-new]").onclick = newConcept;
    const q = head.querySelector(".cx-cv-q"); q.oninput = () => { clearTimeout(qt); qt = setTimeout(() => runSearch(q.value), 160); }; q.onkeydown = (e) => { if (e.key === "Escape" && q.value) { e.preventDefault(); e.stopPropagation(); q.value = ""; runSearch(""); } };
    const only = head.querySelector("[data-only]"); if (only) only.onchange = () => { ui.only = only.checked; save(); drawBody(); drawHead(); };
  };
  let qt = null, qseq = 0;
  const runSearch = async (text) => {
    ui.q = text.trim(); const my = ++qseq;
    if (!ui.q) { ui.hits = null; drawBody(); countOnly(); return; }
    let hits = []; try { hits = await api.search(ui.q, "concept"); } catch (e) { hits = []; }
    if (my !== qseq || dead) return; ui.hits = hits.map((h) => h.id); ui.snips = new Map(hits.map((h) => [h.id, h.snippet || ""])); drawBody(); countOnly();
  };
  const countOnly = () => { const el = head.querySelector(".cx-cv-count"); if (el) { const n = shown().length; el.textContent = ui.hits ? `${n} found` : `${n} concept${n === 1 ? "" : "s"}`; } };
  const newConcept = async () => {
    const c = cur(); const id = await createConcept({ cat: real(c) ? c : null }); ui.q = ""; ui.hits = null; ui.editing = true; ui.focusNew = id; if (c === PIN || c === "") { ui.main = "*"; ui.trail = []; ui.pick = null; } save(); drawAll();
  };

  // ---- content: every concept of the selection, one after the other
  const docs = new Map(); let eds = [], io = null, dragging = null;
  const killEditors = () => { if (io) io.disconnect(); io = null; for (const e of eds) e.destroy(); eds = []; };
  const itemHtml = (m) => {
    const l = list(); const cat = CN.catOf(l, m); const color = cat ? CN.colorOf(l, cat) : "gray"; const pinned = conceptPins().includes(m.id); const folded = ui.folded.has(m.id);
    const snip = ui.hits && ui.snips && ui.snips.get(m.id) ? `<div class="cx-cv-snip">${esc(ui.snips.get(m.id))}</div>` : "";
    return `<article class="cx-cv-item${folded ? " is-folded" : ""}" data-id="${esc(m.id)}" data-c="${color}">
      <header class="cx-cv-ih" draggable="${ui.editing ? "false" : "true"}"><button type="button" class="cx-cv-fold" data-a="fold" title="Fold / unfold">${folded ? "▸" : "▾"}</button><span class="cx-cv-ic" style="--ik:var(--c-${color})">${iconHtml(cat ? CN.iconOf(l, cat) : ":atom-2:")}</span>
        ${ui.editing ? `<input class="cx-cv-title-in" value="${esc(m.title || "")}" placeholder="Name of the concept" spellcheck="false">` : `<h2 class="cx-cv-title">${esc(m.title || "Untitled")}</h2>`}
        <button type="button" class="cx-cv-chip" data-a="cat" data-c="${color}" title="Go to this category (click) – change it with ⋯ › Move to category">${esc(cat ? CN.labelOf(l, cat) : "Unsorted")}</button><span class="cx-spacer"></span>
        <button type="button" class="cx-iconbtn cx-cv-ib${pinned ? " is-on" : ""}" data-a="pin" title="${pinned ? "Unpin" : "Pin (Alt+K shows pinned concepts first)"}">${iconHtml(":pin:")}</button>
        <button type="button" class="cx-iconbtn cx-cv-ib" data-a="peek" title="Open in the side panel – keeps this view">▤</button>
        <button type="button" class="cx-iconbtn cx-cv-ib" data-a="open" title="Open as a page (Ctrl+click: new tab)">↗</button>
        <button type="button" class="cx-iconbtn cx-cv-ib" data-a="menu" title="More">⋯</button></header>
      ${snip}<div class="cx-cv-text"><div class="cx-cv-ed" data-id="${esc(m.id)}"></div></div></article>`;
  };
  const drawBody = () => {
    killEditors(); const items = shown(); const c = cur();
    if (!items.length) {
      body.innerHTML = `<div class="cx-cv-empty">${ui.hits ? `Nothing found for “${esc(ui.q)}”.` : c === PIN ? "Nothing pinned. Use the pin on a concept (or in Alt+K) to keep it here for the session." : `No concepts ${real(c) ? "in " + esc(label(c)) + " yet" : "yet"}.`}${ui.hits ? "" : `<div><button type="button" class="cx-btn cx-btn-primary" data-new2>+ New concept${real(c) ? " here" : ""}</button></div>`}</div>`;
      const b = body.querySelector("[data-new2]"); if (b) b.onclick = newConcept; return;
    }
    let lastCat = Symbol(); const parts = [];
    for (const m of items) {
      const cat = CN.catOf(list(), m); if (!ui.hits && (cur() === "*" || real(cur()) && CN.childrenOf(list(), cur()).length) && cat !== lastCat) { lastCat = cat; parts.push(`<div class="cx-cv-band" data-c="${cat ? CN.colorOf(list(), cat) : "gray"}"><span class="cx-cv-ic" style="--ik:var(--c-${cat ? CN.colorOf(list(), cat) : "gray"})">${iconHtml(cat ? CN.iconOf(list(), cat) : ":inbox:")}</span>${esc(cat ? CN.labelOf(list(), cat) : "Unsorted")}</div>`); }
      parts.push(itemHtml(m));
    }
    body.innerHTML = parts.join("");
    wireItems(); mountEditors();
    if (ui.focusNew) { const t = body.querySelector(`.cx-cv-item[data-id="${CSS.escape(ui.focusNew)}"] .cx-cv-title-in`); if (t) { t.scrollIntoView({ block: "center" }); t.focus(); } ui.focusNew = null; }
    else if (ui.jump) { const j = ui.jump; ui.jump = null; const el = body.querySelector(`.cx-cv-item[data-id="${CSS.escape(j)}"]`); if (el) el.scrollIntoView({ block: "start" }); }
  };
  const mount = async (host) => {
    if (host._mounted) return; host._mounted = true; const id = host.dataset.id; let pg = docs.get(id);
    if (!pg) { try { pg = await api.page(id); } catch (e) { host.innerHTML = `<div class="cx-dim">Could not load this concept.</div>`; return; } docs.set(id, pg); }
    if (dead) return;
    let timer = null, pending = null; const flush = () => { clearTimeout(timer); timer = null; if (!pending) return; const d = pending; pending = null; docs.set(id, { ...(docs.get(id) || {}), doc: d }); editPage(id, (p) => { p.doc = d; }).catch(() => { pending = pending || d; }); };
    const mini = mountMiniEditor(host, { doc: pg.doc && pg.doc.content ? pg.doc : null, editable: ui.editing, placeholder: "Write how it works … (Type '/' for commands)", blockTools: true, nested: 1, ownerId: id, chain: [id], onUpdate: ui.editing ? (doc) => { pending = doc; clearTimeout(timer); timer = setTimeout(flush, 700); } : null });
    if (!ui.editing) { const pm = host.querySelector(".ProseMirror"); if (pm) pm.setAttribute("contenteditable", "false"); }
    mini.destroy = ((d) => () => { flush(); d(); })(mini.destroy); eds.push(mini);
  };
  const mountEditors = () => {
    const hosts = [...body.querySelectorAll(".cx-cv-ed")];
    if (typeof IntersectionObserver === "undefined") return hosts.forEach(mount);
    io = new IntersectionObserver((en) => en.forEach((e) => { if (e.isIntersecting) { mount(e.target); io.unobserve(e.target); } }), { root: null, rootMargin: "600px" }); hosts.forEach((h) => io.observe(h));
  };
  const wireItems = () => {
    body.querySelectorAll(".cx-cv-item").forEach((it) => {
      const id = it.dataset.id; const m = () => cx.pages.get(id);
      it.querySelector(".cx-cv-ih").ondragstart = (e) => { e.dataTransfer.setData("text/cx-concept", id); e.dataTransfer.effectAllowed = "move"; };
      const ti = it.querySelector(".cx-cv-title-in"); if (ti) { let tt = null; ti.oninput = () => { clearTimeout(tt); tt = setTimeout(() => editPage(id, (p) => { p.title = ti.value.trim(); }).catch(() => {}), 500); }; ti.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const ed = it.querySelector(".ProseMirror"); if (ed) ed.focus(); } }; }
      it.querySelector(".cx-cv-ih").addEventListener("click", (e) => { if (e.target.closest("[data-a]") && e.target.closest("[data-a]").dataset.a !== "fold") return; if (e.target.closest(".cx-cv-title-in")) return; if (e.target.closest(".cx-cv-chip")) return; ui.folded.has(id) ? ui.folded.delete(id) : ui.folded.add(id); it.classList.toggle("is-folded", ui.folded.has(id)); const f = it.querySelector(".cx-cv-fold"); if (f) f.textContent = ui.folded.has(id) ? "▸" : "▾"; });
      it.querySelectorAll("[data-a]").forEach((b) => (b.onclick = async (e) => {
        const a = b.dataset.a; if (a === "fold") return; e.stopPropagation();
        if (a === "pin") { await toggleConceptPin(id); }
        else if (a === "peek") cx.openPage(id, { peek: true });
        else if (a === "open") cx.openPage(id, { newTab: e.ctrlKey || e.metaKey });
        else if (a === "cat") { const c = CN.catOf(list(), m()); if (c) { const p = CN.pathOf(list(), c); ui.main = p[0]; ui.trail = p.slice(1); ui.pick = null; ui.q = ""; ui.hits = null; save(); drawAll(); } }
        else if (a === "menu") { const r = b.getBoundingClientRect(); popMenu(r.left, r.bottom + 2, [{ label: "Move to category…", fn: async () => { const c = await chooseCategory(r.left, r.bottom + 2, { current: CN.catOf(list(), m()) }); if (c !== undefined) await setConceptCat(id, c); } }, { label: "Open in the side panel", fn: () => cx.openPage(id, { peek: true }) }, { label: "Open in a new tab", fn: () => cx.openPage(id, { newTab: true }) }, { label: "Delete concept…", fn: () => cx.deletePages([id]) }]); }
      }));
    });
  };

  const drawAll = () => { if (dead) return; drawHead(); drawNav(); drawBody(); };
  // keep the view in step with changes made elsewhere (new / renamed / moved concepts, category edits, pins); never while the user types in a concept here
  let sig = ""; const signature = () => JSON.stringify([all().map((m) => [m.id, m.title, m.conceptCat || "", m.order]), cx.settings.conceptCats || 0, cx.settings.conceptPins || 0]);
  let refreshT = null; const stop = cx.on((what) => {
    if (dead || (what !== "pages" && what !== "conceptcats")) return; clearTimeout(refreshT);
    refreshT = setTimeout(() => { if (dead) return; const s = signature(); if (s === sig) return; sig = s; const ae = document.activeElement; const typing = root.contains(ae) && ae.closest && (ae.closest(".ProseMirror") || ae.matches(".cx-cv-title-in, .cx-cv-q")); if (!cur() || (!real(cur()) && cur() !== "*" && cur() !== "" && cur() !== PIN)) { ui.main = "*"; ui.trail = []; ui.pick = null; } if (typing) drawNav(); else drawAll(); }, 120);
  });
  cx.conceptsFocusSearch = () => { const q = head.querySelector(".cx-cv-q"); if (q) { q.focus(); q.select(); } };
  if (!real(ui.main) && ui.main !== "*" && ui.main !== "" && ui.main !== PIN) { ui.main = "*"; ui.trail = []; ui.pick = null; }
  sig = signature(); drawAll();
  return () => { dead = true; stop(); clearTimeout(refreshT); clearTimeout(qt); killEditors(); if (cx.conceptsFocusSearch) cx.conceptsFocusSearch = null; };
}
