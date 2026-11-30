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

const isDialog = (n) => n && n.type === "toggle" && n.attrs && n.attrs.role === "dialog";
const isPlace = (kind) => kind === "location" || kind === "encounter";
const DIVE = new Set(["toggle", "columnList", "column", "callout", "blockquote"]);
/** A Dialog section with nothing in it but empty lines. */
const emptyBody = (n) => (n.content || []).slice(1).every((c) => c.type === "paragraph" && !(c.content || []).some((x) => x.type !== "text" || (x.text || "").trim()));
const sha8 = (s) => require("crypto").createHash("sha1").update(String(s)).digest("hex").slice(0, 8);
/**
 * The Dialog sections of a page document, in page order: { list: [{ key, title, node, path, top, who }], doc }.
 *  - place = false (NPC pages …): only sections with a speaker; `doc` is the document unchanged.
 *  - place = true (location, encounter): EVERY Dialog section, with or without a speaker; `doc` is a copy in which each of them is replaced by a
 *    marker block { type: "dialogMarker", attrs: { key, who } } at the very position it has on the page (the lines travel as their own topic, never in the parent's text).
 * `key` = the section's own stable key (`kkey`, d_…), else d_ + the speaker, else (no speaker, never given a key) a hash of the page id and the order. `top` = index of the top-level block it sits in.
 */
function scanDialogs(doc, { place = false, pageId = "" } = {}) {
  const list = [], used = new Map();
  const keyOf = (n) => { const base = (n.attrs.kkey && String(n.attrs.kkey)) || (n.attrs.who ? "d_" + String(n.attrs.who).replace(/[^a-z0-9]/gi, "").slice(0, 8) : "d_" + sha8(pageId + ":" + list.length)); const c = (used.get(base) || 0) + 1; used.set(base, c); return c > 1 ? base + "-" + c : base; };
  const walk = (nodes, path, top) => (nodes || []).map((n, i) => {
    const p = [...path, i], t = path.length ? top : i;
    if (place && isDialog(n) && emptyBody(n)) return { type: "paragraph" }; // nothing said yet: no topic, no marker (an empty line keeps every index)
    if (isDialog(n) && (place || n.attrs.who)) {
      const key = keyOf(n); list.push({ key, title: textOf((n.content || [])[0]).trim(), node: n, path: p, top: t, who: n.attrs.who || null });
      if (place) return { type: "dialogMarker", attrs: { key, who: n.attrs.who || null } };
    }
    if (DIVE.has(n.type) && n.content) return { ...n, content: walk(n.content, p, t) };
    return n;
  });
  const content = walk((doc && doc.content) || [], [], 0);
  return { list, doc: place ? { ...doc, content } : doc };
}

/**
 * The toggle-list topics of a page document, in page order: [{ key, title, node, path: [topIndex] | [topIndex, childIndex], container: "page" | "dialog" }].
 * kind: "npc" (also toggles inside the Dialog section) | "location" (top level only). Other kinds have none.
 */
function toggleTopics(doc, kind, { pageId = "" } = {}) {
  const out = [], used = new Map();
  // Dialog sections: on an NPC page the ones with a speaker (`who` = an NPC page), on a place (location, encounter) every one – each is its own dialogue topic, handed over with its assignee (null = nobody set)
  for (const d of scanDialogs(doc, { place: isPlace(kind), pageId }).list) { used.set(d.key, 1); out.push({ key: d.key, title: d.title, node: d.node, path: d.path, container: "assigned", who: d.who }); }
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

module.exports = { without, assigned, scanDialogs, isDialog, isPlace, slugOf, toggleTopics, bodyOf, isPlainDoc, itemKey, TEXTY };
