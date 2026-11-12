/**
 * "Sort by tags" wizard for the Atlas. Looks at the unsorted places, groups them by tag (and by "located in" relations)
 * and proposes one action per group: move into an existing place, create a place named after the tag, set the type, or skip.
 * Nothing happens until the user presses Apply.
 */
import { cx, esc, fold, TYPES, PLACE_TYPES, PLACE_LEVEL, isPlace } from "../cx.js";

// tags that really mean "this is a <type>" (English + German, plural forms)
const ALIAS = {
  universe: "universe", universum: "universe", universen: "universe", universes: "universe",
  system: "system", systeme: "system", systems: "system", sternsystem: "system", sternsysteme: "system", sonnensystem: "system", sonnensysteme: "system",
  planet: "planet", planeten: "planet", planets: "planet", welten: "planet", welt: "planet",
  region: "region", regionen: "region", regions: "region", kontinent: "region", kontinente: "region",
  city: "city", cities: "city", stadt: "city", staedte: "city", stadte: "city", orte: "city", siedlung: "city", siedlungen: "city",
  district: "district", districts: "district", bezirk: "district", bezirke: "district", viertel: "district",
  venue: "venue", venues: "venue", gebaeude: "venue", gebaude: "venue", lokal: "venue", lokale: "venue",
};

const placeOptions = (selected, exclude) => [...cx.pages.values()].filter((p) => isPlace(p.type) && !exclude.has(p.id))
  .sort((a, b) => (PLACE_LEVEL[a.type] - PLACE_LEVEL[b.type]) || String(a.title).localeCompare(String(b.title)))
  .map((p) => `<option value="${p.id}"${p.id === selected ? " selected" : ""}>${esc(p.title || "Untitled")} (${esc((TYPES[p.type] || TYPES.page).label)})</option>`).join("");
const typeOptions = (selected) => PLACE_TYPES.map((t) => `<option value="${t}"${t === selected ? " selected" : ""}>${esc(TYPES[t].label)}</option>`).join("");

export function buildGroups(unsorted) {
  const groups = new Map();
  const add = (key, init, id) => { if (!groups.has(key)) groups.set(key, { key, ids: [], ...init }); const g = groups.get(key); if (!g.ids.includes(id)) g.ids.push(id); };
  for (const p of unsorted) {
    for (const rid of p.places || []) { const q = cx.pages.get(rid); if (q && isPlace(q.type) && q.id !== p.id && !cx.isInside(q.id, p.id)) add("rel:" + q.id, { kind: "rel", label: q.title || "Untitled", target: q.id, color: (TYPES[q.type] || TYPES.page).color }, p.id); }
    for (const t of p.tags || []) add("tag:" + fold(t.label), { kind: "tag", label: t.label, color: t.color || "gray" }, p.id);
  }
  const out = [...groups.values()];
  for (const g of out) {
    const members = new Set(g.ids); const f = fold(g.label);
    if (g.kind === "rel") { g.act = "move"; g.arg = g.target; continue; }
    const match = [...cx.pages.values()].find((p) => isPlace(p.type) && !members.has(p.id) && fold(p.title) === f);
    if (match) { g.act = "move"; g.arg = match.id; }
    else if (ALIAS[f]) { g.act = "type"; g.arg = ALIAS[f]; }
    else if (g.ids.length >= 2) { g.act = "create"; g.arg = "region"; }
    else { g.act = "skip"; g.arg = ""; }
    g.name = g.label;
  }
  return out.sort((a, b) => (a.kind === b.kind ? b.ids.length - a.ids.length : a.kind === "rel" ? -1 : 1));
}

/** ops: { move(id, parentId, placed) -> bool, setType(id, type), create(name, type) -> id }. Resolves to a status line or null. */
export function tagWizard(unsorted, ops) {
  return new Promise((resolve) => {
    const groups = buildGroups(unsorted);
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    const done = (v) => { wrap.remove(); resolve(v); };
    if (!groups.length) {
      wrap.innerHTML = `<div class="cx-modal"><div class="cx-modal-title">Sort by tags</div><div class="cx-dim">The unsorted places carry no tags and no “located in” links, so there is nothing to sort by. Tag them first, or select them in the tree and use the right-click menu (Move to…, Set type).</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-act="cancel">OK</button></div></div>`;
      wrap.querySelector("[data-act]").onclick = () => done(null); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
      document.body.appendChild(wrap); return;
    }
    wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">Sort ${unsorted.length} unsorted places by tag</div><div class="cx-dim">Each group is a tag (or a “located in” link) found on your unsorted places. Choose what to do with the places in it. Nothing changes until you press Apply.</div><div class="cx-fill-list"></div><div class="cx-modal-actions"><span class="cx-dim cx-fill-sum"></span><span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-act="apply">Apply</button></div></div>`;
    const list = wrap.querySelector(".cx-fill-list");
    const argHtml = (g) => {
      if (g.act === "move") return `<select class="cx-input" data-arg>${placeOptions(g.arg, new Set(g.ids))}</select>`;
      if (g.act === "type") return `<select class="cx-input" data-arg>${typeOptions(g.arg)}</select>`;
      if (g.act === "create") return `<input class="cx-input" data-name value="${esc(g.name)}" title="Name of the new place" /><select class="cx-input" data-arg title="Type of the new place">${typeOptions(g.arg)}</select>`;
      return "";
    };
    const draw = () => {
      list.innerHTML = groups.map((g, i) => `<div class="cx-fill-row" data-g="${i}"><div class="cx-fill-who"><span class="cx-tag cx-tag-${esc(g.color)}">${esc(g.kind === "rel" ? "in: " + g.label : g.label)}</span><span class="cx-dim" title="${esc(g.ids.slice(0, 12).map((id) => (cx.pages.get(id) || {}).title).join(", "))}">${g.ids.length} place${g.ids.length === 1 ? "" : "s"}</span></div>
        <select class="cx-input" data-act>${[["skip", "Skip"], ["move", "Move into…"], ["create", "Create place…"], ["type", "Set type…"]].filter(([v]) => g.kind === "tag" || v === "skip" || v === "move").map(([v, l]) => `<option value="${v}"${g.act === v ? " selected" : ""}>${l}</option>`).join("")}</select><div class="cx-fill-arg">${argHtml(g)}</div></div>`).join("");
      list.querySelectorAll(".cx-fill-row").forEach((r) => {
        const g = groups[Number(r.dataset.g)];
        r.querySelector("[data-act]").onchange = (e) => {
          g.act = e.target.value;
          if (g.act === "move") g.arg = cx.pages.has(g.arg) && isPlace((cx.pages.get(g.arg) || {}).type) ? g.arg : (placeOptions("", new Set(g.ids)).match(/value="([^"]+)"/) || [])[1] || "";
          else if (g.act === "type" || g.act === "create") g.arg = PLACE_TYPES.includes(g.arg) ? g.arg : "region";
          else g.arg = "";
          draw();
        };
        const a = r.querySelector("[data-arg]"); if (a) a.onchange = (e) => { g.arg = e.target.value; };
        const n = r.querySelector("[data-name]"); if (n) n.oninput = (e) => { g.name = e.target.value; };
      });
      const todo = groups.filter((g) => g.act !== "skip").length; wrap.querySelector(".cx-fill-sum").textContent = todo ? `${todo} group${todo === 1 ? "" : "s"} will be applied` : "Nothing selected";
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); } });
    wrap.querySelector('[data-act="cancel"]').onclick = () => done(null);
    wrap.querySelector('[data-act="apply"]').onclick = async () => {
      const btn = wrap.querySelector('[data-act="apply"]'); btn.disabled = true; btn.textContent = "Working…";
      const handled = new Set(); let moved = 0, typed = 0, created = 0;
      for (const g of groups) {
        if (g.act === "skip") continue;
        const ids = g.ids.filter((id) => !handled.has(id)); if (!ids.length) continue;
        if (g.act === "type") { for (const id of ids) { await ops.setType(id, g.arg); handled.add(id); typed++; } continue; }
        let target = g.arg;
        if (g.act === "create") { const name = (g.name || g.label).trim(); if (!name) continue; target = await ops.create(name, g.arg); created++; }
        if (!target) continue;
        for (const id of ids) if (await ops.move(id, target, true)) { handled.add(id); moved++; }
      }
      const bits = []; if (moved) bits.push(`${moved} moved`); if (typed) bits.push(`${typed} typed`); if (created) bits.push(`${created} new place${created === 1 ? "" : "s"}`);
      done(bits.length ? bits.join(", ") + "." : "Nothing changed.");
    };
    document.body.appendChild(wrap); draw();
  });
}
