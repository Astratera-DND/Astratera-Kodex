const APP_ICON = (() => { const l = document.querySelector('link[rel="icon"]'); return l ? l.href : ""; })(); // the app icon (same file as the favicon; works in the desktop app and on the website)
/** Astratera Kodex: app shell. Sidebar, tabs (with history), home / type browsers, peek panel, global shortcuts. */
import { startIconizer } from "./icons.js";
import { pageIconHtml, cx, api, esc, askText, confirmBox, TYPES, isPlace, ENCOUNTER_TYPES } from "./cx.js";
import { createEncounter, createBattle, createCollection } from "./views/encounterNew.js";
import { pickPage } from "./views/picker.js";
import { initSync, syncBadge, openSyncDialog } from "./views/sync.js";
import { renderTrashView } from "./views/trash.js";
import { renderSyncedManager } from "./views/synced.js";
import { renderTimelineView, applyKindColors } from "./views/timeline.js";
import { renderLoreView, pickLore, mountLorePeek } from "./views/lore.js";
import { renderConceptsView } from "./views/concepts.js";
import { popMenu } from "./views/menu.js";
import { PageView, viewsOfPage } from "./views/page.js";
import { startLiveEvents } from "./editor/liveInsert.js";
import { renderDatabase } from "./views/database.js";
import { openSearch, jumpToSection, jumpTo } from "./views/search.js";
import { renderAtlas } from "./views/atlas.js";
import { mountCover } from "./views/cover.js";
import { pickRole, insertSection, wrapInSection } from "./views/sections.js";
import { linkBlockHere } from "./editor/blockLinks.js";
import { matches, labelOf } from "./shortcuts.js";
import { openSettings } from "./views/settings.js";
import { openWorkspaceMenu, newWorkspace, saveWorkspaceAs, renameWorkspace, flushAll } from "./views/workspaces.js";
import { renderIdeasView, renderIdeasPanel } from "./views/ideas.js";
import { renderNamesView, openNamePicker, pageFolk } from "./views/names.js";
import { renderClashReport } from "./views/nameClash.js";
import { renderDcChecksView } from "./views/dcChecksView.js";
import { resolveSelection } from "./editor/resolve.js";
import { mountCapture } from "./views/capture.js";
import { mountTodoCapture } from "./views/todoCapture.js";
import { openExportDialog } from "./views/export.js";
import { renderTodoView, renderPageTodos } from "./views/todo.js";
import { openCalendar, reviewDue } from "./views/todoDialogs.js";
import { mountTodoPin } from "./views/todoPin.js";
import * as TD from "../src/todos.js";
import * as LAY from "../src/layouts.js";
import { saveLayout, loadLayout } from "./views/layouts.js";
import { openKuratorReview, startKuratorWatch, importKuratorFile } from "./views/kuratorReview.js";

const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem("codex." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("codex." + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};

// ---------------------------------------------------------------- tabs
// A tab owns a history of "locations": a page id, "home" or "type:<key>".
// A window that got a tab dragged out of another one (?win=2&tab=<location>) starts with just that tab and keeps its own tab list.
const URLQ = new URLSearchParams(location.search); const WIN = (URLQ.get("win") || "").replace(/\W/g, ""); const TABKEY = "tabs" + (WIN ? ".w" + WIN : ""), ACTKEY = "active" + (WIN ? ".w" + WIN : "");
const BOOT = URLQ.get("boot") ? LAY.decodeBoot(URLQ.get("boot")) : null; // a window of a loaded layout: it starts with exactly these tabs (see views/layouts.js)
const OWN = !!(URLQ.get("tab") || URLQ.get("fresh") || BOOT); // a torn-off tab / a new empty window starts clean; a restored window (?win=N only) finds its own tabs again
let tabs = (URLQ.get("tab") ? [{ hist: [URLQ.get("tab")], i: 0 }] : null) || (URLQ.get("fresh") ? [{ hist: ["home"], i: 0 }] : null) || (BOOT && BOOT.tabs) || store.get(TABKEY, null) || [{ hist: ["home"], i: 0 }];
let active = BOOT ? BOOT.active : OWN ? 0 : Math.min(store.get(ACTKEY, 0), tabs.length - 1);
if (OWN || URLQ.has("boot")) { try { const q = new URLSearchParams(location.search); q.delete("tab"); q.delete("fresh"); q.delete("boot"); history.replaceState(null, "", location.pathname + "?" + q.toString() + location.hash); } catch (e) { /* none */ } } // a reload keeps this window's own tabs
let view = null;      // PageView of the active tab (null for home / type views)
let peekView = null; let rightPanel = null; let ideasPanel = null; // rightPanel: "peek" | "ideas" | null
let cleanup = null;   // teardown of the active non-page view (Atlas)
let readMode = store.get("read", false);
const persist = () => { store.set(TABKEY, tabs); store.set(ACTKEY, active); };
if (BOOT) persist(); // a reload (or the next start) finds the layout's tabs again
const loc = (t = tabs[active]) => t.hist[t.i];

function titleOf(l) {
  if (l === "home") return "Home";
  if (l === "ideas") return "Ideas";
  if (l === "names") return "NPC names";
  if (l === "dcchecks") return "DC checks";
  if (l === "todo" || l.startsWith("todo:")) { const t = l.startsWith("todo:") && cx.todos.lists.find((x) => x.id === l.slice(5)); return t ? "To-do · " + t.name : "To-do"; }
  if (l === "trash") return "Trash";
  if (l === "lore" || l.startsWith("lore:")) return "Culture lore";
  if (l === "concepts" || l.startsWith("concepts:")) return "Concepts";
  if (l === "synced") return "Synced blocks";
  if (l === "timeline" || l.startsWith("timeline:")) { const t = l.startsWith("timeline:") && cx.timeline(l.slice(9)); return t ? "Timeline · " + t.name : "Timeline"; }
  if (l === "atlas" || l.startsWith("atlas:")) return l === "atlas" ? "Atlas" : "Atlas · " + (cx.pageTitle(l.slice(6)) || "");
  if (l.startsWith("encounters:")) return ENC_VIEWS[l.slice(11)] ? "Encounters · " + ENC_VIEWS[l.slice(11)].title : "Encounters";
  if (l.startsWith("type:")) return ((TYPES[l.slice(5)] || {}).label || l.slice(5)) + " list";
  return cx.pageTitle(l) || "Untitled";
}
function iconOf(l) { if (l.startsWith("encounters:")) return (ENC_VIEWS[l.slice(11)] || {}).icon || "🧭"; if (l === "home") return "🏠"; if (l === "ideas") return "💡"; if (l === "names") return ":user:"; if (l === "dcchecks") return ":d20:"; if (l === "todo" || l.startsWith("todo:")) return "☑️"; if (l === "lore" || l.startsWith("lore:")) return "📚"; if (l === "concepts" || l.startsWith("concepts:")) return ":atom-2:"; if (l === "trash") return "🗑"; if (l === "synced") return "🔗"; if (l === "timeline" || l.startsWith("timeline:")) return ":time-line:"; if (l === "atlas" || l.startsWith("atlas:")) return "🪐"; if (l.startsWith("type:")) return "▦"; const m = cx.pages.get(l); return (m && m.icon) || "📄"; }

function drawTabs() {
  const box = $("#tabs");
  box.innerHTML = tabs.map((t, i) => `<div class="cx-tab${i === active ? " is-active" : ""}" data-i="${i}" title="${esc(titleOf(loc(t)))}"><span class="cx-tab-ico"${(cx.pages.get(loc(t)) || {}).icon ? " data-emoji" : ""}>${esc(iconOf(loc(t)))}</span><span class="cx-tab-title">${esc(titleOf(loc(t)))}</span><button type="button" class="cx-tab-x" data-x="${i}" title="Close tab (Ctrl+W)">×</button></div>`).join("");
  box.querySelectorAll(".cx-tab").forEach((n) => {
    n.addEventListener("mousedown", (e) => { if (e.button === 1) { e.preventDefault(); closeTab(Number(n.dataset.i)); } });
    n.addEventListener("click", (e) => { if (e.target.closest(".cx-tab-x")) return; switchTab(Number(n.dataset.i)); });
    // drag a tab: onto another tab = reorder; out of the top bar = open it in a window of its own
    n.draggable = true;
    n.addEventListener("dragstart", (e) => { tabDrag = Number(n.dataset.i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("application/x-kodex-tab", String(tabDrag)); e.dataTransfer.setData("text/plain", loc(tabs[tabDrag]) || ""); n.classList.add("is-dragging"); });
    n.addEventListener("dragover", (e) => { if (tabDrag == null) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; const r = n.getBoundingClientRect(); n.classList.toggle("is-drop-b", e.clientX < r.left + r.width / 2); n.classList.toggle("is-drop-a", e.clientX >= r.left + r.width / 2); });
    n.addEventListener("dragleave", () => n.classList.remove("is-drop-b", "is-drop-a"));
    n.addEventListener("drop", (e) => { if (tabDrag == null) return; e.preventDefault(); const r = n.getBoundingClientRect(); const to = Number(n.dataset.i) + (e.clientX >= r.left + r.width / 2 ? 1 : 0); moveTab(tabDrag, to); tabDrag = null; });
    n.addEventListener("dragend", (e) => { const from = tabDrag; tabDrag = null; box.querySelectorAll(".is-dragging,.is-drop-b,.is-drop-a").forEach((x) => x.classList.remove("is-dragging", "is-drop-b", "is-drop-a")); if (from != null && droppedOutside(e)) tearOffTab(from, e.screenX, e.screenY); });
  });
  box.querySelectorAll(".cx-tab-x").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); closeTab(Number(b.dataset.x)); }));
  const a = box.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest", inline: "nearest" });
  document.title = titleOf(loc()) + " – Astratera Kodex";
  const t = tabs[active]; const b = $("#btn-back"), f = $("#btn-fwd"); if (b) b.disabled = t.i <= 0; if (f) f.disabled = t.i >= t.hist.length - 1;
}

async function show() {
  const l = loc();
  if (view) { await view.destroy(); view = null; }
  if (cleanup) { cleanup(); cleanup = null; }
  const content = $("#content"); content.innerHTML = "";
  if (l === "home") renderHome(content);
  else if (l === "ideas") cleanup = renderIdeasView(content);
  else if (l === "names") cleanup = renderNamesView(content);
  else if (l === "dcchecks") cleanup = renderDcChecksView(content);
  else if (l === "todo" || l.startsWith("todo:")) cleanup = renderTodoView(content, { sel: l.startsWith("todo:") ? l.slice(5) : null });
  else if (l === "lore" || l.startsWith("lore:")) cleanup = renderLoreView(content, { focus: l.startsWith("lore:") ? l.slice(5) : null });
  else if (l === "concepts" || l.startsWith("concepts:")) cleanup = renderConceptsView(content, { focus: l.startsWith("concepts:") ? l.slice(9) : null });
  else if (l === "trash") cleanup = renderTrashView(content);
  else if (l === "synced") cleanup = renderSyncedManager(content);
  else if (l === "timeline" || l.startsWith("timeline:")) cleanup = renderTimelineView(content, { timelineId: l.startsWith("timeline:") ? l.slice(9) : null, onSelect: (id) => { // this tab remembers its timeline, so two timeline tabs no longer follow each other
      const t = tabs[active]; if (!t || !(loc(t) === "timeline" || loc(t).startsWith("timeline:")) || loc(t) === "timeline:" + id) return; t.hist[t.i] = "timeline:" + id; persist(); drawTabs(); } });
  else if (l === "atlas" || l.startsWith("atlas:")) { const host = document.createElement("div"); host.className = "cx-atlashost"; content.appendChild(host); cleanup = renderAtlas(host, l.slice(6) || null); }
  else if (l.startsWith("encounters:")) renderEncounterView(content, l.slice(11));
  else if (l.startsWith("type:")) cleanup = renderType(content, l.slice(5));
  else { const host = document.createElement("div"); host.className = "cx-pagehost"; content.appendChild(host); view = new PageView(host, l, { onSearch: () => openSearchNow(), readOnly: readMode }); }
  drawTabs(); drawSidebar(); persist(); drawIdeasBadge(); api.setCurrent((currentTarget() || {}).id || null).catch(() => {});
  if (rightPanel === "ideas") openIdeasPanel();
}

function openPage(id, opts = {}) {
  if (opts.peek) return openPeek(id);
  if (opts.newTab) { tabs.splice(active + 1, 0, { hist: [id], i: 0 }); active = active + 1; }
  else {
    const t = tabs[active];
    if (loc(t) === id) return;
    t.hist = t.hist.slice(0, t.i + 1); t.hist.push(id); t.i = t.hist.length - 1;
  }
  show();
}
cx.openPage = openPage;
function switchTab(i) { if (i === active) return; active = i; show(); }
let tabDrag = null;
/** Move tab `from` so that it ends up at position `to` (0..n, in the list as it is now). */
function moveTab(from, to) {
  if (from == null || from < 0 || from >= tabs.length) return; const t = tabs[from]; const cur = tabs[active]; tabs.splice(from, 1); tabs.splice(to > from ? to - 1 : to, 0, t); active = tabs.indexOf(cur); show();
}
/** After a tab drag: did it end outside the top bar (below it, or outside the window)? Screen coordinates are used, because the drop point of a drag that leaves the window is not reliable otherwise. */
function droppedOutside(e) {
  const bar = $("#topbar"); if (!bar) return false; if (e.screenX === 0 && e.screenY === 0 && e.clientX === 0 && e.clientY === 0) return false; // some platforms report 0,0 for an aborted drag
  const frameTop = window.outerHeight - window.innerHeight - 4; // title bar / menu of the window (borders are small)
  const x = e.screenX - window.screenX, y = e.screenY - window.screenY - Math.max(0, frameTop); const r = bar.getBoundingClientRect();
  return x < 0 || x > window.innerWidth || y < r.top - 6 || y > r.bottom + 10;
}
/** Open a tab in a window of its own (desktop app) and close it here. In a plain browser: a new browser tab at the same place. */
async function tearOffTab(i, x, y) {
  if (tabs.length < 2 || !tabs[i]) return; const l = loc(tabs[i]);
  let ok = false; try { const r = await fetch("/api/window", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ loc: l, x, y }) }); ok = r.ok; } catch (e) { ok = false; }
  if (!ok) { const q = new URLSearchParams(location.search); q.set("tab", l); q.set("win", String(Date.now() % 100000)); window.open(location.pathname + "?" + q.toString(), "_blank"); }
  closeTab(i);
}
function closeTab(i) {
  if (tabs.length === 1) { tabs[0] = { hist: ["home"], i: 0 }; active = 0; return show(); }
  tabs.splice(i, 1); if (active >= tabs.length) active = tabs.length - 1; else if (i < active) active--; show();
}
function newTab(l = "home") { tabs.splice(active + 1, 0, { hist: [l], i: 0 }); active++; show(); }
function back(d) { const t = tabs[active]; const n = t.i + d; if (n < 0 || n >= t.hist.length) return; t.i = n; show(); }

// ---------------------------------------------------------------- home + type browser
function renderHome(box) {
  const counts = {}; for (const p of cx.pages.values()) if (p.kind !== "database") counts[p.type] = (counts[p.type] || 0) + 1;
  const recent = [...cx.pages.values()].filter((p) => p.updatedAt).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 10);
  box.innerHTML = `<div class="cx-home"><h1>${esc(cx.settings.name || "Astratera Kodex")}</h1>
    <div class="cx-home-sub">${cx.pages.size} pages</div>
    <div class="cx-home-tiles">${Object.keys(TYPES).filter((k) => counts[k] && !ENCOUNTER_TYPES.includes(k)).map((k) => `<a href="#" class="cx-tile" data-type="${k}"><span class="cx-tag cx-tag-${TYPES[k].color}">${esc(TYPES[k].label)}</span><span class="cx-tile-n">${counts[k]}</span></a>`).join("")}</div>
    <h2>Recently edited</h2><div class="cx-backlinks-list">${recent.map((p) => `<a href="#" data-id="${p.id}">${pageIconHtml(p)} ${esc(p.title || "Untitled")}<span class="cx-tag cx-tag-${(TYPES[p.type] || TYPES.page).color}">${esc((TYPES[p.type] || TYPES.page).label)}</span></a>`).join("")}</div></div>`;
  const clash = document.createElement("div"); box.querySelector(".cx-home").appendChild(clash); renderClashReport(clash); // names that are easy to mix up
  const tools = document.createElement("div"); tools.className = "cx-home-tools"; tools.innerHTML = `<h2>Tools</h2><div class="cx-tool"><div><b>Detect sections</b><div class="cx-dim">Top-level toggles whose title names a section – “Appearance”, “History”, “Secrets”, “Dialog” … or the German ones (“Visuell”, “Historie”, “Geheim”, …) – become sections with a role, so they can be found, folded and deep-linked. Only adds the role; nothing else changes. A backup snapshot is kept per page.</div></div><button type="button" class="cx-btn" data-tool="detect">Preview…</button></div><div class="cx-tool"><div><b>Convert old stats to stat blocks</b><div class="cx-dim">Stats sections that only hold text (a pasted D&amp;D Beyond block, notes from a book) become real stat blocks. Sections that already have a stat block, and text that does not read like a stat block, are left alone. A backup snapshot is kept per page.</div></div><button type="button" class="cx-btn" data-tool="stats">Preview…</button></div><div class="cx-tool"><div><b>Split an old Concepts page</b><div class="cx-dim">Every top-level toggle of a long “Concepts” page becomes its own concept page (in the Concepts folder) with a suggested category. You can change the category per row first. Your original page is not touched, and running it again skips what was already made.</div></div><button type="button" class="cx-btn" data-tool="splitc">Preview…</button></div><div class="cx-tool"><div><b>Tag by location</b><div class="cx-dim">Gives every place, and every NPC / monster / item located in a place, a tag with the name of its location (the top place of its chain, or its own place). Optional: the type pages can also group by <i>Location (nested)</i> without any tags. A backup snapshot is kept per page.</div></div><button type="button" class="cx-btn" data-tool="tagloc">Preview…</button></div><div class="cx-tool"><div><b>:kurator: Export to Kurator</b><div class="cx-dim">Pick a place: it is sent together with the places inside it and the NPCs located there (sections, stat blocks, pictures). Timeline milestones as checkpoints are optional and off by default.</div></div><button type="button" class="cx-btn" data-tool="export">Choose a place…</button></div><div class="cx-tool"><div><b>:kurator: Import from Kurator</b><div class="cx-dim">Open a package file Kurator wrote. You review every change (Kodex ⇄ Kurator side by side) before anything is written; nothing is deleted. Packages that Kurator pushes while Kodex is open (or drops into your return folder) show up in the sidebar.</div></div><button type="button" class="cx-btn" data-tool="kfile">Choose a file…</button></div><div class="cx-tool"><div><b>:folders: Import from Notion</b><div class="cx-dim">Turn a Notion export (<i>Export › Everything › HTML</i>, unzipped) into a new Kodex campaign: pages, formatting, links, pictures and tags come along. Your current campaign is left untouched – you choose a new, empty folder for the import.</div></div><button type="button" class="cx-btn" data-tool="notion">Choose a folder…</button></div>`;
  box.querySelector(".cx-home").appendChild(tools);
  tools.querySelector("[data-tool=detect]").onclick = () => detectSectionsDialog();
  tools.querySelector("[data-tool=stats]").onclick = () => convertStatsDialog();
  tools.querySelector("[data-tool=tagloc]").onclick = () => tagLocationsDialog();
  tools.querySelector("[data-tool=splitc]").onclick = () => splitConceptsDialog();
  tools.querySelector("[data-tool=kfile]").onclick = () => importKuratorFile();
  tools.querySelector("[data-tool=notion]").onclick = async () => { const r = await fetch("/api/import-notion", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); if (!r.ok) { const j = await r.json().catch(() => ({})); cx.toast(j.error || "The Notion import is part of the desktop app."); } };
  tools.querySelector("[data-tool=export]").onclick = async () => { const id = await pickPage({ title: "Export which place?", filter: (p) => isPlace(p.type) }); if (id) openExportDialog(id); };
  box.querySelectorAll("[data-type]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openPage("type:" + a.dataset.type, { newTab: e.ctrlKey || e.metaKey }); }));
  box.querySelectorAll("[data-id]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openPage(a.dataset.id, { newTab: e.ctrlKey || e.metaKey }); }));
}
/** Bulk "Detect sections": dry run first, then apply. */
async function detectSectionsDialog() {
  const call = (apply) => fetch("/api/tools/detect-sections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apply }) }).then((r) => r.json());
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">Detect sections</div><div class="cx-dim">Looking at all pages…</div></div>`; document.body.appendChild(wrap);
  const close = () => wrap.remove(); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const r = await call(false); const box = wrap.querySelector(".cx-modal");
  if (!r.sections) { box.innerHTML = `<div class="cx-modal-title">Detect sections</div><div class="cx-dim">Nothing to do: no top-level toggle without a role has a title that names one.</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>OK</button></div>`; box.querySelector("[data-x]").onclick = close; return; }
  const chips = Object.entries(r.byRole).sort((a, b) => b[1] - a[1]).map(([id, n]) => { const ro = cx.role(id); return `<span class="cx-chip"><span>${esc(ro.icon)}</span> ${esc(cx.sectionTitle(ro))} <b>${n}</b></span>`; }).join(" ");
  box.innerHTML = `<div class="cx-modal-title">Detect sections</div><div><b>${r.sections}</b> toggles on <b>${r.pages}</b> pages would become sections:</div><div class="cx-taglist">${chips}</div><div class="cx-dim">Not matched (they stay plain toggles): ${r.unmatched.slice(0, 14).map((u) => esc(u.title) + (u.n > 1 ? " ×" + u.n : "")).join(", ")}${r.unmatched.length > 14 ? " …" : ""}.<br>You can add your own roles and aliases in codex.json (“sectionRoles”).</div><div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-apply>Apply</button></div>`;
  box.querySelector("[data-x]").onclick = close;
  box.querySelector("[data-apply]").onclick = async () => { box.querySelector("[data-apply]").disabled = true; const d = await call(true); box.innerHTML = `<div class="cx-modal-title">Done</div><div>${d.sections} sections on ${d.pages} pages. Open pages show them after reopening.</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>OK</button></div>`; box.querySelector("[data-x]").onclick = close; };
}
/** "Split an old Concepts page": pick the page, preview one concept per top-level toggle with its suggested category (changeable), then make them. */
async function splitConceptsDialog() {
  const guess = [...cx.pages.values()].find((p) => p.type !== "concept" && /^(konzepte|concepts)$/i.test(String(p.title || "").trim()));
  const sourceId = guess ? guess.id : await pickPage({ title: "Which page holds the concepts (one toggle each)?" }); if (!sourceId) return;
  const call = (body) => fetch("/api/tools/split-concepts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceId, ...body }) }).then((r) => r.json());
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">Split an old Concepts page</div><div class="cx-dim">Reading the page…</div></div>`; document.body.appendChild(wrap);
  const close = () => wrap.remove(); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const box = wrap.querySelector(".cx-modal"); const r = await call({});
  const todo = (r.items || []).filter((i) => !i.existing);
  if (!r.items || !r.items.length) { box.innerHTML = `<div class="cx-modal-title">Split an old Concepts page</div><div class="cx-dim">Nothing to do: this page has no toggle with text inside.</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>OK</button></div>`; box.querySelector("[data-x]").onclick = close; return; }
  const opts = (sel) => `<option value="">Unsorted</option>${r.cats.filter((c) => !c.parent).map((c) => `<option value="${esc(c.id)}"${c.id === sel ? " selected" : ""}>${esc(c.name)}</option>`).join("")}`;
  box.innerHTML = `<div class="cx-modal-title">Split “${esc(r.source.title || "Untitled")}”</div><div><b>${todo.length}</b> concept${todo.length === 1 ? "" : "s"} can be made${r.items.length > todo.length ? ` (${r.items.length - todo.length} already exist and are skipped)` : ""}. One level only: make sub-categories yourself afterwards and drag concepts into them.</div>
    <div class="cx-conv-list">${r.items.map((i) => `<div class="cx-conv-row" data-i="${i.index}"><input type="checkbox" data-on ${i.existing ? "disabled" : "checked"}> <span class="cx-split-t">${esc(i.title)}</span> <span class="cx-dim">${i.chars} characters</span> ${i.existing ? `<span class="cx-dim">already made</span>` : `<select class="cx-split-cat">${opts(i.cat)}</select>`}</div>`).join("")}</div>
    <div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-apply${todo.length ? "" : " disabled"}>Make the concepts</button></div>`;
  box.querySelector("[data-x]").onclick = close;
  box.querySelector("[data-apply]").onclick = async (e) => {
    e.target.disabled = true; const choices = {};
    box.querySelectorAll(".cx-conv-row").forEach((row) => { const on = row.querySelector("[data-on]"); if (!on || on.disabled) return; const sel = row.querySelector(".cx-split-cat"); choices[row.dataset.i] = on.checked ? { cat: sel ? sel.value : "" } : { skip: true }; });
    const d = await call({ apply: true, choices }); await cx.reloadPages(); drawSidebar();
    box.innerHTML = `<div class="cx-modal-title">Done</div><div>${d.made} concept page${d.made === 1 ? "" : "s"} made in the Concepts folder.</div><div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn cx-btn-primary" data-go>Open Concepts</button></div>`;
    box.querySelector("[data-go]").onclick = () => { close(); openPage("concepts"); };
  };
}
/** Bulk "Convert old stats": dry run first (what becomes a stat block, what cannot be read), then apply. */
async function convertStatsDialog() {
  const call = (apply) => fetch("/api/tools/convert-stats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apply }) }).then((r) => r.json());
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">Convert old stats</div><div class="cx-dim">Looking at all pages…</div></div>`; document.body.appendChild(wrap);
  const close = () => wrap.remove(); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const box = wrap.querySelector(".cx-modal"); const r = await call(false);
  const row = (i) => `<div class="cx-conv-row"><a href="#" data-open="${i.id}">${esc(i.title || "Untitled")}</a> <span class="cx-dim">${i.status === "converted" ? "→ " + esc(i.name || "stat block") + (i.warnings.length ? " · " + esc(i.warnings.join(" · ")) : "") : "could not be read – stays as text"}</span></div>`;
  if (!r.items.length) { box.innerHTML = `<div class="cx-modal-title">Convert old stats</div><div class="cx-dim">Nothing to do: no Stats section holds plain text.</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>OK</button></div>`; box.querySelector("[data-x]").onclick = close; return; }
  const ok = r.items.filter((i) => i.status === "converted"), bad = r.items.filter((i) => i.status === "unreadable");
  box.innerHTML = `<div class="cx-modal-title">Convert old stats</div><div><b>${r.converted}</b> stat block${r.converted === 1 ? "" : "s"} on <b>${r.pages}</b> page${r.pages === 1 ? "" : "s"} can be made.${bad.length ? ` <b>${bad.length}</b> Stats section${bad.length === 1 ? "" : "s"} could not be read (they stay as text – select the text and use Resolve → Stat block, or fix it by hand).` : ""}</div>
    <div class="cx-conv-list">${ok.map(row).join("")}${bad.length ? `<div class="cx-dim" style="margin-top:8px">Not readable</div>` + bad.map(row).join("") : ""}</div>
    <div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>${r.converted ? "Cancel" : "Close"}</button>${r.converted ? `<button type="button" class="cx-btn cx-btn-primary" data-apply>Convert</button>` : ""}</div>`;
  box.querySelector("[data-x]").onclick = close;
  box.querySelectorAll("[data-open]:not(.cx-toggle)").forEach((a) => (a.onclick = (e) => { e.preventDefault(); close(); openPage(a.dataset.open); }));
  const ap = box.querySelector("[data-apply]"); if (ap) ap.onclick = async () => { ap.disabled = true; const d = await call(true); box.innerHTML = `<div class="cx-modal-title">Done</div><div>${d.converted} stat block${d.converted === 1 ? "" : "s"} on ${d.pages} page${d.pages === 1 ? "" : "s"}. Open pages show them after reopening. Each page has a backup snapshot from before.</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>OK</button></div>`; box.querySelector("[data-x]").onclick = close; };
}
/** Bulk "Tag by location": choose the level, preview what gets which tag, then apply. */
async function tagLocationsDialog() {
  const opts = { mode: "root", skipSpace: true };
  const call = (apply) => fetch("/api/tools/tag-locations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apply, ...opts }) }).then((r) => r.json());
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">Tag by location</div><div class="cx-dim">Looking at all pages…</div></div>`; document.body.appendChild(wrap);
  const close = () => wrap.remove(); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const box = wrap.querySelector(".cx-modal");
  const draw = async () => {
    const r = await call(false); const labels = Object.entries(r.labels).sort((a, b) => b[1] - a[1]);
    box.innerHTML = `<div class="cx-modal-title">Tag by location</div>
      <label class="cx-dd-row"><input type="radio" name="m" value="root"${opts.mode === "root" ? " checked" : ""}/> Top place of the chain – Main, Sub and the NPC in Sub all get “Main”</label>
      <label class="cx-dd-row"><input type="radio" name="m" value="own"${opts.mode === "own" ? " checked" : ""}/> Own place – a place gets its own name, an NPC the name of its location</label>
      <label class="cx-dd-row"><input type="checkbox" name="s"${opts.skipSpace ? " checked" : ""}/> Ignore universes &amp; systems (a planet becomes the top place)</label>
      <div style="margin-top:8px">${r.pages ? `<b>${r.pages}</b> page${r.pages === 1 ? "" : "s"} would get a tag:` : "Nothing to do: every page with a location already has its tag."}</div>
      <div class="cx-taglist">${labels.slice(0, 40).map(([l, n]) => `<span class="cx-chip">${esc(l)} <b>${n}</b></span>`).join(" ")}</div>
      <div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>${r.pages ? "Cancel" : "Close"}</button>${r.pages ? `<button type="button" class="cx-btn cx-btn-primary" data-apply>Add tags</button>` : ""}</div>`;
    box.querySelector("[data-x]").onclick = close;
    box.querySelectorAll("input[name=m]").forEach((i) => (i.onchange = () => { opts.mode = i.value; draw(); }));
    box.querySelector("input[name=s]").onchange = (e) => { opts.skipSpace = e.target.checked; draw(); };
    const ap = box.querySelector("[data-apply]"); if (ap) ap.onclick = async () => { ap.disabled = true; const d = await call(true); await cx.reloadPages(); box.innerHTML = `<div class="cx-modal-title">Done</div><div>${d.pages} page${d.pages === 1 ? "" : "s"} tagged.</div><div class="cx-modal-actions"><span class="cx-spacer"></span><button type="button" class="cx-btn cx-btn-primary" data-x>OK</button></div>`; box.querySelector("[data-x]").onclick = close; };
  };
  draw();
}
/** The Encounters category: one view per list. `type` = the pages it lists, `make` = what "New" creates. */
const ENC_VIEWS = {
  battle: { title: "Battle", icon: "⚔", type: "battle", blurb: "Fights you prepare: add creatures from the Monster / NPC pages (or a preset), see XP and difficulty. Battles stay in Kodex – they are not exported to Kurator.", newLabel: "New battle", make: createBattle },
  library: { title: "Traveling · Library", icon: "🧭", type: "encounter", blurb: "Every travelling encounter you have written. Group by tag, search, switch the view. Collections pick encounters from here.", newLabel: "New encounter", make: createEncounter },
  collections: { title: "Traveling · Collections", icon: ":route:", type: "collection", blurb: "A collection is a set of library encounters in index order – for one journey or session. The die follows from the number of encounters.", newLabel: "New collection", make: createCollection },
};
function renderEncounterView(box, which) {
  const v = ENC_VIEWS[which] || ENC_VIEWS.library; const key = ENC_VIEWS[which] ? which : "library";
  const tabs = ["battle", "library", "collections"].map((k) => `<button type="button" class="cx-chip${k === key ? " is-on" : ""}" data-enc="${k}">${ENC_VIEWS[k].icon} ${esc(ENC_VIEWS[k].title.replace("Traveling · ", ""))}${k === "battle" ? "" : ""}</button>`).join("");
  renderType(box, v.type, { title: "Encounters", header: `<div class="cx-enc-tabs">${tabs}<span class="cx-spacer"></span><button type="button" class="cx-btn cx-btn-primary" data-enc-new>＋ ${esc(v.newLabel)}</button></div><div class="cx-dim cx-enc-blurb">${esc(v.blurb)}</div>`, onNew: async () => { const name = await askText(v.newLabel, "Name"); if (!name) return; const id = await v.make(name); cx.openPage(id); }, newLabel: v.newLabel });
  box.querySelectorAll("[data-enc]").forEach((b) => (b.onclick = () => openPage("encounters:" + b.dataset.enc)));
  const nb = box.querySelector("[data-enc-new]"); if (nb) nb.onclick = async () => { const name = await askText(v.newLabel, "Name"); if (!name) return; const id = await v.make(name); cx.openPage(id); };
}
function renderType(box, type, opts = {}) {
  const label = opts.title || (TYPES[type] || { label: type }).label;
  const settings = (cx.settings.typeViews = cx.settings.typeViews || {}); const covers = (cx.settings.typeCovers = cx.settings.typeCovers || {});
  const saved = settings[type] || { view: "gallery", groupBy: "tag", opts: {} };
  const wrap = document.createElement("div");
  const coverHost = document.createElement("div"); wrap.appendChild(coverHost);
  const ownNew = !!opts.onNew; const newLabel = opts.newLabel || "New " + ((TYPES[type] || { label: type }).label || type).toLowerCase();
  const host = document.createElement("div"); host.className = "cx-home cx-typehome"; host.innerHTML = `<div class="cx-type-head"><h1>${esc(label)}</h1>${ownNew ? "" : `<button type="button" class="cx-btn cx-btn-primary" data-type-new>＋ ${esc(newLabel)}</button>`}</div>${opts.header || ""}`;
  if (!ownNew) host.querySelector("[data-type-new]").onclick = () => createInTypeGroup(type);
  let stopTodos = null; if (!ownNew && cx.target("type:" + type)) { const strip = document.createElement("div"); strip.className = "cx-pgtodo"; host.appendChild(strip); stopTodos = renderPageTodos(strip, "type:" + type); } // open to-dos that belong to this whole type
  const body = document.createElement("div"); host.appendChild(body); wrap.appendChild(host); box.appendChild(wrap);
  const persist = saveSettingsSoon;
  mountCover(coverHost, { get: () => covers[type] || null, set: (c) => { if (c) covers[type] = c; else delete covers[type]; persist(); } });
  renderDatabase(body, { databaseId: "", title: "", view: saved.view, groupBy: saved.groupBy, opts: saved.opts, filters: [{ property: "Type", type: "is", condition: type }], onNew: opts.onNew || (() => createInTypeGroup(type)), newLabel: opts.newLabel || newLabel }, (patch) => { settings[type] = patch; persist(); });
  return () => { if (stopTodos) stopTodos(); };
}
let kuratorPending = [];
let settingsTimer = null;
function saveSettingsSoon() { clearTimeout(settingsTimer); settingsTimer = setTimeout(() => { settingsTimer = null; api.saveSettings(cx.settings).catch(() => {}); }, 250); }
// Middle click on a link opens it in a new tab. Every link already knows Ctrl+click = new tab, so the middle click is turned into one
// (a link that handles the middle button itself – sidebar pages, database cards, tabs – has already called preventDefault and is left alone).
const LINKISH = 'a, .cx-mention, [data-open]:not(.cx-toggle), [data-nav], [data-page], [data-openpage], [data-src], a[data-type], [data-full], [data-id].cx-rel';
document.addEventListener("mousedown", (e) => { if (e.button === 1 && e.target.closest && e.target.closest(LINKISH) && !e.target.closest(".cx-tab")) e.preventDefault(); }, true); // no auto-scroll cursor
document.addEventListener("auxclick", (e) => {
  if (e.button !== 1 || e.defaultPrevented) return; const el = e.target.closest && e.target.closest(LINKISH); if (!el || el.closest(".cx-tab, .cx-search-wrap")) return;
  if (el.tagName === "A" && el.getAttribute("href") && !el.getAttribute("href").startsWith("#")) return; // a real web link: the browser / shell decides
  e.preventDefault(); el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true, view: window }));
});
// a change made just before the window closes must not get lost
window.addEventListener("beforeunload", () => { if (settingsTimer) { clearTimeout(settingsTimer); settingsTimer = null; api.saveSettings(cx.settings).catch(() => {}); } });

// ---------------------------------------------------------------- sidebar
const expanded = new Set(store.get("expanded", []));
cx.expandInSidebar = (id) => { if (expanded.has(id)) return; expanded.add(id); store.set("expanded", [...expanded]); drawSidebar(); }; // show the children of a page in the sidebar (a sub page was just made)
let sideFilter = "";
/** Sidebar multi-selection (Ctrl/Cmd-click toggles, Shift-click selects a range) and drag state. */
const sel = new Set(); let selAnchor = null; let dragIds = null; let dragTemp = false; let hoverTimer = null;
const DRAG_MIME = "application/x-kodex-pages";
const sideIds = () => [...document.querySelectorAll("#sidebar .cx-node")].map((n) => n.dataset.id);
const paintSel = () => { document.querySelectorAll("#sidebar .cx-node").forEach((n) => n.classList.toggle("is-selected", sel.has(n.dataset.id))); $("#sidebar").classList.toggle("has-sel", sel.size > 1); };
const clearSel = () => { if (sel.size) { sel.clear(); paintSel(); } };
/** Pages without a selected ancestor (moving or deleting those already takes their sub pages along). */
function topmost(ids) {
  const set = new Set(ids);
  return ids.filter((id) => { let p = cx.pages.get(id), n = 0; while (p && p.parentId && n++ < 200) { if (set.has(p.parentId)) return false; p = cx.pages.get(p.parentId); } return true; });
}
/** The pages themselves and everything below them – no valid place to drop them. */
function withDescendants(ids) {
  const out = new Set(); const walk = (id) => { if (out.has(id)) return; out.add(id); for (const k of cx.children(id)) walk(k.id); };
  ids.forEach(walk); return out;
}
const dropClear = () => { clearTimeout(hoverTimer); hoverTimer = null; document.querySelectorAll("#sidebar .drop-before,#sidebar .drop-after,#sidebar .drop-inside,#sidebar .drop-first,#sidebar .drop-end").forEach((n) => n.classList.remove("drop-before", "drop-after", "drop-inside", "drop-first", "drop-end")); };
/** Where a drop on a row lands: before it, after it, or inside it – or, below an open parent, as its first child. */
function dropSpot(targetId, mode, skip) {
  const t = cx.pages.get(targetId); if (!t) return null;
  if (mode === "inside") return { parentId: targetId, beforeId: null, expand: targetId };
  if (mode === "before") return { parentId: t.parentId || null, beforeId: targetId };
  const kids = cx.children(targetId).filter((k) => !skip.has(k.id));
  if (expanded.has(targetId) && kids.length) return { parentId: targetId, beforeId: kids[0].id, first: true };
  const sibs = cx.children(t.parentId || null); const i = sibs.findIndex((k) => k.id === targetId);
  const next = sibs.slice(i + 1).find((k) => !skip.has(k.id));
  return { parentId: t.parentId || null, beforeId: next ? next.id : null };
}
/** Move pages and refresh; `target` page is opened up so the result is visible. */
async function movePagesTo(ids, parentId, beforeId) {
  ids = topmost(ids); if (!ids.length) return false;
  let r = null; try { r = await api.movePages(ids, parentId, beforeId); } catch { r = null; }
  if (!r || !r.moved) { cx.toast("Can't move the page there"); return false; }
  if (parentId) { expanded.add(parentId); store.set("expanded", [...expanded]); }
  sel.clear(); await cx.reloadPages(); drawSidebar();
  cx.toast(r.moved.length === 1 ? "Moved" : `Moved ${r.moved.length} pages`);
  return true;
}
/** "Move to…" – pick the new parent page (or the top level). */
async function moveToDialog(ids) {
  ids = topmost(ids); const bad = withDescendants(ids);
  const target = await pickPage({ title: ids.length === 1 ? "Move to inside…" : `Move ${ids.length} pages to inside…`, filter: (p) => !bad.has(p.id), allowNone: true, noneLabel: "Top level (no parent)" });
  if (target === null) return;
  await movePagesTo(ids, target || null, null);
}
/** Delete several pages with one confirmation. */
export async function deletePages(ids) {
  ids = topmost(ids); if (ids.length === 1) return deletePage(ids[0]);
  const all = withDescendants(ids); const subs = all.size - ids.length;
  const ok = await confirmBox({ title: `Move ${ids.length} pages to Trash?`, body: (subs ? `• their <b>${subs}</b> sub page${subs === 1 ? "" : "s"} go with them<br><br>` : "") + "You can restore them from the Trash.", ok: "Move to Trash", danger: true });
  if (!ok) return false;
  clearSel(); let n = 0;
  for (const id of ids) if (await deletePage(id, { confirm: false, quiet: true })) n++;
  await cx.reloadPages(); await cx.refreshIdeas(); await show();
  cx.toast(`Moved ${n} page${n === 1 ? "" : "s"} to Trash`, { action: { label: "Undo", fn: async () => { for (const id of ids) await api.restoreTrash(id); await cx.reloadPages(); await cx.refreshIdeas(); drawSidebar(); cx.toast("Restored"); } } });
  return true;
}
function drawSidebar() {
  for (const id of [...sel]) if (!cx.pages.has(id)) sel.delete(id);
  const sb = $("#sidebar"); const cur = loc();
  const counts = {}; for (const p of cx.pages.values()) if (p.kind !== "database") counts[p.type] = (counts[p.type] || 0) + 1;
  const node = (p, depth) => {
    const kids = cx.children(p.id); const open = expanded.has(p.id);
    return `<div class="cx-node${p.id === cur ? " is-active" : ""}${sel.has(p.id) ? " is-selected" : ""}" draggable="true" data-id="${p.id}" style="padding-left:${6 + depth * 14}px"><button type="button" class="cx-caret${kids.length ? "" : " is-empty"}" data-caret="${p.id}">${open ? "▾" : "▸"}</button><span class="cx-node-ico">${pageIconHtml(p)}</span><span class="cx-node-title">${esc(p.title || "Untitled")}</span><button type="button" class="cx-node-add cx-node-more" data-more="${p.id}" title="More (right-click)">⋯</button><button type="button" class="cx-node-add" data-add="${p.id}" title="Add a page inside">+</button></div>${open ? kids.map((k) => node(k, depth + 1)).join("") : ""}`;
  };
  sb.innerHTML = `<div class="cx-side-head"><span class="cx-brand">${APP_ICON ? `<img class="cx-brand-ico" src="${APP_ICON}" alt="" draggable="false">` : ""}Astratera <b>Kodex</b></span><button type="button" class="cx-ws-btn" data-ws title="Workspace – switch, new, save as, rename"><span class="cx-ws-name">${esc(cx.settings.name || "Workspace")}</span> <span class="cx-ws-caret">▾</span></button></div>
    <button type="button" class="cx-side-item" data-nav="search">⌕ Search <kbd>Ctrl K</kbd></button>
    <button type="button" class="cx-side-item${cur === "home" ? " is-active" : ""}" data-nav="home">🏠 Home</button>
    <button type="button" class="cx-side-item${cur === "atlas" || cur.startsWith("atlas:") ? " is-active" : ""}" data-nav="atlas">🪐 Atlas</button>
    <button type="button" class="cx-side-item${cur === "timeline" || cur.startsWith("timeline:") ? " is-active" : ""}" data-nav="timeline">:time-line: Timeline</button>
    <button type="button" class="cx-side-item${cur === "lore" || cur.startsWith("lore:") ? " is-active" : ""}" data-nav="lore">📚 Culture lore</button>
    <button type="button" class="cx-side-item${cur === "concepts" || cur.startsWith("concepts:") ? " is-active" : ""}" data-nav="concepts">:atom-2: Concepts${counts.concept ? `<span class="cx-side-n">${counts.concept}</span>` : ""}</button>
    <button type="button" class="cx-side-item${cur === "todo" || cur.startsWith("todo:") ? " is-active" : ""}" data-nav="todo">☑️ To-do${todoOpen() ? ` <span class="cx-side-n">${todoOpen()}</span>` : ""}</button>
    <button type="button" class="cx-side-item${cur === "ideas" ? " is-active" : ""}" data-nav="ideas">💡 Ideas${cx.openIdeaCount() ? ` <span class="cx-side-n">${cx.openIdeaCount()}</span>` : ""}</button>
    <button type="button" class="cx-side-item${cur === "names" ? " is-active" : ""}" data-nav="names">:user: NPC names</button>
    <button type="button" class="cx-side-item${cur === "synced" ? " is-active" : ""}" data-nav="synced">🔗 Synced blocks</button>
    <button type="button" class="cx-side-item${cur === "dcchecks" ? " is-active" : ""}" data-nav="dcchecks">:d20: DC checks</button>
    <div class="cx-side-sec">Encounters</div>
    <button type="button" class="cx-side-item${cur === "encounters:battle" ? " is-active" : ""}" data-nav="encounters:battle">⚔ Battle${counts.battle ? `<span class="cx-side-n">${counts.battle}</span>` : ""}</button>
    <button type="button" class="cx-side-item${cur === "encounters:library" ? " is-active" : ""}" data-nav="encounters:library">🧭 Traveling · Library${counts.encounter ? `<span class="cx-side-n">${counts.encounter}</span>` : ""}</button>
    <button type="button" class="cx-side-item cx-side-sub${cur === "encounters:collections" ? " is-active" : ""}" data-nav="encounters:collections">:route: Collections${counts.collection ? `<span class="cx-side-n">${counts.collection}</span>` : ""}</button>
    <div class="cx-side-sec">Types <button type="button" class="cx-node-add is-visible" data-type-menu="1" title="New page of a type…">+</button></div>
    ${Object.keys(TYPES).filter((k) => counts[k] && !ENCOUNTER_TYPES.includes(k)).map((k) => `<button type="button" class="cx-side-item${cur === "type:" + k ? " is-active" : ""}" data-nav="type:${k}"><span class="cx-dot cx-dot-${TYPES[k].color}"></span>${esc(TYPES[k].label)}<span class="cx-side-n">${counts[k]}</span><span class="cx-side-add" data-type-add="${k}" role="button" title="New ${esc(TYPES[k].label)}">+</span></button>`).join("")}
    <div class="cx-side-sec" data-drop-top="1">Pages <button type="button" class="cx-node-add is-visible" data-add="" title="New page">+</button></div>
    <div class="cx-tree">${cx.children(null).filter((p) => !ENCOUNTER_TYPES.includes(p.type)).map((p) => node(p, 0)).join("")}</div>
    <div class="cx-side-foot">${syncBadge()}<button type="button" class="cx-side-item" data-settings="1">⚙ Settings <kbd>${esc(labelOf("settings"))}</kbd></button><button type="button" class="cx-side-item${cur === "trash" ? " is-active" : ""}" data-nav="trash">🗑 Trash</button>${kuratorPending.length ? `<button type="button" class="cx-side-item cx-kur-pending" data-kurator-review="1" title="Kurator sent a package – review it">⇄ From Kurator <b>${kuratorPending.length}</b></button>` : ""}</div>`;
  sb.querySelectorAll("[data-kurator-review]").forEach((b) => (b.onclick = () => { const p = kuratorPending[0]; if (p) openKuratorReview(p.id); }));
  sb.querySelectorAll("[data-ws]").forEach((b) => (b.onclick = () => { const r = b.getBoundingClientRect(); openWorkspaceMenu(r.left, r.bottom + 4); }));
  sb.querySelectorAll("[data-sync]").forEach((b) => b.addEventListener("click", () => { openSyncDialog(); closeSideIfNarrow(); }));
  sb.querySelectorAll("[data-settings]").forEach((b) => b.addEventListener("click", () => { openSettings(); closeSideIfNarrow(); }));
  sb.querySelectorAll("[data-nav]").forEach((b) => b.addEventListener("click", (e) => { const n = b.dataset.nav; if (n === "search") openSearchNow(); else openPage(n, { newTab: e.ctrlKey || e.metaKey }); closeSideIfNarrow(); }));
  sb.classList.toggle("has-sel", sel.size > 1);
  sb.querySelectorAll(".cx-node").forEach((n) => n.addEventListener("click", (e) => {
    if (e.target.closest("[data-caret],[data-add],[data-more]")) return;
    const id = n.dataset.id;
    if (e.ctrlKey || e.metaKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); selAnchor = id; paintSel(); return; }
    if (e.shiftKey) {
      const ids = sideIds(); const from = ids.indexOf(selAnchor && ids.includes(selAnchor) ? selAnchor : cur); const to = ids.indexOf(id);
      if (from < 0) { sel.add(id); selAnchor = id; } else { sel.clear(); ids.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((i) => sel.add(i)); }
      paintSel(); return;
    }
    clearSel(); selAnchor = id; openPage(id, { newTab: false }); closeSideIfNarrow();
  }));
  sb.querySelectorAll(".cx-node").forEach((n) => n.addEventListener("auxclick", (e) => { if (e.button !== 1 || e.target.closest("[data-caret],[data-add],[data-more]")) return; e.preventDefault(); openPage(n.dataset.id, { newTab: true }); }));
  // drag & drop – reorder, or drop onto the middle of a row to nest (like Notion)
  sb.querySelectorAll(".cx-node").forEach((n) => {
    n.addEventListener("dragstart", (e) => {
      const id = n.dataset.id; dragTemp = !sel.has(id); if (dragTemp) { sel.clear(); sel.add(id); paintSel(); }
      dragIds = topmost(sideIds().filter((i) => sel.has(i)));
      e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData(DRAG_MIME, dragIds.join(",")); e.dataTransfer.setData("text/plain", dragIds.map((i) => (cx.pages.get(i) || {}).title || "").join(", "));
      if (dragIds.length > 1) { const g = document.createElement("div"); g.className = "cx-drag-ghost"; g.textContent = `${dragIds.length} pages`; document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0); }
    });
    n.addEventListener("dragend", () => { dropClear(); if (dragTemp) clearSel(); dragIds = null; dragTemp = false; });
    n.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
      const bad = withDescendants(dragIds || []); const id = n.dataset.id;
      if (bad.has(id)) { dropClear(); return; }
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "move";
      const r = n.getBoundingClientRect(); const y = (e.clientY - r.top) / r.height; const mode = y < 0.28 ? "before" : y > 0.72 ? "after" : "inside";
      const spot = dropSpot(id, mode, bad);
      const cls = spot && spot.first ? "drop-first" : "drop-" + mode;
      if (!n.classList.contains(cls)) { dropClear(); n.classList.add(cls); }
      if (mode === "inside" && cx.children(id).length && !expanded.has(id)) { if (!hoverTimer) hoverTimer = setTimeout(() => { hoverTimer = null; expanded.add(id); store.set("expanded", [...expanded]); drawSidebar(); }, 650); } else { clearTimeout(hoverTimer); hoverTimer = null; }
    });
    n.addEventListener("drop", async (e) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
      e.preventDefault(); e.stopPropagation();
      const ids = (dragIds && dragIds.length ? dragIds : e.dataTransfer.getData(DRAG_MIME).split(",")).filter(Boolean);
      const cls = ["drop-first", "drop-before", "drop-after", "drop-inside"].find((c) => n.classList.contains(c)) || "drop-inside";
      const mode = cls === "drop-first" ? "after" : cls.slice(5); const bad = withDescendants(ids);
      dropClear(); if (dragTemp) clearSel(); dragIds = null; dragTemp = false;
      const spot = bad.has(n.dataset.id) ? null : dropSpot(n.dataset.id, mode, bad); if (!spot) return;
      await movePagesTo(ids, spot.parentId, spot.beforeId);
    });
  });
  // dropping into the empty part of the tree (or on the "Pages" heading) puts the pages at the end of the top level
  const endZones = [sb.querySelector(".cx-tree"), ...sb.querySelectorAll("[data-drop-top]")].filter(Boolean);
  for (const z of endZones) {
    z.addEventListener("dragover", (e) => { if (!e.dataTransfer.types.includes(DRAG_MIME) || e.target.closest(".cx-node")) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; dropClear(); z.classList.add("drop-end"); });
    z.addEventListener("dragleave", (e) => { if (!z.contains(e.relatedTarget)) z.classList.remove("drop-end"); });
    z.addEventListener("drop", async (e) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME) || e.target.closest(".cx-node")) return;
      e.preventDefault(); const ids = (dragIds && dragIds.length ? dragIds : e.dataTransfer.getData(DRAG_MIME).split(",")).filter(Boolean);
      dropClear(); if (dragTemp) clearSel(); dragIds = null; dragTemp = false; await movePagesTo(ids, null, null);
    });
  }
  sb.querySelectorAll("[data-caret]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const id = b.dataset.caret; if (expanded.has(id)) expanded.delete(id); else expanded.add(id); store.set("expanded", [...expanded]); drawSidebar(); }));
  sb.querySelectorAll(".cx-node").forEach((n) => n.addEventListener("contextmenu", (e) => {
    e.preventDefault(); const id = n.dataset.id;
    if (sel.size > 1 && sel.has(id)) multiMenu(e.clientX, e.clientY); else { clearSel(); pageMenu(id, e.clientX, e.clientY); }
  }));
  sb.querySelectorAll("[data-more]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); pageMenu(b.dataset.more, r.left, r.bottom + 2); }));
  sb.querySelectorAll("[data-type-add]").forEach((b) => b.addEventListener("click", async (e) => { e.stopPropagation(); closeSideIfNarrow(); await createInTypeGroup(b.dataset.typeAdd); }));
  sb.querySelectorAll("[data-type-menu]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); popMenu(r.left, r.bottom + 2, [{ head: "New page of type" }, ...Object.keys(TYPES).filter((k) => !ENCOUNTER_TYPES.includes(k)).map((k) => ({ label: TYPES[k].label, fn: () => createInTypeGroup(k) }))]); }));
  sb.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", async (e) => { e.stopPropagation(); const parent = b.dataset.add || null; if (parent) { expanded.add(parent); store.set("expanded", [...expanded]); } await createPage({ parentId: parent }); }));
}
/** Right-click / ⋯ menu of a page in the sidebar. */
function pageMenu(id, x, y) {
  const m = cx.pages.get(id); if (!m) return;
  popMenu(x, y, [
    { head: m.title || "Untitled" },
    { label: "Open in new tab", fn: () => openPage(id, { newTab: true }) },
    { label: "Open in side peek", fn: () => openPage(id, { peek: true }) },
    { label: "Add sub page", fn: async () => { expanded.add(id); store.set("expanded", [...expanded]); await createPage({ parentId: id }); } },
    { label: "Move to…", fn: () => moveToDialog([id]) },
    { label: ":kurator: Export to Kurator…", fn: () => openExportDialog(id) },
    { label: "Delete…", fn: () => deletePage(id) },
  ]);
}
/** Context menu while several pages are selected. */
function multiMenu(x, y) {
  const ids = topmost(sideIds().filter((i) => sel.has(i)));
  popMenu(x, y, [
    { head: `${sel.size} pages selected` },
    { label: "Move to…", fn: () => moveToDialog(ids) },
    { label: "Move to top level", fn: () => movePagesTo(ids, null, null) },
    { label: "Delete…", fn: () => deletePages(ids) },
    { label: "Clear selection", fn: () => clearSel() },
  ]);
}
// keyboard: Esc clears the selection, Delete removes the selected pages (only while no text field has focus)
window.addEventListener("keydown", (e) => {
  if (sel.size < 2 && !(sel.size === 1 && e.key === "Delete")) { if (e.key === "Escape" && sel.size) clearSel(); return; }
  const a = document.activeElement; if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (document.querySelector(".cx-modal-wrap,.cx-search-wrap")) return;
  if (e.key === "Escape") { clearSel(); }
  else if (e.key === "Delete" || e.key === "Backspace" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); deletePages([...sel]); }
});

/** Move a page (and its sub pages) to the Trash after a confirmation; offers Undo. */
cx.deletePages = (ids) => deletePages(ids);
export async function deletePage(id, { confirm = true, quiet = false } = {}) {
  const pv = await api.trashPreview(id).catch(() => null); if (!pv) return false;
  if (confirm) {
    const bits = []; if (pv.subPages) bits.push(`its <b>${pv.subPages}</b> sub page${pv.subPages === 1 ? "" : "s"} go with it`); if (pv.places) bits.push(`<b>${pv.places}</b> place${pv.places === 1 ? "" : "s"} inside it become unsorted in the Atlas`); if (pv.ideas) bits.push(`<b>${pv.ideas}</b> idea${pv.ideas === 1 ? "" : "s"} on it move to the Inbox`);
    const ok = await confirmBox({ title: `Move “${pv.title || "Untitled"}” to Trash?`, body: (bits.length ? bits.map((b) => `• ${b}`).join("<br>") + "<br><br>" : "") + "You can restore it from the Trash.", ok: "Move to Trash", danger: true });
    if (!ok) return false;
  }
  const gone = new Set(pv.ids); const goneLoc = (l) => gone.has(l.startsWith("atlas:") ? l.slice(6) : l);
  // leave the pages first, so an open editor saves its last changes before the file moves
  if (view && gone.has(view.id)) await view.flush().catch(() => {});
  if (peekView && rightPanel === "peek") await closePeek();
  for (const t of tabs) {
    const kept = t.hist.filter((l) => !goneLoc(l)); const upto = t.hist.slice(0, t.i + 1).filter((l) => !goneLoc(l)).length;
    t.hist = kept.length ? kept : ["home"]; t.i = kept.length ? Math.max(0, Math.min(kept.length - 1, upto - 1)) : 0;
  }
  if (view) { await view.destroy(); view = null; }
  const r = await api.trashPage(id); if (!r || !r.ok) { cx.toast("Could not delete the page"); await show(); return false; }
  if (quiet) return true;
  await cx.reloadPages(); await cx.refreshIdeas(); await show();
  cx.toast(`Moved “${pv.title || "Untitled"}” to Trash`, { action: { label: "Undo", fn: async () => { await api.restoreTrash(id); await cx.reloadPages(); await cx.refreshIdeas(); drawSidebar(); cx.toast("Restored"); } } });
  return true;
}
const closeSideIfNarrow = () => { if (window.innerWidth < 800) document.body.classList.remove("side-open"); };

const plural = (w) => (/[^aeiou]y$/i.test(w) ? w.slice(0, -1) + "ies" : /(s|x|ch|sh)$/i.test(w) ? w + "es" : /s$/i.test(w) ? w : w + "s");
/** A page of a type, created inside that type's own sidebar group (a collapsed page "NPCs", "Factions" … made on first use) so new pages do not float around the tree. They can be dragged anywhere afterwards. */
export async function createInTypeGroup(type) {
  if (!type || type === "page" || ENCOUNTER_TYPES.includes(type)) return createPage({ type });
  return createPage({ type, parentId: await cx.typeGroupId(type) });
}
export async function createPage({ parentId = null, type = "page", title = "" } = {}) {
  const pg = { id: crypto.randomUUID(), title, kind: "page", parentId, type, tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now() };
  const meta = await api.createPage(pg); cx.upsertMeta(meta); openPage(pg.id); return pg.id;
}

// ---------------------------------------------------------------- peek (side panel with a second page)
async function openPeek(id) {
  const box = $("#peek"); if (peekView) { await peekView.destroy(); peekView = null; } if (ideasPanel) { ideasPanel.destroy(); ideasPanel = null; } rightPanel = "peek";
  box.hidden = false; document.body.classList.add("has-peek");
  box.innerHTML = `<div class="cx-peek-bar"><button type="button" id="peek-full" class="cx-btn cx-btn-primary" title="Open this page full screen in the current tab">Open page</button><button type="button" id="peek-open" class="cx-link" title="Open in a new tab">New tab ↗</button><span class="cx-spacer"></span><button type="button" id="peek-close" class="cx-iconbtn" title="Close (Esc)">×</button></div><div class="cx-peek-body"></div>`;
  const body = box.querySelector(".cx-peek-body");
  const isLore = String(id).startsWith("lore:"); // a lore item (not a page): read-only text in the side panel
  peekView = isLore ? mountLorePeek(body, id.slice(5)) : new PageView(body, id, { peek: true, onSearch: () => openSearchNow() });
  if (isLore) { box.querySelector("#peek-full").textContent = "Open in Lore"; box.querySelector("#peek-full").title = "Show this on the Lore page"; }
  window.dispatchEvent(new CustomEvent("cx-peek", { detail: isLore ? null : id }));
  box.querySelector("#peek-close").onclick = closePeek;
  box.querySelector("#peek-full").onclick = async () => { await closePeek(); openPage(id); };
  box.querySelector("#peek-open").onclick = async () => { await closePeek(); openPage(id, { newTab: true }); };
}
async function closePeek() { if (peekView) { await peekView.destroy(); peekView = null; } if (ideasPanel) { ideasPanel.destroy(); ideasPanel = null; } rightPanel = null; drawIdeasBadge(); $("#peek").hidden = true; document.body.classList.remove("has-peek"); window.dispatchEvent(new CustomEvent("cx-peek", { detail: null })); }

// ---------------------------------------------------------------- ideas: capture, side panel, badge
/** The page the user is "on": an open page, or the place shown in the Atlas. null on Home / lists / Inbox. */
function currentTarget() {
  const l = loc(); const id = l.startsWith("atlas:") ? l.slice(6) : l;
  const m = cx.target(id); return m ? { id: m.id, title: m.title || "Untitled", isType: !!m.isType } : null; // a page, or a type overview (ideas and to-dos can belong to a whole type)
}
/** Open to-dos in the Inbox and in active lists (sidebar badge). */
function todoOpen() { const t = cx.todos; let n = 0; for (const i of t.items) if (TD.isTask(i) && !i.done && (i.list === TD.INBOX || t.lists.some((l) => l.id === i.list && !l.archived))) n++; return n; }
/** The top-bar chip: days to the next date (session or list due) + open to-dos; click = calendar. */
function drawTodoChip() {
  const b = $("#btn-cal"); if (!b) return; const nd = TD.nextDate(cx.todos, TD.todayStr());
  const label = nd ? (nd.kind === "session" ? `${nd.days === 0 ? "Today" : nd.days === 1 ? "Tomorrow" : nd.days + " days"}: ${nd.title}` : `${nd.days === 0 ? "Today" : nd.days === 1 ? "Tomorrow" : nd.days + " days"}: ${nd.title}`) + (nd.open ? ` · ${nd.open} open` : "") : "";
  b.querySelector(".cx-cal-label").textContent = label; b.classList.toggle("has-next", !!nd); b.title = nd ? `${nd.title} · ${TD.fmtDate(nd.date)} – click for the calendar` : "Calendar & session dates";
}
function drawIdeasBadge() {
  const b = $("#btn-ideas"); if (!b) return; const t = currentTarget(); const n = (t ? cx.ideasOf(t.id) : cx.ideasOf(null)).filter((i) => i.kind !== "later").length; // parked ideas do not count
  const badge = b.querySelector(".cx-badge"); badge.textContent = n; badge.hidden = !n; b.classList.toggle("is-on", rightPanel === "ideas");
  b.title = `Ideas (${labelOf("ideasPanel")}) – ${t ? "this page" : "Inbox"}: ${n} open`;
}
async function openIdeasPanel() {
  const box = $("#peek"); if (peekView) { await peekView.destroy(); peekView = null; } if (ideasPanel) { ideasPanel.destroy(); ideasPanel = null; }
  rightPanel = "ideas"; box.hidden = false; document.body.classList.add("has-peek");
  ideasPanel = renderIdeasPanel(box, { getTarget: currentTarget, onClose: closePeek, insert: view && view.editor ? insertIdeaContent : null });
  drawIdeasBadge();
}
const toggleIdeasPanel = () => (rightPanel === "ideas" ? closePeek() : openIdeasPanel().then(() => ideasPanel && ideasPanel.focusAdd()));
/** "Insert": the idea's text as paragraphs at the cursor of the open page. */
function insertIdeaContent(doc) {
  const t = writingTarget(); if (!t || !t.ed.isEditable) { cx.toast("Open a page in edit mode to insert text"); return; }
  t.ed.chain().focus().insertContent(doc.content || []).run();
}
/** Open a page and bring a passage into view (the "source" tag of an idea). quote = first line of the text that was selected. */
async function openAt(pageId, quote, { newTab = false } = {}) {
  if (!cx.pages.has(pageId)) { cx.toast("That page no longer exists"); return false; }
  if (loc() !== pageId || newTab) openPage(pageId, { newTab });
  for (let i = 0; i < 80 && !(view && view.id === pageId && view.editor); i++) await new Promise((r) => setTimeout(r, 50));
  if (!quote || !view || !view.editor) return true;
  const ed = view.editor; const want = quote.toLowerCase(); let hit = null;
  ed.state.doc.descendants((node, pos) => {
    if (hit) return false; if (!node.isTextblock) return true;
    const t = node.textBetween(0, node.content.size, "\n", "\ufffc"); const i = t.toLowerCase().indexOf(want);
    if (i >= 0) hit = { block: pos, from: pos + 1 + i, to: pos + 1 + i + quote.length }; return false;
  });
  if (!hit) { cx.toast("Opened the page – the exact text has changed since"); return true; }
  jumpTo(ed, hit.block); setTimeout(() => { if (!ed.isDestroyed) ed.commands.setTextSelection({ from: hit.from, to: hit.to }); }, 80);
  return true;
}
cx.openAt = openAt;
let capture = null;
/** Alt+I: capture an idea. First press = Inbox; press again while the box is open = this page (and back). */
function openQuickIdea() {
  if (capture) { capture.tap(); return; }
  const ed = view && view.editor && !view.editor.isDestroyed ? view.editor : null; const wasFocused = !!(ed && ed.isFocused);
  // selected text of the page becomes the start of the idea, formatting included
  let sel = null, quote = ""; if (ed && !ed.state.selection.empty) { const st = ed.state; quote = st.doc.textBetween(st.selection.from, st.selection.to, "\n", "\ufffc").split("\n").map((x) => x.trim()).find(Boolean) || ""; const slice = ed.state.selection.content(); let f = slice.content, depth = slice.openStart; while (depth > 0 && f.childCount === 1 && !f.firstChild.isTextblock) { f = f.firstChild.content; depth--; } /* unwrap toggles / lists the selection only reaches into */ if (f.childCount) { const json = f.toJSON(); sel = { type: "doc", content: f.firstChild.isInline ? [{ type: "paragraph", content: json }] : json }; } }
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-cap-wrap"; document.body.appendChild(wrap);
  const ctl = mountCapture(wrap, { getCurrent: currentTarget, prefill: sel, source: currentTarget() ? { pageId: currentTarget().id, quote: quote.slice(0, 120) } : null, onClose: ({ saved, label }) => { wrap.remove(); capture = null; if (saved) cx.toast(label); if (wasFocused && ed && !ed.isDestroyed) ed.commands.focus(); } });
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) ctl.close(); });
  capture = { tap: () => ctl.tap(), close: () => ctl.close() };
}

let todoCapture = null;
/** Alt+T: quick to-do. Starts in the list shown in the To-do view, else the place used last (30 min), else the Inbox; press again = link this page. */
function openQuickTodo() {
  if (todoCapture) { todoCapture.tap(); return; }
  const ed = view && view.editor && !view.editor.isDestroyed ? view.editor : null; const wasFocused = !!(ed && ed.isFocused);
  let startKey = null; const here = loc(); if (here && here.startsWith("todo")) { try { const sel = localStorage.getItem("cx.todo.sel"); if (sel && (sel === "inbox" || (cx.todos.lists || []).some((l) => l.id === sel && !l.archived))) startKey = sel + "|"; } catch { /* none */ } }
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-cap-wrap"; document.body.appendChild(wrap);
  const ctl = mountTodoCapture(wrap, { getCurrent: currentTarget, startKey, onClose: ({ saved, label }) => { ctl.destroy(); wrap.remove(); todoCapture = null; if (saved) cx.toast(label); if (wasFocused && ed && !ed.isDestroyed) ed.commands.focus(); } });
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) ctl.close(); });
  todoCapture = { tap: () => ctl.tap(), close: () => ctl.close() };
}

// ---------------------------------------------------------------- global actions
function openSearchNow(start = "wide") {
  const here = loc(); let todo = null;
  if (here && here.startsWith("todo")) { const sel = cx.todoSel; const l = sel === "inbox" ? { id: "inbox", name: "Inbox" } : (cx.todos.lists || []).find((x) => x.id === sel); todo = { listId: l ? l.id : null, listName: l ? l.name : "" }; }
  openSearch({ editor: view && view.editor, pageId: view && view.id, todo, timeline: here === "timeline" || (here || "").startsWith("timeline:") }, typeof start === "string" ? start : "wide");
}
/**
 * The editor the user is writing in: the one with the cursor (the open page, or the full-size card of another page inside it); when focus is
 * elsewhere (title, a dialog, the ideas panel) the one they were last in. `cursor` tells whether a cursor position really exists.
 */
let lastEd = null;
const pageEditorOk = (e) => !!e && !e.isDestroyed && e.isEditable && document.contains(e.view.dom) && (e === (view && view.editor) || !!e.view.dom.closest(".cx-pcard, .cx-cv-ed"));
document.addEventListener("focusin", (e) => { const pm = e.target && e.target.closest && e.target.closest(".ProseMirror"); if (pm && pm.editor && pageEditorOk(pm.editor)) lastEd = pm.editor; }, true);
function writingTarget() {
  const act = document.activeElement; const pm = act && act.closest && act.closest(".ProseMirror"); const here = pm && pm.editor;
  const ed = pageEditorOk(here) ? here : pageEditorOk(lastEd) ? lastEd : null;
  if (ed) { const owner = ed.options && ed.options.cxOwner ? cx.pages.get(ed.options.cxOwner) : view && view.page; return { ed, cursor: true, card: ed !== (view && view.editor), pageId: (owner && owner.id) || (view && view.id), type: (owner && owner.type) || "page" }; }
  return view && view.editor && !view.editor.isDestroyed && view.page ? { ed: view.editor, cursor: false, card: false, pageId: view.id, type: view.page.type } : null;
}
/** Alt+N: pick (or add) an NPC name and put it at the cursor – or into the title when the page has none yet. */
async function insertNpcName() {
  const t = writingTarget(); if (!t) return; const ed = t.ed;
  const pg = t.card || !view || !view.page ? (await api.page(t.pageId).catch(() => null)) || { id: t.pageId } : view.page;
  const r = await openNamePicker({ pageId: pg.id, folk: pageFolk(pg), allowTitle: !t.card }); if (!r) { ed.commands.focus(); return; }
  if (r.asTitle) { const el = document.querySelector(".cx-title"); if (el) { el.textContent = r.name; el.dispatchEvent(new Event("input", { bubbles: true })); } ed.commands.focus(); }
  else ed.chain().focus().insertContent(r.name).run();
}
/** Alt+A: pick a role and add that section – at the cursor of the editor you are in (also inside a card), otherwise in the template's position. */
async function addSectionHere() {
  const t = writingTarget(); if (!t) return; const ed = t.ed, type = t.type;
  const sel = ed.state.selection; const range = t.cursor && !sel.empty ? { from: sel.from, to: sel.to } : null; // text selected: it goes into the new section
  const r = await pickRole({ title: range ? "Put the selected text into a section" : "Add a section", prefer: cx.template(type), extras: range ? [] : [{ id: "@cultureRef", icon: "🎎", label: "Culture reference…", hint: "a link to culture lore", keywords: "culture lore reference link kultur" }] }); if (!r) { ed.commands.focus(); return; }
  if (r === "@cultureRef") { const l = await pickLore({}); if (!l) { ed.commands.focus(); return; } ed.chain().focus().insertContent([{ type: "cultureRef", attrs: { id: l.id, title: l.title } }, { type: "text", text: " " }]).run(); return; }
  if (range && ed.state.doc.content.size >= range.to && wrapInSection(ed, r, range) != null) return;
  let attrs = null;
  if (r === "dialog" && t.cursor && sel.empty && sel.$from.parent.isTextblock && sel.$from.parent.content.size === 0) { // Dialog on an empty line: say right away who speaks (Esc = add it without a speaker)
    const npc = await pickPage({ title: "Who speaks these lines?", filter: (p) => p.type === "npc" });
    if (npc) attrs = { who: npc, kkey: "d_" + Math.random().toString(36).slice(2, 10) };
    if (ed.isDestroyed) return;
  }
  if (r === "dialog" && !attrs && type !== "npc") attrs = { kkey: "d_" + Math.random().toString(36).slice(2, 10) }; // a Dialog section on a place always has its stable key (Kurator export), speaker or not
  insertSection(ed, r, { at: t.cursor ? "cursor" : cx.template(type).includes(r) ? "template" : "end", type, attrs });
}
function setRead(v) { readMode = v; store.set("read", v); document.body.classList.toggle("read-mode", v); if (view) view.setReadOnly(v); $("#btn-read").classList.toggle("is-on", v); }

function wire() {
  $("#btn-side").onclick = () => { if (window.innerWidth < 800) document.body.classList.toggle("side-open"); else { document.body.classList.toggle("side-closed"); store.set("sideClosed", document.body.classList.contains("side-closed")); } };
  $("#scrim").onclick = () => document.body.classList.remove("side-open");
  $("#btn-newtab").onclick = () => newTab();
  $("#btn-back").onclick = () => back(-1); $("#btn-fwd").onclick = () => back(1);
  window.addEventListener("mouseup", (e) => { if (e.button === 3) { e.preventDefault(); back(-1); } else if (e.button === 4) { e.preventDefault(); back(1); } });
  $("#btn-search").onclick = openSearchNow; $("#btn-ideas").onclick = toggleIdeasPanel; $("#btn-cal").onclick = () => openCalendar($("#btn-cal"));
  $("#btn-read").onclick = () => setRead(!readMode);
  cx.todoPin = mountTodoPin({ before: $("#btn-cal") && $("#btn-cal").previousElementSibling });
  if (store.get("sideClosed", false)) document.body.classList.add("side-closed");

  // one table: shortcut id -> action (key specs live in shortcuts.js and can be overridden in codex.json)
  const actions = {
    searchConcepts: () => { const inViewer = cx.conceptsFocusSearch && (loc() === "concepts" || loc().startsWith("concepts:")); if (inViewer && !(document.activeElement && document.activeElement.matches && document.activeElement.matches(".cx-cv-q"))) cx.conceptsFocusSearch(); else if (inViewer) openSearchNow("lore"); else openSearchNow("concepts"); }, // Alt+K: concepts; again: culture lore
    searchEvents: () => openSearchNow("events"),
    searchWide: () => openSearchNow("wide"), searchPage: () => openSearchNow("page"), quickOpen: () => openSearchNow(),
    back: () => back(-1), forward: () => back(1), newTab: () => newTab(), closeTab: () => closeTab(active), sidebar: () => $("#btn-side").click(),
    nextTab: () => switchTab((active + 1) % tabs.length), prevTab: () => switchTab((active - 1 + tabs.length) % tabs.length),
    loadLayout: () => loadLayout({ titleOf: (l) => titleOf(l) }),
    settings: () => openSettings(), addSection: () => addSectionHere(), blockLink: () => { const t = writingTarget(); if (t) linkBlockHere(t.ed); }, npcName: () => insertNpcName(), resolveSelection: () => { const el = document.activeElement && document.activeElement.closest && document.activeElement.closest(".ProseMirror"); const ed = (el && el.editor && !el.editor.isDestroyed && el.editor) || (view && view.editor && !view.editor.isDestroyed ? view.editor : null); if (ed) resolveSelection(ed, { compact: ed !== (view && view.editor) && !ed.options.cxOwner }); }, quickIdea: () => openQuickIdea(), quickTodo: () => openQuickTodo(), pinnedNote: () => { if (cx.todoPin) cx.todoPin.toggle(); }, ideasPanel: () => toggleIdeasPanel(),
    subpage: async () => {
      if (!view || !view.editor) return;
      // Notion: a new sub page, with a link block left behind in the parent
      const ed = view.editor; const id = crypto.randomUUID();
      const pg = { id, title: "", kind: "page", parentId: view.id, type: "page", tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now() };
      cx.upsertMeta(await api.createPage(pg));
      ed.chain().focus().insertContent({ type: "pageLink", attrs: { id, title: "" } }).run();
      expanded.add(view.id); store.set("expanded", [...expanded]);
      await view.flush(); openPage(id);
    },
  };
  // Ctrl+Z for what the text editors know nothing about (an event removed from the timeline …). The editor's own undo comes first as soon as you have typed since.
  let lastTyped = 0; document.addEventListener("beforeinput", () => { lastTyped = Date.now(); }, true);
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
    const u = cx.peekUndo(); if (!u || document.querySelector(".cx-modal-wrap, .cx-search-wrap")) return;
    const el = document.activeElement; const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    if (typing && (lastTyped > u.at || Date.now() - u.at > 20000)) return; // in a text: only right after the deletion, and only if nothing was typed since
    e.preventDefault(); e.stopPropagation(); cx.runUndo(u);
  }, true);
  window.addEventListener("keydown", (e) => {
    if (matches(e, "searchEvents") && e.target && e.target.closest && e.target.closest(".cx-cap")) return; // inside the quick idea box Alt+E means “edit an idea” (a prevented key would never reach it)
    for (const id of Object.keys(actions)) if (matches(e, id)) { e.preventDefault(); actions[id](e); return; }
    if (e.key === "Escape" && rightPanel && !document.querySelector(".cx-search-wrap,.cx-modal-wrap")) closePeek();
  }, true);
}

// ---------------------------------------------------------------- boot
(async function boot() {
  startIconizer();
  const ws = await api.workspace();
  cx.settings = ws.settings || {}; cx.settings.name = ws.name;
  applyKindColors();
  for (const m of ws.pages) cx.pages.set(m.id, m);
  // drop tabs pointing at pages that no longer exist
  for (const t of tabs) { t.hist = t.hist.filter((l) => l === "home" || l === "ideas" || l === "names" || l === "dcchecks" || l === "todo" || l.startsWith("todo:") || l === "trash" || l === "synced" || l === "timeline" || l.startsWith("timeline:") || l === "lore" || l.startsWith("lore:") || l === "concepts" || l.startsWith("concepts:") || l === "atlas" || l.startsWith("type:") || (l.startsWith("encounters:") && !!ENC_VIEWS[l.slice(11)]) || (l.startsWith("atlas:") ? cx.pages.has(l.slice(6)) : cx.pages.has(l))); if (!t.hist.length) t.hist = ["home"]; t.i = Math.min(t.i, t.hist.length - 1); }
  cx.ideas = await api.ideas().catch(() => []);
  cx.loadDcChecks();
  await cx.refreshTimelines(); await cx.refreshNames(); cx.refreshLore();
  // redraws caused by data changes are collected: ten changes in a row (typing a title, a sync, a batch of saves) redraw the sidebar and tabs once, and never while the window is in the background
  const due = new Set(); let dueT = null;
  const redrawSoon = (delay, ...what) => { what.forEach((w) => due.add(w)); if (dueT) return; dueT = setTimeout(function run() { dueT = null; if (document.hidden) { dueT = setTimeout(run, 400); return; } const w = [...due]; due.clear(); if (w.includes("tabs")) drawTabs(); if (w.includes("side")) drawSidebar(); if (w.includes("ideas")) drawIdeasBadge(); if (w.includes("todo")) drawTodoChip(); }, delay); };
  cx.on((w) => { if (w === "pages") redrawSoon(250, "tabs", "side", "ideas"); else if (w === "ideas") redrawSoon(60, "side", "ideas"); else if (w === "todos") redrawSoon(60, "todo", "side"); });
  await cx.refreshTodos(); drawTodoChip(); setTimeout(() => reviewDue(), 600); // lists whose date has passed: "have you done that?"
  let lastDay = TD.todayStr(); setInterval(() => { if (document.hidden) return; cx.refreshTodos(); if (TD.todayStr() !== lastDay) { lastDay = TD.todayStr(); drawTodoChip(); reviewDue(); } }, 30000);
  // ideas can arrive from the capture window / a second window: re-read when we get focus and every few seconds
  startLiveEvents(viewsOfPage, { onInserted: (ev, did, n) => { if (did) cx.toast("Kurator added text to this page"); } }); // "Push to Kodex": inserts into pages that are open
  const kw = startKuratorWatch((list) => { kuratorPending = list; drawSidebar(); }, (o) => (o && o.id ? window.codexApp.openLink(o.id, o.section, { newTab: o.newTab }) : openPage(o))); cx.on((w) => { if (w === "kurator") kw.refresh(); });
  // ideas, timelines, names … can change from the capture window / a second window / the online sync: look every few seconds, one after the other, when the window is in front.
  // Coming back (focus) waits a moment first, so the first clicks after waking the laptop are answered before any of this work starts.
  const idle = () => new Promise((r) => (window.requestIdleCallback ? window.requestIdleCallback(() => r(), { timeout: 500 }) : setTimeout(r, 30)));
  let polling = false, lastPoll = 0;
  const pollData = async (withTodos = false) => {
    if (polling || document.hidden) return; polling = true; lastPoll = Date.now();
    try { if (withTodos) { await cx.refreshTodos(); await idle(); } await cx.refreshIdeas(); await idle(); await cx.refreshSynced(); await idle(); await cx.refreshTimelines(); await idle(); await cx.refreshNames(); } catch (e) { /* the next round tries again */ } finally { polling = false; }
  };
  let focusT = null; window.addEventListener("focus", () => { clearTimeout(focusT); focusT = setTimeout(() => { if (Date.now() - lastPoll > 1500) pollData(true); }, 700); });
  setInterval(() => pollData(false), 4000);
  wire(); setRead(readMode);
  await show();
  initSync(() => drawSidebar()); // online sync (desktop): badge, start-up check
  // Kurator -> Kodex links: astratera-lore://open/<workspace>/<pageId>?section=<name>
  const openLink = async (id, section, { newTab = false, block = "" } = {}) => {
    if (!id || !cx.pages.has(id)) { if (id) cx.toast("A link asked for a page that is not in this workspace"); return false; }
    // Kurator asks for a new tab – but a page that is already open in a tab of this window is only switched to (inside Kodex a page can still be opened as often as you like)
    if (newTab) { const at = tabs.findIndex((t) => loc(t) === id); if (at >= 0) switchTab(at); else openPage(id, { newTab: true }); } else if (loc() !== id) { openPage(id); }
    for (let i = 0; i < 60 && !(view && view.id === id && view.editor); i++) await new Promise((r) => setTimeout(r, 50));
    if (block && view && view.editor) await openBlock(id, block, { here: true });
    else if (section && view && view.editor) jumpToSection(view.editor, section);
    return true;
  };
  // a link to one block: look for it by its id on the page, then (when it was moved) on whichever page holds it now
  const openBlock = async (id, bid, { newTab = false, here = false } = {}) => {
    const find = () => { let at = null; if (view && view.editor) view.editor.state.doc.descendants((n, pos) => { if (at === null && n.attrs && n.attrs.bid === bid) { at = pos; return false; } return at === null; }); return at; };
    const wait = async (pid) => { for (let i = 0; i < 60 && !(view && view.id === pid && view.editor); i++) await new Promise((r) => setTimeout(r, 50)); return view && view.id === pid && view.editor; };
    let pid = id;
    if (!here) { if (pid && cx.pages.has(pid)) { if (newTab) openPage(pid, { newTab: true }); else if (loc() !== pid) openPage(pid); } }
    if (pid && cx.pages.has(pid) && await wait(pid)) { const at = find(); if (at !== null) { jumpTo(view.editor, at); return true; } }
    const home = await api.blockHome(bid).catch(() => null);
    if (home && home.id && cx.pages.has(home.id)) { if (loc() !== home.id) openPage(home.id, { newTab }); if (await wait(home.id)) { const at = find(); if (at !== null) { jumpTo(view.editor, at); return true; } } }
    cx.toast("That block does not exist any more – the page is open instead");
    return false;
  };
  cx.openBlock = (id, bid, o) => openBlock(id, bid, o);
  // bulk changes made on the server (unsync everywhere): save what is open first, close the peek, and reload the page afterwards
  cx.beforeBulk = async () => { if (view) await view.flush().catch(() => {}); if (peekView && rightPanel === "peek") await closePeek(); };
  cx.reloadView = async () => { await show(); };
  cx.currentPageId = () => (currentTarget() || {}).id || null;
  window.cx = cx; window.cxApi = api; window.codexApp = { openPage, openLink, openBlock, flush: flushAll, newWorkspace, saveWorkspaceAs, renameWorkspace, saveLayout, loadLayout: () => loadLayout({ titleOf: (l) => titleOf(l) }), tabState: () => ({ tabs: JSON.parse(JSON.stringify(tabs)), active }), get view() { return view; }, get tabs() { return tabs; } };
})();
