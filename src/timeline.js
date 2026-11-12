/**
 * Timelines. Two come built in (and more can be added):
 *   - "campaign": ordered milestones (Kurator checkpoints later), equal spacing, one "current milestone"
 *   - "history":  the universe history, drawn to scale. Years count from NOW (0 = now, negative = in the past)
 * Every timeline has tracks (lanes: the party, a faction, a person …) and events. An event is a milestone (`to` = null)
 * or a range (`to` set), has rich text and links to pages. Shared by the store, the UI and the future Kurator export. CommonJS.
 *
 *   timeline = { id, name, kind, scale, unit, current: eventId|null (= the playhead of a milestone timeline), tracks: [{ id, name, color, pageId }], ranges: [{ id, name, from, to, color }] }
 *   event    = { id, timeline, track, title, at, to|null, kinds: ["normal"|"player"|"rumor"], players: [playerId], read, color|null, doc, text, pages: [pageId], createdAt, updatedAt }
 */

const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const KINDS = ["normal", "player", "rumor"]; // an event can be several at once; "normal" is the default
const HEX = /^#[0-9a-f]{6}$/i;
const okColor = (c) => (COLORS.includes(c) || HEX.test(str0(c)) ? c : null); // a named palette colour or a picked #rrggbb
function str0(v) { return v == null ? "" : String(v); }

const str = (v) => (v == null ? "" : String(v));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const slug = (s) => str(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function defaultTimelines() {
  return [
    { id: "campaign", name: "Campaign", kind: "campaign", scale: "ordinal", unit: "", current: null, tracks: [{ id: "party", name: "Party", color: "blue", pageId: null }], ranges: [] },
    { id: "history", name: "Universe history", kind: "history", scale: "linear", unit: "year", current: null, tracks: [{ id: "world", name: "World", color: "gray", pageId: null }], ranges: [] },
  ];
}

function normalizeTrack(t, i = 0) {
  const r = t && typeof t === "object" ? t : {};
  return { id: slug(r.id) || "track-" + (i + 1), name: str(r.name).trim() || "Track " + (i + 1), color: okColor(r.color) || COLORS[i % COLORS.length], pageId: r.pageId ? str(r.pageId) : null };
}

/** A player (or any "who is this about" label): events of the type "player related" can name the players they concern; each gets a colour band. */
function normalizePlayer(p, i = 0) {
  const o = p && typeof p === "object" ? p : {};
  return { id: str(o.id) || "player-" + (i + 1), name: str(o.name).trim() || "Player " + (i + 1), color: okColor(o.color) || COLORS[(i + 4) % COLORS.length], pageId: o.pageId ? str(o.pageId) : null };
}
function normalizePlayers(list) {
  const seen = new Set(); const out = [];
  (Array.isArray(list) ? list : []).forEach((x, i) => { const n = normalizePlayer(x, i); let id = n.id, k = 2; while (seen.has(id)) id = n.id + "-" + k++; seen.add(id); out.push({ ...n, id }); });
  return out;
}

function normalizeRange(r, i = 0) {
  const o = r && typeof r === "object" ? r : {}; const from = num(o.from, 0); let to = num(o.to, from); if (to < from) to = from;
  return { id: str(o.id) || "range-" + (i + 1), name: str(o.name).trim() || "Range " + (i + 1), from, to, color: okColor(o.color) || COLORS[(i + 3) % COLORS.length] };
}

function normalizeTimeline(raw, fallbackId = "timeline") {
  const r = raw && typeof raw === "object" ? raw : {};
  const kind = r.kind === "campaign" ? "campaign" : "history";
  const seen = new Set(); const tracks = [];
  (Array.isArray(r.tracks) ? r.tracks : []).forEach((t, i) => { const n = normalizeTrack(t, i); let id = n.id, k = 2; while (seen.has(id)) id = n.id + "-" + k++; seen.add(id); tracks.push({ ...n, id }); });
  if (!tracks.length) tracks.push(normalizeTrack({ id: kind === "campaign" ? "party" : "world", name: kind === "campaign" ? "Party" : "World", color: kind === "campaign" ? "blue" : "gray" }));
  const rseen = new Set(); const ranges = [];
  (Array.isArray(r.ranges) ? r.ranges : []).forEach((x, i) => { const n = normalizeRange(x, i); let id = n.id, k = 2; while (rseen.has(id)) id = n.id + "-" + k++; rseen.add(id); ranges.push({ ...n, id }); });
  return { id: slug(r.id) || fallbackId, name: str(r.name).trim() || "Timeline", kind, scale: kind === "campaign" ? "ordinal" : "linear", unit: kind === "history" ? (str(r.unit).trim() || "year") : "", current: r.current ? str(r.current) : null, tracks, ranges };
}

/** Where an event came from when it was made from a History section: { page, quote }. Such events live in their own lanes, grouped by page type, and are hidden unless "show history entries" is on. */
function normalizeOrigin(o) {
  if (!(o && typeof o === "object" && o.page)) return null;
  const out = { page: str(o.page), quote: str(o.quote).slice(0, 400), lane: o.lane === "track" ? "track" : "type" }; // "type": own lane per page type (hidden unless shown) · "track": a normal track
  if (o.link) { out.link = true; out.h = str(o.h); } // the text on the page is the source: the event follows it (src/xlink.js)
  return out;
}
/** An event from a History section that lives in the "History · <type>" lanes (hidden unless "Show history entries" is on). */
const isHistEntry = (ev) => !!(ev && ev.origin && ev.origin.lane !== "track");

/** Make a raw event valid for the given timelines. Unknown timeline/track fall back to the first. Never throws. */
function normalizeEvent(raw, timelines) {
  const r = raw && typeof raw === "object" ? raw : {};
  const tl = (timelines || []).find((t) => t.id === r.timeline) || (timelines || [])[0] || { id: "campaign", tracks: [{ id: "party" }], kind: "campaign" };
  const track = (tl.tracks || []).find((t) => t.id === r.track) ? r.track : (tl.tracks[0] || {}).id;
  const at = num(r.at, 0); let to = r.to == null || r.to === "" ? null : num(r.to, at); if (to !== null && to < at) to = at; if (to === at) to = null;
  const pages = [...new Set((Array.isArray(r.pages) ? r.pages : []).map(str).filter(Boolean))];
  const now = new Date().toISOString();
  const kinds = KINDS.filter((k) => (Array.isArray(r.kinds) ? r.kinds : []).includes(k)); if (!kinds.length) kinds.push("normal");
  const players = [...new Set((Array.isArray(r.players) ? r.players : []).map(str).filter(Boolean))];
  return { id: str(r.id), timeline: tl.id, track, title: str(r.title).trim() || "Untitled event", at, to, kinds, players, read: !!r.read, color: okColor(r.color), doc: r.doc && r.doc.type === "doc" ? r.doc : null, text: str(r.text), pages, origin: normalizeOrigin(r.origin), createdAt: r.createdAt || now, updatedAt: r.updatedAt || now };
}

const sortEvents = (events) => [...events].sort((a, b) => a.at - b.at || (a.to == null ? a.at : a.to) - (b.to == null ? b.at : b.to) || String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)));

const plural = (unit, n) => (n === 1 ? unit : unit + "s");
/** "Now" / "300 years ago" / "in 5 years" for history; "Milestone 4" (rank) for the campaign. `events` = all events of the timeline. */
function fmtAt(tl, at, events = []) {
  if (tl.scale === "ordinal") { const r = ranks(events); let i = -1; for (let k = 0; k < r.length; k++) if (r[k] <= at) i = k; return i < 0 ? "Milestone" : "Milestone " + (i + 1); } // a stale value reads as the milestone before it
  const unit = tl.unit || "year"; if (at === 0) return "Now";
  const n = Math.abs(at); const v = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return at < 0 ? v + " " + plural(unit, n) + " ago" : "in " + v + " " + plural(unit, n);
}
function fmtRange(tl, ev, events = []) { return ev.to == null ? fmtAt(tl, ev.at, events) : fmtAt(tl, ev.at, events) + " → " + fmtAt(tl, ev.to, events); }

/** Typed text -> number of the history axis: "now", "-300", "300 ago", "300 years ago", "in 5", "+5", "5". Returns null when it cannot be read. */
function parseAt(text) {
  const s = str(text).trim().toLowerCase().replace(/−/g, "-").replace(/,/g, "."); if (!s) return null;
  if (s === "now" || s === "today" || s === "0") return 0;
  let m;
  if ((m = /^(\d+(?:\.\d+)?)\s*[a-z]*\s+(?:ago|before|earlier)$/.exec(s))) return -Number(m[1]);
  if ((m = /^(?:in|after)\s+(\d+(?:\.\d+)?)\s*[a-z]*$/.exec(s))) return Number(m[1]);
  if ((m = /^([+-]?\d+(?:\.\d+)?)\s*[a-z]*$/.exec(s))) return Number(m[1]);
  return null;
}

/**
 * A history line like "200-300 Jahre", "vor 300 Jahren: Der Riss öffnet sich", "300 years ago – The Rift", "in 5 Jahren", "10 years later".
 * Returns { at, to|null, rest } on the "years from now" axis (past = negative), or null when the text does not start with such a time.
 * Direction: past unless introduced by in / nach / after / "+" or followed by later / später / danach. A range "200-300 Jahre" = 300 to 200 years ago.
 */
const T_UNIT = "(?:jahr(?:e|en)?|j\\.|years?|yrs?)(?![\\p{L}])"; const T_NOW = "(?:heute|jetzt|now|today)(?![\\p{L}])"; const T_SEP = "(?:-|–|—|bis|to)";
const T_HEAD = new RegExp(`^(?:(in|nach|after|vor|before)\\s+)?(\\+|-|−)?\\s*(\\d+(?:[.,]\\d+)?)(?:(?:\\s*${T_UNIT}\\.?)?\\s*${T_SEP}\\s*(\\d+(?:[.,]\\d+)?))?\\s*${T_UNIT}\\.?(?:\\s*\\([^)]*\\))?(?:\\s+(ago|her|zuvor|früher|later|später|danach))?\\s*[:\\-–—,.]*\\s*(.*)$`, "iu");
const T_HEAD_NOW = new RegExp(`^(?:(?:vor|before)\\s+)?(\\d+(?:[.,]\\d+)?)(?:\\s*${T_UNIT}\\.?)?(?:\\s+(?:ago|her|zuvor|früher))?\\s*${T_SEP}\\s*${T_NOW}\\s*[:\\-–—,.]*\\s*(.*)$`, "iu");
function parseTimeLine(text) {
  const s = str(text).replace(/\s+/g, " ").trim();
  const num = (v) => Number(String(v).replace(",", "."));
  const n = T_HEAD_NOW.exec(s); if (n) return { at: -num(n[1]), to: 0, rest: n[2].trim() }; // "200 - Heute", "200 Jahre bis heute": from then until now
  const m = T_HEAD.exec(s);
  if (!m) return null;
  const a = num(m[3]), b = m[4] != null ? num(m[4]) : null; const lo = b == null ? a : Math.min(a, b), hi = b == null ? a : Math.max(a, b);
  const pre = (m[1] || "").toLowerCase(), suf = (m[5] || "").toLowerCase();
  const future = ["in", "nach", "after"].includes(pre) || m[2] === "+" || ["later", "später", "danach"].includes(suf);
  const at = future ? lo : -hi, to = future ? (hi === lo ? null : hi) : (hi === lo ? null : -lo);
  return { at, to, rest: m[6].trim() };
}
/**
 * The title line of a history entry, read leniently: the time first ("1050-900 Jahre - Isolation", see parseTimeLine) or the title first with exactly one time
 * in a short line ("Isolation: 1050-900 Jahre zuvor"). Returns { at, to|null, rest } or null.
 */
function parseHead(text) {
  const s = str(text).replace(/\s+/g, " ").trim(); const t = parseTimeLine(s); if (t) return t;
  if (!s || s.length > 140) return null; const f = findTimes(s); if (f.length !== 1) return null;
  const rest = (s.slice(0, f[0].index) + " " + s.slice(f[0].index + f[0].text.length)).replace(/\(\s*\)|\[\s*\]/g, " ").replace(/\s+/g, " ").replace(/^[\s:–—\-,.;]+|[\s:–—\-,;]+$/g, "").trim();
  return { at: f[0].at, to: f[0].to, rest };
}
/**
 * Every time span mentioned anywhere in a text ("vor 300 Jahren", "200-300 Jahre", "in 5 Jahren", "300 years ago", "10 years later").
 * Same reading rules as parseTimeLine (past unless in / nach / after / "+" / later). Returns [{ at, to|null, text, index }] in text order, on the "years from now" axis.
 */
function findTimes(text) {
  const t = str(text).replace(/\u00a0/g, " "); const out = [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:(in|nach|after|vor|before)\\s+)?(\\+|-|−)?\\s*(\\d+(?:[.,]\\d+)?)(?:(?:\\s*${T_UNIT}\\.?)?\\s*${T_SEP}\\s*(\\d+(?:[.,]\\d+)?))?\\s*${T_UNIT}(?:\\s+(ago|her|zuvor|früher|later|später|danach)(?![\\p{L}]))?`, "giu");
  const reNow = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:vor|before)\\s+)?(\\d+(?:[.,]\\d+)?)(?:\\s*${T_UNIT}\\.?)?(?:\\s+(?:ago|her|zuvor|früher))?\\s*${T_SEP}\\s*${T_NOW}`, "giu");
  const nows = []; let k; while ((k = reNow.exec(t))) nows.push({ at: -Number(String(k[1]).replace(",", ".")), to: 0, text: k[0].trim(), index: k.index, end: k.index + k[0].length }); // "200 - Heute": until now
  let m;
  while ((m = re.exec(t))) {
    const n = (v) => Number(String(v).replace(",", ".")); const a = n(m[3]), b = m[4] != null ? n(m[4]) : null;
    const lo = b == null ? a : Math.min(a, b), hi = b == null ? a : Math.max(a, b);
    const pre = (m[1] || "").toLowerCase(), suf = (m[5] || "").toLowerCase();
    const future = ["in", "nach", "after"].includes(pre) || m[2] === "+" || ["later", "später", "danach"].includes(suf);
    if (nows.some((x) => m.index < x.end && m.index + m[0].length > x.index)) continue; // part of an "until now" span
    out.push({ at: future ? lo : -hi, to: future ? (hi === lo ? null : hi) : (hi === lo ? null : -lo), text: m[0].trim(), index: m.index + (m[0].length - m[0].trimStart().length) });
  }
  for (const x of nows) out.push({ at: x.at, to: x.to, text: x.text, index: x.index });
  return out.sort((a, b) => a.index - b.index);
}
/** A short event title from the rest of a history line: the first sentence, at most ~70 characters. */
function titleFromRest(rest) {
  const t = str(rest).trim(); if (!t) return "";
  const first = t.split(/(?<=[.!?])\s/)[0]; if (first.length <= 70) return first.replace(/[.]$/, "");
  const cut = first.slice(0, 70); const sp = cut.lastIndexOf(" "); return (sp > 30 ? cut.slice(0, sp) : cut) + "…";
}

/** Distinct `at` values of the timeline, sorted: the milestone ranks of an ordinal timeline. */
function ranks(events) { return [...new Set(events.map((e) => e.at))].sort((a, b) => a - b); }

/** An `at` value that sorts right after the event `afterId` (or at the very start with null, at the end with "end"). */
function atAfter(events, afterId) {
  const list = sortEvents(events); if (!list.length) return 1;
  if (afterId === "end" || afterId === undefined) return list[list.length - 1].at + 1;
  if (afterId === null) return list[0].at - 1;
  const i = list.findIndex((e) => e.id === afterId); if (i < 0) return list[list.length - 1].at + 1;
  const a = list[i].at; const next = list.slice(i + 1).find((e) => e.at > a);
  return next ? (a + next.at) / 2 : a + 1;
}
/** Renumber an ordinal timeline 1, 2, 3 … (keeps order and equal steps). Returns a map id -> new at. */
function renumber(events) { const r = ranks(events); const m = {}; for (const e of events) m[e.id] = r.indexOf(e.at) + 1; return m; }
const needsRenumber = (events) => { const r = ranks(events); for (let i = 1; i < r.length; i++) if (r[i] - r[i - 1] < 1e-6) return true; return false; };

/** Position of an event on the abstract axis (linear: the value itself; ordinal: its rank). */
function layout(tl, events) {
  const out = new Map();
  if (tl.scale === "ordinal") {
    const r = ranks(events); const rankOf = (v) => { let k = 0; for (let i = 0; i < r.length; i++) if (r[i] <= v) k = i; return k; };
    for (const e of events) out.set(e.id, { x0: r.indexOf(e.at), x1: e.to == null ? r.indexOf(e.at) : Math.max(rankOf(e.to), r.indexOf(e.at)) });
  } else for (const e of events) out.set(e.id, { x0: e.at, x1: e.to == null ? e.at : e.to });
  return out;
}

/** Greedy lane packing in pixels: items [{ id, x0, x1 }] (x1 >= x0, already widened to the drawn width) -> Map id -> row. */
function packRows(items, gap = 6) {
  const rows = []; const out = new Map();
  for (const it of [...items].sort((a, b) => a.x0 - b.x0 || a.x1 - b.x1)) {
    let r = rows.findIndex((end) => end + gap <= it.x0); if (r < 0) { r = rows.length; rows.push(-Infinity); }
    rows[r] = it.x1; out.set(it.id, r);
  }
  return out;
}

/** Where is the event relative to "now"? past / now / ahead. For the campaign "now" is the current milestone; history has its fixed 0. */
function phase(tl, ev, events) {
  if (tl.scale === "ordinal") {
    const cur = tl.current && events.find((e) => e.id === tl.current); if (!cur) return "ahead_unknown";
    const end = ev.to == null ? ev.at : ev.to;
    if (end < cur.at) return "past"; if (ev.at > cur.at) return "ahead"; return "now";
  }
  const end = ev.to == null ? ev.at : ev.to; if (end < 0) return "past"; if (ev.at > 0) return "ahead"; return "now";
}

/** The playhead: its position on the axis (ordinal: the `at` of the current milestone; history: always 0). null = not set yet. */
function nowAt(tl, events) {
  if (tl.scale !== "ordinal") return 0;
  const cur = tl.current && events.find((e) => e.id === tl.current); return cur ? cur.at : null;
}
/** Is the event in effect at the playhead? A milestone only at its own position, a range everywhere inside. */
function activeAt(tl, ev, events) { const n = nowAt(tl, events); if (n === null) return false; return ev.at <= n && (ev.to == null ? ev.at : ev.to) >= n; }
/** What the DM should have in mind right now: player-related items and rumors in effect at the playhead. */
function validNow(tl, events) {
  return sortEvents(events.filter((e) => e.timeline === tl.id && (e.kinds || []).some((k) => k !== "normal") && activeAt(tl, e, events)));
}
/** "Until today": the most recent events that ended before the playhead, newest first, unread first when `unreadFirst`. */
function untilToday(tl, events, limit = 12) {
  const n = nowAt(tl, events); if (n === null) return [];
  const past = events.filter((e) => e.timeline === tl.id && (e.to == null ? e.at : e.to) < n);
  return past.sort((a, b) => (b.to == null ? b.at : b.to) - (a.to == null ? a.at : a.to) || b.at - a.at).slice(0, limit);
}
/** Move an event (both ends) or stretch one end; keeps `at <= to`. `end` = "move" | "start" | "end". Ordinal values are snapped to whole ranks by the caller. */
function dragEvent(ev, end, delta) {
  const a = ev.at, b = ev.to == null ? ev.at : ev.to;
  if (end === "move") return { at: a + delta, to: ev.to == null ? null : b + delta };
  if (end === "start") { const na = Math.min(a + delta, b); return { at: na, to: b === na ? null : b }; }
  const nb = Math.max(b + delta, a); return { at: a, to: nb === a ? null : nb };
}
/** Stack overlapping ranges in rows so they never cover each other. Returns Map id -> row (0 = top). */
function stackRanges(ranges) { return packRows(ranges.map((r) => ({ id: r.id, x0: r.from, x1: r.to })), 1e-9); }

/** Nice axis ticks for a linear axis: values with at least `minPx` between them. */
function ticks(min, max, pxPerUnit, minPx = 80) {
  if (!(max > min) || !(pxPerUnit > 0)) return [];
  const want = minPx / pxPerUnit; const pow = Math.pow(10, Math.floor(Math.log10(want)));
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= want) || pow * 10;
  const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const eventsForPage = (events, pageId, timelineId = "") => events.filter((e) => (!timelineId || e.timeline === timelineId) && (e.linked || e.pages || []).includes(pageId));

/** Page ids mentioned (@) in a document. */
function mentionsOf(doc) {
  const out = []; (function walk(n) { if (!n) return; if ((n.type === "pageMention" || n.type === "pageLink") && n.attrs && n.attrs.id && !out.includes(n.attrs.id)) out.push(n.attrs.id); for (const c of n.content || []) walk(c); })(doc);
  return out;
}

/** Ids of the events shown as blocks (timelineEvent) in a document, in document order. */
function eventBlocksOf(doc) {
  const out = []; (function walk(n) { if (!n) return; if (n.type === "timelineEvent" && n.attrs && n.attrs.eventId) out.push(n.attrs.eventId); for (const c of n.content || []) walk(c); })(doc);
  return out;
}

/** The campaign milestones in order, as Kurator checkpoints: [{ id, title, rank, current, text, pages }] (for the later export). */
function milestonesForExport(tl, events) {
  const list = sortEvents(events.filter((e) => e.timeline === tl.id)); const r = ranks(list);
  return list.map((e) => ({ id: e.id, title: e.title, rank: r.indexOf(e.at) + 1, current: tl.current === e.id, track: e.track, text: e.text, pages: e.linked || e.pages || [] }));
}

module.exports = { isHistEntry, findTimes, parseTimeLine, parseHead, titleFromRest, COLORS, KINDS, normalizePlayer, normalizePlayers, okColor, defaultTimelines, normalizeRange, nowAt, activeAt, validNow, untilToday, dragEvent, stackRanges, normalizeTimeline, normalizeTrack, normalizeEvent, normalizeOrigin, sortEvents, fmtAt, fmtRange, parseAt, ranks, atAfter, renumber, needsRenumber, layout, packRows, phase, ticks, eventsForPage, mentionsOf, eventBlocksOf, milestonesForExport, slug };
