/**
 * Suggestions for ideas (pure functions, shared by the UI and the tests; CommonJS).
 *   sessionTag(sessions, today)            the tag for "this session": today's session, else the next one, else the latest past one
 *   typeOfTag(tag, types)                  "Monster" / "monsters" / "monster" -> "monster" (the page type the tag stands for) or null
 *   matchPages(pages, text, typeId)        pages of that type whose name appears in the idea's text, best first
 *   tagSuggestions({ kind, sessionTag, pageType, typeLabel })   tags worth offering for a new idea
 */
const fold = (s) => String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const words = (s) => fold(s).split(/[^a-z0-9ß]+/).filter(Boolean);

/** The session an idea belongs to right now. sessions: [{ id, date: "YYYY-MM-DD", title }]; today: "YYYY-MM-DD". Returns the title or "". */
function sessionTag(sessions, today) {
  const list = (Array.isArray(sessions) ? sessions : []).filter((s) => s && s.date && s.title);
  if (!list.length) return "";
  const t = list.find((s) => s.date === today); if (t) return t.title;
  const next = list.filter((s) => s.date > today).sort((a, b) => a.date.localeCompare(b.date))[0]; if (next) return next.title;
  return list.sort((a, b) => b.date.localeCompare(a.date))[0].title;
}

/** Which page type a tag stands for: its id or label, singular or plural. types: { id: { label } }. */
function typeOfTag(tag, types) {
  const t = fold(tag).replace(/^[\s#]+/, "").trim(); if (!t) return null; const alts = new Set([t, t.replace(/e?s$/, ""), t.replace(/s$/, "")]);
  for (const [id, v] of Object.entries(types || {})) { if (id === "page" || id === "database") continue; if (alts.has(fold(id)) || alts.has(fold(v && v.label))) return id; }
  return null;
}

/**
 * Pages of one type that the idea talks about: the whole name appears in the text (score by name length), or – weaker – one distinctive
 * word of the name (4+ letters) does. pages: [{ id, title, type }]. Returns the pages, best first (at most `limit`).
 */
function matchPages(pages, text, typeId, { limit = 6 } = {}) {
  const tw = words(text); if (!tw.length || !typeId) return [];
  const joined = " " + tw.join(" ") + " "; const has = (w) => tw.some((x) => x === w || (w.length >= 4 && x.startsWith(w) && x.length <= w.length + 2));
  const out = [];
  for (const p of pages || []) {
    if (!p || p.type !== typeId || !p.title) continue; const nw = words(p.title); if (!nw.length) continue;
    let score = 0;
    if (joined.includes(" " + nw.join(" ") + " ")) score = 1000 + nw.join(" ").length;
    else if (nw.length === 1 ? has(nw[0]) : false) score = 600 + nw[0].length;
    else { const hit = nw.filter((w) => w.length >= 4 && has(w)); if (hit.length) score = 100 + hit.reduce((n, w) => n + w.length, 0); }
    if (score) out.push({ page: p, score });
  }
  return out.sort((a, b) => b.score - a.score || String(a.page.title).localeCompare(String(b.page.title))).slice(0, limit).map((x) => x.page);
}

/** Tags worth offering while writing an idea: the session for a "This session" idea, the type of the page it is attached to. */
function tagSuggestions({ kind = "idea", sessionTag: st = "", pageType = null, typeLabel = "" } = {}) {
  const out = [];
  if (kind === "session" && st) out.push(st);
  if (pageType && pageType !== "page" && pageType !== "database" && typeLabel) out.push(typeLabel);
  return out;
}

module.exports = { sessionTag, typeOfTag, matchPages, tagSuggestions };
