const assert = require("assert");
const L = require("../src/lifespan");
const { docText } = require("../src/docText");
assert.deepStrictEqual(L.parseLifespan("Lebensdauer: 80–120 Jahre"), { min: 80, max: 120 });
assert.deepStrictEqual(L.parseLifespan("80 - 120 years"), { min: 80, max: 120 });
assert.deepStrictEqual(L.parseLifespan("bis zu 300 Jahre"), { max: 300 });
assert.deepStrictEqual(L.parseLifespan("250 Jahre"), { max: 250 });
assert.deepStrictEqual(L.parseLifespan("1.000 Jahre"), { max: 1000 });
assert.deepStrictEqual(L.parseLifespan("Elves reach adulthood at 100 and live up to 750 years."), { max: 750 }); // the largest number is the upper end
assert.strictEqual(L.parseLifespan("unbekannt"), null);
assert.strictEqual(L.parseAge("Alter: 35"), 35); assert.strictEqual(L.parseAge("35 Jahre"), 35); assert.strictEqual(L.parseAge("ca. 1.200"), 1200); assert.strictEqual(L.parseAge("alt"), null);
assert.strictEqual(L.ageStatus(35, { min: 80, max: 120 }), "young"); assert.strictEqual(L.ageStatus(100, { min: 80, max: 120 }), "ok"); assert.strictEqual(L.ageStatus(130, { min: 80, max: 120 }), "old");
assert.strictEqual(L.ageStatus(200, { max: 250 }), "ok"); assert.strictEqual(L.ageStatus(300, { max: 250 }), "old"); assert.strictEqual(L.ageStatus(null, { max: 5 }), null); assert.strictEqual(L.ageStatus(5, null), null);
// from a property (meta shape and page shape) and from the Age section of a page
assert.ok(/80/.test(L.lifespanText({ props: [{ n: "Lebensdauer", v: "80-120 Jahre" }] })));
assert.ok(/300/.test(L.lifespanText({ props: [{ name: "Life span", value: "up to 300" }] })));
const doc = { type: "doc", content: [{ type: "toggle", attrs: { role: "age" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Alter" }] }, { type: "paragraph", content: [{ type: "text", text: "Lebensdauer: 60-90 Jahre" }] }] }] };
assert.deepStrictEqual(L.parseLifespan(L.lifespanText({ doc }, docText)), { min: 60, max: 90 });
assert.strictEqual(L.lifespanText({ props: [{ n: "HP", v: "12" }] }), "");
console.log("lifespan ok");
