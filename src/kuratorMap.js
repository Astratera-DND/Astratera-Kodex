/**
 * The mapping between Kodex pages and Kurator's targets (see KURATOR-KODEX-INTERFACE §4.3 / §6). A target is one addressable unit:
 *   summary · profile.<race|age|appearance|history> · statblock · note:<role> · topic:<role> · beat:<role> · description · presence · image
 * (Kurator adds "@<checkpoint id>" to description / presence; Kodex strips it.)
 * Used by the export (`targets` per entity, so both tools merge against exactly the same text) and by the import of a Kurator package.
 */
const crypto = require("crypto");
const QT = require("./quotes");
const sha1 = (s) => crypto.createHash("sha1").update(String(s == null ? "" : s)).digest("hex");
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((q) => [q, x[q]])) : x));
const baseKey = (key) => String(key).split("@")[0];

/** Kodex section role -> Kurator target key for an entity of this kind ("npc" | "location"); null = no text target (stats: statblock, members / places: presence). */
function keyOfRole(kind, role) {
  if (role === "summary") return "summary";
  if (role === "appearance" || role === "history") return "profile." + role;
  if (role === "age") return kind === "npc" ? "profile.age" : "note:age";
  if (role === "stats") return kind === "npc" ? null : "note:stats";
  if (kind === "npc") return role === "dialog" ? "topic:dialog" : "note:" + role;
  if (role === "description" || role === "atmosphere") return "description";
  if (role === "rumours" || role === "hooks") return "beat:" + role;
  if (role === "members" || role === "places") return null;
  return "note:" + role;
}
/** Kurator target key -> Kodex section role (null when the target is not a section: statblock, presence, image, race, body). */
function roleOfKey(key) {
  const k = baseKey(key);
  if (k === "summary") return "summary";
  const m = /^(profile|note|topic|beat)[.:](.+)$/.exec(k);
  if (m) { if (m[1] === "profile") return m[2] === "race" ? null : m[2]; return m[2] === "body" ? null : m[2]; }
  if (k === "description") return "description";
  return null;
}
const LABELS = { summary: "Summary", description: "Description", statblock: "Stat block", presence: "Who is here", image: "Image", "profile.race": "Race", "profile.age": "Age", "profile.appearance": "Visual description", "profile.history": "History", "note:body": "Page text" };
function labelOf(key) { const k = baseKey(key); if (LABELS[k]) return LABELS[k]; const m = /^(note|topic|beat):(.+)$/.exec(k); if (!m) return k; const nm = m[2][0].toUpperCase() + m[2].slice(1); return (m[1] === "note" ? "Note" : m[1] === "topic" ? "Dialogue topic" : "Beat") + ": " + nm; }

const nonEmpty = (s) => String(s || "").trim().length > 0;
/** The targets of an exported entity: { key: { markdown | value, hash, combined?, readonly? } }. */
function targetsOf(entity) {
  const out = {}; const kind = entity.kind === "location" || entity.kind === "encounter" ? "location" : "npc"; // an encounter maps like a location: description, beats, notes
  const add = (key, markdown, extra = {}) => { if (!nonEmpty(markdown) && !extra.value) return; if (out[key]) { out[key].markdown += "\n\n" + markdown; out[key].hash = sha1(out[key].markdown); return; } out[key] = { markdown, hash: sha1(markdown), ...extra }; };
  if (nonEmpty(entity.summary)) out.summary = { markdown: entity.summary, hash: sha1(entity.summary) };
  const desc = []; let atmosphere = "";
  for (const s of entity.sections || []) {
    const key = keyOfRole(kind, s.role); if (!key) continue;
    if (key === "summary") { continue; } // the Summary section is the derived `summary` (plain text); text edits come back through it
    if (key === "description") { if (s.role === "atmosphere") atmosphere = s.markdown; else desc.push(s.markdown); continue; }
    if (key.startsWith("note:")) add(key, "**" + s.title + "**\n" + s.markdown); else add(key, s.markdown);
  }
  // toggle lists: a toggle without a role is a dialogue topic on an NPC and a section (beat) on a location – `t_<title>`, titled, found again on the way back
  // a Dialog section with a speaker (`dialog`, `assignee`) is always a dialogue topic – also on a location: the lines are said there by that NPC
  for (const t of entity.toggles || []) { const key = (kind === "location" && !t.dialog ? "beat:" : "topic:") + t.key; if (nonEmpty(t.markdown)) out[key] = { markdown: t.markdown, hash: sha1(t.markdown), title: t.title, toggle: true, ...(t.dialog ? { dialog: true, assignee: t.assignee || null, ...(t.placedIn ? { placedIn: t.placedIn } : {}) } : {}) }; }
  // embedded items: not entities – an NPC's dialogue topic / a location's section `i_<name>`, titled with the item's name
  for (const t of entity.embeddedItems || []) { const key = (kind === "location" ? "beat:" : "topic:") + t.key; if (nonEmpty(t.markdown)) out[key] = { markdown: t.markdown, hash: sha1(t.markdown), title: t.title, item: true, itemId: t.itemId, plain: !!t.plain }; }
  // loose spoken lines ("…") on an NPC page are dialog too – appended to the dialogue topic unless the Dialog section already has them
  if (kind === "npc" && entity.quotes && entity.quotes.length) {
    const have = QT.key(out["topic:dialog"] ? out["topic:dialog"].markdown : ""); const extra = entity.quotes.filter((q) => !have.includes(QT.key(q)));
    if (extra.length) { const list = extra.map((q) => "- " + q).join("\n"); const cur = out["topic:dialog"]; const md = cur ? cur.markdown + "\n" + list : list; out["topic:dialog"] = { markdown: md, hash: sha1(md) }; }
  }
  if (kind === "location") {
    const body = entity.body && entity.body.markdown;
    const parts = [...desc, body, nonEmpty(atmosphere) ? "**Atmosphere**\n" + atmosphere : ""].filter(nonEmpty);
    if (parts.length) out.description = { markdown: parts.join("\n\n"), hash: sha1(parts.join("\n\n")), ...(nonEmpty(body) || nonEmpty(atmosphere) ? { combined: true } : {}) };
  } else if (entity.body && nonEmpty(entity.body.markdown)) out["note:body"] = { markdown: entity.body.markdown, hash: sha1(entity.body.markdown) };
  if (kind === "npc" && entity.profile && nonEmpty(entity.profile.race)) out["profile.race"] = { markdown: entity.profile.race, hash: sha1(entity.profile.race), readonly: true };
  if (entity.statblock) out.statblock = { value: entity.statblock, hash: sha1(stable(entity.statblock)) };
  if (kind === "location") out.presence = { value: entity.presentHere || [], hash: sha1(stable(entity.presentHere || [])), readonly: true };
  return out;
}

module.exports = { sha1, stable, baseKey, keyOfRole, roleOfKey, labelOf, targetsOf };
