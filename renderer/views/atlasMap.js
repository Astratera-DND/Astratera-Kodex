/**
 * Atlas › Map: the places inside the selected place (or the top level), drawn on a zoomable canvas.
 *  - Every place has its own canvas (src/atlasMap.js). The map shows the canvas of the selected place; its sub-places sit on it as shapes
 *    (circle / rect / pin). Zoom in and a place shows ITS sub-places inside itself, so parents visibly surround their children.
 *  - Drag a shape to move it, drag the square at its corner to resize, double-click empty space to create a place there, double-click a place to dive into it.
 *  - Places that are not on the map yet wait in the panel; drag them onto the canvas (or click them for a free spot).
 *  - A canvas can say how wide it is ("300 km") and carry a background picture; distances and travel times follow from the positions.
 * The state of the view (zoom, position, selection) survives redraws of the Atlas, keyed by the place shown.
 */
import { cx, api, esc, askText, TYPES, CHILD_TYPE, isPlace } from "../cx.js";
import * as AM from "../../src/atlasMap.js";
import { popMenu } from "./menu.js";

const W0 = 1000; // width of the root canvas in drawing units
const COLORS = { gray: "#8b9499", blue: "#5aa0d8", red: "#e07a72", yellow: "#d6b84f", green: "#5db38a", orange: "#df9b57", purple: "#a68ae0", pink: "#d985b6", brown: "#a88f78" };
const colorOf = (type) => COLORS[(TYPES[type] || TYPES.page).color] || COLORS.gray;
const sessions = new Map();
let ro = null;

const modesNow = () => { const m = AM.normModes(cx.settings.travelModes); return m.length ? m : AM.DEFAULT_MODES; };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };

/** host: element to fill. opts: { rootId|null, peek(id,e), go(id) – dive into a place, create(name,type,parentId) -> id }. Returns a cleanup function. */
export function mountAtlasMap(host, { rootId = null, peek, go, create }) {
  const key = rootId || "__root"; const S = sessions.get(key) || { k: 1, tx: 0, ty: 0, fitted: false, sel: null, tool: "select", ruler: null, selRoute: null, routeFrom: null, routeKind: "road" }; sessions.set(key, S);
  const root = () => (rootId ? cx.pages.get(rootId) : null);
  const rootSpace = () => (rootId ? (root().space || {}) : (cx.settings.atlasRoot || {}));
  const rootAr = () => (rootId ? AM.canvasAr(root()) : rootSpace().ar || AM.ROOT_AR);
  const H0 = () => W0 / rootAr();
  const kidsOf = (id) => (id ? cx.subPlaces(id) : [...cx.pages.values()].filter((p) => isPlace(p.type) && !(p.placeParent && cx.pages.has(p.placeParent)) && !(p.type === "location" && !p.placed && !p.map && !cx.subPlaces(p.id).length)).sort((a, b) => String(a.title).localeCompare(String(b.title))));
  const ov = new Map(); // live positions while dragging: id -> map
  const routeOv = new Map(); // live bend points of a route while dragging: key -> via[]
  let routeCtx = new Map(); // route key -> { pb, pts } of what is drawn (for dragging bends)
  let routeIdx = new Map(); // canvas id|null -> routes drawn on it (rebuilt on every draw)
  const live = { get: (id) => { const m = cx.pages.get(id); return m && ov.has(id) ? { ...m, map: ov.get(id) } : m; }, has: (id) => cx.pages.has(id), values: () => (ov.size ? [...cx.pages.values()].map((m) => live.get(m.id)) : cx.pages.values()) }; // the pages with the positions being dragged
  const mapOf = (p) => ov.get(p.id) || p.map || null;
  const typeLabel = (t) => (TYPES[t] || TYPES.page).label;

  host.innerHTML = `<div class="cx-am"><div class="cx-am-stage" tabindex="0"><div class="cx-am-bar"></div><svg class="cx-am-svg" xmlns="http://www.w3.org/2000/svg"></svg><div class="cx-am-scale"></div></div><aside class="cx-am-panel"></aside></div>`;
  const stage = host.querySelector(".cx-am-stage"), svg = host.querySelector(".cx-am-svg"), bar = host.querySelector(".cx-am-bar"), panel = host.querySelector(".cx-am-panel"), scaleEl = host.querySelector(".cx-am-scale");
  let vw = 800, vh = 600, boxes = new Map(), raf = 0, dead = false; let view = { x0: 0, y0: 0, x1: W0, y1: W0 };

  // ------------------------------------------------------------------------------------------------- view
  const measure = () => { const r = stage.getBoundingClientRect(); vw = Math.max(200, r.width); vh = Math.max(200, r.height); svg.setAttribute("width", vw); svg.setAttribute("height", vh); };
  const fit = () => { measure(); S.k = Math.min((vw - 60) / W0, (vh - 90) / H0()); S.tx = (vw - W0 * S.k) / 2; S.ty = (vh - H0() * S.k) / 2 + 22; S.fitted = true; S.kFit = S.k; };
  const toWorld = (cxp, cyp) => { const r = svg.getBoundingClientRect(); return { x: (cxp - r.left - S.tx) / S.k, y: (cyp - r.top - S.ty) / S.k }; };
  const zoomAt = (px, py, f) => { const k0 = S.k; const kMin = (S.kFit || 0.5) * 0.4, kMax = (S.kFit || 0.5) * 600; const k1 = Math.min(kMax, Math.max(kMin, k0 * f)); S.tx = px - (px - S.tx) * (k1 / k0); S.ty = py - (py - S.ty) * (k1 / k0); S.k = k1; schedule(); };

  // ------------------------------------------------------------------------------------------------- drawing
  const nodeSvg = (p, pb, depth, parentSw) => {
    const m = mapOf(p); if (!m) return ""; const k = S.k; const ar = AM.canvasAr(p);
    const w = m.s * pb.w, h = w / ar; const cxw = pb.x + m.x * pb.w, cyw = pb.y + m.y * pb.h; const box = { x: cxw - w / 2, y: cyw - h / 2, w, h };
    if (box.x > view.x1 || box.x + w < view.x0 || box.y > view.y1 || box.y + h < view.y0) return ""; // outside the window: not drawn
    boxes.set(p.id, { box, parent: pb, parentId: pb.id, depth, p }); const sw = w * k; const col = colorOf(p.type); const sel = S.sel === p.id;
    const marker = m.shape === "pin" && sw < 22; const kids = sw > 70 && depth < 4 ? cx.subPlaces(p.id).filter((c) => mapOf(c)) : [];
    let g = `<g class="cx-am-node${sel ? " is-sel" : ""}${S.routeFrom === p.id ? " is-from" : ""}${m.shape === "pin" ? " is-pin" : ""}" data-id="${p.id}" style="--nc:${col}">`;
    if (marker) {
      const r = 6 / k; g += `<circle class="cx-am-hit" cx="${cxw}" cy="${cyw}" r="${12 / k}"/><circle class="cx-am-pinmark" cx="${cxw}" cy="${cyw}" r="${r}" stroke-width="${1.5 / k}"/><circle class="cx-am-pindot" cx="${cxw}" cy="${cyw}" r="${r * 0.35}"/>`;
    } else if (m.shape === "rect") g += `<rect class="cx-am-shape" x="${box.x}" y="${box.y}" width="${w}" height="${h}" rx="${Math.min(w, h) * 0.05}" stroke-width="${(sel ? 2.4 : 1.4) / k}"/>`;
    else g += `<ellipse class="cx-am-shape" cx="${cxw}" cy="${cyw}" rx="${w / 2}" ry="${h / 2}" stroke-width="${(sel ? 2.4 : 1.4) / k}"/>`;
    if (!marker && p.space && p.space.image && sw > 30) g += `<image class="cx-am-img" href="${esc(cx.assetUrl(p.space.image))}" x="${box.x}" y="${box.y}" width="${w}" height="${h}" preserveAspectRatio="none"/>`;
    if (kids.length) g += routesSvg(p.id, { ...box, id: p.id }) + kids.map((c) => nodeSvg(c, { ...box, id: p.id }, depth + 1, sw)).join("");
    const fs = 12 / k; const title = (p.icon ? p.icon + " " : "") + (p.title || "Untitled"); const estW = title.length * 6.6;
    const showLabel = sel || (marker ? parentSw >= 20 : sw >= Math.min(estW * 0.9, 120)) || (m.shape === "pin" && (depth === 0 || parentSw >= 140));
    if (showLabel) {
      let lx = cxw, ty;
      if (marker) ty = cyw + 6 / k + fs * 1.05;
      else { // keep the label on screen while the shape is bigger than the window
        const ix0 = Math.max(box.x, view.x0), ix1 = Math.min(box.x + w, view.x1), iy0 = Math.max(box.y, view.y0 + 40 / k), iy1 = Math.min(box.y + h, view.y1);
        if (ix1 > ix0 && iy1 > iy0) { lx = (ix0 + ix1) / 2; ty = kids.length ? iy0 + fs * 1.4 : (iy0 + iy1) / 2 + fs * 0.35; } else ty = null;
      }
      if (ty != null) g += `<text class="cx-am-label" x="${lx}" y="${ty}" font-size="${fs}" text-anchor="middle" stroke-width="${3 / k}">${esc(title)}</text>`;
    }
    if (sel) { const hx = marker ? cxw + 9 / k : box.x + w, hy = marker ? cyw + 9 / k : box.y + h; g += `<rect class="cx-am-handle" data-handle="${p.id}" x="${hx - 5 / k}" y="${hy - 5 / k}" width="${10 / k}" height="${10 / k}" stroke-width="${1 / k}"/>`; }
    return g + "</g>";
  };
  /** Roads of one canvas (drawn under the places). pb = box of that canvas in drawing units. */
  const routesSvg = (canvasId, pb) => {
    const list = routeIdx.get(canvasId || null) || []; if (!list.length) return ""; const k = S.k; let g = `<g class="cx-am-routes">`;
    for (const r of list) {
      const via = routeOv.get(r.key) || r.via; const kd = AM.routeKind(r.kind); const sel = S.selRoute === r.key;
      const pts = [r.pa, ...via, r.pb].map((q) => ({ x: pb.x + q.x * pb.w, y: pb.y + q.y * pb.h }));
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const q of pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      if (x0 > view.x1 || x1 < view.x0 || y0 > view.y1 || y1 < view.y0) continue; routeCtx.set(r.key, { pb, pts });
      const d = "M" + pts.map((q) => q.x + " " + q.y).join("L"); const dash = kd.dash ? kd.dash.split(" ").map((x) => Number(x) / k).join(" ") : "";
      g += `<g class="cx-am-route${sel ? " is-sel" : ""}" data-route="${esc(r.key)}"><path class="cx-am-route-hit" d="${d}" stroke-width="${12 / k}"/><path class="cx-am-route-line" d="${d}" stroke="${kd.color}" stroke-width="${(sel ? 3.4 : 2.2) / k}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
      if (r.name && (sel || pb.w * k > 200)) { const i = Math.floor((pts.length - 1) / 2); const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2; g += `<text class="cx-am-label cx-am-routelabel" x="${mx}" y="${my - 5 / k}" font-size="${11 / k}" text-anchor="middle" stroke-width="${3 / k}">${esc(r.name)}</text>`; }
      if (sel) {
        for (let i = 0; i < pts.length - 1; i++) { const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2; g += `<circle class="cx-am-mid" data-mid="${i}" data-rk="${esc(r.key)}" cx="${mx}" cy="${my}" r="${4 / k}" stroke-width="${1 / k}"><title>Drag to add a bend</title></circle>`; }
        for (let i = 1; i < pts.length - 1; i++) g += `<circle class="cx-am-via" data-via="${i - 1}" data-rk="${esc(r.key)}" cx="${pts[i].x}" cy="${pts[i].y}" r="${6 / k}" stroke-width="${1.5 / k}"><title>Drag to move · double-click to remove</title></circle>`;
      }
      g += `</g>`;
    }
    return g + `</g>`;
  };
  const draw = () => {
    raf = 0; if (dead) return; measure(); if (!S.fitted) fit(); boxes = new Map(); routeCtx = new Map(); routeIdx = AM.routesByCanvas(live); const k = S.k; const H = H0(); const rid = rootId || "__root"; view = { x0: -S.tx / k, y0: -S.ty / k, x1: (vw - S.tx) / k, y1: (vh - S.ty) / k };
    const space = rootSpace(); const img = rootId && root().space && root().space.image;
    const top = { x: 0, y: 0, w: W0, h: H, id: rid };
    let inner = `<rect class="cx-am-canvas" x="0" y="0" width="${W0}" height="${H}" stroke-width="${1 / k}"/>`;
    if (img) inner += `<image href="${esc(cx.assetUrl(img))}" x="0" y="0" width="${W0}" height="${H}" preserveAspectRatio="none"/>`;
    else if (!rootId && space.image) inner += `<image href="${esc(cx.assetUrl(space.image))}" x="0" y="0" width="${W0}" height="${H}" preserveAspectRatio="none"/>`;
    else inner += grid(k, H);
    inner += routesSvg(rootId, top) + kidsOf(rootId).filter((c) => mapOf(c)).map((c) => nodeSvg(c, top, 0, Infinity)).join("");
    if (S.ruler) inner += rulerSvg();
    svg.innerHTML = `<g transform="translate(${S.tx} ${S.ty}) scale(${k})">${inner}</g>`;
    drawScale(); drawBar();
  };
  const grid = (k, H) => { // a faint grid so that panning / zooming stays readable on an empty canvas
    const target = 90 / k; const step = 10 ** Math.floor(Math.log10(target)); const st = [1, 2, 5, 10].map((x) => x * step).find((x) => x >= target * 0.7) || step * 10; let s = "";
    for (let x = st; x < W0; x += st) s += `M${x} 0V${H}`; for (let y = st; y < H; y += st) s += `M0 ${y}H${W0}`;
    return `<path class="cx-am-grid" d="${s}" stroke-width="${1 / k}"/>`;
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const drawScale = () => { // the scale of the deepest canvas under the centre of the window that says how big it is
    const chain = canvasesAt({ x: (vw / 2 - S.tx) / S.k, y: (vh / 2 - S.ty) / S.k }); let hit = null; for (let i = chain.length - 1; i >= 0 && !hit; i--) if (chain[i].space && chain[i].space.size) hit = chain[i];
    if (!hit) { scaleEl.innerHTML = `<span class="cx-dim">scale not set</span>`; return; }
    const sp = hit.space; const pxPerUnit = (hit.box.w * S.k) / sp.size; const raw = 110 / pxPerUnit; const mag = 10 ** Math.floor(Math.log10(raw)); const L = [1, 2, 5, 10].map((x) => x * mag).find((x) => x >= raw * 0.7) || mag * 10;
    const who = hit.id && hit.id !== rootId ? (cx.pages.get(hit.id) || {}).title : "";
    scaleEl.innerHTML = `<span class="cx-am-scalebar" style="width:${Math.round(L * pxPerUnit)}px"></span><span>${AM.nice(L)} ${esc(sp.unit || "")}${who ? ` <span class="cx-dim">· on ${esc(who)}</span>` : ""}</span>`;
  };
  const rulerSvg = () => {
    const r = S.ruler; const k = S.k; const info = rulerInfo(r); const mx = (r.a.x + r.b.x) / 2, my = (r.a.y + r.b.y) / 2; const fs = 12 / k;
    return `<g class="cx-am-ruler"><line x1="${r.a.x}" y1="${r.a.y}" x2="${r.b.x}" y2="${r.b.y}" stroke-width="${2 / k}" stroke-dasharray="${6 / k} ${4 / k}"/><circle cx="${r.a.x}" cy="${r.a.y}" r="${4 / k}"/><circle cx="${r.b.x}" cy="${r.b.y}" r="${4 / k}"/><text x="${mx}" y="${my - 8 / k}" font-size="${fs}" text-anchor="middle" stroke-width="${3.5 / k}">${esc(info.text)}</text></g>`;
  };

  // ------------------------------------------------------------------------------------------------- hit tests
  /** The canvases that contain a point, outermost first: [{ id|null, box }] – used to know whose canvas a point is on. */
  const canvasesAt = (pt) => {
    const out = [{ id: rootId, box: { x: 0, y: 0, w: W0, h: H0() }, space: rootSpace(), ar: rootAr() }]; let cur = rootId || "__root";
    for (let guard = 0; guard < 6; guard++) {
      let next = null; for (const [id, b] of boxes) if (b.parentId === cur && pt.x >= b.box.x && pt.x <= b.box.x + b.box.w && pt.y >= b.box.y && pt.y <= b.box.y + b.box.h && b.box.w * S.k > 70) next = { id, b };
      if (!next) break; out.push({ id: next.id, box: next.b.box, space: next.b.p.space || {}, ar: AM.canvasAr(next.b.p) }); cur = next.id;
    }
    return out;
  };
  const snap = (pt) => { let best = null, d = 14 / S.k; for (const [id, b] of boxes) { const c = { x: b.box.x + b.box.w / 2, y: b.box.y + b.box.h / 2 }; const dd = Math.hypot(c.x - pt.x, c.y - pt.y); if (dd < d) { d = dd; best = { x: c.x, y: c.y, id }; } } return best || pt; };
  const rulerInfo = (r) => {
    const A = canvasesAt(r.a), B = canvasesAt(r.b); let c = A[0]; for (let i = 0; i < Math.min(A.length, B.length) && A[i].id === B[i].id; i++) c = A[i];
    const frac = Math.hypot(r.a.x - r.b.x, r.a.y - r.b.y) / c.box.w; const size = c.space.size; const value = size ? frac * size : null;
    const where = c.id ? ((cx.pages.get(c.id) || {}).title || "") : "";
    if (value == null) return { value: null, text: `${AM.nice(frac * 100)} % of the width of ${where || "the map"} · no scale set` };
    return { value, unit: c.space.unit || "", text: AM.describe(value, c.space.unit || "", modesNow(), { max: 3 }) };
  };

  // ------------------------------------------------------------------------------------------------- saving
  const save = async (id, patch) => { const r = await api.patchPage(id, patch); cx.upsertMeta(r); };
  const saveSpace = async (patch) => {
    const cur = { ...rootSpace() }; const next = { ...cur, ...patch }; for (const k of Object.keys(next)) if (next[k] == null || next[k] === "" || next[k] === false) delete next[k];
    if (rootId) { await save(rootId, { space: next }); return; }
    const v = AM.normSpace(next); if (v) cx.settings.atlasRoot = v; else delete cx.settings.atlasRoot; await api.saveSettings(cx.settings).catch(() => {}); draw(); drawPanel();
  };
  const routeRaw = (key) => { const [owner, rid] = String(key || "").split(":"); const om = cx.pages.get(owner); const raw = om && (om.routes || []).find((x) => x.id === rid); return raw ? { owner, om, raw, all: om.routes } : null; };
  const saveRoutes = (owner, list) => save(owner, { routes: list });
  const patchRoute = async (key, patch) => { const r = routeRaw(key); if (!r) return; await saveRoutes(r.owner, r.all.map((x) => (x === r.raw ? { ...x, ...patch } : x))); };
  const deleteRoute = async (key) => { const r = routeRaw(key); if (!r) return; const was = r.all; S.selRoute = null; await saveRoutes(r.owner, was.filter((x) => x !== r.raw)); cx.toast("Route removed", { action: { label: "Undo", fn: () => saveRoutes(r.owner, was) } }); drawPanel(); };
  const routeParent = (m) => (m.placeParent && cx.pages.has(m.placeParent) ? m.placeParent : null);
  const routeClick = async (id) => {
    if (!S.routeFrom) { S.routeFrom = id; drawBar(); schedule(); return; }
    if (S.routeFrom === id) { S.routeFrom = null; drawBar(); schedule(); return; }
    const a = cx.pages.get(S.routeFrom), b = cx.pages.get(id); S.routeFrom = null;
    if (!a || !b) { drawBar(); schedule(); return; }
    const lca = AM.commonCanvas(cx.pages, a.id, b.id);
    if (lca === undefined) { cx.toast("A place cannot be joined to a place inside it"); drawBar(); schedule(); return; }
    if (!AM.worldPos(cx.pages, a.id, lca) || !AM.worldPos(cx.pages, b.id, lca)) { cx.toast("Both places – and the places they are in – have to be on the map first"); drawBar(); schedule(); return; }
    if ((a.routes || []).some((r) => r.to === b.id && r.kind === S.routeKind) || (b.routes || []).some((r) => r.to === a.id && r.kind === S.routeKind)) { cx.toast("Those two places are already joined by that kind of route"); drawBar(); schedule(); return; }
    const rid = "r" + Math.random().toString(36).slice(2, 8); await saveRoutes(a.id, [...(a.routes || []), { id: rid, to: b.id, kind: S.routeKind, name: "", via: [] }]);
    S.selRoute = a.id + ":" + rid; S.sel = null; drawBar(); drawPanel(); schedule();
  };
  const placeAt = async (id, pt) => {
    const chain = canvasesAt(pt); const c = chain[chain.length - 1]; const m = cx.pages.get(id); if (!m) return;
    const parent = c.id || null; if ((m.placeParent || null) !== parent) { if (parent && cx.isInside(parent, id)) { cx.toast("A place cannot go inside itself"); return; } await api.patchPage(id, { placeParent: parent, placed: true, map: null, routes: null }); }
    const d = AM.defaultsOf(m.type); const x = Math.min(0.98, Math.max(0.02, (pt.x - c.box.x) / c.box.w)), y = Math.min(0.98, Math.max(0.02, (pt.y - c.box.y) / c.box.h));
    const shape = (m.map && m.map.shape) || d.shape; const s = (m.map && m.map.s) || d.s; await save(id, { map: { x, y, s, shape }, placed: true }); S.sel = id; drawPanel();
  };
  const arrange = async (list) => {
    const placed = kidsOf(rootId).filter((c) => c.map); const spots = AM.autoPlace(list, placed, rootAr());
    for (const [id, map] of spots) await save(id, { map, placed: true }); if (list.length) S.sel = list[list.length - 1].id; return spots.size;
  };
  const newHere = async (pt) => {
    const chain = canvasesAt(pt); const c = chain[chain.length - 1]; const parent = c.id ? cx.pages.get(c.id) : null; const type = parent ? CHILD_TYPE[parent.type] || "location" : "system";
    const name = await askText("New " + typeLabel(type).toLowerCase() + (parent ? " in " + (parent.title || "this place") : ""), "Name"); if (!name) return;
    const id = await create(name, type, c.id || null); const d = AM.defaultsOf(type);
    await save(id, { map: { x: Math.min(0.98, Math.max(0.02, (pt.x - c.box.x) / c.box.w)), y: Math.min(0.98, Math.max(0.02, (pt.y - c.box.y) / c.box.h)), s: d.s, shape: d.shape }, placed: true }); S.sel = id; drawPanel();
  };

  // ------------------------------------------------------------------------------------------------- interaction
  let drag = null;
  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 1) return; stage.focus({ preventScroll: true });
    const pt = toWorld(e.clientX, e.clientY); const handle = e.target.closest("[data-handle]"); const node = e.target.closest(".cx-am-node");
    const viaEl = e.target.closest("[data-via]"), midEl = e.target.closest("[data-mid]"), routeEl = e.target.closest("[data-route]");
    if (S.tool === "route" && e.button === 0 && node && !viaEl) { routeClick(node.dataset.id); e.preventDefault(); return; }
    if ((viaEl || midEl) && e.button === 0) {
      const key = (viaEl || midEl).dataset.rk; const ctx = routeCtx.get(key); const rr = routeRaw(key); if (!ctx || !rr) return; const via = [...(rr.raw.via || [])]; let at;
      if (viaEl) at = Number(viaEl.dataset.via); else { at = Number(midEl.dataset.mid); const q = toWorld(e.clientX, e.clientY); via.splice(at, 0, { x: (q.x - ctx.pb.x) / ctx.pb.w, y: (q.y - ctx.pb.y) / ctx.pb.h }); }
      routeOv.set(key, via); drag = { type: "via", key, at, pb: ctx.pb, moved: !!midEl }; svg.setPointerCapture(e.pointerId); e.preventDefault(); schedule(); return;
    }
    if (routeEl && e.button === 0 && S.tool !== "ruler") { const key = routeEl.dataset.route; if (S.selRoute !== key || S.sel) { S.selRoute = key; S.sel = null; drawPanel(); schedule(); } e.preventDefault(); return; }
    if (S.tool === "ruler" && e.button === 0) { const a = snap(pt); S.ruler = { a, b: a }; drag = { type: "ruler" }; svg.setPointerCapture(e.pointerId); schedule(); return; }
    if (handle) { const b = boxes.get(handle.dataset.handle); if (!b) return; drag = { type: "resize", id: b.p.id, b }; svg.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    if (node && e.button === 0) {
      const id = node.dataset.id; const b = boxes.get(id); if (!b) return; if (S.sel !== id || S.selRoute) { S.sel = id; S.selRoute = null; drawPanel(); }
      const c = { x: b.box.x + b.box.w / 2, y: b.box.y + b.box.h / 2 }; drag = { type: "move", id, b, off: { x: pt.x - c.x, y: pt.y - c.y }, moved: false, start: { x: e.clientX, y: e.clientY } }; svg.setPointerCapture(e.pointerId); schedule(); e.preventDefault(); return;
    }
    drag = { type: "pan", x: e.clientX, y: e.clientY, tx: S.tx, ty: S.ty, moved: false }; svg.setPointerCapture(e.pointerId); stage.classList.add("is-pan");
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return; const pt = toWorld(e.clientX, e.clientY);
    if (drag.type === "pan") { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; S.tx = drag.tx + dx; S.ty = drag.ty + dy; schedule(); }
    else if (drag.type === "ruler") { S.ruler.b = e.shiftKey ? pt : snap(pt); schedule(); }
    else if (drag.type === "via") { const via = [...routeOv.get(drag.key)]; via[drag.at] = { x: Math.min(1, Math.max(0, (pt.x - drag.pb.x) / drag.pb.w)), y: Math.min(1, Math.max(0, (pt.y - drag.pb.y) / drag.pb.h)) }; drag.moved = true; routeOv.set(drag.key, via); schedule(); }
    else if (drag.type === "move") {
      if (!drag.moved && Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) < 4) return; drag.moved = true; const pb = drag.b.parent; const m = drag.b.p.map; const c = { x: pt.x - drag.off.x, y: pt.y - drag.off.y };
      ov.set(drag.id, { ...m, x: Math.min(1, Math.max(0, (c.x - pb.x) / pb.w)), y: Math.min(1, Math.max(0, (c.y - pb.y) / pb.h)) }); schedule();
    } else if (drag.type === "resize") {
      const b = drag.b, m = drag.b.p.map; const c = { x: b.box.x + b.box.w / 2, y: b.box.y + b.box.h / 2 }; const pb = b.parent; const isPin = m.shape === "pin" && b.box.w * S.k < 22;
      const w = Math.max(4 / S.k, Math.abs(pt.x - c.x) * 2); const next = { ...m, s: Math.min(1.5, w / pb.w) };
      if (m.shape === "rect") { const h = Math.max(4 / S.k, Math.abs(pt.y - c.y) * 2); drag.ar = Math.min(5, Math.max(0.2, w / h)); } else drag.ar = null;
      if (isPin) next.s = Math.min(1.5, Math.max(0.01, w / pb.w)); ov.set(drag.id, next); schedule();
    }
  });
  const endDrag = async (e) => {
    if (!drag) return; const d = drag; drag = null; stage.classList.remove("is-pan");
    try { svg.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    if (d.type === "via") { const via = routeOv.get(d.key); routeOv.delete(d.key); if (via && d.moved) { await patchRoute(d.key, { via }); drawPanel(); } schedule(); return; }
    if (d.type === "ruler") { if (Math.hypot(S.ruler.a.x - S.ruler.b.x, S.ruler.a.y - S.ruler.b.y) < 3 / S.k) S.ruler = null; schedule(); return; }
    if (d.type === "pan") { if (!d.moved) { S.sel = null; S.selRoute = null; S.ruler = null; if (S.tool === "route") S.routeFrom = null; drawPanel(); drawBar(); schedule(); } return; }
    const m = ov.get(d.id); ov.delete(d.id);
    if (d.type === "move" && !d.moved) { schedule(); return; }
    if (m) {
      const patch = { map: { x: m.x, y: m.y, s: m.s, shape: m.shape } }; if (d.type === "resize" && d.ar) patch.space = { ...(d.b.p.space || {}), ar: Math.round(d.ar * 100) / 100 };
      await save(d.id, patch);
    }
  };
  svg.addEventListener("pointerup", endDrag); svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))); }, { passive: false });
  svg.addEventListener("dblclick", (e) => {
    const viaEl = e.target.closest("[data-via]"); if (viaEl) { const key = viaEl.dataset.rk; const rr = routeRaw(key); if (rr) patchRoute(key, { via: (rr.raw.via || []).filter((_, i) => i !== Number(viaEl.dataset.via)) }).then(drawPanel); return; }
    if (e.target.closest("[data-route],[data-mid]")) return;
    const node = e.target.closest(".cx-am-node"); if (node) { const id = node.dataset.id; go(id); return; }
    if (e.target.closest("[data-handle]")) return; newHere(toWorld(e.clientX, e.clientY));
  });
  svg.addEventListener("contextmenu", (e) => {
    const rEl = e.target.closest("[data-route]"); if (rEl && !e.target.closest(".cx-am-node > .cx-am-shape")) { e.preventDefault(); const key = rEl.dataset.route; const rr = routeRaw(key); if (rr) { S.selRoute = key; S.sel = null; drawPanel(); schedule(); popMenu(e.clientX, e.clientY, [{ head: "Route" }, ...AM.ROUTE_KINDS.map((kd) => ({ label: (rr.raw.kind === kd.id ? "✓ " : "") + kd.label, fn: () => patchRoute(key, { kind: kd.id }) })), { label: "Straighten", fn: () => patchRoute(key, { via: [] }) }, { label: "Delete route", fn: () => deleteRoute(key) }]); } return; }
    const node = e.target.closest(".cx-am-node"); e.preventDefault(); if (!node) { const pt = toWorld(e.clientX, e.clientY); popMenu(e.clientX, e.clientY, [{ head: "Map" }, { label: "New place here…", fn: () => newHere(pt) }, { label: "Fit to window", fn: () => { fit(); schedule(); } }]); return; }
    const id = node.dataset.id; const m = cx.pages.get(id); if (!m) return; S.sel = id; drawPanel(); schedule();
    popMenu(e.clientX, e.clientY, [{ head: m.title || "Place" }, { label: "Open in side panel", fn: () => peek(id, null) }, { label: "Open page", fn: () => cx.openPage(id) }, { label: "Dive in (show its own map)", fn: () => go(id) },
      { head: "Shape" }, ...AM.SHAPES.map((sh) => ({ label: (m.map && m.map.shape === sh ? "✓ " : "") + { circle: "Circle / oval", rect: "Rectangle", pin: "Pin" }[sh], fn: () => save(id, { map: { ...m.map, shape: sh } }) })),
      { label: "Remove from the map", fn: () => unplace(id) }]);
  });
  const unplace = async (id) => { const m = cx.pages.get(id); if (!m || !m.map) return; const old = m.map; if (S.sel === id) S.sel = null; await save(id, { map: null }); cx.toast(`“${m.title || "Place"}” is no longer on the map`, { action: { label: "Undo", fn: () => save(id, { map: old }) } }); };
  stage.addEventListener("keydown", (e) => {
    if (e.target.matches("input,textarea,select")) return;
    if (e.key === "Escape") { if (S.ruler) S.ruler = null; else if (S.routeFrom) S.routeFrom = null; else if (S.tool !== "select") S.tool = "select"; else if (S.selRoute) S.selRoute = null; else S.sel = null; drawBar(); drawPanel(); schedule(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && S.selRoute) { e.preventDefault(); deleteRoute(S.selRoute); }
    else if ((e.key === "Delete" || e.key === "Backspace") && S.sel) { e.preventDefault(); unplace(S.sel); }
    else if (e.key === "+" || e.key === "=") zoomAt(vw / 2, vh / 2, 1.25); else if (e.key === "-") zoomAt(vw / 2, vh / 2, 0.8); else if (e.key.toLowerCase() === "f") { fit(); schedule(); }
    else if (e.key.toLowerCase() === "r") { S.tool = S.tool === "ruler" ? "select" : "ruler"; S.routeFrom = null; drawBar(); }
    else if (e.key.toLowerCase() === "t") { S.tool = S.tool === "route" ? "select" : "route"; S.ruler = null; S.routeFrom = null; drawBar(); schedule(); }
  });

  // tray → canvas
  // tray / tree → canvas (a tree row also moves the place into this canvas)
  const dropIds = (dt) => { const one = dt.getData("text/x-cx-map"); if (one) return [one]; return String(dt.getData("text/plain") || "").split(",").filter((id) => { const m = cx.pages.get(id); return m && isPlace(m.type); }); };
  svg.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].some((t) => t === "text/x-cx-map" || t === "text/plain")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
  svg.addEventListener("drop", async (e) => {
    const ids = dropIds(e.dataTransfer); if (!ids.length) return; e.preventDefault(); const pt = toWorld(e.clientX, e.clientY);
    await placeAt(ids[0], pt); const rest = ids.slice(1).map((id) => cx.pages.get(id)).filter(Boolean);
    if (rest.length) { for (const m of rest) await api.patchPage(m.id, { placeParent: rootId || null, placed: true, map: null }).then(cx.upsertMeta.bind(cx)); await arrange(rest.map((m) => cx.pages.get(m.id))); }
  });

  // ------------------------------------------------------------------------------------------------- toolbar + panel
  const drawBar = () => {
    const childType = rootId ? CHILD_TYPE[root().type] || "location" : "system";
    bar.innerHTML = `<button type="button" class="cx-chip" data-z="out" title="Zoom out (−)">−</button><button type="button" class="cx-chip" data-z="in" title="Zoom in (+)">+</button><button type="button" class="cx-chip" data-z="fit" title="Fit to window (F)">Fit</button><span class="cx-am-sep"></span>
      <button type="button" class="cx-chip${S.tool === "ruler" ? " is-on" : ""}" data-tool="ruler" title="Measure: drag from one point to another (R)">📏 Ruler</button><button type="button" class="cx-chip${S.tool === "route" ? " is-on" : ""}" data-tool="route" title="Draw a road: click one place, then another (T)">🛣 Route</button><button type="button" class="cx-chip" data-newhere title="Create a ${esc(typeLabel(childType).toLowerCase())} in the middle of the view">＋ ${esc(typeLabel(childType))}</button>
      <span class="cx-spacer"></span><span class="cx-dim cx-am-hint">wheel zoom · drag to pan · double-click: new place / dive in</span>`;
    bar.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => { const z = b.dataset.z; if (z === "fit") { fit(); schedule(); } else zoomAt(vw / 2, vh / 2, z === "in" ? 1.3 : 1 / 1.3); }));
    bar.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => { const t = b.dataset.tool; S.tool = S.tool === t ? "select" : t; if (S.tool !== "ruler") S.ruler = null; S.routeFrom = null; drawBar(); schedule(); }));
    bar.querySelector("[data-newhere]").onclick = () => newHere({ x: (vw / 2 - S.tx) / S.k, y: (vh / 2 - S.ty) / S.k });
    stage.classList.toggle("is-ruler", S.tool === "ruler"); stage.classList.toggle("is-route", S.tool === "route");
    if (S.tool === "route") { const hint = bar.querySelector(".cx-am-hint"); if (hint) hint.textContent = S.routeFrom ? "now click the place where the route ends · Esc cancels" : "click the place where the route starts"; }
  };
  const unitOptions = ["km", "mi", "m", "ft", "AU", "ly", "pc"].map((u) => `<option value="${u}">`).join("");
  const spaceSection = () => {
    const sp = rootSpace(); const title = rootId ? esc(root().title || "This place") : "All systems";
    return `<div class="cx-am-sec"><div class="cx-am-sech">This map · ${title}</div>
      <label class="cx-am-row">Width of the map <input class="cx-input cx-am-n" type="number" min="0" step="any" data-sp="size" value="${sp.size != null ? sp.size : ""}" placeholder="e.g. 300"><input class="cx-input cx-am-u" list="cx-am-units" data-sp="unit" value="${esc(sp.unit || "")}" placeholder="km"><datalist id="cx-am-units">${unitOptions}</datalist></label>
      <label class="cx-am-row">Proportions (width ÷ height) <input class="cx-input cx-am-n" type="number" min="0.2" max="5" step="0.1" data-sp="ar" value="${sp.ar != null ? sp.ar : rootAr()}"></label>
      <div class="cx-am-row"><button type="button" class="cx-btn cx-sb-mini" data-img>${sp.image ? "Change picture…" : "Background picture…"}</button>${sp.image ? `<button type="button" class="cx-btn cx-sb-mini" data-img-clear>Remove picture</button>` : ""}</div>
      <div class="cx-dim cx-am-note">${sp.size ? "Distances between places on this map are measured from their positions." : "Say how wide this map is to get distances and travel times."}</div></div>`;
  };
  /** "🛣 by road 240 km · On foot 10 days" – when a way along the routes exists. */
  const roadLine = (a, b, rs, modes) => {
    const d = AM.routeDistance(cx.pages, a, b, rs); if (!d) return "";
    const via = d.path.length > 2 ? " via " + d.path.slice(1, -1).map((id) => (cx.pages.get(id) || {}).title || "?").join(", ") : "";
    return `<span class="cx-dim cx-am-road">🛣 ${d.value != null ? esc(AM.describe(d.value, d.unit, modes, { max: 2 })) : AM.nice(d.frac * 100) + " % of the width"}${esc(via)}</span>`;
  };
  /** Every route of a place – also those that are drawn on another map (a lane to another system). */
  const routesList = (id, rs, modes) => {
    const list = AM.routesOf(cx.pages, id, rs); if (!list.length) return "";
    return `<div class="cx-am-sech cx-am-sub">Routes</div>` + list.map((r) => { const o = cx.pages.get(r.other) || {}; const kd = AM.routeKind(r.kind);
      const len = r.value != null ? AM.describe(r.value, r.unit, modes, { max: 1 }) : AM.nice(r.frac * 100) + " % of the width"; const on = (r.canvas || null) === (rootId || null) ? "" : r.canvas ? (cx.pages.get(r.canvas) || {}).title : "All systems";
      return `<div class="cx-am-dist" ${on ? "" : `data-rpick="${esc(r.key)}"`}><span class="cx-am-swatch" style="background:${kd.color}"></span><b>${esc(o.title || "Untitled")}</b><span class="cx-dim">${esc(kd.label)}${r.name ? " “" + esc(r.name) + "”" : ""} · ${esc(len)}${on ? " · drawn on the map of " + esc(on) : ""}</span></div>`; }).join("");
  };
  const routeSection = () => {
    const rr = routeRaw(S.selRoute); if (!rr) return ""; const a = rr.om, b = cx.pages.get(rr.raw.to); if (!b) return "";
    const rs = { ...(cx.settings.atlasRoot || {}) }; const canvas = AM.commonCanvas(cx.pages, a.id, b.id); const cs = AM.canvasSpace(cx.pages, canvas || null, rs);
    const live1 = (routeIdx.get(canvas || null) || []).find((x) => x.key === S.selRoute) || AM.routesOn(cx.pages, canvas || null).find((x) => x.key === S.selRoute); if (!live1) return "";
    const frac = AM.routeFrac(live1, cs.ar); const value = cs.sp.size ? frac * cs.sp.size : null; const kd = AM.routeKind(rr.raw.kind);
    const where = canvas ? (cx.pages.get(canvas) || {}).title || "this place" : "All systems"; const crossing = canvas !== (a.placeParent && cx.pages.has(a.placeParent) ? a.placeParent : null) || canvas !== (b.placeParent && cx.pages.has(b.placeParent) ? b.placeParent : null);
    return `<div class="cx-am-sec"><div class="cx-am-sech"><span class="cx-am-swatch" style="background:${kd.color}"></span> ${esc(kd.label)} <span class="cx-dim">${esc(a.title || "Untitled")} ↔ ${esc(b.title || "Untitled")}</span></div>
      <label class="cx-am-row">Name <input class="cx-input" data-rname value="${esc(rr.raw.name || "")}" placeholder="e.g. King's Road"></label>
      <div class="cx-am-row">${AM.ROUTE_KINDS.map((k) => `<button type="button" class="cx-chip${k.id === rr.raw.kind ? " is-on" : ""}" data-rkind="${k.id}">${esc(k.label)}</button>`).join("")}</div>
      ${crossing ? `<div class="cx-dim cx-am-note">This route runs between different maps – it is drawn and measured on the map of <b>${esc(where)}</b>.</div>` : ""}<div class="cx-am-row"><b>Length</b> <span>${value != null ? esc(AM.describe(value, cs.sp.unit || "", modesNow(), { max: 3 })) : AM.nice(frac * 100) + " % of the width · no scale set"}</span></div>
      <div class="cx-am-row"><button type="button" class="cx-btn cx-sb-mini" data-rstraight${(rr.raw.via || []).length ? "" : " disabled"}>Straighten</button><button type="button" class="cx-btn cx-sb-mini" data-rdel>Delete route</button></div>
      <div class="cx-dim cx-am-note">Drag the dots on the line to bend the road – the length follows the line. A small dot on the line adds a bend; double-click a bend to remove it.</div></div>`;
  };
  const selSection = () => {
    const m = S.sel ? cx.pages.get(S.sel) : null; if (!m || !m.map) return "";
    const t = TYPES[m.type] || TYPES.page; const sibs = kidsOf(m.placeParent && cx.pages.has(m.placeParent) ? m.placeParent : null).filter((c) => c.id !== m.id && c.map);
    const rs = { ...rootSpace(), ar: rootAr() }; const modes = modesNow();
    const rows = sibs.map((o) => ({ o, d: AM.distance(cx.pages, m.id, o.id, rs) })).filter((r) => r.d).sort((a, b) => a.d.frac - b.d.frac).slice(0, 14);
    const dl = rows.length ? rows.map((r) => `<div class="cx-am-dist" data-pick="${r.o.id}"><span class="cx-dot cx-dot-${(TYPES[r.o.type] || TYPES.page).color}"></span><b>${esc(r.o.title || "Untitled")}</b><span class="cx-dim">${r.d.value != null ? esc(AM.describe(r.d.value, r.d.unit, modes, { max: 2 })) : AM.nice(r.d.frac * 100) + " % of the width"}</span>${roadLine(m.id, r.o.id, rs, modes)}</div>`).join("") : `<div class="cx-dim cx-am-note">No other places on this canvas yet.</div>`;
    const hasSize = rows.some((r) => r.d.value != null);
    return `<div class="cx-am-sec"><div class="cx-am-sech"><span class="cx-dot cx-dot-${t.color}"></span> ${esc(m.icon || "")} ${esc(m.title || "Untitled")} <span class="cx-dim">${esc(t.label)}</span></div>
      <div class="cx-am-row"><button type="button" class="cx-btn cx-sb-mini" data-a="page">Open page ↗</button><button type="button" class="cx-btn cx-sb-mini" data-a="side">Side panel</button><button type="button" class="cx-btn cx-sb-mini" data-a="dive">Dive in ⤵</button></div>
      <div class="cx-am-row">Shape ${AM.SHAPES.map((sh) => `<button type="button" class="cx-chip${m.map.shape === sh ? " is-on" : ""}" data-shape="${sh}">${{ circle: "◯ Circle", rect: "▭ Rect", pin: "📍 Pin" }[sh]}</button>`).join("")}</div>
      <label class="cx-am-row">Size <input type="range" min="0.5" max="100" step="0.5" data-size value="${Math.round(m.map.s * 1000) / 10}"><span class="cx-dim cx-am-pct">${Math.round(m.map.s * 1000) / 10} %</span></label>
      <div class="cx-am-row"><button type="button" class="cx-btn cx-sb-mini" data-a="unplace">Remove from the map</button></div>
      ${routesList(m.id, rs, modes)}<div class="cx-am-sech cx-am-sub">Distance to</div>${dl}${hasSize || !rootSpace().size ? "" : ""}</div>`;
  };
  const traySection = () => {
    const todo = kidsOf(rootId).filter((c) => !c.map); if (!todo.length) return `<div class="cx-am-sec"><div class="cx-am-sech">Not on the map yet</div><div class="cx-dim cx-am-note">Everything inside is placed. New places appear here until you drag them onto the map.</div></div>`;
    return `<div class="cx-am-sec"><div class="cx-am-sech">Not on the map yet <span class="cx-side-n">${todo.length}</span></div><div class="cx-am-tray">${todo.map((c) => `<span class="cx-am-chip" draggable="true" data-tray="${c.id}" title="Drag onto the map · click for a free spot"><span class="cx-dot cx-dot-${(TYPES[c.type] || TYPES.page).color}"></span>${esc(c.icon ? c.icon + " " : "")}${esc(c.title || "Untitled")}</span>`).join("")}</div><div class="cx-am-row"><button type="button" class="cx-btn cx-sb-mini" data-arrange>Arrange all</button></div></div>`;
  };
  const travelSection = () => `<div class="cx-am-sec"><div class="cx-am-sech">Travel speeds</div><div class="cx-dim cx-am-note">${modesNow().map((m) => `${esc(m.name)} ${m.speed} ${esc(m.unit)}/day`).join(" · ")}</div><div class="cx-am-row"><button type="button" class="cx-btn cx-sb-mini" data-modes>Edit…</button></div></div>`;
  const drawPanel = () => {
    if (dead) return; const keep = panel.scrollTop;
    panel.innerHTML = routeSection() + selSection() + traySection() + spaceSection() + travelSection(); panel.scrollTop = keep;
    { // nothing on this map yet: say what to do, right on the canvas
      let hint = stage.querySelector(".cx-am-empty"); const todo = kidsOf(rootId).filter((c) => !c.map), placed = kidsOf(rootId).length - todo.length;
      if (todo.length && !placed) { if (!hint) { hint = document.createElement("div"); hint.className = "cx-am-empty"; stage.appendChild(hint); } hint.innerHTML = `<b>Nothing is on this map yet.</b><span class="cx-dim">Drag places from the list on the right onto the canvas, or let Kodex lay them out.</span><button type="button" class="cx-btn cx-btn-primary" data-empty-arrange>Place ${todo.length} ${todo.length === 1 ? "place" : "places"} for me</button>`; hint.querySelector("[data-empty-arrange]").onclick = async () => { await arrange(kidsOf(rootId).filter((c) => !c.map)); }; }
      else if (hint) hint.remove();
    }
    const sel = S.sel ? cx.pages.get(S.sel) : null;
    panel.querySelectorAll("[data-rpick]").forEach((r) => (r.onclick = () => { S.selRoute = r.dataset.rpick; S.sel = null; drawPanel(); schedule(); }));
    panel.querySelectorAll("[data-pick]").forEach((r) => (r.onclick = () => { S.sel = r.dataset.pick; drawPanel(); schedule(); }));
    panel.querySelectorAll("[data-shape]").forEach((b) => (b.onclick = () => save(sel.id, { map: { ...sel.map, shape: b.dataset.shape } })));
    const sz = panel.querySelector("[data-size]"); if (sz) { sz.oninput = () => { ov.set(sel.id, { ...sel.map, s: Number(sz.value) / 100 }); panel.querySelector(".cx-am-pct").textContent = sz.value + " %"; schedule(); }; sz.onchange = async () => { const m = ov.get(sel.id); ov.delete(sel.id); if (m) await save(sel.id, { map: m }); }; }
    const rn = panel.querySelector("[data-rname]"); if (rn) rn.onchange = () => patchRoute(S.selRoute, { name: rn.value.trim() }).then(() => { drawPanel(); schedule(); });
    panel.querySelectorAll("[data-rkind]").forEach((b) => (b.onclick = () => patchRoute(S.selRoute, { kind: b.dataset.rkind }).then(() => { drawPanel(); schedule(); })));
    const rst = panel.querySelector("[data-rstraight]"); if (rst) rst.onclick = () => patchRoute(S.selRoute, { via: [] }).then(() => { drawPanel(); schedule(); }); const rdl = panel.querySelector("[data-rdel]"); if (rdl) rdl.onclick = () => deleteRoute(S.selRoute);
    const act = (a, fn) => { const b = panel.querySelector(`[data-a="${a}"]`); if (b) b.onclick = fn; };
    act("page", () => cx.openPage(sel.id)); act("side", () => peek(sel.id, null)); act("dive", () => go(sel.id)); act("unplace", () => unplace(sel.id));
    panel.querySelectorAll("[data-tray]").forEach((c) => { c.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/x-cx-map", c.dataset.tray); e.dataTransfer.effectAllowed = "copy"; }); c.onclick = async () => { await arrange([cx.pages.get(c.dataset.tray)]); }; });
    const ar = panel.querySelector("[data-arrange]"); if (ar) ar.onclick = async () => { const n = await arrange(kidsOf(rootId).filter((c) => !c.map)); cx.toast(n + " placed"); };
    panel.querySelectorAll("[data-sp]").forEach((i) => (i.onchange = () => { const k = i.dataset.sp; saveSpace({ [k]: i.type === "number" ? (i.value === "" ? null : Number(i.value)) : i.value.trim() }); }));
    const im = panel.querySelector("[data-img]"); if (im) im.onclick = () => { const input = document.createElement("input"); input.type = "file"; input.accept = "image/*"; input.onchange = async () => { const f = input.files[0]; if (!f) return; const rel = await api.uploadAsset(f); const dim = await new Promise((res) => { const i = new Image(); i.onload = () => res(i.naturalWidth / i.naturalHeight); i.onerror = () => res(null); i.src = cx.assetUrl(rel); }); await saveSpace({ image: rel, ...(dim ? { ar: Math.round(dim * 100) / 100 } : {}) }); S.fitted = false; schedule(); }; input.click(); };
    const ic = panel.querySelector("[data-img-clear]"); if (ic) ic.onclick = () => saveSpace({ image: null });
    const md = panel.querySelector("[data-modes]"); if (md) md.onclick = editModes;
  };
  const editModes = () => new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal"><div class="cx-modal-title">Travel speeds</div><div class="cx-dim" style="margin-bottom:8px">One per line: <code>name, speed, unit</code> – the speed is per day. Units: m, km, mi, ft, AU, ly, pc.</div><textarea class="cx-input cx-am-modes" rows="8">${esc(AM.modesText(modesNow()))}</textarea><div class="cx-modal-actions"><button type="button" class="cx-btn" data-reset>Reset</button><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-ok>Save</button></div></div>`;
    document.body.appendChild(wrap); const ta = wrap.querySelector("textarea"); ta.focus(); const done = () => { wrap.remove(); resolve(); };
    wrap.querySelector("[data-x]").onclick = done; wrap.querySelector("[data-reset]").onclick = () => { ta.value = AM.modesText(AM.DEFAULT_MODES); };
    wrap.querySelector("[data-ok]").onclick = async () => { const list = AM.parseModes(ta.value); if (!list.length) { cx.toast("No line could be read – use: On foot, 24, mi"); return; } cx.settings.travelModes = list; await api.saveSettings(cx.settings).catch(() => {}); done(); drawPanel(); schedule(); };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") done(); });
  });

  ro = new ResizeObserver(() => { if (dead) return; const old = [vw, vh]; measure(); if (Math.abs(old[0] - vw) > 2 || Math.abs(old[1] - vh) > 2) schedule(); }); ro.observe(stage);
  measure(); drawBar(); draw(); drawPanel();
  if (S.tool !== "select" || S.sel || S.selRoute || S.routeFrom) stage.focus({ preventScroll: true }); // the Atlas is redrawn after every save: keep the keys (Esc, Delete, T) working
  return () => { dead = true; cancelAnimationFrame(raf); if (ro) ro.disconnect(); };
}
