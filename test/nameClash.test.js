/** Name clashes: the sound-alike engine (your own examples first), pages, clusters, ignore list, speed. */
const NC = require("../src/nameClash");
let failed = 0; const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + JSON.stringify(a) + " != " + JSON.stringify(b))); if (!ok) failed++; };
const tier = (a, b) => { const r = NC.compare(a, b); return r ? r.tier : null; };
const flagged = (a, b) => { const t = tier(a, b); return t === "same" || t === "close"; };

// the user's own examples
eq("Mr. Virell = Virells Wake (an NPC and a place)", tier("Mr. Virell", "Virells Wake"), "same");
eq("Sivren / Siren: one letter apart", NC.compare("Sivren", "Siren").reason, "one letter apart");
eq("Sivren / Siren is close", tier("Sivren", "Siren"), "close");
eq("Dagon / Dagan close", tier("Dagon", "Dagan"), "close");
eq("Dagon / Degan close", tier("Dagon", "Degan"), "close");
eq("Dagan / Degan close", tier("Dagan", "Degan"), "close");
eq("Commander Thorne / Commander Vorn close", tier("Commander Thorne", "Commander Vorn"), "close");
eq("… and the reason mentions the same rank", /same rank/.test(NC.compare("Commander Thorne", "Commander Vorn").reason), true);
eq("Thorne / Vorn without titles still flagged", flagged("Thorne", "Vorn"), true);
eq("Captain Thorne / Commander Vorn still flagged (other rank)", flagged("Captain Thorne", "Commander Vorn"), true);
eq("same rank scores higher than another rank", NC.compare("Commander Thorne", "Commander Vorn").score > NC.compare("Captain Thorne", "Commander Vorn").score, true);

// spelling, sound, German reading
eq("identical names", NC.compare("Selene", "selene").reason, "identical");
eq("possessive and plural endings are ignored", tier("Virell's", "Virells"), "same");
eq("accents and case do not matter", tier("Éowyn", "Eowyn"), "same");
eq("Nyx / Nix sound the same", flagged("Nyx", "Nix"), true);
eq("Sylvara / Silvara", flagged("Sylvara", "Silvara"), true);
eq("v / w: Virell / Wirell", flagged("Virell", "Wirell"), true);
eq("Zara / Sara (s and z blur)", flagged("Zara", "Sara"), true);
eq("Garen / Maren share the ending", tier("Garen", "Maren") !== null, true);
eq("German reading: Wolfram / Volfram", flagged("Wolfram", "Volfram"), true);
eq("Marcus is not shortened to Marcu", /Marcus/.test(NC.compare("Marcus", "Marcus Voss").reason), true);

// titles, places, first names
eq("a title alone is no name", NC.compare("Mr.", "Mrs."), null);
eq("two people sharing a first name are only 'similar'", tier("Mara Voss", "Mara Kell"), "similar");
eq("Iron Hold / Iron Gate are only 'similar'", tier("Iron Hold", "Iron Gate"), "similar");
eq("a generic place word alone does not clash", NC.compare("Rust Gate", "Stone Gate"), null);
eq("Harbor Station / Mercy Station do not clash", NC.compare("Harbor Station", "Mercy Station"), null);

// names that must NOT be flagged
for (const [a, b] of [["Thorne", "Mirelle"], ["Dagon", "Selene"], ["Virell", "Orlandu"], ["Commander Thorne", "Captain Hale"], ["Sivren", "Marek"], ["Kestrel", "Bramwell"], ["Aurelia", "Tobias"], ["Wolfgang", "Wolf"], ["Rust Gate", "Ironhold"], ["Zephyra", "Korrin"]])
  eq(`far apart: ${a} / ${b}`, NC.compare(a, b), null);

// pages: scan, ancestors, ignore, clusters
const pages = [
  { id: "n1", title: "Mr. Virell", type: "npc" }, { id: "l1", title: "Virells Wake", type: "city" },
  { id: "n2", title: "Sivren", type: "npc" }, { id: "n3", title: "Siren", type: "monster" },
  { id: "n4", title: "Dagon", type: "npc" }, { id: "n5", title: "Dagan", type: "npc" }, { id: "n6", title: "Degan", type: "faction" },
  { id: "n7", title: "Commander Thorne", type: "npc" }, { id: "n8", title: "Commander Vorn", type: "npc" },
  { id: "x1", title: "Orlandu", type: "npc" }, { id: "i1", title: "Virell Blade", type: "item" }, { id: "d1", title: "Virell", type: "npc", deleted: true },
  { id: "p1", title: "Rust Gate", type: "city" }, { id: "p2", title: "Rust Gate Lower Ring", type: "district", placeParent: "p1" }, { id: "u", title: "Untitled", type: "npc" },
];
const pairs = NC.scan(pages, { min: "close" });
const names = (p) => [p.a.title, p.b.title].sort().join(" / ");
eq("scan finds the user's pairs", pairs.map(names).sort(), ["Commander Thorne / Commander Vorn", "Dagan / Dagon", "Dagan / Degan", "Dagon / Degan", "Mr. Virell / Virells Wake", "Siren / Sivren"]);
eq("scan: the worst pair (same name) comes first", names(pairs[0]), "Mr. Virell / Virells Wake");
eq("scan: items and deleted pages are not compared", pairs.some((p) => [p.a.id, p.b.id].some((i) => i === "i1" || i === "d1")), false);
eq("scan: a district keeps the name of its city", pairs.some((p) => [p.a.id, p.b.id].includes("p2")), false);
eq("scan: ignored pairs are left out", NC.scan(pages, { min: "close", ignore: [NC.pairKey("l1", "n1")] }).length, pairs.length - 1);
eq("pairKey does not depend on the order", NC.pairKey("a", "b"), NC.pairKey("b", "a"));
const cl = NC.clusters(pairs);
eq("clusters: Dagon, Dagan and Degan are one group", cl.some((c) => c.members.map((m) => m.title).join(",") === "Dagan,Dagon,Degan"), true);
eq("clusters: five groups", cl.length, 4);
eq("clusters: the same-name group is first", cl[0].worst, "same");

// while typing
const sim = NC.similarTo("Virel", pages, { selfId: "new" });
eq("typing 'Virel' warns about Mr. Virell and Virells Wake", sim.map((x) => x.id).sort(), ["l1", "n1"]);
eq("typing excludes the page itself", NC.similarTo("Dagon", pages, { selfId: "n4", min: "close" }).map((x) => x.id).sort(), ["n5", "n6"]);
eq("typing honours the 'this is fine' list", NC.similarTo("Dagon", pages, { selfId: "n4", min: "close", ignore: [NC.pairKey("n4", "n5")] }).map((x) => x.id), ["n6"]);
eq("typing a short fragment says nothing", NC.similarTo("Vi", pages, {}), []);
eq("extra names (the NPC name list) are compared too", NC.similarTo("Thorn", [], { extra: [{ title: "Thorne" }] }).map((x) => x.title), ["Thorne"]);


// weighting: names whose pages share a location come first
const world = [
  { id: "U", title: "Cosmos", type: "universe" }, { id: "S", title: "Vael", type: "system", placeParent: "U" }, { id: "P", title: "Kharos", type: "planet", placeParent: "S" },
  { id: "R1", title: "Ashen Reach", type: "region", placeParent: "P" }, { id: "R2", title: "Salt Coast", type: "region", placeParent: "P" },
  { id: "C1", title: "Rust Gate", type: "city", placeParent: "R1" }, { id: "D1", title: "Lower Ring", type: "district", placeParent: "C1" }, { id: "D2", title: "Upper Ring", type: "district", placeParent: "C1" }, { id: "C2", title: "Far Port", type: "city", placeParent: "R2" },
  { id: "a1", title: "Dagon", type: "npc", places: ["D1"] }, { id: "a2", title: "Dagan", type: "npc", places: ["D1"] },
  { id: "b1", title: "Mira", type: "npc", places: ["C2"] }, { id: "b2", title: "Mira", type: "npc", places: ["C1"] },
  { id: "c1", title: "Sivren", type: "npc", places: ["D2"] }, { id: "c2", title: "Siren", type: "monster", places: ["D1"] },
  { id: "d1", title: "Thorne", type: "npc", places: ["C1"] }, { id: "d2", title: "Vorn", type: "npc", places: ["C2"] },
  { id: "e1", title: "Orlan", type: "npc" }, { id: "e2", title: "Orlen", type: "npc", places: ["C2"] },
];
const wp = NC.scan(world, { min: "similar" }); const wk = (a, b) => wp.find((p) => [p.a.id, p.b.id].sort().join() === [a, b].sort().join());
eq("same place (two people in the Lower Ring)", wk("a1", "a2").near.level, "place");
eq("same area (two districts of Rust Gate)", wk("c1", "c2").near.level, "area");
eq("same region only (Rust Gate / Far Port are in different regions): same planet", wk("b1", "b2").near.level, "planet");
eq("the label names the place", wk("a1", "a2").near.label, "same place: Lower Ring");
eq("no Location, no weight", wk("e1", "e2").near, null);
eq("an NPC whose Location is a city is 'in the same place' as that city's page", NC.scan([{ id: "x", title: "Virell", type: "npc", places: ["y"] }, { id: "y", title: "Virells Wake", type: "city", placeParent: "R1" }, ...world.slice(0, 6)], { min: "close" }).find((p) => p.a.id === "x" || p.b.id === "x").near.level, "place");
eq("…and in a district of that city: still the same place (inside it)", NC.scan([{ id: "x", title: "Virell", type: "npc", places: ["yd"] }, { id: "yd", title: "Back Alley", type: "district", placeParent: "y" }, { id: "y", title: "Virells Wake", type: "city", placeParent: "R1" }, ...world.slice(0, 6)], { min: "close" }).find((p) => p.a.id === "x" || p.b.id === "x").near.level, "place");
eq("a close pair in the same place ranks above an identical name on another planet part", wp.indexOf(wk("a1", "a2")) < wp.indexOf(wk("b1", "b2")), true);
eq("a pair in the same area ranks above the same kind of pair far apart", wp.indexOf(wk("c1", "c2")) < wp.indexOf(wk("d1", "d2")), true);
eq("sort by sound only restores the old order (same name first)", NC.scan(world, { min: "similar", sort: "sound" })[0].tier, "same");
eq("priority is the score plus the weight", wk("a1", "a2").priority, Math.round((wk("a1", "a2").score + 0.3) * 100) / 100);
const wc = NC.clusters(wp); eq("clusters: the first group is the one with the highest priority", wc[0].priority, Math.max(...wc.map((c) => c.priority)));
eq("typing: hits in the same place come first", NC.similarTo("Dagen", world.filter((p) => p.id !== "x"), { selfId: "a1", min: "similar" }).map((h) => h.id)[0], "a2");
const typed = [...world, { id: "n", title: "Dagen", type: "npc", places: ["D1"] }];
eq("typing: the page being typed counts its own location", NC.similarTo("Dagen", typed, { selfId: "n", min: "close" }).map((h) => h.near && h.near.level).join(), "place,place");

// speed: 1500 pages
const syl = ["ka", "re", "lo", "mi", "tha", "vor", "sil", "dra", "nel", "ur", "fen", "wyn", "bas", "cor", "del", "gar"]; let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const big = Array.from({ length: 1500 }, (_, i) => ({ id: "g" + i, title: syl[Math.floor(rnd() * 16)] + syl[Math.floor(rnd() * 16)] + (rnd() < 0.6 ? syl[Math.floor(rnd() * 16)] : ""), type: "npc" }));
const t0 = Date.now(); const bigPairs = NC.scan(big, { min: "close" }); const ms = Date.now() - t0;
eq("scan of 1500 pages takes under 8 s (" + ms + " ms, " + bigPairs.length + " pairs)", ms < 8000, true);
console.log(failed ? `\n${failed} FAILED` : "\nall ok"); process.exit(failed ? 1 : 0);
