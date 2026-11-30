/**
 * Import of a Kurator package ("astratera-kurator-export") into Kodex: plan (three-way comparison per target) and apply (with the user's decisions).
 * Package: { format, app, exportedAt, context: { campaignId, campaignName }, entities: [{ kuratorId, kodexId|null, kind: "npc"|"location", name, summary?, profile?, statblock?,
 *            targets: { "<target key>": { markdown | value, hash?, base?, baseHash? } } }] }
 * Per target: Base = what was last transferred (`baseHash`, or sha1(`base`)), Kurator = the incoming value, Kodex = what the page gives now.
 * Statuses: new · update (only Kurator changed) · conflict (both changed) · same · kodex (only Kodex changed – nothing to do) · readonly (shown, never applied).
 * Nothing is ever deleted; text is replaced only when the user said "take". CommonJS like the other shared modules.
 */
const EXP = require("./export");
const KM = require("./kuratorMap");
const { mdToBlocks } = require("./mdDoc");
const { fromKurator, findStatBlocks, toKurator } = require("./statblock");
const DCM = require("./dcCheck");
const { isSection, mergeRoles, textOf, TEMPLATES } = require("./editor/roles");

const FORMAT = "astratera-kurator-export";
const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
const kindOfEntity = (e) => (e.kind === "location" ? "location" : e.kind === "encounter" ? "encounter" : "npc");

/** Validate the envelope. Returns { ok, error, entities, context }. */
function readPackage(pkg) {
  if (!pkg || typeof pkg !== "object") return { ok: false, error: "That is not a package." };
  if (pkg.format !== FORMAT) return { ok: false, error: pkg.format ? `Unknown package format “${pkg.format}”.` : "This file has no package format." };
  if (!Array.isArray(pkg.entities)) return { ok: false, error: "The package has no entities." };
  const entities = pkg.entities.filter((e) => e && typeof e === "object" && e.kuratorId && String(e.name || "").trim()).map((e) => ({ ...e, kind: kindOfEntity(e), name: String(e.name).trim() }));
  const camp = (pkg.source && pkg.source.campaign) || {};
  return { ok: true, entities, context: pkg.context || (camp.id || camp.name ? { campaignId: camp.id || null, campaignName: camp.name || "" } : {}) };
}

/** The Kodex side of one page as export targets (the same text the export sends to Kurator). */
function pageTargets(src, pageId) {
  const pkg = EXP.buildPackage(src, pageId, { subPlaces: false, residents: false, hidden: true });
  const e = pkg.entities.find((x) => x.id === pageId); return e ? { entity: e, targets: KM.targetsOf(e) } : { entity: null, targets: {} };
}

/** Which page does a Kurator entity belong to? by Kodex id, by the stored Kurator id, else by name + kind. */
function findPage(src, e) {
  const metas = src.listPages(); const byId = new Map(metas.map((m) => [m.id, m]));
  if (e.kodexId && byId.has(e.kodexId)) return { page: byId.get(e.kodexId), match: "id" };
  for (const m of metas) { const pg = src.getPage(m.id); if (pg && pg.external && pg.external.kurator && pg.external.kurator.id === e.kuratorId) return { page: m, match: "external" }; }
  const isLoc = (m) => EXP.kindOf(m.type) === "location"; const nm = e.name.toLowerCase();
  const hits = metas.filter((m) => m.kind !== "database" && String(m.title || "").trim().toLowerCase() === nm && (e.kind === "encounter" ? m.type === "encounter" : e.kind === "location" ? isLoc(m) : !isLoc(m) && m.type !== "encounter"));
  return hits.length ? { page: hits[0], match: "name", alternatives: hits.slice(1) } : { page: null, match: "none" };
}

/** Incoming targets, completed for NEW entities from the plain fields (summary / profile / statblock). */
function incomingTargets(e, isNew) {
  const t = { ...(e.targets || {}) };
  if (isNew || !e.targets) {
    if (e.summary && !t.summary) t.summary = { markdown: String(e.summary) };
    for (const k of ["race", "age", "appearance", "history"]) if (e.profile && e.profile[k] && !t["profile." + k]) t["profile." + k] = { markdown: String(e.profile[k]) };
    if (e.statblock && !t.statblock) t.statblock = { value: e.statblock };
  }
  return t;
}

/** The label Kurator gave an incoming target: `title` (also accepted: label / name; else the leading "**Title**" line of the text). null when there is none. */
function titleOf(t) {
  const v = t && (t.title || t.label || t.name || t.heading); if (typeof v === "string" && v.trim()) return v.trim();
  const m = t && typeof t.markdown === "string" ? /^\*\*([^*\n]+)\*\*[ \t]*\n/.exec(t.markdown) : null; return m ? m[1].trim() : null;
}

function classify(key, inc, cur) {
  const isVal = inc.value !== undefined; const incHash = inc.hash || (isVal ? KM.sha1(KM.stable(inc.value)) : KM.sha1(inc.markdown));
  const realInc = isVal ? KM.sha1(KM.stable(inc.value)) : KM.sha1(inc.markdown); // never trust a sent hash for the comparison with Kodex
  const isHash = (x) => typeof x === "string" && /^[0-9a-f]{40}$/i.test(x); // Kurator sends `base` already as a sha1
  const baseHash = inc.baseHash || (isHash(inc.base) ? inc.base.toLowerCase() : inc.base !== undefined && inc.base !== null ? KM.sha1(isVal ? KM.stable(inc.base) : inc.base) : null);
  const ro = key === "presence" || key === "image" || key === "profile.race" || (cur && cur.readonly);
  if (ro) return { status: "readonly", incHash: realInc };
  if (cur && cur.hash === realInc) return { status: "same", incHash: realInc };
  if (!cur) return { status: "new", incHash: realInc };
  if (baseHash == null) return { status: "conflict", incHash: realInc, nobase: true };
  if (baseHash === realInc) return { status: "kodex", incHash: realInc };          // Kurator did not change it, Kodex did
  if (cur.hash === baseHash) return { status: "update", incHash: realInc };        // only Kurator changed
  return { status: "conflict", incHash: realInc };
}

/** Plan: what would happen. Returns { ok, context, entities: [{ kuratorId, name, kind, link: { pageId, title, match, alternatives }, rows: [...] , counts }], counts }. */
function planImport(src, pkg) {
  const rp = readPackage(pkg); if (!rp.ok) return rp; const out = []; const roleIds = new Set(mergeRoles((src.settings() || {}).sectionRoles).map((r) => r.id));
  for (const e of rp.entities) {
    const f = findPage(src, e); const cur = f.page ? pageTargets(src, f.page.id) : { entity: null, targets: {} }; const inc = incomingTargets(e, !f.page); const rows = [];
    for (const [key, t] of Object.entries(inc)) {
      if (!t || (t.markdown === undefined && t.value === undefined)) continue; const base = KM.baseKey(key); const c = cur.targets[base]; const k = classify(base, t, c);
      const kNew = !c && /^(topic|beat):k_/.test(key); // a topic / section made in Kurator that has no toggle here yet: it becomes one (title + stable key)
      const title = titleOf(t); const combined = !!(c && c.combined); const textual = t.value === undefined; const toggle = !!(c && c.toggle) || kNew; const item = !!(c && c.item); const roleKnown = base === "statblock" || toggle || item || (base === "note:body" && e.kind === "npc") || roleIds.has(KM.roleOfKey(key));
      const options = k.status === "readonly" ? [] : textual ? (combined ? ["both", "note", "skip"] : ["take", "both", "note", "skip"]) : ["take", "skip"];
      if (!roleKnown && k.status !== "readonly") options.splice(0, options.length, "note", "skip");
      if (item && !c.plain && textual) options.splice(0, options.length, "note", "skip"); // an item with sections / cards of its own cannot be rewritten from flat text
      let def = "skip"; if (k.status === "new" || k.status === "update") def = options.includes("take") ? "take" : options.includes("note") && !item ? "note" : "skip";
      rows.push({ key, base, toggle, itemId: item ? c.itemId : null, label: title || (c && c.title) || KM.labelOf(key), title: title || (c && c.title) || null, status: k.status, nobase: !!k.nobase, combined, kurator: textual ? t.markdown : t.value, kodex: c ? (textual ? c.markdown : c.value) : null, options, defaultAction: def, incHash: k.incHash });
    }
    const counts = {}; for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
    out.push({ kuratorId: e.kuratorId, name: e.name, kind: e.kind, link: { pageId: f.page ? f.page.id : null, title: f.page ? f.page.title : null, match: f.match, alternatives: (f.alternatives || []).map((m) => ({ id: m.id, title: m.title })) }, rows, counts });
  }
  const counts = {}; for (const en of out) for (const [k, v] of Object.entries(en.counts)) counts[k] = (counts[k] || 0) + v; counts.newEntities = out.filter((x) => !x.link.pageId).length;
  const checks = planChecks(src, pkg); counts.checks = checks.filter((c) => c.status !== "same" && c.status !== "kodex").length;
  return { ok: true, context: rp.context, entities: out, counts, checks };
}

// ------------------------------------------------------------------------------------------------- DC checks (package.dcChecks[], Kurator's model – src/dcCheck.js)
/** The Kodex check an incoming one belongs to: by Kodex id, else the check whose id (or stored Kurator id) is the incoming Kurator id. */
function findCheck(list, p) {
  const kid = p.kuratorId || null; const kodexId = p.kodexId || p.id || null;
  return (kodexId && list.find((c) => c.id === kodexId)) || (kid && list.find((c) => c.id === kid || (c.external && c.external.kurator && c.external.kurator.id === kid))) || null;
}
/** Per incoming check: status (new · update · conflict · same · kodex) by the same three-way rule as the texts: base = the hash Kodex sent last time. Nothing is deleted. */
function planChecks(src, pkg) {
  const list = typeof src.dcChecks === "function" ? src.dcChecks() : []; const out = [];
  for (const p of (Array.isArray(pkg && pkg.dcChecks) ? pkg.dcChecks : []).filter((x) => x && typeof x === "object")) {
    const cur = findCheck(list, p); const inc = DCM.fromPackage(p, { id: cur ? cur.id : null }); if (!inc) continue;
    const k = cur ? classify("dccheck", { value: DCM.contentOf(inc), base: p.base }, { hash: DCM.hashOf(cur) }) : { status: "new" };
    const options = k.status === "update" || k.status === "new" ? ["take", "skip"] : k.status === "conflict" ? ["take", "skip"] : [];
    out.push({ id: inc.id, kuratorId: p.kuratorId || null, name: DCM.labelOf(inc), status: k.status, nobase: !!k.nobase, options, defaultAction: k.status === "new" || k.status === "update" ? "take" : "skip", kurator: DCM.describe(inc), kodex: cur ? DCM.describe(cur) : null, check: inc });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------- applying
const TG = require("./toggles");
const QT = require("./quotes");
const ROLE_NAMES = Object.fromEntries(require("./editor/roles").ROLES.map((r) => [r.id, r.name]));
/** Take the leading "**Title**" line off a note ("**Secrets**\n…") -> { title|null, body }. */
function splitTitle(md) { const m = /^\*\*([^*\n]+)\*\*[ \t]*\n+([\s\S]*)$/.exec(String(md || "")); return m ? { title: m[1].trim(), body: m[2] } : { title: null, body: String(md || "") }; }

function sectionIndex(doc, role) { return (doc.content || []).findIndex((n) => isSection(n) && n.attrs.role === role); }
function newSection(role, title, blocks) { return { type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title || ROLE_NAMES[role] || role), ...(blocks.length ? blocks : [P("")])] }; }
/** Where a new section goes: after the last existing section, else at the end. */
function insertSection(doc, node) { const c = doc.content || []; let at = -1; c.forEach((n, i) => { if (isSection(n)) at = i; }); const next = c.slice(); next.splice(at < 0 ? c.length : at + 1, 0, node); return { ...doc, content: next }; }

/**
 * Dialog markers (`[Dialog: Name](kodex-dialog:d_…)`, read by mdToBlocks as `dialogMarker` blocks) in incoming text. The lines are never in that text: the page's own Dialog section goes
 * back where its marker sits. `old` = the nodes the new text replaces ("take"); [] = the text is added, so markers are just dropped. A Dialog section of `old` without a marker
 * in the new text (the marker was deleted, or it never had a key) stays: it is appended at the end – a missing marker never deletes a section.
 */
function placeDialogs(blocks, old = []) {
  const found = new Map(), all = []; (function w(ns) { for (const n of ns || []) { if (TG.isDialog(n)) { all.push(n); if (n.attrs && n.attrs.kkey) found.set(String(n.attrs.kkey), n); } if (n.content) w(n.content); } })(old);
  const used = new Set();
  const sub = (bs) => (bs || []).map((b) => {
    if (b && b.type === "dialogMarker") { const key = String(b.attrs.key); const node = found.get(key); if (node && !used.has(key)) { used.add(key); return JSON.parse(JSON.stringify(node)); } return null; }
    if (b && b.type === "blockquote" && Array.isArray(b.content)) { const c = sub(b.content); return { ...b, content: c.length ? c : [{ type: "paragraph" }] }; }
    return b;
  }).filter(Boolean);
  const out = sub(blocks); const left = all.filter((n) => !(n.attrs && n.attrs.kkey && used.has(String(n.attrs.kkey))));
  return left.length ? [...out, ...left.map((n) => JSON.parse(JSON.stringify(n)))] : out;
}
/** mode: "take" (replace the section's text), "both" (append under a rule), "note" (new Notes section titled “From Kurator: …”). Returns a new doc. */
function applyText(doc, role, md, mode, label) {
  let blocks = mdToBlocks(md); const i = role ? sectionIndex(doc, role) : -1;
  blocks = placeDialogs(blocks, mode === "take" && i >= 0 ? doc.content[i].content.slice(1) : []);
  if (mode === "note" || !role) return insertSection(doc, newSection("notes", "From Kurator: " + label, blocks));
  if (i < 0) return insertSection(doc, newSection(role, null, blocks));
  const sec = doc.content[i]; const head = sec.content[0];
  const content = mode === "both" ? [...sec.content, { type: "horizontalRule" }, ...blocks] : [head, ...(blocks.length ? blocks : [P("")])];
  const next = doc.content.slice(); next[i] = { ...sec, content }; return { ...doc, content: next };
}
/** A toggle-list topic (`t_<title>`): replace ("take") or extend ("both") the body of that toggle – found by its key, wherever it is on the page. A missing toggle -> a note. */
function applyToggle(doc, kind, key, md, mode, label, title) {
  const hit = TG.toggleTopics(doc, kind).find((t) => t.key === key);
  if (!hit && /^k_/.test(key) && mode !== "note") return addKToggle(doc, kind, key, title || label, placeDialogs(mdToBlocks(md))); // made in Kurator: a real topic (NPC: in the Dialog section) / section (location) with its key
  if (!hit || mode === "note") return applyText(doc, null, md, "note", label);
  const copy = JSON.parse(JSON.stringify(doc)); let parent = copy; for (const i of hit.path.slice(0, -1)) parent = parent.content[i]; const idx = hit.path[hit.path.length - 1]; const node = parent.content[idx];
  const blocks = placeDialogs(mdToBlocks(md), mode === "take" ? node.content.slice(1) : []);
  node.content = mode === "both" ? [...node.content, { type: "horizontalRule" }, ...blocks] : [node.content[0], ...(blocks.length ? blocks : [P("")])]; return copy;
}
/** A topic / section that was made in Kurator: a plain toggle titled with its name, carrying `kkey` so the next send finds it again. NPC: inside the Dialog section (made when missing); otherwise a top-level toggle after the last section. */
function addKToggle(doc, kind, key, title, blocks) {
  const tg = { type: "toggle", attrs: { open: false, level: 0, role: null, kkey: key }, content: [P(title || "Topic"), ...(blocks.length ? blocks : [P("")])] };
  const content = (doc.content || []).slice();
  if (kind === "npc") {
    const i = sectionIndex(doc, "dialog");
    if (i < 0) return insertSection(doc, newSection("dialog", null, [tg]));
    const sec = content[i]; const kids = (sec.content || []).slice(); const last = kids[kids.length - 1];
    if (last && last.type === "paragraph" && !textOf(last).trim() && kids.length > 1) kids.splice(kids.length - 1, 0, tg); else kids.push(tg);
    content[i] = { ...sec, content: kids }; return { ...doc, content };
  }
  let at = -1; content.forEach((n, i) => { if (isSection(n) || (n.attrs && n.attrs.kkey)) at = i; }); content.splice(at < 0 ? content.length : at + 1, 0, tg); return { ...doc, content };
}
const TEXTY = new Set(["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "callout", "codeBlock", "table", "horizontalRule"]);
/**
 * The page text of an NPC (what is not in a section, a toggle topic, a card, a stat block …; quotes are dialog and stay): "take" replaces it with the incoming text
 * where the old text started, "both" adds it under a rule after the old text, "note" makes a Notes section. Line breaks (Shift+Enter) come in as line breaks.
 */
function applyBody(doc, md, mode, label, { all = false } = {}) {
  if (mode === "note") return applyText(doc, null, md, "note", label);
  const blocks = placeDialogs(mdToBlocks(md)); const content = (doc.content || []).slice(); const isBody = (n) => TEXTY.has(n.type) && !isSection(n) && (all || QT.quoteOf(n) == null);
  const idx = content.map((n, i) => (isBody(n) ? i : -1)).filter((i) => i >= 0);
  if (mode === "both") { const at = idx.length ? idx[idx.length - 1] + 1 : 0; content.splice(at, 0, ...(idx.length ? [{ type: "horizontalRule" }] : []), ...blocks); return { ...doc, content }; }
  const first = idx.length ? idx[0] : 0; const next = content.filter((n, i) => !idx.includes(i)); next.splice(first, 0, ...blocks);
  return { ...doc, content: next.length ? next : [P("")] };
}
function applyStatblock(doc, value, name) {
  const sb = fromKurator(value); if (!sb) return doc; if (!sb.name) sb.name = name;
  let done = false;
  const walk = (n) => { if (!done && n.type === "statBlock") { done = true; return { ...n, attrs: { ...n.attrs, data: sb } }; } if (!n.content) return n; return { ...n, content: n.content.map(walk) }; };
  const next = { ...doc, content: (doc.content || []).map(walk) }; if (done) return next;
  const i = sectionIndex(doc, "stats"); const node = { type: "statBlock", attrs: { data: sb } };
  if (i >= 0) { const c = doc.content.slice(); c[i] = { ...c[i], content: [...c[i].content, node] }; return { ...doc, content: c }; }
  return insertSection(doc, newSection("stats", null, [node]));
}

/**
 * Apply. env: { src, ws } (ws: savePage, getPage, snapshotPage), decisions: { "<kuratorId>": { link: pageId | "new" | "skip", targets: { key: "take"|"both"|"note"|"skip" } } }.
 * Missing decisions use the plan's defaults (never a conflict: that needs an explicit choice). Returns { created, updated, skipped, entities: [{ kuratorId, kodexId, created, applied[], skipped[], targets: { key: { hash } } }] }.
 */
const foldName = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
/**
 * The NPC's Race and Age FIELDS from what Kurator sent (`profile.race` / `profile.age`, in the plain `profile` of the entity or as targets).
 *  - Age: the Age property is set when the page is new, when it has none yet, or when the age text was taken (it would otherwise stay in the Age section only).
 *  - Race: a Folk / Monster page with that title becomes the Race field when the page has none yet (a Race already set in Kodex is never overwritten – Kodex owns it).
 *    A race Kodex has no page for is kept as a "Race" text property so nothing is lost (and it exports again as the race).
 * Returns the page with `props` / `relations` changed (the doc is handled by the caller).
 */
function applyProfileFields(env, page, e, rows, applied, created) {
  const text = (k) => { const t = e.targets && e.targets[k]; const v = t && (t.markdown !== undefined ? t.markdown : t.value); const p = e.profile && e.profile[k.replace("profile.", "")]; const x = v != null && v !== "" ? v : p; return x == null ? "" : String(x).trim(); };
  const age = text("profile.age"), race = text("profile.race"); if (!age && !race) return page;
  const props = [...(page.props || [])], rel = [...(page.relations || [])];
  if (age) {
    const i = props.findIndex((q) => ["age", "alter"].includes(String(q.name).trim().toLowerCase())); const took = applied.includes("profile.age");
    if (i < 0) props.push({ name: "Age", type: "text", value: age }); else if (created || took) props[i] = { ...props[i], value: age };
  }
  if (race) {
    const hasRace = rel.some((r) => r.name === "Race") || props.some((q) => ["race", "rasse", "folk", "volk"].includes(String(q.name).trim().toLowerCase()) && String(q.value || "").trim());
    if (!hasRace) {
      const hit = env.src.listPages().filter((m) => (m.type === "folk" || m.type === "monster") && foldName(m.title) === foldName(race));
      if (hit.length) rel.push({ name: "Race", id: hit[0].id, title: hit[0].title }); else props.push({ name: "Race", type: "text", value: race });
    }
  }
  return { ...page, props, relations: rel };
}
function applyImport(env, pkg, decisions = {}, { now = new Date(), newId } = {}) {
  const plan = planImport(env.src, pkg); if (!plan.ok) return plan; const res = { ok: true, created: 0, updated: 0, skipped: 0, entities: [] };
  const ctx = plan.context || {}; const iso = now.toISOString(); const crypto = require("crypto"); const mkId = newId || (() => crypto.randomUUID());
  const rp = readPackage(pkg); const byK = new Map(rp.entities.map((e) => [e.kuratorId, e]));
  // DC checks first, so the chips in the texts resolve; a text may name a check by Kurator's id: it is rewritten to the Kodex id
  res.checks = []; const idMap = {};
  for (const c of plan.checks || []) {
    const act = (decisions.checks && (decisions.checks[c.kuratorId || c.id] || decisions.checks[c.id])) || c.defaultAction; const take = c.options.includes(act) && act === "take";
    if (c.kuratorId) idMap[c.kuratorId] = c.id;
    if (take && env.ws.saveDcCheck) { const old = env.ws.getDcCheck ? env.ws.getDcCheck(c.id) : null; env.ws.saveDcCheck({ ...c.check, createdAt: old ? old.createdAt : undefined, external: c.kuratorId ? { kurator: { id: c.kuratorId } } : (old && old.external) || undefined }); }
    res.checks.push({ id: c.id, kuratorId: c.kuratorId, status: c.status, applied: !!(take && env.ws.saveDcCheck) });
  }
  const fixLinks = (md) => (typeof md === "string" ? md.replace(/\(kodex-check:([\w-]+)\)/g, (m, id) => "(kodex-check:" + (idMap[id] || id) + ")") : md);
  for (const en of plan.entities) {
    const d = decisions[en.kuratorId] || {}; const choice = d.link === undefined ? (en.link.pageId || "new") : d.link; const e = byK.get(en.kuratorId);
    if (choice === "skip") { res.skipped++; res.entities.push({ kuratorId: en.kuratorId, kodexId: null, skipped: en.rows.map((r) => r.key), applied: [], targets: {} }); continue; }
    let page, created = false;
    if (choice === "new" || !choice) {
      const type = en.kind === "location" ? "location" : en.kind === "encounter" ? "encounter" : "npc"; page = { id: mkId(), kind: "page", parentId: null, type, title: en.name, tags: [], props: [], relations: [], icon: null, cover: { src: null }, doc: { type: "doc", content: [P("")] }, createdAt: iso, updatedAt: iso }; created = true;
    } else { page = env.ws.getPage(choice); if (!page) { res.skipped++; continue; } }
    const rows = created ? plan.entities.find((x) => x.kuratorId === en.kuratorId).rows : (choice === en.link.pageId ? en.rows : planFor(env, e, choice).rows);
    let doc = page.doc || { type: "doc", content: [P("")] }; const applied = [], skipped = []; const itemPatches = [];
    for (const r0 of rows) {
      const r = { ...r0, kurator: fixLinks(r0.kurator) };
      let act = (d.targets && d.targets[r.key]) || (r.status === "conflict" ? "skip" : r.defaultAction); if (!r.options.includes(act)) act = "skip";
      if (act === "skip" || r.status === "readonly") { skipped.push(r.key); continue; }
      if (r.base === "statblock") { doc = applyStatblock(doc, r.kurator, en.name); applied.push(r.key); continue; }
      if (r.itemId && (act === "take" || act === "both")) { itemPatches.push({ id: r.itemId, md: r.kurator, act }); applied.push(r.key); continue; } // an embedded item: its own page changes, not this one
      if (r.base === "note:body" && en.kind === "npc") { doc = applyBody(doc, r.kurator, act, r.title || r.label); applied.push(r.key); continue; }
      if (r.toggle) { doc = applyToggle(doc, en.kind === "encounter" ? "location" : en.kind, KM.baseKey(r.key).replace(/^(topic|beat):/, ""), r.kurator, act, r.title || r.label, r.title); applied.push(r.key); continue; }
      const role = KM.roleOfKey(r.key); let md = r.kurator;
      if (r.key.startsWith("note:") || r.base.startsWith("note:")) md = splitTitle(md).body;
      let title = r.title || null; if (/^note:/.test(r.base)) title = splitTitle(r.kurator).title || r.title || null;
      if (act === "take" && role && sectionIndex(doc, role) < 0 && title) { doc = insertSection(doc, newSection(role, title, placeDialogs(mdToBlocks(md)))); applied.push(r.key); continue; }
      doc = applyText(doc, role, md, act, (typeof r.kurator === "string" && splitTitle(r.kurator).title) || r.title || r.label); applied.push(r.key);
    }
    if (en.kind === "npc") page = applyProfileFields(env, page, e, rows, applied, created);
    page = { ...page, doc, external: { ...(page.external || {}), kurator: { ...((page.external && page.external.kurator) || {}), id: en.kuratorId, campaignId: ctx.campaignId || null, campaignName: ctx.campaignName || null, importedAt: iso } }, updatedAt: iso };
    if (!created && env.ws.snapshotPage) env.ws.snapshotPage(page.id);
    env.ws.savePage(page);
    for (const ip of itemPatches) { const item = env.ws.getPage(ip.id); if (!item) continue; if (env.ws.snapshotPage) env.ws.snapshotPage(item.id); env.ws.savePage({ ...item, doc: applyBody(item.doc || { type: "doc", content: [P("")] }, ip.md, ip.act, "", { all: true }), updatedAt: iso }); }
    const after = pageTargets(env.src, page.id).targets; const th = {}; for (const k of applied) th[k] = { hash: (after[KM.baseKey(k)] || {}).hash || null };
    res.entities.push({ kuratorId: en.kuratorId, kodexId: page.id, created, applied, skipped, targets: th }); if (created) res.created++; else if (applied.length) res.updated++; else res.skipped++;
  }
  return res;
}
function planFor(env, e, pageId) { const one = { format: FORMAT, context: {}, entities: [{ ...e, kodexId: pageId }] }; return planImport(env.src, one).entities[0]; }

module.exports = { titleOf, addKToggle, FORMAT, readPackage, planChecks, findCheck, planImport, applyImport, pageTargets, findPage, classify, splitTitle, applyText, applyToggle, applyBody, placeDialogs, applyStatblock };
