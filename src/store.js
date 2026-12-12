/**
 * Astratera Kodex workspace storage. Plain files, no database:
 *
 *   <workspace>/codex.json          settings, tag colours, databases, page types
 *   <workspace>/index.json          lightweight list of all pages (no documents)
 *   <workspace>/pages/<id>.json     one page: meta + properties + document
 *   <workspace>/assets/<hash>-<name> images, audio, files (content addressed, never duplicated)
 *   <workspace>/backups/<id>/...    rolling per-page snapshots
 *   <workspace>/trash/<id>.json     deleted pages (never removed automatically)
 *   <workspace>/synced/<id>.json    synced (shared) blocks: content lives here once, pages hold a reference
 *   <workspace>/ideas.json          ideas inbox (rich text)
 *   <workspace>/lore.json           culture lore the DM marked in Culture sections
 *   <workspace>/timelines.json      timelines (campaign, universe history, …): tracks + events
 *   <workspace>/todos.json          to-do lists, templates, work kinds, session dates (see src/todos.js)
 *
 * Writes are atomic (temp file + rename), so a crash mid-write cannot corrupt a page.
 * Used by the Electron main process and by the dev server, so both behave the same.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const IT = require("./ideaTags");
const { docText } = require("./docText");
const DC = require("./dcCheck");
const { refsOf, expandSynced, inlineSynced } = require("./synced");
const { statSummary, propsSummary } = require("./statblock");
const TL = require("./timeline");
const LORE = require("./lore");
const XL = require("./xlink");
const ENC = require("./encounters");
const TODO = require("./todos");

// idea = something to think about, session = remember during this session, later = bring up in a later session
const IDEA_KINDS = ["idea", "session", "later"];
const SYNCED_BACKUP_EVERY_MS = 2 * 60 * 1000; // synced blocks are edited in many places: finer version history
const BACKUP_EVERY_MS = 10 * 60 * 1000;
const BACKUP_KEEP = 20;

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

const str0 = (v) => (v == null ? "" : String(v));

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch (e) {
    return fallback;
  }
}

/** The part of a page that goes into index.json. */
/** Short display text of a property value, for the index (database views show these as columns). */
function fmtProp(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? x.label || x.title || x.name || "" : String(x))).filter(Boolean).join(", ");
  if (typeof v === "object") return String(v.label || v.title || v.start || "");
  return String(v);
}

/** Columns the database views show for the encounter pages (derived from the page, not stored on it). */
function encounterProps(p) {
  if (p.type === "battle") { const b = ENC.battleSummary(p.doc); return b && b.creatures ? [{ n: "Creatures", t: "number", v: String(b.creatures) }, { n: "XP", t: "number", v: String(b.xp) }, { n: "Difficulty", t: "text", v: b.tier }] : []; }
  if (p.type === "collection") { const s = ENC.setOf(p.doc); return s ? [{ n: "Encounters", t: "number", v: String(s.ids.length) }, ...(s.ids.length > 1 ? [{ n: "Dice", t: "text", v: ENC.diceFor(s.ids.length).label }] : []), ...(s.route ? [{ n: "Route", t: "text", v: ENC.routeLine(s.route).slice(0, 160) }] : [])] : []; }
  return [];
}

function toMeta(p) {
  return {
    id: p.id,
    title: p.title,
    parentId: p.parentId || null,
    kind: p.kind || "page",
    databaseId: p.databaseId || null,
    type: p.type || "page",
    tags: p.tags || [],
    icon: p.icon || null,
    cover: p.cover || null,
    updatedAt: p.updatedAt || null,
    createdAt: p.createdAt || null,
    ...(p.external && p.external.kurator && p.external.kurator.id ? { kuratorId: p.external.kurator.id } : {}), // the Kurator entity this page is linked to
    order: typeof p.order === "number" ? p.order : 0,
    placed: !!p.placed, // true once the user has put a place into the Atlas (even at top level)
    props: [...(p.props || []).map((x) => ({ n: x.name, t: x.type, v: fmtProp(x.value).slice(0, 160) })).filter((x) => x.v !== ""), ...encounterProps(p)],
    placeParent: p.placeParent || null, // location hierarchy (Universe > System > Planet ...), independent of the page tree
    ...(p.splitFrom ? { splitFrom: p.splitFrom } : {}), // "<source page>#<toggle number>" of a concept made by the Concepts splitter
    ...(p.conceptCat ? { conceptCat: p.conceptCat } : {}), // category of a concept page (see src/concepts.js)
    ...(p.typeGroup ? { typeGroup: p.typeGroup } : {}), // an automatic sidebar group for pages created from a type
    ...(p.map ? { map: p.map } : {}), // where the place is on the canvas of its parent (Atlas map): { x, y, s, shape }
    ...(p.routes && p.routes.length ? { routes: p.routes } : {}), // roads from this place to others on the same canvas (Atlas map)
    ...(p.space ? { space: p.space } : {}), // its own canvas: { ar, size, unit, image }
    places: (p.relations || []).filter((r) => r.name !== "Race").map((r) => r.id).filter(Boolean), // places this page is "located in"
    synced: refsOf(p.doc), // synced blocks used on this page
    stat: statSummary(p.doc) || propsSummary(p), // { name, cr, hp, ac } of the first stat block on the page (or, for imported bestiary pages, of its AC / HP / CR properties: props: true), or null
    ...(p.type === "battle" ? { battle: ENC.battleSummary(p.doc) } : {}), // { creatures, xp, tier }
    ...(p.type === "collection" ? (() => { const st = ENC.setOf(p.doc) || { ids: [] }; return { set: st.ids, ...(st.route ? { route: st.route } : {}) }; })() : {}), // encounter page ids, in index order
    ...(p.type === "encounter" ? { blurb: str0(docText(p.doc)).replace(/\s+/g, " ").trim().slice(0, 160) } : {}), // first words, for the library and the collection builder
  };
}

// bump when toMeta() gains fields: 1 = v0.1, 2 = placeParent/places, 3 = placed + props, 4 = synced block references, 5 = stat block summary, 6 = battle / collection / encounter summaries, 7 = route of a collection, 8 = Atlas map position / space, 9 = typeGroup
const INDEX_VERSION = 13; // 13 = conceptCat, 12 = kuratorId

class Workspace {
  constructor(dir) {
    this.dir = path.resolve(dir);
    this._index = null; this._ideas = null;
    this._text = new Map(); // id -> lowercased plain text, built lazily for search
  }

  p(...parts) { return path.join(this.dir, ...parts); }

  /** Files were changed behind our back (sync): forget every cache and rebuild the index from the page files. */
  reloadFromDisk() {
    for (const k of Object.keys(this)) if (k.startsWith("_")) this[k] = k === "_text" ? new Map() : null;
    for (const f of ["index.json", "index.version", "index.dirty"]) { try { fs.unlinkSync(this.p(f)); } catch (e) { /* none */ } }
    this.index(); // rebuilds and writes index.json
  }

  exists() { return fs.existsSync(this.p("codex.json")); }

  init(name = "My world") {
    fs.mkdirSync(this.p("pages"), { recursive: true });
    fs.mkdirSync(this.p("assets"), { recursive: true });
    if (!this.exists()) {
      writeAtomic(this.p("codex.json"), JSON.stringify({ version: 1, name, createdAt: new Date().toISOString(), tagColors: {}, databases: [], types: [] }, null, 2));
    }
    return this;
  }

  settings() { return readJson(this.p("codex.json"), {}); }
  saveSettings(s) { writeAtomic(this.p("codex.json"), JSON.stringify(s, null, 2)); }

  /** The index is a cache of page metadata. It is rebuilt when missing, empty or written by an older INDEX_VERSION (new fields). */
  index() {
    if (!this._index) {
      let list = readJson(this.p("index.json"), null);
      let ver = 0; try { ver = Number(fs.readFileSync(this.p("index.version"), "utf8")) || 0; } catch (e) { /* none */ }
      if (!Array.isArray(list) || !list.length || ver !== INDEX_VERSION || fs.existsSync(this.p("index.dirty"))) { list = this._rebuildIndexList(); this._index = new Map(list.map((m) => [m.id, m])); if (list.length) this.flushIndex(); }
      else this._index = new Map(list.map((m) => [m.id, m]));
    }
    return this._index;
  }

  _rebuildIndexList() {
    const out = [];
    const dir = this.p("pages");
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const pg = readJson(path.join(dir, f), null); if (pg && pg.id) out.push(toMeta(pg)); }
    return out;
  }

  flushIndex() {
    if (this._flushT) { clearTimeout(this._flushT); this._flushT = null; } Workspace._open.delete(this);
    writeAtomic(this.p("index.json"), JSON.stringify([...this.index().values()])); writeAtomic(this.p("index.version"), String(INDEX_VERSION));
    try { fs.unlinkSync(this.p("index.dirty")); } catch (e) { /* none */ }
  }
  /** Writing the whole index after every single save is wasteful while someone types: a quiet moment later is enough (and at the latest when the program ends). */
  flushIndexSoon(ms = 600) {
    // the browser build (Kodex online) has no process exit to hook: there the index is written at once, as before
    if (typeof process === "undefined" || typeof process.on !== "function" || typeof process.versions !== "object" || !process.versions.node) return this.flushIndex();
    if (this._flushT) return;
    try { fs.writeFileSync(this.p("index.dirty"), "1"); } catch (e) { /* the index is then only as fresh as the last full write */ } // a crash before the write below makes the next start rebuild the index
    const t = setTimeout(() => { this._flushT = null; try { this.flushIndex(); } catch (e) { /* the next save tries again */ } }, ms); if (t.unref) t.unref(); this._flushT = t;
    if (!Workspace._exitHook) { Workspace._exitHook = true; process.on("exit", () => { for (const w of Workspace._open) { try { if (w._flushT) w.flushIndex(); } catch (e) { /* ignore */ } } }); }
    Workspace._open.add(this);
  }

  // ---- ideas inbox: ideas.json = [{ id, text, doc, kind, group, source:{pageId,quote}|null, pageId|null, createdAt, updatedAt, done, doneAt }]. pageId null = the global inbox.
  // `doc` is rich text (the same ProseMirror JSON as a page); `text` is its plain-text form (search, copy, old clients).
  // ---- DC checks: workspace-level objects (src/dcCheck.js), one file
  dcChecks() { if (!this._dcc) { const l = readJson(this.p("dcchecks.json"), []); this._dcc = (Array.isArray(l) ? l : []).map((c) => DC.normalize(c)); } return this._dcc; }
  _saveDcc() { writeAtomic(this.p("dcchecks.json"), JSON.stringify(this._dcc, null, 1)); }
  getDcCheck(id) { return this.dcChecks().find((c) => c.id === id) || null; }
  /** Create or replace a check (the id decides). Returns the stored, normalised check. */
  saveDcCheck(raw) {
    const list = this.dcChecks(); const i = list.findIndex((c) => c.id === (raw && raw.id)); const old = i >= 0 ? list[i] : null; const now = new Date().toISOString();
    const c = DC.normalize({ ...raw, createdAt: old ? old.createdAt : (raw && raw.createdAt) || now, updatedAt: now }); if (old) list[i] = c; else list.push(c);
    this._saveDcc(); return c;
  }
  deleteDcCheck(id) { const list = this.dcChecks(); const i = list.findIndex((c) => c.id === id); if (i < 0) return false; list.splice(i, 1); this._saveDcc(); return true; }
  /** Pages that show each check: { checkId: [{ id, title }] } (a scan of all pages). */
  /** Results that are worked out from every page (checkbox lists, culture sections, DC check usage …) are kept until some page changes. */
  _memoPages(key, fn) { if (!this._memo) this._memo = new Map(); const hit = this._memo.get(key); if (hit) return hit.v; const v = fn(); this._memo.set(key, { v }); return v; }
  dcCheckUsage() { return this._memoPages("dcUsage", () => this._dcCheckUsage()); }
  _dcCheckUsage() {
    const out = {}; for (const m of this.listPages()) { const pg = this.getPage(m.id); if (!pg || !pg.doc) continue; for (const id of DC.checkIdsIn(pg.doc)) (out[id] = out[id] || []).push({ id: m.id, title: m.title }); }
    return out;
  }

  ideas() {
    if (!this._ideas) { const l = readJson(this.p("ideas.json"), []); this._ideas = Array.isArray(l) ? l : []; let fixed = false; for (const i of this._ideas) if (i && IT.normalize(i)) fixed = true; if (fixed) this._saveIdeas(); } // old ideas: one "group" text -> a list of tags
    return this._ideas;
  }
  _saveIdeas() { writeAtomic(this.p("ideas.json"), JSON.stringify(this._ideas, null, 1)); }
  /** Normalise what a client sent: { doc } or { text } -> { doc, text } or null when there is nothing in it. */
  _ideaContent({ doc, text }) {
    if (doc && doc.type === "doc" && Array.isArray(doc.content)) {
      const t = docText(doc).trim(); const media = JSON.stringify(doc).match(/"type":"(image|audio|embed|bookmark|pageLink|pageCard|databaseView|sharedBlock)"/);
      if (!t && !media) return null; return { doc, text: t.slice(0, 20000) };
    }
    const t = String(text == null ? "" : text).trim().slice(0, 20000); if (!t) return null;
    return { text: t, doc: { type: "doc", content: t.split(/\n+/).map((l) => (l ? { type: "paragraph", content: [{ type: "text", text: l }] } : { type: "paragraph" })) } };
  }
  /** Where an idea was captured: { pageId, quote } – the page that was open and (optionally) the first line of the selected text. */
  _ideaSource(src) {
    if (!src || !src.pageId || !this._validId(src.pageId)) return null;
    const quote = String(src.quote || "").replace(/\s+/g, " ").trim().slice(0, 160);
    return quote ? { pageId: String(src.pageId), quote } : { pageId: String(src.pageId) };
  }
  /** Tags ("groups") of an idea: free labels ("encounter", "Session 12 prep"), several per idea. Case-insensitive; an existing spelling wins, so "Encounter" and "encounter" are one tag. See src/ideaTags.js. */
  _canonGroups(input) {
    const known = new Map(); for (const i of this.ideas()) for (const t of IT.tagsOf(i)) if (!known.has(t.toLowerCase())) known.set(t.toLowerCase(), t);
    return IT.split(input).map((t) => known.get(t.toLowerCase()) || t);
  }
  _setTags(idea, tags) { idea.groups = tags; idea.group = IT.line(tags); }
  /** Rename a tag (or merge it into another); to "" removes the tag from its ideas. Returns how many ideas changed. */
  renameIdeaGroup(from, to) {
    const f = IT.split(from)[0]; if (!f) return 0; const t = this._canonGroups(to)[0] || ""; let n = 0;
    for (const i of this.ideas()) {
      const tags = IT.tagsOf(i); if (!tags.some((x) => x.toLowerCase() === f.toLowerCase())) continue;
      this._setTags(i, IT.split(tags.map((x) => (x.toLowerCase() === f.toLowerCase() ? t : x)))); n++;
    }
    if (n) this._saveIdeas(); return n;
  }
  addIdea({ text, doc, pageId = null, kind = "idea", source = null, group = "", groups = undefined } = {}) {
    const c = this._ideaContent({ text, doc }); if (!c) return null; const now = new Date().toISOString();
    const idea = { id: crypto.randomUUID(), text: c.text, doc: c.doc, pageId: pageId ? String(pageId) : null, kind: IDEA_KINDS.includes(kind) ? kind : "idea", groups: [], group: "", source: this._ideaSource(source), createdAt: now, updatedAt: now, done: false, doneAt: null };
    this._setTags(idea, this._canonGroups(groups !== undefined ? groups : group));
    this.ideas().push(idea); this._saveIdeas(); return idea;
  }
  updateIdea(id, patch = {}) {
    const idea = this.ideas().find((i) => i.id === id); if (!idea) return null;
    if ("doc" in patch || "text" in patch) { const c = this._ideaContent({ text: patch.text, doc: patch.doc }); if (c) { idea.text = c.text; idea.doc = c.doc; idea.updatedAt = new Date().toISOString(); } }
    if ("pageId" in patch) idea.pageId = patch.pageId ? String(patch.pageId) : null;
    if (IDEA_KINDS.includes(patch.kind)) idea.kind = patch.kind;
    if ("groups" in patch) this._setTags(idea, this._canonGroups(patch.groups)); else if ("group" in patch) this._setTags(idea, this._canonGroups(patch.group));
    if ("done" in patch) { idea.done = !!patch.done; idea.doneAt = idea.done ? new Date().toISOString() : null; }
    this._saveIdeas(); return idea;
  }
  deleteIdea(id) { const l = this.ideas(); const i = l.findIndex((x) => x.id === id); if (i < 0) return false; l.splice(i, 1); this._saveIdeas(); return true; }

  // ---- culture lore: lore.json = { version, entries: [{ id, title, text, page, quote, createdAt, updatedAt }] } (see src/lore.js). The whole Culture sections of the pages are read live.
  loreEntries() { if (!this._lore) { const l = readJson(this.p("lore.json"), {}); this._lore = (Array.isArray(l.entries) ? l.entries : []).filter((e) => e && e.id).map(LORE.normalizeEntry); } return this._lore; }
  _saveLore() { writeAtomic(this.p("lore.json"), JSON.stringify({ version: 1, entries: this._lore }, null, 1)); }
  /** Everything the Lore page shows: marked entries + the Culture sections of all pages (each with its page's title and type). */
  loreData() { return { entries: this.loreEntries(), sections: this._memoPages("loreSections", () => this._loreSections()) }; }
  _loreSections() {
    const sections = [];
    for (const m of this.listPages()) {
      const pg = this.getPage(m.id); if (!pg || !pg.doc) continue;
      for (const s of LORE.cultureSections(pg.doc)) sections.push({ id: `sec:${m.id}:${s.n}`, title: s.title, text: s.text, doc: s.doc, page: m.id });
    }
    return sections;
  }
  addLore(raw = {}) {
    const now = new Date().toISOString(); const page = raw.page && this._validId(raw.page) ? String(raw.page) : null;
    const e = LORE.normalizeEntry({ ...raw, page, id: raw.id && this._validId(raw.id) && !this.loreEntries().some((x) => x.id === raw.id) ? raw.id : crypto.randomUUID(), createdAt: raw.createdAt || now, updatedAt: now });
    this.loreEntries().push(e); this._saveLore(); return e;
  }
  updateLore(id, patch = {}) {
    const l = this.loreEntries(); const i = l.findIndex((x) => x.id === id); if (i < 0) return null;
    const merged = { ...l[i], ...patch, id, createdAt: l[i].createdAt, updatedAt: new Date().toISOString() };
    if ("text" in patch && !("doc" in patch)) merged.doc = null; // plain text typed in the dialog replaces the formatted version
    const e = LORE.normalizeEntry(merged); l[i] = e; this._saveLore(); return e;
  }
  deleteLore(id) { const l = this.loreEntries(); const i = l.findIndex((x) => x.id === id); if (i < 0) return null; const [e] = l.splice(i, 1); this._saveLore(); return e; } // marks left on the page of a deleted entry are ignored (and a restored one takes them up again)

  // ---- live links: marked blocks on a page (attribute xlink) drive a timeline event / a lore entry (src/xlink.js). Run after every page save.
  /** The page text is the source: when a marked group changed since the entry was built from it, the event / entry is updated. */
  _syncLinks(page) {
    if (!page || !page.doc) return;
    for (const g of XL.groups(page.doc)) {
      const h = XL.hash(g.blocks);
      if (g.kind === "tl") {
        const ev = this._tl().events.find((e) => e.id === g.id); if (!ev || !ev.origin || !ev.origin.link || ev.origin.page !== page.id || ev.origin.h === h) continue;
        const te = XL.timeEvent(g.blocks); const patch = { doc: te.body.length ? { type: "doc", content: te.body } : null, text: "", origin: { ...ev.origin, h } };
        if (te.title) patch.title = te.title; if (te.timed) { patch.at = te.at; patch.to = te.to; }
        this.updateEvent(ev.id, patch);
      } else {
        const en = this.loreEntries().find((e) => e.id === g.id); if (!en || !en.link || en.page !== page.id || en.h === h) continue;
        const ld = XL.loreDoc(g.blocks); this.updateLore(en.id, { doc: ld.doc, quote: (ld.text.split("\n")[0] || "").slice(0, 120), link: true, h });
      }
    }
  }

  // ---- to-do lists: todos.json (see src/todos.js). A missing file = the default work kinds and templates (written with the first change).
  todos() { if (!this._todos) this._todos = TODO.normalize(readJson(this.p("todos.json"), null)); return this._todos; }
  _saveTodos() { const f = this.p("todos.json"); if (fs.existsSync(f)) this._snapshot("todos", f, { everyMs: 5 * 60 * 1000, keep: 20 }); writeAtomic(f, JSON.stringify(this._todos, null, 1)); }
  /** Apply a list of operations (src/todos.js applyOps) and save once. Returns the whole document. */
  todoOps(ops) { const d = this.todos(); TODO.applyOps(d, Array.isArray(ops) ? ops : []); this._saveTodos(); return d; }
  /** The to-do checkboxes written in pages: [{ id, title, tasks: [{ key, text, checked }] }] (only pages that have any). */
  pageTasks() { return this._memoPages("pageTasks", () => this._pageTasks()); }
  _pageTasks() {
    const out = []; for (const m of this.listPages()) { if (m.kind === "database") continue; const pg = this.getPage(m.id); if (!pg) continue; const tasks = TODO.pageTasks(pg.doc); if (tasks.length) out.push({ id: m.id, title: m.title || "Untitled", type: m.type, tasks }); }
    return out;
  }
  /** Gives every Dialog section of a page that has no key yet its stable key (`kkey`, d_…): the export needs it to find a dialog again. Returns how many were given. Nothing visible changes. */
  ensureDialogKeys(pageId) {
    const pg = this.getPage(pageId); if (!pg || !pg.doc) return 0; let n = 0;
    (function walk(node) { if (!node) return; if (node.type === "toggle" && node.attrs && node.attrs.role === "dialog" && !node.attrs.kkey) { node.attrs = { ...node.attrs, kkey: "d_" + Math.random().toString(36).slice(2, 10) }; n++; } for (const c of node.content || []) walk(c); })(pg.doc);
    if (n) { pg.updatedAt = new Date().toISOString(); this.savePage(pg); }
    return n;
  }
  setPageTask(pageId, key, checked) { const pg = this.getPage(pageId); if (!pg || !TODO.setPageTask(pg.doc, key, checked)) return false; pg.updatedAt = new Date().toISOString(); this.savePage(pg); return true; }

  // ---- NPC names: names.json = { version, names: [{ id, name, folk: pageId|"", note, used, usedOn: pageId|null, createdAt }] }. `folk` = a page of type Folk ("" = unsorted).
  names() { if (!this._names) { const l = readJson(this.p("names.json"), {}); this._names = Array.isArray(l.names) ? l.names : []; } return this._names; }
  _saveNames() { writeAtomic(this.p("names.json"), JSON.stringify({ version: 1, names: this._names }, null, 1)); }
  /** Add names (an array, or text with one name per line / comma separated) to a folk. Duplicates inside the same folk are skipped. */
  addNames(input, folk = "") {
    const parts = (Array.isArray(input) ? input : String(input == null ? "" : input).split(/[\n,;]+/)).map((x) => String(x).replace(/\s+/g, " ").trim().slice(0, 80)).filter(Boolean);
    const f = folk && this._validId(folk) ? String(folk) : ""; const list = this.names(); const added = []; let skipped = 0; const now = new Date().toISOString();
    for (const name of parts) {
      if (list.some((n) => n.folk === f && n.name.toLowerCase() === name.toLowerCase())) { skipped++; continue; }
      const n = { id: crypto.randomUUID(), name, folk: f, note: "", used: false, usedOn: null, createdAt: now }; list.push(n); added.push(n);
    }
    if (added.length) this._saveNames(); return { added, skipped };
  }
  updateName(id, patch = {}) {
    const n = this.names().find((x) => x.id === id); if (!n) return null;
    if (typeof patch.name === "string" && patch.name.trim()) n.name = patch.name.replace(/\s+/g, " ").trim().slice(0, 80);
    if ("folk" in patch) n.folk = patch.folk && this._validId(patch.folk) ? String(patch.folk) : "";
    if (typeof patch.note === "string") n.note = patch.note.slice(0, 300);
    if ("used" in patch) { n.used = !!patch.used; n.usedOn = n.used && patch.usedOn && this._validId(patch.usedOn) ? String(patch.usedOn) : null; }
    this._saveNames(); return n;
  }
  /** One action for several names: "used" | "unused" | "move" (arg = folk id, "" = unsorted; a name the folk already has is merged away) | "delete". Returns { n, merged }. */
  bulkNames(ids, action, arg = "") {
    const set = new Set((ids || []).map(String)); const list = this.names(); const hit = list.filter((x) => set.has(x.id)); let n = 0, merged = 0;
    if (action === "used" || action === "unused") for (const x of hit) { x.used = action === "used"; x.usedOn = null; n++; }
    else if (action === "move") {
      const f = arg && this._validId(arg) ? String(arg) : "";
      for (const x of hit) { if (list.some((o) => o !== x && o.folk === f && o.name.toLowerCase() === x.name.toLowerCase())) { list.splice(list.indexOf(x), 1); merged++; } else x.folk = f; n++; }
    } else if (action === "delete") { for (const x of hit) list.splice(list.indexOf(x), 1); n = hit.length; }
    if (n) this._saveNames(); return { n, merged };
  }
  /** Apply a plan from nameList.planCollect: add used names, mark / move existing ones, release names of deleted pages. */
  applyCollect(plan) {
    const list = this.names(); const now = new Date().toISOString(); let added = 0, marked = 0, released = 0; const ok = (v) => (v && this._validId(v) ? String(v) : "");
    for (const id of plan.release || []) { const x = list.find((q) => q.id === id); if (x) { x.used = false; x.usedOn = null; released++; } }
    for (const m of plan.mark || []) { const x = list.find((q) => q.id === m.id); if (x) { x.used = true; x.usedOn = ok(m.usedOn) || null; x.folk = ok(m.folk); marked++; } }
    for (const a of plan.add || []) { const nm = String(a.name || "").replace(/\s+/g, " ").trim().slice(0, 80); if (!nm) continue; list.push({ id: crypto.randomUUID(), name: nm, folk: ok(a.folk), note: "", used: true, usedOn: ok(a.usedOn) || null, createdAt: now }); added++; }
    if (added || marked || released) this._saveNames(); return { added, marked, released };
  }
  deleteName(id) { const l = this.names(); const i = l.findIndex((x) => x.id === id); if (i < 0) return false; l.splice(i, 1); this._saveNames(); return true; }

  // ---- timelines: timelines.json = { version, timelines: [...], events: [...] }. Missing file = the two example timelines (written on the first change); any timeline can be deleted.
  _tl() {
    if (!this._timeline) {
      const raw = readJson(this.p("timelines.json"), null); const d = raw && typeof raw === "object" ? raw : {};
      let tls = (Array.isArray(d.timelines) ? d.timelines : []).map((t, i) => TL.normalizeTimeline(t, "timeline-" + (i + 1)));
      if (!raw) tls = TL.defaultTimelines(); // only a brand new workspace starts with the two examples; every timeline can be deleted afterwards
      const events = (Array.isArray(d.events) ? d.events : []).filter((e) => e && e.id).map((e) => TL.normalizeEvent(e, tls));
      // events taken off the timeline but still shown on pages (a page keeps its copy): { …event, off: { name, when } }
      const detached = (Array.isArray(d.detached) ? d.detached : []).filter((e) => e && e.id && !events.some((x) => x.id === e.id)).map((e) => ({ ...TL.normalizeEvent(e, tls), off: { name: String((e.off && e.off.name) || "").slice(0, 120), when: String((e.off && e.off.when) || "").slice(0, 160) } }));
      this._timeline = { timelines: tls, events, detached, players: TL.normalizePlayers(d.players) };
    }
    return this._timeline;
  }
  _saveTl() { this._text.clear(); const f = this.p("timelines.json"); if (fs.existsSync(f)) this._snapshot("timelines", f, { everyMs: 2 * 60 * 1000, keep: 30 }); writeAtomic(f, JSON.stringify({ version: 1, ...this._timeline }, null, 1)); }
  /** Everything the UI needs; `linked` = pages the event is tied to (picked ones + @mentions in its text). */
  timelineData() {
    const { timelines, events, players } = this._tl(); this._gcDetached(); const detached = this._tl().detached; const link = (e) => ({ ...e, linked: [...new Set([...e.pages, ...TL.mentionsOf(e.doc)])] });
    return { timelines, players, events: events.map(link), detached: detached.map(link) };
  }
  /** Pages that show this event: a timelineEvent block in their text, or the event names them (`pages`). -> [{ id, title }] */
  copiesOf(id) {
    const d = this._tl(); const ev = d.events.find((e) => e.id === id) || d.detached.find((e) => e.id === id); const out = new Map(); const idx = this.index();
    for (const pid of (ev && ev.pages) || []) { const m = idx.get(pid); if (m) out.set(pid, { id: pid, title: m.title || "Untitled" }); }
    for (const [pid, m] of idx) {
      if (out.has(pid)) continue; let raw; try { raw = fs.readFileSync(this.p("pages", pid + ".json"), "utf8"); } catch (e) { continue; } if (!raw.includes(id)) continue;
      let pg; try { pg = JSON.parse(raw); } catch (e) { continue; } if (TL.eventBlocksOf(pg.doc).includes(id)) out.set(pid, { id: pid, title: m.title || "Untitled" });
    }
    return [...out.values()];
  }
  /** Once per run: events that were taken off the timeline and are not shown anywhere any more can go (nobody can reach them). */
  _gcDetached() {
    if (this._gcDone) return; this._gcDone = true; const d = this._tl(); if (!d.detached.length) return;
    const keep = d.detached.filter((e) => this.copiesOf(e.id).length); if (keep.length !== d.detached.length) { d.detached = keep; this._saveTl(); }
  }
  /** The players that player-related events can name (each with a colour). Removed players are dropped from the events. */
  savePlayers(list) {
    const d = this._tl(); d.players = TL.normalizePlayers(list); const ids = new Set(d.players.map((p) => p.id));
    for (const e of d.events) e.players = (e.players || []).filter((x) => ids.has(x));
    this._saveTl(); return d.players;
  }
  _eventContent(raw) { const doc = raw.doc && raw.doc.type === "doc" ? raw.doc : null; return { doc, text: doc ? docText(doc).trim().slice(0, 20000) : str0(raw.text).slice(0, 20000) }; }
  addEvent(raw = {}) {
    const d = this._tl(); { const tl = d.timelines.find((t) => t.id === raw.timeline); const tr = tl && tl.tracks.find((t) => t.id === raw.track); if (tr && tr.type === "player" && !Array.isArray(raw.kinds)) raw = { ...raw, kinds: ["player"] }; } // a player track: new events are player-related unless said otherwise
    const c = this._eventContent(raw); const now = new Date().toISOString();
    const ev = TL.normalizeEvent({ ...raw, ...c, id: raw.id && this._validId(raw.id) && !d.events.some((e) => e.id === raw.id) ? raw.id : crypto.randomUUID(), createdAt: raw.createdAt || now, updatedAt: now }, d.timelines);
    this._cleanAfter(ev, d); d.events.push(ev); this._fixOrder(ev.timeline); this._saveTl(); return this.timelineData().events.find((e) => e.id === ev.id);
  }
  updateEvent(id, patch = {}) {
    const d = this._tl(); const old = d.events.find((e) => e.id === id);
    if (!old) { // an event that only lives on pages: same edits, it just stays off the timeline
      const j = d.detached.findIndex((e) => e.id === id); if (j < 0) return null; const o2 = d.detached[j]; const m2 = { ...o2, ...patch, id }; if ("doc" in patch || "text" in patch) Object.assign(m2, this._eventContent({ ...o2, ...patch }));
      d.detached[j] = { ...TL.normalizeEvent({ ...m2, createdAt: o2.createdAt, updatedAt: new Date().toISOString() }, d.timelines), off: o2.off }; this._saveTl(); return this.timelineData().detached.find((e) => e.id === id);
    }
    const merged = { ...old, ...patch, id }; if ("doc" in patch || "text" in patch) Object.assign(merged, this._eventContent({ ...old, ...patch }));
    const ev = TL.normalizeEvent({ ...merged, createdAt: old.createdAt, updatedAt: new Date().toISOString() }, d.timelines);
    this._cleanAfter(ev, d); d.events[d.events.indexOf(old)] = ev; this._fixOrder(ev.timeline); this._saveTl(); return this.timelineData().events.find((e) => e.id === id);
  }
  /** `after` ("starts when that event ends") must name another event of the same timeline. */
  _cleanAfter(ev, d) { if (ev.after && (ev.after === ev.id || !d.events.some((e) => e.id === ev.after && e.timeline === ev.timeline))) ev.after = null; if (!ev.after) ev.afterAt = null; }
  /** Deletes an event completely and returns it. */
  deleteEvent(id) { const r = this.removeEvent(id, { mode: "all" }); return r ? r.event : null; }
  /**
   * Removes an event. mode "timeline": it leaves the timeline, but when pages show it (a block or a link) it lives on there ("detached");
   * mode "all": it is gone everywhere. -> { event, detached (now only on pages), copies [{id,title}], restore } | null. `restore` + `event` are what `restoreEvent` needs.
   */
  removeEvent(id, { mode = "all" } = {}) {
    const d = this._tl(); const i = d.events.findIndex((e) => e.id === id); const j = i < 0 ? d.detached.findIndex((e) => e.id === id) : -1; if (i < 0 && j < 0) return null;
    const copies = this.copiesOf(id);
    if (i < 0) { const [ev] = d.detached.splice(j, 1); this._saveTl(); return { event: ev, detached: false, wasDetached: true, off: ev.off, copies, restore: null }; }
    const ev = d.events[i]; const tl = d.timelines.find((t) => t.id === ev.timeline); const off = { name: tl ? tl.name : "", when: tl ? TL.fmtRange(tl, ev, d.events.filter((e) => e.timeline === tl.id)) : "" };
    d.events.splice(i, 1); const restore = { current: null, after: [] };
    for (const t of d.timelines) if (t.current === id) { restore.current = { timeline: t.id, currentDay: t.currentDay == null ? null : t.currentDay }; t.current = null; t.currentDay = null; }
    for (const e of d.events) if (e.after === id) { restore.after.push({ id: e.id, after: e.after, afterAt: e.afterAt || null }); e.after = null; e.afterAt = null; }
    const keep = mode === "timeline" && copies.length > 0; if (keep) d.detached.push({ ...ev, off });
    this._saveTl(); return { event: ev, detached: keep, copies, off, restore };
  }
  /** Undo of removeEvent (also puts a detached event back on its timeline: `{ event: { id } }`). */
  restoreEvent(raw = {}) {
    const d = this._tl(); const src = raw.event; if (!src || !src.id) return null; const id = src.id;
    const cur = d.events.find((e) => e.id === id); if (cur) return this.timelineData().events.find((e) => e.id === id);
    const j = d.detached.findIndex((e) => e.id === id); let ev;
    if (j >= 0) { const { off, ...rest } = d.detached.splice(j, 1)[0]; ev = TL.normalizeEvent(rest, d.timelines); }
    else if (raw.detached) { d.detached.push({ ...TL.normalizeEvent({ ...src }, d.timelines), off: { name: String((raw.off && raw.off.name) || ""), when: String((raw.off && raw.off.when) || "") } }); this._saveTl(); return this.timelineData().detached.find((e) => e.id === id); }
    else ev = TL.normalizeEvent({ ...src }, d.timelines);
    this._cleanAfter(ev, d); d.events.push(ev); const rs = raw.restore || {};
    if (rs.current && rs.current.timeline) { const t = d.timelines.find((x) => x.id === rs.current.timeline); if (t && ev.timeline === t.id && !t.current) { t.current = id; t.currentDay = rs.current.currentDay == null ? null : rs.current.currentDay; } }
    for (const a of rs.after || []) { const e = d.events.find((x) => x.id === a.id); if (e && !e.after && a.after === id) { e.after = id; e.afterAt = a.afterAt || null; } }
    this._fixOrder(ev.timeline); this._saveTl(); return this.timelineData().events.find((e) => e.id === id);
  }
  /** Equal steps only make sense when the values stay apart: renumber an ordinal timeline whose insertions squeezed together. */
  _fixOrder(tlId) {
    const d = this._tl(); const tl = d.timelines.find((t) => t.id === tlId); if (!tl || tl.scale !== "ordinal") return;
    const evs = d.events.filter((e) => e.timeline === tlId); if (!TL.needsRenumber(evs)) return;
    const m = TL.renumber(evs); const r = TL.ranks(evs);
    const rk = (v) => Math.max(1, r.filter((x) => x <= v).length); for (const g of tl.ranges || []) { g.from = rk(g.from); g.to = Math.max(g.from, rk(g.to)); }
    for (const e of evs) { if (e.to != null) { const k = r.filter((v) => v <= e.to).length; e.to = k; } e.at = m[e.id]; if (e.to != null && e.to <= e.at) e.to = null; }
  }
  saveTimeline(id, patch = {}) {
    const d = this._tl(); const old = d.timelines.find((t) => t.id === id); if (!old) return null;
    const next = TL.normalizeTimeline({ ...old, ...patch, id, kind: old.kind }, id);
    if (next.current && !d.events.some((e) => e.id === next.current && e.timeline === id)) next.current = null;
    if (!next.current || (patch.current !== undefined && patch.current !== old.current && patch.currentDay === undefined)) next.currentDay = null; // a new playhead milestone without a day = the playhead sits at its start
    d.timelines[d.timelines.indexOf(old)] = next;
    for (const e of d.events) if (e.timeline === id && !next.tracks.some((t) => t.id === e.track)) e.track = next.tracks[0].id; // events of a removed track move to the first one
    for (const e of d.events) if (e.timeline === id && e.sub) { const t = next.tracks.find((x) => x.id === e.track); if (!t || !(t.subs || []).some((x) => x.id === e.sub)) e.sub = null; } // events of a removed subtrack go back to the main row
    this._saveTl(); return next;
  }
  createTimeline({ name, kind = "history", unit } = {}) {
    const d = this._tl(); let base = TL.slug(name) || "timeline", id = base, k = 2; while (d.timelines.some((t) => t.id === id)) id = base + "-" + k++;
    const t = TL.normalizeTimeline({ id, name, kind, unit }, id); d.timelines.push(t); this._saveTl(); return t;
  }
  deleteTimeline(id) {
    const d = this._tl(); const i = d.timelines.findIndex((t) => t.id === id); if (i < 0) return { ok: false, error: "no such timeline" };
    const events = d.events.filter((e) => e.timeline === id); d.timelines.splice(i, 1); d.events = d.events.filter((e) => e.timeline !== id); this._saveTl(); return { ok: true, events };
  }

  listPages() { return [...this.index().values()]; }

  getPage(id) {
    if (!/^[0-9a-zA-Z-]+$/.test(String(id))) return null;
    return readJson(this.p("pages", id + ".json"), null);
  }

  /** Save a page. Takes a rolling snapshot of the previous version first. */
  savePage(page, { flush = true } = {}) {
    if (!page || !page.id || !/^[0-9a-zA-Z-]+$/.test(String(page.id))) throw new Error("page needs a valid id");
    const file = this.p("pages", page.id + ".json");
    if (fs.existsSync(file)) this._snapshot(page.id, file);
    page.updatedAt = page.updatedAt || new Date().toISOString();
    if (page.type === "collection") this._syncRoute(page);
    writeAtomic(file, JSON.stringify(page));
    const was = this.index().get(page.id);
    this.index().set(page.id, toMeta(page));
    this._text.delete(page.id); this._memo = null;
    if (was && was.title !== page.title && (page.type === "folk" || page.type === "monster")) this._text.clear(); // pages that name this one as their Race carry its title in their search text
    if (flush) this.flushIndexSoon();
    try { this._syncLinks(page); } catch (e) { /* a broken link must never stop a save */ }
    return page;
  }

  /** The places on a collection's route are kept as relations named "Route", so the collection shows up on those places. Everything else is left alone. */
  _syncRoute(page) {
    const set = ENC.setOf(page.doc); const ids = set && set.route ? ENC.routePlaceIds(set.route) : [];
    const keep = (page.relations || []).filter((r) => r.name !== "Route");
    const idx = this.index(); const title = (id) => { const m = idx.get(id); return m ? m.title : ""; };
    page.relations = [...keep, ...ids.map((id) => ({ name: "Route", id, title: title(id) }))];
  }

  /**
   * Move pages in the sidebar tree: under `parentId` (null = top level), before the sibling `beforeId` (null = at the end).
   * Cannot move a page into itself or into one of its own sub pages. Only parentId / order change; returns the moved metas (null when nothing was allowed).
   */
  movePages(ids, parentId = null, beforeId = null) {
    const idx = this.index(); const all = [...idx.values()];
    const want = [...new Set(ids)].filter((id) => idx.has(id) && idx.get(id).kind !== "row");
    // sub pages of a moved page travel with it anyway: only the topmost selected pages are moved
    const parentOf = (id) => (idx.get(id) || {}).parentId || null;
    const inside = (id, anc) => { for (let p = parentOf(id), n = 0; p && n < 1000; p = parentOf(p), n++) if (p === anc) return true; return false; };
    const move = want.filter((id) => !want.some((o) => o !== id && inside(id, o)));
    if (parentId && (!idx.has(parentId) || move.includes(parentId) || move.some((id) => inside(parentId, id)))) return null;
    if (!move.length) return null;
    const cmp = (a, b) => (a.order || 0) - (b.order || 0) || String(a.title).localeCompare(String(b.title));
    const sibs = all.filter((m) => (m.parentId || null) === (parentId || null) && m.kind !== "row" && !move.includes(m.id)).sort(cmp);
    let at = beforeId ? sibs.findIndex((m) => m.id === beforeId) : -1; if (at < 0) at = sibs.length;
    const prev = sibs[at - 1], next = sibs[at];
    let lo = prev ? (prev.order || 0) : null, hi = next ? (next.order || 0) : null; const n = move.length; let orders;
    if (lo !== null && hi !== null && hi - lo < 1e-6 * (n + 1) || (lo !== null && hi !== null && hi <= lo)) { // no room between the neighbours (equal orders): number the siblings again
      const seq = [...sibs.slice(0, at), ...move.map((id) => idx.get(id)), ...sibs.slice(at)]; const stamp = Date.now(); const upd = new Map(seq.map((m, i) => [m.id, stamp + i * 1000]));
      for (const m of sibs) { const pg = this.getPage(m.id); if (pg) { pg.order = upd.get(m.id); this.savePage(pg, { flush: false }); } }
      orders = move.map((id) => upd.get(id));
    } else {
      if (lo === null && hi === null) { lo = Date.now(); hi = lo + (n + 1) * 1000; } else if (lo === null) lo = hi - (n + 1) * 1000; else if (hi === null) hi = lo + (n + 1) * 1000;
      orders = move.map((_, i) => lo + ((hi - lo) * (i + 1)) / (n + 1));
    }
    const out = [];
    move.forEach((id, i) => { const pg = this.getPage(id); if (!pg) return; this.snapshotPage(id); pg.parentId = parentId || null; pg.order = orders[i]; this.savePage(pg, { flush: false }); out.push(id); });
    this.flushIndex(); return out;
  }

  /** A snapshot of the saved page right now (before an import changes it), regardless of the rolling interval. */
  snapshotPage(id) { const f = this.p("pages", id + ".json"); if (fs.existsSync(f)) this._snapshot(id, f, { everyMs: 0 }); }

  _snapshot(id, file, { everyMs = BACKUP_EVERY_MS, keep = BACKUP_KEEP } = {}) {
    try {
      const dir = this.p("backups", id);
      const existing = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
      const last = existing[existing.length - 1];
      if (last && Date.now() - Number(last.split(".")[0]) < everyMs) return;
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(file, path.join(dir, Date.now() + ".json"));
      for (const old of existing.slice(0, Math.max(0, existing.length + 1 - keep))) fs.unlinkSync(path.join(dir, old));
    } catch (e) { /* a failed backup must never block saving */ }
  }

  /** The page and every sub page below it (page tree, `parentId`). */
  subtree(id) {
    const idx = this.index(); if (!idx.has(id)) return [];
    const kids = new Map(); for (const m of idx.values()) if (m.parentId) { if (!kids.has(m.parentId)) kids.set(m.parentId, []); kids.get(m.parentId).push(m.id); }
    const out = [], seen = new Set(); const walk = (x) => { if (seen.has(x)) return; seen.add(x); out.push(x); for (const k of kids.get(x) || []) walk(k); }; walk(id);
    return out;
  }

  /** What deleting a page would touch (for the confirmation): sub pages, places inside it, ideas attached to it. */
  trashPreview(id) {
    const idx = this.index(); const m = idx.get(id); if (!m) return null;
    const ids = this.subtree(id); const set = new Set(ids);
    return { id, ids, title: m.title, pages: ids.length, subPages: ids.length - 1, places: [...idx.values()].filter((x) => !set.has(x.id) && set.has(x.placeParent)).length, ideas: this.ideas().filter((i) => set.has(i.pageId)).length };
  }

  /**
   * Move a page and its sub pages to the trash. Nothing is ever deleted for good by the app (see purgeTrash).
   * Places that were inside a deleted place become "unsorted"; ideas attached to the pages go back to the Inbox.
   * Returns { ids, root } or null.
   */
  trashPage(id) {
    const ids = this.subtree(id); if (!ids.length) return null;
    const set = new Set(ids); const now = new Date().toISOString();
    fs.mkdirSync(this.p("trash"), { recursive: true });
    // places inside a deleted place lose their parent (and show up in the Atlas as unsorted)
    for (const m of [...this.index().values()]) if (!set.has(m.id) && set.has(m.placeParent)) { const pg = this.getPage(m.id); if (pg) { pg.placeParent = null; pg.placed = false; this.savePage(pg, { flush: false }); } }
    for (const x of ids) {
      const file = this.p("pages", x + ".json"); const pg = readJson(file, null); if (!pg) continue;
      pg.trashedAt = now; pg.trashRoot = id;
      writeAtomic(this.p("trash", x + ".json"), JSON.stringify(pg)); fs.unlinkSync(file);
      this.index().delete(x); this._text.delete(x); this._memo = null;
    }
    let moved = 0; for (const i of this.ideas()) if (set.has(i.pageId)) { i.pageId = null; moved++; } if (moved) this._saveIdeas();
    this.flushIndex();
    return { ids, root: id };
  }

  /** Pages in the trash, one row per deleted page (with the sub pages that went with it). */
  trashList() {
    const dir = this.p("trash"); if (!fs.existsSync(dir)) return [];
    const all = []; for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const pg = readJson(path.join(dir, f), null); if (pg && pg.id) all.push(pg); }
    const count = new Map(); for (const pg of all) count.set(pg.trashRoot || pg.id, (count.get(pg.trashRoot || pg.id) || 0) + 1);
    return all.filter((pg) => (pg.trashRoot || pg.id) === pg.id).map((pg) => ({ ...toMeta(pg), trashedAt: pg.trashedAt || null, pages: count.get(pg.id) || 1 })).sort((a, b) => String(b.trashedAt).localeCompare(String(a.trashedAt)));
  }
  _trashed(root) { const dir = this.p("trash"); if (!fs.existsSync(dir)) return []; const out = []; for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const pg = readJson(path.join(dir, f), null); if (pg && pg.id && (pg.trashRoot || pg.id) === root) out.push(pg); } return out; }

  /** Put a deleted page (and the sub pages deleted with it) back. If its parent is gone too it moves to the top level. */
  restorePage(root) {
    const list = this._trashed(root); if (!list.length) return null;
    for (const pg of list) {
      delete pg.trashedAt; delete pg.trashRoot;
      if (pg.id === root && pg.parentId && !this.index().has(pg.parentId) && !list.some((x) => x.id === pg.parentId)) pg.parentId = null;
      if (pg.placeParent && !this.index().has(pg.placeParent) && !list.some((x) => x.id === pg.placeParent)) { pg.placeParent = null; pg.placed = false; }
      this.savePage(pg, { flush: false }); try { fs.unlinkSync(this.p("trash", pg.id + ".json")); } catch (e) { /* gone */ }
    }
    this.flushIndex(); return list.map((x) => x.id);
  }

  /** Delete a trashed page for good (only ever called from the Trash view after a confirmation). */
  purgeTrash(root) {
    const list = this._trashed(root); for (const pg of list) { try { fs.unlinkSync(this.p("trash", pg.id + ".json")); } catch (e) { /* gone */ } }
    return list.length;
  }

  // ---- synced blocks: synced/<id>.json = { id, name, doc, createdAt, updatedAt }. Every save keeps a rolling snapshot (backups/synced-<id>/).
  _validId(id) { return /^[0-9a-zA-Z-]+$/.test(String(id)); }
  getSynced(id) { return this._validId(id) ? readJson(this.p("synced", id + ".json"), null) : null; }
  /** Pages (live ones) that use a block. */
  syncedRefs(id) { return [...this.index().values()].filter((m) => (m.synced || []).includes(id)).map((m) => m.id); }
  /** Pages in the trash that still use a block (restoring them brings the reference back, so the block must stay). */
  _trashRefs(id) { const dir = this.p("trash"); if (!fs.existsSync(dir)) return []; const out = []; for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const pg = readJson(path.join(dir, f), null); if (pg && refsOf(pg.doc).includes(id)) out.push(pg.id); } return out; }
  syncedList() {
    const dir = this.p("synced"); if (!fs.existsSync(dir)) return [];
    const uses = new Map(); for (const m of this.index().values()) for (const sid of m.synced || []) { if (!uses.has(sid)) uses.set(sid, []); uses.get(sid).push(m.id); }
    const out = []; for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const b = readJson(path.join(dir, f), null); if (b && b.id) out.push({ id: b.id, name: b.name || "", updatedAt: b.updatedAt, createdAt: b.createdAt, text: docText(b.doc).trim().slice(0, 200), refs: uses.get(b.id) || [] }); }
    return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  createSynced({ doc, name = "" } = {}) {
    const id = crypto.randomUUID(); const now = new Date().toISOString();
    const b = { id, name: String(name || "").slice(0, 120), doc: doc && doc.type === "doc" && Array.isArray(doc.content) && doc.content.length ? doc : { type: "doc", content: [{ type: "paragraph" }] }, createdAt: now, updatedAt: now };
    writeAtomic(this.p("synced", id + ".json"), JSON.stringify(b)); return b;
  }
  saveSynced(id, { doc, name } = {}) {
    const b = this.getSynced(id); if (!b) return null; const file = this.p("synced", id + ".json");
    if (doc && doc.type === "doc" && Array.isArray(doc.content)) { this._snapshot("synced-" + id, file, { everyMs: SYNCED_BACKUP_EVERY_MS, keep: 40 }); b.doc = doc.content.length ? doc : { type: "doc", content: [{ type: "paragraph" }] }; }
    if (typeof name === "string") b.name = name.slice(0, 120);
    b.updatedAt = new Date().toISOString(); writeAtomic(file, JSON.stringify(b));
    for (const pid of this.syncedRefs(id)) this._text.delete(pid); // search text of the pages that show it
    return b;
  }
  /** Earlier versions of a block (each save keeps the state before it), newest first: [{ t, text }]. */
  syncedVersions(id) {
    if (!this._validId(id)) return []; const dir = this.p("backups", "synced-" + id); if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).sort().reverse().map((f) => { const v = readJson(path.join(dir, f), null); return v && v.doc ? { t: Number(f.split(".")[0]), text: docText(v.doc).trim().slice(0, 400) } : null; }).filter(Boolean);
  }
  /** Bring an earlier version back. The current content is kept as a version first, so a restore can be undone by restoring again. */
  restoreSynced(id, t) {
    const b = this.getSynced(id); if (!b || !/^\d+$/.test(String(t))) return null;
    const snap = readJson(this.p("backups", "synced-" + id, t + ".json"), null); if (!snap || !snap.doc) return null;
    const file = this.p("synced", id + ".json"); this._snapshot("synced-" + id, file, { everyMs: 0, keep: 40 });
    b.doc = snap.doc; b.updatedAt = new Date().toISOString(); writeAtomic(file, JSON.stringify(b));
    for (const pid of this.syncedRefs(id)) this._text.delete(pid);
    return b;
  }
  /** Give every page that uses the block its own copy of the content (live pages and pages in the trash). The block itself stays, unused. */
  unsyncAll(id) {
    const b = this.getSynced(id); if (!b) return null; let pages = 0, nodes = 0;
    for (const pid of this.syncedRefs(id)) { const pg = this.getPage(pid); if (!pg) continue; const r = inlineSynced(pg.doc, id, b.doc); if (r.n) { pg.doc = r.doc; this.savePage(pg, { flush: false }); pages++; nodes += r.n; } }
    const dir = this.p("trash"); if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const pg = readJson(path.join(dir, f), null); if (pg && refsOf(pg.doc).includes(id)) { pg.doc = inlineSynced(pg.doc, id, b.doc).doc; writeAtomic(path.join(dir, f), JSON.stringify(pg)); pages++; } }
    this.flushIndex(); return { pages, nodes };
  }

  /** Delete a block for good – only when no page (live or in the trash) uses it. Snapshots in backups/ stay. */
  deleteSynced(id) {
    const b = this.getSynced(id); if (!b) return { ok: false, error: "no such block" };
    const refs = this.syncedRefs(id), trashed = this._trashRefs(id);
    if (refs.length || trashed.length) return { ok: false, error: "in use", refs, trashed };
    fs.unlinkSync(this.p("synced", id + ".json")); return { ok: true };
  }

  /** Store a file content-addressed. Returns the workspace-relative path used in documents. */
  addAsset(buffer, name) {
    const hash = crypto.createHash("sha1").update(buffer).digest("hex").slice(0, 10);
    const safe = String(name || "file").replace(/[^\w.\-()+ ]+/g, "_").slice(-80);
    const rel = "assets/" + hash + "-" + safe;
    const abs = this.p(rel);
    if (!fs.existsSync(abs)) writeAtomic(abs, buffer);
    return rel;
  }

  assetPath(rel) {
    const abs = path.resolve(this.dir, rel);
    return abs.startsWith(this.p("assets") + path.sep) ? abs : null;
  }

  /** Plain text of every page, for search. Built lazily and cached until the page changes. */
  textOf(id, docText) {
    if (!this._text.has(id)) {
      const pg = this.getPage(id);
      const evText = pg ? TL.eventBlocksOf(pg.doc).map((eid) => { const e = this._tl().events.find((x) => x.id === eid) || this._tl().detached.find((x) => x.id === eid); return e ? e.title + "\n" + e.text : ""; }).join("\n") : ""; // events written into the page as blocks
      // the profile fields count as text too: the race (a Folk / Monster page, by its current title) and the properties (Age, …)
      const idx = pg ? this.index() : null; const race = pg ? (pg.relations || []).filter((r) => r.name === "Race").map((r) => "Race: " + ((idx.get(r.id) || {}).title || r.title || "")).join("\n") : "";
      const props = pg ? (pg.props || []).map((x) => { const v = Array.isArray(x.value) ? x.value.join(", ") : x.value == null ? "" : String(x.value); return v ? x.name + ": " + v : ""; }).filter(Boolean).join("\n") : "";
      this._text.set(id, pg ? (pg.title + "\n" + race + (race ? "\n" : "") + props + (props ? "\n" : "") + docText(expandSynced(pg.doc, (sid) => this.getSynced(sid))) + "\n" + evText).toLowerCase() : "");
    }
    return this._text.get(id);
  }
}

Workspace._open = new Set(); // workspaces with an index write waiting
module.exports = { Workspace, writeAtomic, readJson, toMeta };
