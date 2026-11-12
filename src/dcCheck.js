/**
 * DC checks – the same model as Kurator (campaign.json › dcChecks), so they transfer one to one.
 *
 *   { id: "dcc_…", name, checkType, mode: "scale" | "passfail" | null, stackTiers, allowBoth,
 *     table:      [{ id, dc, text }]                                   // SCALE: what is revealed at which DC
 *     conditions: [{ id, trigger: success|failure|nat1|nat20, dc, occurrence, text }]   // PASS/FAIL: outcomes ("2nd failure" …)
 *     createdAt, updatedAt }
 *
 * A check is a workspace-level object, not part of one page: any page can show it (an inline chip in the text, usually in a "DC Checks" section).
 * Kurator's `rollLog` (what was rolled at the table) and `conditionId` are play state and never exist here.
 * Texts are Kodex Markdown; in the package they are `markdown` fields and Kurator converts them to / from its own markup.
 * Pure (no DOM, no fs), CommonJS like the other shared modules.
 */

const SKILLS = [["athletics", "Athletics"], ["acrobatics", "Acrobatics"], ["sleightOfHand", "Sleight of Hand"], ["stealth", "Stealth"], ["arcana", "Arcana"], ["history", "History"], ["investigation", "Investigation"], ["nature", "Nature"], ["religion", "Religion"], ["animalHandling", "Animal Handling"], ["insight", "Insight"], ["medicine", "Medicine"], ["perception", "Perception"], ["survival", "Survival"], ["deception", "Deception"], ["intimidation", "Intimidation"], ["performance", "Performance"], ["persuasion", "Persuasion"]];
const ABILITIES = [["strength", "Strength"], ["dexterity", "Dexterity"], ["constitution", "Constitution"], ["intelligence", "Intelligence"], ["wisdom", "Wisdom"], ["charisma", "Charisma"]];
const CHECK_TYPES = [...SKILLS.map(([key, label]) => ({ key, label, ability: false })), ...ABILITIES.map(([key, label]) => ({ key, label, ability: true }))];
const TYPE_BY_KEY = Object.fromEntries(CHECK_TYPES.map((t) => [t.key, t]));
const TRIGGERS = ["success", "failure", "nat1", "nat20"];
const TRIGGER_LABELS = { success: "Success", failure: "Failure", nat1: "Natural 1", nat20: "Natural 20" };

const typeLabel = (key) => (TYPE_BY_KEY[key] ? TYPE_BY_KEY[key].label : "Check");
/** Skills default to a scale, the six abilities (saves) to pass / fail – like Kurator. */
const defaultMode = (type) => (TYPE_BY_KEY[type] && TYPE_BY_KEY[type].ability ? "passfail" : "scale");

const newId = (prefix = "dcc") => prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const num = (v, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : d; };
const str = (v) => (v == null ? "" : String(v));

/** Repair anything into a valid check (never throws). Rows are sorted: table by DC, conditions by trigger, DC and occurrence. */
function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const checkType = TYPE_BY_KEY[r.checkType] ? r.checkType : "perception";
  const table = (Array.isArray(r.table) ? r.table : []).filter((x) => x && typeof x === "object").map((x) => ({ id: str(x.id) || newId("dcr"), dc: Math.max(0, Math.min(40, num(x.dc, 10))), text: str(x.text != null ? x.text : x.markdown) })).sort((a, b) => a.dc - b.dc);
  const conds = (Array.isArray(r.conditions) ? r.conditions : []).filter((x) => x && typeof x === "object" && TRIGGERS.includes(x.trigger)).map((x) => ({ id: str(x.id) || newId("dcond"), trigger: x.trigger, dc: Math.max(0, Math.min(40, num(x.dc, 10))), occurrence: Math.max(1, Math.min(20, num(x.occurrence, 1))), text: str(x.text != null ? x.text : x.markdown) }));
  // success / failure share ONE dc for the whole check (Kurator forces it)
  const shared = (conds.find((c) => c.trigger === "success" || c.trigger === "failure") || { dc: 10 }).dc; for (const c of conds) if (c.trigger === "success" || c.trigger === "failure") c.dc = shared;
  conds.sort((a, b) => TRIGGERS.indexOf(a.trigger) - TRIGGERS.indexOf(b.trigger) || a.occurrence - b.occurrence);
  const mode = r.mode === "scale" || r.mode === "passfail" ? r.mode : null;
  return { id: /^[A-Za-z0-9_]+$/.test(str(r.id)) ? str(r.id) : newId(), name: str(r.name).trim().slice(0, 120), checkType, mode, stackTiers: r.stackTiers !== false, allowBoth: !!r.allowBoth, table, conditions: conds, createdAt: str(r.createdAt) || new Date().toISOString(), updatedAt: str(r.updatedAt) || str(r.createdAt) || new Date().toISOString(),
    ...(r.external && typeof r.external === "object" && r.external.kurator && r.external.kurator.id ? { external: { kurator: { id: str(r.external.kurator.id) } } } : {}) };
}

/** A new check: a perception scale with two rows, or a pass / fail check for the abilities. */
function blank(checkType = "perception") {
  const mode = defaultMode(checkType);
  return normalize({ checkType, mode, name: "", table: mode === "scale" ? [{ dc: 10, text: "" }, { dc: 15, text: "" }] : [], conditions: mode === "passfail" ? [{ trigger: "success", dc: 12, occurrence: 1, text: "" }, { trigger: "failure", dc: 12, occurrence: 1, text: "" }] : [] });
}

/** The effective mode: the stored one, else worked out from the content (pass / fail when there are only conditions), else the default of the type. */
function modeOf(c) { if (c.mode) return c.mode; if (c.conditions.length && !c.table.length) return "passfail"; if (c.table.length) return "scale"; return defaultMode(c.checkType); }
/** The shared pass / fail DC (null when there is no success / failure outcome). A scale check has no DC of its own: its lowest row counts as the success threshold. */
function passDc(c) { const x = c.conditions.find((k) => k.trigger === "success" || k.trigger === "failure"); if (x) return x.dc; return c.table.length ? c.table[0].dc : null; }
/** What the button shows: the name, else the check type. */
const labelOf = (c) => c.name || typeLabel(c.checkType);

/**
 * What a log of rolls reveals (the same rules as Kurator's Play view – used for the preview in Kodex, never stored).
 *  scale:    rows with dc <= the last roll, lowest first; with stackTiers off only the highest. Below the lowest row: nothing.
 *  passfail: success when the last roll >= DC, else failure; for that group (and for nat 1 / nat 20 when the last roll is one) the condition with the
 *            highest `occurrence` that has been reached is shown – counted over the whole log (a natural 20 also counts as a success, a 1 as a failure).
 *  allowBoth shows both parts. Returns { mode, roll, outcome, dc, revealed: [{ kind, dc?, trigger?, occurrence?, count?, text }] }.
 */
function resolve(check, rolls) {
  const c = normalize(check); const log = (Array.isArray(rolls) ? rolls : []).map((x) => num(x, NaN)).filter(Number.isFinite); const roll = log.length ? log[log.length - 1] : null;
  const mode = modeOf(c); const out = { mode, roll, outcome: null, dc: passDc(c), revealed: [] };
  if (roll == null) return out;
  const scale = () => {
    const hit = c.table.filter((r) => r.dc <= roll); if (!hit.length) return;
    out.outcome = out.outcome || "revealed"; for (const r of c.stackTiers ? hit : hit.slice(-1)) out.revealed.push({ kind: "scale", dc: r.dc, text: r.text });
  };
  const passfail = () => {
    const dc = passDc(c); if (dc == null) return; const ok = roll >= dc; out.outcome = ok ? "success" : "failure";
    const count = { success: log.filter((x) => x >= dc).length, failure: log.filter((x) => x < dc).length, nat1: log.filter((x) => x === 1).length, nat20: log.filter((x) => x === 20).length };
    const pick = (trigger) => { const list = c.conditions.filter((k) => k.trigger === trigger && k.occurrence <= count[trigger]); return list.length ? list.reduce((a, b) => (b.occurrence >= a.occurrence ? b : a)) : null; };
    const groups = [ok ? "success" : "failure"]; if (roll === 1) groups.push("nat1"); if (roll === 20) groups.push("nat20");
    for (const g of groups) { const k = pick(g); if (k) out.revealed.push({ kind: "condition", trigger: g, occurrence: k.occurrence, count: count[g], text: k.text }); }
  };
  if (mode === "scale") { scale(); if (c.allowBoth && c.conditions.length) passfail(); } else { passfail(); if (c.allowBoth && c.table.length) scale(); }
  return out;
}

// ------------------------------------------------------------------------------------------------- package (astratera-kodex-export › dcChecks[])
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((q) => [q, x[q]])) : x));
/** SHA-1 of a string (UTF-8) in plain JS, so this module also runs in the browser bundle. */
function sha1(msg) {
  const bytes = []; for (const ch of unescape(encodeURIComponent(String(msg)))) bytes.push(ch.charCodeAt(0));
  const l = bytes.length; bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor((l * 8) / 0x100000000), lo = (l * 8) >>> 0; for (const v of [hi, lo]) for (let i = 3; i >= 0; i--) bytes.push((v >>> (i * 8)) & 255);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0; const rol = (x, n) => (x << n) | (x >>> (32 - n));
  for (let o = 0; o < bytes.length; o += 64) {
    const w = []; for (let i = 0; i < 16; i++) w[i] = (bytes[o + i * 4] << 24) | (bytes[o + i * 4 + 1] << 16) | (bytes[o + i * 4 + 2] << 8) | bytes[o + i * 4 + 3]; for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) { let f, k; if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; } else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; } else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; } else { f = b ^ c ^ d; k = 0xca62c1d6; } const tmp = (rol(a, 5) + f + e + k + w[i]) | 0; e = d; d = c; c = rol(b, 30); b = a; a = tmp; }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

/** The content that counts for "did it change": no ids, no dates, no play state; the effective mode; DC only on success / failure. Texts trimmed. */
function contentOf(check) {
  const c = normalize(check);
  return { name: c.name, checkType: c.checkType, mode: modeOf(c), stackTiers: c.stackTiers, allowBoth: c.allowBoth,
    table: c.table.map((r) => ({ dc: r.dc, markdown: r.text.trim() })),
    conditions: c.conditions.map((k) => ({ trigger: k.trigger, dc: k.trigger === "success" || k.trigger === "failure" ? k.dc : 0, occurrence: k.occurrence, markdown: k.text.trim() })) };
}
const hashOf = (check) => sha1(stable(contentOf(check)));

/** A check as it goes into the package. `kuratorId` is the id Kurator gave it (null when the check was made in Kodex). */
function toPackage(check, { kuratorId = null } = {}) {
  const c = normalize(check); return { id: c.id, kuratorId, ...contentOf(c), hash: hashOf(c) };
}
/** A check from a package (Kurator's `dcChecks[]`): { id? / kodexId?, kuratorId?, name, checkType, mode, stackTiers, allowBoth, table: [{ dc, markdown|text }], conditions: [...] }. Null when it is not usable. */
function fromPackage(p, { id = null } = {}) {
  if (!p || typeof p !== "object" || !TYPE_BY_KEY[p.checkType]) return null;
  return normalize({ id: id || p.kodexId || p.id || p.kuratorId, name: p.name, checkType: p.checkType, mode: p.mode, stackTiers: p.stackTiers, allowBoth: p.allowBoth,
    table: (p.table || []).map((r) => ({ dc: r.dc, text: r.markdown != null ? r.markdown : r.text })), conditions: (p.conditions || []).map((k) => ({ trigger: k.trigger, dc: k.dc, occurrence: k.occurrence, text: k.markdown != null ? k.markdown : k.text })) });
}

/** The check ids a document refers to (inline `dcCheck` chips), in order, without duplicates. */
function checkIdsIn(doc) {
  const out = []; const seen = new Set();
  (function walk(n) { if (!n) return; if (n.type === "dcCheck" && n.attrs && n.attrs.id && !seen.has(n.attrs.id)) { seen.add(n.attrs.id); out.push(n.attrs.id); } for (const c of n.content || []) walk(c); })(doc);
  return out;
}

/** One line for lists: "Perception · scale DC 10, 15" / "Wisdom · pass/fail DC 14". */
function describe(check) {
  const c = normalize(check); const m = modeOf(c);
  if (m === "scale") return typeLabel(c.checkType) + " · scale " + (c.table.length ? "DC " + c.table.map((r) => r.dc).join(", ") : "(empty)");
  const dc = passDc(c); return typeLabel(c.checkType) + " · pass/fail" + (dc != null ? " DC " + dc : " (empty)");
}
/** The markdown link that stands for a check in text (the package form): `[DC check: Name](kodex-check:<id>)`. */
const linkOf = (check) => { const c = check; return `[DC check: ${labelOf(normalize(c)).replace(/[\[\]]/g, "")}](kodex-check:${c.id})`; };

module.exports = { CHECK_TYPES, TYPE_BY_KEY, TRIGGERS, TRIGGER_LABELS, typeLabel, defaultMode, newId, normalize, blank, modeOf, passDc, labelOf, resolve, contentOf, hashOf, toPackage, fromPackage, checkIdsIn, describe, linkOf, stable, sha1 };
