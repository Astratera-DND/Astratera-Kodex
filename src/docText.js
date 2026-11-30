/**
 * Helpers that read a document (ProseMirror JSON) without needing a browser:
 * plain text for search, and an inventory of what a document contains (used by the importer's
 * fidelity check and by the "what is in this page" statistics).
 */

const { statBlockText } = require("./statblock");

const BLOCK_BREAK = new Set(["paragraph", "heading", "listItem", "taskItem", "toggle", "blockquote", "tableRow", "callout", "column", "codeBlock"]);

/** Plain text of a document. Block boundaries become newlines. */
function docText(node) {
  let out = "";
  (function walk(n) {
    if (!n) return;
    if (n.type === "text") { out += n.text; return; }
    if (n.type === "hardBreak") { out += "\n"; return; }
    if (n.type === "pageMention") { out += n.attrs.label || ""; return; }
    if (n.type === "formula") { out += (n.attrs && n.attrs.text) || ""; return; }
    if (n.type === "cultureRef") { out += n.attrs.title || ""; return; }
    if (n.type === "image") { out += n.attrs.caption || ""; }
    if (n.type === "pageLink" || n.type === "pageCard") { out += n.attrs.title || ""; }
    if (n.type === "statBlock") { out += statBlockText(n.attrs && n.attrs.data) + "\n"; return; }
    for (const c of n.content || []) walk(c);
    if (BLOCK_BREAK.has(n.type)) out += "\n";
  })(node);
  return out;
}

/** Count node and mark types in a document. */
function inventory(doc) {
  const inv = { nodes: {}, marks: {} };
  (function walk(n) {
    if (!n) return;
    inv.nodes[n.type] = (inv.nodes[n.type] || 0) + 1;
    for (const m of n.marks || []) inv.marks[m.type] = (inv.marks[m.type] || 0) + 1;
    for (const c of n.content || []) walk(c);
  })(doc);
  return inv;
}

/** Remove all whitespace, so two texts can be compared for content and order only. */
function squash(s) { return String(s).replace(/[\s ​]+/g, ""); }

module.exports = { docText, inventory, squash };
