/** Idea tags: several per idea, split from one typed line, old single groups migrate, rename/merge/remove work on single tags. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const IT = require("../src/ideaTags"); const { Workspace } = require("../src/store");
assert.deepStrictEqual(IT.split("Architects, Ruinen, Encounter, Lore"), ["Architects", "Ruinen", "Encounter", "Lore"]);
assert.deepStrictEqual(IT.split(" #A ,a; B\nC,,"), ["A", "B", "C"], "trim, # ignored, duplicates (any case) dropped, ; and new line separate");
assert.strictEqual(IT.split("a,b,c,d,e,f,g,h,i,j").length, IT.MAX_TAGS, "at most 8 tags");
assert.deepStrictEqual(IT.tagsOf({ group: "X, Y" }), ["X", "Y"]); assert.deepStrictEqual(IT.tagsOf({ groups: ["Q"], group: "Z" }), ["Q"]); assert.deepStrictEqual(IT.tagsOf({}), []);
assert.strictEqual(IT.complete("Archi, Ru", "Ruinen"), "Archi, Ruinen, "); assert.strictEqual(IT.complete("Ru", "Ruinen"), "Ruinen, "); assert.strictEqual(IT.complete("A, ", "Lore"), "A, Lore, ");
assert.strictEqual(IT.lastToken("A, Ru"), "ru"); assert.strictEqual(IT.lastToken("A, "), "");
assert.ok(IT.COLORS.includes(IT.autoColor("Lore")) && IT.autoColor("Lore") === IT.autoColor("lore"), "a steady colour per name");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tags-")); let ws = new Workspace(dir).init("T");
// an old workspace: one idea whose single "group" holds four tags (the real-world case), one with a plain group, one without
fs.writeFileSync(path.join(dir, "ideas.json"), JSON.stringify([{ id: "a", text: "one", group: "Architects, Ruinen, Encounter, Lore" }, { id: "b", text: "two", group: "encounter" }, { id: "c", text: "three", group: "" }]));
ws = new Workspace(dir); const l = ws.ideas();
assert.deepStrictEqual(l[0].groups, ["Architects", "Ruinen", "Encounter", "Lore"], "the old line became four tags"); assert.strictEqual(l[0].group, "Architects, Ruinen, Encounter, Lore");
assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, "ideas.json"), "utf8"))[0].groups.length, 4, "…and was saved");
const n1 = ws.addIdea({ text: "new", group: "Lore, monster, ENCOUNTER" }); assert.deepStrictEqual(n1.groups, ["Lore", "monster", "Encounter"], "an existing spelling wins, a new one is kept");
assert.deepStrictEqual(ws.addIdea({ text: "arr", groups: ["Ruinen", "x"] }).groups, ["Ruinen", "x"], "an array works too");
assert.deepStrictEqual(ws.updateIdea("c", { group: "Lore; Music" }).groups, ["Lore", "Music"]);
assert.deepStrictEqual(ws.updateIdea("c", { group: "" }).groups, [], "empty = no tags");
// rename / merge / remove act on ONE tag
assert.strictEqual(ws.renameIdeaGroup("ruinen", "Ruins"), 2); assert.ok(ws.ideas().find((i) => i.id === "a").groups.includes("Ruins") && !ws.ideas().find((i) => i.id === "a").groups.includes("Ruinen"));
ws.renameIdeaGroup("Ruins", "Lore"); assert.deepStrictEqual(ws.ideas().find((i) => i.id === "a").groups, ["Architects", "Lore", "Encounter"].filter((x) => x), "merging into an existing tag leaves it once");
ws.renameIdeaGroup("Lore", ""); assert.ok(ws.ideas().every((i) => !i.groups.some((t) => t.toLowerCase() === "lore")), "removing a tag takes it from every idea");
assert.strictEqual(ws.ideas().find((i) => i.id === "b").groups[0], "encounter");
console.log("idea tags ok");
