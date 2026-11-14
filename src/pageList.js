/**
 * The page list Kurator's "Open in Kodex" picker reads (GET /astratera/v1/pages?q=&type=&limit=).
 * Works on the workspace index (no documents are opened). Pure: pass `metas` (the index entries). CommonJS like the other shared modules.
 *   type: npc | location | encounter (the kinds Kurator knows) or any Kodex page type (e.g. "city", "monster"); empty = all.
 *   Each page: { id, name, type, kind, icon, kuratorId, path: [{id, name}], pathText: "Rust Gate › Lower Ring" }
 *   path = where it is: the place chain of a location (without itself) or of an NPC's Location, outermost first.
 */
const { kindOf, placePathOf } = require("./export");

const fold = (s) => String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function listPages(metas, { q = "", type = "", limit = 500 } = {}) {
  const byId = new Map(metas.map((m) => [m.id, m])); const want = String(type || "").trim().toLowerCase(); const terms = fold(q).split(/\s+/).filter(Boolean);
  const out = [];
  for (const m of metas) {
    if (m.deleted) continue; const kind = kindOf(m.type);
    if (want && m.type !== want && kind !== want && !(want === "npc" && m.type === "monster")) continue;
    const path = placePathOf(metas, byId, m); const pathText = path.map((p) => p.name).join(" › "); const name = m.title || "Untitled";
    let score = 3;
    if (terms.length) {
      const nm = fold(name), hay = nm + " " + fold(pathText) + " " + fold(m.type);
      if (!terms.every((t) => hay.includes(t))) continue;
      score = nm === terms.join(" ") ? 0 : terms.every((t) => nm.startsWith(t)) || nm.startsWith(terms[0]) ? 1 : terms.every((t) => nm.includes(t)) ? 2 : 3;
    }
    out.push({ score, row: { id: m.id, name, type: m.type || "page", kind, icon: m.icon && !/^:[\w-]+:$/.test(m.icon) ? m.icon : null, kuratorId: m.kuratorId || null, path, pathText } });
  }
  out.sort((a, b) => a.score - b.score || a.row.name.localeCompare(b.row.name));
  const n = Math.max(1, Math.min(5000, Number(limit) || 500));
  return { total: out.length, truncated: out.length > n, pages: out.slice(0, n).map((o) => o.row) };
}

module.exports = { listPages };
