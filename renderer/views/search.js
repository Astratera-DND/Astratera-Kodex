/**
 * Ring of scopes: This page -> this page's type -> everything -> (back to this page). "Timeline events" is a chip you click, not part of the Ctrl+K ring.
 * Ctrl+K opens at the type scope (or everything on generic pages) and every further press moves on; Ctrl+F opens at "This page".
 * "Everything" also finds timeline events (title and text); the scope "Timeline events" searches only those.
 * Scope 0 jumps to sections of the open page (and opens the toggles around the hit).
 */
import { cx, api, esc, fold, TYPES, ENCOUNTER_TYPES } from "../cx.js";
import * as TL from "../../src/timeline.js";
import { openEventEditor } from "./timeline.js";
import * as CN from "../../src/concepts.js";
import * as LORE from "../../src/lore.js";
import { loreItems, loreLabel } from "./lore.js";
import { openSettings } from "./settings.js";

/** Concepts: pinned ones first, then every concept (no text: by category; with text: full-text hits). Each row says which category it is in. */
async function conceptHits(q) {
  const list = cx.conceptCats(); const pins = new Set(Array.isArray(cx.settings.conceptPins) ? cx.settings.conceptPins : []);
  const ord = []; const walk = (p) => { for (const c of CN.childrenOf(list, p)) { ord.push(c.id); walk(c.id); } }; walk(null);
  const rank = (m) => { const c = CN.catOf(list, m); const i = c ? ord.indexOf(c) : ord.length; return i < 0 ? ord.length : i; };
  let metas;
  if (q) { let hits = []; try { hits = await api.search(q, "concept"); } catch (e) { hits = []; } metas = hits.map((h) => ({ m: cx.pages.get(h.id), snippet: h.snippet })).filter((x) => x.m); }
  else metas = CN.conceptsOf(cx.pages.values()).sort((a, b) => (pins.has(b.id) ? 1 : 0) - (pins.has(a.id) ? 1 : 0) || rank(a) - rank(b) || CN.sortPages(a, b)).map((m) => ({ m, snippet: "" }));
  return metas.slice(0, 120).map(({ m, snippet }) => { const cat = CN.catOf(list, m); return { title: (pins.has(m.id) ? "★ " : "") + (m.title || "Untitled"), snippet: snippet || "", icon: cat ? CN.iconOf(list, cat) : ":atom-2:", badge: cat ? CN.labelOf(list, cat) : "Unsorted", badgeColor: cat ? CN.colorOf(list, cat) : "gray", id: m.id, concept: true, cat }; });
}

/** Culture lore: every marked entry and every Culture section; with text the full-text hits (title, text, page). Enter opens one in the side panel. */
async function loreHits(q) {
  await cx.refreshLore({ full: true });
  const COL = { folk: "orange", place: "blue", other: "gray" };
  return loreItems().filter((i) => !q || LORE.matches(i, q)).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "entry" ? -1 : 1) || String(a.title).localeCompare(String(b.title))).slice(0, 120)
    .map((i) => ({ lore: true, id: i.id, title: loreLabel(i), snippet: i.kind === "entry" ? (i.pageTitle ? i.pageTitle + " · " : "") + (i.quote || "") : (i.quote || ""), icon: i.kind === "entry" ? "🎎" : "§", badge: LORE.CATEGORY_LABEL[i.cat] || "Other", badgeColor: COL[i.cat] || "gray" }));
}

/** Type overview pages ("NPC", "Location" …) whose name matches – only types that have pages, like the sidebar's list. Concepts open the Concepts viewer. */
function typeHits(q) {
  const f = fold(q).replace(/\s+/g, " ").trim(); if (!f) return []; const alt = f.length > 3 ? f.replace(/s$/, "") : f;
  const have = new Set([...cx.pages.values()].map((p) => p.type));
  return Object.keys(TYPES).filter((k) => have.has(k) && !ENCOUNTER_TYPES.includes(k)).filter((k) => { const l = fold(TYPES[k].label); return l.includes(f) || l.includes(alt); })
    .sort((a, b) => { const A = fold(TYPES[a].label), B = fold(TYPES[b].label); return (A.startsWith(f) ? 0 : 1) - (B.startsWith(f) ? 0 : 1) || A.localeCompare(B); })
    .map((k) => ({ title: TYPES[k].label + (k === "concept" ? "s" : " pages"), snippet: "Overview of all " + TYPES[k].label.toLowerCase() + (k === "concept" ? "s" : " pages"), icon: ":tag:", badge: "Type", badgeColor: TYPES[k].color, id: k === "concept" ? "concepts" : "type:" + k }));
}

/** The pages of the sidebar, so Ctrl+K can go anywhere without the side panel (`id` = the route the sidebar opens; `action` = not a page). `kw` = other words that find it. */
const NAV = [
  { id: "home", title: "Home", icon: "🏠", snippet: "Start page, recent pages, tools", kw: "start dashboard recent tools" },
  { id: "atlas", title: "Atlas", icon: "🪐", snippet: "Places and maps", kw: "map maps places locations world planets systems routes" },
  { id: "timeline", title: "Timeline", icon: ":time-line:", snippet: "Campaign and history timelines, events", kw: "events history milestones campaign chronology playhead" },
  { id: "lore", title: "Culture lore", icon: "📚", snippet: "Everything marked as lore, Culture sections", kw: "culture lore customs" },
  { id: "concepts", title: "Concepts", icon: ":atom-2:", snippet: "Concepts viewer by category", kw: "concept ideas world building" },
  { id: "todo", title: "To-do", icon: "☑️", snippet: "To-do lists, checkboxes in pages", kw: "todo to do tasks lists session prep inbox" },
  { id: "ideas", title: "Ideas", icon: "💡", snippet: "Quick ideas, inbox, tags", kw: "idea inbox capture notes" },
  { id: "names", title: "NPC names", icon: ":user:", snippet: "Name list, suggestions, folk", kw: "names name generator random" },
  { id: "synced", title: "Synced blocks", icon: "🔗", snippet: "Shared blocks used on several pages", kw: "synced shared blocks" },
  { id: "dcchecks", title: "DC checks", icon: ":d20:", snippet: "Library of DC checks", kw: "dc check checks skill difficulty" },
  { id: "encounters:battle", title: "Battle", icon: "⚔", snippet: "Battles and combat runs", kw: "battles combat fight encounters" },
  { id: "encounters:library", title: "Traveling · Library", icon: "🧭", snippet: "Travel encounters library", kw: "traveling travel encounters library" },
  { id: "encounters:collections", title: "Collections", icon: ":route:", snippet: "Encounter collections and routes", kw: "encounter collections routes dice" },
  { id: "trash", title: "Trash", icon: "🗑", snippet: "Deleted pages", kw: "deleted restore bin" },
  { action: "settings", title: "Settings", icon: "⚙", snippet: "Shortcuts, sections, timeline, sync", kw: "preferences options shortcuts hotkeys sections" },
];
/** Sidebar pages whose name (or a related word) matches – every word typed has to occur. */
function navHits(q) {
  const words = fold(q).split(/\s+/).filter(Boolean); if (!words.length) return [];
  const rows = [];
  NAV.forEach((n, order) => {
    const t = fold(n.title), all = t + " " + fold(n.kw || "");
    if (!words.every((w) => all.includes(w))) return;
    rows.push({ n, order, score: t === words.join(" ") ? 0 : t.startsWith(words[0]) ? 1 : words.every((w) => t.includes(w)) ? 2 : 3 });
  });
  rows.sort((a, b) => a.score - b.score || a.order - b.order);
  return rows.map(({ n }) => ({ title: n.title, snippet: n.snippet, icon: n.icon, badge: "Go to", badgeColor: "blue", id: n.id, action: n.action }));
}

let overlay = null;

function outlineOf(editor) {
  const items = [];
  editor.state.doc.descendants((node, pos, parent, index) => {
    if (!node.isTextblock) return;
    const text = node.textContent.trim(); if (!text) return;
    const $p = editor.state.doc.resolve(pos);
    const path = []; let depth = 0;
    for (let d = $p.depth; d > 0; d--) { const a = $p.node(d); if (a.type.name === "toggle" || a.type.name === "listItem" || a.type.name === "taskItem") { depth++; } }
    const isTitle = parent.type.name === "toggle" && index === 0; const role = isTitle ? parent.attrs.role : null;
    const isHeading = node.type.name === "heading";
    items.push({ pos, text, depth, role, kind: isHeading ? "h" + node.attrs.level : isTitle ? (parent.attrs.level ? "h" + parent.attrs.level : "toggle") : "text", isOutline: isHeading || isTitle });
  });
  return items;
}

export function jumpTo(editor, pos) {
  const { state, view } = editor; const $p = state.doc.resolve(pos);
  let tr = state.tr; let changed = false;
  for (let d = $p.depth; d > 0; d--) { const a = $p.node(d); if (a.type.name === "toggle" && !a.attrs.open && !($p.index(d) === 0 && d === $p.depth)) { tr = tr.setNodeMarkup($p.before(d), undefined, { ...a.attrs, open: true }); changed = true; } }
  if (changed) view.dispatch(tr);
  editor.commands.setTextSelection(pos + 1); editor.commands.focus(null, { scrollIntoView: false });
  requestAnimationFrame(() => {
    try {
      const dom = view.nodeDOM(pos); const target = dom && dom.nodeType === 1 ? dom : view.domAtPos(pos + 1).node.parentElement;
      if (target) { target.scrollIntoView({ block: "center", behavior: "smooth" }); target.classList.add("cx-flash"); setTimeout(() => target.classList.remove("cx-flash"), 1600); }
    } catch (e) { /* position vanished */ }
  });
}

/** Open a section (toggle) and bring its title into view. `pos` is the position of the toggle node. */
export function focusSection(editor, pos) {
  const node = editor.state.doc.nodeAt(pos); if (!node || node.type.name !== "toggle") return;
  if (!node.attrs.open) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open: true }));
  jumpTo(editor, pos + 1);
}

/**
 * Deep link target ("?section=history" or "?section=Dialog options"): a section with that role id / role name first,
 * then a heading or toggle with that title.
 */
export function jumpToSection(editor, name) {
  const f = fold(name).replace(/[:\s]+$/, ""); if (!f) return false;
  let role = null; editor.state.doc.descendants((node, pos) => {
    if (role) return false;
    if (node.type.name === "toggle" && node.attrs.role) { const r = cx.role(node.attrs.role); if ([r.id, r.name, ...(r.aliases || []).map((a) => a.replace(/^=/, ""))].some((x) => fold(x) === f)) { role = pos; return false; } }
    return true;
  });
  if (role !== null) { focusSection(editor, role); return true; }
  const hit = outlineOf(editor).find((o) => o.isOutline && fold(o.text).replace(/[:\s]+$/, "") === f) || outlineOf(editor).find((o) => o.isOutline && fold(o.text).includes(f));
  if (hit) jumpTo(editor, hit.pos);
  return !!hit;
}

/** Timeline events matching a query (title + text), best first. Empty query: the events in time order. */
function eventHits(q, limit) {
  const f = fold(q); const terms = f.split(/\s+/).filter(Boolean); const out = [];
  for (const ev of cx.tl.events) {
    const tl = cx.timeline(ev.timeline); if (!tl) continue; const title = fold(ev.title), text = fold(ev.text || "");
    if (!terms.every((t) => title.includes(t) || text.includes(t))) continue;
    const inTitle = terms.every((t) => title.includes(t)); const i = text.indexOf(terms[0] || ""); const raw = String(ev.text || "").replace(/\s+/g, " ");
    out.push({ ev, tl, score: !terms.length ? 3 : title === f ? 0 : inTitle ? 1 : 2, snippet: inTitle || !terms.length ? "" : raw.slice(Math.max(0, i - 40), i + 80) });
  }
  out.sort((a, b) => a.score - b.score || (a.tl.id === b.tl.id ? a.ev.at - b.ev.at : String(a.tl.name).localeCompare(String(b.tl.name))));
  return out.slice(0, limit).map((h) => ({ title: h.ev.title || "Untitled event", snippet: TL.fmtRange(h.tl, h.ev, cx.eventsOf(h.tl.id)) + (h.snippet ? " · " + h.snippet : ""), icon: "🕰", badge: h.tl.name, badgeColor: "purple", eventId: h.ev.id, timelineId: h.tl.id, when: TL.fmtRange(h.tl, h.ev, cx.eventsOf(h.tl.id)) }));
}

/** To-dos matching the words typed (every word must occur); open ones first, then by ★ / priority. listId null = all lists. */
function todoHits(q, listId) {
  const words = fold(q).split(/\s+/).filter(Boolean); const t = cx.todos;
  const plain = (i) => String(i.text || "").replace(/⟦([\w:-]+)⟧/g, (m, id) => { const p = cx.target(id); return "@" + (p ? p.title || "Untitled" : "page"); });
  const where = (i) => { const l = i.list === "inbox" ? null : t.lists.find((x) => x.id === i.list); const g = l && i.group ? l.groups.find((x) => x.id === i.group) : null; return { list: l ? l.name : "Inbox", group: g ? g.name : "" }; };
  const rows = t.items.filter((i) => (!listId || i.list === listId || (i.also || []).some((x) => x.list === listId)) && (i.list === "inbox" || t.lists.some((l) => l.id === i.list)) && (i.type !== "head") && (!words.length || words.every((w) => fold(plain(i) + " " + where(i).list + " " + where(i).group).includes(w))));
  rows.sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.now ? 1 : 0) - (a.now ? 1 : 0) || (b.prio || 0) - (a.prio || 0) || a.order - b.order);
  return rows.slice(0, 80).map((i) => { const w = where(i); const first = plain(i).split("\n")[0]; return { title: (i.done ? "✓ " : "") + (first.length > 110 ? first.slice(0, 110) + "…" : first), snippet: (listId ? "" : w.list) + (w.group ? (listId ? "" : " › ") + w.group : ""), icon: i.done ? "☑️" : i.now ? "★" : "☐", badge: i.type === "decision" ? "decision" : (i.prio > 0 ? "▲".repeat(i.prio) : i.prio < 0 ? "▼".repeat(-i.prio) : ""), badgeColor: i.prio > 0 ? "orange" : "gray", todoId: i.id }; });
}

/** @param ctx { editor, page, todo } of the currently open page (all optional) */
export function openSearch(ctx, start = "wide") {
  if (overlay) { if (start === "events") overlay.altE(); else if (start === "page" && !ctx.timeline) overlay.goto("page"); else if (start === "concepts") overlay.altK(); else overlay.cycle(); return; } // Alt+K again: concepts <-> culture lore; Alt+E again: timeline events <-> everything
  const td = ctx.todo || null; // in the To-do view Ctrl+F searches the to-dos: first "this list", pressed again "all to-dos"
  const meta = ctx.pageId ? cx.pages.get(ctx.pageId) : null;
  const scopes = []; const onTl = !!ctx.timeline; // on the Timeline page the search starts at its events (Ctrl+K and Ctrl+F); pressing again toggles to everything
  if (onTl) scopes.push({ id: "events", label: "Timeline events" });
  if (td) { if (td.listName) scopes.push({ id: "tlist", label: "This list · " + td.listName }); scopes.push({ id: "tall", label: "All to-dos" }); }
  else if (ctx.editor) scopes.push({ id: "page", label: "This page" });
  if (meta && meta.type && meta.type !== "page") scopes.push({ id: "type", label: (TYPES[meta.type] || { label: meta.type }).label + " pages", type: meta.type });
  scopes.push({ id: "all", label: "Everything" });
  scopes.push({ id: "concepts", label: "Concepts" });
  scopes.push({ id: "lore", label: "Culture lore" });
  if (!onTl) scopes.push({ id: "events", label: "Timeline events" });
  const own = (x) => x.id === "page" || x.id === "tlist" || x.id === "tall"; // scopes of Ctrl+F; Ctrl+K starts at the wide ones
  let si = start === "events" || (onTl && (start === "page" || start === "wide")) ? scopes.findIndex((x) => x.id === "events") : start === "page" ? 0 : start === "concepts" || start === "lore" ? scopes.findIndex((x) => x.id === start) : scopes.findIndex((x) => !own(x)), items = [], idx = 0, seq = 0; if (si < 0) si = 0;

  const wrap = document.createElement("div"); wrap.className = "cx-search-wrap";
  wrap.innerHTML = `<div class="cx-search"><div class="cx-search-top"><input class="cx-search-input" placeholder="Search…" autocomplete="off"/></div><div class="cx-search-scopes"></div><div class="cx-search-list"></div><div class="cx-search-foot">Ctrl+K again: next scope · Alt+K: concepts, again: lore · Ctrl+F: this page · ↑↓ select · Enter open (concepts, lore: side panel) · Ctrl+Enter new tab · Esc close</div></div>`;
  document.body.appendChild(wrap);
  const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-search-list"), scopeBar = wrap.querySelector(".cx-search-scopes");

  const drawScopes = () => { scopeBar.innerHTML = scopes.map((s, i) => `<button type="button" class="cx-chip${i === si ? " is-on" : ""}" data-i="${i}">${esc(s.label)}</button>`).join(""); scopeBar.querySelectorAll("button").forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); si = Number(b.dataset.i); run(); input.focus(); })); };
  const draw = () => {
    if (!items.length) { list.innerHTML = `<div class="cx-search-empty">${input.value ? "Nothing found" : "Start typing…"}</div>`; return; }
    list.innerHTML = items.map((it, i) => `<div class="cx-search-item${i === idx ? " is-active" : ""}" data-i="${i}" style="padding-left:${12 + (it.depth || 0) * 14}px"><span class="cx-search-ico">${it.icon || ""}</span><span class="cx-search-main"><span class="cx-search-title">${esc(it.title)}</span>${it.snippet ? `<span class="cx-search-snip">${esc(it.snippet)}</span>` : ""}</span>${it.badge ? `<span class="cx-tag cx-tag-${it.badgeColor || "gray"}">${esc(it.badge)}</span>` : ""}</div>`).join("");
    list.querySelectorAll(".cx-search-item").forEach((n) => { n.onmousedown = (e) => { e.preventDefault(); pick(Number(n.dataset.i), e.ctrlKey || e.metaKey || e.button === 1); }; n.onmousemove = () => { idx = Number(n.dataset.i); list.querySelectorAll(".cx-search-item").forEach((x, j) => x.classList.toggle("is-active", j === idx)); }; });
    const a = list.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" });
  };
  const run = async () => {
    drawScopes(); const my = ++seq; const s = scopes[si]; const q = input.value.trim(); idx = 0;
    if (s.id === "tlist" || s.id === "tall") {
      items = todoHits(q, s.id === "tlist" ? td.listId : null);
    } else if (s.id === "page") {
      const out = outlineOf(ctx.editor); const f = fold(q);
      items = (q ? out.filter((o) => fold(o.text).includes(f)) : out.filter((o) => o.isOutline)).slice(0, 80).map((o) => ({ title: o.text.length > 90 ? o.text.slice(0, 90) + "…" : o.text, depth: q ? 0 : o.depth, icon: o.role ? `<span style="--ik:var(--c-${cx.role(o.role).color || "gray"})">${cx.role(o.role).icon}</span>` : o.kind === "text" ? "¶" : o.kind === "toggle" ? "▸" : o.kind.toUpperCase(), pos: o.pos }));
    } else if (s.id === "events") {
      items = eventHits(q, 60);
    } else if (s.id === "concepts") {
      items = await conceptHits(q); if (my !== seq) return;
    } else if (s.id === "lore") {
      items = await loreHits(q); if (my !== seq) return;
    } else {
      let hits;
      if (q) { try { hits = await api.search(q, s.type); } catch (e) { hits = []; } }
      else hits = [...cx.pages.values()].filter((p) => !s.type || p.type === s.type).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 15);
      if (my !== seq) return;
      items = hits.map((h) => { const t = TYPES[h.type] || TYPES.page; return { title: h.title || "Untitled", snippet: h.snippet, icon: h.icon || "📄", badge: t.label, badgeColor: t.color, id: h.id }; });
      if (q && (s.id === "all" || s.id === "type")) { const ty = typeHits(q); const seen = new Set(ty.map((x) => x.id)); items.unshift(...ty, ...navHits(q).filter((x) => !x.id || !seen.has(x.id))); }
      if (q && s.id === "all") items.push(...eventHits(q, 8));
    }
    draw();
  };
  const close = () => { wrap.remove(); overlay = null; if (ctx.editor && !ctx.editor.isDestroyed) ctx.editor.commands.focus(); };
  const pick = (i, newTab, shift) => {
    const it = items[i]; if (!it) return; if (!it.todoId) close();
    if (it.lore) { if (shift) cx.openPage("lore:" + it.id, { newTab }); else if (newTab) cx.openPage("lore:" + it.id, { newTab: true }); else cx.openPage("lore:" + it.id, { peek: true }); return; } // lore opens in the side panel, like a concept (Shift: the Lore page, Ctrl: new tab)
    if (it.concept) { if (shift) cx.openPage("concepts:" + (it.cat || ""), { newTab }); else if (newTab) cx.openPage(it.id, { newTab: true }); else cx.openPage(it.id, { peek: true }); return; } // a concept opens in the side panel: the page you are on stays where it is
    if (it.todoId) { close(); cx.revealTodo(it.todoId); return; }
    if (it.action === "settings") { openSettings(); return; }
    if (it.eventId) { cx.openPage("timeline:" + it.timelineId, { newTab }); setTimeout(() => openEventEditor({ id: it.eventId }), 250); }
    else if (it.id) cx.openPage(it.id, { newTab }); else if (ctx.editor) jumpTo(ctx.editor, it.pos);
  };
  input.addEventListener("input", run);
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  wrap.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    else if (e.key === "Enter") { e.preventDefault(); pick(idx, e.ctrlKey || e.metaKey, e.shiftKey); }
    else if (e.key === "Tab") { e.preventDefault(); overlay.cycle(e.shiftKey ? -1 : 1); }
  });
  overlay = { altE: () => { si = scopes.findIndex((x) => x.id === (scopes[si].id === "events" ? "all" : "events")); run(); input.focus(); }, altK: () => { si = scopes.findIndex((x) => x.id === (scopes[si].id === "concepts" ? "lore" : "concepts")); run(); input.focus(); }, cycle: (d = 1) => { const side = (x) => x.id === "events" || x.id === "concepts" || x.id === "lore"; const ring = onTl ? scopes.filter((x) => x.id === "events" || x.id === "all") : scopes.filter((x) => !side(x)); const cur = (onTl ? !ring.includes(scopes[si]) : side(scopes[si])) ? ring.length - 1 : ring.findIndex((x) => x.id === scopes[si].id); si = scopes.indexOf(ring[(cur + d + ring.length) % ring.length]); run(); input.focus(); }, goto: (id) => { if (td && id === "page") { const cur = scopes[si].id; const nx = scopes.findIndex((x) => x.id === (cur === "tlist" ? "tall" : td.listName ? "tlist" : "tall")); si = nx >= 0 ? nx : 0; } else { const i = scopes.findIndex((x) => x.id === id); si = i >= 0 ? i : 0; } run(); input.focus(); } };
  run(); input.focus();
}
