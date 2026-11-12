/** Unit tests: page cards (summary of a page, facts line, modes). */
const assert = require("assert");
const { summaryOf, factsOf, toggleMode, normMode } = require("../src/pagecard");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const P = (text) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
const texts = (d) => d && d.content.map((x) => (x.content || []).map((c) => c.text).join(""));
t("the Summary section wins over loose text and other sections", () => { const d = { content: [P("loose"), sec("history", "History", P("old")), sec("summary", "Summary", P("short"), P(""), P("two"))] }; assert.deepStrictEqual(texts(summaryOf(d)), ["short", "two"]); });
t("without a summary: description, then appearance", () => { assert.deepStrictEqual(texts(summaryOf({ content: [sec("appearance", "A", P("tall")), sec("description", "D", P("a pirate"))] })), ["a pirate"]); assert.deepStrictEqual(texts(summaryOf({ content: [sec("appearance", "A", P("tall"))] })), ["tall"]); });
t("without sections: the first loose blocks, at most three non-empty ones", () => { assert.deepStrictEqual(texts(summaryOf({ content: [P(""), P("a"), P("b"), P("c"), P("d")] })), ["a", "b", "c"]); assert.deepStrictEqual(texts(summaryOf({ content: [P("a"), P("b")] }, 1)), ["a"]); });
t("a hidden section is never used as the summary; stat blocks are skipped", () => { assert.strictEqual(summaryOf({ content: [sec("secrets", "Secrets", P("the truth"))] }), null); const sb = { type: "statBlock", attrs: { data: {} } }; assert.deepStrictEqual(texts(summaryOf({ content: [sec("summary", "S", sb, P("text"))] })), ["text"]); });
t("an empty page has no summary; the doc is copied, not shared", () => { assert.strictEqual(summaryOf({ content: [P("")] }), null); assert.strictEqual(summaryOf(null), null); const d = { content: [P("x")] }; const s = summaryOf(d); s.content[0].content[0].text = "changed"; assert.strictEqual(d.content[0].content[0].text, "x"); });
t("facts line from the stat summary", () => { assert.strictEqual(factsOf({ stat: { cr: "3", ac: 15, hp: 52 } }), "CR 3 · AC 15 · HP 52"); assert.strictEqual(factsOf({ stat: { hp: 4 } }), "HP 4"); assert.strictEqual(factsOf({}), ""); assert.strictEqual(factsOf(null), ""); });
t("modes: unknown falls back to summary; the arrow toggles between closed and the last open mode", () => { assert.strictEqual(normMode("x"), "summary"); assert.strictEqual(normMode("full"), "full"); assert.strictEqual(toggleMode("summary", null), "name"); assert.strictEqual(toggleMode("name", "full"), "full"); assert.strictEqual(toggleMode("name", null), "summary"); });
console.log(n + " passed");
