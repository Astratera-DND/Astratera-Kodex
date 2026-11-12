/**
 * Spoken lines: a paragraph that is one quotation – "Ask the wreck.", „Ask the wreck.“, “Ask the wreck.”, «Ask the wreck.», »Ask the wreck.« –
 * counts as dialog of the NPC whose page it is on (the Kurator export puts it into the dialogue topic, "Resolve selection" can move it
 * into a Dialog section). Only whole paragraphs count: `"Hello," she said.` is narration. CommonJS like the other shared modules.
 */
const { textOf } = require("./editor/roles");

const OPEN = "\"„“”«»‘‚'";
const CLOSE = "\"“”«»‘’'";
/** The text without its quotes when `text` is exactly one quotation (or several in a row), else null. */
function unquote(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim(); if (t.length < 3) return null;
  if (!OPEN.includes(t[0]) || !CLOSE.includes(t[t.length - 1])) return null;
  const MARKS = /["„“”«»]/;
  const inner = t.slice(1, -1).trim(); if (!inner) return null;
  if (!MARKS.test(inner)) return inner;
  // "Yes." "No." – quotations side by side are still only spoken lines; a quote mark followed by narration (“Stop,” he said, “or …”) is not
  if (/^(?:["„“«»][^"„“”«»]+["“”«»]\s*)+$/.test(t)) return inner;
  return null;
}
/** A quote block (Notion's "Quote", typed `" ` in the editor) made of plain paragraphs: its text, else null. A quote block is spoken dialog just like a quoted paragraph. */
function blockQuoteText(node) {
  if (!node || node.type !== "blockquote") return null; const kids = node.content || [];
  if (!kids.length || !kids.every((k) => k.type === "paragraph")) return null;
  const t = kids.map(textOf).join(" ").replace(/\s+/g, " ").trim(); return t || null;
}
/** The quotation a block holds (a paragraph in quotation marks, or a quote block), else null. */
function quoteOf(node) {
  if (node && node.type === "blockquote") { const t = blockQuoteText(node); if (t == null) return null; const u = unquote(t); return u != null ? u : t; }
  return node && node.type === "paragraph" ? unquote(textOf(node)) : null;
}
/** The spoken line as a plain paragraph: a paragraph stays, a quote block becomes one paragraph (its paragraphs joined by a space). */
function lineNode(node) {
  if (!node || node.type !== "blockquote") return node;
  const content = []; (node.content || []).forEach((k, i) => { if (i && content.length) content.push({ type: "text", text: " " }); content.push(...(k.content || [])); });
  return { type: "paragraph", ...(content.length ? { content } : {}) };
}
/** The line as written (with its quote marks), normalised whitespace. */
const lineOf = (node) => (quoteOf(node) == null ? null : textOf(lineNode(node)).replace(/\s+/g, " ").trim());
/** Compare two lines regardless of quote style and case. */
const key = (s) => String(s || "").replace(/["“”„«»‘’‚']/g, "").replace(/\s+/g, " ").trim().toLowerCase();

const isDialogSection = (n) => n && n.type === "toggle" && n.attrs && n.attrs.role === "dialog";
/** Text of a node tree (for duplicate checks). */
const flat = (n) => (n.text != null ? n.text : (n.content || []).map(flat).join(" "));

/**
 * A copy of `doc` with the spoken lines `paras` (paragraph nodes) added to its Dialog section as bullets – the section is created when the page has none.
 * Lines the section already has (same words, whatever the quote marks) are not added twice. Returns { doc, added }.
 */
function addDialog(doc, paras) {
  const content = (doc && doc.content ? doc.content : []).slice(); const i = content.findIndex(isDialogSection);
  const have = i >= 0 ? key(flat(content[i])) : ""; const fresh = []; const seen = new Set();
  for (const p of paras) { const k = key(flat(p)); if (!k || seen.has(k) || (have && have.includes(k))) continue; seen.add(k); fresh.push(p); }
  if (!fresh.length) return { doc, added: 0 };
  const items = fresh.map((p) => ({ type: "listItem", content: [p] }));
  if (i < 0) { content.push({ type: "toggle", attrs: { open: true, role: "dialog", level: 0 }, content: [{ type: "paragraph", content: [{ type: "text", text: "Dialog" }] }, { type: "bulletList", content: items }] }); return { doc: { ...doc, content }, added: fresh.length }; }
  const sec = content[i]; const kids = (sec.content || []).slice(); const last = kids[kids.length - 1];
  if (last && last.type === "bulletList") kids[kids.length - 1] = { ...last, content: [...(last.content || []), ...items] };
  else if (last && last.type === "paragraph" && !flat(last).trim() && kids.length > 1) kids[kids.length - 1] = { type: "bulletList", content: items }; // the empty line a new section starts with
  else kids.push({ type: "bulletList", content: items });
  content[i] = { ...sec, content: kids }; return { doc: { ...doc, content }, added: fresh.length };
}

module.exports = { unquote, quoteOf, lineNode, blockQuoteText, lineOf, key, addDialog, isDialogSection };
