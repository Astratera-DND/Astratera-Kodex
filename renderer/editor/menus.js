/**
 * Floating menus inside the editor: slash menu ("/"), page mentions ("@" or "[["), the colour menu (Ctrl+H) and the
 * selection toolbar. One small popup helper serves the first three.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { cx, api, askText, askMulti, esc, fold, TYPES, COLOR_NAMES, isPlace, CHILD_TYPE } from "../cx.js";
import { pickPage } from "../views/picker.js";
import { setBlockType, applyColor } from "./behaviour.js";
import { pickBlockOfThisPage, linkBlockHere, ownerOf } from "./blockLinks.js";
import { pickRole, insertSection, addStatBlock, addDcCheck, headingsToSections, convertHeadingsInEditor } from "../views/sections.js";
import { pickStatPreset } from "../views/statblock.js";
import { pasteStatDialog } from "./statPaste.js";
import { pickDcCheck } from "../views/dcCheck.js";
import { insertFormula } from "../views/formulaDialog.js";
import { createBattle, createCollection } from "../views/encounterNew.js";
import { roleOfTitle } from "../../src/editor/roles.js";
import { pickSynced, inSynced, askSyncedName } from "../views/synced.js";
import * as SB from "../../src/statblock.js";
import { openNamePicker, pageFolk } from "../views/names.js";
import { newEventForPage, pickEvent, sortTimelineBlocks } from "../views/timeline.js";

// ---------------------------------------------------------------- generic popup list
export class Popup {
  constructor() { this.el = document.createElement("div"); this.el.className = "cx-menu"; this.el.style.display = "none"; document.body.appendChild(this.el); this.items = []; this.index = 0; this.onPick = null; }
  get open() { return this.el.style.display !== "none"; }
  show(items, rect, onPick, header) {
    this.items = items; this.index = Math.min(this.index, Math.max(0, items.length - 1)); this.onPick = onPick;
    this.el.innerHTML = (header ? `<div class="cx-menu-head">${esc(header)}</div>` : "") + items.map((it, i) => `<div class="cx-menu-item${i === this.index ? " is-active" : ""}" data-i="${i}"><span class="cx-menu-icon">${it.icon || ""}</span><span class="cx-menu-text"><span class="cx-menu-title">${esc(it.title)}</span>${it.hint ? `<span class="cx-menu-hint">${esc(it.hint)}</span>` : ""}</span>${it.badge ? `<span class="cx-menu-badge">${esc(it.badge)}</span>` : ""}</div>`).join("");
    this.el.style.display = "block";
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    let left = Math.min(rect.left, window.innerWidth - w - 8); let top = rect.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6);
    this.el.style.left = Math.max(8, left) + "px"; this.el.style.top = top + "px";
    this.el.querySelectorAll(".cx-menu-item").forEach((n) => {
      n.addEventListener("mousedown", (e) => { e.preventDefault(); this.pick(Number(n.dataset.i)); });
      n.addEventListener("mousemove", () => { this.setIndex(Number(n.dataset.i)); });
    });
  }
  setIndex(i) { this.index = i; this.el.querySelectorAll(".cx-menu-item").forEach((n, j) => n.classList.toggle("is-active", j === i)); const a = this.el.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" }); }
  move(d) { if (!this.items.length) return; this.setIndex((this.index + d + this.items.length) % this.items.length); }
  pick(i = this.index) { const it = this.items[i]; if (it && this.onPick) this.onPick(it); }
  hide() { this.el.style.display = "none"; this.index = 0; }
}

// ---------------------------------------------------------------- slash commands
const ico = (s) => `<span class="cx-ico">${s}</span>`;
/** Menu icon of a page: its cover as a small thumbnail when it has one, else its emoji / a page glyph. */
const pageIco = (p) => (p && !p.icon && p.cover && p.cover.src ? `<span class="cx-thumb" style="background-image:url('${esc(cx.assetUrl(p.cover.src))}');background-position:center ${p.cover.posY != null ? p.cover.posY : 50}%"></span>` : ico(esc((p && p.icon) || "📄")));

async function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement("input"); input.type = "file"; input.accept = accept; input.style.display = "none"; document.body.appendChild(input);
    input.onchange = () => { const f = input.files[0]; input.remove(); resolve(f || null); };
    input.addEventListener("cancel", () => { input.remove(); resolve(null); });
    input.click();
  });
}

/** Insert an atom block and leave the cursor in a fresh paragraph behind it (so typing never replaces the block). */
export function insertBlock(editor, node) {
  editor.chain().focus().insertContent([node, { type: "paragraph" }]).run();
}

export async function insertImageFile(editor, file) {
  const rel = await api.uploadAsset(file);
  insertBlock(editor, { type: "image", attrs: { src: rel, width: null, alt: file.name, caption: "", missing: null } });
}
export async function insertAudioFile(editor, file) {
  const rel = await api.uploadAsset(file);
  insertBlock(editor, { type: "audio", attrs: { src: rel, name: file.name, missing: null } });
}

export function providerOf(url) {
  if (/youtube\.com|youtu\.be/.test(url)) return "youtube";
  if (/vimeo\.com/.test(url)) return "vimeo";
  if (/spotify\.com/.test(url)) return "spotify";
  if (/soundcloud\.com/.test(url)) return "soundcloud";
  return "link";
}

const colorItems = [];
for (const c of COLOR_NAMES) {
  colorItems.push({ title: c[0].toUpperCase() + c.slice(1) + " text", keywords: c + " color colour text", icon: `<span class="cx-sw cx-sw-text" data-c="${c}">A</span>`, run: (ed) => applyColor(ed, "text", c), needsSelection: true });
  colorItems.push({ title: c[0].toUpperCase() + c.slice(1) + " background", keywords: c + " background highlight", icon: `<span class="cx-sw cx-sw-bg" data-c="${c}">A</span>`, run: (ed) => applyColor(ed, "bg", c), needsSelection: true });
}

const curPageId = () => (cx.currentPageId && cx.currentPageId()) || ((window.codexApp && window.codexApp.view && window.codexApp.view.page) || {}).id || null;
const curPage = () => (window.codexApp && window.codexApp.view && window.codexApp.view.page) || null;
/** The page an editor belongs to: the open page, or – inside a page card – the page of that card (an NPC card made in a location card belongs to that location). */
const ownerIdOf = (ed) => (ed && ed.options && ed.options.cxOwner) || curPageId();
const ownerPage = (ed) => { const id = ownerIdOf(ed); return (ed && ed.options && ed.options.cxOwner ? cx.pages.get(id) : null) || curPage() || cx.pages.get(id) || null; };

/** A place card on a place makes it a part of that place (the Atlas hierarchy: placeParent) – only when it has no place of its own yet. */
async function adoptPlace(hostId, childId) {
  const host = cx.pages.get(hostId), ch = cx.pages.get(childId); if (!host || !ch || !isPlace(host.type) || !isPlace(ch.type) || hostId === childId) return;
  if (cx.isInside(hostId, childId)) return cx.toast(`${host.title || "This place"} is inside ${ch.title || "that place"} – the card is only a reference`);
  if (ch.placeParent && cx.pages.has(ch.placeParent)) { if (ch.placeParent !== hostId) cx.toast(`${ch.title || "That place"} is part of ${cx.pageTitle(ch.placeParent) || "another place"} in the Atlas – the export still treats this card as part of ${host.title || "this page"}`); return; }
  cx.upsertMeta(await api.patchPage(childId, { placeParent: hostId, placed: true })); cx.toast(`${ch.title || "It"} is now a place inside ${host.title || "this page"}`, { action: { label: "Undo", fn: async () => { cx.upsertMeta(await api.patchPage(childId, { placeParent: null, placed: !!ch.placed })); } } });
}

export const SLASH_ITEMS = [
  { title: "Text", keywords: "paragraph plain text", icon: ico("Aa"), hint: "Ctrl+Shift+0", run: (ed) => setBlockType(ed, "text") },
  { title: "Heading 1", keywords: "h1 title big", icon: ico("H1"), hint: "Ctrl+Shift+1", run: (ed) => setBlockType(ed, "h1") },
  { title: "Heading 2", keywords: "h2", icon: ico("H2"), hint: "Ctrl+Shift+2", run: (ed) => setBlockType(ed, "h2") },
  { title: "Heading 3", keywords: "h3", icon: ico("H3"), hint: "Ctrl+Shift+3", run: (ed) => setBlockType(ed, "h3") },
  { title: "To-do list", keywords: "todo task checkbox check", icon: ico("☑"), hint: "Ctrl+Shift+4", run: (ed) => setBlockType(ed, "todo") },
  { title: "Bulleted list", keywords: "bullet list ul", icon: ico("•"), hint: "Ctrl+Shift+5", run: (ed) => setBlockType(ed, "bullet") },
  { title: "Numbered list", keywords: "number ordered list ol", icon: ico("1."), hint: "Ctrl+Shift+6", run: (ed) => setBlockType(ed, "numbered") },
  { title: "Toggle list", keywords: "toggle collapse fold details", icon: ico("▸"), hint: "Ctrl+Shift+7", run: (ed) => setBlockType(ed, "toggle") },
  { title: "Quote", keywords: "quote blockquote dialog speech", icon: ico("❝"), run: (ed) => setBlockType(ed, "quote") },
  { title: "Code block", keywords: "code snippet", icon: ico("</>"), hint: "Ctrl+Shift+8", run: (ed) => setBlockType(ed, "code") },
  { title: "New page…", keywords: "new page subpage sub child create add link mention", icon: ico("＋"), hint: "creates a sub page and links it", run: async (ed) => {
      const title = await askText("New page", "Name of the new page"); if (!title || !title.trim()) return;
      const parentId = ownerOf(ed) || null;
      const pg = { id: crypto.randomUUID(), title: title.trim().slice(0, 200), kind: "page", parentId, type: "page", tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now() };
      cx.upsertMeta(await api.createPage(pg)); if (parentId && cx.expandInSidebar) cx.expandInSidebar(parentId);
      if (!ed.isDestroyed) ed.chain().focus().insertContent([{ type: "pageMention", attrs: { id: pg.id, label: pg.title } }, { type: "text", text: " " }]).run();
    } },
  { title: "Section from the heading above…", keywords: "section heading convert turn make role geschichte", icon: ico("§"), notInSynced: true, run: async (ed) => {
      const $f = ed.state.selection.$from; let pos = -1, node = null;
      if ($f.depth >= 1) { const top = $f.node(1); if (top.type.name === "heading") { pos = $f.before(1); node = top; } }
      if (!node) { ed.state.doc.forEach((n, off) => { if (n.type.name === "heading" && off < $f.pos) { pos = off; node = n; } }); } // the last heading before the cursor
      if (!node) return cx.toast("Put the cursor in a heading (or below one)");
      const guess = roleOfTitle(node.textContent, cx.roles()); const r = await pickRole({ title: "Section role for “" + node.textContent.trim().slice(0, 30) + "”", prefer: guess ? [guess] : [] });
      if (r) headingsToSections(ed, [{ pos, role: r }]); } },
  { title: "All headings → sections", keywords: "section headings convert all geschichte aussehen", icon: ico("§"), notInSynced: true, run: (ed) => { const n = convertHeadingsInEditor(ed); cx.toast(n ? `${n} heading${n === 1 ? "" : "s"} turned into sections` : "No heading with a section title found"); } },
  { title: "Section (appearance, dialog, history, secrets …)", keywords: "section role module part visuell historie geheim dialog gerüchte stats aufhänger template", icon: ico("§"), run: async (ed) => { const r = await pickRole({ title: "Add a section", prefer: cx.template((ownerPage(ed) || {}).type || "page") }); if (r) insertSection(ed, r, { at: "cursor" }); } },
  { title: "Divider", keywords: "divider line hr separator", icon: ico("—"), run: (ed) => ed.chain().focus().setHorizontalRule().run() },
  { title: "Callout", keywords: "callout note box info", icon: ico("💡"), run: (ed) => ed.chain().focus().insertContent({ type: "callout", attrs: { icon: "💡", color: "gray" }, content: [{ type: "paragraph" }] }).run() },
  { title: "Table", keywords: "table grid", icon: ico("▦"), run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { title: "2 columns", keywords: "columns two side by side", icon: ico("◫"), run: (ed) => ed.chain().focus().insertContent({ type: "columnList", content: [0, 1].map(() => ({ type: "column", attrs: { width: 0.5 }, content: [{ type: "paragraph" }] })) }).run() },
  { title: "3 columns", keywords: "columns three side by side", icon: ico("▥"), run: (ed) => ed.chain().focus().insertContent({ type: "columnList", content: [0, 1, 2].map(() => ({ type: "column", attrs: { width: 1 / 3 }, content: [{ type: "paragraph" }] })) }).run() },
  { title: "Image", keywords: "image picture photo upload artwork", icon: ico("🖼"), run: async (ed) => { const f = await pickFile("image/*"); if (f) await insertImageFile(ed, f); } },
  { title: "Audio", keywords: "audio sound music mp3 player", icon: ico("♪"), run: async (ed) => { const f = await pickFile("audio/*"); if (f) await insertAudioFile(ed, f); } },
  { title: "Embed (YouTube, Vimeo, Spotify…)", keywords: "embed youtube video vimeo spotify link music", icon: ico("▶"), run: async (ed) => { const url = await askText("Embed URL", "https://www.youtube.com/watch?v=…"); if (url) insertBlock(ed, { type: "embed", attrs: { url, provider: providerOf(url) } }); } },
  { title: "Bookmark", keywords: "bookmark link card web", icon: ico("🔖"), run: async (ed) => { const url = await askText("Link URL", "https://…"); if (url) insertBlock(ed, { type: "bookmark", attrs: { url, title: url, description: "", image: null } }); } },
  { title: "Synced block (new)", keywords: "synced shared block sync reuse same everywhere", icon: ico("🔗"), notInSynced: true, run: async (ed) => { const name = await askSyncedName(); if (name === null) { ed.commands.focus(); return; } const b = await api.syncedNew(undefined, name); cx.syncedCache.set(b.id, b); insertBlock(ed, { type: "sharedBlock", attrs: { id: b.id } }); } },
  { title: "Synced block (existing)…", keywords: "synced shared block insert reuse existing copy", icon: ico("🔗"), notInSynced: true, run: async (ed) => { const id = await pickSynced(); if (id === null) return; let sid = id; if (id === "") { const name = await askSyncedName(); if (name === null) { ed.commands.focus(); return; } const b = await api.syncedNew(undefined, name); cx.syncedCache.set(b.id, b); sid = b.id; } insertBlock(ed, { type: "sharedBlock", attrs: { id: sid } }); } },
  { title: "Stat block (Stats section)", keywords: "stat block statblock creature monster npc hp ac cr villager 2024 stats section", icon: ico("⚔"), notInSynced: true, run: (ed) => { const r = addStatBlock(ed, { type: (ownerPage(ed) || {}).type || "page" }); if (r === "exists") cx.toast("This page already has a Stats section – use “Another stat block” for a second form"); } },
  { title: "Stat block preset (2024 creatures)…", keywords: "stat block statblock preset template creature monster goblin wolf guard bandit ogre troll robot drone mech 2024", icon: ico("⚔"), notInSynced: true, run: async (ed) => { const d = await pickStatPreset(); if (!d) return ed.commands.focus(); const pg = ownerPage(ed); if (pg && pg.title) d.name = pg.title; const r = addStatBlock(ed, { data: d, type: (pg || {}).type || "page" }); if (r === "exists") cx.toast("This page already has a Stats section – use “Another stat block” for a second form"); } },
  { title: "Another stat block (second form)", keywords: "stat block statblock extra second form enraged variant", icon: ico("⚔"), notInSynced: true, run: (ed) => addStatBlock(ed, { extra: true }) },
  { title: "Paste a stat block (D&D Beyond, book)…", keywords: "stat block statblock text paste dndbeyond d&d beyond import book pdf convert", icon: ico("⚔"), notInSynced: true, run: (ed) => pasteStatDialog(ed, askMulti) },
  { title: "DC check (DC Checks section)…", keywords: "dc check dc-check probe proben skill check perception athletics stealth insight scale pass fail difficulty class", icon: ico("d20"), notInSynced: true, run: async (ed) => { const id = await pickDcCheck({ title: "Add a DC check to this page" }); if (!id) return ed.commands.focus(); const r = addDcCheck(ed, id, { type: (ownerPage(ed) || {}).type || "page" }); cx.toast(r === "created" ? "DC Checks section made" : "Added to the DC Checks section"); } },
  { title: "DC check here (in the text)…", keywords: "dc check inline chip button text probe", icon: ico("d20"), run: async (ed) => { const id = await pickDcCheck({ title: "Insert a DC check" }); if (!id) return ed.commands.focus(); ed.chain().focus().insertContent([{ type: "dcCheck", attrs: { id } }, { type: "text", text: " " }]).run(); } },
  { title: "Formula (calculates live)…", keywords: "formula formel calculate calculation rechnen berechnen number variable preset max clamp round calculator rf etappen drift", icon: "🧮", run: (ed) => insertFormula(ed) },
  { title: "Stat block from page properties", keywords: "stat block statblock properties import notion ac hp cr convert", icon: ico("⚔"), notInSynced: true, run: (ed) => { const d = SB.fromProps(curPage()); if (!d) return cx.toast("This page has no AC / HP / CR properties"); addStatBlock(ed, { data: d, extra: true }); } },
  { title: "NPC name…", keywords: "npc name names random pick folk race generator", icon: ico("🏷"), run: async (ed) => { const pg = curPage(); const r = await openNamePicker({ pageId: pg && pg.id, folk: pageFolk(pg), allowTitle: !!pg }); if (!r) return ed.commands.focus(); if (r.asTitle) { const t = document.querySelector(".cx-title"); if (t) { t.textContent = r.name; t.dispatchEvent(new Event("input", { bubbles: true })); } ed.commands.focus(); } else ed.chain().focus().insertContent(r.name).run(); } },
  { title: "Page card (show a page here)…", keywords: "page card embed npc module show inside reference summary", icon: ico("🗂"), notInSynced: true, run: async (ed) => {
      const here = ownerIdOf(ed); const id = await pickPage({ title: "Show which page here?", filter: (p) => p.id !== here && p.kind !== "database" }); if (!id) return;
      insertBlock(ed, { type: "pageCard", attrs: { id, title: cx.pageTitle(id) || "", mode: "summary" } }); await adoptPlace(here, id); } },
  { title: "Location card (new place inside this page)…", keywords: "location card place sub room building hospital embed module part inside venue district", icon: ico("📍"), notInSynced: true, run: async (ed) => {
      const pg = ownerPage(ed); const type = (pg && CHILD_TYPE[pg.type]) || "location"; const name = await askText("New " + (TYPES[type] || TYPES.location).label + (pg && pg.title ? " in " + pg.title : ""), "Name"); if (!name) return;
      const place = pg && isPlace(pg.type);
      const loc = { id: crypto.randomUUID(), title: name, kind: "page", parentId: await cx.typeGroupId(type), type, tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now(), placeParent: place ? pg.id : null, placed: true };
      cx.upsertMeta(await api.createPage(loc)); insertBlock(ed, { type: "pageCard", attrs: { id: loc.id, title: name, mode: "full" } }); } },
  { title: "Item card (new item in this page)…", keywords: "item card new object thing treasure loot embed module belongs section topic", icon: ico("🎒"), notInSynced: true, run: async (ed) => {
      const pg = ownerPage(ed); const name = await askText("New item" + (pg && pg.title ? " on " + pg.title : ""), "Name"); if (!name) return;
      const place = pg && isPlace(pg.type);
      const item = { id: crypto.randomUUID(), title: name, kind: "page", parentId: await cx.typeGroupId("item"), type: "item", tags: [], props: [], relations: place ? [{ name: "Location", id: pg.id, title: pg.title }] : [], icon: null, cover: null, order: Date.now() };
      cx.upsertMeta(await api.createPage(item)); insertBlock(ed, { type: "pageCard", attrs: { id: item.id, title: name, mode: "full" } }); } },
  { title: "NPC card (new NPC in this page)…", keywords: "npc card new character person embed module location resident", icon: ico("🧑"), notInSynced: true, run: async (ed) => {
      const pg = ownerPage(ed); const name = await askText("New NPC" + (pg && pg.title ? " in " + pg.title : ""), "Name"); if (!name) return;
      const here = pg && pg.id; const place = pg && isPlace(pg.type);
      const npc = { id: crypto.randomUUID(), title: name, kind: "page", parentId: await cx.typeGroupId("npc"), type: "npc", tags: [], props: [], relations: place ? [{ name: "Location", id: here, title: pg.title }] : [], icon: null, cover: null, order: Date.now() };
      cx.upsertMeta(await api.createPage(npc)); insertBlock(ed, { type: "pageCard", attrs: { id: npc.id, title: name, mode: "full" } }); } },
  { title: "Battle card (new battle in this page)…", keywords: "battle encounter fight combat card new monsters embed module", icon: ico("⚔"), notInSynced: true, run: async (ed) => {
      const pg = ownerPage(ed); const name = await askText("New battle" + (pg && pg.title ? " in " + pg.title : ""), "Name of the battle"); if (!name) return;
      const id = await createBattle(name); insertBlock(ed, { type: "pageCard", attrs: { id, title: name, mode: "full" } }); } },
  { title: "Encounter collection card (new collection in this page)…", keywords: "encounter collection travel dice table random roll card new embed module session", icon: ico("🎲"), notInSynced: true, run: async (ed) => {
      const pg = ownerPage(ed); const name = await askText("New encounter collection", "e.g. Session 12: Hearthhold → Karthy Reach"); if (!name) return;
      const id = await createCollection(name); insertBlock(ed, { type: "pageCard", attrs: { id, title: name, mode: "full" } }); } },
  { title: "Timeline event (write it here)", keywords: "timeline event history milestone chronicle write when happened new", icon: ico("🕰"), notInSynced: true, run: async (ed) => { const ev = await newEventForPage(ownerIdOf(ed)); if (!ev) return; insertBlock(ed, { type: "timelineEvent", attrs: { eventId: ev.id } }); setTimeout(() => { const t = document.querySelector('.cx-tle[data-id="' + ev.id + '"] .cx-tle-title'); if (t) t.focus(); }, 250); } },
  { title: "Timeline event from a timeline…", keywords: "timeline event existing add pick history milestone", icon: ico("🕰"), notInSynced: true, run: async (ed) => { const pid = ownerIdOf(ed); const id = await pickEvent({ pageId: pid }); if (!id) return; const ev = cx.tl.events.find((e) => e.id === id); if (pid && ev && !(ev.pages || []).includes(pid)) await cx.saveEvent({ id, pages: [...(ev.pages || []), pid] }); insertBlock(ed, { type: "timelineEvent", attrs: { eventId: id } }); } },
  { title: "Sort timeline events by time", keywords: "timeline events sort order chronological time", icon: ico("🕰"), notInSynced: true, run: (ed) => sortTimelineBlocks(ed) },
  { title: "Timeline: events linked to this page", keywords: "timeline events list history milestones when happened chronology overview", icon: ico("🕰"), notInSynced: true, run: (ed) => insertBlock(ed, { type: "timelineBlock", attrs: { timelineId: "" } }) },
  { title: "Link to a block of this page…", keywords: "block paragraph section link anchor jump reference", icon: ico("⚓"), notInSynced: true, run: (ed) => pickBlockOfThisPage(ed) },
  { title: "Link to page", keywords: "page link mention", icon: ico("↗"), run: (ed) => { ed.chain().focus().insertContent("@").run(); } },
  { title: "Database view", keywords: "database view gallery table list collection", icon: ico("▦"), run: (ed) => insertBlock(ed, { type: "databaseView", attrs: { databaseId: "", title: "Database", view: "gallery", filters: [], sorts: [], groupBy: null } }) },
  ...colorItems,
];

// ---------------------------------------------------------------- suggestion plugin (slash + mention)
const key = new PluginKey("cxSuggest");

function textBefore(state) { const { $from } = state.selection; return { text: $from.parent.textBetween(0, $from.parentOffset, null, "￼"), start: $from.start() }; }

export const Suggest = Extension.create({
  name: "cxSuggest",
  priority: 900,
  addProseMirrorPlugins() {
    const editor = this.editor; const popup = new Popup(); let current = null; let seq = 0;
    const close = () => { popup.hide(); current = null; };

    async function refresh(view) {
      const { state } = view; if (!state.selection.empty) return close();
      const { text, start } = textBefore(state);
      let mode = null, m;
      if ((m = /(?:^|\s)\/([^\/\n]{0,24})$/.exec(text))) mode = { kind: "slash", query: m[1], from: start + text.length - m[0].replace(/^\s/, "").length };
      else if ((m = /(?:^|\s)@([^\s@]{0,40})$/.exec(text))) mode = { kind: "mention", query: m[1], from: start + text.length - m[0].replace(/^\s/, "").length };
      else if ((m = /\[\[([^\]\n]{0,40})$/.exec(text))) mode = { kind: "mention", query: m[1], from: start + text.length - m[0].length };
      if (!mode) return close();
      const my = ++seq; const to = state.selection.from;
      let items = [];
      if (mode.kind === "slash") {
        const q = fold(mode.query);
        items = SLASH_ITEMS.filter((it) => !it.needsSelection && !(it.notInSynced && inSynced(editor)) && (!q || fold(it.title + " " + it.keywords).includes(q)));
        // colours apply to the whole block when nothing is selected, so they only show when the user typed a colour word
        if (q) items = items.concat([]);
      } else {
        const q = mode.query.trim();
        let hits;
        if (q) { try { hits = await api.search(q); } catch (e) { hits = []; } hits = hits.filter((h) => h.title && fold(h.title).includes(fold(q))).concat(hits.filter((h) => !fold(h.title).includes(fold(q)))).slice(0, 8); }
        else hits = [...cx.pages.values()].filter((p) => p.kind !== "database").sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 8);
        if (my !== seq) return;
        items = hits.map((h) => ({ title: h.title || "Untitled", badge: (TYPES[h.type] || TYPES.page).label, icon: pageIco(cx.pages.get(h.id) || h), page: h }));
        const tl = editor.options && editor.options.cxTodoLink; if (tl && (!q || fold("link to-do todo").includes(fold(q)))) items.unshift({ title: "Link a to-do…", badge: "To-do", icon: ico("☑"), run: () => tl() }); // in a to-do row: show another to-do right here
      }
      if (my !== seq) return;
      if (!items.length) return close();
      current = { ...mode, to };
      const coords = view.coordsAtPos(to);
      popup.show(items, { left: coords.left, bottom: coords.bottom, top: coords.top }, (it) => {
        const range = { from: current.from, to: view.state.selection.from };
        close();
        if (it.page) editor.chain().focus().deleteRange(range).insertContent([{ type: "pageMention", attrs: { id: it.page.id, label: it.page.title } }, { type: "text", text: " " }]).run();
        else { editor.chain().focus().deleteRange(range).run(); it.run(editor); }
      }, mode.kind === "slash" ? "Blocks" : "Link to page");
    }

    return [new Plugin({
      key,
      view() { return { update(view) { refresh(view); }, destroy() { popup.el.remove(); } }; },
      props: {
        handleKeyDown(view, e) {
          if (!popup.open) return false;
          if (e.key === "ArrowDown") { popup.move(1); return true; }
          if (e.key === "ArrowUp") { popup.move(-1); return true; }
          if (e.key === "Enter" || e.key === "Tab") { popup.pick(); return true; }
          if (e.key === "Escape") { close(); return true; }
          return false;
        },
        handleDOMEvents: { blur() { setTimeout(close, 120); return false; } },
      },
    })];
  },
});

// ---------------------------------------------------------------- colour menu (Ctrl+H)
export function openColorMenu(editor) {
  if (editor.state.selection.empty) return;
  const coords = editor.view.coordsAtPos(editor.state.selection.to);
  const wrap = document.createElement("div"); wrap.className = "cx-menu cx-colormenu"; wrap.style.display = "block";
  const row = (label, kind) => `<div class="cx-menu-head">${label}</div><div class="cx-color-row">${["default", ...COLOR_NAMES].map((c) => `<button type="button" class="cx-sw cx-sw-${kind}" data-kind="${kind}" data-c="${c}" title="${c}">A</button>`).join("")}</div>`;
  wrap.innerHTML = row("Text color", "text") + row("Background", "bg");
  document.body.appendChild(wrap);
  const w = wrap.offsetWidth; const h = wrap.offsetHeight; let top = coords.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, coords.top - h - 6);
  wrap.style.left = Math.max(8, Math.min(coords.left, window.innerWidth - w - 8)) + "px"; wrap.style.top = top + "px";
  const close = () => { wrap.remove(); document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", key, true); editor.commands.focus(); };
  const away = (e) => { if (!wrap.contains(e.target)) close(); };
  wrap.addEventListener("mousedown", (e) => e.preventDefault());
  wrap.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; applyColor(editor, b.dataset.kind, b.dataset.c); close(); });
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
  setTimeout(() => { document.addEventListener("mousedown", away, true); document.addEventListener("keydown", key, true); }, 0);
}

// ---------------------------------------------------------------- selection toolbar
export const SelectionToolbar = Extension.create({
  name: "cxToolbar",
  addProseMirrorPlugins() {
    const editor = this.editor; const el = document.createElement("div"); el.className = "cx-toolbar"; el.style.display = "none";
    const btns = [["bold", "<b>B</b>", "Bold (Ctrl+B)"], ["italic", "<i>i</i>", "Italic (Ctrl+I)"], ["underline", "<u>U</u>", "Underline (Ctrl+U)"], ["strike", "<s>S</s>", "Strikethrough (Ctrl+Shift+S)"], ["code", "<code>&lt;&gt;</code>", "Code / important note (Ctrl+E)"], ["link", "🔗", "Link"], ["blocklink", "⚓", "Link to a block of this page (Alt+L) – the line you are in is preselected, the link is copied: paste it anywhere"], ["clear", "T<sub>×</sub>", "Remove formatting (bold, colour, links … back to plain text)"], ["color", "<span class='cx-sw cx-sw-text' data-c='red'>A</span>", "Colour (Ctrl+H)"]];
    // block types for the selected lines (the same as the Ctrl+Shift shortcuts): several lines selected + Toggle = the first line is the title, the rest goes inside
    const blocks = [["toggle", "▸", "Toggle list – the first selected line is the title, the lines below it go inside (Ctrl+Shift+7)", "toggle"], ["bullet", "•", "Bulleted list (Ctrl+Shift+5)", "bulletList"], ["numbered", "1.", "Numbered list (Ctrl+Shift+6)", "orderedList"], ["todo", "☑", "To-do list (Ctrl+Shift+4)", "taskList"], ["quote", "❝", "Quote", "blockquote"], ["h2", "H", "Heading", "heading"], ["text", "¶", "Plain text (Ctrl+Shift+0)", ""]];
    const ACTIVE = Object.fromEntries(blocks.map((b) => [b[0], b[3]]));
    el.innerHTML = btns.map(([n, h, t]) => `<button type="button" data-n="${n}" title="${t}">${h}</button>`).join("") + `<span class="cx-toolbar-sep"></span>` + blocks.map(([n, h, t]) => `<button type="button" data-b="${n}" title="${t}">${h}</button>`).join("");
    document.body.appendChild(el);
    el.addEventListener("mousedown", (e) => e.preventDefault());
    el.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b) return; if (b.dataset.b) { editor.commands.focus(); setBlockType(editor, b.dataset.b); return; } const n = b.dataset.n; const ch = editor.chain().focus();
      if (n === "bold") ch.toggleBold().run(); else if (n === "italic") ch.toggleItalic().run(); else if (n === "underline") ch.toggleUnderline().run();
      else if (n === "strike") ch.toggleStrike().run(); else if (n === "code") ch.toggleCode().run();
      else if (n === "color") openColorMenu(editor);
      else if (n === "blocklink") linkBlockHere(editor);
      else if (n === "clear") ch.unsetAllMarks().run();
      else if (n === "link") { const prev = editor.getAttributes("link").href || ""; const url = await askText("Link", "https://…", prev); if (url === null) return; if (url === "") editor.chain().focus().unsetLink().run(); else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run(); }
    });
    return [new Plugin({
      key: new PluginKey("cxToolbar"),
      view() {
        return {
          update(view) {
            const { selection } = view.state;
            if (selection.empty || !view.hasFocus() || selection.node) { el.style.display = "none"; return; }
            const a = view.coordsAtPos(selection.from), b = view.coordsAtPos(selection.to);
            el.style.display = "flex";
            const w = el.offsetWidth; const left = Math.max(8, Math.min((a.left + b.right) / 2 - w / 2, window.innerWidth - w - 8));
            el.style.left = left + "px"; el.style.top = Math.max(8, Math.min(a.top, b.top) - el.offsetHeight - 8) + "px";
            el.querySelectorAll("button").forEach((x) => { const n = x.dataset.n; if (x.dataset.b) { const a = ACTIVE[x.dataset.b]; x.classList.toggle("is-active", !!a && editor.isActive(a)); return; } x.classList.toggle("is-active", ["bold", "italic", "underline", "strike", "code"].includes(n) && editor.isActive(n)); });
          },
          destroy() { el.remove(); },
        };
      },
    })];
  },
});
