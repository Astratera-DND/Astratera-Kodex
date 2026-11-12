/**
 * Toggle lists: toggles WITHOUT a section role ("Ask about the wreck", "The cellar"). On an NPC page each one is a dialogue topic for Kurator,
 * on a location page each one is a section (beat). On NPC pages the toggles written directly inside the Dialog section count as topics too.
 * Every toggle gets a stable key `t_<title>` (`t_ask-about-the-wreck`, doubles get `-2`) so a Kurator edit can find its way back to the same toggle.
 * CommonJS like the other shared modules.
 */
const { textOf } = require("./editor/roles");

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const slugOf = (title) => "t_" + (fold(title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "untitled");
const plain = (n) => n && n.type === "toggle" && !(n.attrs && n.attrs.role);
const assigned = (n) => n && n.type === "toggle" && n.attrs && n.attrs.role === "dialog" && !!n.attrs.who;
/** Nodes without the given ones, at any depth (a copy; untouched branches are shared). */
function without(nodes, drop) { if (!drop || !drop.size) return nodes; return (nodes || []).filter((n) => !drop.has(n)).map((n) => (n.content && n.content.length ? { ...n, content: without(n.content, drop) } : n)); }

/**
 * The toggle-list topics of a page document, in page order: [{ key, title, node, path: [topIndex] | [topIndex, childIndex], container: "page" | "dialog" }].
 * kind: "npc" (also toggles inside the Dialog section) | "location" (top level only). Other kinds have none.
 */
function toggleTopics(doc, kind) {
  const out = [], used = new Map();
  // Dialog sections with a speaker (`who` = an NPC page), wherever they are on the page: each one is its own dialogue topic, handed over with its assignee
  (function walk(node, path) { ((node && node.content) || []).forEach((n, i) => {
    if (assigned(n)) { const title = textOf((n.content || [])[0]).trim(); let key = (n.attrs.kkey && String(n.attrs.kkey)) || "d_" + String(n.attrs.who).replace(/[^a-z0-9]/gi, "").slice(0, 8); const c = (used.get(key) || 0) + 1; used.set(key, c); if (c > 1) key += "-" + c; out.push({ key, title, node: n, path: [...path, i], container: "assigned", who: n.attrs.who }); return; }
    if (n.type === "toggle" || n.type === "columnList" || n.type === "column" || n.type === "callout" || n.type === "blockquote") walk(n, [...path, i]);
  }); })(doc, []);
  if (kind !== "npc" && kind !== "location") return out;
  const add = (node, path, container) => {
    const title = textOf((node.content || [])[0]).trim(); const kk = node.attrs && node.attrs.kkey; // made in Kurator: its own key, never renumbered
    let key = kk || slugOf(title); if (!kk) { const n = (used.get(key) || 0) + 1; used.set(key, n); if (n > 1) key += "-" + n; }
    out.push({ key, title, node, path, container });
  };
  ((doc && doc.content) || []).forEach((n, i) => {
    if (plain(n)) add(n, [i], "page");
    else if (kind === "npc" && n.type === "toggle" && n.attrs && n.attrs.role === "dialog") (n.content || []).forEach((c, j) => { if (j > 0 && plain(c)) add(c, [i, j], "dialog"); });
  });
  return out;
}

/** The body of a toggle (everything after its title line). */
const bodyOf = (node) => (node.content || []).slice(1);

const TEXTY = new Set(["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "callout", "codeBlock", "table", "horizontalRule"]);
/** A page that is only text (no sections, toggles, cards, stat blocks …): its whole text can be replaced from Kurator without losing structure. */
const isPlainDoc = (doc) => ((doc && doc.content) || []).every((n) => TEXTY.has(n.type));
/** Slug for an embedded item: `i_<title>` (doubles are numbered by the caller). */
const itemKey = (title) => "i_" + slugOf(title).slice(2);

module.exports = { without, assigned, slugOf, toggleTopics, bodyOf, isPlainDoc, itemKey, TEXTY };
