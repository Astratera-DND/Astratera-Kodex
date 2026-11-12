/** Unit tests: section roles (detection from German titles, extraction for export). */
const assert = require("assert");
const { roleOfTitle, detectSections, convertHeadings, headingEnd, extractSections, playerSafe, isHidden, mergeRoles, templateFor, ROLES } = require("../src/editor/roles");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const tog = (title, ...rest) => ({ type: "toggle", attrs: { open: true, level: 0 }, content: [{ type: "paragraph", content: [{ type: "text", text: title }] }, ...(rest.length ? rest : [{ type: "paragraph" }])] });
t("German titles with colons and case map to roles", () => { for (const [ti, r] of [["Visuell", "appearance"], ["Visuell:", "appearance"], ["HISTORIE", "history"], ["Historie Station", "history"], ["Geheim", "secrets"], ["Geheim Triad:", "secrets"], ["Gerüchte", "rumours"], ["Persönlichkeit:", "personality"], ["Aufhänger", "hooks"], ["Dialog", "dialog"], ["Stats Spore Husk", "stats"], ["Kurz", "summary"], ["Emblem", "appearance"], ["NPC’s", "members"], ["Was wollen sie?", "goals"], ["Umgangsprachliche Namen", "names"]]) assert.strictEqual(roleOfTitle(ti), r, ti); });
t("the age role: Lebensdauer / exact 'Alter', but not 'Alter Mann'", () => { assert.strictEqual(roleOfTitle("Lebensdauer: 250 - 350 jahre"), "age"); assert.strictEqual(roleOfTitle("Alter"), "age"); assert.strictEqual(roleOfTitle("Age:"), "age"); assert.strictEqual(roleOfTitle("Alter Mann"), null); assert.ok(templateFor("folk").includes("age")); });
t("role names are English; German titles are only aliases", () => { assert.ok(ROLES.every((r) => /^[A-Za-z ]+$/.test(r.name) && !("de" in r))); assert.strictEqual(ROLES.find((r) => r.id === "history").name, "History"); });
t("unrelated titles stay plain", () => { for (const ti of ["Tag 3", "Old", "Kesh Cluster", "Geheimaether ist herkunft alle", "", "Samual:"]) assert.strictEqual(roleOfTitle(ti), null, ti); });
t("detectSections sets only the role attribute", () => { const doc = { type: "doc", content: [tog("Visuell"), tog("Tag 3"), { type: "paragraph" }, tog("Geheim")] }; const before = JSON.stringify(doc.content[1]); const r = detectSections(doc); assert.deepStrictEqual(r.found.map((x) => x.role), ["appearance", "secrets"]); assert.deepStrictEqual(r.unmatched, ["Tag 3"]); assert.strictEqual(JSON.stringify(doc.content[1]), before); assert.strictEqual(doc.content[0].attrs.open, true); });
t("nested toggles are not sections", () => { const inner = tog("Geheim"); const doc = { type: "doc", content: [tog("Zeug", inner)] }; detectSections(doc); assert.ok(!inner.attrs.role); });
t("an explicit role is never overwritten", () => { const x = tog("Visuell"); x.attrs.role = "notes"; detectSections({ content: [x] }); assert.strictEqual(x.attrs.role, "notes"); });
t("extractSections returns title, role and body blocks", () => { const doc = { content: [tog("Geheim", { type: "paragraph", content: [{ type: "text", text: "Shh" }] })] }; detectSections(doc); const s = extractSections(doc); assert.strictEqual(s.length, 1); assert.deepStrictEqual([s[0].role, s[0].title, s[0].content.length], ["secrets", "Geheim", 1]); });
t("custom roles extend and override the defaults", () => { const r = mergeRoles([{ id: "clues", name: "Clues", aliases: ["hinweise"] }, { id: "secrets", icon: "🗝" }]); assert.strictEqual(roleOfTitle("Hinweise", r), "clues"); assert.strictEqual(r.find((x) => x.id === "secrets").icon, "🗝"); assert.strictEqual(r.find((x) => x.id === "secrets").gm, true); assert.strictEqual(r.length, ROLES.length + 1); });
t("templates per type, overridable", () => { assert.ok(templateFor("npc").includes("dialog")); assert.deepStrictEqual(templateFor("npc", { sectionTemplates: { npc: ["notes"] } }), ["notes"]); assert.deepStrictEqual(templateFor("page"), []); });
const H = (level, text) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const P = (text) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
t("headingEnd: a section runs to the next heading of the same or a higher level", () => { assert.strictEqual(headingEnd([0, 2, 0, 3, 0, 2, 0], 1), 5); assert.strictEqual(headingEnd([0, 3, 0, 2], 1), 3); assert.strictEqual(headingEnd([2, 0, 0], 0), 3); assert.strictEqual(headingEnd([2, 3, 2], 1), 2); });
t("convertHeadings makes sections of role-like headings with the text below, deeper headings stay inside", () => {
  const doc = { type: "doc", content: [P("Intro"), H(2, "Geschichte"), P("a"), H(3, "Frühe Zeit"), P("b"), H(2, "Geheim"), P("c"), H(2, "Tag 3"), P("d")] };
  const r = convertHeadings(doc); assert.deepStrictEqual(r.found.map((x) => x.role), ["history", "secrets"]); assert.deepStrictEqual(r.unmatched, ["Tag 3"]); // "Frühe Zeit" is inside the history section now
  assert.deepStrictEqual(doc.content.map((n) => n.type), ["paragraph", "toggle", "toggle", "heading", "paragraph"]);
  const h = doc.content[1]; assert.strictEqual(h.attrs.role, "history"); assert.strictEqual(h.attrs.level, 2); assert.strictEqual(h.attrs.open, true);
  assert.deepStrictEqual(h.content.map((n) => n.type), ["paragraph", "paragraph", "heading", "paragraph"]); assert.strictEqual(h.content[0].content[0].text, "Geschichte");
  assert.strictEqual(doc.content[3].content[0].text, "Tag 3"); // the unmatched heading and its text stay where they were
});
t("convertHeadings does not touch a page without matching headings; a heading without text becomes an empty paragraph head", () => { const doc = { content: [H(1, "Tag 3"), P("x")] }; const before = JSON.stringify(doc); assert.strictEqual(convertHeadings(doc).found.length, 0); assert.strictEqual(JSON.stringify(doc), before); });
t("hidden from players: explicit choice wins, otherwise the role decides", () => {
  const sec = (role, hidden) => ({ type: "toggle", attrs: { role, hidden }, content: [P(role), P("x")] });
  assert.strictEqual(isHidden(sec("secrets", null)), true); assert.strictEqual(isHidden(sec("secrets", false)), false); assert.strictEqual(isHidden(sec("history", null)), false); assert.strictEqual(isHidden(sec("history", true)), true);
  assert.strictEqual(isHidden({ type: "toggle", attrs: { role: null } }), false);
});
t("extractSections reports hidden; playerSafe drops hidden sections and keeps the rest untouched", () => {
  const doc = { type: "doc", content: [P("Intro"), { type: "toggle", attrs: { role: "history", hidden: true }, content: [P("History"), P("x")] }, { type: "toggle", attrs: { role: "secrets" }, content: [P("Secrets"), P("y")] }, { type: "toggle", attrs: { role: "dialog", hidden: false }, content: [P("Dialog"), P("z")] }, { type: "toggle", attrs: {}, content: [P("Plain"), P("p")] }] };
  assert.deepStrictEqual(extractSections(doc).map((x) => [x.role, x.hidden]), [["history", true], ["secrets", true], ["dialog", false]]);
  const safe = playerSafe(doc); assert.deepStrictEqual(safe.content.map((n) => n.type + ":" + (n.attrs && n.attrs.role)), ["paragraph:undefined", "toggle:dialog", "toggle:undefined"]); assert.strictEqual(doc.content.length, 5, "the original is not changed");
  const custom = mergeRoles([{ id: "clues", name: "Clues", gm: true }]); assert.strictEqual(isHidden({ attrs: { role: "clues" } }, custom), true);
});
t("the importer gives toggles (and, when asked, headings) their role", () => {
  const { NotionImporter } = require("../src/importer/notion");
  const mk = () => [{ id: "a", kind: "page", doc: { type: "doc", content: [tog("Visuell"), H(2, "Geschichte"), P("h")] } }, { id: "d", kind: "database" }, { id: "b", kind: "row", doc: { type: "doc", content: [tog("Tag 3")] } }];
  const run = (opts) => { const self = { sectionOpts: opts, ws: { settings: () => ({}) }, pages: mk(), report: { sections: { pages: 0, toggles: 0, headings: 0, byRole: {} } } }; NotionImporter.prototype.detectSections.call(self); return { self, r: self.report.sections }; };
  let { r, self } = run({ toggles: true, headings: false }); assert.deepStrictEqual([r.pages, r.toggles, r.headings], [1, 1, 0]); assert.strictEqual(self.pages[0].doc.content[0].attrs.role, "appearance"); assert.strictEqual(self.pages[0].doc.content[1].type, "heading");
  ({ r, self } = run({ toggles: true, headings: true })); assert.deepStrictEqual([r.toggles, r.headings], [1, 1]); assert.strictEqual(self.pages[0].doc.content[1].type, "toggle");
  ({ r } = run({ toggles: false, headings: false })); assert.strictEqual(r.pages, 0);
});
console.log(n + " passed");
