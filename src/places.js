/**
 * Place logic shared by the UI, the server and the future Kurator export ("present here").
 * Works on page metadata only (index entries): { id, title, type, placeParent, places[] }.
 * A page is "located in" a place through its Location relation (`places`). Places form their own tree via `placeParent`.
 */
const PLACE_TYPES = ["universe", "system", "planet", "region", "city", "district", "venue", "location"];
const isPlace = (type) => PLACE_TYPES.includes(type);

/** All places inside `id` (children, grandchildren …), nearest first. Cycle-safe. */
function descendants(metas, id) {
  const byParent = new Map();
  for (const m of metas) if (m.placeParent && isPlace(m.type)) { if (!byParent.has(m.placeParent)) byParent.set(m.placeParent, []); byParent.get(m.placeParent).push(m); }
  const out = []; const seen = new Set([id]); let layer = [id];
  while (layer.length) {
    const next = [];
    for (const pid of layer) for (const c of byParent.get(pid) || []) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); next.push(c.id); }
    layer = next;
  }
  return out;
}

/**
 * Pages that are located in a place. deep = also in places inside it ("present here", chained).
 * Returns [{ page, via }] where via is the place the page is actually located in (the place itself, or a sub-place).
 * A page located in several of those places appears once, with `also` listing the other places.
 */
function presentHere(metas, id, { deep = true, includePlaces = false } = {}) {
  const list = [...metas]; const byId = new Map(list.map((m) => [m.id, m]));
  const scope = [byId.get(id), ...(deep ? descendants(list, id) : [])].filter(Boolean);
  const inScope = new Map(scope.map((p, i) => [p.id, { place: p, rank: i }]));
  const out = new Map();
  for (const m of list) {
    if (!includePlaces && isPlace(m.type)) continue;
    const hits = (m.places || []).filter((pid) => inScope.has(pid)).sort((a, b) => inScope.get(a).rank - inScope.get(b).rank);
    if (!hits.length) continue;
    out.set(m.id, { page: m, via: inScope.get(hits[0]).place, also: hits.slice(1).map((pid) => inScope.get(pid).place) });
  }
  return [...out.values()];
}

const SPACE_TYPES = ["universe", "system"];

/**
 * Where a page sits in the location hierarchy, outermost first. A place = its own parent chain (ending with itself);
 * any other page (NPC, monster …) = the chain of its first Location relation. skipSpace drops leading universes / systems,
 * so a planet becomes the top level (a page that IS a universe / system keeps itself). Cycle-safe.
 */
function locationChain(byId, page, { skipSpace = true } = {}) {
  const start = isPlace(page.type) ? page : (page.places || []).map((id) => byId.get(id)).find((m) => m && isPlace(m.type));
  const chain = []; const seen = new Set();
  for (let p = start; p && !seen.has(p.id); p = p.placeParent ? byId.get(p.placeParent) : null) { seen.add(p.id); chain.unshift(p); }
  if (skipSpace) while (chain.length > 1 && SPACE_TYPES.includes(chain[0].type)) chain.shift();
  return chain;
}

/** Group label of a chain: its first `depth` names joined with " › " (depth 0 = the whole chain). "" = no location. */
function locationLabel(chain, depth = 1) {
  return chain.slice(0, depth > 0 ? depth : chain.length).map((m) => m.title || "Untitled").join(" › ");
}

/**
 * "Tag by location" (the tool for existing pages): which tag each place / located page would get.
 * mode "root": the top place of its chain (Main Location for Main, Sub and the NPC in Sub);
 * mode "own": a place gets its own name, a located page the name of its location (Sub for Sub and the NPC in Sub).
 * Returns [{ id, title, label }] – only pages that have a location and do not carry the tag yet.
 */
function locationTags(metas, { mode = "root", skipSpace = true } = {}) {
  const byId = new Map(metas.map((m) => [m.id, m])); const out = [];
  for (const m of metas) {
    if (m.kind === "database") continue;
    const chain = locationChain(byId, m, { skipSpace }); if (!chain.length) continue;
    if (!isPlace(m.type) && !(m.places || []).length) continue;
    const target = mode === "own" ? chain[chain.length - 1] : chain[0];
    const label = target.title || "Untitled"; if ((m.tags || []).some((t) => t.label === label)) continue;
    out.push({ id: m.id, title: m.title, label });
  }
  return out;
}

module.exports = { PLACE_TYPES, SPACE_TYPES, isPlace, descendants, presentHere, locationChain, locationLabel, locationTags };
