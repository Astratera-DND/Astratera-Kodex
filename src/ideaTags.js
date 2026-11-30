/**
 * Idea tags ("groups"): an idea can carry several short labels – "encounter", "Session 12 prep". Shared by the store, the UI and the tests (CommonJS).
 *   idea.groups  = ["Encounter", "Lore"]   the tags (the truth)
 *   idea.group   = "Encounter, Lore"        the same as one line, kept for older clients / synced copies
 * A tag typed as "Architects, Ruinen, Encounter" is three tags (comma, semicolon or new line separate them); a leading "#" is ignored.
 */
const MAX_TAGS = 8, MAX_LEN = 40;
const COLORS = ["blue", "purple", "pink", "orange", "yellow", "green", "red", "brown", "gray"]; // the app's tag colours; a new tag gets one of the first seven
const AUTO = COLORS.slice(0, 7);

const one = (s) => String(s == null ? "" : s).replace(/^[\s#]+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_LEN).trim();

/** Tags of free text or a list: split, clean, unique (case-insensitive, first spelling wins), at most MAX_TAGS. */
function split(input) {
  const parts = Array.isArray(input) ? input.flatMap((x) => String(x == null ? "" : x).split(/[,;\n]/)) : String(input == null ? "" : input).split(/[,;\n]/);
  const out = [], seen = new Set();
  for (const p of parts) { const t = one(p); if (!t || seen.has(t.toLowerCase())) continue; seen.add(t.toLowerCase()); out.push(t); if (out.length >= MAX_TAGS) break; }
  return out;
}
/** The tags of a stored idea (new `groups` list, or the old single `group` text that may hold several). */
const tagsOf = (idea) => (idea ? split(Array.isArray(idea.groups) ? idea.groups : idea.group) : []);
const line = (tags) => tags.join(", ");
/** Fix an idea in place so both fields agree. Returns true when something changed. */
function normalize(idea) {
  const tags = tagsOf(idea); const before = JSON.stringify([idea.groups, idea.group]); idea.groups = tags; idea.group = line(tags);
  return before !== JSON.stringify([idea.groups, idea.group]);
}
/** A steady colour for a tag name (so every tag has one without being asked), unless the user chose one. */
function autoColor(name) { let h = 0; for (const c of String(name).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return AUTO[h % AUTO.length]; }
/** The text being typed after the last separator – what the suggestion list completes. */
const lastToken = (text) => { const m = /([^,;\n]*)$/.exec(String(text || "")); return (m ? m[1] : "").replace(/^[\s#]+/, "").toLowerCase().trim(); };
/** Replace the last (unfinished) token of the typed text with a chosen tag and start the next one. */
const complete = (text, tag) => { const head = String(text || "").replace(/[^,;\n]*$/, "").replace(/\s+$/, ""); return head + (head ? " " : "") + tag + ", "; };

module.exports = { MAX_TAGS, MAX_LEN, COLORS, split, tagsOf, line, normalize, autoColor, lastToken, complete };
