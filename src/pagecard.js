/**
 * Page cards: a page shown inside another page (an NPC inside a location page). This file holds the pure parts –
 * what the "summary" of a page is and the one-line facts under the name – so they can be tested and reused by the Kurator export.
 * CommonJS like the other shared modules.
 */
const { extractSections, textOf } = require("./editor/roles");

const MODES = ["name", "summary", "full"];
const normMode = (m) => (MODES.includes(m) ? m : "summary");
/** Roles whose section is the best summary of a page, in order of preference. */
const SUMMARY_ROLES = ["summary", "description", "appearance"];
const hasContent = (n) => !!n && (n.type !== "paragraph" || textOf(n).trim() !== "" || (n.content || []).some((c) => c.type !== "text"));
const loose = (n) => n && n.type !== "toggle" && n.type !== "heading" && n.type !== "statBlock" && n.type !== "timelineEvent" && n.type !== "timelineBlock" && n.type !== "pageCard";

/**
 * The short text of a page: the body of its Summary section (else Description, Appearance), else the first blocks that are not in a section,
 * else the body of the first section. At most `max` non-empty blocks. Returns a doc or null when the page has no text yet.
 */
function summaryOf(doc, max = 3) {
  const content = (doc && doc.content) || []; const wrap = (blocks) => { const b = blocks.filter(hasContent).slice(0, max); return b.length ? { type: "doc", content: JSON.parse(JSON.stringify(b)) } : null; };
  const secs = extractSections(doc);
  for (const r of SUMMARY_ROLES) { const s = secs.find((x) => x.role === r && !x.hidden); const d = s && wrap(s.content.filter((n) => n.type !== "statBlock")); if (d) return d; }
  const free = wrap(content.filter(loose)); if (free) return free;
  for (const s of secs) { if (s.hidden) continue; const d = wrap(s.content.filter((n) => n.type !== "statBlock")); if (d) return d; }
  return null;
}

/** "CR 3 · AC 15 · HP 52" from the stat summary kept in the page index (meta.stat). */
function factsOf(meta) {
  const s = meta && meta.stat; if (!s) return "";
  return [s.cr != null && s.cr !== "" ? "CR " + s.cr : "", s.ac != null && s.ac !== "" ? "AC " + s.ac : "", s.hp != null && s.hp !== "" ? "HP " + s.hp : ""].filter(Boolean).join(" · ");
}

/** The next mode when the arrow of the card is clicked: closed -> the mode it had before (summary by default), open -> closed. */
const toggleMode = (mode, last) => (mode === "name" ? (last && last !== "name" ? last : "summary") : "name");

module.exports = { MODES, normMode, summaryOf, factsOf, toggleMode };
