/**
 * A small made-up campaign for the screenshots in docs/ (and for trying Kodex out): "The Cassiopeia Drift", a sci-fi D&D setting.
 * Nothing here comes from a real campaign. Used by scripts/screenshots.js:  require("./demo-workspace").seed(workspaceFolder)
 */
const crypto = require("crypto");
const { Workspace } = require("../src/store");

const id = () => crypto.randomUUID();
const text = (t, marks) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const P = (t) => (t ? { type: "paragraph", content: [text(t)] } : { type: "paragraph" });
const H = (t, level = 2) => ({ type: "heading", attrs: { level }, content: [text(t)] });
const bullets = (items) => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [P(t)] })) });
const section = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, level: 0, role }, content: [P(title), ...body] });
const mention = (page) => ({ type: "pageMention", attrs: { id: page.id, label: page.title } });
const para = (...parts) => ({ type: "paragraph", content: parts.map((p) => (typeof p === "string" ? text(p) : p)) });

function seed(dir) {
  const ws = new Workspace(dir); ws.saveSettings({ ...ws.settings(), name: "The Cassiopeia Drift" });
  const pages = {};
  const mk = (key, pg) => {
    const p = { id: id(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now(), ...pg, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    p.doc = p.doc || { type: "doc", content: [P("")] }; ws.savePage(p); pages[key] = p; return p;
  };

  // ---- the world: system > planet > city > places
  const sys = mk("sys", { title: "Cassiopeia Drift", type: "system", icon: ":stars:", doc: { type: "doc", content: [P("A string of dying stars and the salvage towns that cling to them.")] } });
  const planet = mk("planet", { title: "Hearthfall", type: "planet", icon: ":planet:", placeParent: sys.id, doc: { type: "doc", content: [P("A cold ocean world. Everything that matters happens on the platforms above the waves.")] } });
  const city = mk("city", { title: "Hearth Station", type: "city", icon: ":building-fortress:", placeParent: planet.id, doc: { type: "doc", content: [P("The largest platform city of Hearthfall. Rust, neon and gossip in equal measure.")] } });
  const docks = mk("docks", { title: "The Docks", type: "location", icon: ":anchor:", placeParent: city.id, doc: { type: "doc", content: [P("Cranes, cargo drones and a smell of hot metal. The Silver Scalpel is moored here.")] } });
  const bar = mk("bar", { title: "The Brass Lamp", type: "location", icon: ":flame:", placeParent: city.id, doc: { type: "doc", content: [P("A bar with no windows, the best soup on the platform and three exits.")] } });
  mk("reach", { title: "Verdant Reach", type: "planet", icon: ":trees:", placeParent: sys.id, doc: { type: "doc", content: [P("A jungle moon the Iron Faith claims as holy ground.")] } });

  // ---- folks and factions
  const folk = mk("folk", { title: "Ironborn", type: "folk", icon: ":tools:", doc: { type: "doc", content: [P("Descendants of the first ship's engineers. Short-lived, stubborn, brilliant with machines.")] } });
  const faith = mk("faith", { title: "The Iron Faith", type: "faction", icon: ":settings:", doc: { type: "doc", content: [
    section("summary", "Summary", P("A mechanic order that treats every working engine as a prayer answered.")),
    section("goals", "Goals", bullets(["Restore the Great Engine below Hearth Station", "Keep salvage out of corporate hands"])),
    section("secrets", "Secrets", P("The Great Engine was never broken – the Faith switched it off.")),
  ] } });

  // ---- an NPC with sections
  const mara = mk("mara", { title: "Captain Mara Voss", type: "npc", icon: ":user-star:", tags: [], props: [], relations: [], doc: { type: "doc", content: [
    section("appearance", "Appearance", P("Tall, weathered, a prosthetic left hand that clicks when she is nervous. Her coat is older than the party.")),
    section("personality", "Personality", bullets(["Dry humour, never raises her voice", "Pays every debt – and remembers every one owed to her", "Hates being called ‘Captain’ by strangers"])),
    section("dialog", "Dialog",
      para("“You want passage? Then you want a captain who doesn’t ask questions. Lucky you – I’m out of questions.”")),
    section("history", "History", para("Flew supply runs for the Iron Faith until the day she saw what was in the cargo. Now she flies for whoever pays – and sometimes for free. See ", mention(faith), ".")),
    section("secrets", "Secrets", P("Her ship, the Silver Scalpel, carries the Great Engine’s missing control crystal.")),
    section("hooks", "Hooks", bullets(["A debt she wants settled before the next jump", "She needs a crew member who can read old Ironborn code"])),
  ] } });
  const orlo = mk("orlo", { title: "Orlo the Fixer", type: "npc", icon: ":tool:", doc: { type: "doc", content: [section("appearance", "Appearance", P("Small, quick, tool belt full of things that are not tools."))] } });
  mk("grey", { title: "The Grey Man", type: "npc", icon: ":spy:", doc: { type: "doc", content: [P("Nobody remembers hiring him. Everybody is a little afraid to ask.")] } });
  mk("scalpel", { title: "The Silver Scalpel", type: "item", icon: ":rocket:", doc: { type: "doc", content: [P("A battered courier ship with an engine that is much too good for it.")] } });

  // ---- a session page that links things together
  mk("s14", { title: "Session 14 – The Toll Bridge", type: "page", icon: ":dice:", doc: { type: "doc", content: [
    H("Session 14 – The Toll Bridge"),
    para("The party reaches ", mention(city), " and meets ", mention(mara), " at ", mention(bar), "."),
    bullets(["Open with the storm warning", "Mara offers passage – at a price", "The Grey Man watches from the bar"]),
  ] } });

  // ---- timelines
  const tl = ws.timelineData().timelines; const hist = tl.find((t) => t.kind === "history"); const camp = tl.find((t) => t.kind === "campaign");
  const ev = (timeline, title, at, extra = {}) => ws.addEvent({ timeline: timeline.id, title, at, text: extra.text || "", ...extra });
  ev(hist, "The first ship leaves the old homeworld", -420); ev(hist, "The Great Engine is lit", -300, { text: "The platform city of Hearth Station is built around it." });
  ev(hist, "The Engine goes dark", -12, { text: "Officially an accident." }); ev(hist, "The Iron Faith is founded", -250); ev(camp, "Session 12 – Arrival at Hearth Station", 12); ev(camp, "Session 13 – The Brass Lamp", 13); ev(camp, "Session 14 – The Toll Bridge", 14);

  // ---- names, ideas, DC checks
  const folkId = folk.id; ws.addNames(["Brannoch", "Tessaly", "Corvin", "Marek", "Iska", "Torvald"], folkId);
  ws.addIdea({ text: "What if the Grey Man is the Great Engine’s last operator?", group: "NPC, Lore" }); ws.addIdea({ text: "A storm that turns every compass towards the Docks", group: "Encounter, Weather" });
  ws.addIdea({ text: "Mara’s hand clicks faster when she lies", pageId: mara.id, group: "NPC" }); ws.addIdea({ text: "Sell the party a star chart that is slightly wrong", group: "Item, Encounter" }); ws.addIdea({ text: "Bar fight at the Brass Lamp – playlist: only slow jazz", group: "Music, Encounter" });
  ws.addIdea({ text: "The Iron Faith hides the broken Great Engine from its own priests", group: "Lore, Faction" }); ws.addIdea({ text: "Concept art: the station dragon in the rain", group: "Art" });
  ws.saveDcCheck({ name: "Spot the loose floor plate", checkType: "perception", table: [{ dc: 10, text: "You notice that one plate sounds hollow." }, { dc: 15, text: "A thin wire runs under it – a tripwire." }, { dc: 20, text: "You see the whole trap, and who set it." }] });
  ws.saveDcCheck({ name: "Read the old Ironborn console", checkType: "investigation", table: [{ dc: 12, text: "The console is a maintenance log." }, { dc: 18, text: "Someone wiped the last entry on purpose." }] });

  // ---- to-dos
  const ops = [];
  const put = (coll, value) => ops.push({ op: "put", coll, value });
  const sess = { id: "s_next", date: new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10), title: "Session 15" };
  put("sessions", sess);
  put("lists", { id: "l_prep", name: "Session 15 prep", icon: ":dice:", color: "purple", templateId: null, due: { mode: "session", session: sess.id }, groups: [
    { id: "g_music", name: "Music & sound", kind: "music", order: 0 }, { id: "g_maps", name: "Maps", kind: "maps", order: 1 }, { id: "g_npc", name: "NPCs to prepare", kind: "lore", order: 2 }, { id: "g_fight", name: "Fights", kind: "fight", order: 3 } ] });
  put("lists", { id: "l_mini", name: "Paint the big miniature", icon: ":palette:", color: "orange", templateId: null, due: { mode: "none" }, groups: [{ id: "g_dragon", name: "The station dragon", kind: "art", order: 0 }] });
  put("lists", { id: "l_notes", name: "Session notes", icon: ":pencil:", color: "blue", templateId: null, due: { mode: "none" }, groups: [{ id: "g_rem", name: "Remember for later", kind: "notes", order: 0 }] });
  const it = (o) => put("items", { type: "task", ...o });
  it({ id: "i1", list: "l_prep", group: "g_music", text: "Find a calm track for the Brass Lamp scene", prio: 1 });
  it({ id: "i2", list: "l_prep", group: "g_music", text: "Storm ambience, 10 minutes", effort: "s" });
  it({ id: "i3", list: "l_prep", group: "g_maps", text: "Draw the Docks – three exits, one cargo crane", prio: 2, now: true });
  it({ id: "i4", list: "l_prep", group: "g_npc", text: "Give Orlo a secret", prio: 1 });
  it({ id: "i5", list: "l_prep", group: "g_npc", text: "Decide what the Grey Man wants?", type: "decision" });
  it({ id: "i6", list: "l_prep", group: "g_fight", text: "Dock drones: 4 × scrapper, 1 × foreman" });
  it({ id: "i7", list: "l_prep", group: "g_fight", text: "Balance the toll bridge ambush", done: true });
  it({ id: "i8", list: "l_mini", group: "g_dragon", text: "Base-coat the station dragon", prio: 1, also: [{ list: "l_prep", group: "g_maps" }] });
  it({ id: "i9", list: "l_mini", group: "g_dragon", text: "Highlight the scales" }); it({ id: "i10", list: "l_mini", group: "g_dragon", text: "Basing: rust and puddles", prio: -1 });
  it({ id: "i11", list: "l_notes", group: "g_rem", text: "The duke owes the party a favour" }); it({ id: "i12", list: "l_notes", group: "g_rem", text: "Mara’s hand clicks when she lies" }); it({ id: "i13", list: "l_notes", group: "g_rem", text: "The Grey Man knows the party’s ship name", prio: 2 });
  it({ id: "i14", list: "inbox", text: "Order dice for the new player" }); it({ id: "i15", list: "inbox", text: "Ask the group about the next date" });
  ws.todoOps(ops);

  return { ws, pages };
}

module.exports = { seed };
