/**
 * Readable differences between two versions of a file, for the sync preview ("what exactly changed, on which page").
 *   docLines(doc)            a page's text as lines with the section each belongs to
 *   diffPages(a, b)          { fields: [{ field, before, after }], hunks: [{ ctx, before:[…], removed:[…], added:[…], after:[…] }], total }
 *   diffJson(a, b)           for settings / ideas / timelines …: [{ path, op: "added"|"removed"|"changed", before, after }]
 * Pure; works on parsed JSON. CommonJS like the other shared modules.
 */
const { hunksOf, deepEq } = require("./merge3");

const short = (s, n = 160) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const hash = (o) => { const s = JSON.stringify(o) || ""; let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

function inline(n) {
  if (!n) return "";
  if (n.type === "text") return n.text || "";
  if (n.type === "hardBreak") return " ⏎ ";
  if (n.type === "pageMention") return "@" + ((n.attrs && n.attrs.label) || "page");
  return (n.content || []).map(inline).join("");
}
const attr = (n, k) => (n.attrs && n.attrs[k]) || "";
function atomLabel(n) {
  const a = n.attrs || {};
  switch (n.type) {
    case "statBlock": return `[Stat block${a.data && a.data.name ? ": " + a.data.name : ""}] #${hash(a.data)}`;
    case "pageCard": return `[Page card: ${a.title || a.id}${a.mode ? " (" + a.mode + ")" : ""}]`;
    case "pageLink": return `[Link to ${a.title || a.id}]`;
    case "sharedBlock": return `[Synced block ${short(a.id, 8)}]`;
    case "timelineEvent": return `[Timeline event ${short(a.eventId, 8)}]`;
    case "databaseView": return `[Database view ${a.title || ""}]`;
    case "image": return `[Image ${a.caption ? a.caption + " – " : ""}${short(a.src, 50)}]`;
    case "horizontalRule": return "────────";
    default: return `[${n.type}${a.title ? ": " + a.title : a.label ? ": " + a.label : a.src ? ": " + short(a.src, 40) : ""}] #${hash(a)}`;
  }
}
const TEXTY = new Set(["paragraph", "heading", "codeBlock"]);

/** [{ text, ctx }] – one line per paragraph / list item / table row …, `ctx` = the section (toggle) or heading it sits in. */
function docLines(doc) {
  const out = []; let heading = "";
  const push = (text, ctx) => { if (text !== "") out.push({ text, ctx: ctx || heading || "" }); };
  const walk = (n, ctx, depth) => {
    if (!n) return;
    if (TEXTY.has(n.type)) { const t = inline(n).trim(); if (n.type === "heading") { heading = t; push("# " + t, ""); } else if (t) push(t, ctx); return; }
    switch (n.type) {
      case "bulletList": case "orderedList": case "taskList": (n.content || []).forEach((li, i) => { const kids = li.content || []; const first = kids.find((k) => TEXTY.has(k.type)); const label = (n.type === "orderedList" ? `${i + 1}. ` : n.type === "taskList" ? (li.attrs && li.attrs.checked ? "☑ " : "☐ ") : "• "); push("  ".repeat(depth) + label + (first ? inline(first).trim() : ""), ctx); kids.filter((k) => k !== first).forEach((k) => walk(k, ctx, depth + 1)); }); return;
      case "toggle": { const kids = n.content || []; const title = inline(kids[0]).trim(); const role = n.attrs && n.attrs.role ? ` (${n.attrs.role})` : ""; push("▸ " + title + role, ctx); kids.slice(1).forEach((k) => walk(k, title || ctx, depth)); return; }
      case "blockquote": case "callout": (n.content || []).forEach((k) => { const t = TEXTY.has(k.type) ? inline(k).trim() : ""; if (t) push((n.type === "callout" ? "💡 " : "❝ ") + t, ctx); else walk(k, ctx, depth); }); return;
      case "table": (n.content || []).forEach((row) => push("| " + (row.content || []).map((c) => short(inline(c), 60)).join(" | "), ctx)); return;
      case "column": case "columnList": case "columns": (n.content || []).forEach((k) => walk(k, ctx, depth)); return;
      default: if (n.content && n.content.length && !["statBlock", "pageCard", "databaseView"].includes(n.type)) { n.content.forEach((k) => walk(k, ctx, depth)); return; } push(atomLabel(n), ctx);
    }
  };
  for (const b of (doc && doc.content) || []) walk(b, "", 0);
  return out;
}

const FIELD_SKIP = new Set(["doc", "updatedAt", "createdAt", "id", "kind", "v", "version"]);
const fieldText = (v) => {
  if (v == null || v === "") return "–";
  if (Array.isArray(v)) return v.length ? v.map((x) => (x && typeof x === "object" ? short(x.label || x.title || x.name ? (x.name ? x.name + ": " : "") + (x.label || x.title || x.value || x.id || "") : JSON.stringify(x), 60) : String(x))).join(", ") : "–";
  if (typeof v === "object") return short(JSON.stringify(v), 100);
  return short(v, 100);
};
function diffFields(a, b) {
  const out = []; const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) { if (FIELD_SKIP.has(k)) continue; if (!deepEq((a || {})[k], (b || {})[k])) { const x = fieldText((a || {})[k]), y = fieldText((b || {})[k]); if (x !== y) out.push({ field: k, before: x, after: y }); } }
  return out;
}
/** Differences of a page: changed fields (title, tags, properties …) and the changed text with a little context. `a` = before (may be null for a new page). */
function diffPages(a, b) {
  const fields = diffFields(a || {}, b || {});
  const la = docLines(a && a.doc), lb = docLines(b && b.doc); const ka = la.map((l) => l.ctx + "\u0001" + l.text), kb = lb.map((l) => l.ctx + "\u0001" + l.text);
  const hunks = hunksOf(ka, kb); let total = 0; const out = [];
  if (!hunks) return { fields, hunks: [], total: Math.abs(la.length - lb.length), tooLarge: true };
  for (const h of hunks) {
    const removed = la.slice(h.s, h.e).map((l) => l.text), added = h.items.map((k) => k.split("\u0001")[1]); total += removed.length + added.length;
    const ctx = (h.items.length ? lb[lb.findIndex((_, i) => kb.slice(i, i + h.items.length).every((x, q) => x === h.items[q]))] : la[h.s]) || la[h.s] || {};
    // where does the change sit? the section of the first changed line
    const sec = (h.items.length ? (kb.indexOf(h.items[0]) >= 0 ? lb[kb.indexOf(h.items[0])].ctx : "") : (la[h.s] ? la[h.s].ctx : "")) || ctx.ctx || "";
    out.push({ ctx: sec, before: la.slice(Math.max(0, h.s - 1), h.s).map((l) => l.text), removed, added, after: la.slice(h.e, h.e + 1).map((l) => l.text) });
  }
  return { fields, hunks: out, total };
}

const label = (o) => (o && typeof o === "object" ? o.title || o.name || o.label || o.text || o.id || "" : "");
/** Generic JSON differences (settings, ideas, timelines …): [{ path, op, before, after }] – at most `limit`. */
function diffJson(a, b, limit = 80) {
  const out = [];
  const val = (v) => (v === undefined ? "–" : typeof v === "object" && v !== null ? short(label(v) || JSON.stringify(v), 120) : short(v, 120));
  const rec = (x, y, p) => {
    if (out.length >= limit || deepEq(x, y)) return;
    if (Array.isArray(x) && Array.isArray(y) && x.every((i) => i && typeof i === "object" && typeof i.id === "string") && y.every((i) => i && typeof i === "object" && typeof i.id === "string")) {
      const xm = new Map(x.map((i) => [i.id, i])), ym = new Map(y.map((i) => [i.id, i]));
      for (const [id, it] of ym) if (!xm.has(id)) out.push({ path: p, op: "added", after: val(it) });
      for (const [id, it] of xm) if (!ym.has(id)) out.push({ path: p, op: "removed", before: val(it) });
      for (const [id, it] of ym) if (xm.has(id) && !deepEq(xm.get(id), it)) rec(xm.get(id), it, p + " › " + (short(label(it), 40) || id));
      return;
    }
    if (x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y)) { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) rec(x[k], y[k], p ? p + " › " + k : k); return; }
    out.push({ path: p || "(file)", op: x === undefined ? "added" : y === undefined ? "removed" : "changed", before: val(x), after: val(y) });
  };
  rec(a, b, ""); return out;
}

module.exports = { docLines, diffPages, diffJson, diffFields };
