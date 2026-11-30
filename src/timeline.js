/**
 * Timelines. Two come built in (and more can be added):
 *   - "campaign": ordered milestones (Kurator checkpoints later), equal spacing, one "current milestone"
 *   - "history":  the universe history, drawn to scale. Years count from NOW (0 = now, negative = in the past)
 * Every timeline has tracks (lanes: the party, a faction, a person …) and events. An event is a milestone (`to` = null)
 * or a range (`to` set), has rich text and links to pages. Shared by the store, the UI and the future Kurator export. CommonJS.
 *
 *   timeline = { id, name, kind, scale, unit, current: eventId|null (= the playhead of a milestone timeline), tracks: [{ id, name, color, pageId, subs: [{ id, name, shade, color|null }] }], ranges: [{ id, name, from, to, color }] }
 *   event    = { id, timeline, track, sub|null (a subtrack row of that track), after|null (milestones: "starts when this event ends"), afterAt "end"|"start"|null (…or "starts when it starts"), day|len|dayEnd|major (days, see below), title, at, to|null, kinds: ["normal"|"player"|"rumor"], players: [playerId], read, color|null, doc, text, pages: [pageId], createdAt, updatedAt }
 */

const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const KINDS = ["normal", "player", "rumor"]; // an event can be several at once; "normal" is the default
const HEX = /^#[0-9a-f]{6}$/i;
/** The two event kinds that carry their own colour (workspace setting `kindColors`, changed in the timeline settings). */
const KIND_COLORS = { player: "#d9a21b", rumor: "#cc18ac" };
/** The colours to use: the saved ones where they are a valid #rrggbb, else the defaults. */
const kindColors = (saved) => { const o = saved && typeof saved === "object" ? saved : {}; return { player: HEX.test(str0(o.player)) ? o.player : KIND_COLORS.player, rumor: HEX.test(str0(o.rumor)) ? o.rumor : KIND_COLORS.rumor }; };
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

/**
 * Subtracks: extra rows inside one track (the lane keeps its colour and name, each sub is its own row, in the order of the list).
 * sub = { id, name, shade, color|null } – `shade` (-0.4 … 0.4) makes the track's colour darker / brighter; `color` is an own colour that replaces the shade.
 * Events carry `sub` (id) – no sub = the track's main row.
 */
const SHADE_MAX = 0.4; const MAX_SUBS = 12;
const DEFAULT_SHADES = [0.2, -0.2, 0.32, -0.32, 0.1, -0.1];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round2 = (v) => Math.round(v * 100) / 100;
function normalizeSub(x, i = 0) {
  const r = x && typeof x === "object" ? x : {};
  return { id: slug(r.id) || "sub-" + (i + 1), name: str(r.name).trim().slice(0, 60) || "Row " + (i + 1), shade: round2(clamp(num(r.shade, DEFAULT_SHADES[i % DEFAULT_SHADES.length]), -SHADE_MAX, SHADE_MAX)), color: okColor(r.color) };
}
function normalizeSubs(list) {
  const seen = new Set(); const out = [];
  (Array.isArray(list) ? list : []).slice(0, MAX_SUBS).forEach((x, i) => { const n = normalizeSub(x, i); let id = n.id, k = 2; while (seen.has(id)) id = n.id + "-" + k++; seen.add(id); out.push({ ...n, id }); });
  return out;
}
/** A CSS colour (a hex or var(...)) made brighter (shade > 0) or darker (shade < 0). */
function shadeCss(css, shade) { const v = num(shade, 0); if (!v) return css; return `color-mix(in srgb, ${css}, ${v > 0 ? "#fff" : "#000"} ${Math.round(Math.abs(v) * 100)}%)`; }
/** A random brightness for a new subtrack that is not too close to the ones the track already has. */
function pickShade(subs = [], rnd = Math.random) {
  const used = (subs || []).map((s) => num(s.shade, 0)); let best = 0, bestD = -1;
  for (let k = 0; k < 14; k++) { const v = round2((rnd() * 2 - 1) * (SHADE_MAX - 0.06)); const d = Math.min(...used.map((u) => Math.abs(u - v)), 9); if (d > bestD) { best = v; bestD = d; } if (d >= 0.12) return v; }
  return best;
}

function normalizeTrack(t, i = 0) {
  const r = t && typeof t === "object" ? t : {};
  return { id: slug(r.id) || "track-" + (i + 1), name: str(r.name).trim() || "Track " + (i + 1), color: okColor(r.color) || COLORS[i % COLORS.length], pageId: r.pageId ? str(r.pageId) : null, subs: normalizeSubs(r.subs), type: r.type === "player" ? "player" : "normal" };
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
  return { id: slug(r.id) || fallbackId, name: str(r.name).trim() || "Timeline", kind, scale: kind === "campaign" ? "ordinal" : "linear", unit: kind === "history" ? (str(r.unit).trim() || "year") : "", current: r.current ? str(r.current) : null, currentDay: kind === "campaign" && r.current && r.currentDay != null && r.currentDay !== "" && Number.isFinite(Number(r.currentDay)) ? r3(Number(r.currentDay)) : null, tracks, ranges };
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
  const trk = (tl.tracks || []).find((t) => t.id === track); const sub = r.sub && trk && (trk.subs || []).some((x) => x.id === r.sub) ? str(r.sub) : null; // a row of that track, else its main row
  const days = tl.scale === "ordinal" ? normalizeDays(r) : { day: null, len: null, dayEnd: null }; // days only on milestone timelines
  const at = num(r.at, 0); let to = r.to == null || r.to === "" ? null : num(r.to, at); if (to !== null && to < at) to = at; if (to === at) to = null;
  const pages = [...new Set((Array.isArray(r.pages) ? r.pages : []).map(str).filter(Boolean))];
  const now = new Date().toISOString();
  const kinds = KINDS.filter((k) => (Array.isArray(r.kinds) ? r.kinds : []).includes(k)); if (!kinds.length) kinds.push("normal");
  const players = [...new Set((Array.isArray(r.players) ? r.players : []).map(str).filter(Boolean))];
  return { id: str(r.id), timeline: tl.id, track, sub, title: str(r.title).trim() || "Untitled event", at, to, day: days.day, len: days.len, dayEnd: days.dayEnd, major: tl.scale === "ordinal" && !!r.major, after: tl.scale === "ordinal" && r.after ? str(r.after) : null, afterAt: tl.scale === "ordinal" && r.after ? (r.afterAt === "start" ? "start" : "end") : null, kinds, players, read: !!r.read, color: okColor(r.color), doc: r.doc && r.doc.type === "doc" ? r.doc : null, text: str(r.text), pages, origin: normalizeOrigin(r.origin), createdAt: r.createdAt || now, updatedAt: r.updatedAt || now };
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
  const list = withDays(sortEvents(events.filter((e) => e.timeline === tl.id))); const r = ranks(list);
  return list.map((e) => ({ id: e.id, title: e.title, rank: r.indexOf(e.at) + 1, current: tl.current === e.id, track: e.track, text: e.text, pages: e.linked || e.pages || [], ...(hasDay(e) ? { day: e.day, length: e.len, dayEnd: e.dayEnd } : {}), ...(e.major ? { major: true } : {}) }));
}

// ------------------------------------------------------------------------------------------------- days (milestone timelines)
/*
 * Milestones stay in order (rank, `at`). On top of that an event may know its TIME in days: `day` (start), `len` (length) and `dayEnd` (end) –
 * any two give the third (normalizeDays). Nothing is required: an event without days is only "somewhere in that order".
 * `major` = a big event that starts the count "days since …" again. The days of ALL tracks together form one calendar (dayModel / timeAt),
 * so a single timed track is enough to tell the day of the playhead or of any point on the axis.
 */
const r3 = (v) => Math.round(v * 1000) / 1000;
/** "14", "14d", "2 weeks", "1,5", "Day 18", "36h" -> days (number) or null. */
function parseDays(v) {
  if (v == null || v === "") return null; if (typeof v === "number") return Number.isFinite(v) ? r3(v) : null;
  const m = /^(?:day|tag)?\s*([+-]?\d+(?:[.,]\d+)?)\s*(d|day|days|tag|tage|tagen|w|wk|week|weeks|woche|wochen|h|hr|hrs|hour|hours|std|stunde|stunden)?\.?$/i.exec(String(v).trim()); if (!m) return null;
  const n = parseFloat(m[1].replace(",", ".")); const u = (m[2] || "d").toLowerCase(); const k = /^w/.test(u) ? 7 : /^(h|std|stunde)/.test(u) ? 1 / 24 : 1; return r3(n * k);
}
/** Make { day, len, dayEnd } consistent: two known values give the third (start + length wins when all three come in). */
function normalizeDays(r) {
  let s = parseDays(r && r.day), l = parseDays(r && r.len), e = parseDays(r && r.dayEnd); if (l != null && l < 0) l = null;
  if (s != null && l != null) e = r3(s + l);
  else if (s != null && e != null) { if (e < s) e = s; l = r3(e - s); }
  else if (e != null && l != null) s = r3(e - l);
  return { day: s, len: l, dayEnd: e };
}
const dnum = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const dplural = (v) => dnum(v) + (v === 1 ? " day" : " days");
/** The time of one event as short text: "Day 4–18", "Day 18", "from day 4", "until day 18", "lasts 14 days" – "" when it has none. long = with the length. */
function fmtEventDays(ev, long = false) {
  const s = ev.day, f = ev.dayEnd, l = ev.len;
  if (s != null && f != null) return s === f ? "Day " + dnum(s) : "Day " + dnum(s) + "–" + dnum(f) + (long ? " · " + dplural(l == null ? f - s : l) : "");
  if (s != null) return "From day " + dnum(s); if (f != null) return "Until day " + dnum(f); if (l != null) return "Lasts " + dplural(l); return "";
}
const hasDay = (e) => e.day != null || e.dayEnd != null;

/**
 * The events with their days filled in where the links and the order tell (adds `dayImplied: true` to those):
 *  1. `after` – "starts when that event ends" (`afterAt: "start"`: when it starts): start = the end of the other event (its end, else its start); with a length the end follows.
 *  2. a LENGTH alone starts where the earlier milestones of its track end (no earlier one in the track: the latest end of all earlier milestones; the very first column starts at day 0).
 * Explicit days always win. Repeats until nothing changes, so links may point at implied days and the other way round.
 */
function withDays(events) {
  const R = ranks(events); const ids = new Set(events.map((e) => e.id)); const byCol = R.map((at) => events.filter((x) => x.at === at));
  const cur = new Map(events.map((e) => [e.id, { day: e.day, len: e.len, dayEnd: e.dayEnd, dayImplied: false }]));
  const endOf = (id) => { const c = cur.get(id); return !c ? null : c.dayEnd != null ? c.dayEnd : c.day; };
  const startOf = (id) => { const c = cur.get(id); return !c ? null : c.day != null ? c.day : c.dayEnd != null && c.len != null ? r3(c.dayEnd - c.len) : null; };
  const anchorOf = (e) => (e.afterAt === "start" ? startOf(e.after) : endOf(e.after)); // "starts when that one starts" / "…ends"
  const linked = (e) => !!(e.after && ids.has(e.after) && e.after !== e.id);
  for (let round = 0; round < 8; round++) {
    let changed = false;
    for (let pass = 0; pass <= events.length; pass++) {
      let ch = false;
      for (const e of events) {
        const c = cur.get(e.id); if (!linked(e) || c.day != null) continue; const x = anchorOf(e); if (x == null) continue;
        c.day = x; c.dayImplied = true; if (c.dayEnd != null) { c.len = r3(Math.max(0, c.dayEnd - x)); c.dayEnd = r3(x + c.len); } else if (c.len != null) c.dayEnd = r3(x + c.len);
        ch = true; changed = true;
      }
      if (!ch) break;
    }
    const trackCur = new Map(); let glob = null;
    R.forEach((at, i) => {
      const fins = [];
      for (const e of byCol[i]) {
        const c = cur.get(e.id);
        if (c.day == null && c.dayEnd == null && c.len != null && !linked(e)) { const base = trackCur.has(e.track) ? trackCur.get(e.track) : glob != null ? glob : i === 0 ? 0 : null; if (base != null) { c.day = base; c.dayEnd = r3(base + c.len); c.dayImplied = true; changed = true; } }
        const fin = c.dayEnd != null ? c.dayEnd : c.day; if (fin != null) fins.push([e.track, fin]);
      }
      for (const [tr, f] of fins) { trackCur.set(tr, Math.max(trackCur.has(tr) ? trackCur.get(tr) : -Infinity, f)); glob = glob == null ? f : Math.max(glob, f); }
    });
    if (!changed) break;
  }
  return events.map((e) => ({ ...e, ...(cur.get(e.id) || {}) }));
}
/** Per milestone column (rank): { i, at, start, fin, pos } – `start` the earliest known start, `fin` the latest known end, `pos` = where the column is pinned on the calendar (start, else end). */
function dayColumns(events) {
  events = withDays(events); const R = ranks(events);
  return R.map((at, i) => {
    const es = events.filter((e) => e.at === at); const st = es.filter((e) => e.day != null).map((e) => e.day), fi = es.filter(hasDay).map((e) => (e.dayEnd != null ? e.dayEnd : e.day));
    const start = st.length ? Math.min(...st) : null, fin = fi.length ? Math.max(...fi) : null;
    return { i, at, start, fin, pos: start != null ? start : fin };
  });
}
/** True when at least one milestone knows its time. */
const hasTimes = (events) => withDays(events).some(hasDay);
/** Events whose start is earlier than the start of a milestone that comes before them in the order (the order and the days disagree). */
function dayConflicts(events) {
  events = withDays(events); const bad = new Set(); const cols = dayColumns(events); let maxPos = -Infinity;
  for (const c of cols) { const es = events.filter((e) => e.at === c.at && e.day != null); for (const e of es) if (e.day < maxPos) bad.add(e.id); if (c.start != null) maxPos = Math.max(maxPos, c.start); }
  return bad;
}
/**
 * What the calendar says at a point of the axis. x = a (fractional) column index. Returns null when no milestone has a time, else
 * { lo, hi, est, exact, major }: lo = the day it is at least, hi = the day by which it is over (null = open), est = a guess in between,
 * exact = a milestone pins this column, major = the last major event up to this point { id, title, day } or null.
 */
function timeAt(events, x) {
  events = withDays(events); if (!events.some(hasDay)) return null; const cols = dayColumns(events); const anchors = cols.filter((c) => c.pos != null);
  const k = Math.floor(x + 1e-9); let lo = null, hi = null, est = null, exact = false;
  const here = Number.isInteger(x) ? cols[x] : null;
  if (here && here.pos != null) { lo = here.pos; est = here.pos; exact = true; hi = here.fin != null && here.fin > here.pos ? here.fin : here.pos; }
  else {
    const before = anchors.filter((c) => c.i < x), after = anchors.find((c) => c.i > x); const a = before.length ? before[before.length - 1] : null;
    const aFin = before.length ? Math.max(...before.map((c) => (c.fin != null ? c.fin : c.pos))) : null;
    if (a) lo = aFin; if (after) hi = after.pos;
    if (a && after) { const t = (x - a.i) / (after.i - a.i); est = r3(Math.min(Math.max(aFin, a.pos), after.pos) + t * Math.max(0, after.pos - Math.max(aFin, a.pos))); if (lo > est) est = lo; if (hi < lo) lo = hi; }
    else if (a) est = lo; else if (after) est = null;
  }
  const majors = events.filter((e) => e.major && hasDay(e) && ranks(events).indexOf(e.at) <= k).sort((p, q) => p.at - q.at || (p.day != null ? p.day : p.dayEnd) - (q.day != null ? q.day : q.dayEnd));
  const m = majors[majors.length - 1]; const major = m ? { id: m.id, title: m.title, day: m.day != null ? m.day : m.dayEnd } : null;
  return { lo, hi, est, exact, major };
}
/** "Day 18" (exact) · "≈ Day 21" (guess = true, between two known points) · "Day 18+" (at least) · "before day 40". */
function fmtDayNow(info, guess = false) {
  if (!info) return ""; if (info.exact) return "Day " + dnum(info.lo);
  if (guess && info.est != null) return "≈ Day " + dnum(info.est);
  if (info.lo != null) return "Day " + dnum(info.lo) + "+"; if (info.hi != null) return "Before day " + dnum(info.hi); return "";
}
const baseDay = (info, guess) => (info.exact ? info.lo : guess && info.est != null ? info.est : info.lo);
/** "18 days since the beginning" · "18+ days …" (at least) · "≈ 21 days …". */
function fmtSinceStart(info, guess = false) {
  if (!info) return ""; const b = baseDay(info, guess); if (b == null) return ""; const vague = !info.exact && !(guess && info.est != null);
  const n = Math.max(0, b); return (!info.exact && guess && info.est != null ? "≈ " : "") + dnum(n) + (vague ? "+" : "") + (n === 1 && !vague ? " day" : " days") + " since the beginning";
}
/** "4 days since “Rift”" – "" when no major event with a known day lies behind this point. */
function fmtSinceMajor(info, guess = false) {
  if (!info || !info.major) return ""; const b = baseDay(info, guess); if (b == null) return ""; const vague = !info.exact && !(guess && info.est != null);
  const n = Math.max(0, r3(b - info.major.day)); return (!info.exact && guess && info.est != null ? "≈ " : "") + dnum(n) + (vague ? "+" : "") + (n === 1 && !vague ? " day" : " days") + " since “" + info.major.title + "”";
}
/** The short day label of a column for the axis: "Day 4–18", "Day 18", "" – and how many days it starts after the previous known end ("+4 d"). */
function columnDayLabel(cols, i) {
  const c = cols[i]; if (!c || c.pos == null) return { text: "", gap: null };
  const text = c.start != null && c.fin != null && c.fin > c.start ? "Day " + dnum(c.start) + "–" + dnum(c.fin) : "Day " + dnum(c.pos);
  let prev = null; for (let k = i - 1; k >= 0; k--) if (cols[k].pos != null) { prev = cols[k]; break; }
  const pf = prev ? (prev.fin != null ? prev.fin : prev.pos) : null; const gap = prev && c.pos > pf ? r3(c.pos - pf) : null;
  return { text, gap };
}

/**
 * Where every milestone sits on a TO-SCALE day axis: Map id -> { s, f, est } (start, end; `est` = the time is not known, it is guessed from the order:
 * between the known days around it, or a short step before / after them), plus `cols` (dayColumns), `colEst[i]` (the day of column i, known or guessed) and the extent { lo, hi }.
 */
function dayLayout(events) {
  const ev = withDays(events); const cols = dayColumns(ev); const known = cols.filter((c) => c.pos != null);
  const gaps = known.slice(1).map((c, k) => c.pos - known[k].pos).filter((g) => g > 0).sort((p, q) => p - q);
  const step = gaps.length ? Math.min(3, Math.max(1, gaps[Math.floor(gaps.length / 2)])) : 1;
  const colEst = cols.map((c, i) => {
    if (c.pos != null) return c.pos;
    let a = null, b = null; for (let k = i - 1; k >= 0; k--) if (cols[k].pos != null) { a = k; break; } for (let k = i + 1; k < cols.length; k++) if (cols[k].pos != null) { b = k; break; }
    if (a != null && b != null) return r3(cols[a].fin + ((i - a) / (b - a)) * Math.max(0, cols[b].pos - cols[a].fin));
    if (a != null) return r3(cols[a].fin + (i - a) * step); if (b != null) return r3(cols[b].pos - (b - i) * step); return i * step;
  });
  const R = ranks(ev); const map = new Map(); let lo = Infinity, hi = -Infinity;
  for (const e of ev) {
    const st = e.day != null ? e.day : e.dayEnd, fi = e.dayEnd != null ? e.dayEnd : e.day; let o;
    if (st == null) { const v = colEst[R.indexOf(e.at)]; o = { s: v, f: v, est: true }; } else o = { s: st, f: fi, est: false };
    map.set(e.id, o); lo = Math.min(lo, o.s); hi = Math.max(hi, o.f);
  }
  return { map, cols, colEst, lo: lo === Infinity ? 0 : lo, hi: hi === -Infinity ? 0 : hi };
}
/** The last major event that has started by day `d`: { id, title, day } or null. */
function majorAtDay(events, d) {
  const ev = withDays(events).filter((e) => e.major && hasDay(e)).map((e) => ({ id: e.id, title: e.title, day: e.day != null ? e.day : e.dayEnd })).filter((m) => m.day <= d + 1e-9).sort((p, q) => p.day - q.day);
  return ev.length ? ev[ev.length - 1] : null;
}
/** "N days since “Rift”" for a day of the axis ("" without a major event before it). */
function fmtSinceMajorAtDay(events, d) { const m = majorAtDay(events, d); if (!m) return ""; const n = Math.max(0, r3(d - m.day)); return dnum(n) + (n === 1 ? " day" : " days") + " since “" + m.title + "”"; }
/** The milestone the playhead is "in" at a day of the to-scale axis: the one that is running then (else the latest that started), ties by the order. null without events. */
function eventAtDay(events, d) {
  const list = sortEvents(events); if (!list.length) return null; const L = dayLayout(events);
  const cand = list.filter((e) => L.map.get(e.id).s <= d + 1e-9); if (!cand.length) return list[0];
  const run = cand.filter((e) => L.map.get(e.id).f >= d - 1e-9); const pool = run.length ? run : cand; let best = pool[0];
  for (const e of pool) if (L.map.get(e.id).s > L.map.get(best.id).s + 1e-9) best = e;
  return best;
}
/** The calendar info (like timeAt) of an exact day. */
function infoAtDay(events, d) { return { lo: d, hi: d, est: d, exact: true, major: majorAtDay(events, d) }; }
/** The day the playhead was dropped on (timeline.currentDay) – only while it still lies in the milestone the playhead is on, else null (the playhead is then at that milestone's start). */
function playDay(tl, events) {
  if (!tl || tl.currentDay == null || !tl.current) return null; const e = eventAtDay(events, tl.currentDay);
  return e && e.id === tl.current ? tl.currentDay : null;
}
/**
 * Where every event stands relative to the playhead: Map id -> { state: "now" | "past" | "ahead", s, f, est, age }.
 * With days (a to-scale calendar) it goes by DAYS – so a milestone that comes later in the order but already ended is "past" – otherwise by the order of the milestones.
 * `age` = how long ago it ended (days, or columns); `s` / `f` = start / end on that scale. Empty without a playhead.
 */
function playState(tl, events) {
  const out = new Map(); if (!tl || tl.scale !== "ordinal") return out; const cur = tl.current && events.find((e) => e.id === tl.current); if (!cur) return out;
  if (hasTimes(events)) {
    const L = dayLayout(events); const pd = playDay(tl, events); const P = pd != null ? pd : L.map.get(cur.id).s;
    for (const e of events) { const o = L.map.get(e.id); const state = e.id === cur.id || (o.s <= P + 1e-9 && o.f >= P - 1e-9) ? "now" : o.s > P + 1e-9 ? "ahead" : "past"; out.set(e.id, { state, s: o.s, f: o.f, est: o.est, age: state === "past" ? r3(P - o.f) : 0 }); }
    return out;
  }
  const R = ranks(events); const idx = (v) => { let k = 0; for (let i = 0; i < R.length; i++) if (R[i] <= v) k = i; return k; }; const n = idx(cur.at);
  for (const e of events) { const f = idx(e.to == null ? e.at : e.to), s = idx(e.at); const state = f < n ? "past" : s > n ? "ahead" : "now"; out.set(e.id, { state, s, f, est: false, age: state === "past" ? n - f : 0 }); }
  return out;
}
/**
 * The rank for an event placed "after X" in a milestone timeline. Right behind X it normally gets its own column; but when the next column holds nothing of the event's own track it joins that
 * column – so an event of another track does not push a gap into the lanes of the others.
 */
function atJoin(events, afterId, track) {
  const list = sortEvents(events); const x = list.find((e) => e.id === afterId); if (!x) return atAfter(events, "end");
  const next = list.find((e) => e.at > x.at); if (!next) return atAfter(events, afterId);
  return list.some((e) => e.at === next.at && e.track === track) ? atAfter(events, afterId) : next.at;
}

module.exports = { KIND_COLORS, kindColors, playState, eventAtDay, infoAtDay, playDay, dayLayout, majorAtDay, fmtSinceMajorAtDay, atJoin, withDays, parseDays, normalizeDays, fmtEventDays, hasDay, hasTimes, dayColumns, dayConflicts, timeAt, fmtDayNow, fmtSinceStart, fmtSinceMajor, columnDayLabel, shadeCss, SHADE_MAX, MAX_SUBS, normalizeSub, normalizeSubs, pickShade, isHistEntry, findTimes, parseTimeLine, parseHead, titleFromRest, COLORS, KINDS, normalizePlayer, normalizePlayers, okColor, defaultTimelines, normalizeRange, nowAt, activeAt, validNow, untilToday, dragEvent, stackRanges, normalizeTimeline, normalizeTrack, normalizeEvent, normalizeOrigin, sortEvents, fmtAt, fmtRange, parseAt, ranks, atAfter, renumber, needsRenumber, layout, packRows, phase, ticks, eventsForPage, mentionsOf, eventBlocksOf, milestonesForExport, slug };
