/**
 * Page card: another page shown inside this one (an NPC inside a location page). The block only holds { id, title, mode };
 * the text always lives in the real page, so edits made here are edits of that page (like a synced block, but with a name, a type
 * and three fold states): Name (header only) · Summary (the short text, read-only) · Full (the whole page, editable here).
 * The summary / facts logic is in src/pagecard.js.
 */
import { pageIconHtml, cx, api, esc, TYPES, isPlace } from "../cx.js";
import { popMenu } from "./menu.js";
import { mountMiniEditor } from "./idea-editor.js";
import { summaryOf, factsOf, normMode, toggleMode } from "../../src/pagecard.js";

const SAVE_MS = 700;
const MAX_DEPTH = 4; // a card in a card in a card … : the whole place can be written on one page, but not endlessly
const hostId = () => (cx.currentPageId && cx.currentPageId()) || null;
const MODE_LABEL = { name: "Name", summary: "Summary", full: "Full" };

/** Rename / rewrite the real page without touching what the card does not know about (read the page, change one field, save it). */
export async function patchPage(id, patch) {
  const pg = await api.page(id); Object.assign(pg, patch); const meta = await api.savePage(pg); if (meta) cx.upsertMeta(meta); return pg;
}

/** Change fields of the real page in the background: read it fresh, let `fn` edit it, save (a card's own text saves never see stale fields). */
const editQueue = new Map();
export function editPage(id, fn) {
  const run = async () => { const pg = await api.page(id); fn(pg); const meta = await api.savePage(pg); if (meta) cx.upsertMeta(meta); return pg; };
  const next = (editQueue.get(id) || Promise.resolve()).then(run, run); editQueue.set(id, next.catch(() => {})); // one at a time per page: two quick edits must not overwrite each other
  return next;
}

/**
 * dom: the node view element. a: { attrs(), editable(), nested(), depth(), ownerId(), chain(), setAttrs(patch), remove() }.
 * Cards nest: a location card holds the editor of that place, which can hold NPC cards and further location cards (up to MAX_DEPTH);
 * `chain` = the pages above this card, so a card never shows a page that contains it.
 * Returns { update(), destroy() }; `update` is called when the block's attributes change.
 */
export function mountPageCard(dom, a) {
  let mini = null, dead = false, pending = null, timer = null, localMode = null, lastOpen = null, builtFor = null, token = 0;
  dom.innerHTML = `<div class="cx-pc-head"><button type="button" class="cx-pc-fold" data-a="fold" title="Fold / unfold">▸</button><span class="cx-pc-ico"></span><input class="cx-pc-title" spellcheck="false" placeholder="Name"><span class="cx-tag cx-pc-type"></span><span class="cx-dim cx-pc-facts"></span><span class="cx-spacer"></span><span class="cx-pc-modes">${["name", "summary", "full"].map((m) => `<button type="button" data-m="${m}">${MODE_LABEL[m]}</button>`).join("")}</span><button type="button" class="cx-synced-btn" data-a="open" title="Open this page full screen">Open page</button><button type="button" class="cx-synced-btn" data-a="more" title="More">⋯</button></div><div class="cx-pc-body"></div>`;
  const $ = (q) => dom.querySelector(q); const body = $(".cx-pc-body"), title = $(".cx-pc-title");
  const id = () => a.attrs().id; const meta = () => cx.pages.get(id()) || null;
  const mode = () => localMode || normMode(a.attrs().mode);
  const readOnlyNow = () => !a.editable() || document.body.classList.contains("read-mode");
  const above = () => a.chain() || [a.ownerId() || hostId()];
  const self = () => above().includes(id());
  const tooDeep = () => a.depth() >= MAX_DEPTH;

  const saveDoc = async () => {
    clearTimeout(timer); timer = null; if (!pending) return; const d = pending; pending = null;
    try { await patchPage(id(), { doc: d }); cx.emit("pagedoc", { id: id(), doc: d, source: handle }); } catch (e) { pending = pending || d; console.error("page card: save failed", e); }
  };
  const rename = async () => {
    const m = meta(); const t = title.value.trim(); if (!m || t === (m.title || "")) return;
    try { await patchPage(id(), { title: t }); a.setAttrs({ title: t }); } catch (e) { cx.toast("Could not rename the page"); title.value = m.title || ""; }
  };
  const open = async (opts = {}) => { await saveDoc(); cx.openPage(id(), opts); };

  const drawHead = () => {
    const m = meta(); const md = mode();
    dom.dataset.mode = md; dom.classList.toggle("is-missing", !m); dom.dataset.pid = id(); dom.dataset.kind = m && isPlace(m.type) ? "place" : "";
    $(".cx-pc-fold").textContent = md === "name" ? "▸" : "▾";
    dom.querySelectorAll("[data-m]").forEach((b) => b.classList.toggle("is-on", b.dataset.m === md));
    if (!m) { $(".cx-pc-ico").innerHTML = pageIconHtml(null); if (document.activeElement !== title) title.value = a.attrs().title || ""; title.disabled = true; $(".cx-pc-type").hidden = true; $(".cx-pc-facts").textContent = ""; return; }
    const ty = TYPES[m.type] || TYPES.page; $(".cx-pc-ico").innerHTML = pageIconHtml(m); $(".cx-pc-type").hidden = false; $(".cx-pc-type").className = `cx-tag cx-tag-${ty.color} cx-pc-type`; $(".cx-pc-type").textContent = ty.label;
    if (document.activeElement !== title) title.value = m.title || ""; title.disabled = readOnlyNow(); $(".cx-pc-facts").textContent = factsOf(m);
  };

  const destroyMini = () => { if (mini) { mini.destroy(); mini = null; } };
  const drawBody = async (force = false) => {
    const md = mode(); const key = id() + "|" + md; if (!force && key === builtFor) return; builtFor = key; const my = ++token;
    await saveDoc(); destroyMini(); body.innerHTML = ""; body.hidden = md === "name";
    if (md === "name") return;
    if (!meta()) { body.innerHTML = `<div class="cx-pc-note">This page no longer exists.${a.editable() ? ` <button type="button" class="cx-link" data-a="drop">Remove the card</button>` : ""}</div>`; const d = body.querySelector("[data-a=drop]"); if (d) d.onclick = () => a.remove(); return; }
    if (self()) { body.innerHTML = `<div class="cx-pc-note">${id() === (a.ownerId() || hostId()) ? "This card shows the page it is on." : "This card shows a page that contains it."}</div>`; return; }
    if (tooDeep()) { body.innerHTML = `<div class="cx-pc-note">Nested too deep to show here – open the page to see it.</div>`; return; }
    body.innerHTML = `<div class="cx-pc-note">Loading …</div>`;
    let pg; try { pg = await api.page(id()); } catch (e) { pg = null; }
    if (dead || my !== token) return; body.innerHTML = "";
    if (!pg) { body.innerHTML = `<div class="cx-pc-note">Could not load the page.</div>`; return; }
    if (md === "summary") {
      const d = summaryOf(pg.doc);
      if (!d) { body.innerHTML = `<div class="cx-pc-note">No text on this page yet – switch to <b>Full</b> to write it here.</div>`; return; }
      mini = mountMiniEditor(body, { doc: d, editable: false, nested: a.depth() + 1, ownerId: id(), chain: [...above(), id()] }); body.querySelector(".ProseMirror").setAttribute("contenteditable", "false");
    } else {
      mini = mountMiniEditor(body, { doc: pg.doc, editable: !readOnlyNow(), nested: a.depth() + 1, ownerId: id(), chain: [...above(), id()], placeholder: "Write about " + (pg.title || "this page") + " …", onUpdate: (doc) => { pending = doc; clearTimeout(timer); timer = setTimeout(saveDoc, SAVE_MS); } });
    }
  };
  const draw = () => { drawHead(); drawBody(); };

  // ---- header actions
  const setMode = (m) => { if (m === mode()) return; if (mode() !== "name") lastOpen = mode(); if (a.editable()) { localMode = null; a.setAttrs({ mode: m }); } else { localMode = m; draw(); } };
  dom.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
  $('[data-a="fold"]').onclick = () => setMode(toggleMode(mode(), lastOpen));
  $('[data-a="open"]').onclick = (e) => open({ newTab: e.ctrlKey || e.metaKey });
  title.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); title.blur(); } else if (e.key === "Escape") { title.value = (meta() || {}).title || ""; title.blur(); } });
  title.addEventListener("blur", rename);
  $('[data-a="more"]').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect(); const ok = !!meta();
    popMenu(r.left, r.bottom + 4, [{ head: ok ? meta().title || "Untitled" : "Page card" },
      ...(ok ? [{ label: "Open page", fn: () => open() }, { label: "Open in a new tab", fn: () => open({ newTab: true }) }, { label: "Open in side peek", fn: () => open({ peek: true }) }] : []),
      ...(ok && a.editable() ? [{ label: "Rename", fn: () => { title.focus(); title.select(); } }] : []),
      ...(a.editable() ? [{ label: "Remove the card (the page is kept)", fn: () => a.remove() }] : [])]);
  };

  // ---- live: the page changes elsewhere (its own tab, another card) or the title / type changes
  const off = cx.on((w, d) => {
    if (dead) return;
    if (w === "pages") drawHead();
    else if (w === "pagedoc" && d && d.id === id() && d.source !== handle) {
      if (mode() === "full" && mini && !mini.isFocused() && !pending) mini.editor.commands.setContent(d.doc);
      else if (mode() === "summary") drawBody(true);
    }
  });
  const obs = new MutationObserver(() => { if (mini && mode() === "full") mini.editor.setEditable(!readOnlyNow()); drawHead(); });
  obs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  const handle = {
    update() { localMode = null; draw(); },
    destroy() { dead = true; off(); obs.disconnect(); const d = pending; clearTimeout(timer); if (d) { pending = null; patchPage(id(), { doc: d }).then(() => cx.emit("pagedoc", { id: id(), doc: d, source: handle })).catch(() => {}); } destroyMini(); },
  };
  draw(); return handle;
}
