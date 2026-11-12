/**
 * Offline name suggestions: a small character n-gram (Markov) model trained on the names a folk already has, so new names sound like them.
 * Deterministic for a given seed (tests, "give me more" = next seed). No network, no dependencies. CommonJS like the other shared modules.
 */
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/** mulberry32: tiny seeded random number generator -> () => [0, 1). */
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const START = "\u0002", END = "\u0003";
/** The words of the training names (a name with several words contributes every word). */
const wordsOf = (name) => String(name).split(/\s+/).map((w) => w.replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, "")).filter((w) => w.length >= 2);

/** Transition table: for each context of `order` characters the characters that followed it (with repeats = weights). */
function train(words, order = 2) {
  const t = new Map(); const add = (ctx, ch) => { let a = t.get(ctx); if (!a) t.set(ctx, (a = [])); a.push(ch); };
  for (const w of words) {
    const s = START.repeat(order) + w.toLowerCase() + END;
    for (let i = order; i < s.length; i++) for (let o = order; o >= 1; o--) add(s.slice(i - o, i), s[i]);
  }
  return t;
}
const pick = (arr, r) => arr[Math.floor(r() * arr.length)];

function makeWord(model, order, r, minLen, maxLen) {
  let s = START.repeat(order);
  for (let guard = 0; guard < 40; guard++) {
    let next; for (let o = order; o >= 1 && !next; o--) { const a = model.get(s.slice(-o)); if (a && a.length) next = pick(a, r); }
    if (!next) return null; if (next === END) break; s += next;
  }
  const w = s.replace(new RegExp(START, "g"), "").replace(new RegExp(END, "g"), ""); return w.length >= minLen && w.length <= maxLen ? w : null;
}
const cap = (w) => w.replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

/**
 * suggest(names, { count = 12, seed = 1, avoid = [] }) -> { names: [string], reason: null | "few" }
 * names: the training names (strings). Words that already exist (training or avoid) are never suggested. With fewer than 5 usable words: reason "few".
 */
function suggest(names, { count = 12, seed = 1, avoid = [] } = {}) {
  const list = (names || []).map(String).filter((x) => x.trim()); const words = list.flatMap(wordsOf);
  if (new Set(words.map(fold)).size < 5) return { names: [], reason: "few" };
  const multi = list.filter((x) => wordsOf(x).length > 1).length > list.length / 2; // "Mara Voss" style lists get two words
  const order = words.length > 60 ? 3 : 2; const model = train(words, order); const r = rng(seed);
  const lens = words.map((w) => w.length); const minLen = Math.max(3, Math.min(...lens) - 1), maxLen = Math.max(...lens) + 2;
  const taken = new Set([...list, ...avoid].map(fold)); const known = new Set(words.map(fold)); const out = []; const seen = new Set();
  for (let tries = 0; tries < count * 80 && out.length < count; tries++) {
    const parts = []; for (let k = 0; k < (multi ? 2 : 1); k++) { const w = makeWord(model, order, r, minLen, maxLen); if (!w) { parts.length = 0; break; } parts.push(w); }
    if (!parts.length) continue;
    const name = cap(parts.join(" ")); const key = fold(name);
    if (taken.has(key) || seen.has(key) || parts.some((p) => known.has(fold(p))) || /(.)\1\1/.test(key)) continue; // a copy of an existing word, or "aaa"
    seen.add(key); out.push(name);
  }
  return { names: out, reason: out.length ? null : "few" };
}

module.exports = { suggest, rng, train, wordsOf, fold };
