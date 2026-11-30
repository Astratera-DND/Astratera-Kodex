/**
 * To-do lists (todos.json). Pure logic shared by the store, the server, the UI and the tests. CommonJS.
 *
 *   { version: 1,
 *     sessions:  [{ id, date: "YYYY-MM-DD", title }]                       session dates (one shared calendar)
 *     kinds:     [{ id, name, icon, color }]                               the "types of work" (lore, music, dev …); colours = Notion colour names
 *     templates: [{ id, name, icon, color, groups: [node] }]  node = { id, name, kind|null, optional, off (left unticked by default), children: [node] } (any depth, max 5 levels; a node without a kind takes its parent's)
 *     lists:     [{ id, name, templateId, color, icon, kind|null, due, groups: [{ id, name, kind, parent|null }], archived, archivedAt, snoozeUntil, createdAt }]
 *                  due = { mode: "session", session: id } | { mode: "date", date } | { mode: "none" }
 *     items:     [{ id, list, group|null, also?: [{ list, group|null }] (linked into other lists – one item, shown in several places), text, type: "task"|"decision"|"head"|"note", done, doneAt, level 0-3, order, effort: ""|"s"|"m"|"l", now, later, pages: [pageId], createdAt, updatedAt }] }
 *
 * The Inbox is the built-in list with the id "inbox" (it is not stored in `lists`, its items have list: "inbox").
 * A group belongs to ONE list (so a template can have optional groups and a list can add its own), has a work kind and may have sub-groups (parent).
 * Item text may contain page links as tokens ⟦pageId⟧ (shown as @Title); `pages` is the list of those ids.
 * Dates are local calendar days ("YYYY-MM-DD"); "today" is always passed in by the caller.
 */
const INBOX = "inbox";
const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const TYPES = ["task", "decision", "head", "note"];
const EFFORT = ["", "s", "m", "l"];
const EFFORT_LABEL = { s: "5 min", m: "30 min", l: "big" };

const str = (v) => (v == null ? "" : String(v));
const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const newId = (p = "t") => p + "_" + rid();
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(str(s)) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const clip = (s, n) => str(s).replace(/\s+/g, " ").trim().slice(0, n);

// ---------------------------------------------------------------- dates
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = (now = new Date()) => ymd(now);
const dayNo = (s) => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);
/** Days from `from` to `to` (negative = in the past). */
const daysBetween = (from, to) => dayNo(to) - dayNo(from);
const addDays = (s, n) => { const t = new Date(dayNo(s) * 86400000 + n * 86400000); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (s) => new Date(dayNo(s) * 86400000).getUTCDay();
const fmtDate = (s) => (isDate(s) ? `${WEEKDAYS[weekday(s)]} ${+s.slice(8, 10)} ${MONTHS[+s.slice(5, 7) - 1].slice(0, 3)}${s.slice(0, 4) === String(new Date().getFullYear()) ? "" : " " + s.slice(0, 4)}` : "");
const inDays = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`);

// ---------------------------------------------------------------- defaults
const DEFAULT_KINDS = [
  { id: "lore", name: "Lore", icon: "📖", color: "blue" },
  { id: "notes", name: "Session notes", icon: "📝", color: "yellow" },
  { id: "art", name: "Concept art", icon: "🎨", color: "pink" },
  { id: "music", name: "Music", icon: "🎵", color: "purple" },
  { id: "sfx", name: "Sound effects", icon: "🔊", color: "orange" },
  { id: "rules", name: "Game mechanics", icon: "⚙️", color: "gray" },
  { id: "maps", name: "Battlemaps", icon: "🗺️", color: "green" },
  { id: "fight", name: "Encounters", icon: "⚔️", color: "red" },
  { id: "dev", name: "Tool / Dev", icon: "🛠️", color: "brown" },
  { id: "craft", name: "Painting & props", icon: "🖌️", color: "orange" },
];
const grp = (id, name, kind, optional = true, children = []) => ({ id, name, kind, optional, children: children.map((c, i) => (typeof c === "string" ? { id: id + "_" + i, name: c, kind: null, optional: true, children: [] } : { ...c, id: c.id || id + "_" + i })) });
const DEFAULT_TEMPLATES = [
  { id: "tpl_session", name: "Session prep", icon: "🎲", color: "purple", groups: [grp("g_lore", "Kodex lore", "lore"), grp("g_notes", "Kurator session notes", "notes"), grp("g_art", "Concept art", "art"), grp("g_music", "Music", "music"), grp("g_sfx", "SFX", "sfx"), grp("g_rules", "Game mechanics", "rules"), grp("g_maps", "Battlemaps", "maps"), grp("g_fight", "Encounters", "fight")] },
  { id: "tpl_dev", name: "Tool / Dev", icon: "🛠️", color: "brown", groups: [grp("g_feat", "Features", "dev"), grp("g_bugs", "Bugs", "dev"), grp("g_site", "Website", "dev")] },
  { id: "tpl_world", name: "Worldbuilding", icon: "🌍", color: "blue", groups: [grp("g_places", "Places", "lore"), grp("g_npcs", "NPCs", "lore"), grp("g_factions", "Factions", "lore"), grp("g_history", "History", "lore")] },
  { id: "tpl_craft", name: "Painting & props", icon: "🖌️", color: "orange", groups: [grp("g_minis", "Miniatures", "craft"), grp("g_props", "Props & handouts", "craft"), grp("g_terrain", "Terrain", "craft")] },
  { id: "tpl_quick", name: "Quick list", icon: "✅", color: "gray", groups: [] },
];
const clone = (x) => JSON.parse(JSON.stringify(x));
const defaultKinds = () => clone(DEFAULT_KINDS);
const defaultTemplates = () => clone(DEFAULT_TEMPLATES);

// ---------------------------------------------------------------- normalising
const color = (c, d = "gray") => (COLORS.includes(c) ? c : d);
function normGroup(g, i) { const r = g || {}; return { id: str(r.id) || newId("g"), name: clip(r.name, 80) || "Group", kind: r.kind ? str(r.kind) : null, color: COLORS.includes(r.color) ? r.color : null, parent: r.parent ? str(r.parent) : null, order: Number.isFinite(r.order) ? r.order : i }; }
function normDue(d) {
  const r = d && typeof d === "object" ? d : {};
  if (r.mode === "session" && r.session) return { mode: "session", session: str(r.session) };
  if (r.mode === "date" && isDate(r.date)) return { mode: "date", date: r.date };
  return { mode: "none" };
}
function normList(raw, i) {
  const r = raw || {}; const now = new Date().toISOString();
  return { id: str(r.id) || newId("l"), name: clip(r.name, 100) || "Untitled list", templateId: r.templateId ? str(r.templateId) : null, color: color(r.color, "gray"), icon: clip(r.icon, 24) || "✅", kind: r.kind ? str(r.kind) : null,
    due: normDue(r.due), groups: (Array.isArray(r.groups) ? r.groups : []).map(normGroup), archived: !!r.archived, archivedAt: r.archived ? r.archivedAt || now : null,
    snoozeUntil: isDate(r.snoozeUntil) ? r.snoozeUntil : null, createdAt: r.createdAt || now, order: Number.isFinite(r.order) ? r.order : i };
}
/** How far an item can be raised / lowered (steps; 0 = normal). ★ (now) and Later are separate and stay outside this range. */
const PRIO_MAX = 3;
// ---- rich items: a small ProseMirror document (formatting, lists, toggles, @mentions, several lines). `text` is its plain projection.
/** Plain text of an item document: one line per block, page mentions as ⟦id⟧ tokens. */
function docToText(doc) {
  const out = [];
  (function block(n, prefix) {
    if (!n) return;
    if (["paragraph", "heading", "codeBlock"].includes(n.type)) { out.push(prefix + inlineText(n)); return; }
    if (n.type === "listItem" || n.type === "taskItem") { let first = true; for (const c of n.content || []) { block(c, first ? prefix + (n.type === "taskItem" ? (n.attrs && n.attrs.checked ? "☑ " : "☐ ") : "• ") : prefix + "  "); first = false; } return; }
    if (n.type === "toggle" && n.attrs && (n.attrs.check === true || n.attrs.check === false)) { let first = true; for (const c of n.content || []) { block(c, first ? prefix + (n.attrs.check ? "☑ " : "☐ ") : prefix + "  "); first = false; } return; }
    if (n.content) { for (const c of n.content) block(c, prefix); return; }
    if (n.type === "hardBreak") return;
    const t = n.attrs && (n.attrs.title || n.attrs.label); if (t) out.push(prefix + t);
  })(doc, "");
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
function inlineText(n) {
  let s = "";
  for (const c of n.content || []) {
    if (c.type === "text") s += c.text; else if (c.type === "hardBreak") s += "\n"; else if (c.type === "pageMention" && c.attrs && c.attrs.id) s += "⟦" + c.attrs.id + "⟧"; else if (c.content) s += inlineText(c); else if (c.attrs && (c.attrs.label || c.attrs.title)) s += c.attrs.label || c.attrs.title;
  }
  return s;
}
/** True when a document is nothing but one plain line (text and page mentions, no formatting) – then the item needs no `doc`, just `text`. */
function isPlainDoc(doc) {
  const c = doc && doc.content; if (!Array.isArray(c)) return true; if (c.length > 1) return false; if (!c.length) return true;
  const p = c[0]; if (p.type !== "paragraph") return false; if (p.attrs && Object.keys(p.attrs).some((k) => p.attrs[k] && !["textAlign", "indent", "bid"].includes(k))) return false;
  return (p.content || []).every((n) => (n.type === "text" && !(n.marks && n.marks.length)) || (n.type === "pageMention" && !n.attrs.block));
}
/** A document that is stored on an item: valid, not too big, and more than a plain line. Otherwise null. */
function normDoc(doc) {
  if (!doc || typeof doc !== "object" || doc.type !== "doc" || !Array.isArray(doc.content)) return null;
  let j; try { j = JSON.stringify(doc); } catch (e) { return null; } if (j.length > 60000) return null;
  const d = JSON.parse(j); while (d.content.length > 1) { const l = d.content[d.content.length - 1]; if (l.type === "paragraph" && !(l.content && l.content.length)) d.content.pop(); else break; } // trailing empty lines
  return isPlainDoc(d) ? null : d;
}
function docMentions(doc) { const out = []; (function w(n) { if (!n) return; if (n.type === "pageMention" && n.attrs && n.attrs.id && !out.includes(n.attrs.id)) out.push(n.attrs.id); for (const c of n.content || []) w(c); })(doc); return out; }

/** Extra places an item is shown in ("linked into" another list / group): [{ list, group|null, order? }], never the Inbox, never its own place. `order` = where among the items of that container (none = after them). */
function normAlso(raw, home, homeGroup) {
  const out = []; const seen = new Set([home + "|" + (homeGroup || "")]);
  for (const a of Array.isArray(raw) ? raw : []) { const list = str(a && a.list); if (!list || list === INBOX) continue; const group = a.group ? str(a.group) : null; const k = list + "|" + (group || ""); if (seen.has(k)) continue; seen.add(k); const order = Number(a.order); out.push(Number.isFinite(order) ? { list, group, order } : { list, group }); if (out.length >= 8) break; }
  return out;
}
function normItem(raw, i) {
  const r = raw || {}; const now = new Date().toISOString(); const doc = normDoc(r.doc); const prio = Math.max(-PRIO_MAX, Math.min(PRIO_MAX, Math.round(Number(r.prio)) || 0));
  const text = doc ? docToText(doc).replace(/\r/g, "").slice(0, 4000) : str(r.text).replace(/\r/g, "").replace(/\n+/g, " ").slice(0, 600);
  const pages = doc ? [...new Set([...linkIds(text), ...docMentions(doc)])] : linkIds(text);
  const home = str(r.list) || INBOX, homeGroup = r.group ? str(r.group) : null; const also = normAlso(r.also, home, homeGroup);
  return { id: str(r.id) || newId("i"), list: home, group: homeGroup, text, ...(also.length ? { also } : {}), ...(doc ? { doc } : {}), ...(prio ? { prio } : {}), type: TYPES.includes(r.type) ? r.type : "task", done: !!r.done && (r.type === undefined || r.type === "task" || r.type === "decision"),
    doneAt: r.done ? r.doneAt || now : null, level: Math.max(0, Math.min(3, Number(r.level) | 0)), order: Number.isFinite(r.order) ? r.order : i, effort: EFFORT.includes(r.effort) ? r.effort : "", now: !!r.now, later: !!r.later,
    pages, createdAt: r.createdAt || now, updatedAt: r.updatedAt || now };
}
const normSession = (s) => ({ id: str(s && s.id) || newId("s"), date: isDate(s && s.date) ? s.date : null, title: clip(s && s.title, 80) || "Session" });
const normKind = (k) => ({ id: str(k && k.id) || newId("k"), name: clip(k && k.name, 60) || "Kind", icon: clip(k && k.icon, 24) || "•", color: color(k && k.color, "gray") });
const MAX_DEPTH = 5;
function normNode(g, depth) {
  const r = g || {}; return { id: str(r.id) || newId("g"), name: clip(r.name, 80) || (depth ? "Sub-group" : "Group"), kind: r.kind ? str(r.kind) : null, color: COLORS.includes(r.color) ? r.color : null, optional: r.optional !== false, off: r.off === true, children: depth + 1 >= MAX_DEPTH ? [] : (Array.isArray(r.children) ? r.children : []).map((c) => normNode(c, depth + 1)) };
}
function normTemplate(t) {
  const r = t || {}; return { id: str(r.id) || newId("tpl"), name: clip(r.name, 80) || "Template", icon: clip(r.icon, 24) || "✅", color: color(r.color, "gray"), groups: (Array.isArray(r.groups) ? r.groups : []).map((g) => normNode(g, 0)) };
}
/** Raw file content (or nothing) -> a complete, valid document. A missing file / missing kinds / templates are filled with the defaults. */
function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {}; const had = (k) => Array.isArray(r[k]) && r[k].length;
  return cleanLinks({ version: 1,
    sessions: (Array.isArray(r.sessions) ? r.sessions : []).map(normSession).filter((s) => s.date),
    kinds: (had("kinds") ? r.kinds : defaultKinds()).map(normKind),
    templates: (Array.isArray(r.templates) && (r.templates.length || r.templatesSeeded) ? r.templates : defaultTemplates()).map(normTemplate), templatesSeeded: true,
    lists: (Array.isArray(r.lists) ? r.lists : []).map(normList),
    items: (Array.isArray(r.items) ? r.items : []).map(normItem) });
}



// ---------------------------------------------------------------- groups of a list: move one (with everything inside) to another place
/**
 * Move group `id` of a list: pos "inside" = last sub-group of `target`, "before" / "after" = next to `target` (same parent), target null = end of the top level.
 * Items follow their group automatically (they only know the group id). Returns { ok:true, groups } (new array) or { ok:false, reason }.
 */
function moveGroup(groups, id, target, pos = "inside") {
  const gs = groups.map((g) => ({ ...g })); const g = gs.find((x) => x.id === id); if (!g) return { ok: false, reason: "no such group" };
  const kids = (pid) => gs.filter((x) => (x.parent || null) === pid);
  const sub = new Set(); (function w(pid) { for (const k of kids(pid)) { if (!sub.has(k.id)) { sub.add(k.id); w(k.id); } } })(id);
  const t = target ? gs.find((x) => x.id === target) : null; if (target && !t) return { ok: false, reason: "no such target" };
  if (target && (target === id || sub.has(target))) return { ok: false, reason: "a group cannot go into itself" };
  const parent = !t ? null : pos === "inside" ? t.id : t.parent || null;
  const depthOf = (gid) => { let d = 0, c = gs.find((x) => x.id === gid); while (c && c.parent) { d++; c = gs.find((x) => x.id === c.parent); } return d; };
  const height = (function h(gid) { const k = kids(gid); return k.length ? 1 + Math.max(...k.map((c) => h(c.id))) : 0; })(id);
  const newDepth = parent ? depthOf(parent) + 1 : 0; if (newDepth + height >= MAX_DEPTH) return { ok: false, reason: "too deep" };
  const sib = kids(parent).filter((x) => x.id !== id).sort(byOrder);
  let at = sib.length; if (t && pos !== "inside") { const i = sib.findIndex((x) => x.id === t.id); at = pos === "before" ? i : i + 1; }
  g.parent = parent; sib.splice(at, 0, g); sib.forEach((x, i) => { x.order = i; });
  return { ok: true, groups: gs };
}

// ---------------------------------------------------------------- quick add: where can a to-do go?
const foldS = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Every place a to-do can be put: the Inbox, each active list, and each group / sub-group of it ("List › Group › Sub"). */
function destinations(data) {
  const out = [{ key: INBOX + "|", list: INBOX, group: null, path: ["Inbox"] }];
  for (const l of data.lists.filter((x) => !x.archived).slice().sort(byOrder)) {
    out.push({ key: l.id + "|", list: l.id, group: null, path: [l.name] });
    const walk = (parent, trail) => { for (const g of l.groups.filter((x) => (x.parent || null) === parent).sort(byOrder)) { const p = [...trail, g.name]; out.push({ key: l.id + "|" + g.id, list: l.id, group: g.id, path: [l.name, ...p] }); walk(g.id, p); } };
    walk(null, []);
  }
  return out;
}
/** "s14" fits [session, 14, prep]: the word is cut into pieces, each the start of a later word. */
function abbrev(w, toks, from = 0) {
  if (!w) return true;
  for (let j = from; j < toks.length; j++) for (let n = Math.min(w.length, toks[j].length); n >= 1; n--) if (toks[j].startsWith(w.slice(0, n)) && abbrev(w.slice(n), toks, j + 1)) return true;
  return false;
}
/**
 * Search the places by typing a few letters of each part ("s14 mu" = Session 14 prep › Music). Every word must match the start of a word
 * of the path (or sit inside it); places you used lately / often come first. usage: { key: { n, last (ms) } }.
 */
function rankDestinations(dests, query, usage = {}, nowMs = Date.now()) {
  const words = foldS(query).split(/\s+/).filter(Boolean);
  const fre = (d) => { const u = usage[d.key]; if (!u) return 0; const hrs = (nowMs - (u.last || 0)) / 3600000; return Math.log(1 + (u.n || 0)) + (hrs < 1 ? 2 : hrs < 24 ? 1 : hrs < 168 ? 0.4 : 0); };
  const rows = [];
  dests.forEach((d, i) => {
    const segs = d.path.map(foldS); const toks = segs.flatMap((sg) => sg.split(/[^a-z0-9]+/).filter(Boolean)); let score = 0, ok = true;
    for (const w of words) {
      let best = 0;
      if (segs.some((sg, k) => sg.startsWith(w) && (k === segs.length - 1 ? (best = Math.max(best, 4)) : (best = Math.max(best, 3))))) { /* start of a whole part */ }
      if (!best && toks.some((t) => t.startsWith(w))) best = 2.5;
      if (!best && segs.some((sg) => abbrev(w, sg.split(/[^a-z0-9]+/).filter(Boolean)))) best = 2;
      if (!best && segs.some((sg) => sg.includes(w))) best = 1;
      if (!best) { ok = false; break; } score += best;
    }
    if (ok) rows.push({ d, score: score + fre(d), i });
  });
  rows.sort((a, b) => b.score - a.score || a.i - b.i);
  return rows.map((r) => r.d);
}
/** Trailing "!", "!!", "!!!" of a plain text = that many priority steps; returns the text without them. */
function splitBang(text) {
  const m = /^([\s\S]*?)\s*(!{1,3})$/.exec(String(text || "")); if (!m || !m[1].trim()) return { text: String(text || ""), prio: 0 };
  return { text: m[1].trim(), prio: m[2].length };
}

// ---------------------------------------------------------------- operations (applied locally by the UI first and then on the server – the same code)
const COLL = { sessions: normSession, kinds: normKind, templates: normTemplate, lists: normList, items: normItem };
/**
 * ops: [{ op: "put", coll, value }]   insert, or merge `value` into the entry with the same id (lists / items / sessions / kinds / templates)
 *      [{ op: "del", coll, id }]      remove (deleting a list removes its items; deleting a session detaches the lists that followed it)
 *      [{ op: "restoreTemplates" }]   put the built-in templates back (existing ones with the same id are replaced)
 * Mutates and returns `data`.
 */
function applyOps(data, ops) {
  for (const o of ops || []) {
    if (!o) continue;
    if (o.op === "put" && COLL[o.coll] && o.value && typeof o.value === "object") {
      const arr = data[o.coll]; const i = o.value.id ? arr.findIndex((x) => x.id === o.value.id) : -1; const now = new Date().toISOString();
      if (i >= 0) { const merged = { ...arr[i], ...o.value }; if (o.coll === "items") { merged.updatedAt = now; if ("done" in o.value) merged.doneAt = o.value.done ? arr[i].doneAt || now : null; } if (o.coll === "lists" && "archived" in o.value) merged.archivedAt = o.value.archived ? arr[i].archivedAt || now : null; arr[i] = COLL[o.coll](merged, i); }
      else { const e = COLL[o.coll](o.value, arr.length); if (o.coll === "items" && !Number.isFinite(o.value.order)) e.order = nextOrder(data.items, e.list, e.group); if (o.coll === "lists" && !Number.isFinite(o.value.order)) e.order = arr.reduce((m, x) => Math.max(m, x.order), -1) + 1; arr.push(e); }
    } else if (o.op === "del" && COLL[o.coll]) {
      data[o.coll] = data[o.coll].filter((x) => x.id !== o.id);
      if (o.coll === "lists") data.items = data.items.filter((x) => x.list !== o.id);
      if (o.coll === "sessions") for (const l of data.lists) if (l.due.mode === "session" && l.due.session === o.id) l.due = { mode: "none" };
    } else if (o.op === "restoreTemplates") {
      const d = defaultTemplates().map(normTemplate); const ids = new Set(d.map((t) => t.id)); data.templates = [...d, ...data.templates.filter((t) => !ids.has(t.id))];
    }
  }
  cleanLinks(data);
  return data;
}
/** Links into lists that are gone are dropped; links into a group that is gone fall back to the list itself. */
function cleanLinks(data) {
  const lists = new Map(data.lists.map((l) => [l.id, l]));
  for (const it of data.items) {
    if (!it.also || !it.also.length) continue;
    const fixed = normAlso(it.also.filter((a) => lists.has(a.list)).map((a) => ({ list: a.list, group: a.group && lists.get(a.list).groups.some((g) => g.id === a.group) ? a.group : null, ...(Number.isFinite(a.order) ? { order: a.order } : {}) })), it.list, it.group || null);
    if (fixed.length) it.also = fixed; else delete it.also;
  }
  return data;
}
/** An order value that puts a new entry at the end of its container (list + group). */
/** All group ids below `id` (children, grandchildren …) of a list. */
function descendants(list, id) { const out = []; const add = (p) => { for (const g of list.groups) if (g.parent === p) { out.push(g.id); add(g.id); } }; add(id); return out; }
function nextOrder(items, list, group) { let m = 0; for (const x of items) if (x.list === list && (x.group || null) === (group || null)) m = Math.max(m, x.order + 1); return m; }
/** An order value between two neighbours (either may be null). */
const orderBetween = (a, b) => (a == null && b == null ? 0 : a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2);

// ---------------------------------------------------------------- links in item text
const LINK_RE = /⟦([\w:-]+)⟧/g;
const linkIds = (text) => { const out = []; for (const m of str(text).matchAll(LINK_RE)) if (!out.includes(m[1])) out.push(m[1]); return out; };
/** Text as typed: page tokens become @Title (titleOf(id) -> string | null). */
const toTyped = (text, titleOf) => str(text).replace(LINK_RE, (m, id) => "@" + (titleOf(id) || "page"));
/** Typed text -> stored text: every "@Title" that is in `known` ({ title: id }) becomes a token again (longest title first). */
function fromTyped(text, known) {
  let t = str(text); const titles = Object.keys(known || {}).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const title of titles) t = t.split("@" + title).join("⟦" + known[title] + "⟧");
  return t;
}

// ---------------------------------------------------------------- paste: a messy list becomes items
/**
 * One item per line. Bullets (* - • and "- [ ]") are dropped, the indentation becomes the level, ~~struck~~ lines are done, a line ending with ":" is a header,
 * a line ending with "?" is an open decision, markdown links keep their label, empty bullets are skipped.
 */
function parsePaste(text) {
  const out = []; const stack = [];
  for (let raw of str(text).replace(/\r/g, "").split("\n")) {
    const ws = /^[ \t]*/.exec(raw)[0].replace(/\t/g, "    ").length; let line = raw.trim(); if (!line) continue;
    let done = false; let m;
    if ((m = /^(?:[-*•]\s+)?\[( |x|X)\]\s*(.*)$/.exec(line))) { done = m[1] !== " "; line = m[2]; }
    else if ((m = /^[-*•]\s+(.*)$/.exec(line)) || (m = /^[-*•]$/.exec(line) && ["", ""])) { line = (m[1] || "").trim(); }
    line = line.replace(/\[([^\]]*)\]\((?:[^)]*)\)/g, "$1");
    if ((m = /^~~(.+)~~$/.exec(line))) { done = true; line = m[1].trim(); }
    if (!line) continue;
    while (stack.length && stack[stack.length - 1] > ws) stack.pop();
    if (!stack.length || stack[stack.length - 1] < ws) stack.push(ws);
    const level = Math.min(3, stack.length - 1);
    const head = /:$/.test(line); const type = head ? "head" : /\?$/.test(line) ? "decision" : "task";
    out.push({ text: head ? line.replace(/:$/, "") : line, type, done: head ? false : done, level });
  }
  return out;
}

// ---------------------------------------------------------------- queries
const listById = (data, id) => data.lists.find((l) => l.id === id) || null;
const sessionById = (data, id) => data.sessions.find((s) => s.id === id) || null;
const kindById = (data, id) => data.kinds.find((k) => k.id === id) || null;
const isTask = (it) => it.type === "task" || it.type === "decision";
const itemsOfList = (data, listId) => data.items.filter((i) => i.list === listId).sort((a, b) => a.order - b.order);
const byOrder = (a, b) => a.order - b.order;
/** Items whose HOME is this container (list root when group is null, else the group). */
const itemsAt = (data, listId, groupId) => data.items.filter((i) => i.list === listId && (i.group || null) === (groupId || null));
/** Items of OTHER places that are linked into this container. */
const linkedAt = (data, listId, groupId) => data.items.filter((i) => i.also && i.also.some((a) => a.list === listId && (a.group || null) === (groupId || null)));
/** Every item that belongs to a list: at home in it, or linked into it. */
const itemsIn = (data, listId) => data.items.filter((i) => i.list === listId || (i.also && i.also.some((a) => a.list === listId)));
/**
 * What a container (list root or group) shows, in order: its own items and the links into it, mixed by `order`.
 * A link is a copy of the item with `_ref: { list, group }`, level 0 and the `order` of the link (links without one come after the own items).
 */
const itemOrder = (data, id) => { const i = data.items.find((x) => x.id === id); return i ? i.order : 0; };
function containerRows(data, listId, groupId) {
  const g = groupId || null; const own = itemsAt(data, listId, g).sort(byOrder); const top = own.length ? own[own.length - 1].order : 0;
  const links = linkedAt(data, listId, g).map((i) => { const a = i.also.find((x) => x.list === listId && (x.group || null) === g); return { ...i, level: 0, order: a && Number.isFinite(a.order) ? a.order : null, _ref: { list: listId, group: g } }; });
  const loose = links.filter((l) => l.order == null).sort((x, y) => (itemOrder(data, x.id) - itemOrder(data, y.id)) || 0); // links without a place keep the order of the items themselves
  loose.forEach((l, k) => { l.order = top + 1 + k; });
  return [...own, ...links].sort(byOrder);
}
/** The `order` that puts something right after the row `afterId` (or at the end when null) of a container. */
function orderAfter(data, listId, groupId, afterId) {
  const rows = containerRows(data, listId, groupId); const i = afterId ? rows.findIndex((r) => r.id === afterId) : rows.length - 1;
  if (i < 0 || !rows.length) return rows.length ? rows[rows.length - 1].order + 1 : 0;
  return orderBetween(rows[i].order, rows[i + 1] ? rows[i + 1].order : null);
}
/** The `order` that puts something right before the row `beforeId` of a container. */
function orderBefore(data, listId, groupId, beforeId) {
  const rows = containerRows(data, listId, groupId); const i = rows.findIndex((r) => r.id === beforeId); if (i < 0) return orderAfter(data, listId, groupId, null);
  return orderBetween(i > 0 ? rows[i - 1].order : null, rows[i].order);
}
const isLinkedHere = (it, listId, groupId) => !(it.list === listId && (it.group || null) === (groupId || null));
/** Rank for a flat list (By kind): ★ first, then higher priority, then the manual order. */
const byRank = (a, b) => (b.now ? 1 : 0) - (a.now ? 1 : 0) || (b.prio || 0) - (a.prio || 0) || a.order - b.order;
/**
 * The order in which the items of one container are SHOWN: items come in manual order; headers stay where they are and split the list
 * into stretches; inside a stretch the top-level items (each with the indented items below it) are sorted ★ first, then by priority,
 * then by manual order; the indented items of one item are sorted the same way.
 */
function arrange(items) {
  const out = []; let seg = [];
  const flush = () => { out.push(...arrangeSeg(seg)); seg = []; };
  for (const it of items) { if (it.type === "head") { flush(); out.push(it); } else seg.push(it); }
  flush(); return out;
}
function arrangeSeg(seg) {
  if (seg.length < 2) return seg.slice();
  const base = Math.min(...seg.map((i) => i.level)); const units = [];
  for (const it of seg) { if (it.level <= base || !units.length) units.push([it]); else units[units.length - 1].push(it); }
  const idx = new Map(units.map((u, i) => [u, i]));
  units.sort((a, b) => (b[0].now ? 1 : 0) - (a[0].now ? 1 : 0) || (b[0].prio || 0) - (a[0].prio || 0) || idx.get(a) - idx.get(b));
  return units.flatMap((u) => [u[0], ...arrangeSeg(u.slice(1))]);
}

/** { date, source: "session"|"date"|null, session|null } – when the list is due. */
function dueOf(data, list) {
  if (!list || !list.due) return { date: null, source: null, session: null };
  if (list.due.mode === "session") { const s = sessionById(data, list.due.session); return s ? { date: s.date, source: "session", session: s } : { date: null, source: null, session: null }; }
  if (list.due.mode === "date") return { date: list.due.date, source: "date", session: null };
  return { date: null, source: null, session: null };
}
/** Counts of a list. By default only items at home in it (so that sums over all lists count every item once); `withLinked` adds the items linked into it. */
function stats(data, listId, withLinked = false) {
  let open = 0, done = 0, now = 0; for (const i of withLinked ? itemsIn(data, listId) : data.items) if ((withLinked || i.list === listId) && isTask(i)) { if (i.done) done++; else { open++; if (i.now) now++; } }
  return { open, done, total: open + done, now };
}
/** Sessions that have not happened yet (today counts as upcoming), soonest first. */
const upcomingSessions = (data, today) => data.sessions.filter((s) => s.date >= today).sort((a, b) => a.date.localeCompare(b.date));
const nextSession = (data, today) => upcomingSessions(data, today)[0] || null;

/** The ONE next date for the top bar: the soonest upcoming session or list due date. { date, days, kind, title, listId|null, session|null, open } or null. */
function nextDate(data, today) {
  const cands = [];
  const ns = nextSession(data, today);
  if (ns) { let open = 0; for (const l of data.lists) if (!l.archived && l.due.mode === "session" && l.due.session === ns.id) open += stats(data, l.id).open; cands.push({ date: ns.date, kind: "session", title: ns.title, listId: null, session: ns, open }); }
  for (const l of data.lists) { if (l.archived) continue; const d = dueOf(data, l); if (d.source === "date" && d.date >= today) cands.push({ date: d.date, kind: "list", title: l.name, listId: l.id, session: null, open: stats(data, l.id).open }); }
  cands.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "session" ? -1 : 1));
  const c = cands[0]; return c ? { ...c, days: daysBetween(today, c.date) } : null;
}
/** Lists whose date has passed and nobody answered "have you done that?" yet (snoozed for today). */
function needsReview(data, today) {
  return data.lists.filter((l) => { if (l.archived) return false; const d = dueOf(data, l); return d.date && d.date < today && !(l.snoozeUntil && l.snoozeUntil >= today); });
}
/** Everything marked on a day: [{ type: "session"|"list", title, listId, color }]. */
function onDay(data, date) {
  const out = []; for (const s of data.sessions) if (s.date === date) out.push({ type: "session", id: s.id, title: s.title, listId: null, color: "purple" });
  for (const l of data.lists) { if (l.archived) continue; const d = dueOf(data, l); if (d.source === "date" && d.date === date) out.push({ type: "list", id: l.id, title: l.name, listId: l.id, color: l.color }); else if (d.source === "session" && d.date === date) out.push({ type: "list", id: l.id, title: l.name, listId: l.id, color: l.color, viaSession: true }); }
  return out;
}
/** Open to-dos that link a page. */
const itemsLinking = (data, pageId) => data.items.filter((i) => isTask(i) && !i.done && i.pages.includes(pageId) && (i.list === INBOX || (listById(data, i.list) && !listById(data, i.list).archived)));
/** The colour a group is shown in: its own, else the parent's, else its kind's (or the parent's kind), else the list's. */
function groupColor(data, list, g) {
  for (let c = g, n = 0; c && n < 8; n++) { if (c.color) return c.color; c = c.parent ? list.groups.find((x) => x.id === c.parent) : null; }
  const k = kindById(data, g.kind) || (g.parent && kindById(data, (list.groups.find((x) => x.id === g.parent) || {}).kind)); return k ? k.color : list.color;
}
/** The kind of an item: its group's kind (or the parent group's), else the list's. */
function kindOf(data, item) {
  const l = listById(data, item.list); if (!l) return null; let g = item.group ? l.groups.find((x) => x.id === item.group) : null;
  while (g) { if (g.kind) return g.kind; g = g.parent ? l.groups.find((x) => x.id === g.parent) : null; }
  return l.kind || null;
}
/** Display colour of an item's container: its kind's colour, else the list's. */
const colorOf = (data, item) => { const k = kindById(data, kindOf(data, item)); if (k) return k.color; const l = listById(data, item.list); return l ? l.color : "gray"; };


// ---------------------------------------------------------------- template trees (pure; every function returns a new tree and never touches its input)
const cloneTree = (nodes) => JSON.parse(JSON.stringify(nodes || []));
/** A copy of nodes with fresh ids (same names / kinds / structure) – for copy & paste. */
const freshTree = (nodes) => (nodes || []).map((n) => ({ ...n, id: newId("g"), children: freshTree(n.children) }));
/** Every node in tree order: { node, parent (node|null), depth, siblings (array), index }. */
function treeFlat(nodes, parent = null, depth = 0, out = []) { (nodes || []).forEach((node, index) => { out.push({ node, parent, depth, siblings: nodes, index }); treeFlat(node.children, node, depth + 1, out); }); return out; }
const treeFind = (nodes, id) => treeFlat(nodes).find((e) => e.node.id === id) || null;
const treeHeight = (node) => 1 + Math.max(0, ...(node.children || []).map(treeHeight));
/** Of a set of ids only those whose ancestors are not in the set (a selected group carries its sub-groups along), in tree order. */
function treeTop(nodes, ids) { const set = new Set(ids); const flat = treeFlat(nodes); const out = []; const skip = []; for (const e of flat) { if (!set.has(e.node.id)) continue; if (skip.some((a) => insideOf(flat, e.node.id, a))) continue; out.push(e.node.id); skip.push(e.node.id); } return out; }
function insideOf(flat, id, ancestorId) { const a = flat.find((e) => e.node.id === ancestorId); return !!a && treeFlat(a.node.children).some((e) => e.node.id === id); }
/**
 * Move the groups `ids` next to / into `targetId` (pos: "inside" = last child, "before", "after"); targetId null = end of the top level.
 * -> { groups, ok, reason }. Not allowed: into itself or one of its own sub-groups, deeper than MAX_DEPTH.
 */
function treeMove(groups, ids, targetId, pos = "inside") {
  const g = cloneTree(groups); const top = treeTop(g, ids); if (!top.length) return { groups, ok: false, reason: "nothing selected" };
  const flat = treeFlat(g); const t = targetId ? flat.find((e) => e.node.id === targetId) : null;
  if (targetId && !t) return { groups, ok: false, reason: "no such target" };
  for (const id of top) { if (targetId && (id === targetId || insideOf(flat, targetId, id))) return { groups, ok: false, reason: "a group cannot go into itself" }; }
  const base = !t ? 0 : pos === "inside" ? t.depth + 1 : t.depth; const tallest = Math.max(...top.map((id) => treeHeight(flat.find((e) => e.node.id === id).node)));
  if (base + tallest > MAX_DEPTH) return { groups, ok: false, reason: "at most " + MAX_DEPTH + " levels" };
  const moving = top.map((id) => flat.find((e) => e.node.id === id).node);
  for (const id of top) { const e = treeFlat(g).find((x) => x.node.id === id); e.siblings.splice(e.index, 1); } // take out (target is looked up again below: indexes moved)
  if (!t) { g.push(...moving); return { groups: g, ok: true }; }
  const t2 = treeFlat(g).find((e) => e.node.id === targetId);
  if (pos === "inside") t2.node.children.push(...moving); else t2.siblings.splice(t2.index + (pos === "after" ? 1 : 0), 0, ...moving);
  return { groups: g, ok: true };
}
/** Put new nodes (already with fresh ids) into `parentId` (null = top level) at the end. -> { groups, ok, reason } */
function treeInsert(groups, parentId, nodes) {
  const g = cloneTree(groups); const add = cloneTree(nodes); const h = Math.max(0, ...add.map(treeHeight));
  if (!parentId) { if (h > MAX_DEPTH) return { groups, ok: false, reason: "at most " + MAX_DEPTH + " levels" }; g.push(...add); return { groups: g, ok: true }; }
  const t = treeFind(g, parentId); if (!t) return { groups, ok: false, reason: "no such group" };
  if (t.depth + 1 + h > MAX_DEPTH) return { groups, ok: false, reason: "at most " + MAX_DEPTH + " levels" };
  t.node.children.push(...add); return { groups: g, ok: true };
}
/** Remove the groups with `ids` (with everything inside them). */
function treeRemove(groups, ids) { const g = cloneTree(groups); for (const id of treeTop(g, ids)) { const e = treeFind(g, id); if (e) e.siblings.splice(e.index, 1); } return g; }
/** Change fields of the groups with `ids`. */
function treeSet(groups, ids, patch) { const g = cloneTree(groups); const set = new Set(ids); for (const e of treeFlat(g)) if (set.has(e.node.id)) Object.assign(e.node, patch); return g; }

// ---------------------------------------------------------------- templates -> lists
/** A new list from a template. picks = { [templateGroupId]: false } leaves an optional group out; extra = [{ name, kind, parent? }] adds own groups. due = see top. */
function listFromTemplate(tpl, { name, due, picks = {}, extra = [] } = {}) {
  const groups = []; let n = 0;
  const walk = (nodes, parent, inherit) => { for (const g of nodes || []) { if (picks[g.id] === false) continue; const id = newId("g"), kind = g.kind || inherit || null; groups.push({ id, name: g.name, kind, color: g.color || null, parent, order: n++ }); if (picks[g.id + ":children"] !== false) walk(g.children, id, kind); } };
  walk(tpl ? tpl.groups : [], null, null);
  for (const e of extra) groups.push({ id: newId("g"), name: clip(e.name, 80) || "Group", kind: e.kind || null, parent: e.parent || null, order: n++ });
  return { id: newId("l"), name: clip(name, 100) || (tpl ? tpl.name : "New list"), templateId: tpl ? tpl.id : null, color: tpl ? tpl.color : "gray", icon: tpl ? tpl.icon : "✅", kind: null, due: due || { mode: "none" }, groups };
}
/** The structure of a list as a template (groups with their kinds and sub-groups; everything optional). */
function templateFromList(list, name) {
  const tree = (parent) => list.groups.filter((g) => (g.parent || null) === parent).sort(byOrder).map((g) => ({ id: newId("g"), name: g.name, kind: g.kind, color: g.color || null, optional: true, children: tree(g.id) }));
  return { id: newId("tpl"), name: clip(name, 80) || list.name, icon: list.icon, color: list.color, groups: tree(null) };
}

// ---------------------------------------------------------------- checkboxes written in pages
const textOfNode = (n) => (!n ? "" : n.type === "text" ? n.text || "" : n.type === "pageMention" ? (n.attrs && n.attrs.label) || "" : n.type === "hardBreak" ? " " : (n.content || []).map(textOfNode).join(""));
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
/** The to-do checkboxes of a page document: [{ key, text, checked }] (key = position + a hash of the text, so a moved or edited box is not toggled by mistake). */
function pageTasks(doc) {
  const out = []; let n = 0;
  (function walk(node) { if (!node) return; if (node.type === "taskItem" || (node.type === "toggle" && node.attrs && (node.attrs.check === true || node.attrs.check === false))) { const first = (node.content || []).find((c) => c.type === "paragraph"); const text = first ? textOfNode(first).replace(/\s+/g, " ").trim() : ""; out.push({ key: n + ":" + hash(text), text, checked: node.type === "toggle" ? node.attrs.check === true : !!(node.attrs && node.attrs.checked) }); n++; } for (const c of node.content || []) walk(c); })(doc);
  return out;
}
/** Sets one checkbox of a page document (mutates). false when the key does not match (the page changed since). */
function setPageTask(doc, key, checked) {
  let n = 0, ok = false;
  (function walk(node) { if (!node || ok) return; if (node.type === "taskItem" || (node.type === "toggle" && node.attrs && (node.attrs.check === true || node.attrs.check === false))) { const first = (node.content || []).find((c) => c.type === "paragraph"); const text = first ? textOfNode(first).replace(/\s+/g, " ").trim() : ""; if (n + ":" + hash(text) === key) { node.attrs = node.type === "toggle" ? { ...node.attrs, check: !!checked } : { ...(node.attrs || {}), checked: !!checked }; ok = true; return; } n++; } for (const c of node.content || []) walk(c); })(doc);
  return ok;
}

module.exports = {
  groupColor,  moveGroup,  destinations, rankDestinations, splitBang,  PRIO_MAX, byRank, arrange,  docToText, isPlainDoc, normDoc, docMentions, INBOX, COLORS, TYPES, EFFORT, EFFORT_LABEL, newId, isDate, todayStr, ymd, daysBetween, addDays, fmtDate, inDays, weekday, MONTHS, WEEKDAYS, defaultKinds, defaultTemplates, normalize, applyOps, cloneTree, freshTree, treeFlat, treeFind, treeHeight, treeTop, treeMove, treeInsert, treeRemove, treeSet, MAX_DEPTH, descendants, nextOrder, orderBetween,
  linkIds, toTyped, fromTyped, parsePaste, listById, sessionById, kindById, isTask, itemsOfList, byOrder, itemsAt, linkedAt, itemsIn, isLinkedHere, containerRows, orderAfter, orderBefore, cleanLinks, dueOf, stats, upcomingSessions, nextSession, nextDate, needsReview, onDay, itemsLinking, kindOf, colorOf,
  listFromTemplate, templateFromList, pageTasks, setPageTask };
