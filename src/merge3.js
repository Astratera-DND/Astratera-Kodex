/**
 * Three-way merge of JSON values (sync of a page / settings that changed on both sides since the last sync).
 *   merge3(base, a, b, { prefer: "a" | "b" })  →  { value, conflicts: [path…] }
 * - objects: per key; arrays of objects that all have a string `id`: per id (order of `a`, new items of `b` appended);
 *   any other array (the blocks of a page): a diff3 on its items – changes in different places are both kept, insertions at the same
 *   place are both kept, the same place changed differently is a conflict (the `prefer` side wins and the path is reported).
 * - `updatedAt` keeps the later value. Anything else changed on both sides differently is a conflict (`prefer` wins).
 * `undefined` means "absent" (a deleted key / item).  CommonJS like the other shared modules.
 */
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function deepEq(x, y) {
  if (x === y) return true; if (typeof x !== typeof y || x == null || y == null) return false;
  if (Array.isArray(x)) { if (!Array.isArray(y) || x.length !== y.length) return false; for (let i = 0; i < x.length; i++) if (!deepEq(x[i], y[i])) return false; return true; }
  if (isObj(x)) { if (!isObj(y)) return false; const kx = Object.keys(x).filter((k) => x[k] !== undefined), ky = Object.keys(y).filter((k) => y[k] !== undefined); if (kx.length !== ky.length) return false; for (const k of kx) if (!deepEq(x[k], y[k])) return false; return true; }
  return false;
}
const hasIds = (arr) => Array.isArray(arr) && arr.length > 0 && arr.every((x) => isObj(x) && typeof x.id === "string") && new Set(arr.map((x) => x.id)).size === arr.length;

/** LCS table based edit script of `base` → `side`: hunks { s, e, items } = base[s..e) replaced by items. */
function hunksOf(base, side) {
  const n = base.length, m = side.length; if (n * m > 4_000_000) return null;
  const W = m + 1; const L = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * W + j] = deepEq(base[i], side[j]) ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const hunks = []; let i = 0, j = 0, cur = null;
  const flush = () => { if (cur) { hunks.push(cur); cur = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && deepEq(base[i], side[j])) { flush(); i++; j++; }
    else if (j < m && (i >= n || L[i * W + j + 1] >= L[(i + 1) * W + j])) { if (!cur) cur = { s: i, e: i, items: [] }; cur.items.push(side[j]); j++; }
    else { if (!cur) cur = { s: i, e: i, items: [] }; cur.e = i + 1; i++; }
  }
  flush(); return hunks;
}
/** diff3 of sequences. Returns { value, conflicts: n }. */
function mergeSeq(base, a, b, prefer) {
  const ha = hunksOf(base, a), hb = hunksOf(base, b);
  if (!ha || !hb) return { value: prefer === "b" ? b : a, conflicts: 1 };
  const out = []; let pos = 0, ia = 0, ib = 0, conflicts = 0;
  const take = (h) => { while (pos < h.s) out.push(base[pos++]); };
  while (ia < ha.length || ib < hb.length) {
    const x = ha[ia], y = hb[ib];
    if (x && y && deepEq(x, y)) { take(x); out.push(...x.items); pos = x.e; ia++; ib++; continue; } // the same change on both sides
    if (x && (!y || x.e <= y.s)) { take(x); out.push(...x.items); pos = x.e; ia++; continue; } // a first (also: both inserted at the same place → both kept, a then b)
    if (y && (!x || y.e <= x.s)) { take(y); out.push(...y.items); pos = y.e; ib++; continue; }
    // a real overlap: one side wins, the other one is reported
    const s = Math.min(x.s, y.s), e = Math.max(x.e, y.e); while (pos < s) out.push(base[pos++]);
    out.push(...(prefer === "b" ? y : x).items); pos = e; ia++; ib++; conflicts++;
    while (ha[ia] && ha[ia].s < e) ia++; while (hb[ib] && hb[ib].s < e) ib++;
  }
  while (pos < base.length) out.push(base[pos++]);
  return { value: out, conflicts };
}

function merge3(base, a, b, opts = {}, path = "") {
  const prefer = opts.prefer === "b" ? "b" : "a"; const conflicts = [];
  const rec = (bs, x, y, p) => {
    if (deepEq(x, y)) return x;
    if (deepEq(bs, x)) return y;
    if (deepEq(bs, y)) return x;
    const key = p.split(".").pop();
    if (key === "updatedAt" && typeof x === "string" && typeof y === "string") return x > y ? x : y;
    if (isObj(x) && isObj(y)) {
      const bo = isObj(bs) ? bs : {}; const out = {}; const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      for (const k of Object.keys(bo)) keys.add(k);
      // keep the key order of `a`, then `b`
      const order = [...Object.keys(x), ...Object.keys(y).filter((k) => !(k in x)), ...[...keys].filter((k) => !(k in x) && !(k in y))];
      for (const k of order) { const v = rec(bo[k], x[k], y[k], p ? p + "." + k : k); if (v !== undefined) out[k] = v; }
      return out;
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      const ba = Array.isArray(bs) ? bs : [];
      if (hasIds(x) && hasIds(y) && (ba.length === 0 || hasIds(ba))) {
        const bm = new Map(ba.map((i) => [i.id, i])), ym = new Map(y.map((i) => [i.id, i])), xm = new Map(x.map((i) => [i.id, i])); const out = [];
        for (const it of x) { // order of a
          if (ym.has(it.id)) out.push(rec(bm.get(it.id), it, ym.get(it.id), p + "[" + it.id + "]"));
          else if (bm.has(it.id)) { if (!deepEq(bm.get(it.id), it)) out.push(it); /* b deleted it, a changed it: keep the change */ } else out.push(it); // new in a
        }
        y.forEach((it, k) => { // new in b (or a deleted it, b changed it): placed after the item before it in b
          if (xm.has(it.id) || (bm.has(it.id) && deepEq(bm.get(it.id), it))) return;
          let at = 0; for (let q = k - 1; q >= 0; q--) { const f = out.findIndex((o) => o.id === y[q].id); if (f >= 0) { at = f + 1; break; } }
          out.splice(at, 0, it);
        });
        return out;
      }
      const r = mergeSeq(ba, x, y, prefer); if (r.conflicts) conflicts.push(p || "(root)"); return r.value;
    }
    conflicts.push(p || "(root)"); return prefer === "b" ? y : x; // atoms changed differently, or deleted on one side and changed on the other
  };
  const value = rec(base, a, b, path); return { value, conflicts };
}

module.exports = { merge3, deepEq, mergeSeq, hunksOf };
