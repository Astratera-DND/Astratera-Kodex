/** Creating encounter pages: a travel encounter (sections from the template), a battle (battle block) and an encounter collection (builder block). */
import { cx, api } from "../cx.js";
import { sectionsDoc, battleDoc, setDoc } from "../../src/encounters.js";

const base = (type, title, icon, doc, extra) => ({ id: crypto.randomUUID(), title, kind: "page", parentId: null, type, tags: [], props: [], relations: [], icon, cover: null, order: Date.now(), doc, ...extra });
async function make(pg) { cx.upsertMeta(await api.createPage(pg)); return pg.id; }

/** A travel encounter; the sections come from the template of the type (Settings › Sections can change it). */
export function createEncounter(title, extra = {}) {
  const roles = cx.roles(); const list = cx.template("encounter").map((id) => ({ role: id, title: cx.sectionTitle(roles.find((r) => r.id === id) || { id, name: id }) }));
  return make(base("encounter", title || "New encounter", "🧭", sectionsDoc(list), extra));
}
/** A battle: the battle block first, then the sections of the battle template (tactics …). */
export function createBattle(title, extra = {}) {
  const roles = cx.roles(); const list = cx.template("battle").map((id) => ({ role: id, title: cx.sectionTitle(roles.find((r) => r.id === id) || { id, name: id }) }));
  const doc = battleDoc(); doc.content.splice(1, 0, ...sectionsDoc(list).content.filter((n) => n.type === "toggle"));
  return make(base("battle", title || "New battle", "⚔", doc, extra));
}
/** A collection: the builder block, then a free paragraph for notes (route, session …). */
export function createCollection(title, extra = {}) { return make(base("collection", title || "New collection", "🎲", setDoc(), extra)); }
