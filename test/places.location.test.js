const assert = require("assert");
const { locationChain, locationLabel, locationTags } = require("../src/places");
const m = (id, title, type, o = {}) => ({ id, title, type, kind: "page", tags: [], places: [], placeParent: null, ...o });
const metas = [
  m("u", "Cosmos", "universe"), m("s", "Sol", "system", { placeParent: "u" }), m("p", "Aldoria", "planet", { placeParent: "s" }),
  m("main", "Main Location", "location", { placeParent: "p" }), m("sub", "Sub Location", "location", { placeParent: "main" }),
  m("npc", "Bob", "npc", { places: ["sub"] }), m("npc2", "Ann", "npc", { places: ["main"] }), m("lone", "Hermit", "npc"),
];
const by = new Map(metas.map((x) => [x.id, x]));
const names = (c) => c.map((x) => x.title);
assert.deepStrictEqual(names(locationChain(by, by.get("sub"))), ["Aldoria", "Main Location", "Sub Location"]);
assert.deepStrictEqual(names(locationChain(by, by.get("sub"), { skipSpace: false })), ["Cosmos", "Sol", "Aldoria", "Main Location", "Sub Location"]);
assert.deepStrictEqual(names(locationChain(by, by.get("npc"))), ["Aldoria", "Main Location", "Sub Location"]);
assert.deepStrictEqual(names(locationChain(by, by.get("s"))), ["Sol"]);
assert.deepStrictEqual(locationChain(by, by.get("lone")), []);
assert.strictEqual(locationLabel(locationChain(by, by.get("npc")), 1), "Aldoria");
assert.strictEqual(locationLabel(locationChain(by, by.get("npc")), 2), "Aldoria › Main Location");
assert.strictEqual(locationLabel(locationChain(by, by.get("npc")), 0), "Aldoria › Main Location › Sub Location");
// cycle safety
const cyc = [m("a", "A", "location", { placeParent: "b" }), m("b", "B", "location", { placeParent: "a" })];
assert.strictEqual(locationChain(new Map(cyc.map((x) => [x.id, x])), cyc[0]).length, 2);
// tags
const root = Object.fromEntries(locationTags(metas, { mode: "root" }).map((t) => [t.id, t.label]));
assert.strictEqual(root.sub, "Aldoria"); assert.strictEqual(root.npc, "Aldoria"); assert.strictEqual(root.main, "Aldoria"); assert.ok(!root.lone);
const own = Object.fromEntries(locationTags(metas, { mode: "own" }).map((t) => [t.id, t.label]));
assert.strictEqual(own.sub, "Sub Location"); assert.strictEqual(own.npc, "Sub Location"); assert.strictEqual(own.npc2, "Main Location"); assert.strictEqual(own.main, "Main Location");
const ws = locationTags(metas, { mode: "root", skipSpace: false }); assert.strictEqual(ws.find((t) => t.id === "sub").label, "Cosmos");
// already tagged -> skipped
by.get("sub").tags = [{ label: "Aldoria" }]; assert.ok(!locationTags(metas, { mode: "root" }).some((t) => t.id === "sub"));
console.log("places.location ok");
