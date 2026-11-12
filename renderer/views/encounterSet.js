/**
 * Encounter collection block (the "builder"): travel encounters picked from the library, in index order. The die at the top follows from the number
 * of encounters (src/encounters.js `diceFor`). Rows show the index / roll range, tags and a blurb; ↑ ↓ ✕ change the order.
 */
import { cx, api, esc, askText, isPlace } from "../cx.js";
import * as ENC from "../../src/encounters.js";
import * as AM from "../../src/atlasMap.js";
import { createEncounter } from "./encounterNew.js";
import { pickPage } from "./picker.js";
import { popMenu } from "./menu.js";

const tagLabel = (t) => (t && typeof t === "object" ? t.label : String(t));
const libraryPages = () => [...cx.pages.values()].filter((p) => p.type === "encounter" && p.kind !== "database");
const where = (m) => ((m.places || []).map((id) => (cx.pages.get(id) || {}).title).filter(Boolean)[0]) || "";

/** Library picker: tag chips + search + checkboxes. Resolves the ids chosen (encounters not yet in `have`), or null. */
export function pickEncounters({ have = [], title = "Add encounters from the library" } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" data-q placeholder="Search the library…"><div class="cx-es-tags" data-tags></div><div class="cx-es-tags" data-fields></div><div class="cx-fill-list cx-es-pick" data-list></div><div class="cx-modal-actions"><span class="cx-dim" data-n></span><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-ok>Add</button></div></div>`;
    document.body.appendChild(wrap); const q = wrap.querySelector("[data-q]"); const chosen = new Set(); let tag = "";
    const all = libraryPages().filter((p) => !have.includes(p.id)).sort((x, y) => String(x.title).localeCompare(String(y.title)));
    const tags = [...new Set(all.flatMap((p) => (p.tags || []).map(tagLabel)))].sort();
    const done = (v) => { wrap.remove(); resolve(v); };
    const fieldNames = ENC.fieldsFor(cx.settings).map((f) => f.name); const propVals = (p, n) => (((p.props || []).find((x) => x.n === n) || {}).v || "").split(/,\s*/).filter(Boolean);
    const usable = fieldNames.map((n) => ({ n, vals: [...new Set(all.flatMap((p) => propVals(p, n)))] })).filter((f) => f.vals.length); const fv = {};
    const draw = () => {
      const t = q.value.trim().toLowerCase(); const hit = (p) => (!tag || (p.tags || []).some((x) => tagLabel(x) === tag)) && Object.entries(fv).every(([n, v]) => !v || propVals(p, n).includes(v)) && (!t || (p.title + " " + (p.blurb || "") + " " + (p.tags || []).map(tagLabel).join(" ")).toLowerCase().includes(t));
      wrap.querySelector("[data-tags]").innerHTML = tags.length ? `<button type="button" class="cx-chip${tag ? "" : " is-on"}" data-t="">All</button>` + tags.map((x) => `<button type="button" class="cx-chip${tag === x ? " is-on" : ""}" data-t="${esc(x)}">${esc(x)}</button>`).join("") : "";
      wrap.querySelector("[data-fields]").innerHTML = usable.map((f) => `<span class="cx-es-fl"><span class="cx-dim">${esc(f.n)}</span>${f.vals.map((v) => `<button type="button" class="cx-chip${fv[f.n] === v ? " is-on" : ""}" data-fn="${esc(f.n)}" data-fv="${esc(v)}">${esc(v)}</button>`).join("")}</span>`).join("");
      wrap.querySelectorAll("[data-fn]").forEach((b) => (b.onclick = () => { fv[b.dataset.fn] = fv[b.dataset.fn] === b.dataset.fv ? "" : b.dataset.fv; draw(); }));
      const rows = all.filter(hit); wrap.querySelector("[data-list]").innerHTML = rows.length ? rows.map((p) => `<label class="cx-es-opt"><input type="checkbox" data-id="${p.id}"${chosen.has(p.id) ? " checked" : ""}><span class="cx-es-t"><b>${esc(p.icon || "🧭")} ${esc(p.title || "Untitled")}</b><span class="cx-dim">${esc(p.blurb || "")}</span></span>${(p.tags || []).slice(0, 3).map((x) => `<span class="cx-tag cx-tag-${(x && x.color && x.color !== "default" ? x.color : cx.tagColor(tagLabel(x))) || "gray"}">${esc(tagLabel(x))}</span>`).join("")}</label>`).join("") : `<div class="cx-dim">${all.length ? "Nothing matches." : "The library has no more encounters to add."}</div>`;
      wrap.querySelector("[data-n]").textContent = chosen.size ? chosen.size + " selected" : "";
      wrap.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { tag = b.dataset.t; draw(); }));
      wrap.querySelectorAll("[data-id]").forEach((c) => (c.onchange = () => { if (c.checked) chosen.add(c.dataset.id); else chosen.delete(c.dataset.id); wrap.querySelector("[data-n]").textContent = chosen.size ? chosen.size + " selected" : ""; }));
    };
    q.oninput = draw; draw(); q.focus();
    wrap.querySelector("[data-x]").onclick = () => done(null); wrap.querySelector("[data-ok]").onclick = () => done([...chosen]);
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") done(null); });
  });
}

/** a: { data(), editable(), set(data), pageId() } */
export function mountEncounterSet(dom, a) {
  let dead = false, lastRoll = null;
  const data = () => ENC.normSet(a.data()); const edit = () => a.editable() && !document.body.classList.contains("read-mode");
  const commit = (s) => { if (!dead) { const n = ENC.normSet(s); lastRoll = null; a.set(n); } };
  const draw = () => {
    const s = data(); const dice = ENC.diceFor(s.ids.length); const ed = edit();
    const diceHtml = dice.kind === "none" ? `<span class="cx-es-die is-none">${esc(dice.note)}</span>` : `<span class="cx-es-die" title="${esc(dice.note || "")}">🎲 <b>${esc(dice.label)}</b>${dice.note ? ` <span class="cx-dim">· ${esc(dice.note)}</span>` : ""}</span>`;
    const rows = s.ids.map((id, i) => { const m = cx.pages.get(id); const r = dice.rows[i]; const tags = ((m && m.tags) || []).slice(0, 4).map((x) => `<span class="cx-tag cx-tag-${(x && x.color && x.color !== "default" ? x.color : cx.tagColor(tagLabel(x))) || "gray"}">${esc(tagLabel(x))}</span>`).join("");
      return `<div class="cx-es-row${lastRoll && lastRoll.index === i + 1 ? " is-hit" : ""}${m ? "" : " is-missing"}" data-i="${i}"><span class="cx-es-idx" title="Index ${i + 1}">${r && dice.kind !== "none" ? esc(ENC.rangeText(r)) : i + 1}</span><span class="cx-es-body"><a href="#" class="cx-es-title" data-a="open">${esc(m ? (m.icon || "🧭") + " " + (m.title || "Untitled") : "(encounter was deleted)")}</a>${m && m.blurb ? `<span class="cx-dim cx-es-blurb">${esc(m.blurb)}</span>` : ""}<span class="cx-es-meta">${tags}${m && where(m) ? `<span class="cx-dim">📍 ${esc(where(m))}</span>` : ""}</span></span>${ed ? `<span class="cx-es-act"><button type="button" class="cx-btn cx-btn-ghost" data-a="up" title="Move up"${i ? "" : " disabled"}>↑</button><button type="button" class="cx-btn cx-btn-ghost" data-a="down" title="Move down"${i < s.ids.length - 1 ? "" : " disabled"}>↓</button><button type="button" class="cx-btn cx-btn-ghost" data-a="rm" title="Remove from the collection">✕</button></span>` : ""}</div>`; }).join("");
    const route = s.route || ENC.normRoute(null);
    const stopHtml = (st, key, ph) => { const live = st && st.pageId ? cx.pages.get(st.pageId) : null; const name = st ? (live ? live.title : st.text) || "?" : ""; return st ? `<span class="cx-rt-stop${st.pageId ? (live ? " is-page" : " is-gone") : ""}" data-stop="${key}" title="${st.pageId ? "A place page" : "Just a name"}">${st.pageId ? esc((live && live.icon) || "📍") + " " : ""}<span class="cx-rt-name">${esc(name)}</span>${ed ? `<button type="button" class="cx-rt-x" data-clear="${key}" title="Remove">✕</button>` : ""}</span>` : (ed ? `<button type="button" class="cx-rt-stop is-empty" data-stop="${key}">${esc(ph)}</button>` : `<span class="cx-rt-stop is-empty">—</span>`); };
    /** Distances between the place pages of the route, along the Atlas roads when there are any, else in a straight line. */
    const legsHtml = () => {
      const stops = [route.from, ...route.via, route.to].filter(Boolean); if (stops.length < 2) return ""; const rs = { ...(cx.settings.atlasRoot || {}) }; rs.ar = rs.ar || AM.ROOT_AR; const legs = [];
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1], b = stops[i]; if (!a.pageId || !b.pageId || !cx.pages.get(a.pageId) || !cx.pages.get(b.pageId)) continue;
        const road = AM.routeDistance(cx.pages, a.pageId, b.pageId, rs); const line = AM.distance(cx.pages, a.pageId, b.pageId, rs); const use = road && road.value != null ? { ...road, by: "road" } : line && line.value != null ? { ...line, by: "air" } : null;
        if (use) legs.push({ a: cx.pageTitle(a.pageId), b: cx.pageTitle(b.pageId), ...use });
      }
      if (!legs.length) return ""; const metres = legs.map((l) => AM.toMeters(l.value, l.unit)); let total = "";
      if (metres.every((m) => m != null)) { const unit = AM.unitKey(legs[0].unit) || legs[0].unit; const sum = metres.reduce((x, y) => x + y, 0) / (AM.METERS[unit] || 1); total = `<b class="cx-rt-total">Total ${esc(AM.describe(sum, unit, AM.normModes(cx.settings.travelModes).length ? AM.normModes(cx.settings.travelModes) : AM.DEFAULT_MODES, { max: 3 }))}</b>`; }
      return `<div class="cx-rt-legs">${legs.map((l) => `<span class="cx-rt-leg" title="${l.by === "road" ? "Along the roads of the Atlas map" + (l.exact ? "" : " (between the surrounding places)") : "In a straight line – no road is drawn on the Atlas map"}">${esc(l.a)} → ${esc(l.b)} <b>${esc(AM.fmtDistance(l.value, l.unit))}</b> ${l.by === "road" ? "🛣" : "· straight"}</span>`).join("")}${total}</div>`;
    };
    const hasRoute = !!(route.from || route.to || route.via.length || route.note);
    const routeHtml = ed || hasRoute ? `<div class="cx-rt"><span class="cx-rt-lab">🧭 Route</span>${stopHtml(route.from, "from", "Start…")}${route.via.map((v, i) => `<span class="cx-rt-arrow">→</span>${stopHtml(v, "via" + i, "")}`).join("")}<span class="cx-rt-arrow">→</span>${stopHtml(route.to, "to", "End…")}${ed ? `<button type="button" class="cx-btn cx-sb-mini" data-rt="via" title="Add a place between start and end">＋ Via</button>${route.from && route.to ? `<button type="button" class="cx-btn cx-sb-mini" data-rt="swap" title="Swap start and end">⇄</button>` : ""}` : ""}${ed ? `<input class="cx-rt-note" data-rt-note placeholder="Distance, days, terrain …" value="${esc(route.note)}">` : route.note ? `<span class="cx-dim cx-rt-notetxt">${esc(route.note)}</span>` : ""}</div>${legsHtml()}` : "";
    dom.innerHTML = `<div class="cx-es-head"><span class="cx-es-badge">🧭 Encounter collection</span><span class="cx-es-count">${s.ids.length} encounter${s.ids.length === 1 ? "" : "s"}</span>${diceHtml}<span class="cx-spacer"></span>${lastRoll ? `<span class="cx-es-result">Rolled ${lastRoll.roll} → #${lastRoll.index}</span>` : ""}<button type="button" class="cx-btn" data-a="roll"${dice.kind === "none" && s.ids.length !== 1 ? " disabled" : ""}>🎲 Roll</button></div>
      ${routeHtml}<div class="cx-es-list">${rows || `<div class="cx-dim cx-es-empty">No encounters yet. Add some from the library.</div>`}</div>${ed ? `<div class="cx-es-foot"><button type="button" class="cx-btn" data-a="add">＋ Add from library…</button><button type="button" class="cx-btn" data-a="new">＋ New encounter</button></div>` : ""}`;
    const setRoute = (fn) => { const x = data(); const r = ENC.normRoute(x.route); fn(r); x.route = r; commit(x); };
    const chooseStop = (key, e) => {
      const apply = (stop) => setRoute((r) => { if (key === "from") r.from = stop; else if (key === "to") r.to = stop; else { const i = Number(key.slice(3)); if (stop) r.via[i] = stop; else r.via.splice(i, 1); } });
      const r = e.currentTarget.getBoundingClientRect();
      const cur = key === "from" ? data().route && data().route.from : key === "to" ? data().route && data().route.to : data().route && data().route.via[Number(key.slice(3))];
      popMenu(r.left, r.bottom + 2, [{ head: key === "from" ? "Start" : key === "to" ? "End" : "Via" }, ...(cur && cur.pageId && cx.pages.get(cur.pageId) ? [{ label: "Open " + cx.pages.get(cur.pageId).title, fn: () => cx.openPage(cur.pageId, {}) }] : []),
        { label: "Choose a place page…", fn: async () => { const id = await pickPage({ title: "Choose a place", filter: (p) => isPlace(p.type) }); if (id) apply({ pageId: id, text: cx.pageTitle(id) }); } },
        { label: "Type a name…", fn: async () => { const name = await askText("Place name", "Name"); if (name && name.trim()) apply({ pageId: null, text: name.trim() }); } }]);
    };
    dom.querySelectorAll("[data-stop]").forEach((b) => { if (ed) b.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) return; chooseStop(b.dataset.stop, e); }); });
    dom.querySelectorAll("[data-clear]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const key = b.dataset.clear; setRoute((r) => { if (key === "from") r.from = null; else if (key === "to") r.to = null; else r.via.splice(Number(key.slice(3)), 1); }); }));
    const via = dom.querySelector('[data-rt="via"]'); if (via) via.onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu(r.left, r.bottom + 2, [{ head: "Via" },
      { label: "Choose a place page…", fn: async () => { const id = await pickPage({ title: "Choose a place", filter: (p) => isPlace(p.type) }); if (id) setRoute((q) => q.via.push({ pageId: id, text: cx.pageTitle(id) })); } },
      { label: "Type a name…", fn: async () => { const name = await askText("Place name", "Name"); if (name && name.trim()) setRoute((q) => q.via.push({ pageId: null, text: name.trim() })); } }]); };
    const sw = dom.querySelector('[data-rt="swap"]'); if (sw) sw.onclick = () => setRoute((r) => { [r.from, r.to] = [r.to, r.from]; r.via.reverse(); });
    const note = dom.querySelector("[data-rt-note]"); if (note) note.onchange = () => setRoute((r) => { r.note = note.value; });
    dom.querySelector('[data-a="roll"]').onclick = () => { const r = ENC.rollIndex(dice); if (!r) return; lastRoll = r; draw(); };
    dom.querySelectorAll(".cx-es-row").forEach((row) => { const i = Number(row.dataset.i); const on = (act, fn) => { const n = row.querySelector(`[data-a="${act}"]`); if (n) n.onclick = (e) => { e.preventDefault(); fn(); }; };
      on("open", () => cx.openPage(data().ids[i], {})); on("rm", () => { const x = data(); x.ids.splice(i, 1); commit(x); });
      on("up", () => { const x = data(); [x.ids[i - 1], x.ids[i]] = [x.ids[i], x.ids[i - 1]]; commit(x); }); on("down", () => { const x = data(); [x.ids[i + 1], x.ids[i]] = [x.ids[i], x.ids[i + 1]]; commit(x); }); });
    const add = dom.querySelector('[data-a="add"]'); if (add) add.onclick = async () => { const got = await pickEncounters({ have: data().ids }); if (got && got.length) { const x = data(); x.ids.push(...got); commit(x); } };
    const mk = dom.querySelector('[data-a="new"]'); if (mk) mk.onclick = async () => { const name = await askText("New encounter", "Name of the encounter"); if (!name) return; const id = await createEncounter(name); const x = data(); x.ids.push(id); commit(x); cx.toast("Created in the library and added"); };
  };
  draw();
  return { update() { draw(); }, destroy() { dead = true; } };
}
