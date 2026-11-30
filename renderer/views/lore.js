/**
 * Culture lore in the app:
 *  - markCultureLore / openLoreEditor: the small dialog behind "Mark as Culture Lore…" (title + text) and the edit dialog of an entry
 *  - renderLoreView:                   the "Lore" page – every marked entry and every Culture section, searchable, grouped by folk / place / other or by page
 *  - pickLore:                         the picker behind "Culture reference" (Alt+A / slash menu)
 *  - attachLoreHover:                  the hover preview used by culture references (full text of the lore)
 * Data and maths: src/lore.js (shared with the store). The state lives in cx.lore (loaded on demand, no polling).
 */
import * as LORE from "../../src/lore.js";
import * as XL from "../../src/xlink.js";
import { pageIconHtml, cx, esc, confirmBox, TYPES } from "../cx.js";
import { mountMiniEditor } from "./idea-editor.js";
import { selectedBlocks, markBlocks } from "../editor/xlink.js";

const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const firstLine = (t) => String(t || "").split("\n").map((x) => x.trim()).find(Boolean) || "";
const paras = (t) => String(t || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);

/** Everything the Lore page lists, in one shape: { id, kind: "entry"|"section", title, text, page, pageTitle, pageType, cat, quote }. */
export function loreItems() {
  const mk = (kind, e) => {
    const m = e.page ? cx.pages.get(e.page) : null;
    return { id: e.id, kind, title: e.title, text: e.text, page: e.page, pageTitle: m ? m.title || "Untitled" : "", pageType: m ? m.type : "", cat: LORE.categoryOf(m ? m.type : ""), quote: kind === "entry" ? e.quote || firstLine(e.text) : firstLine(e.text), missing: !!e.page && !m, doc: e.doc || null, linked: kind === "entry" && !!e.link };
  };
  return [...cx.lore.entries.map((e) => mk("entry", e)), ...cx.lore.sections.filter((s) => cx.pages.has(s.page)).map((s) => mk("section", { ...s, title: s.title || "Culture" }))];
}
export const loreItem = (id) => loreItems().find((x) => x.id === id) || null;
/** The label of a section item in lists and links: "Culture · The Aurelians". */
export const loreLabel = (it) => (it.kind === "section" ? `${it.title}${it.pageTitle ? " · " + it.pageTitle : ""}` : it.title);

/** Jump to where the lore is written. */
export async function openInPage(it, opts = {}) {
  if (!it.page) return cx.toast("This lore has no source page");
  if (!cx.pages.has(it.page)) return cx.toast("The page this lore came from no longer exists");
  return cx.openAt ? cx.openAt(it.page, it.quote, opts) : cx.openPage(it.page, opts);
}

// ------------------------------------------------------------------------------------------------- dialogs
/** The document a lore item shows: its formatted text, or its plain text as paragraphs. */
export const loreDocOf = (it) => (it.doc && it.doc.content && it.doc.content.length ? it.doc : LORE.textToDoc(it.text));

/**
 * The title dialog. New entry: pass { blocks (the marked blocks as JSON), text, pageId } – the text is shown as it will look (lists, images …) and can stay linked to the page.
 * Edit: pass { entry } – a linked entry takes its text from the page; an unlinked one has a plain text box.
 * Resolves { entry, keep } / { deleted: true } / null (cancelled).
 */
export function openLoreEditor({ entry = null, blocks = null, text = "", pageId = null, heading = null } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    const pg = entry ? entry.page : pageId; const meta = pg ? cx.pages.get(pg) : null;
    const rich = !entry && !!blocks && blocks.length > 0; const linked = !!(entry && entry.link);
    const guess = entry ? entry.title : firstLine(text).replace(/[.:;,!?]+$/, "").split(/\s+/).slice(0, 5).join(" ");
    wrap.innerHTML = `<form class="cx-modal cx-lore-dlg"><div class="cx-modal-title">${esc(heading || (entry ? "Edit culture lore" : "🎎 Mark as Culture Lore"))}</div>
      ${meta ? `<div class="cx-dim cx-lore-from">From ${pageIconHtml(meta)} ${esc(meta.title || "Untitled")}</div>` : ""}
      <label class="cx-sb-f"><span>Title</span><input class="cx-input" name="title" placeholder="e.g. The burial rite" autocomplete="off" value="${esc(guess)}"></label>
      ${rich || linked ? `<div class="cx-sb-f"><span>Text</span><div class="cx-lore-prev"></div></div>` : `<label class="cx-sb-f"><span>Text${entry && entry.doc ? " (editing here removes the formatting)" : ""}</span><textarea class="cx-input cx-lore-ta" name="text" rows="8"></textarea></label>`}
      ${rich ? `<label class="cx-hist-radio cx-hist-keep"><input type="checkbox" name="keep" checked> Keep linked to the text – editing it on the page updates the lore (the lines get a 🎎 bar)</label>` : ""}
      ${linked ? `<div class="cx-dim cx-lore-from">Linked to the text on the page – edit it there.</div>` : ""}
      <div class="cx-modal-actions">${entry ? `<button type="button" class="cx-btn cx-btn-danger-ghost" data-act="delete">Delete</button>` : ""}<span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">${entry ? "Save" : "Add to Lore"}</button></div></form>`;
    const f = wrap.querySelector("form"); if (f.elements.text) f.elements.text.value = entry ? entry.text : text;
    document.body.appendChild(wrap);
    let mini = null; const prev = wrap.querySelector(".cx-lore-prev");
    if (prev) mini = mountMiniEditor(prev, { doc: rich ? { type: "doc", content: blocks } : loreDocOf(entry), editable: false });
    const done = (v) => { document.removeEventListener("keydown", onKey, true); if (mini) mini.destroy(); wrap.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
    document.addEventListener("keydown", onKey, true);
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    const del = wrap.querySelector("[data-act=delete]");
    if (del) del.onclick = async () => { if (!(await confirmBox({ title: `Delete “${entry.title}”?`, body: "The text stays on its page – only the lore entry (and the links to it) goes away.", ok: "Delete", danger: true }))) return; await cx.removeLore(entry.id); done({ deleted: true }); };
    f.onsubmit = async (e) => {
      e.preventDefault(); const title = f.elements.title.value.trim();
      if (!title) { f.elements.title.focus(); return cx.toast("Give the lore a title"); }
      if (entry) {
        const patch = { title }; if (f.elements.text) { const body = f.elements.text.value.trim(); if (!body) { f.elements.text.focus(); return cx.toast("The text is empty"); } if (body !== entry.text) patch.text = body; }
        return done({ entry: await cx.saveLore(entry.id, patch) });
      }
      if (rich) {
        const keep = !!(f.elements.keep && f.elements.keep.checked) && !!pageId; const id = crypto.randomUUID();
        const saved = await cx.addLore({ id, title, doc: { type: "doc", content: blocks }, page: pageId || null, quote: firstLine(text).slice(0, 120), link: keep, h: keep ? XL.hash(blocks) : "" });
        return done({ entry: saved, keep, id });
      }
      const body = f.elements.text.value.trim(); if (!body) { f.elements.text.focus(); return cx.toast("The text is empty"); }
      done({ entry: await cx.addLore({ title, text: body, page: pageId || null, quote: firstLine(body).slice(0, 120) }) });
    };
    setTimeout(() => { f.elements.title.focus(); f.elements.title.select(); }, 30);
  });
}

/** "Mark as Culture Lore…" on selected text of a Culture section: the lines (blocks) the selection touches become the lore – with their formatting and images – and get a 🎎 bar. */
export async function markCultureLore({ editor, text, pageId }) {
  if (!text.trim() && !editor) return cx.toast("Select some text first");
  const sel = editor ? selectedBlocks(editor) : null;
  if (sel && sel.linked.length) return cx.toast("This text is already linked – click its chip to unlink it first");
  const r = await openLoreEditor({ blocks: sel ? sel.json : null, text, pageId }); if (!r || r.deleted) return null;
  if (r.keep && sel) markBlocks(editor, sel.blocks, XL.keyOf("lore", r.id));
  cx.toast(`Added “${r.entry.title}” to Culture Lore`, { action: { label: "Open", fn: () => cx.openPage("lore:" + r.entry.id) }, ms: 3500 });
  return r.entry;
}

/** Pick one lore (marked entries first, then whole sections). Resolves { id, title } or null. */
export function pickLore({ title = "Culture reference" } = {}) {
  return new Promise(async (resolve) => {
    await cx.refreshLore({ full: true });
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" placeholder="Search culture lore …" /><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let items = [], idx = 0;
    const done = (v) => { wrap.remove(); resolve(v); };
    const all = loreItems();
    const draw = () => {
      items = all.filter((it) => LORE.matches(it, input.value)).slice(0, 80); if (idx >= items.length) idx = Math.max(0, items.length - 1);
      list.innerHTML = items.map((it, i) => `<div class="cx-picker-item${i === idx ? " is-active" : ""}" data-i="${i}">${it.kind === "entry" ? "🎎" : "§"} <span class="cx-picker-title">${esc(it.title)}</span><span class="cx-dim"> ${esc(it.pageTitle)}${it.kind === "section" ? " · whole section" : ""}</span></div>`).join("") || `<div class="cx-search-empty">${all.length ? "Nothing found" : "No culture lore yet – mark text in a Culture section first"}</div>`;
      list.querySelectorAll(".cx-picker-item").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); pick(Number(n.dataset.i)); }));
      const a = list.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" });
    };
    const pick = (i) => { const it = items[i]; if (it) done({ id: it.id, title: loreLabel(it) }); };
    input.addEventListener("input", () => { idx = 0; draw(); });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(idx); }
    });
    document.body.appendChild(wrap); draw(); input.focus();
  });
}

// ------------------------------------------------------------------------------------------------- hover preview
let pop = null, popTimer = null, hideTimer = null;
const hidePop = () => { clearTimeout(popTimer); if (popEd) { popEd.destroy(); popEd = null; } if (pop) { pop.remove(); pop = null; } };
let popEd = null;
function showPop(anchor, id) {
  hidePop(); const it = loreItem(id); pop = document.createElement("div"); pop.className = "cx-lore-pop";
  pop.innerHTML = it ? `<div class="cx-lore-pop-h">${it.kind === "entry" ? "🎎" : "§"} ${esc(it.title)}</div>${it.pageTitle ? `<div class="cx-dim cx-lore-pop-p">${esc(it.pageTitle)}${it.kind === "section" ? " · whole section" : ""}</div>` : ""}<div class="cx-lore-pop-t"></div><div class="cx-dim cx-lore-pop-f">Click to open in the Lore page</div>`
    : `<div class="cx-lore-pop-h">Lore not found</div><div class="cx-dim">It was deleted or has not been synced yet.</div>`;
  document.body.appendChild(pop);
  if (it) popEd = mountMiniEditor(pop.querySelector(".cx-lore-pop-t"), { doc: loreDocOf(it), editable: false });
  const r = anchor.getBoundingClientRect(); const w = pop.offsetWidth, h = pop.offsetHeight;
  let x = Math.min(Math.max(8, r.left), innerWidth - w - 8), y = r.bottom + 6; if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
  pop.style.left = x + "px"; pop.style.top = y + "px";
  pop.onmouseenter = () => clearTimeout(hideTimer); pop.onmouseleave = () => { hideTimer = setTimeout(hidePop, 120); };
}
/** Hover preview for an element that stands for the lore `getId()`. Reloads the lore first when it is older than a few seconds (the text may have changed). */
export function attachLoreHover(dom, getId) {
  dom.addEventListener("mouseenter", () => {
    clearTimeout(hideTimer); clearTimeout(popTimer);
    popTimer = setTimeout(async () => {
      const id = getId(); const stale = Date.now() - cx.lore.at > 8000;
      if (!loreItem(id) || stale) await cx.refreshLore({ full: String(id).startsWith("sec:") || cx.lore.full });
      if (dom.isConnected && dom.matches(":hover")) showPop(dom, id);
    }, 280);
  });
  dom.addEventListener("mouseleave", () => { clearTimeout(popTimer); hideTimer = setTimeout(hidePop, 150); });
  dom.addEventListener("mousedown", hidePop);
}

// ------------------------------------------------------------------------------------------------- side panel (peek)
/** One lore item in the right-hand side panel (Alt+K, Alt+K again → Enter): read-only text, where it comes from, jump buttons. Returns { destroy }. */
export function mountLorePeek(body, id) {
  let dead = false, ed = null;
  const draw = async () => {
    if (!loreItem(id)) await cx.refreshLore({ full: true }); if (dead) return;
    const it = loreItem(id);
    if (!it) { body.innerHTML = `<div class="cx-empty">This lore does not exist (any more).</div>`; return; }
    body.innerHTML = `<div class="cx-lore-peek"><div class="cx-lore-kind">${it.kind === "entry" ? "🎎 Marked lore" : "§ Culture section"}</div><h2>${esc(it.title)}</h2>
      ${it.pageTitle ? `<div class="cx-dim cx-lore-peek-src">${esc(it.pageTitle)}${it.kind === "section" ? " · whole section" : ""}</div>` : ""}
      <div class="cx-lore-peek-t"></div>
      <div class="cx-lore-peek-f">${it.missing || !it.page ? "" : `<button type="button" class="cx-btn" data-a="page" title="Jump to where this is written">Open in page</button>`}</div></div>`;
    if (ed) ed.destroy(); ed = mountMiniEditor(body.querySelector(".cx-lore-peek-t"), { doc: loreDocOf(it), editable: false });
    const b = body.querySelector('[data-a="page"]'); if (b) b.onclick = (e) => openInPage(it, { newTab: e.ctrlKey || e.metaKey });
  };
  const stop = cx.on((what) => { if (what === "lore" && !dead) draw(); });
  draw();
  return { destroy() { dead = true; if (stop) stop(); if (ed) { ed.destroy(); ed = null; } } };
}

// ------------------------------------------------------------------------------------------------- the Lore page
const UI = () => ({ q: "", view: lsGet("cx.lore.view", "cards"), group: lsGet("cx.lore.group", "category"), kind: lsGet("cx.lore.kind", "all"), cat: lsGet("cx.lore.cat", "all") });
/** Page groups are folded unless you opened them: the ids that are open (kept between visits). Folk / place / other headings are open unless folded (`collapsed`). */
const openedGroups = () => { try { return new Set(JSON.parse(lsGet("cx.lore.open", "[]"))); } catch { return new Set(); } };
const collapsed = () => { try { return new Set(JSON.parse(lsGet("cx.lore.collapsed", "[]"))); } catch { return new Set(); } };

export function renderLoreView(box, { focus = null } = {}) {
  let dead = false; const ui = UI(); let hl = focus; const fold = collapsed(); const opn = openedGroups(); const open = new Set(); // fold: folded headings, opn: opened page groups, open: cards shown in full
  const saveFold = () => { lsSet("cx.lore.collapsed", JSON.stringify([...fold])); lsSet("cx.lore.open", JSON.stringify([...opn])); };
  box.innerHTML = `<div class="cx-lore"><div class="cx-lore-head"></div><div class="cx-lore-body"></div></div>`;
  const head = box.querySelector(".cx-lore-head"), body = box.querySelector(".cx-lore-body");

  const draw = () => {
    if (dead) return; const keepQ = head.querySelector("input") ? head.querySelector("input").value : ui.q; ui.q = keepQ;
    const all = loreItems(); const nEntry = all.filter((i) => i.kind === "entry").length, nSec = all.length - nEntry;
    const byCat = (c) => all.filter((i) => (ui.kind === "all" || i.kind === ui.kind) && (c === "all" || i.cat === c) && LORE.matches(i, ui.q));
    const shown = byCat(ui.cat);
    const seg = (key, cur, opts) => `<span class="cx-tlv-modes">${opts.map(([v, l]) => `<button type="button" class="cx-tlv-tab${cur === v ? " is-on" : ""}" data-${key}="${v}">${l}</button>`).join("")}</span>`;
    head.innerHTML = `<h1>📚 Culture lore</h1>
      <div class="cx-lore-bar"><input class="cx-input cx-lore-q" type="search" placeholder="Search lore, pages, text …" value="${esc(ui.q)}">
        ${seg("group", ui.group, [["category", "By folk / place"], ["page", "By page"]])}
        ${seg("kind", ui.kind, [["all", "All"], ["entry", "Marked lore"], ["section", "Whole sections"]])}
        ${seg("view", ui.view, [["cards", "Cards"], ["compact", "Compact"]])}<button type="button" class="cx-btn cx-sb-mini" data-foldall title="Fold / unfold all groups (remembered)">Unfold all</button></div>
      <div class="cx-lore-cats">${[["all", "Everything"], ["folk", LORE.CATEGORY_LABEL.folk], ["place", LORE.CATEGORY_LABEL.place], ["other", LORE.CATEGORY_LABEL.other]].map(([c, l]) => `<button type="button" class="cx-lore-cat${ui.cat === c ? " is-on" : ""}" data-cat="${c}">${esc(l)} <span class="cx-side-n">${byCat(c).length}</span></button>`).join("")}</div>
      <div class="cx-dim cx-lore-sub">${nEntry} marked ${nEntry === 1 ? "entry" : "entries"} · ${nSec} Culture ${nSec === 1 ? "section" : "sections"}. Mark text in a Culture section (right-click) to add lore; link it anywhere with Alt+A → Culture reference.</div>`;
    const q = head.querySelector(".cx-lore-q"); q.oninput = () => { ui.q = q.value; drawBody(); drawCounts(); };
    head.querySelectorAll("[data-group]").forEach((b) => (b.onclick = () => { ui.group = b.dataset.group; lsSet("cx.lore.group", ui.group); draw(); }));
    head.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { ui.kind = b.dataset.kind; lsSet("cx.lore.kind", ui.kind); draw(); }));
    head.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => { ui.cat = b.dataset.cat; lsSet("cx.lore.cat", ui.cat); draw(); }));
    head.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { ui.view = b.dataset.view; lsSet("cx.lore.view", ui.view); draw(); }));
    head.querySelector("[data-foldall]").onclick = () => {
      const keys = visiblePages(); const every = keys.length && keys.every((k) => opn.has("p:" + k));
      if (every) keys.forEach((k) => opn.delete("p:" + k)); else { keys.forEach((k) => opn.add("p:" + k)); if (ui.group !== "page") for (const c of ["folk", "place", "other"]) fold.delete("c:" + c); }
      saveFold(); drawBody();
    };
    drawBody(shown);
  };
  const drawCounts = () => { const all = loreItems(); head.querySelectorAll("[data-cat]").forEach((b) => { const c = b.dataset.cat; b.querySelector(".cx-side-n").textContent = all.filter((i) => (ui.kind === "all" || i.kind === ui.kind) && (c === "all" || i.cat === c) && LORE.matches(i, ui.q)).length; }); };

  const currentShown = () => loreItems().filter((i) => (ui.kind === "all" || i.kind === ui.kind) && (ui.cat === "all" || i.cat === ui.cat) && LORE.matches(i, ui.q));
  const visiblePages = () => [...new Set(currentShown().map((i) => i.page || "none"))];

  // What a card shows. A Culture section lists the passages that were marked out of it as small links (🎎 title) instead of repeating their text –
  // as long as those entries are on screen themselves ("All"); the text of everything else stays.
  const docs = new Map();
  const displayDoc = (it, shownIds) => {
    const full = loreDocOf(it); if (it.kind !== "section" || ui.kind !== "all") return full;
    const out = []; let last = null;
    for (const n of full.content || []) {
      const x = n.attrs && n.attrs.xlink; const id = typeof x === "string" && x.startsWith("lore:") ? x.slice(5) : null;
      if (id && shownIds.has(id)) { if (last !== id) { const e = cx.lore.entries.find((q) => q.id === id); out.push({ type: "paragraph", content: [{ type: "cultureRef", attrs: { id, title: (e && e.title) || "Lore" } }, { type: "text", text: " – marked as its own entry" }] }); last = id; } continue; }
      last = null; out.push(n);
    }
    return out.length ? { type: "doc", content: out } : full;
  };
  const textLen = (n) => (!n ? 0 : n.type === "text" ? (n.text || "").length : (n.content || []).reduce((a, c) => a + textLen(c), 0));
  const firstText = (it) => { const d = docs.get(it.id); const t = (n) => (!n ? "" : n.type === "text" ? n.text || "" : n.type === "cultureRef" ? (n.attrs && n.attrs.title) || "" : (n.content || []).map(t).join(" ")); const line = ((d && d.content) || []).map(t).map((x) => x.replace(/\s+/g, " ").trim()).find(Boolean) || firstLine(it.text); return line; };

  const card = (it) => {
    const d = docs.get(it.id); const isOpen = open.has(it.id);
    if (ui.view === "compact") {
      return `<article class="cx-lore-row${it.kind === "section" ? " is-section" : ""}${hl === it.id ? " is-hl" : ""}${isOpen ? " is-open" : ""}" data-id="${esc(it.id)}">
        <div class="cx-lore-rh" data-a="more"><span class="cx-lore-caret">${isOpen ? "▾" : "▸"}</span><span class="cx-lore-kind" title="${it.kind === "entry" ? "Marked lore" : "Culture section"}">${it.kind === "entry" ? "🎎" : "§"}</span><b class="cx-lore-rt">${esc(it.title)}</b><span class="cx-lore-rs cx-dim">${esc(firstText(it).slice(0, 160))}</span>
          <span class="cx-lore-ra">${it.missing ? `<span class="cx-dim">Source page deleted</span>` : `<button type="button" class="cx-btn cx-sb-mini" data-a="open" title="Jump to where this is written (Ctrl+click: new tab)">Open in page</button>`}${it.kind === "entry" ? `<button type="button" class="cx-btn cx-sb-mini" data-a="edit">Edit</button>` : ""}</span></div>
        ${isOpen ? `<div class="cx-lore-text"><div class="cx-lore-ed" data-id="${esc(it.id)}"></div></div>` : ""}</article>`;
    }
    const long = textLen(d) > 320 || ((d && d.content) || []).length > 4 || (d && d.content && d.content.length > 3);
    return `<article class="cx-lore-card${it.kind === "section" ? " is-section" : ""}${hl === it.id ? " is-hl" : ""}${long && !isOpen ? " is-clamped" : ""}" data-id="${esc(it.id)}">
      <header><span class="cx-lore-kind">${it.kind === "entry" ? "🎎 Marked" : "§ Section"}</span><h3>${esc(it.title)}</h3></header>
      <div class="cx-lore-text"><div class="cx-lore-ed" data-id="${esc(it.id)}"></div></div>
      ${long ? `<button type="button" class="cx-lore-more" data-a="more">${isOpen ? "Show less" : "Show more"}</button>` : ""}
      <footer>${it.missing ? `<span class="cx-dim">Source page deleted</span>` : `<button type="button" class="cx-btn cx-sb-mini" data-a="open" title="Jump to where this is written (Ctrl+click: new tab)">Open in page</button>`}${it.kind === "entry" ? `<button type="button" class="cx-btn cx-sb-mini" data-a="edit">Edit</button>` : ""}${it.linked ? `<span class="cx-dim cx-lore-live" title="The text on the page is the source – editing it there updates this">🔗 live</span>` : ""}</footer></article>`;
  };
  // the text of a card is a small read-only editor (lists, images, formatting), created when the card comes near the screen
  let eds = [], io = null;
  const killEditors = () => { if (io) io.disconnect(); io = null; for (const e of eds) e.destroy(); eds = []; };
  const mountCards = () => {
    killEditors();
    const mount = (host) => { if (host._mounted) return; host._mounted = true; const it = loreItem(host.dataset.id); if (it) eds.push(mountMiniEditor(host, { doc: docs.get(it.id) || loreDocOf(it), editable: false })); };
    const hosts = [...body.querySelectorAll(".cx-lore-ed")];
    if (typeof IntersectionObserver === "undefined") return hosts.forEach(mount);
    io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { mount(en.target); io.unobserve(en.target); } }), { root: null, rootMargin: "400px" }); hosts.forEach((h) => io.observe(h));
  };
  const foldLabel = () => { const b = head.querySelector("[data-foldall]"); if (!b) return; const keys = visiblePages(); b.textContent = keys.length && keys.every((k) => opn.has("p:" + k)) ? "Fold all" : "Unfold all"; };
  const drawBody = (shownIn) => {
    const shown = shownIn || currentShown();
    const shownIds = new Set(shown.filter((i) => i.kind === "entry").map((i) => i.id)); docs.clear(); for (const it of shown) docs.set(it.id, displayDoc(it, shownIds));
    // a search shows every group that has a hit; a link to one lore opens its group
    const searching = !!ui.q.trim();
    if (hl) { const t = loreItem(hl); if (t) { if (t.page) opn.add("p:" + t.page); fold.delete("c:" + t.cat); } }
    const pageGroups = (items) => { const m = new Map(); for (const it of items) { const k = it.page || "none"; if (!m.has(k)) m.set(k, []); m.get(k).push(it); } return [...m.entries()].sort((a, b) => String((a[1][0].pageTitle) || "￿").localeCompare(String(b[1][0].pageTitle) || "￿")); };
    // every page gets a colour of its own (stable: the same page is always the same colour; neighbours never share one), so you see where one area ends and the next begins
    const PAL = ["blue", "green", "purple", "orange", "pink", "yellow"]; let lastC = -1;
    const colorOf = (key) => { let h = 0; for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; let c = h % PAL.length; if (c === lastC) c = (c + 1) % PAL.length; lastC = c; return PAL[c]; };
    const pageBlock = (key, items) => {
      const m = cx.pages.get(key); const id = "p:" + key; const isOpen = searching || opn.has(id);
      const titles = items.map((i) => i.title).join(" · ");
      return `<section class="cx-lore-page${isOpen ? "" : " is-folded"}" data-c="${colorOf(key)}"><h3 class="cx-lore-ph" data-fold="${esc(id)}"><span class="cx-lore-caret">${isOpen ? "▾" : "▸"}</span> ${m ? `${pageIconHtml(m)} <a href="#" data-page="${esc(key)}">${esc(m.title || "Untitled")}</a><span class="cx-tag">${esc((TYPES[m.type] && TYPES[m.type].label) || m.type)}</span>` : "No page"}${isOpen ? "" : `<span class="cx-lore-pv cx-dim">${esc(titles)}</span>`}<span class="cx-dim cx-lore-n">${items.length}</span></h3>${isOpen ? `<div class="${ui.view === "compact" ? "cx-lore-list" : "cx-lore-grid"}">${items.map(card).join("")}</div>` : ""}</section>`;
    };
    let html = ""; lastC = -1;
    if (ui.group === "page") html = pageGroups(shown).map(([k, items]) => pageBlock(k, items)).join("");
    else for (const c of ["folk", "place", "other"]) {
      const items = shown.filter((i) => i.cat === c); if (!items.length) continue; const id = "c:" + c; const isF = fold.has(id) && !searching;
      html += `<section class="cx-lore-cat-sec"><h2 class="cx-lore-ch" data-fold="${id}"><span class="cx-lore-caret">${isF ? "▸" : "▾"}</span> ${esc(LORE.CATEGORY_LABEL[c])}<span class="cx-dim cx-lore-n">${items.length}</span></h2>${isF ? "" : pageGroups(items).map(([k, its]) => pageBlock(k, its)).join("")}</section>`;
    }
    body.innerHTML = html || `<div class="cx-trash-empty"><div class="cx-dim">${loreItems().length ? "Nothing matches." : cx.lore.loaded ? "No culture lore yet. Open a page with a Culture section, select some text and right-click → Mark as Culture Lore." : "Loading…"}</div></div>`;
    body.querySelectorAll("[data-fold]").forEach((h) => (h.onclick = (e) => { if (e.target.closest("a")) return; const id = h.dataset.fold; if (id.startsWith("p:")) { opn.has(id) ? opn.delete(id) : opn.add(id); } else { fold.has(id) ? fold.delete(id) : fold.add(id); } saveFold(); drawBody(); }));
    body.querySelectorAll("[data-page]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); cx.openPage(a.dataset.page, { newTab: e.ctrlKey || e.metaKey }); }));
    body.querySelectorAll(".cx-lore-card, .cx-lore-row").forEach((el) => {
      const it = loreItem(el.dataset.id); if (!it) return;
      const act = (a, fn) => { el.querySelectorAll(`[data-a="${a}"]`).forEach((b) => { b.onclick = (e) => { if (a !== "more") e.stopPropagation(); fn(e); }; }); };
      act("open", (e) => openInPage(it, { newTab: e.ctrlKey || e.metaKey }));
      act("more", () => { open.has(it.id) ? open.delete(it.id) : open.add(it.id); drawBody(); });
      act("edit", async () => { const e = cx.lore.entries.find((x) => x.id === it.id); if (e) await openLoreEditor({ entry: e }); });
    });
    mountCards(); foldLabel();
    const target = hl && body.querySelector(`.cx-lore-card[data-id="${CSS.escape(hl)}"], .cx-lore-row[data-id="${CSS.escape(hl)}"]`);
    if (target) { target.scrollIntoView({ block: "center" }); const keep = hl; setTimeout(() => { if (hl === keep) { hl = null; target.classList.remove("is-hl"); } }, 2200); }
  };

  const off = cx.on((w) => { if (w === "lore" || w === "pages") { drawBody(); drawCounts(); } });
  draw(); cx.refreshLore({ full: true }).then(draw);
  return () => { dead = true; off(); killEditors(); };
}
