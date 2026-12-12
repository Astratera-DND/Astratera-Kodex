/**
 * Name clashes: warns when two NPC / place / faction / folk / monster / ship names are easy to mix up – identical, one letter apart,
 * or only different to the ear (Sivren / Siren, Dagon / Dagan / Degan, Commander Thorne / Commander Vorn, Mr. Virell / Virells Wake).
 *
 * Offline and deterministic. Pure functions shared by the UI, the server and the tests. CommonJS.
 *
 * How two names are compared:
 *  1. Titles ("Mr.", "Commander" …) and generic place words ("Wake", "Hold", "Station" …) are set aside; plural / possessive "s" is ignored.
 *  2. The remaining words are turned into a sound skeleton (English first): th/ph/ch/sh/ck, hard and soft c, silent final e, double letters
 *     and vowel blur are normalised, and sounds that are easy to confuse (v/f/th, s/z, b/p, d/t, g/k, m/n) cost only half a substitution.
 *  3. A weighted edit distance on those skeletons gives a similarity between 0 and 1.
 *  4. A second, softer reading with German pronunciation (w = v, v = f, z = ts, sch, ei/ie, final devoicing) is compared as well; it counts a little less.
 *  5. Same title (two commanders) makes a pair more confusable.
 * Result of compare(): { score, tier: "same" | "close" | "similar", reason } or null when the names are far enough apart.
 */
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Page types that are compared with each other (names the players hear). */
const CLASH_TYPES = ["npc", "monster", "folk", "faction", "ship", "universe", "system", "planet", "region", "city", "district", "venue", "location"];

const TITLES = new Set(("mr mrs ms miss mx dr doctor prof professor sir dame lord lady master mistress madam madame monsieur herr frau fraulein hauptmann kommandant general gen " +
  "captain capt cpt commander cmdr cdr admiral colonel col major lieutenant lt sergeant sgt corporal cpl private pvt marshal commodore ensign " +
  "king queen prince princess duke duchess baron baroness count countess emperor empress archduke elder chief warden warlord overseer director chancellor " +
  "father mother brother sister abbot abbess bishop priest priestess cardinal pope saint st reverend rev ser fleet high grand supreme old young little big " +
  "agent inspector officer detective judge magistrate consul governor mayor senator regent steward sheriff").split(/\s+/));
const STOP = new Set("the of de von van der die das la le el al and or at in on a an to du des zu".split(/\s+/));
/** Words that make a place name a place name; two places that only share such a word are not a clash. */
const GENERIC = new Set(("wake hold holds reach gate gates station port haven keep fort fortress bridge tower towers hall halls ridge hill hills vale valley forest wood woods lake sea bay harbor harbour " +
  "city town village district quarter ring deck decks ship fleet guild order house clan company legion army navy corps brotherhood sisterhood syndicate cartel union alliance league " +
  "kingdom empire republic federation coalition council court temple church cathedral monastery abbey tavern inn market square street road way lane alley mount mountain mountains peak peaks " +
  "river creek falls island isle isles coast cliff cliffs cave caves mine mines pit crossing landing rest end point camp outpost base dock docks yard works").split(/\s+/));

const FAMILIES = ["fvT", "szS", "bp", "dt", "gk", "mn", "C", "jy"]; // sounds that are easy to confuse (T = th, S = sh, C = ch)
const famOf = new Map(); FAMILIES.forEach((f, i) => { for (const ch of f) famOf.set(ch, i); });
const isVowel = (c) => "aeiou".includes(c);
// lookup tables for the hot loop (skeleton letters are a-z and C S T, all below 128)
const SUB = new Float64Array(128 * 128), GAP = new Float64Array(128);


/** English sound skeleton of one lower-case word (letters only). */
function phonEn(w) {
  let s = w.replace(/^kn/, "n").replace(/^wr/, "r").replace(/^ps/, "s").replace(/^wh/, "w").replace(/^x/, "z");
  s = s.replace(/tch/g, "C").replace(/ch/g, "C").replace(/sh/g, "S").replace(/th/g, "T").replace(/ph/g, "f").replace(/gh(?=[^aeiou]|$)/g, "").replace(/gh/g, "g");
  s = s.replace(/ck/g, "k").replace(/qu/g, "kw").replace(/q/g, "k").replace(/x/g, "ks").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k");
  if (s.length > 3) s = s.replace(/([^aeiouy])e$/, "$1");
  s = s.replace(/^y(?=[aeiou])/, "j").replace(/y/g, "i").replace(/(.)\1+/g, "$1").replace(/[aeiou]{2,}/g, (m) => m[0]);
  return s;
}
/** The softer German reading of the same word (raw lower case, umlauts still there). */
function phonDe(raw) {
  let s = raw.replace(/ä/g, "e").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  s = s.replace(/tsch/g, "C").replace(/sch/g, "S").replace(/ch/g, "x").replace(/ph/g, "f").replace(/th/g, "t").replace(/ck/g, "k").replace(/qu/g, "kf").replace(/q/g, "k");
  s = s.replace(/ie/g, "i").replace(/ei|ai|ay|ey/g, "a").replace(/eu|au/g, "o").replace(/ee/g, "e").replace(/oo/g, "o");
  s = s.replace(/v/g, "f").replace(/w/g, "v").replace(/z/g, "ts").replace(/j/g, "y").replace(/s(?=[aeiouy])/g, "z").replace(/c(?=[eiy])/g, "ts").replace(/c/g, "k");
  s = s.replace(/y/g, "i").replace(/b$/, "p").replace(/d$/, "t").replace(/g$/, "k").replace(/([^aeiou])e$/, "$1");
  return s.replace(/(.)\1+/g, "$1").replace(/[aeiou]{2,}/g, (m) => m[0]);
}

/** Cost of replacing a by b (0 = same sound, 1 = unrelated). */
function subCost(a, b) {
  if (a === b) return 0;
  const va = isVowel(a), vb = isVowel(b);
  if (va && vb) return 0.35;
  if (va !== vb) return 1;
  const fa = famOf.get(a), fb = famOf.get(b);
  if (fa != null && fa === fb) return 0.5;
  if ((a === "h" && !vb) || (b === "h" && !va)) return 0.8;
  return 1;
}
const gapCost = (c) => (isVowel(c) ? 0.7 : c === "h" ? 0.4 : 1);
for (let x = 0; x < 128; x++) { const cx = String.fromCharCode(x); GAP[x] = gapCost(cx); for (let y = 0; y < 128; y++) SUB[x * 128 + y] = subCost(cx, String.fromCharCode(y)); }

/**
 * Weighted edit distance (Damerau: swapping two neighbours costs 1). Three rolling rows, tables for the costs.
 * `limit`: when the distance is certain to be above it the function stops early and returns Infinity (the pairs that are far apart – nearly all of them – cost a few cells).
 */
const ROW = [new Float64Array(64), new Float64Array(64), new Float64Array(64)];
function wdist(a, b, limit = Infinity) {
  const n = Math.min(a.length, 62), m = Math.min(b.length, 62); if (!n) return m; if (!m) return n;
  if (Math.abs(n - m) * 0.4 > limit) return Infinity; // every missing letter costs at least 0.4
  let p2 = ROW[0], p1 = ROW[1], cur = ROW[2];
  p1[0] = 0; for (let j = 1; j <= m; j++) p1[j] = p1[j - 1] + GAP[b.charCodeAt(j - 1)];
  let prevMin = 0;
  for (let i = 1; i <= n; i++) {
    const ca = a.charCodeAt(i - 1), ga = GAP[ca], base = ca << 7; cur[0] = p1[0] + ga; let rowMin = cur[0];
    const caPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    for (let j = 1; j <= m; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = p1[j] + ga; const w = cur[j - 1] + GAP[cb]; if (w < v) v = w;
      const u = p1[j - 1] + (ca === cb ? 0 : SUB[base + cb]); if (u < v) v = u;
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && caPrev === cb) { const t = p2[j - 2] + 1; if (t < v) v = t; }
      cur[j] = v; if (v < rowMin) rowMin = v;
    }
    if (rowMin > limit && prevMin > limit) return Infinity; // later rows only depend on this row and the one before it
    prevMin = rowMin; const t = p2; p2 = p1; p1 = cur; cur = t;
  }
  return p1[m];
}
/** Similarity 0..1; `min` = lowest value that still matters (below it any number below `min` may come back). */
const sim = (a, b, min = 0) => { if (!a.length || !b.length) return 0; const mx = Math.max(a.length, b.length); return 1 - wdist(a, b, (1 - min) * mx + 1e-9) / mx; };
/** Are the words at most one letter apart (one letter changed, added, removed or two neighbours swapped counts as 1 each in plain Levenshtein)? Same answer as `lev(a, b) <= 1` for different words. */
function oneApart(a, b) {
  const n = a.length, m = b.length; if (Math.abs(n - m) > 1) return false;
  let i = 0; while (i < n && i < m && a[i] === b[i]) i++;
  if (n === m) return a.slice(i + 1) === b.slice(i + 1);
  return n > m ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Plural / possessive "s" off (Virells -> Virell), but not Marcus, Thomas, Silas. */
const stem = (w) => (w.length > 4 && /[^aeiouys]s$/.test(w) ? w.slice(0, -1) : w);
const cache = new Map();
/** { titles: [..], words: [{ w, en, de }], generic: [..] }  (memoised) */
function analyze(name) {
  const key = String(name || ""); let r = cache.get(key); if (r) return r;
  const rawWords = key.replace(/['’]s\b/gi, "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const titles = [], words = [], generic = [];
  for (const raw of rawWords) {
    const f = fold(raw.replace(/ß/g, "ss").replace(/[äöü]/g, (c) => ({ ä: "ae", ö: "oe", ü: "ue" })[c]));
    if (STOP.has(f)) continue;
    if (TITLES.has(f)) { titles.push(f); continue; }
    if (GENERIC.has(f)) { generic.push(f); continue; }
    if (f.length < 3) continue;
    const base = stem(fold(raw)); const en = phonEn(base); words.push({ w: base, en, de: phonDe(stem(raw)), shown: stem(raw), rime: rimeOf(en), fam: famOf.has(en[0]) ? famOf.get(en[0]) : -1 });
  }
  r = { titles, words, generic, text: fold(key).replace(/[^a-z]+/g, " ").trim() };
  if (cache.size > 20000) cache.clear(); cache.set(key, r); return r;
}

const rimeOf = (k) => { const m = /[aeiou][^aeiou]*$/.exec(k); return m ? m[0] : k.slice(-2); };
const TIER_ORDER = { same: 0, close: 1, similar: 2 };
const CLOSE_AT = 0.84, SIMILAR_AT = 0.72;

/** Compares two single words: { score, how } or null. */
function compareWords(a, b) {
  if (a.w === b.w) return { score: 1, how: "same" };
  const lenMin = Math.min(a.w.length, b.w.length), lenMax = Math.max(a.w.length, b.w.length);
  if (lenMax - lenMin > 3) return null;
  const letters = lenMax - lenMin > 1 ? 9 : oneApart(a.w, b.w) ? 1 : 9;
  // weak matches need an anchor the ear notices: the same start or the same ending – without one only a score of CLOSE_AT counts, so most pairs can stop early
  const sameStart = a.en[0] === b.en[0] || (a.fam >= 0 && a.fam === b.fam);
  const sameRime = a.rime === b.rime && a.rime.length >= 2;
  const need = sameStart || sameRime ? SIMILAR_AT : CLOSE_AT;
  const en = a.en === b.en ? 1 : sim(a.en, b.en, need); const de = (a.de === b.de ? 1 : sim(a.de, b.de, need / 0.92)) * 0.92;
  const score = Math.max(en, de, letters <= 1 && lenMin >= 4 ? 0.9 : 0);
  if (score < SIMILAR_AT) return null;
  if (score < CLOSE_AT && !sameStart && !sameRime) return null;
  let how = "similar";
  if (letters <= 1 && lenMin >= 4) how = "letter"; else if (a.en === b.en) how = "sound"; else if (en < de && de >= CLOSE_AT) how = "german"; else if (sameRime && !sameStart) how = "rhyme"; else if (sameRime && en >= SIMILAR_AT) how = "rhyme"; else if (score >= CLOSE_AT) how = "sound";
  return { score, how };
}
const REASON = { same: "same name", letter: "one letter apart", sound: "sounds alike", german: "sounds alike (German)", rhyme: "rhymes", similar: "similar sound" };

/**
 * compare(nameA, nameB) -> null | { score, tier, reason }.
 * tier: "same" (identical core name), "close" (hard to tell apart), "similar" (could be mixed up).
 */
function compare(nameA, nameB) {
  const a = analyze(nameA), b = analyze(nameB);
  if (!a.words.length || !b.words.length) return null;
  const sameTitle = a.titles.length && b.titles.length && a.titles.some((t) => b.titles.includes(t));
  let best = null; const multi = a.words.length > 1 && b.words.length > 1;
  const otherPlace = a.generic.length > 0 && b.generic.length > 0 && !a.generic.some((g) => b.generic.includes(g)); // Iron Hold / Iron Gate: two different kinds of place
  for (const x of a.words) for (const y of b.words) {
    const r = compareWords(x, y); if (!r) continue;
    let score = r.score, how = r.how, shared = null;
    if (how === "same") {
      if (multi || otherPlace) { score = 0.78; how = "shares"; shared = x.shown; }
      else if (a.words.length !== b.words.length) { score = 0.93; how = "contains"; shared = x.shown; }
    } else if (multi) score *= 0.9; // "Mara Voss" / "Mara Vorn": the surnames differ in sound only a little, the first name carries more
    if (!best || score > best.score) best = { score, how, shared };
  }
  if (!best) return null;
  let score = best.score; if (sameTitle && score < 1) score = Math.min(0.99, score + 0.05);
  const tier = best.how === "same" ? "same" : score >= CLOSE_AT ? "close" : score >= SIMILAR_AT ? "similar" : null; if (!tier) return null;
  let reason = best.how === "shares" ? `shares the name “${cap(best.shared)}”` : best.how === "contains" ? `“${cap(best.shared)}” is part of the other name` : REASON[best.how] || REASON.similar;
  if (sameTitle) reason += ", same rank";
  if (best.how === "same" && fold(nameA).replace(/[^a-z]/g, "") === fold(nameB).replace(/[^a-z]/g, "")) reason = "identical";
  return { score: Math.round(score * 100) / 100, tier, reason };
}
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/** Stable key of a pair of page ids (for the “this is fine” list). */
const pairKey = (idA, idB) => (String(idA) < String(idB) ? idA + "|" + idB : idB + "|" + idA);

/** Pages whose names are compared: not deleted, a clash type, a real title. */
function candidates(pages, types = CLASH_TYPES) {
  const ok = new Set(types);
  return (pages || []).filter((p) => p && !p.deleted && ok.has(p.type) && p.title && fold(p.title).replace(/[^a-z]/g, "").length >= 3 && fold(p.title).trim() !== "untitled");
}
/** Ancestor ids by placeParent: a city and its district may share a name on purpose. */
function ancestorsOf(pages) {
  const by = new Map((pages || []).map((p) => [p.id, p])); const memo = new Map();
  const up = (id) => { if (memo.has(id)) return memo.get(id); const out = new Set(); memo.set(id, out); let cur = by.get(id), n = 0; while (cur && cur.placeParent && n++ < 40) { out.add(cur.placeParent); cur = by.get(cur.placeParent); } return out; };
  return up;
}

/** Place types: the chain of places a page sits in is what "shares a location" is measured on. */
const PLACE_TYPES = new Set(["universe", "system", "planet", "region", "city", "district", "venue", "location"]);
/** Extra priority for names whose pages are in the same place – those are the ones your players actually meet together. */
const NEAR_BONUS = { place: 0.3, area: 0.22, region: 0.12, planet: 0.06, far: 0.02 };
const NEAR_LABEL = { place: "same place", area: "same area", region: "same region", planet: "same planet", far: "same system" };
/**
 * near(a, b) -> null | { level: place|area|region|planet|far, bonus, place: {id,title}, label }
 * A page's place chain = its own chain of `placeParent`s when it is a place, else the chain of its first Location (`places[0]`).
 * "place": one sits in (or is) the other's place · "area": the same city / district / venue (or deeper) is shared · region / planet / system: only that far up.
 */
function locator(pages) {
  const by = new Map((pages || []).map((p) => [p.id, p])); const memo = new Map();
  const chain = (p) => {
    if (memo.has(p.id)) return memo.get(p.id);
    const out = []; let cur = PLACE_TYPES.has(p.type) ? p : by.get(((p.places || [])[0])); let n = 0;
    while (cur && n++ < 40) { out.unshift(cur.id); cur = cur.placeParent ? by.get(cur.placeParent) : null; }
    memo.set(p.id, out); return out;
  };
  return (a, b) => {
    const A = chain(a), B = chain(b); if (!A.length || !B.length) return null;
    let cp = 0; while (cp < A.length && cp < B.length && A[cp] === B[cp]) cp++; if (!cp) return null;
    const at = by.get(A[cp - 1]); let level;
    if (cp === A.length || cp === B.length) level = "place";
    else level = { city: "area", district: "area", venue: "area", location: "area", region: "region", planet: "planet" }[at.type] || "far";
    return { level, bonus: NEAR_BONUS[level], place: { id: at.id, title: at.title }, label: `${NEAR_LABEL[level]}: ${at.title}` };
  };
}

/**
 * Every clashing pair in the workspace, worst first.
 * pages: [{ id, title, type, placeParent?, deleted? }]; opts: { ignore: [pairKey…], min: "similar"|"close" }.
 * -> [{ a: {id,title,type}, b: {…}, score, tier, reason }]
 */
function scan(pages, opts) { const g = scanSteps(pages, opts, Infinity); let r; do { r = g.next(); } while (!r.done); return r.value; }
/**
 * Same result as scan(), but as a generator that pauses (yield) every `budget` ms so a caller can hand the thread back to the screen in between.
 * scanAsync() below does exactly that.
 */
function* scanSteps(pages, { ignore = [], min = "similar", types = CLASH_TYPES, sort = "near" } = {}, budget = 12) {
  const list = candidates(pages, types); const skip = new Set(ignore); const up = ancestorsOf(pages); const out = []; const lim = TIER_ORDER[min] ?? 2; const near = locator(pages);
  const infos = list.map((p) => analyze(p.title)); let t0 = Date.now();
  for (let i = 0; i < list.length; i++) {
    if (!infos[i].words.length) continue;
    for (let j = i + 1; j < list.length; j++) {
      if (!infos[j].words.length) continue;
      const A = list[i], B = list[j];
      const r = compare(A.title, B.title); if (!r || TIER_ORDER[r.tier] > lim) continue;
      if (skip.size && skip.has(pairKey(A.id, B.id))) continue;
      if (up(A.id).has(B.id) || up(B.id).has(A.id)) continue;
      const nr = near(A, B); out.push({ a: brief(A), b: brief(B), ...r, near: nr, priority: Math.round((r.score + (nr ? nr.bonus : 0)) * 100) / 100 });
    }
    if (budget !== Infinity && Date.now() - t0 > budget) { yield i / list.length; t0 = Date.now(); }
  }
  return out.sort(sort === "sound" ? byTier : byNear);
}
const later = typeof MessageChannel === "function" ? () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); }) : () => new Promise((r) => setTimeout(r, 0));
/** scan() that never blocks for long: works in slices of `budget` ms. `stop()` returning true abandons the work (resolves null). */
async function scanAsync(pages, opts = {}, { budget = 12, stop = () => false, onProgress = null } = {}) {
  const g = scanSteps(pages, opts, budget); let r;
  for (;;) { r = g.next(); if (r.done) return r.value; if (stop()) return null; if (onProgress) onProgress(r.value); await later(); if (stop()) return null; }
}
const byTier = (x, y) => TIER_ORDER[x.tier] - TIER_ORDER[y.tier] || y.score - x.score || (x.a ? x.a.title : x.title).localeCompare(y.a ? y.a.title : y.title);
/** Same place first, then the more alike. Ties fall back to the tier, then the name. */
const byNear = (x, y) => (y.priority ?? y.score) - (x.priority ?? x.score) || byTier(x, y);
const brief = (p) => ({ id: p.id, title: p.title, type: p.type });

/** Groups pairs into clusters of connected pages (Dagon, Dagan, Degan = one cluster). -> [{ members: [{id,title,type}], pairs: [..], worst }] */
function clusters(pairs, { sort = "near" } = {}) {
  const parent = new Map(); const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const info = new Map();
  for (const p of pairs) for (const m of [p.a, p.b]) { if (!parent.has(m.id)) { parent.set(m.id, m.id); info.set(m.id, m); } }
  for (const p of pairs) parent.set(find(p.a.id), find(p.b.id));
  const by = new Map();
  for (const p of pairs) { const r = find(p.a.id); if (!by.has(r)) by.set(r, { ids: new Set(), pairs: [] }); const g = by.get(r); g.ids.add(p.a.id); g.ids.add(p.b.id); g.pairs.push(p); }
  return [...by.values()].map((g) => ({ members: [...g.ids].map((id) => info.get(id)).sort((x, y) => x.title.localeCompare(y.title)), pairs: g.pairs, worst: g.pairs.reduce((m, p) => (TIER_ORDER[p.tier] < TIER_ORDER[m] ? p.tier : m), "similar"), score: Math.max(...g.pairs.map((p) => p.score)), priority: Math.max(...g.pairs.map((p) => p.priority ?? p.score)), near: g.pairs.map((p) => p.near).filter(Boolean).sort((a, b) => b.bonus - a.bonus)[0] || null }))
    .sort((x, y) => (sort === "sound" ? TIER_ORDER[x.worst] - TIER_ORDER[y.worst] || y.score - x.score : y.priority - x.priority || TIER_ORDER[x.worst] - TIER_ORDER[y.worst]));
}

/**
 * Names that look like `name`, for the hint while typing. pages as in scan(); opts: { selfId, ignore, min, limit, extra: [{ title, type?, id? }] }.
 * -> [{ id, title, type, score, tier, reason }] best first.
 */
function similarTo(name, pagesOrCtx, { selfId = null, ignore = [], min = "similar", limit = 8, types = CLASH_TYPES, extra = [], sort = "near" } = {}) {
  const me = analyze(name); if (!me.words.length) return [];
  const ctx = pagesOrCtx && pagesOrCtx.list ? pagesOrCtx : prepare(pagesOrCtx, types);
  const skip = ignore instanceof Set ? ignore : new Set(ignore); const up = ctx.up; const lim = TIER_ORDER[min] ?? 2; const out = [];
  const self = selfId ? ctx.by.get(selfId) || null : null; const near = self ? ctx.near : null;
  for (const p of [...ctx.list, ...extra]) {
    if (selfId && p.id === selfId) continue;
    const r = compare(name, p.title); if (!r || TIER_ORDER[r.tier] > lim) continue;
    if (selfId && p.id && skip.has(pairKey(selfId, p.id))) continue;
    if (selfId && p.id && (up(selfId).has(p.id) || up(p.id).has(selfId))) continue;
    const nr = near && p.id ? near(self, p) : null; out.push({ id: p.id || null, title: p.title, type: p.type || null, ...r, near: nr, priority: Math.round((r.score + (nr ? nr.bonus : 0)) * 100) / 100 });
  }
  return out.sort(sort === "sound" ? byTier : byNear).slice(0, limit);
}
/** What similarTo() needs to know about the workspace, worked out once (keep it as long as no page changed): similarTo(name, prepare(pages), opts). */
function prepare(pages, types = CLASH_TYPES) { return { list: candidates(pages, types), up: ancestorsOf(pages), near: locator(pages), by: new Map((pages || []).map((p) => [p.id, p])) }; }

module.exports = { CLASH_TYPES, PLACE_TYPES, locator, analyze, compare, scan, scanAsync, clusters, similarTo, prepare, pairKey, candidates, phonEn, phonDe };
