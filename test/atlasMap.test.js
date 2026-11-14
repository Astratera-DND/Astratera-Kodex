const assert = require("assert"); const M = require("../src/atlasMap");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// ---- normalising
ok(M.normMap({ x: 2, y: -1, s: 0.2, shape: "blob" }).x === 1 && M.normMap({ x: 2, y: -1, s: 0.2, shape: "blob" }).y === 0 && M.normMap({ x: 0.5, y: 0.5, s: 0.2, shape: "blob" }).shape === "circle", "map is clamped, unknown shape = circle");
ok(M.normMap({ x: 0.5 }) === null && M.normMap(null) === null && M.normMap({ x: "a", y: 1, s: 1 }) === null, "no position = null");
ok(M.normMap({ x: "0.25", y: "0.75", s: "0.1", shape: "pin" }).y === 0.75, "numbers as text are read");
ok(JSON.stringify(M.normSpace({ ar: 1.5, size: "300", unit: " km ", image: "assets/a.png" })) === '{"ar":1.5,"size":300,"unit":"km","image":"assets/a.png"}', "space");
ok(M.normSpace({ ar: 99, size: -5 }).ar === 5 && !("size" in M.normSpace({ ar: 99, size: -5 })) && M.normSpace({}) === null && M.normSpace({ unit: " " }) === null, "space limits, empty = null");
ok(M.canvasAr({ type: "region" }) === 1.4 && M.canvasAr({ type: "planet", space: { ar: 2 } }) === 2 && M.canvasAr({ type: "nonsense" }) === 1, "canvas proportions: own, else per type");

// ---- a small world:  Sol (system, canvas 1000 000 km? no: 40 AU wide) > Aldoria (planet at 0.5/0.5, s 0.2) > Karthy (city at .25,.5) and Dura (city at .75,.5); Mars at 0.9/0.5
const metas = [
  { id: "sol", type: "system", placeParent: null, map: { x: 0.5, y: 0.5, s: 0.4, shape: "circle" }, space: { size: 40, unit: "AU" } },
  { id: "terra", type: "planet", placeParent: "sol", map: { x: 0.5, y: 0.5, s: 0.2, shape: "circle" }, space: { size: 12742, unit: "km" } },
  { id: "karthy", type: "city", placeParent: "terra", map: { x: 0.25, y: 0.5, s: 0.05, shape: "pin" } },
  { id: "dura", type: "city", placeParent: "terra", map: { x: 0.75, y: 0.5, s: 0.05, shape: "pin" } },
  { id: "mars", type: "planet", placeParent: "sol", map: { x: 0.9, y: 0.5, s: 0.1, shape: "circle" }, space: { size: 6779, unit: "km" } },
  { id: "olympus", type: "city", placeParent: "mars", map: { x: 0.5, y: 0.5, s: 0.05, shape: "pin" } },
  { id: "nomap", type: "city", placeParent: "terra" },
];
const by = new Map(metas.map((m) => [m.id, m]));
ok(M.chainOf(by, "karthy").join() === "karthy,terra,sol,", "chain ends with the top canvas (null)");
let d = M.distance(by, "karthy", "dura");
ok(d.canvas === "terra" && near(d.frac, 0.5) && near(d.value, 6371) && d.unit === "km", "two cities on one planet: " + JSON.stringify(d));
d = M.distance(by, "terra", "mars"); ok(d.canvas === "sol" && near(d.frac, 0.4) && near(d.value, 16) && d.unit === "AU", "two planets in one system: " + JSON.stringify(d));
// across canvases: Karthy is at 0.25 of Aldoria (s .2, centred at .5) = .5 + (.25-.5)*.2 = 0.45 in Sol's canvas; Olympus is at .9 + 0 = .9 → .45 apart = 18 AU
d = M.distance(by, "karthy", "olympus"); ok(d.canvas === "sol" && near(d.frac, 0.45) && near(d.value, 18), "cities on different planets are measured in the system canvas: " + JSON.stringify(d));
ok(near(M.worldPos(by, "karthy", "sol").x, 0.45) && near(M.worldPos(by, "karthy", "terra").x, 0.25), "world position");
ok(M.distance(by, "karthy", "nomap") === null, "a place without a position has no distance");
ok(M.distance(by, "terra", "karthy") === null && M.distance(by, "karthy", "karthy") === null, "a place and something inside it: no distance");
// two top-level systems use the root space
const by2 = new Map([["a", { id: "a", type: "system", map: { x: 0.2, y: 0.5, s: 0.1, shape: "circle" } }], ["b", { id: "b", type: "system", map: { x: 0.8, y: 0.5, s: 0.1, shape: "circle" } }]]);
d = M.distance(by2, "a", "b", { size: 100, unit: "ly", ar: 1.6 }); ok(d.canvas === null && near(d.frac, 0.6) && near(d.value, 60), "top level places use the All-systems space: " + JSON.stringify(d));
d = M.distance(by2, "a", "b"); ok(d.value === null && near(d.frac, 0.6), "without a size only the fraction");
// proportions matter: a wide canvas (ar 2) → vertical distance counts less
const by3 = new Map([["r", { id: "r", type: "region", placeParent: null, map: { x: .5, y: .5, s: .5, shape: "rect" }, space: { ar: 2, size: 200, unit: "km" } }], ["p", { id: "p", type: "city", placeParent: "r", map: { x: 0.5, y: 0.0, s: .05, shape: "pin" } }], ["q", { id: "q", type: "city", placeParent: "r", map: { x: 0.5, y: 1.0, s: .05, shape: "pin" } }]]);
d = M.distance(by3, "p", "q"); ok(near(d.frac, 0.5) && near(d.value, 100), "vertical distance on a 2:1 canvas: " + JSON.stringify(d));

// ---- units and travel
ok(M.toMeters(1, "km") === 1000 && near(M.toMeters(2, "miles"), 3218.688) && M.toMeters(1, "parsecs") > 3e16 && M.toMeters(1, "furlongs") === null, "units");
ok(M.unitKey("AU") === "au" && M.unitKey("Light-Years") === "ly" && M.unitKey("") === null, "unit names");
const foot = { name: "On foot", speed: 24, unit: "mi" };
ok(near(M.travelDays(48, "mi", foot), 2) && near(M.travelDays(77.2486, "km", foot), 2, 0.01) && M.travelDays(5, "glorps", foot) === null, "travel time in days across units");
ok(M.fmtDays(2) === "2 days" && M.fmtDays(1) === "1 day" && M.fmtDays(0.5) === "0.5 days" && M.fmtDays(0.01) === "under an hour" && /wk/.test(M.fmtDays(30)), "days text: " + M.fmtDays(30));
ok(M.fmtDistance(6371, "km") === "6,371 km" && M.fmtDistance(16.04, "AU") === "16 AU" && M.fmtDistance(0.123456, "mi") === "0.123 mi", "distance text: " + M.fmtDistance(0.123456, "mi"));
const modes = M.parseModes("On foot, 24, mi\nStarship; 1; ly\nbad line\nWagon | 20 | mile/day\nSnail, 2, furlongs");
ok(modes.length === 3 && modes[2].unit === "mi" && modes[2].name === "Wagon" && modes[1].unit === "ly", "modes are read from lines: " + JSON.stringify(modes));
ok(M.parseModes(M.modesText(M.DEFAULT_MODES)).length === M.DEFAULT_MODES.length, "modes round-trip");
ok(M.describe(48, "mi", [foot]) === "48 mi · On foot 2 days" && M.describe(null, "", [foot]) === "", "description for the ruler");

// ---- auto placement
const todo = [{ id: "t1", type: "planet" }, { id: "t2", type: "planet" }, { id: "t3", type: "system" }, { id: "t4", type: "region" }];
const placed = M.autoPlace(todo, [{ id: "x", type: "planet", map: { x: 0.5, y: 0.5, s: 0.12, shape: "circle" } }], 1.6);
ok(placed.size === 4, "every place gets a spot");
const all = [{ id: "x", type: "planet", map: { x: 0.5, y: 0.5, s: 0.12, shape: "circle" } }, ...todo.map((t) => ({ ...t, map: placed.get(t.id) }))];
let clash = 0; for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i].map, b = all[j].map; const ra = Math.max(a.s, a.s / M.canvasAr(all[i])) / 2, rb = Math.max(b.s, b.s / M.canvasAr(all[j])) / 2; if (Math.hypot(a.x - b.x, (a.y - b.y) / 1.6) < ra + rb - 1e-9) clash++; }
ok(clash === 0, "auto-placed places do not overlap");
ok([...placed.values()].every((m) => m.x > 0 && m.x < 1 && m.y > 0 && m.y < 1) && placed.get("t3").shape === "circle" && placed.get("t4").shape === "rect", "inside the canvas, shape by type");
ok(JSON.stringify([...M.autoPlace(todo, [], 1.6).entries()]) === JSON.stringify([...M.autoPlace(todo, [], 1.6).entries()]), "deterministic");
// ---- routes / roads
{
  const mm = (id, x, y, parent, routes, extra = {}) => [id, { id, type: "location", placeParent: parent || null, map: { x, y, s: 0.1, shape: "pin" }, routes, ...extra }];
  const by = new Map([["R", { id: "R", type: "planet", map: { x: 0.5, y: 0.5, s: 0.5, shape: "circle" }, space: { size: 100, unit: "km", ar: 1 } }], mm("A", 0.1, 0.1, "R", [{ id: "r1", to: "B", kind: "road" }]), mm("B", 0.5, 0.1, "R", [{ id: "r2", to: "C", via: [{ x: 0.5, y: 0.5 }] }]), mm("C", 0.5, 0.9, "R"), mm("D", 0.9, 0.9, "R"), mm("A1", 0.5, 0.5, "A")]);
  const nr = M.normRoutes([{ to: "x", via: [{ x: 2, y: -1 }, { x: "a" }] }, {}, { id: "q", to: "y", kind: "weird" }, { id: "q", to: "z" }]);
  ok(nr.length === 3 && nr[0].via.length === 1 && nr[0].via[0].x === 1 && nr[0].via[0].y === 0 && nr[1].kind === "road" && new Set(nr.map((r) => r.id)).size === 3, "normRoutes clamps bends, defaults the kind, keeps ids unique, drops junk");
  ok(M.routesOn(by, "R").length === 2, "routesOn lists the routes of a canvas");
  const d = M.routeDistance(by, "A", "C", {}); ok(Math.abs(d.value - 120) < 1e-6 && d.path.join() === "A,B,C" && d.exact && d.legs.length === 2, "routeDistance follows the roads (bends count)");
  const d2 = M.routeDistance(by, "A1", "C", {}); ok(d2 && !d2.exact && d2.from === "A", "a place inside another is lifted to the place on the canvas (not exact)");
  ok(M.routeDistance(by, "A", "D", {}) === null && M.routeDistance(by, "A", "A1", {}) === null, "no road → null, one inside the other → null");
  ok(M.routeDistance(by, "C", "A", {}).value === d.value, "roads work both ways");
  ok(M.routeKind("nope").id === "road" && M.ROUTE_KINDS.length === 4, "route kinds");
}
// ---- routes across maps (two systems)
{
  const mm = (id, type, x, y, parent, extra = {}) => [id, { id, type, placeParent: parent || null, map: { x, y, s: 0.2, shape: "circle" }, ...extra }];
  // root canvas: 10 ly wide (ar 1.6) > Sol (system, canvas 40 AU, at .2/.5, s .2) > Aldoria (planet) > Karthy (city); Vega (system at .8/.5) > Lyra (planet) > Dura (city); Dock in Sol; Hub in Vega
  const by = new Map([mm("Sol", "system", 0.2, 0.5, null, { space: { size: 40, unit: "AU", ar: 1 } }), mm("Vega", "system", 0.8, 0.5, null, { space: { size: 40, unit: "AU", ar: 1 } }),
    mm("Aldoria", "planet", 0.5, 0.5, "Sol", { space: { size: 12000, unit: "km", ar: 1 } }), mm("Lyra", "planet", 0.5, 0.5, "Vega"),
    mm("Karthy", "city", 0.5, 0.5, "Aldoria", { routes: [{ id: "x1", to: "Dura", kind: "air" }] }), mm("Dura", "city", 0.5, 0.5, "Lyra"), mm("Dock", "location", 0.9, 0.5, "Sol", { routes: [{ id: "x2", to: "Hub", kind: "air" }] }), mm("Hub", "location", 0.1, 0.5, "Vega")]);
  const root = { size: 10, unit: "ly", ar: 1.6 };
  const all = M.routesOn(by, null); ok(all.length === 2 && all.every((r) => r.canvas === null), "routes between cities of two systems are drawn on the common canvas (All systems)");
  const r1 = all.find((r) => r.a === "Karthy"); ok(near(r1.pa.x, 0.2) && near(r1.pa.y, 0.5) && near(r1.pb.x, 0.8), "an end deep inside a system is taken at its true position on the common canvas: " + JSON.stringify([r1.pa, r1.pb]));
  const d = M.routeDistance(by, "Karthy", "Dura", root); ok(d && d.exact && near(d.value, 6, 1e-4) && d.unit === "ly" && d.canvas === null, "Karthy → Dura: 0.6 of 10 ly = 6 ly " + JSON.stringify(d && d.value));
  ok(M.routesOf(by, "Karthy", root).length === 1 && M.routesOf(by, "Karthy", root)[0].other === "Dura", "routesOf lists routes that run to other maps");
  // a road inside Sol (Dock → Karthy, on Sol's canvas, in AU) + the lane to Vega (All systems, in ly): chains over several maps
  by.get("Dock").routes.push({ id: "x3", to: "Karthy", kind: "road" });
  const d4 = M.routeDistance(by, "Dock", "Dura", root); ok(d4 && d4.exact && d4.path.join() === "Dock,Karthy,Dura" && d4.value > 6 && d4.value < 6.001, "chains over several maps: " + JSON.stringify(d4 && [d4.path, d4.value]));
  ok(M.routeDistance(by, "Dock", "Karthy", { }).canvas === "Sol" && M.routeDistance(by, "Dock", "Karthy", {}).unit === "AU", "inside one system the road is measured in that system's unit");
  ok(M.routeDistance(by, "Aldoria", "Hub", root) === null && M.routeDistance(by, "Hub", "Dura", root).path.join() === "Hub,Dock,Karthy,Dura", "no road from the place itself = no distance; Hub → Dura goes over three roads");
}
console.log(n + " atlas map checks passed");
