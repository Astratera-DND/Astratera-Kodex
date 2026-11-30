/**
 * Concepts: pages of type "concept" ("how things work": money, communication, weapon rules, ship combat, oxygen …).
 * A concept is a normal page; the only extra field is `conceptCat` = id of its category.
 * Categories are a small tree kept in the workspace settings (`conceptCats`: [{ id, name, icon, color, parent, order }]).
 * Until the user changes anything the defaults below are used (nothing is stored). The tree can be any depth; the viewer shows two
 * columns (main categories | the level you are in) with a back button, so depth never means opening and closing branches.
 * Pure CommonJS: shared by the store, the viewer, the import tool and the tests.
 */
"use strict";

const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const MAX_DEPTH = 5, MAX_CATS = 200;

/** Starting point. Ids are stable words so the importer's suggestions can name them; own categories get random ids. */
const DEFAULT_CATS = [
  { id: "economy", name: "Economy & Trade", icon: ":coin:", color: "yellow" },
  { id: "knowledge", name: "Knowledge & Law", icon: ":scale:", color: "purple" },
  { id: "communication", name: "Communication & Media", icon: ":antenna:", color: "blue" },
  { id: "gear", name: "Weapons & Gear", icon: ":swords:", color: "red" },
  { id: "ships", name: "Ships & Travel", icon: ":rocket:", color: "orange" },
  { id: "survival", name: "Survival & Environment", icon: ":radioactive:", color: "green" },
  { id: "energy", name: "Energy & Technology", icon: ":bolt:", color: "pink" },
  { id: "flavor", name: "Sayings & Adverts", icon: ":masks-theater:", color: "brown" },
].map((c, i) => ({ ...c, parent: null, order: i + 1 }));

const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = (v, d) => (Number.isFinite(v) ? v : d);
const clone = (list) => list.map((c) => ({ ...c }));

/** Clean a category list: ids unique, names kept, parent must exist and not create a cycle or exceed MAX_DEPTH (else it becomes a main category). */
function normCats(list) {
  const out = []; const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object") continue;
    const id = str(raw.id, 40); const name = str(raw.name, 60); if (!id || !name || seen.has(id)) continue; seen.add(id);
    out.push({ id, name, icon: str(raw.icon, 24) || null, color: COLORS.includes(raw.color) ? raw.color : null, parent: str(raw.parent, 40) || null, order: num(raw.order, out.length + 1) });
    if (out.length >= MAX_CATS) break;
  }
  const byId = new Map(out.map((c) => [c.id, c]));
  for (const c of out) {
    if (c.parent && !byId.has(c.parent)) c.parent = null;
    let d = 0, p = c, hops = 0; while (p.parent && hops++ < MAX_DEPTH + 2) { p = byId.get(p.parent); d++; if (!p) break; if (p.id === c.id) { c.parent = null; d = 0; break; } }
    if (d >= MAX_DEPTH) c.parent = null;
  }
  return out;
}

/** The categories in use: the workspace's own list when it has one (even an empty one: the user deleted everything), else the defaults. */
function cats(settings) {
  const own = settings && settings.conceptCats;
  return Array.isArray(own) ? normCats(own) : clone(DEFAULT_CATS);
}

const byOrder = (a, b) => (a.order - b.order) || a.name.localeCompare(b.name);
const childrenOf = (list, parent) => list.filter((c) => (c.parent || null) === (parent || null)).sort(byOrder);
const find = (list, id) => list.find((c) => c.id === id) || null;
/** Ids from the main category down to `id`. */
function pathOf(list, id) { const out = []; let c = find(list, id); let n = 0; while (c && n++ < MAX_DEPTH + 2) { out.unshift(c.id); c = c.parent ? find(list, c.parent) : null; } return out; }
/** `id` and everything below it. */
function subtreeIds(list, id) { const out = [id]; const walk = (p) => { for (const c of childrenOf(list, p)) { if (out.includes(c.id)) continue; out.push(c.id); walk(c.id); } }; walk(id); return out; }
/** Own colour, else the nearest ancestor's, else gray. */
function colorOf(list, id) { let c = find(list, id); let n = 0; while (c && n++ < MAX_DEPTH + 2) { if (c.color) return c.color; c = c.parent ? find(list, c.parent) : null; } return "gray"; }
function iconOf(list, id) { let c = find(list, id); let n = 0; while (c && n++ < MAX_DEPTH + 2) { if (c.icon) return c.icon; c = c.parent ? find(list, c.parent) : null; } return ":atom-2:"; }
/** "Ships & Travel › Ship types" */
const labelOf = (list, id) => pathOf(list, id).map((x) => (find(list, x) || {}).name).filter(Boolean).join(" › ");

/** The concept pages (metas) of the index. */
const conceptsOf = (pages) => [...pages].filter((p) => p && p.type === "concept" && p.kind !== "row");
const catOf = (list, page) => (page && page.conceptCat && find(list, page.conceptCat) ? page.conceptCat : null);

/** Pages directly in a category (`id` null = "Unsorted": no category, or one that no longer exists). */
function inCategory(pages, list, id) { return conceptsOf(pages).filter((p) => catOf(list, p) === (id || null)); }
/** Pages in a category and below it. */
function inTree(pages, list, id) { const ids = new Set(subtreeIds(list, id)); return conceptsOf(pages).filter((p) => ids.has(catOf(list, p))); }
/** { id: { own, all } } for every category plus "" = unsorted and "*" = everything. */
function counts(pages, list) {
  const cs = conceptsOf(pages); const own = new Map(); let unsorted = 0;
  for (const p of cs) { const c = catOf(list, p); if (c) own.set(c, (own.get(c) || 0) + 1); else unsorted++; }
  const out = { "": { own: unsorted, all: unsorted }, "*": { own: cs.length, all: cs.length } };
  for (const c of list) out[c.id] = { own: own.get(c.id) || 0, all: subtreeIds(list, c.id).reduce((s, x) => s + (own.get(x) || 0), 0) };
  return out;
}
const sortPages = (a, b) => (a.order || 0) - (b.order || 0) || String(a.title).localeCompare(String(b.title), undefined, { sensitivity: "base" });

/* ---- editing the tree (all return a new list) */
const newId = () => "c_" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
function addCat(list, { name, parent = null, icon = null, color = null } = {}) {
  const n = str(name, 60); if (!n) return { list, id: null };
  const id = newId(); const sibs = childrenOf(list, parent);
  const next = normCats([...list, { id, name: n, icon, color, parent, order: (sibs.length ? sibs[sibs.length - 1].order : 0) + 1 }]);
  return { list: next, id: next.some((c) => c.id === id) ? id : null };
}
function updateCat(list, id, patch) {
  return normCats(list.map((c) => (c.id === id ? { ...c, ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.icon !== undefined ? { icon: patch.icon } : {}), ...(patch.color !== undefined ? { color: patch.color } : {}), ...(patch.parent !== undefined ? { parent: patch.parent } : {}) } : c)));
}
/** Remove a category; its sub-categories and its pages move up to its parent. Returns { list, moveTo } (moveTo = new category of its pages, null = unsorted). */
function removeCat(list, id) {
  const c = find(list, id); if (!c) return { list, moveTo: null };
  const moveTo = c.parent || null;
  return { list: normCats(list.filter((x) => x.id !== id).map((x) => (x.parent === id ? { ...x, parent: moveTo } : x))), moveTo };
}
/** Move one step among its siblings (-1 up / +1 down). */
function nudgeCat(list, id, dir) {
  const c = find(list, id); if (!c) return list; const sibs = childrenOf(list, c.parent); const i = sibs.findIndex((x) => x.id === id); const j = i + dir;
  if (i < 0 || j < 0 || j >= sibs.length) return list;
  const order = new Map(); sibs.forEach((s, k) => order.set(s.id, k + 1)); order.set(sibs[i].id, j + 1); order.set(sibs[j].id, i + 1);
  return list.map((x) => (order.has(x.id) ? { ...x, order: order.get(x.id) } : x));
}
/** Parents a category may be moved under (not itself, not its own subtree, depth limit). */
function parentChoices(list, id) {
  const bad = new Set(id ? subtreeIds(list, id) : []); const sub = id ? Math.max(...subtreeIds(list, id).map((x) => pathOf(list, x).length - pathOf(list, id).length)) + 1 : 1;
  return list.filter((c) => !bad.has(c.id) && pathOf(list, c.id).length + sub <= MAX_DEPTH);
}

/* ---- suggestions for the Konzepte import: title words (German + English) -> a default category id */
const SUGGEST = [
  ["ships", /raumschiff|schiff|ship|antrieb|drive|reisen|travel|liminal|gate|navigation|sternenkarte|flug/i],
  ["flavor", /spr[üu]che|fl[üu]che|werbe|advert|slogan|sayings|curse|jingle/i],
  ["communication", /kommunikation|communication|funk|audio|papier|display|speicher|medien|media|nachricht|message|resonance|sending|news|ticker/i],
  ["economy", /w[äa]hrung|currency|money|geld|preis|price|handel|trade|baumaterial|material|gold|markt|cost|kosten/i],
  ["gear", /waffe|weapon|r[üu]stung|armor|armour|schild|shield|modifikation|mod\b|tuning|ausr[üu]stung|gear/i],
  ["survival", /spacewalk|gravitation|gravity|sauerstoff|oxygen|radioaktiv|radiation|strahlung|vakuum|vacuum|atmosph|klima|hitze|k[äa]lte/i],
  ["energy", /energie|energy|strom|power|reaktor|reactor|batterie|battery|technik|technolog/i],
  ["knowledge", /wissen|knowledge|karten|maps?\b|accord|compliance|icc|gesetz|law|recht|regel|vertrag|treaty|politik|orden/i],
];
/** Best default category id for a title (and optional text), or null. Only ids that exist in `list` are returned. */
function suggestCat(title, list, text = "") {
  const t = String(title || ""); const has = (id) => !list || list.some((c) => c.id === id);
  for (const [id, re] of SUGGEST) if (has(id) && re.test(t)) return id;
  const body = String(text || "").slice(0, 400);
  if (body) for (const [id, re] of SUGGEST) if (has(id) && re.test(body)) return id;
  return null;
}

/* ---- splitting an old "Konzepte" page: every top-level toggle becomes one concept page (one level only; the user makes sub-categories himself) */
const textOf = (n) => (!n ? "" : n.type === "text" ? n.text || "" : n.type === "hardBreak" ? " " : (n.content || []).map(textOf).join(""));
const clean = (t) => String(t || "").replace(/\s+/g, " ").replace(/[:\s]+$/, "").trim();
/**
 * Plan the split of a page document. Returns [{ index, title, chars, cat, existing, doc }] – `doc` is the toggle's content without its title line
 * (nested toggles stay toggles inside the new page). Empty toggles and empty paragraphs are skipped; loose top-level text (not in a toggle) is kept as one
 * concept "Loose text" when it has any. `made` = Set of marks "<sourceId>#<index>" of concepts that already exist (they are reported as `existing`).
 */
function planSplit(source, list, made = new Set()) {
  const out = []; const blocks = (source && source.doc && source.doc.content) || []; const loose = [];
  blocks.forEach((b, i) => {
    if (b.type === "toggle") {
      const kids = b.content || []; let title = clean(textOf(kids[0])); const body = kids.slice(1);
      const chars = body.reduce((n, x) => n + textOf(x).length, 0);
      if (!chars && !body.some((x) => x.type !== "paragraph")) return;
      if (!title) title = clean(textOf(body.find((x) => textOf(x).trim()))).split(/[.!?]/)[0].replace(/^(.{1,46})(\s.*)?$/, (m, a, b) => (b ? a + "…" : a)) || "Untitled concept";
      out.push({ index: i, title, chars, cat: suggestCat(title, list, body.map(textOf).join(" ")), existing: made.has((source.id || "") + "#" + i), doc: { type: "doc", content: body.length ? body : [{ type: "paragraph" }] } });
    } else if (textOf(b).trim() || (b.type !== "paragraph" && b.type !== "heading")) loose.push(b);
  });
  if (loose.length) out.push({ index: -1, title: "Loose text", chars: loose.reduce((n, x) => n + textOf(x).length, 0), cat: null, existing: made.has((source.id || "") + "#-1"), doc: { type: "doc", content: loose } });
  return out;
}

module.exports = { COLORS, MAX_DEPTH, DEFAULT_CATS, normCats, cats, childrenOf, find, pathOf, subtreeIds, colorOf, iconOf, labelOf, conceptsOf, catOf, inCategory, inTree, counts, sortPages, addCat, updateCat, removeCat, nudgeCat, parentChoices, suggestCat, SUGGEST, planSplit };
