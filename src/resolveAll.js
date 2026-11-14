/**
 * "Resolve" on raw text, the pure part (works on ProseMirror JSON blocks; the editor glue lives in renderer/editor/resolve.js):
 *   explode(blocks)    one paragraph with line breaks (Shift+Enter) whose lines are "Alter: 130", "Historie:" or a quotation → one paragraph per line
 *   structure(blocks)  on an NPC page "Alter: 130 Jahre" / "Rasse: Stormborn" lines leave the text and come back as { age, race };
 *                      a line that names a section ("Historie:", "Geheimnisse", "Lebensdauer: 250 Jahre") plus everything below it up to the next
 *                      section line becomes a section toggle with that role.
 * CommonJS like the other shared modules.
 */
const { ROLES, roleOfTitle, textOf } = require("./editor/roles");
const QT = require("./quotes");
const LS = require("./lifespan");

const FIELD_RE = /^(alter|age|rasse|race|volk|spezies|species)\s*[:=]\s*(.*)$/i;
const AGE_KEYS = new Set(["alter", "age"]);
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
const trimValue = (s) => clean(s).replace(/[\s,;.]+$/, "");

/** Length of an inline node in the flat text used to find the colon: text = its length, anything else (a mention …) counts as one character. */
const inlineLen = (n) => (n.type === "text" ? (n.text || "").length : n.type === "hardBreak" ? 1 : 1);
const flatOf = (content) => (content || []).map((n) => (n.type === "text" ? n.text || "" : n.type === "hardBreak" ? "\n" : "￼")).join("");
/** Split inline content at a character offset: [before, after] (text nodes are cut, marks stay). */
function splitInline(content, offset) {
  const before = [], after = []; let at = 0;
  for (const n of content || []) {
    const len = inlineLen(n);
    if (at + len <= offset) before.push(n);
    else if (at >= offset) after.push(n);
    else { before.push({ ...n, text: n.text.slice(0, offset - at) }); after.push({ ...n, text: n.text.slice(offset - at) }); }
    at += len;
  }
  return [before, after];
}
const trimInline = (content) => {
  const out = (content || []).filter((n) => !(n.type === "text" && !n.text)); if (!out.length) return out;
  const f = out[0]; if (f.type === "text") out[0] = { ...f, text: f.text.replace(/^\s+/, "") };
  const l = out[out.length - 1]; if (l.type === "text") out[out.length - 1] = { ...l, text: l.text.replace(/\s+$/, "") };
  return out.filter((n) => !(n.type === "text" && !n.text));
};
const para = (content) => ({ type: "paragraph", ...(content && content.length ? { content } : {}) });
const isEmptyPara = (b) => b && b.type === "paragraph" && !textOf(b).trim() && !(b.content || []).some((n) => n.type !== "text" && n.type !== "hardBreak");

/** A line that names a section: { role, title (inline), rest (inline) } or null. `role` ids are those of src/editor/roles.js (custom roles can be passed). */
function sectionLine(b, roles = ROLES) {
  if (!b || b.type !== "paragraph") return null;
  const flat = flatOf(b.content); if (flat.includes("\n")) return null;
  const text = flat.trim(); if (!text || text.length > 200) return null;
  const colon = flat.indexOf(":");
  if (colon > 0 && colon <= 40) {
    const role = roleOfTitle(flat.slice(0, colon), roles, { exact: true }); if (!role) return null;
    const [t, rest] = splitInline(b.content, colon + 1);
    return { role, title: trimInline(splitInline(t, colon)[0]), rest: trimInline(rest) };
  }
  if (text.length > 40 || /[.!?]$/.test(text)) return null;
  const role = roleOfTitle(text, roles, { exact: true }); return role ? { role, title: trimInline(b.content), rest: [] } : null;
}

/** Lines of a paragraph (split at hard breaks) as inline arrays. */
function linesOf(b) {
  const out = [[]]; for (const n of b.content || []) { if (n.type === "hardBreak") out.push([]); else out[out.length - 1].push(n); } return out;
}
/** Does one line (inline array) read like something the structure step handles? */
function structural(inline, roles) {
  const p = para(inline); const t = clean(textOf(p)); if (!t) return false;
  return FIELD_RE.test(t) || !!sectionLine(p, roles) || QT.unquote(t) != null;
}
/** Paragraphs with hard breaks whose lines are fields / section titles / quotations become one paragraph per line. */
function explode(blocks, roles = ROLES) {
  const out = []; let changed = false;
  for (const b of blocks) {
    if (b.type === "paragraph" && (b.content || []).some((n) => n.type === "hardBreak")) {
      const ls = linesOf(b);
      if (ls.some((l) => structural(l, roles))) { for (const l of ls) { const c = trimInline(l); if (c.length) out.push(para(c)); } changed = true; continue; }
    }
    out.push(b);
  }
  return { blocks: out, changed };
}

/**
 * opts: { isNpc, roles, findRace(text) → { id, title } | null }
 * Returns { blocks, age, race, unknownRace, sections: [{ role, title }], changed }.
 */
function structure(blocks, opts = {}) {
  const roles = opts.roles || ROLES; const res = { blocks, age: null, race: null, unknownRace: null, sections: [], changed: false };
  let src = blocks;
  // 1. Alter / Rasse lines of an NPC leave the text (the fields at the top hold them)
  if (opts.isNpc) {
    const keep = [];
    for (const b of src) {
      const m = b.type === "paragraph" ? FIELD_RE.exec(clean(textOf(b))) : null; if (!m) { keep.push(b); continue; }
      const value = trimValue(m[2]); const isAge = AGE_KEYS.has(m[1].toLowerCase());
      if (!value) { keep.push(b); continue; }
      if (isAge) { const n = LS.parseAge(value); if (n == null || res.age != null) { keep.push(b); continue; } res.age = String(n); res.changed = true; continue; }
      const race = opts.findRace ? opts.findRace(value) : null;
      if (race && !res.race) { res.race = race; res.changed = true; continue; }
      if (!race) res.unknownRace = value;
      keep.push(b);
    }
    src = keep;
  }
  // 2. section lines + everything below them
  const out = []; let i = 0;
  while (i < src.length) {
    const b = src[i]; const s = sectionLine(b, roles);
    if (!s) { out.push(b); i++; continue; }
    const body = []; if (s.rest.length) body.push(para(s.rest));
    let j = i + 1;
    while (j < src.length && !sectionLine(src[j], roles) && src[j].type !== "heading" && src[j].type !== "horizontalRule" && !(src[j].type === "toggle" && src[j].attrs && src[j].attrs.role)) { body.push(src[j]); j++; }
    while (body.length && isEmptyPara(body[0])) body.shift(); while (body.length && isEmptyPara(body[body.length - 1])) body.pop();
    if (!body.length) body.push(para([]));
    out.push({ type: "toggle", attrs: { open: true, level: 0, role: s.role }, content: [para(s.title), ...body] });
    res.sections.push({ role: s.role, title: clean(textOf(para(s.title))) }); res.changed = true; i = j;
  }
  res.blocks = out; return res;
}

module.exports = { explode, structure, sectionLine, FIELD_RE };
