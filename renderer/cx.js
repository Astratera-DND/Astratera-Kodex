/** Shared application state and the HTTP API client. Everything in the renderer talks to the workspace through here. */
import { presentHere } from "../src/places.js";
import { mergeRoles, templateFor } from "../src/editor/roles.js";
import * as TL from "../src/timeline.js";
import * as TD from "../src/todos.js";
import * as IT from "../src/ideaTags.js";
import * as CN from "../src/concepts.js";
import * as FX from "../src/formula.js";
import * as NC from "../src/nameClash.js";
import { iconHtml } from "./icons.js";

async function call(method, url, body, raw) {
  const res = await fetch(url, { method, headers: body && !raw ? { "Content-Type": "application/json" } : undefined, body: raw ? body : body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(method + " " + url + " -> " + res.status);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

export const IDEA_KINDS = { idea: { label: "Idea", short: "Idea", icon: "💡" }, session: { label: "Remember this session", short: "This session", icon: "📌" }, later: { label: "Remember for later", short: "Later", icon: "🕓" } };

let lastSettings = {}; // key -> JSON of the value as the server has it
function snapshotSettings(s) { lastSettings = {}; for (const [k, v] of Object.entries(s || {})) if (v !== undefined) lastSettings[k] = JSON.stringify(v); }

export const api = {
  workspace: async () => { const w = await call("GET", "/api/workspace"); snapshotSettings(w.settings); return w; },
  page: (id) => call("GET", "/api/page/" + id),
  savePage: (pg) => call("PUT", "/api/page/" + pg.id, pg),
  patchPage: (id, patch) => call("PATCH", "/api/page/" + id, patch),
  movePages: (ids, parentId, beforeId) => call("POST", "/api/pages/move", { ids, parentId: parentId || null, beforeId: beforeId || null }),
  createPage: (pg) => call("POST", "/api/page", pg),
  trashPage: (id) => call("DELETE", "/api/page/" + id),
  trashPreview: (id) => call("GET", "/api/page/" + id + "/trash-preview"),
  trash: () => call("GET", "/api/trash"),
  restoreTrash: (id) => call("POST", "/api/trash/" + id + "/restore", {}),
  purgeTrash: (id) => call("DELETE", "/api/trash/" + id),
  /** Sends only the top-level keys that changed since the last load / save, so another window (quick capture, a second Kodex window) with an older copy of the settings can never overwrite them. */
  saveSettings: async (s) => {
    const patch = {}, remove = []; const keys = new Set([...Object.keys(s || {}), ...Object.keys(lastSettings)]);
    for (const k of keys) { const v = s ? s[k] : undefined; const j = v === undefined ? undefined : JSON.stringify(v); if (j === lastSettings[k]) continue; if (v === undefined) remove.push(k); else patch[k] = v; }
    if (!Object.keys(patch).length && !remove.length) return { ok: true };
    const r = await call("PUT", "/api/settings", { patch, remove }); snapshotSettings(s); return r;
  },
  backlinks: (id) => call("GET", "/api/backlinks/" + id),
  dcChecks: () => call("GET", "/api/dcchecks"),
  saveDcCheck: (c) => (c.id ? call("PUT", "/api/dcchecks/" + c.id, c) : call("POST", "/api/dcchecks", c)),
  deleteDcCheck: (id) => call("DELETE", "/api/dcchecks/" + id),
  workspaces: () => call("GET", "/api/workspaces"),
  workspaceAct: (act, body) => call("POST", "/api/workspaces/" + act, body || {}),
  layouts: () => call("GET", "/api/layouts"),
  layoutAct: (act, body) => call("POST", "/api/layouts/" + act, body || {}),
  hotkeys: () => call("GET", "/api/hotkeys"),
  setHotkeys: (patch) => call("POST", "/api/hotkeys", patch),
  todoGet: () => call("GET", "/api/todos"),
  todoOps: (ops) => call("POST", "/api/todos/ops", { ops }),
  pageTasks: () => call("GET", "/api/todos/pagetasks"),
  setPageTask: (pageId, key, checked) => call("POST", "/api/todos/pagetask", { pageId, key, checked }),
  ideas: () => call("GET", "/api/ideas"),
  addIdea: (content, pageId = null, kind = "idea", source = null, group = "") => call("POST", "/api/ideas", { ...(typeof content === "string" ? { text: content } : { doc: content }), pageId, kind, source, group }),
  renameIdeaGroup: (from, to) => call("POST", "/api/ideas/rename-group", { from, to }),
  patchIdea: (id, patch) => call("PATCH", "/api/ideas/" + id, patch),
  deleteIdea: (id) => call("DELETE", "/api/ideas/" + id),
  synced: () => call("GET", "/api/synced"),
  syncedGet: (id) => call("GET", "/api/synced/" + id),
  syncedNew: (doc, name = "") => call("POST", "/api/synced", { doc, name }),
  syncedSave: (id, patch) => call("PUT", "/api/synced/" + id, patch),
  syncedVersions: (id) => call("GET", "/api/synced/" + id + "/versions"),
  syncedRestore: (id, t) => call("POST", "/api/synced/" + id + "/restore", { t }),
  syncedUnsyncAll: (id) => call("POST", "/api/synced/" + id + "/unsync-all", {}),
  syncedDelete: (id) => call("DELETE", "/api/synced/" + id),
  timelines: () => call("GET", "/api/timelines"),
  names: () => call("GET", "/api/names"),
  addNames: (names, folk = "") => call("POST", "/api/names", { names, folk }),
  patchName: (id, patch) => call("PATCH", "/api/names/" + id, patch),
  deleteName: (id) => call("DELETE", "/api/names/" + id),
  bulkNames: (ids, action, folk = "") => call("POST", "/api/names/bulk", { ids, action, folk }),
  collectNames: (dry = false) => call("POST", "/api/names/collect", { dry }),
  playersSave: (players) => call("PUT", "/api/players", { players }),
  timelineNew: (t) => call("POST", "/api/timelines", t),
  timelineSave: (id, patch) => call("PUT", "/api/timelines/" + id, patch),
  timelineDelete: (id) => call("DELETE", "/api/timelines/" + id),
  lore: () => call("GET", "/api/lore"),
  loreEntries: () => call("GET", "/api/lore/entries"),
  loreAdd: (e) => call("POST", "/api/lore", e),
  loreSave: (id, patch) => call("PUT", "/api/lore/" + id, patch),
  loreDelete: (id) => call("DELETE", "/api/lore/" + id),
  eventAdd: (e) => call("POST", "/api/events", e),
  eventSave: (id, patch) => call("PUT", "/api/events/" + id, patch),
  eventDelete: (id) => call("DELETE", "/api/events/" + id),
  eventRemove: (id, mode) => call("POST", "/api/events/" + id + "/remove", { mode }),
  eventRestore: (r) => call("POST", "/api/events/restore", r),
  eventCopies: (id) => call("GET", "/api/events/" + id + "/copies"),
  setCurrent: (id) => call("PUT", "/api/current", { id }),
  current: () => call("GET", "/api/current"),
  blockHome: (bid) => call("GET", "/api/block/" + encodeURIComponent(bid)),
  search: (q, type) => call("GET", "/api/search?q=" + encodeURIComponent(q) + (type ? "&type=" + encodeURIComponent(type) : "")),
  async uploadAsset(file) {
    const buf = await file.arrayBuffer();
    const r = await call("POST", "/api/asset?name=" + encodeURIComponent(file.name || "file"), buf, true);
    return r.rel;
  },
};

/** Page types: label, colour, icon letter. Users can add their own later. */
export const TYPES = {
  page: { label: "Page", color: "gray" },
  npc: { label: "NPC", color: "blue" },
  monster: { label: "Monster", color: "red" },
  item: { label: "Item", color: "yellow" },
  location: { label: "Location", color: "green" },
  planet: { label: "Planet", color: "green" },
  faction: { label: "Faction", color: "orange" },
  folk: { label: "Folk", color: "purple" },
  artifact: { label: "Artifact", color: "pink" },
  material: { label: "Material", color: "brown" },
  class: { label: "Class", color: "gray" },
  ship: { label: "Ship", color: "blue" },
  player: { label: "Player", color: "purple" },
  database: { label: "Database", color: "gray" },
  universe: { label: "Universe", color: "purple" },
  system: { label: "System", color: "blue" },
  region: { label: "Region", color: "yellow" },
  city: { label: "City", color: "orange" },
  district: { label: "District", color: "pink" },
  venue: { label: "Venue", color: "red" },
  concept: { label: "Concept", color: "purple" },
  encounter: { label: "Travel encounter", color: "orange" },
  battle: { label: "Battle", color: "red" },
  collection: { label: "Encounter collection", color: "purple" },
};
/** Types that have their own place in the sidebar (Encounters) and are left out of the generic Types list. */
export const ENCOUNTER_TYPES = ["encounter", "battle", "collection"];

/** Places form a hierarchy of their own (page.placeParent): Universe > System > Planet > Region > City > District > Venue. */
export const PLACE_TYPES = ["universe", "system", "planet", "region", "city", "district", "venue", "location"];
export const PLACE_LEVEL = { universe: 0, system: 1, planet: 2, region: 3, city: 4, district: 5, venue: 6, location: 6 };
export const CHILD_TYPE = { universe: "system", system: "planet", planet: "region", region: "city", city: "district", district: "venue", venue: "venue", location: "location" };
export const isPlace = (type) => PLACE_TYPES.includes(type);

export const COLOR_NAMES = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const COLORFUL = COLOR_NAMES.filter((c) => c !== "gray" && c !== "brown");

export const cx = {
  pages: new Map(), // id -> meta (index.json entry)
  settings: {},
  listeners: new Set(),
  openPage: () => {},
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(what, data) { if (what === "pages") this._pagesRev = (this._pagesRev || 0) + 1; for (const f of this.listeners) f(what, data); },
  /** A page, or a type overview ("type:monster"): ideas and to-dos can be attached to either. Returns page meta or { id, title, type, icon, isType } or null. */
  target(id) { const p = this.pages.get(id); if (p) return p; if (typeof id === "string" && id.startsWith("type:")) { const k = id.slice(5); const t = TYPES[k]; if (t && !ENCOUNTER_TYPES.includes(k)) return { id, title: t.label, type: k, icon: ":tag:", isType: true }; } return null; },
  pageTitle(id) { const p = this.target(id); return p ? p.title || "Untitled" : null; },
  assetUrl(rel) { return !rel ? "" : /^(https?:|data:|blob:)/.test(rel) ? rel : window.KODEX_ONLINE ? window.KODEX_ONLINE.assets + encodeURIComponent(rel).replace(/%2F/g, "/") : "/" + rel; }, // online: asset.php checks the login
  tagColor(label) { return (this.settings.tagColors || {})[label] || null; },
  /** A new tag gets a random colour, like Notion does. */
  ensureTagColor(label) { return this.ensureTagColors([label])[label]; },
  /** Gives every label that has no colour yet a random one (never grey), saved once. Returns { label: colour }. */
  ensureTagColors(labels) {
    this.settings.tagColors = this.settings.tagColors || {}; let changed = false; const out = {};
    for (const l of labels) { if (!l) continue; if (!this.settings.tagColors[l]) { this.settings.tagColors[l] = COLORFUL[Math.floor(Math.random() * COLORFUL.length)]; changed = true; } out[l] = this.settings.tagColors[l]; }
    if (changed) api.saveSettings(this.settings);
    return out;
  },
  /** The sidebar folder of a type ("NPCs", "Locations", "Items" …, a collapsed page made on first use), so pages made from cards, "+" buttons and the Atlas do not float around the tree. null for plain pages and encounter types. */
  async typeGroupId(type) {
    if (!type || type === "page" || ENCOUNTER_TYPES.includes(type)) return null;
    let g = [...this.pages.values()].find((p) => p.typeGroup === type && p.kind === "page");
    if (!g) {
      const t = TYPES[type] || TYPES.page; const w = t.label; const title = /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + "ies" : /(s|x|ch|sh)$/i.test(w) ? w + "es" : /s$/i.test(w) ? w : w + "s";
      g = await api.createPage({ id: crypto.randomUUID(), title, kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], icon: "🗂", cover: null, order: Date.now(), typeGroup: type }); this.upsertMeta(g);
    }
    return g.id;
  },
  /** Lookup tables over all pages (children per parent, sub-places per place), rebuilt only after a page changed. */
  _tables() {
    const sig = (this._pagesRev || 0) + ":" + this.pages.size; if (this._tb && this._tb.sig === sig) return this._tb;
    const kids = new Map(), subs = new Map();
    for (const p of this.pages.values()) {
      if (p.kind !== "row") { const k = p.parentId || null; let l = kids.get(k); if (!l) kids.set(k, (l = [])); l.push(p); }
      if (p.placeParent && isPlace(p.type)) { let l = subs.get(p.placeParent); if (!l) subs.set(p.placeParent, (l = [])); l.push(p); }
    }
    const byOrder = (a, b) => (a.order || 0) - (b.order || 0) || String(a.title).localeCompare(String(b.title));
    const byLevel = (a, b) => (PLACE_LEVEL[a.type] - PLACE_LEVEL[b.type]) || String(a.title).localeCompare(String(b.title));
    for (const l of kids.values()) l.sort(byOrder); for (const l of subs.values()) l.sort(byLevel);
    return (this._tb = { sig, kids, subs });
  },
  children(parentId) { return (this._tables().kids.get(parentId || null) || []).slice(); },
  /** Direct sub-places of a place, ordered by type level then name. */
  subPlaces(id) { return (this._tables().subs.get(id) || []).slice(); },
  /** Parent chain, outermost first. Stops on cycles. */
  placeChain(id) {
    const out = []; const seen = new Set([id]); let p = this.pages.get(id);
    while (p && p.placeParent && !seen.has(p.placeParent)) { seen.add(p.placeParent); p = this.pages.get(p.placeParent); if (p) out.unshift(p); }
    return out;
  },
  isInside(id, ancestorId) { return this.placeChain(id).some((p) => p.id === ancestorId); },
  /** Pages that say they are located in this place (their Location relation). */
  residents(id) { return [...this.pages.values()].filter((p) => (p.places || []).includes(id) && !isPlace(p.type)); },
  /** Section roles (defaults + codex.json "sectionRoles"). A role id the workspace does not know still renders. */
  roles() { return mergeRoles(this.settings.sectionRoles); },
  role(id) { return this.roles().find((r) => r.id === id) || { id, icon: "🏷", color: "gray", name: id, aliases: [] }; },
  /** Title of a new section: the role's English name (the UI is English; German titles are only aliases for detection). */
  sectionTitle(role) { return role.name || role.id; },
  template(type) { return templateFor(type, this.settings); },
  /** Add a user-defined role to codex.json. Returns its id. */
  addRole(label) {
    const id = String(label).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "role-" + Date.now();
    if (!this.roles().some((r) => r.id === id)) { this.settings.sectionRoles = [...(this.settings.sectionRoles || []), { id, name: label, icon: "🏷", color: "gray", aliases: [label.toLowerCase()] }]; api.saveSettings(this.settings); }
    return id;
  },
  // ---- ideas inbox (state mirrors ideas.json; other windows / the capture window write to the same file, so we re-read it)
  ideas: [],
  /** Open ideas of a page (pageId) or of the global inbox (null). */
  ideasOf(pageId = null, { done = false } = {}) { return this.ideas.filter((i) => (i.pageId || null) === (pageId || null) && !!i.done === done).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))); },
  openIdeaCount() { return this.ideas.filter((i) => !i.done).length; },
  async refreshIdeas() {
    let list; try { list = await api.ideas(); } catch (e) { return; }
    if (JSON.stringify(list) !== JSON.stringify(this.ideas)) { this.ideas = list; this.emit("ideas"); }
  },
  /** Distinct tags in use (first spelling wins), most used first: [{ name, n (open ideas), all (every idea) }]. */
  ideaTagInfo() { const m = new Map(); for (const i of this.ideas) for (const t of IT.tagsOf(i)) { const k = t.toLowerCase(); const e = m.get(k) || { name: t, n: 0, all: 0 }; e.all++; if (!i.done) e.n++; m.set(k, e); } return [...m.values()].sort((a, b) => b.n - a.n || b.all - a.all || a.name.localeCompare(b.name)); },
  ideaGroups() { return this.ideaTagInfo().map((e) => e.name); },
  /** The colour of a tag: the one the user chose (settings.ideaGroupColors), otherwise a steady one made from its name. */
  /** Formula presets (src/formula.js): workspace setting `formulas`; many text elements can use the same one. */
  formulas() { return (Array.isArray(this.settings.formulas) ? this.settings.formulas : []).map((f) => FX.normalizePreset(f)).filter((f) => f.id); },
  formula(id) { return this.formulas().find((f) => f.id === id) || null; },
  async saveFormula(raw) { const f = FX.normalizePreset({ ...raw, id: raw.id || "fx-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) }); const list = this.formulas(); const i = list.findIndex((x) => x.id === f.id); if (i >= 0) list[i] = f; else list.push(f); this.settings.formulas = list; await api.saveSettings(this.settings); this.emit("formulas", f.id); return f; },
  async deleteFormula(id) { this.settings.formulas = this.formulas().filter((f) => f.id !== id); await api.saveSettings(this.settings); this.emit("formulas", id); },
  /** Concept categories (src/concepts.js): the workspace's own tree, else the defaults. */
  conceptCats() { return CN.cats(this.settings); },
  async setConceptCats(list) { this.settings.conceptCats = CN.normCats(list); await api.saveSettings(this.settings); this.emit("conceptcats", {}); },
  /** { cat, label, color, icon } of a page meta, or null for pages that are not concepts. cat is null when unsorted. */
  conceptInfo(meta) { if (!meta || meta.type !== "concept") return null; const list = this.conceptCats(); const cat = CN.catOf(list, meta); return { cat, label: cat ? CN.labelOf(list, cat) : "Unsorted", color: cat ? CN.colorOf(list, cat) : "gray", icon: cat ? CN.iconOf(list, cat) : ":inbox:" }; },
  ideaTagColor(name) { const c = (this.settings.ideaGroupColors || {})[String(name).toLowerCase()]; return c && IT.COLORS.includes(c) ? c : IT.autoColor(name); },
  async setIdeaTagColor(name, color) { const m = { ...(this.settings.ideaGroupColors || {}) }; if (color) m[String(name).toLowerCase()] = color; else delete m[String(name).toLowerCase()]; this.settings.ideaGroupColors = m; await api.saveSettings(this.settings); this.emit("ideas"); },
  async renameGroup(from, to) { await api.renameIdeaGroup(from, to); await this.refreshIdeas(); },
  async addIdea(content, pageId = null, kind = "idea", source = null, group = "") { const i = await api.addIdea(content, pageId, kind, source, group); if (i) { this.ideas = [...this.ideas, i]; this.emit("ideas"); } return i; },
  async updateIdea(id, patch) { const i = await api.patchIdea(id, patch); if (i) { this.ideas = this.ideas.map((x) => (x.id === id ? i : x)); this.emit("ideas"); } return i; },
  async removeIdea(id) { await api.deleteIdea(id); this.ideas = this.ideas.filter((x) => x.id !== id); this.emit("ideas"); },
  // ---- synced blocks: the content is stored once; every page view of it shares this cache and is told when it changes
  dcChecks: new Map(), // id -> check (src/dcCheck.js); loaded at start, kept in step by the DC check dialogs
  async loadDcChecks() { try { const r = await api.dcChecks(); this.dcChecks = new Map(r.checks.map((c) => [c.id, c])); this.dcUsage = r.usage || {}; } catch (e) { /* offline */ } this.emit("dcchecks"); },
  dcUsage: {},
  syncedCache: new Map(), // id -> { id, name, doc, updatedAt } | { id, missing: true }
  syncedMeta: [],         // [{ id, name, text, updatedAt, refs }] from the list endpoint
  async syncedGet(id, force = false) {
    if (!force && this.syncedCache.has(id)) return this.syncedCache.get(id);
    let b; try { b = await api.syncedGet(id); } catch (e) { b = { id, missing: true }; } this.syncedCache.set(id, b); return b;
  },
  /** Save the content of a block (called by the editor inside a synced block); other views of it update. */
  async syncedSave(id, doc, source) { const r = await api.syncedSave(id, { doc }); const b = this.syncedCache.get(id) || { id }; this.syncedCache.set(id, { ...b, doc, name: r.name, updatedAt: r.updatedAt }); this.emit("synced", { id, source }); return r; },
  async syncedRename(id, name) { const r = await api.syncedSave(id, { name }); const b = this.syncedCache.get(id); if (b) b.name = r.name; await this.refreshSynced(true); this.emit("synced", { id, rename: true }); },
  /** Re-read the list; blocks that another window changed are re-fetched and their views told. */
  async refreshSynced(quiet = false) {
    let list; try { list = await api.synced(); } catch (e) { return; }
    const changed = JSON.stringify(list.map((x) => [x.id, x.updatedAt, x.name])) !== JSON.stringify(this.syncedMeta.map((x) => [x.id, x.updatedAt, x.name]));
    this.syncedMeta = list;
    for (const m of list) { const c = this.syncedCache.get(m.id); if (c && !c.missing && String(c.updatedAt) !== String(m.updatedAt)) { await this.syncedGet(m.id, true); this.emit("synced", { id: m.id, remote: true }); } else if (c && c.missing) { await this.syncedGet(m.id, true); this.emit("synced", { id: m.id, remote: true }); } }
    if (changed && !quiet) this.emit("synced-list");
  },
  /** Pages that show a block (from the page index). */
  syncedUsers(id) { return [...this.pages.values()].filter((m) => (m.synced || []).includes(id)); },
  // ---- to-do lists (state mirrors todos.json). Changes are applied here first (the same code as on the server) and sent in order; the poll re-reads when nothing is in flight.
  todos: { ...TD.normalize(null), loaded: false },
  _todoSending: 0, _todoQueue: Promise.resolve(),
  async refreshTodos() {
    if (this._todoSending) return; let d; try { d = await api.todoGet(); } catch (e) { return; } if (this._todoSending) return;
    d.loaded = true; if (!this.todos.loaded || JSON.stringify({ ...d, loaded: 0 }) !== JSON.stringify({ ...this.todos, loaded: 0 })) { this.todos = d; this.emit("todos"); }
  },
  /** Apply operations (src/todos.js applyOps) now, save them in the background. Returns when saved. */
  todoOps(ops) {
    TD.applyOps(this.todos, ops); this.emit("todos"); this._todoSending++;
    this._todoQueue = this._todoQueue.then(() => api.todoOps(ops)).catch(() => { this.toast("A to-do change could not be saved"); }).then(() => { this._todoSending--; });
    return this._todoQueue;
  },
  // ---- NPC names (state mirrors names.json)
  names: [],
  folkPages() { return [...this.pages.values()].filter((m) => m.type === "folk").sort((a, b) => String(a.title).localeCompare(String(b.title))); },
  async refreshNames() { let l; try { l = await api.names(); } catch (e) { return; } if (JSON.stringify(l) !== JSON.stringify(this.names)) { this.names = l; this.emit("names"); } },
  async addNames(names, folk = "") { const r = await api.addNames(names, folk); await this.refreshNames(); return r; },
  async updateName(id, patch) { const n = await api.patchName(id, patch); await this.refreshNames(); return n; },
  async removeName(id) { await api.deleteName(id); await this.refreshNames(); },
  async bulkNames(ids, action, folk = "") { const r = await api.bulkNames(ids, action, folk); await this.refreshNames(); return r; },
  async collectNames(dry = false) { const r = await api.collectNames(dry); if (!dry) await this.refreshNames(); return r; },
  // ---- name clashes: names that are easy to mix up (src/nameClash.js). The pairs you marked as fine live in settings.nameClashIgnore.
  nameClashIgnore() { return Array.isArray(this.settings.nameClashIgnore) ? this.settings.nameClashIgnore : []; },
  async ignoreNameClash(idA, idB, on = true) {
    const k = NC.pairKey(idA, idB); const set = new Set(this.nameClashIgnore()); if (on) set.add(k); else set.delete(k);
    this.settings.nameClashIgnore = [...set]; await api.saveSettings(this.settings); this.emit("nameclash");
  },
  /** Several pairs at once ("All fine"); [[idA, idB], …]. Offers Undo. */
  async ignoreNameClashes(pairs, { undoable = true } = {}) {
    const keys = pairs.map(([a, b]) => NC.pairKey(a, b)); const before = new Set(this.nameClashIgnore()); const fresh = keys.filter((k) => !before.has(k)); if (!fresh.length) return null;
    this.settings.nameClashIgnore = [...new Set([...before, ...fresh])]; await api.saveSettings(this.settings); this.emit("nameclash");
    if (!undoable) return fresh.length;
    const entry = this.pushUndo(`Marked ${fresh.length} pair${fresh.length === 1 ? "" : "s"} as fine`, async () => { const cur = new Set(this.nameClashIgnore()); fresh.forEach((k) => cur.delete(k)); this.settings.nameClashIgnore = [...cur]; await api.saveSettings(this.settings); this.emit("nameclash"); });
    this.toast(`Marked ${fresh.length} pair${fresh.length === 1 ? "" : "s"} as fine`, { ms: 6000, action: { label: "Undo", fn: () => this.runUndo(entry) } }); return fresh.length;
  },
  /** Every pair of pages with names that could be mixed up, most relevant first: same place before far apart (see NC.scan). */
  nameClashes(opts = {}) { return NC.scan([...this.pages.values()], { ignore: this.nameClashIgnore(), ...opts }); },
  /** Pages (and, with extra, other names) that `name` could be mistaken for. selfId = the page being named. */
  similarNames(name, { selfId = null, min = "similar", limit = 6, extra = [] } = {}) {
    const rev = this._pagesRev || 0; if (!this._ncCtx || this._ncCtx.rev !== rev) this._ncCtx = { rev, ctx: NC.prepare([...this.pages.values()]) }; // the same lookup tables for every name until a page changes
    const ig = this.nameClashIgnore(); if (!this._ncIg || this._ncIg.src !== ig) this._ncIg = { src: ig, set: new Set(ig) };
    return NC.similarTo(name, this._ncCtx.ctx, { selfId, ignore: this._ncIg.set, min, limit, extra });
  },
  /** Changes whenever a page that takes part in the comparison is added, renamed or removed (cache key). */
  nameClashVersion() { const sig = (this._pagesRev || 0) + ":" + this.nameClashIgnore().length; if (this._ncv && this._ncv.sig === sig) return this._ncv.v; const v = this._nameClashVersion(); this._ncv = { sig, v }; return v; },
  _nameClashVersion() { let h = 0; const ok = new Set(NC.CLASH_TYPES); for (const p of this.pages.values()) if (ok.has(p.type) && !p.deleted) { const t = p.id + (p.title || ""); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; } return h + ":" + this.nameClashIgnore().length; },
  nameClashGroups(opts = {}) { return NC.clusters(this.nameClashes(opts), { sort: opts.sort }); },
  /** Same as nameClashGroups, but worked out in small slices so the window stays usable; null when `stop()` said to give up. */
  async nameClashGroupsAsync(opts = {}, stop = () => false) { const pairs = await NC.scanAsync([...this.pages.values()], { ignore: this.nameClashIgnore(), ...opts }, { stop }); return pairs && NC.clusters(pairs, { sort: opts.sort }); },
  isClashType(type) { return NC.CLASH_TYPES.includes(type); },
  // ---- timelines (campaign, universe history …): { timelines, events } as the server sends them; re-read after every change and by the poll
  tl: { timelines: [], events: [], detached: [], players: [] }, // detached = events taken off the timeline that pages still show
  /** An event of a timeline or one that only lives on pages. */
  eventById(id) { return this.tl.events.find((e) => e.id === id) || (this.tl.detached || []).find((e) => e.id === id) || null; },
  timeline(id) { return this.tl.timelines.find((t) => t.id === id) || null; },
  eventsOf(timelineId) { return TL.sortEvents(this.tl.events.filter((e) => e.timeline === timelineId)); },
  async refreshTimelines() {
    let d; try { d = { ...(await api.timelines()), loaded: true }; } catch (e) { return; }
    if (JSON.stringify(d) !== JSON.stringify(this.tl)) { this.tl = d; this.emit("timeline"); }
  },
  // ---- culture lore: marked entries (lore.json) + the Culture sections of all pages (read live, so only loaded on demand – no polling)
  lore: { entries: [], sections: [], loaded: false, full: false, at: 0 },
  /** Re-read the lore. `full` also reads the Culture sections of every page (the Lore page needs them); without it only the marked entries (cheap – enough for links and hovers). */
  async refreshLore({ full = false } = {}) {
    let d; try { d = full ? await api.lore() : { entries: await api.loreEntries() }; } catch (e) { return; }
    const next = { entries: d.entries, sections: full ? d.sections : this.lore.sections, loaded: true, full: full || this.lore.full, at: Date.now() };
    if (JSON.stringify([next.entries, next.sections]) !== JSON.stringify([this.lore.entries, this.lore.sections]) || !this.lore.loaded) { this.lore = next; this.emit("lore"); } else this.lore.at = next.at;
  },
  async addLore(e) { const r = await api.loreAdd(e); await this.refreshLore({ full: this.lore.full }); return r; },
  async saveLore(id, patch) { const r = await api.loreSave(id, patch); await this.refreshLore({ full: this.lore.full }); return r; },
  async removeLore(id) { const r = await api.loreDelete(id); await this.refreshLore({ full: this.lore.full }); return r; },
  /** Create or update an event; returns the saved event. */
  async saveEvent(ev) { const r = ev.id && this.eventById(ev.id) ? await api.eventSave(ev.id, ev) : await api.eventAdd(ev); await this.refreshTimelines(); return r; },
  async removeEvent(id) { const ev = await api.eventDelete(id); await this.refreshTimelines(); return ev; },
  /** mode "timeline": off the timeline, pages keep their copy · "all": gone everywhere. -> { event, detached, copies, restore, … }; the undo is on the undo stack (Ctrl+Z) and returned as `undo`. */
  async removeEventCopy(id, mode) {
    const r = await api.eventRemove(id, mode); await this.refreshTimelines();
    const undo = async () => { await api.eventRestore({ event: r.event, detached: r.wasDetached || false, off: r.off, restore: r.restore }); await this.refreshTimelines(); };
    const entry = this.pushUndo(r.detached ? "Removed from the timeline" : "Event deleted", undo); return { ...r, undo, entry };
  },
  /** Put an event that only lives on pages back on its timeline. */
  async putBackOnTimeline(id) { const ev = this.eventById(id); await api.eventRestore({ event: { id } }); await this.refreshTimelines(); this.pushUndo("Put back on the timeline", async () => { await api.eventRemove(id, "timeline"); await this.refreshTimelines(); }); return ev; },
  // ---- Ctrl+Z for things the text editors know nothing about (an event deleted from the timeline …): newest last, kept for 15 minutes
  undoStack: [],
  pushUndo(label, fn) { const e = { label, fn, at: Date.now() }; this.undoStack.push(e); if (this.undoStack.length > 20) this.undoStack.shift(); return e; },
  /** The newest undo that is still fresh, or null. */
  peekUndo() { const t = this.undoStack[this.undoStack.length - 1]; return t && Date.now() - t.at < 15 * 60 * 1000 ? t : null; },
  /** Runs the newest undo (or the given entry, e.g. from a toast button) once. */
  async runUndo(entry = null) { const t = entry || this.peekUndo(); if (!t) return false; const i = this.undoStack.indexOf(t); if (i < 0 && entry) return false; if (i >= 0) this.undoStack.splice(i, 1); try { await t.fn(); this.toast("Undone: " + t.label.toLowerCase()); } catch (e) { this.toast("Could not undo that"); } return true; },
  /** Small confirmation message at the bottom of the window. */
  toast(msg, { action = null, ms = 1800 } = {}) {
    const t = document.createElement("div"); t.className = "cx-toast" + (action ? " has-action" : ""); t.append(msg);
    const off = () => { t.classList.remove("is-on"); setTimeout(() => t.remove(), 250); };
    if (action) { const b = document.createElement("button"); b.type = "button"; b.className = "cx-toast-btn"; b.textContent = action.label; b.onclick = () => { off(); action.fn(); }; t.appendChild(b); }
    document.body.appendChild(t); requestAnimationFrame(() => t.classList.add("is-on")); setTimeout(off, action ? Math.max(ms, 7000) : ms);
  },
  /** Re-read the page list (after deletes / restores that touch more than one page). */
  async reloadPages() { const ws = await api.workspace(); this.pages.clear(); for (const m of ws.pages) this.pages.set(m.id, m); this.emit("pages"); },
  /** Pages located in this place; deep = also in places inside it (chained "present here"). [{page, via, also}] */
  presentHere(id, deep = true) { return presentHere(this.pages.values(), id, { deep }); },
  upsertMeta(meta) { this.pages.set(meta.id, meta); this.emit("pages"); },
};

/** Confirmation dialog (window.confirm is not available in Electron). Resolves true / false. */
export function confirmBox({ title, body = "", ok = "OK", danger = false } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal"><div class="cx-modal-title"></div><div class="cx-dim cx-confirm-body"></div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="button" class="cx-btn ${danger ? "cx-btn-danger" : "cx-btn-primary"}" data-act="ok"></button></div></div>`;
    wrap.querySelector(".cx-modal-title").textContent = title; wrap.querySelector(".cx-confirm-body").innerHTML = body; wrap.querySelector("[data-act=ok]").textContent = ok;
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(false); });
    wrap.querySelector("[data-act=cancel]").onclick = () => done(false); wrap.querySelector("[data-act=ok]").onclick = () => done(true);
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } else if (e.key === "Enter") { e.preventDefault(); done(true); } });
    document.body.appendChild(wrap); wrap.querySelector("[data-act=ok]").focus();
  });
}

/** Small dialog that replaces window.prompt (not available in Electron). Returns the text or null. */
export function askText(title, placeholder = "", value = "") {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<form class="cx-modal"><div class="cx-modal-title"></div><input class="cx-input" type="text" /><div class="cx-modal-actions"><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">OK</button></div></form>`;
    wrap.querySelector(".cx-modal-title").textContent = title;
    const input = wrap.querySelector("input"); input.placeholder = placeholder; input.value = value;
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    wrap.querySelector("form").onsubmit = (e) => { e.preventDefault(); done(input.value.trim() || null); };
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); input.focus(); input.select();
  });
}

/** Multi-line text dialog (paste something in). Resolves the text or null. */
export function askMulti(title, { placeholder = "", value = "", ok = "OK", note = "" } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<form class="cx-modal"><div class="cx-modal-title"></div>${note ? `<div class="cx-dim cx-confirm-body"></div>` : ""}<textarea class="cx-input cx-multi" rows="10" spellcheck="false"></textarea><div class="cx-modal-actions"><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary"></button></div></form>`;
    wrap.querySelector(".cx-modal-title").textContent = title; if (note) wrap.querySelector(".cx-confirm-body").textContent = note;
    const ta = wrap.querySelector("textarea"); ta.placeholder = placeholder; ta.value = value; wrap.querySelector("button[type=submit]").textContent = ok;
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    wrap.querySelector("form").onsubmit = (e) => { e.preventDefault(); done(ta.value.trim() || null); };
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); ta.focus();
  });
}

/** Dialog with several buttons: choices [{ label, value, primary }] plus a Cancel. Resolves the value or null. */
export function askChoice({ title, body = "", choices = [] } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal"><div class="cx-modal-title"></div><div class="cx-dim cx-confirm-body"></div><div class="cx-modal-actions cx-choice-actions"></div></div>`;
    wrap.querySelector(".cx-modal-title").textContent = title; wrap.querySelector(".cx-confirm-body").innerHTML = body;
    const done = (v) => { wrap.remove(); resolve(v); }; const box = wrap.querySelector(".cx-choice-actions");
    for (const c of [...choices, { label: "Cancel", value: null }]) { const b = document.createElement("button"); b.type = "button"; b.className = "cx-btn" + (c.primary ? " cx-btn-primary" : "") + (c.danger ? " cx-btn-danger" : ""); b.textContent = c.label; b.onclick = () => done(c.value); box.appendChild(b); }
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); (box.querySelector(".cx-btn-primary") || box.firstChild).focus();
  });
}

export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** What stands for a page next to its name (mentions, lists, cards, pickers): its emoji; without one its cover image as a small thumbnail; without either the default page icon. Returns HTML. */
export function pageIconHtml(p) {
  if (p && p.icon) return /^:[a-z0-9-]+:$/.test(p.icon) ? `<span data-emoji>${iconHtml(p.icon)}</span>` : `<span data-emoji>${esc(p.icon)}</span>`; // a chosen Kodex icon is drawn here: the editor's text is never swapped automatically
  if (p && p.cover && p.cover.src) return `<span class="cx-thumb cx-thumb-ico" style="background-image:url('${esc(cx.assetUrl(p.cover.src))}');background-position:center ${p.cover.posY != null ? Number(p.cover.posY) || 0 : 50}%"></span>`;
  return iconHtml("📄");
}
export const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function debounce(fn, ms) {
  let t = null; const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.flush = (...a) => { if (t) { clearTimeout(t); t = null; fn(...a); } };
  d.pending = () => t !== null;
  return d;
}
