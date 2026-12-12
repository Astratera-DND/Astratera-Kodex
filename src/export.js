/**
 * Kurator export: a location with its sub-places and the NPCs that are there, as one self-describing package.
 *
 *   { format: "astratera-kodex-export", version: 1, source, options, root, groups: [places], entities: [...], checkpoints?, assets: [...] }
 *
 * Everything an importer needs is already worked out: sections by role (markdown + plain text), the page text outside the sections, the stat block
 * in Kurator's own format (`characterCard.statblock`), where an NPC lives (place path), properties, tags, pictures, deep links back to Kodex.
 * Synced blocks are expanded, page cards / timeline blocks / stat blocks are written out as text. Timeline milestones are NOT included unless asked for.
 * Pure (no file access): the workspace is reached through a small adapter, see `buildPackage`. CommonJS like the other shared modules.
 */
const { expandSynced } = require("./synced");
const { extractSections, mergeRoles, isSection, isHidden, textOf } = require("./editor/roles");
const { isPlace, descendants, presentHere } = require("./places");
const { findStatBlocks, toKurator, statBlockMarkdown, statBlockText } = require("./statblock");
const { summaryOf } = require("./pagecard");
const TL = require("./timeline");
const { writeZip } = require("./zip");
const KM = require("./kuratorMap");
const DCM = require("./dcCheck");
const QT = require("./quotes");
const ENC = require("./encounters");
/** Plain text with its line breaks kept (a Shift+Enter is one \n, a new paragraph a blank line) – only the clutter around them goes. */
const keepBreaks = (t) => String(t || "").replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const TG = require("./toggles");

const crypto = require("crypto");
const FORMAT = "astratera-kodex-export"; const VERSION = 2; // v2 (additive): schema, app, scope, updatedAt, section hashes, profile, presentHere / children, image, kuratorId, assets as objects
const sha1 = (s) => crypto.createHash("sha1").update(String(s == null ? "" : s)).digest("hex");

const DEFAULTS = Object.freeze({
  subPlaces: true,          // also the places inside the chosen one (districts, venues …)
  residents: true,          // the pages whose Location is one of those places
  types: ["npc"],           // which page types count as residents (["*"] = every type)
  cards: true,              // pages shown as page cards inside the places count as residents too
  hidden: true,             // keep the sections that are hidden from players (Secrets …) – flagged `hidden: true`; off = leave them out
  exclude: [],              // page ids the user unticked
  checkpoints: { enabled: false, timeline: null, scope: "all" }, // timeline milestones as checkpoints: OFF by default
});

function normOptions(o) {
  o = o || {}; const c = o.checkpoints || {};
  const types = Array.isArray(o.types) && o.types.length ? o.types.map(String) : DEFAULTS.types.slice();
  return {
    subPlaces: o.subPlaces !== false, residents: o.residents !== false, types, cards: o.cards !== false, hidden: o.hidden !== false,
    exclude: Array.isArray(o.exclude) ? o.exclude.map(String) : [],
    checkpoints: { enabled: c.enabled === true, timeline: c.timeline ? String(c.timeline) : null, scope: c.scope === "linked" ? "linked" : "all" },
  };
}

/** The kind an importer should make of a page type. */
function kindOf(type) {
  if (isPlace(type)) return "location";
  if (["npc", "villain", "player"].includes(type)) return "npc";
  if (type === "monster") return "creature";
  if (type === "encounter") return "encounter"; // a travelling encounter (Kodex library) – Kurator gets its own section for them
  if (type === "collection") return "collection"; // an encounter collection: not an entity, travels as `encounterCollections`
  if (type === "battle") return "battle"; // battles stay in Kodex
  if (["item", "artifact", "material"].includes(type)) return "item";
  if (["faction", "folk", "ship", "class"].includes(type)) return type;
  return "note";
}

// ------------------------------------------------------------------------------------------------- text of a document
const escMd = (s) => String(s).replace(/([\\`*_[\]])/g, "\\$1");
const indent = (s, pad, skipFirst = false) => String(s).split("\n").map((l, i) => (i === 0 && skipFirst ? l : l ? pad + l : l)).join("\n");

/**
 * Render a document (ProseMirror JSON) as Markdown or plain text. ctx: { mention(id), image(src), card(id) -> { title, summary } | null,
 * event(id) -> { title, when, text, doc } | null, eventsOfPage() -> [{ title, when }], skipStat }.
 */
function renderDoc(doc, ctx = {}, mode = "md") {
  const md = mode === "md"; const c = { mention() {}, speaker: () => "", check: () => null, image() {}, card: () => null, event: () => null, eventsOfPage: () => [], ...ctx };
  const wrap = (t, l, r) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); return m[2] ? m[1] + l + m[2] + r + m[3] : t; };
  const inline = (nodes) => (nodes || []).map((n) => {
    if (n.type === "text") {
      let t = md ? escMd(n.text || "") : n.text || ""; if (!md) return t;
      const marks = (n.marks || []).map((m) => m.type);
      if (marks.includes("code")) t = wrap(n.text || "", "`", "`");
      for (const m of n.marks || []) {
        if (m.type === "link" && m.attrs && m.attrs.href) t = wrap(t, "[", "](" + m.attrs.href + ")");
      }
      if (marks.includes("bold")) t = wrap(t, "**", "**"); if (marks.includes("italic")) t = wrap(t, "*", "*"); if (marks.includes("strike")) t = wrap(t, "~~", "~~");
      return t;
    }
    if (n.type === "hardBreak") return md ? "  \n" : "\n";
    if (n.type === "dcCheck") { const id = n.attrs && n.attrs.id; const ch = id ? c.check(id) : null; if (!id) return ""; const lab = ch ? ch.label : "DC check"; return md ? `[DC check: ${String(lab).replace(/[\[\]]/g, "")}](kodex-check:${id})` : "DC check: " + lab; } // the same marker Kurator maps to / from [[DCCHECK:id]]
    if (n.type === "formula") return (n.attrs && n.attrs.text) || "";
    if (n.type === "cultureRef") return (n.attrs && n.attrs.title) || "";
    if (n.type === "pageMention") { const id = n.attrs && n.attrs.id; if (id) c.mention(id); const l = (n.attrs && n.attrs.label) || ""; return md && id ? `[${escMd(l)}](kodex:${id})` : l; }
    return textOf(n);
  }).join("");
  const blocks = (nodes, o = {}) => (nodes || []).map((n) => block(n, o)).filter((s) => s !== "" && s != null).join("\n\n");
  const listOf = (n, o) => (n.content || []).map((li, i) => {
    const kids = li.content || []; const bullet = n.type === "orderedList" ? `${((n.attrs && n.attrs.start) || 1) + i}. ` : n.type === "taskList" ? (md ? (li.attrs && li.attrs.checked ? "- [x] " : "- [ ] ") : (li.attrs && li.attrs.checked ? "[x] " : "[ ] ")) : md ? "- " : "• ";
    const lvl = (li.attrs && li.attrs.level) || 0; const f0 = kids[0] ? block(kids[0], o) : ""; const first = f0 && md && lvl ? "#".repeat(lvl) + " " + f0 : f0; const rest = kids.slice(1).map((k) => block(k, o)).filter(Boolean).join("\n");
    return bullet + indent(first, " ".repeat(bullet.length), true) + (rest ? "\n" + indent(rest, " ".repeat(bullet.length)) : "");
  }).join("\n");
  const cellText = (cell) => blocks(cell.content).replace(/\s*\n+\s*/g, " ").replace(/\|/g, "\\|");
  function block(n, o) {
    switch (n.type) {
      case "paragraph": return inline(n.content);
      case "dialogMarker": { // where a Dialog section sits on a place: its lines are their own topic `kodex-dialog:<key>`, here is only the marker
        const who = n.attrs && n.attrs.who ? String(c.speaker(n.attrs.who) || "") : ""; const key = (n.attrs && n.attrs.key) || "";
        return md ? `[Dialog${who ? ": " + escMd(who) : ""}](kodex-dialog:${key})` : "Dialog" + (who ? ": " + who : "");
      }
      case "heading": return md ? "#".repeat(Math.min(6, (n.attrs && n.attrs.level) || 1)) + " " + inline(n.content) : inline(n.content);
      case "bulletList": case "orderedList": case "taskList": return listOf(n, o);
      case "blockquote": return indent(blocks(n.content, o), "> ").replace(/^(?=.)/gm, (m, off, str) => m).split("\n").map((l) => (l.startsWith("> ") ? l : l ? "> " + l : ">")).join("\n");
      case "codeBlock": { const t = textOf(n); return md ? "```" + ((n.attrs && n.attrs.language) || "") + "\n" + t + "\n```" : t; }
      case "horizontalRule": return md ? "---" : "———";
      case "table": {
        const rows = (n.content || []).map((r) => (r.content || []).map(cellText)); if (!rows.length) return "";
        if (!md) return rows.map((r) => r.join(" | ")).join("\n");
        const w = Math.max(...rows.map((r) => r.length)); const pad = (r) => Array.from({ length: w }, (_, i) => r[i] || "");
        return ["| " + pad(rows[0]).join(" | ") + " |", "|" + " --- |".repeat(w), ...rows.slice(1).map((r) => "| " + pad(r).join(" | ") + " |")].join("\n");
      }
      case "toggle": {
        const kids = n.content || []; const ck = n.attrs && (n.attrs.check === true ? "☑ " : n.attrs.check === false ? "☐ " : ""); const title = ck + inline((kids[0] && kids[0].content) || []); const lvl = (n.attrs && n.attrs.level) || 0; const rest = blocks(kids.slice(1), o);
        const head = md ? (lvl ? "#".repeat(lvl) + " " + title : title ? "**" + title + "**" : "") : title; return [head, rest].filter(Boolean).join("\n\n");
      }
      case "columnList": return blocks((n.content || []).flatMap((col) => col.content || []), o);
      case "column": return blocks(n.content, o);
      case "callout": { const t = blocks(n.content, o); const ic = (n.attrs && n.attrs.icon) || ""; return indent((ic ? ic + " " : "") + t, "> ", true).replace(/^(?!> )/, "> "); }
      case "image": { const src = n.attrs && n.attrs.src; if (src) c.image(src); const alt = (n.attrs && (n.attrs.alt || n.attrs.caption)) || ""; const cap = n.attrs && n.attrs.caption; return md ? (src ? `![${escMd(alt)}](${src})` : "") + (cap ? `\n*${escMd(cap)}*` : "") : `[Image${alt ? ": " + alt : ""}]`; }
      case "audio": case "file": { const a = n.attrs || {}; if (a.src) c.image(a.src); return md ? `[${escMd(a.name || a.src || "file")}](${a.src || ""})` : `[${n.type === "audio" ? "Audio" : "File"}: ${a.name || a.src || ""}]`; }
      case "embed": { const u = (n.attrs && n.attrs.url) || ""; return md ? `[${u}](${u})` : u; }
      case "bookmark": { const a = n.attrs || {}; return md ? `[${escMd(a.title || a.url || "")}](${a.url || ""})` + (a.description ? "  \n" + a.description : "") : [a.title, a.url].filter(Boolean).join(" – "); }
      case "pageLink": { const id = n.attrs && n.attrs.id; if (id) c.mention(id); const t = (n.attrs && n.attrs.title) || ""; return md && id ? `[${escMd(t)}](kodex:${id})` : t; }
      case "pageCard": {
        const id = n.attrs && n.attrs.id; if (id) c.mention(id); const info = c.card(id) || { title: (n.attrs && n.attrs.title) || "", summary: "" };
        const sum = info.summary ? (md ? info.summary.replace(/\n{2,}/g, "\n").replace(/\n/g, "  \n") : info.summary) : ""; // the card's line keeps the line breaks of the page text
        return (md ? `**[${escMd(info.title)}](kodex:${id})**` : info.title) + (sum ? " – " + sum : "");
      }
      case "statBlock": return o.skipStat || c.skipStat ? "" : md ? statBlockMarkdown(n.attrs && n.attrs.data) : statBlockText(n.attrs && n.attrs.data);
      case "timelineEvent": {
        const e = c.event(n.attrs && n.attrs.eventId); if (!e) return ""; const head = `${e.when ? e.when + ": " : ""}${e.title || ""}`; const body = e.doc && e.doc.content ? blocks(e.doc.content, o) : e.text || "";
        return [md ? "**" + head + "**" : head, body].filter(Boolean).join("\n\n");
      }
      case "timelineBlock": { const l = c.eventsOfPage(); return l.map((e) => (md ? "- " : "• ") + (e.when ? e.when + ": " : "") + e.title).join("\n"); }
      case "databaseView": return md ? `*Database: ${(n.attrs && n.attrs.title) || ""}*` : "";
      default: return n.content ? blocks(n.content, o) : "";
    }
  }
  return blocks((doc && doc.content) || []).replace(/\n{3,}/g, "\n\n").trim();
}

// ------------------------------------------------------------------------------------------------- what goes into the package
const cardIdsOf = (doc) => { const out = []; (function walk(n) { if (!n) return; if (n.type === "pageCard" && n.attrs && n.attrs.id && !out.includes(n.attrs.id)) out.push(n.attrs.id); for (const c of n.content || []) walk(c); })(doc); return out; };

/**
 * Which pages go into the export. src: { listPages(), getPage(id) }.
 * Returns { root, items: [{ id, title, type, kind, role: root|place|resident, via: {id,title}|null, source: location|card|null }], types: { type: count } }
 * `types` counts every possible resident by type (the dialog shows them as chips), whatever the options pick.
 */
function planExport(src, rootId, options) {
  const o = normOptions(options); const metas = src.listPages(); const byId = new Map(metas.map((m) => [m.id, m])); const root = byId.get(rootId);
  if (!root) throw new Error("No such page");
  const items = [], seen = new Set(), types = {};
  const add = (m, role, via, source = null, extra = {}) => { if (!m || seen.has(m.id)) return; seen.add(m.id); items.push({ id: m.id, title: m.title || "Untitled", type: m.type || "page", kind: kindOf(m.type), role, via: via ? { id: via.id, title: via.title || "Untitled" } : null, source, ...extra }); };
  const typeOk = (t) => o.types.includes("*") || o.types.includes(t);
  add(root, "root", null);
  const warnings = [];
  if (root.type === "encounter" || root.type === "collection") {
    // Travelling encounters: the encounter itself (a collection brings its encounters, in index order), the NPCs and places shown as cards inside them, items as sections.
    const rootDoc = (src.getPage(root.id) || {}).doc; const encs = [];
    if (root.type === "collection") { const set = ENC.setOf(rootDoc) || { ids: [] }; set.ids.forEach((id, i) => { const m = byId.get(id); if (m && m.type === "encounter") { encs.push(m); add(m, "encounter", root, "collection", { index: i + 1 }); } else warnings.push("An encounter of the collection no longer exists (index " + (i + 1) + ")"); }); } else encs.push(root);
    const found = new Map();
    if (o.cards) for (const enc of encs) {
      const scope = [enc], seenP = new Set([enc.id]);
      for (let i = 0; i < scope.length; i++) {
        const host = scope[i]; const pg = src.getPage(host.id);
        for (const cid of cardIdsOf(pg && pg.doc)) {
          const m = byId.get(cid); if (!m || cid === enc.id) continue;
          if (m.type === "battle") { warnings.push(`${m.title || "A battle"} is a card in ${host.title || "an encounter"}: battles stay in Kodex and are not exported`); continue; }
          if (isPlace(m.type)) { if (!seenP.has(cid)) { seenP.add(cid); scope.push(m); add(m, "place", host, "card", { parentId: isPlace(host.type) ? host.id : null, encounterId: enc.id }); } continue; }
          if (kindOf(m.type) === "item" || m.type === "encounter" || m.type === "collection") continue;
          const f = found.get(cid); if (f) { if (!f.places.includes(host.id)) f.places.push(host.id); } else found.set(cid, { page: m, places: [host.id], source: "card" });
        }
      }
    }
    for (const f of found.values()) { const t = f.page.type || "page"; types[t] = (types[t] || 0) + 1; }
    if (o.residents) for (const f of found.values()) if (typeOk(f.page.type || "page")) add(f.page, "resident", byId.get(f.places[0]), f.source, { presentIn: f.places });
    items.warnings = warnings;
  }
  if (isPlace(root.type)) {
    // The places in scope, nearest first: the sub-places (placeParent) and – with "cards" – places shown as a card on a place in scope.
    // A location card says "this is a part of me", so a card place without a parent of its own is exported inside the page it is shown on.
    const scope = [root], inScope = new Set([root.id]), parentOf = new Map(), conflicts = [];
    const cardsOf = (id) => { const pg = src.getPage(id); return cardIdsOf(pg && pg.doc); };
    if (o.subPlaces) for (let i = 0; i < scope.length; i++) {
      const p = scope[i];
      for (const m of metas) if (m.placeParent === p.id && isPlace(m.type) && !inScope.has(m.id)) { inScope.add(m.id); scope.push(m); parentOf.set(m.id, p.id); add(m, "place", p, "location", { parentId: p.id }); }
      if (o.cards) for (const cid of cardsOf(p.id)) {
        const m = byId.get(cid); if (!m || !isPlace(m.type) || inScope.has(cid)) continue;
        inScope.add(cid); scope.push(m); const own = m.placeParent && byId.has(m.placeParent) ? m.placeParent : null;
        if (own && own !== p.id) conflicts.push({ id: cid, title: m.title || "Untitled", card: p.title || "Untitled", own: (byId.get(own) || {}).title || "" });
        parentOf.set(cid, p.id); add(m, "place", p, "card", { parentId: p.id });
      }
    }
    // who is here: Location relation first, then cards (an NPC shown as a card on a place is there, also on a sub-place)
    const found = new Map(); const rank = new Map(scope.map((p, i) => [p.id, i]));
    for (const m of metas) { if (isPlace(m.type) || kindOf(m.type) === "item") continue; const hits = (m.places || []).filter((pid) => inScope.has(pid)).sort((a, b) => rank.get(a) - rank.get(b)); if (hits.length) found.set(m.id, { page: m, places: hits, source: "location" }); }
    if (o.cards) for (const place of scope) for (const cid of cardsOf(place.id)) {
      const m = byId.get(cid); if (!m || isPlace(m.type) || kindOf(m.type) === "item" || m.id === root.id) continue; const f = found.get(cid);
      if (f) { if (!f.places.includes(place.id)) f.places.push(place.id); } else found.set(cid, { page: m, places: [place.id], source: "card" });
    }
    for (const f of found.values()) { const t = f.page.type || "page"; types[t] = (types[t] || 0) + 1; }
    if (o.residents) for (const f of found.values()) if (typeOk(f.page.type || "page")) add(f.page, "resident", byId.get(f.places[0]), f.source, { presentIn: f.places });
    items.conflicts = conflicts;
  }
  // Items shown as a card on a place or an NPC are not entities of their own: they become a section (place) / dialogue topic (NPC) of the page they are on.
  if (o.cards) for (const host of items.slice()) {
    if (host.kind !== "location" && host.kind !== "npc" && host.kind !== "encounter") continue; const pg = src.getPage(host.id); const seenHere = new Set();
    for (const cid of cardIdsOf(pg && pg.doc)) { const m = byId.get(cid); if (!m || kindOf(m.type) !== "item" || seenHere.has(cid)) continue; seenHere.add(cid); items.push({ id: m.id, title: m.title || "Untitled", type: m.type || "page", kind: "item", role: "embedded", via: { id: host.id, title: host.title }, source: "card", hostId: host.id }); }
  }
  const plan = { root: { id: root.id, title: root.title || "Untitled", type: root.type }, items, types };
  if (items.conflicts) { plan.conflicts = items.conflicts; delete items.conflicts; }
  if (items.warnings && items.warnings.length) { plan.warnings = items.warnings; delete items.warnings; }
  return plan;
}

/** The place names above a page: "Karthy Reach › Hearthhold-47" (for a place: its ancestors, for anything else: where it is located). */
function placePathOf(metas, byId, m) {
  const start = isPlace(m.type) ? m.placeParent : (m.places || [])[0]; const out = []; const seen = new Set([m.id]); let cur = start && byId.get(start);
  while (cur && !seen.has(cur.id)) { seen.add(cur.id); out.unshift({ id: cur.id, name: cur.title || "Untitled" }); cur = cur.placeParent ? byId.get(cur.placeParent) : null; }
  return out;
}

const propText = (v) => {
  if (v == null) return ""; if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? x.label || x.title || x.name || "" : String(x))).filter(Boolean).join(", ");
  if (typeof v === "object") return String(v.label || v.title || v.start || ""); return String(v);
};

/**
 * Build the package. src: { listPages(), getPage(id), getSynced(id), settings(), timelineData(), name, appVersion } – a Workspace fits.
 * Returns the package object (JSON-able); entities appear in the order root, places, residents.
 */
function buildPackage(src, rootId, options, { now = new Date() } = {}) {
  const o = normOptions(options); const plan = planExport(src, rootId, o);
  const kept = plan.items.filter((i) => i.role === "root" || !o.exclude.includes(i.id)); const items = kept.filter((i) => i.role !== "embedded" && i.kind !== "collection"); const embeddedOf = (hostId) => kept.filter((i) => i.role === "embedded" && i.hostId === hostId); const ids = new Set(items.map((i) => i.id));
  const metas = src.listPages(); const byId = new Map(metas.map((m) => [m.id, m])); const roles = mergeRoles((src.settings() || {}).sectionRoles);
  const wsKey = encodeURIComponent(src.name || (src.settings() || {}).name || "workspace"); const warnings = [];
  // Dialog sections on places: give each one its stable key (once, on the page) and make every speaker an entity of the package ("speaker"), also when the options would not include that NPC
  for (let k = 0; k < items.length; k++) {
    const host = items[k]; const place = TG.isPlace(host.kind);
    if (place && typeof src.ensureDialogKeys === "function") { try { src.ensureDialogKeys(host.id); } catch (e) { /* the export still works with derived keys */ } }
    const pg = src.getPage(host.id); if (!pg) continue;
    for (const d of TG.scanDialogs(pg.doc || { type: "doc", content: [] }, { place, pageId: host.id }).list) {
      const w = d.who && byId.get(d.who); if (!w || ids.has(w.id)) continue;
      ids.add(w.id); items.push({ id: w.id, title: w.title || "Untitled", type: w.type || "page", kind: kindOf(w.type), role: "speaker", via: null, source: "speaker", presentIn: [] });
    }
  }

  let tlData = null; const tld = () => { if (!tlData) { try { tlData = src.timelineData(); } catch (e) { tlData = { timelines: [], events: [], players: [] }; } } return tlData; };
  const eventInfo = (id) => { const d = tld(); const off = !d.events.some((e) => e.id === id); const ev = d.events.find((e) => e.id === id) || (d.detached || []).find((e) => e.id === id); if (!ev) return null; const tl = d.timelines.find((t) => t.id === ev.timeline); return { title: ev.title, when: off ? (ev.off && ev.off.when) || "" : tl ? TL.fmtRange(tl, ev, d.events.filter((e) => e.timeline === tl.id)) : "", text: ev.text || "", doc: ev.doc || null }; };
  const assets = new Set();
  const dcById = new Map((typeof src.dcChecks === "function" ? src.dcChecks() : []).map((c) => [c.id, c])); const usedChecks = new Set(); // DC checks shown on the exported pages -> pkg.dcChecks
  const getSynced = (id) => src.getSynced(id);
  // the collections an encounter is in: [{ id, name, index, of, die, range }] – the index is the encounter's place in the collection, `range` what the die must show
  const collectionsOf = (encId) => metas.filter((m) => m.type === "collection" && (m.set || []).includes(encId)).map((m) => { const n = m.set.length; const dice = ENC.diceFor(n); const i = m.set.indexOf(encId); const r = dice.rows[i]; return { id: m.id, name: m.title || "Untitled", index: i + 1, of: n, die: dice.label, range: r ? ENC.rangeText(r) : String(i + 1) }; });

  for (const w of plan.warnings || []) warnings.push(w);
  for (const c of plan.conflicts || []) if (ids.has(c.id)) warnings.push(`${c.title}: shown as a card on ${c.card} but part of ${c.own} in the Atlas – exported inside ${c.card}`);
  const entities = items.map((it) => {
    const m = byId.get(it.id); const page = src.getPage(it.id) || { doc: { type: "doc", content: [] }, props: [], tags: [] };
    const doc0 = expandSynced(page.doc || { type: "doc", content: [] }, getSynced);
    // places: every Dialog section is replaced by a marker at its position (the lines are a topic of their own, see `toggles`)
    const place = TG.isPlace(it.kind); const dscan = place ? TG.scanDialogs(doc0, { place: true, pageId: it.id }) : null; const doc = dscan ? dscan.doc : doc0;
    const mentions = new Set(); const images = new Set();
    const ctx = {
      check: (id) => { const ch = dcById.get(id); if (ch) usedChecks.add(id); return ch ? { label: DCM.labelOf(ch) } : null; },
      mention: (id) => { if (id !== it.id) mentions.add(id); }, image: (s) => { if (s && !/^(https?:|data:)/.test(s)) images.add(s); },
      card: (id) => { const cm = byId.get(id); if (!cm) return null; const cp = src.getPage(id); const sd = cp && summaryOf(expandSynced(cp.doc, getSynced)); return { title: cm.title || "Untitled", summary: sd ? keepBreaks(renderDoc(sd, {}, "text")).slice(0, 300).trim() : "" }; },
      event: eventInfo, eventsOfPage: () => [...tld().events, ...(tld().detached || [])].filter((e) => (e.pages || e.linked || []).includes(it.id)).map((e) => eventInfo(e.id)).filter(Boolean),
      speaker: (id) => (byId.get(id) || {}).title || "",
      skipStat: true, // the stat block goes into `statblock`, not into the text
    };
    const render = (nodes, mode) => renderDoc({ type: "doc", content: nodes }, ctx, mode);
    const secs = extractSections(doc, roles); let hiddenLeft = 0;
    const sections = [];
    // toggle lists (toggles without a role): on an NPC page dialogue topics, on a location page sections – each its own target, not part of the page text
    const plainTopics = TG.toggleTopics(doc, it.kind, { pageId: it.id });
    // the topic a marker sits in: the page text (`description`), a section's target, or the toggle topic it is inside
    const placedIn = (d) => { const top = (doc.content || [])[d.top]; if (!top || top.type === "dialogMarker") return "description"; if (isSection(top)) return KM.keyOfRole("location", top.attrs.role) || null; const pt = plainTopics.find((t) => t.path.length === 1 && t.path[0] === d.top); return pt ? "beat:" + pt.key : "description"; };
    const dialogTopics = dscan ? dscan.list.filter((d) => { const top = (doc.content || [])[d.top]; return !(top && isSection(top) && !o.hidden && isHidden(top, roles)); }).map((d) => ({ key: d.key, title: d.title, node: d.node, path: d.path, container: "assigned", who: d.who, placeDialog: true, placedIn: placedIn(d) })) : [];
    const toggles = [...dialogTopics, ...plainTopics]; const toggleNodes = new Set(toggles.map((t) => t.node));
    const secNodes = (doc.content || []).filter(isSection);
    for (const [si, s] of secs.entries()) {
      if (toggleNodes.has(secNodes[si])) continue; // a Dialog section with a speaker: its own topic (see `toggles`)
      if (s.hidden && !o.hidden) { hiddenLeft++; continue; }
      const own = TG.without(s.content, toggleNodes);
      const markdown = render(own, "md"), text = render(own, "text"); const hasStat = JSON.stringify(own).includes('"statBlock"');
      if (!markdown && !text && !hasStat) continue;
      sections.push({ role: s.role, title: s.title, hidden: !!s.hidden, markdown, text, hash: sha1(markdown), link: `astratera-lore://open/${wsKey}/${it.id}?section=${encodeURIComponent(s.role)}&focus=0` });
    }
    // the rest of the page: loose blocks and toggles without a role (hidden sections are never part of it)
    const looseNodes = TG.without((doc.content || []).filter((n) => !isSection(n)), toggleNodes);
    // spoken lines ("…") written loose on an NPC's page are that NPC's dialog: they travel as `quotes` (and into the dialogue topic), not as page text
    const quoteNodes = it.kind === "npc" ? looseNodes.filter((n) => QT.quoteOf(n) != null) : []; const bodyNodes = quoteNodes.length ? looseNodes.filter((n) => !quoteNodes.includes(n)) : looseNodes;
    const body = { markdown: render(bodyNodes, "md"), text: render(bodyNodes, "text") }; const quotes = quoteNodes.map((n) => render([QT.lineNode(n)], "md").trim()).filter(Boolean);
    // `summary` is only ever the page's own Summary section – nothing is derived from other text (that text already travels as description / page text / profile)
    // embedded items (cards of item pages): each one a topic / section of this page, with the item's text
    const embeddedItems = []; if (it.kind === "location" || it.kind === "npc" || it.kind === "encounter") { const used = new Map();
      for (const ei of embeddedOf(it.id)) {
        const ip = src.getPage(ei.id); if (!ip) continue; const idoc = expandSynced(ip.doc || { type: "doc", content: [] }, getSynced);
        const content = (idoc.content || []).filter((n) => !(isSection(n) && !o.hidden && isHidden(n, roles)));
        const markdown = render(content, "md"), text = render(content, "text"); if (!markdown.trim()) { warnings.push(`${ei.title}: the item has no text – not exported (it is a card on ${it.title})`); continue; }
        let key = TG.itemKey(ei.title); const n = (used.get(key) || 0) + 1; used.set(key, n); if (n > 1) key += "-" + n;
        embeddedItems.push({ key, title: ei.title, itemId: ei.id, plain: TG.isPlainDoc(idoc), markdown, text });
      } }
    const sbs = findStatBlocks(doc); const sumSec = secs.find((x) => x.role === "summary" && !x.hidden);
    const summary = sumSec ? keepBreaks(render(sumSec.content.filter((n) => n.type !== "statBlock"), "text")).slice(0, 500).trim() : "";
    const path = placePathOf(metas, byId, m || it);
    const folkRel = (page.relations || []).find((r) => r.name === "Race" && byId.get(r.id)) || (page.relations || []).find((r) => byId.get(r.id) && byId.get(r.id).type === "folk"); // the Race field (a Folk or Monster page) first
    const propVal = (names) => { const p = (page.props || []).find((x) => names.includes(String(x.name).trim().toLowerCase())); return p ? propText(p.value) : ""; };
    const ageSec = sections.find((x) => x.role === "age" && x.text.trim());
    const profile = { race: folkRel ? (byId.get(folkRel.id).title || "") : propVal(["race", "rasse", "folk", "volk"]), age: ageSec ? ageSec.text.trim() : propVal(["age", "alter"]) };
    const cover = page.cover && page.cover.src ? page.cover.src : null; if (cover) images.add(cover); else if (page.cover && page.cover.missing) warnings.push(`${it.title}: cover image ${page.cover.missing} is missing in the workspace`);
    for (const s of images) assets.add(s);
    if (hiddenLeft) warnings.push(`${it.title}: ${hiddenLeft} section${hiddenLeft === 1 ? "" : "s"} hidden from players left out`);
    return {
      id: it.id, kuratorId: (page.external && page.external.kurator && page.external.kurator.id) || null, updatedAt: page.updatedAt || (m && m.updatedAt) || null, kind: it.kind, type: it.type, role: it.role, name: it.title, profile, icon: (page.icon && !/^(https?:|assets\/)/.test(page.icon)) ? page.icon : null,
      tags: (page.tags || []).map((t) => (t && typeof t === "object" ? t.label : String(t))).filter(Boolean),
      summary, location: it.kind === "location" ? null : { id: it.via ? it.via.id : (path.length ? path[path.length - 1].id : null), path: path.map((p) => p.name), via: it.source || null }, placeIds: (m && m.places) || [],
      parentId: it.kind === "location" && it.role !== "root" ? (it.parentId && ids.has(it.parentId) ? it.parentId : m && m.placeParent && ids.has(m.placeParent) ? m.placeParent : null) : null, presentIn: it.kind === "location" ? undefined : (it.presentIn || (m && m.places) || []).filter((x) => ids.has(x)), path: path.map((p) => p.name),
      sections, body, quotes,
      embeddedItems,
      toggles: toggles.map((t) => ({ key: t.key, title: t.title, container: t.container, ...(t.who || t.placeDialog ? { dialog: true, ...(t.placedIn ? { placedIn: t.placedIn } : {}), assignee: t.who ? { id: t.who, name: (byId.get(t.who) || {}).title || "", kuratorId: ((src.getPage(t.who) || {}).external || {}).kurator ? src.getPage(t.who).external.kurator.id || null : null }  : null } : {}), markdown: render(TG.bodyOf(t.node), "md"), text: render(TG.bodyOf(t.node), "text") })).filter((t) => t.markdown || t.text),
      statblock: sbs[0] ? toKurator(sbs[0]) : null, extraStatblocks: sbs.slice(1).map((s) => ({ name: s.name || "", statblock: toKurator(s) })),
      props: (page.props || []).map((p) => ({ name: p.name, type: p.type, value: propText(p.value) })).filter((p) => p.name && p.value !== ""),
      cover, images: [...images].filter((s) => s !== cover), image: cover ? { file: cover, kind: "cover" } : ([...images][0] ? { file: [...images][0], kind: "image" } : null),
      mentions: [...mentions].map((id) => ({ id, name: (byId.get(id) || {}).title || "", inPackage: ids.has(id) })).filter((x) => x.name),
      links: { lore: `astratera-lore://open/${wsKey}/${it.id}?focus=0` },
      ...(it.encounterId ? { encounterId: it.encounterId } : {}), // a place shown as a card inside this encounter
      ...(it.kind === "encounter" ? { encounter: { collections: collectionsOf(it.id) } } : {}),
    };
  });

  for (const e of entities) if (e.kind === "encounter") e.presentHere = entities.filter((x) => x.kind !== "location" && x.kind !== "encounter" && (x.presentIn || []).includes(e.id)).map((x) => x.id);
  for (const e of entities) if (e.kind === "location") {
    const here = entities.filter((x) => x.kind !== "location" && (x.presentIn || []).includes(e.id)).map((x) => x.id);
    const kids = entities.filter((x) => x.kind === "location" && x.parentId === e.id).map((x) => x.id);
    const deepIds = new Set([e.id]); let grew = true; while (grew) { grew = false; for (const x of entities) if (x.kind === "location" && x.parentId && deepIds.has(x.parentId) && !deepIds.has(x.id)) { deepIds.add(x.id); grew = true; } }
    e.children = kids; e.presentHere = here; e.presentHereDeep = entities.filter((x) => x.kind !== "location" && (x.presentIn || []).some((p) => deepIds.has(p))).map((x) => x.id);
  }
  for (const e of entities) if (e.kind === "location" || e.kind === "npc" || e.kind === "creature" || e.kind === "encounter") e.targets = KM.targetsOf(e); // the same text Kurator maps, with hashes: the base of every later merge
  const groups = entities.filter((e) => e.kind === "location").map((e) => ({ id: e.id, name: e.name, parentId: e.parentId, type: e.type }));
  const pkg = { format: FORMAT, version: VERSION, schema: 2, app: "kodex", features: ["dialog-markers"], exportedAt: now.toISOString(), source: { app: "Astratera Kodex", version: src.appVersion || null, workspace: src.name || (src.settings() || {}).name || "" }, options: { ...o, exclude: o.exclude }, root: rootId, scope: { rootId, entityIds: entities.map((e) => e.id) }, groups, entities, assets: [...assets].sort().map((src) => ({ src })), warnings };
  // encounter collections (a collection page as root, or the collections an exported encounter is in when it is the root): a proposal for Kurator's encounter section
  const colls = plan.root.type === "collection" ? [plan.root.id] : plan.root.type === "encounter" ? metas.filter((m) => m.type === "collection" && (m.set || []).includes(plan.root.id)).map((m) => m.id) : [];
  if (colls.length) pkg.encounterCollections = colls.map((cid) => { const m = byId.get(cid); const set = m.set || []; const dice = ENC.diceFor(set.length); const stop = (x) => (x ? { name: (x.pageId && (byId.get(x.pageId) || {}).title) || x.text || "", ...(x.pageId ? { placeId: x.pageId, inPackage: ids.has(x.pageId) } : {}) } : null); const rt = m.route || null;
    return { id: cid, name: m.title || "Untitled", dice: { label: dice.label, die: dice.die, count: dice.n, kind: dice.kind, note: dice.note }, ...(rt ? { route: { from: stop(rt.from), via: (rt.via || []).map(stop), to: stop(rt.to), note: rt.note || "" } } : {}), entries: set.map((eid, i) => ({ index: i + 1, from: dice.rows[i] ? dice.rows[i].from : i + 1, to: dice.rows[i] ? dice.rows[i].to : i + 1, encounterId: eid, name: (byId.get(eid) || {}).title || "", inPackage: ids.has(eid), ...(byId.has(eid) ? {} : { missing: true }) })) }; });
  // DC checks (Kurator's model): the checks the exported pages show, as a flat list; in the text they are `[DC check: Name](kodex-check:<id>)`
  if (usedChecks.size) pkg.dcChecks = [...usedChecks].map((id) => { const ch = dcById.get(id); return DCM.toPackage(ch, { kuratorId: (ch.external && ch.external.kurator && ch.external.kurator.id) || null }); });
  if (o.checkpoints.enabled) pkg.checkpoints = checkpointsOf(src, tld(), o, ids, byId, eventInfo, warnings);
  return pkg;
}

/** Timeline milestones as checkpoints – only built when the option is on. scope "linked": only milestones that link to exported pages. */
function checkpointsOf(src, data, o, ids, byId, eventInfo, warnings) {
  const tl = (o.checkpoints.timeline && data.timelines.find((t) => t.id === o.checkpoints.timeline)) || data.timelines.find((t) => t.scale === "ordinal");
  if (!tl) { warnings.push("No milestone timeline found – no checkpoints were exported"); return { timeline: null, current: null, items: [] }; }
  let list = TL.milestonesForExport(tl, data.events);
  if (o.checkpoints.scope === "linked") list = list.filter((m) => (m.pages || []).some((p) => ids.has(p)));
  const track = (id) => (tl.tracks.find((t) => t.id === id) || {}).name || "";
  const items = list.map((m) => { const ev = data.events.find((e) => e.id === m.id) || {}; const doc = ev.doc && ev.doc.content ? ev.doc : null;
    return { id: m.id, title: m.title, rank: m.rank, current: !!m.current, track: track(m.track), ...(ev.sub ? { subtrack: ((((tl.tracks.find((t) => t.id === m.track) || {}).subs || []).find((x) => x.id === ev.sub)) || {}).name || "" } : {}), text: m.text || "", markdown: doc ? renderDoc(doc, { skipStat: true }, "md") : m.text || "", kinds: ev.kinds || ["normal"], pages: (m.pages || []).filter((p) => ids.has(p)) }; });
  return { timeline: { id: tl.id, name: tl.name }, current: (list.find((m) => m.current) || {}).id || null, scope: o.checkpoints.scope, items };
}

/** A file name for the package: "hearthhold-2026-11-09". */
function slugOf(s) { return String(s || "export").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "export"; }
const stamp = (d = new Date()) => d.toISOString().slice(0, 10) + "-" + d.toISOString().slice(11, 19).replace(/:/g, "");
function fileBase(pkg) { const r = pkg.entities.find((e) => e.id === pkg.root) || (pkg.encounterCollections || []).find((c) => c.id === pkg.root); return slugOf(r ? r.name : "export") + "-" + stamp(new Date(pkg.exportedAt)); }

const README = `Astratera Kodex export (format "${FORMAT}", version ${VERSION})

export.json   the data: entities (locations, NPCs …), sections by role (markdown + text), stat blocks in Kurator's format, optional checkpoints
assets/       the pictures the entities refer to, with the same relative paths as in the workspace (entity.cover, entity.images, ![](assets/..) in the markdown)

Every entity has: id (stable page id), kind (location | npc | creature | item | faction | folk | ship | class | encounter | note), name, summary, location.path (place names above it),
sections[] { role, title, hidden, markdown, text }, body { markdown, text } (the page text outside the sections),
toggles[] { key, title, markdown, text } (dialogue topics / sections); a Dialog section with a speaker is one of them: key d_…, dialog: true, assignee { id, name, kuratorId } = the NPC who says the lines (on a location / encounter EVERY Dialog section is one, assignee null when nobody is set, placedIn = the target whose text holds its marker; package 'features: ["dialog-markers"]': in that text the section is only the paragraph '[Dialog: Name](kodex-dialog:<key>)', the lines are in the topic; every assignee is an entity with role "speaker" if the options did not include it), statblock (Kurator characterCard.statblock) or null,
props[], tags[], mentions[] (other pages it links to; kodex:<id> in the markdown), links.lore (astratera-lore://… opens the page in Kodex).
Encounters (kind "encounter") are travelling encounters from Kodex's library; encounterCollections[] lists the collections with their dice and index ranges.
Timeline milestones (checkpoints) are only present when they were switched on for the export.
`;

/** The package as one zip: export.json + README.txt + the pictures. readAsset(rel) -> Buffer | null. Returns { buffer, missing: [rel] }. */
function packageZip(pkg, readAsset) {
  const entries = [{ name: "export.json", data: Buffer.from(JSON.stringify(pkg, null, 2), "utf8") }, { name: "README.txt", data: Buffer.from(README, "utf8") }]; const missing = [];
  for (const { src: rel } of pkg.assets) { let b = null; try { b = readAsset ? readAsset(rel) : null; } catch (e) { b = null; } if (b) entries.push({ name: rel, data: b }); else missing.push(rel); }
  return { buffer: writeZip(entries, { date: new Date(pkg.exportedAt) }), missing };
}

module.exports = { FORMAT, VERSION, DEFAULTS, normOptions, kindOf, placePathOf, renderDoc, planExport, buildPackage, checkpointsOf, packageZip, fileBase, slugOf, cardIdsOf };
