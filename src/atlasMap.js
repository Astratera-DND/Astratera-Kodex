/**
 * Atlas map: where places are in space, and how far apart they are. Pure maths, shared by the UI, the server and the tests. CommonJS.
 *
 * The idea: every place has its OWN CANVAS. The places inside it are put on that canvas, so the map of a planet shows its regions and
 * cities, the map of a system its planets. A place is therefore described twice:
 *   - `map`   = the place as a shape on the canvas of its PARENT:  { x, y, s, shape }
 *               x, y = centre as a fraction of the parent canvas (0..1, left→right / top→bottom), s = width as a fraction of the parent's width,
 *               shape = "circle" (also oval) | "rect" | "pin" (a marker that stays readable when zoomed out).
 *   - `space` = its OWN canvas:  { ar, size, unit, image }
 *               ar = width ÷ height of the canvas (the shape in the parent has the same proportions, so children always fit),
 *               size = how wide the canvas is in the real world ("300" + "km"), image = a map picture used as the background.
 * Distances come from positions: two places in the same canvas are `hypot(dx, dy) × size` apart; places in different canvases are brought into the
 * canvas of their lowest common ancestor first (so a city on one planet and a city on another planet are measured in the system's canvas).
 */
"use strict";

const SHAPES = ["circle", "rect", "pin"];
/** Starting shape / size (fraction of the parent's width) / proportions per place type. */
const TYPE_DEFAULTS = {
  universe: { shape: "rect", s: 0.9, ar: 1.6 },
  system: { shape: "circle", s: 0.22, ar: 1 },
  planet: { shape: "circle", s: 0.12, ar: 1 },
  region: { shape: "rect", s: 0.34, ar: 1.4 },
  city: { shape: "pin", s: 0.06, ar: 1 },
  district: { shape: "circle", s: 0.14, ar: 1 },
  venue: { shape: "pin", s: 0.05, ar: 1 },
  location: { shape: "pin", s: 0.05, ar: 1 },
};
const ROOT_AR = 1.6; // the canvas of "All systems" (no place owns it)
const defaultsOf = (type) => ({ ...(TYPE_DEFAULTS[type] || TYPE_DEFAULTS.location) });

const num = (v) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Number(v) : null);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, d = 5) => Math.round(v * 10 ** d) / 10 ** d;

/** `map` as saved on a page: clamped, or null when it is not a position. */
function normMap(raw) {
  if (!raw || typeof raw !== "object") return null; const x = num(raw.x), y = num(raw.y), s = num(raw.s);
  if (x === null || y === null || s === null) return null;
  return { x: round(clamp(x, 0, 1)), y: round(clamp(y, 0, 1)), s: round(clamp(s, 0.004, 1.5)), shape: SHAPES.includes(raw.shape) ? raw.shape : "circle" };
}
/** `space` as saved on a page, or null when it says nothing. */
function normSpace(raw) {
  if (!raw || typeof raw !== "object") return null; const ar = num(raw.ar), size = num(raw.size);
  const out = {
    ...(ar !== null && ar > 0 ? { ar: round(clamp(ar, 0.2, 5), 4) } : {}),
    ...(size !== null && size > 0 ? { size: round(size, 6) } : {}),
    ...(typeof raw.unit === "string" && raw.unit.trim() ? { unit: raw.unit.trim().slice(0, 16) } : {}),
    ...(typeof raw.image === "string" && raw.image ? { image: raw.image.slice(0, 300) } : {}),
  };
  return Object.keys(out).length ? out : null;
}
/** Proportions (width ÷ height) of a place's own canvas. */
const canvasAr = (meta) => (meta && meta.space && meta.space.ar) || defaultsOf(meta && meta.type).ar;

/** The box of a placed place inside its parent's canvas, in the parent's own fractions: centre (cx, cy), width w (of W) and height h (of H). */
function boxIn(meta, parentAr) {
  const m = meta.map; const ar = canvasAr(meta);
  return { cx: m.x, cy: m.y, w: m.s, h: (m.s / ar) * parentAr };
}

// ------------------------------------------------------------------------------------------------- placing
const radiusW = (s, ar) => Math.max(s, s / ar) / 2; // half of the longer side, in units of the parent's width
/**
 * Free spots for places that are not on the map yet. `todo` = metas, `placed` = metas that already have a `map`, parentAr = proportions of the canvas.
 * Returns Map id → map ({ x, y, s, shape }), spiralling out from the centre and keeping clear of what is there.
 */
function autoPlace(todo, placed, parentAr = 1.5) {
  const taken = placed.filter((p) => p.map).map((p) => ({ x: p.map.x, y: p.map.y / parentAr, r: radiusW(p.map.s, canvasAr(p)) })); // y in units of the parent's width
  const out = new Map(); const GOLD = Math.PI * (3 - Math.sqrt(5));
  for (const meta of todo) {
    const d = defaultsOf(meta.type); const ar = canvasAr(meta); const r = radiusW(d.s, ar); let best = null;
    for (let i = 0; i < 900 && !best; i++) {
      const rad = 0.035 * Math.sqrt(i + 1) * 1.1, ang = i * GOLD; const x = 0.5 + rad * Math.cos(ang), yw = 0.5 / parentAr + rad * Math.sin(ang);
      const y = yw * parentAr; if (x < 0.04 || x > 0.96 || y < 0.04 || y > 0.96) continue;
      if (taken.every((t) => Math.hypot(t.x - x, t.y - yw) >= t.r + r + 0.012)) best = { x, y, yw };
    }
    if (!best) best = { x: 0.5, y: 0.5, yw: 0.5 / parentAr };
    taken.push({ x: best.x, y: best.yw, r }); out.set(meta.id, { x: round(best.x), y: round(best.y), s: d.s, shape: d.shape });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------- distances
const parentOf = (byId, id) => { const m = byId.get(id); const p = m && m.placeParent; return p && byId.has(p) ? p : null; };
/** [id, parent, grandparent …, null] – `null` stands for the canvas of "All systems". Cycle-safe. */
function chainOf(byId, id) {
  const out = []; const seen = new Set(); let cur = id;
  while (cur && !seen.has(cur)) { out.push(cur); seen.add(cur); cur = parentOf(byId, cur); }
  out.push(null); return out;
}
/** Where the centre of `id` is on the canvas of its ancestor `ancestorId` (null = All systems): { x, y } in fractions of that canvas, or null when a place on the way has no position. */
function worldPos(byId, id, ancestorId = null) {
  const chain = chainOf(byId, id); const stop = chain.indexOf(ancestorId); if (stop < 1) return null;
  const first = byId.get(chain[0]); if (!first || !first.map) return null;
  let p = { x: first.map.x, y: first.map.y };
  for (let i = 1; i < stop; i++) { // `chain[i]` is a place whose canvas the point is in; bring it to the canvas of chain[i+1]
    const q = byId.get(chain[i]); if (!q || !q.map) return null;
    const parent = chain[i + 1] ? byId.get(chain[i + 1]) : null; const pAr = parent ? canvasAr(parent) : ROOT_AR; const b = boxIn(q, pAr);
    p = { x: b.cx + (p.x - 0.5) * b.w, y: b.cy + (p.y - 0.5) * b.h };
  }
  return p;
}
/** The lowest canvas that holds both places (an id, or null = All systems); undefined when one place is inside the other. */
function commonCanvas(byId, a, b) {
  const ca = chainOf(byId, a), cb = chainOf(byId, b);
  if (ca.includes(b) || cb.includes(a)) return undefined;
  return ca.find((x, i) => i > 0 && cb.includes(x));
}
/**
 * Distance between two places: { canvas, frac, size, unit, value } – `frac` = distance in units of the common canvas' width,
 * `value` = the real distance (frac × size) when that canvas says how big it is. null when it cannot be told (no positions / one inside the other).
 * `rootSpace` = { ar, size, unit } of "All systems".
 */
function distance(byId, a, b, rootSpace) {
  const lca = commonCanvas(byId, a, b); if (lca === undefined) return null;
  const pa = worldPos(byId, a, lca), pb = worldPos(byId, b, lca); if (!pa || !pb) return null;
  const sp = lca ? (byId.get(lca) || {}).space || {} : rootSpace || {}; const ar = lca ? canvasAr(byId.get(lca)) : (rootSpace && rootSpace.ar) || ROOT_AR;
  const frac = Math.hypot(pa.x - pb.x, (pa.y - pb.y) / ar);
  return { canvas: lca, frac, size: sp.size || null, unit: sp.unit || "", value: sp.size ? frac * sp.size : null };
}

// ------------------------------------------------------------------------------------------------- units and travel
/** Metres per unit for the units people write on a map; anything else is unknown (null). */
const METERS = { m: 1, km: 1000, mi: 1609.344, ft: 0.3048, yd: 0.9144, au: 1.495978707e11, ly: 9.4607304725808e15, pc: 3.0856775814914e16, ls: 299792458, lm: 17987547480, lh: 1079252848800 };
const ALIASES = { meter: "m", meters: "m", metre: "m", metres: "m", kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km", mile: "mi", miles: "mi", foot: "ft", feet: "ft", yard: "yd", yards: "yd", lightyear: "ly", lightyears: "ly", "light-year": "ly", "light-years": "ly", parsec: "pc", parsecs: "pc", "astronomical unit": "au", "astronomical units": "au", lightsecond: "ls", lightminute: "lm", lighthour: "lh" };
function unitKey(u) { const k = String(u || "").trim().toLowerCase().replace(/\.$/, ""); return METERS[k] ? k : ALIASES[k] || null; }
const toMeters = (value, unit) => { const k = unitKey(unit); return k && isFinite(value) ? value * METERS[k] : null; };

/** A readable number: 3 significant digits, thousands separators. */
function nice(v) { if (!isFinite(v)) return "?"; if (v === 0) return "0"; const a = Math.abs(v); const n = a >= 100 ? Math.round(v) : Number(v.toPrecision(3)); return n.toLocaleString("en-US", { maximumFractionDigits: 6 }); }
const fmtDistance = (value, unit) => (value == null ? "" : nice(value) + (unit ? " " + unit : ""));
/** Days a trip of `value unit` takes at `mode` ({ speed, unit } = speed per day); null when a unit is unknown. */
function travelDays(value, unit, mode) {
  const m = toMeters(value, unit), per = mode && toMeters(Number(mode.speed), mode.unit); if (m == null || !per || per <= 0) return null; return m / per;
}
function fmtDays(d) {
  if (d == null || !isFinite(d)) return ""; if (d < 0.05) return "under an hour"; if (d < 1) return nice(d) + " day" + (d === 1 ? "" : "s");
  const t = nice(d) + (Math.abs(d - 1) < 1e-9 ? " day" : " days"); return d >= 14 ? t + " (~" + nice(d / 7) + " wk)" : t;
}
/** The travel modes people start with (edit in the map panel). `speed` is per day. */
const DEFAULT_MODES = [
  { id: "foot", name: "On foot", speed: 24, unit: "mi" },
  { id: "horse", name: "Riding", speed: 48, unit: "mi" },
  { id: "ship", name: "Sailing ship", speed: 72, unit: "mi" },
  { id: "starship", name: "Starship", speed: 1, unit: "ly" },
];
/** Lines "On foot, 24, mi" → modes. Lines that cannot be read are skipped. */
function parseModes(text) {
  const out = []; for (const line of String(text || "").split("\n")) {
    const m = /^\s*([^,;|]+?)\s*[,;|]\s*([\d.,]+)\s*[,;|\s]\s*([^\d\s/][^/\s]*)\s*(?:\/\s*day)?\s*$/i.exec(line); if (!m) continue;
    const speed = Number(m[2].replace(",", ".")); if (!(speed > 0) || !unitKey(m[3])) continue;
    out.push({ id: m[1].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mode" + out.length, name: m[1].trim().slice(0, 40), speed, unit: unitKey(m[3]) });
  }
  return out;
}
const modesText = (modes) => (modes || []).map((m) => `${m.name}, ${m.speed}, ${m.unit}`).join("\n");
const normModes = (raw) => (Array.isArray(raw) ? raw : []).map((m) => (m && m.name && Number(m.speed) > 0 && unitKey(m.unit) ? { id: String(m.id || m.name), name: String(m.name).slice(0, 40), speed: Number(m.speed), unit: unitKey(m.unit) } : null)).filter(Boolean);

/** "212 km · On foot 9 days · Riding 4.4 days" – for the ruler and the distance list. */
function describe(value, unit, modes, { max = 3 } = {}) {
  if (value == null) return ""; const parts = [fmtDistance(value, unit)];
  for (const m of (modes || []).slice(0, max)) { const d = travelDays(value, unit, m); if (d != null) parts.push(m.name + " " + fmtDays(d)); }
  return parts.join(" · ");
}


// ------------------------------------------------------------------------------------------------- roads / routes
/**
 * A route (road, trail, sea lane …) joins any two places (not one inside the other). It is saved on one of them (`routes: [{ id, to, kind, name, via }]`),
 * `via` = bend points in the fractions of the canvas it is drawn on (the lowest canvas that holds both ends; like `map`). The length follows the drawn line, so a winding road is longer than the straight line.
 */
const ROUTE_KINDS = [
  { id: "road", label: "Road", color: "#d6b84f", dash: "" },
  { id: "trail", label: "Trail", color: "#a88f78", dash: "5 4" },
  { id: "sea", label: "Sea lane", color: "#5aa0d8", dash: "8 5" },
  { id: "air", label: "Air / space lane", color: "#a68ae0", dash: "2 5" },
];
const routeKind = (id) => ROUTE_KINDS.find((k) => k.id === id) || ROUTE_KINDS[0];
function normRoutes(raw) {
  const out = []; const seen = new Set();
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!r || typeof r !== "object" || !r.to) continue; let id = String(r.id || "r" + out.length).slice(0, 24); while (seen.has(id)) id += "x"; seen.add(id);
    const via = (Array.isArray(r.via) ? r.via : []).map((v) => { const x = num(v && v.x), y = num(v && v.y); return x === null || y === null ? null : { x: round(clamp(x, 0, 1)), y: round(clamp(y, 0, 1)) }; }).filter(Boolean).slice(0, 40);
    out.push({ id, to: String(r.to), kind: ROUTE_KINDS.some((k) => k.id === r.kind) ? r.kind : "road", name: typeof r.name === "string" ? r.name.trim().slice(0, 80) : "", via });
  }
  return out;
}
/**
 * All routes of the world, grouped by the canvas they are drawn on: Map(canvasId|null → [{ key, owner, id, a, b, kind, name, via, canvas, pa, pb }]).
 * A route is drawn on the lowest canvas that holds both ends (two cities of one planet: the planet's map; two planets: the system's map; cities of two systems: "All systems").
 * `pa` / `pb` = where the two ends are on that canvas (a city deep inside a system is taken at its true position). Routes whose ends are not on the map, or where one end is inside the other, are left out.
 */
function routesByCanvas(byId) {
  const out = new Map();
  for (const m of byId.values()) {
    if (!m.routes || !m.routes.length) continue;
    for (const r of m.routes) {
      const t = byId.get(r.to); if (!t || t.id === m.id) continue; const c = commonCanvas(byId, m.id, t.id); if (c === undefined) continue;
      const pa = worldPos(byId, m.id, c), pb = worldPos(byId, t.id, c); if (!pa || !pb) continue;
      const k = c || null; if (!out.has(k)) out.set(k, []); out.get(k).push({ key: m.id + ":" + r.id, owner: m.id, id: r.id, a: m.id, b: t.id, kind: r.kind || "road", name: r.name || "", via: r.via || [], canvas: k, pa, pb });
    }
  }
  return out;
}
/** The routes drawn on the canvas of `canvasId` (null = All systems). */
const routesOn = (byId, canvasId) => routesByCanvas(byId).get(canvasId || null) || [];
/** Length of a route's line in units of the width of its canvas. `ar` = proportions of that canvas. */
function routeFrac(r, ar) {
  const pts = [r.pa, ...(r.via || []), r.pb]; let sum = 0; for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i].x - pts[i - 1].x, (pts[i].y - pts[i - 1].y) / ar); return sum;
}
const canvasSpace = (byId, canvasId, rootSpace) => { const sp = canvasId ? (byId.get(canvasId) || {}).space || {} : rootSpace || {}; return { sp, ar: canvasId ? canvasAr(byId.get(canvasId)) : (rootSpace && rootSpace.ar) || ROOT_AR }; };
/** The routes that start or end at a place: [{ key, other, kind, name, canvas, frac, size, unit, value }] (length measured on the canvas the route is drawn on). */
function routesOf(byId, id, rootSpace) {
  const out = [];
  for (const [canvas, list] of routesByCanvas(byId)) for (const r of list) {
    if (r.a !== id && r.b !== id) continue; const cs = canvasSpace(byId, canvas, rootSpace); const frac = routeFrac(r, cs.ar);
    out.push({ key: r.key, other: r.a === id ? r.b : r.a, kind: r.kind, name: r.name, canvas, frac, size: cs.sp.size || null, unit: cs.sp.unit || "", value: cs.sp.size ? frac * cs.sp.size : null });
  }
  return out;
}
/**
 * The shortest way between two places along the routes – over any number of maps: a road in one system, a lane to the next system, a road there.
 * Lengths are compared in units of the width of the lowest common canvas of the two places; routes on other canvases count when both canvases say how big they are.
 * When there is no way from the place itself, the places around it are tried (a road to the town's region): `exact` is false then.
 * Returns { canvas, from, to, exact, path: [ids], legs: [{ a, b, name, kind, frac, value }], frac, size, unit, value } or null.
 */
function routeDistance(byId, a, b, rootSpace) {
  const lca = commonCanvas(byId, a, b); if (lca === undefined) return null;
  const lcaS = canvasSpace(byId, lca, rootSpace); const lcaM = lcaS.sp.size ? toMeters(lcaS.sp.size, lcaS.sp.unit) : null;
  const adj = new Map(); const link = (x, y, e) => { if (!adj.has(x)) adj.set(x, []); adj.get(x).push({ to: y, e }); };
  for (const [canvas, list] of routesByCanvas(byId)) {
    const cs = canvasSpace(byId, canvas, rootSpace); const em = cs.sp.size ? toMeters(cs.sp.size, cs.sp.unit) : null;
    for (const r of list) {
      const own = routeFrac(r, cs.ar); const w = (canvas || null) === (lca || null) ? own : em && lcaM ? (own * em) / lcaM : null; if (w == null) continue;
      const e = { a: r.a, b: r.b, name: r.name, kind: r.kind, w }; link(r.a, r.b, e); link(r.b, r.a, e);
    }
  }
  const way = (from, to) => {
    const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
    for (;;) {
      let cur = null, best = Infinity; for (const [id, d] of dist) if (!done.has(id) && d < best) { best = d; cur = id; }
      if (cur === null || cur === to) break; done.add(cur);
      for (const { to: n, e } of adj.get(cur) || []) { const d = best + e.w; if (d < (dist.has(n) ? dist.get(n) : Infinity)) { dist.set(n, d); prev.set(n, { from: cur, e }); } }
    }
    if (!dist.has(to)) return null; const legs = []; const path = [to];
    for (let cur = to; cur !== from;) { const p = prev.get(cur); legs.unshift({ a: p.from, b: cur, name: p.e.name, kind: p.e.kind, frac: p.e.w, value: lcaS.sp.size ? p.e.w * lcaS.sp.size : null }); path.unshift(p.from); cur = p.from; }
    return { path, legs, frac: dist.get(to) };
  };
  const ups = (id) => { const c = chainOf(byId, id); return c.slice(0, c.indexOf(lca)); }; const ua = ups(a), ub = ups(b);
  for (let s = 0; s < ua.length + ub.length - 1; s++) for (let i = 0; i <= s; i++) {
    const j = s - i; if (i >= ua.length || j >= ub.length || ua[i] === ub[j]) continue; const w = way(ua[i], ub[j]); if (!w) continue;
    return { canvas: lca, from: ua[i], to: ub[j], exact: i === 0 && j === 0, path: w.path, legs: w.legs, frac: w.frac, size: lcaS.sp.size || null, unit: lcaS.sp.unit || "", value: lcaS.sp.size ? w.frac * lcaS.sp.size : null };
  }
  return null;
}

module.exports = { canvasSpace, ROUTE_KINDS, routeKind, normRoutes, routesByCanvas, routesOn, routesOf, routeFrac, routeDistance, SHAPES, TYPE_DEFAULTS, ROOT_AR, DEFAULT_MODES, defaultsOf, normMap, normSpace, canvasAr, boxIn, autoPlace, chainOf, worldPos, commonCanvas, distance, METERS, unitKey, toMeters, nice, fmtDistance, travelDays, fmtDays, parseModes, modesText, normModes, describe };
