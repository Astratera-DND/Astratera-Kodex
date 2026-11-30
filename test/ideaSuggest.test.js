/** Idea suggestions: session tag, tag -> page type, matching pages by name, tag suggestions. */
const S = require("../src/ideaSuggest");
let failed = 0; const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + JSON.stringify(a) + " != " + JSON.stringify(b))); if (!ok) failed++; };
const sessions = [{ id: "a", date: "2026-10-01", title: "Session 14" }, { id: "b", date: "2026-11-20", title: "Session 15" }, { id: "c", date: "2026-12-04", title: "Session 16" }];
eq("session tag: today's session wins", S.sessionTag(sessions, "2026-11-20"), "Session 15");
eq("session tag: otherwise the next one", S.sessionTag(sessions, "2026-11-14"), "Session 15");
eq("session tag: after the last one the latest", S.sessionTag(sessions, "2027-01-01"), "Session 16");
eq("session tag: no sessions", S.sessionTag([], "2026-11-14"), "");
const types = { page: { label: "Page" }, npc: { label: "NPC" }, monster: { label: "Monster" }, location: { label: "Location" }, folk: { label: "Folk" }, database: { label: "Database" } };
eq("tag Monster -> monster", S.typeOfTag("Monster", types), "monster");
eq("tag monsters (plural, lower case) -> monster", S.typeOfTag("monsters", types), "monster");
eq("tag NPC -> npc", S.typeOfTag("#NPC", types), "npc");
eq("tag Page is not a type to link", S.typeOfTag("page", types), null);
eq("a plain tag is no type", S.typeOfTag("encounter", types), null);
const pages = [
  { id: "1", title: "Dire Wolf", type: "monster" }, { id: "2", title: "Wolf", type: "monster" }, { id: "3", title: "Ironborn Drone", type: "monster" },
  { id: "4", title: "Wolfgang", type: "npc" }, { id: "5", title: "Void Leech", type: "monster" },
];
eq("exact name, longest first", S.matchPages(pages, "A dire wolf stalks the cargo bay", "monster").map((p) => p.id), ["1", "2"]);
eq("only the chosen type", S.matchPages(pages, "Wolfgang meets the wolf", "monster").map((p) => p.id), ["2", "1"]);
eq("irregular plurals (wolves) are not guessed", S.matchPages(pages, "the wolves are back", "monster").map((p) => p.id), []);
eq("a word of a longer name is found (weaker)", S.matchPages(pages, "the drone hums", "monster").map((p) => p.id), ["3"]);
eq("nothing mentioned, nothing suggested", S.matchPages(pages, "a quiet evening", "monster"), []);
eq("umlauts and case do not matter", S.matchPages([{ id: "x", title: "Käferschwarm", type: "monster" }], "ein KÄFERSCHWARM greift an", "monster").map((p) => p.id), ["x"]);
eq("tag suggestions: this session", S.tagSuggestions({ kind: "session", sessionTag: "Session 15" }), ["Session 15"]);
eq("tag suggestions: attached page type", S.tagSuggestions({ kind: "idea", pageType: "monster", typeLabel: "Monster" }), ["Monster"]);
eq("tag suggestions: plain page gives none", S.tagSuggestions({ pageType: "page", typeLabel: "Page" }), []);
if (failed) { console.log(failed + " failed"); process.exit(1); } console.log("ok");
