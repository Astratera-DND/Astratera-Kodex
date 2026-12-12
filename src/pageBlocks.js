/**
 * Blocks of a page as Kurator's "Push to Kodex" button sees them: an outline (one entry per block, with a stable id) and an insert
 * ("put these blocks right after block X"). Pure functions on the page document (ProseMirror JSON); the server calls them for the live API
 * and the page view replays the same `ops` on the open editor, so a page that is open shows the new blocks at once and Ctrl+Z takes them away.
 *
 * Block ids are the `bid` attribute every bid-capable block can carry (see src/editor/schema.js; list items too). They are given out the first time
 * a page is outlined and stay with the block (move, edit, turn into another type). A block that gets split by Enter keeps the id in the first half only.
 *
 * What counts as a block: paragraph, heading, quote, code, table, image, callout, … at the top of the page; every bullet / numbered / to-do item
 * (nested ones flat, with `depth`); a toggle or section as one block ("dialog" for a Dialog section) followed by what is inside it (`depth` + 1, `section` = its role);
 * columns are looked through. Things that cannot carry an id (rules, hard breaks, a toggle's title line) are not listed.
 */
const crypto = require("crypto");

const LISTS = new Set(["bulletList", "orderedList", "taskList"]);
const ITEMS = new Set(["listItem", "taskItem"]);
/** Same list as INDENT_TYPES in src/editor/schema.js (+ the items); test/pageBlocks.test.js compares them. */
const BID_TYPES = new Set(["paragraph", "heading", "blockquote", "bulletList", "orderedList", "taskList", "codeBlock", "table", "toggle", "callout", "image", "embed", "audio", "file", "bookmark", "pageLink", "pageCard", "databaseView", "sharedBlock", "statBlock", "timelineBlock", "timelineEvent", "columnList", "listItem", "taskItem"]);
const KIND = { paragraph: "paragraph", heading: "heading", blockquote: "quote", codeBlock: "code", table: "table", image: "image", callout: "callout", toggle: "toggle", embed: "embed", audio: "audio", file: "file", bookmark: "bookmark", pageLink: "page", pageCard: "page", databaseView: "database", sharedBlock: "synced", statBlock: "statblock", timelineBlock: "timeline", timelineEvent: "event" };
const MAX_TEXT = 600;

const newId = () => "b_" + crypto.randomBytes(5).toString("hex");

const INLINE = new Set(["text", "hardBreak", "pageMention", "cultureRef", "formula", "dcCheck"]);
/** Plain text of a node: mentions give their label, hard breaks a space, blocks are joined by a space. */
function textOf(node) {
  if (!node) return "";
  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return " ";
  const a = node.attrs || {};
  if (node.type === "pageMention") return a.label || "";
  if (node.type === "cultureRef") return a.title || "";
  if (node.type === "formula") return a.text || "";
  if (node.type === "dcCheck") return a.name || "DC check";
  if (!node.content) return "";
  return node.content.map(textOf).join(node.content.every((c) => INLINE.has(c.type)) ? "" : " ").replace(/\s+/g, " ").trim();
}
const clip = (t) => (t.length > MAX_TEXT ? t.slice(0, MAX_TEXT - 1) + "…" : t);

/**
 * Flat list of the blocks of a document in reading order:
 * [{ node, parent, index, path, depth, section, type, text }]  (`path` = child indexes from the root; `parent` = the node that holds it)
 */
function blocksOf(doc, { nameOf = () => "" } = {}) {
  const out = [];
  const list = (l, path, depth, section) => {
    (l.content || []).forEach((li, k) => {
      if (!ITEMS.has(li.type)) return; const p = [...path, k];
      const first = (li.content || []).find((c) => c.type === "paragraph");
      out.push({ node: li, parent: l, index: k, path: p, depth, section, type: "bullet", text: clip(textOf(first)) });
      (li.content || []).forEach((c, ci) => { if (LISTS.has(c.type)) list(c, [...p, ci], depth + 1, section); });
    });
  };
  const walk = (box, path, depth, section) => (box.content || []).forEach((n, i) => {
    if (box.type === "toggle" && i === 0) return; // the title line is the toggle itself
    const p = [...path, i];
    if (LISTS.has(n.type)) return list(n, p, depth, section);
    if (n.type === "columnList") { (n.content || []).forEach((col, ci) => walk(col, [...p, ci], depth, section)); return; }
    if (!BID_TYPES.has(n.type)) return;
    if (n.type === "toggle") {
      const role = (n.attrs && n.attrs.role) || ""; const sec = role || section; const title = textOf((n.content || [])[0]);
      const who = n.attrs && n.attrs.who ? nameOf(n.attrs.who) : "";
      out.push({ node: n, parent: box, index: i, path: p, depth, section: sec, type: role === "dialog" ? "dialog" : "toggle", text: clip(role === "dialog" ? "Dialog" + (who ? ": " + who : title && !/^dialog$/i.test(title) ? ": " + title : "") : title) });
      walk(n, p, depth + 1, sec); return;
    }
    out.push({ node: n, parent: box, index: i, path: p, depth, section, type: KIND[n.type] || "other", text: clip(textOf(n)) });
  });
  walk(doc, [], 0, "");
  return out;
}

/** Everything in the document that has an id: first holder per id (a split block used to copy it). */
function usedIds(doc) { const seen = new Set(); (function w(n) { if (n && n.attrs && n.attrs.bid) seen.add(n.attrs.bid); (n && n.content || []).forEach(w); })(doc); return seen; }

/** Gives every listed block without an id (or with an id somebody else already has) a new one. Mutates `doc`. -> [{ path, bid, type, text }] */
function assignIds(doc, entries, mk = newId) {
  const used = usedIds(doc); const first = new Set(); const assigned = [];
  // the first holder of an id keeps it (document order), the later ones get new ids
  for (const e of entries) { const b = e.node.attrs && e.node.attrs.bid; if (b) { if (first.has(b)) e.dup = true; else first.add(b); } }
  for (const e of entries) {
    const b = e.node.attrs && e.node.attrs.bid; if (b && !e.dup) continue;
    let id; do { id = mk(); } while (used.has(id)); used.add(id);
    e.node.attrs = { ...(e.node.attrs || {}), bid: id }; assigned.push({ path: e.path, bid: id, type: e.node.type, text: e.text.slice(0, 40) });
  }
  return assigned;
}

/**
 * The outline for the API. Mutates `doc` (ids). -> { blocks: [{ id, type, depth, text, section? }], truncated, assigned }
 * `assigned` = ids that were new (the page view of an open page needs them too).
 */
function outline(doc, { max = 300, nameOf } = {}) {
  const all = blocksOf(doc, { nameOf }); const shown = all.slice(0, max); const assigned = assignIds(doc, shown);
  return { blocks: shown.map((e) => ({ id: e.node.attrs.bid, type: e.type, depth: e.depth, text: e.text, ...(e.section ? { section: e.section } : {}) })), truncated: all.length > shown.length, assigned };
}

/** Node with that id anywhere in the document: { node, parent, index, anc } (anc = [{ node, index }] from the root's child down to the node); first match. */
function locate(doc, bid) {
  let hit = null;
  const w = (n, anc) => { (n.content || []).forEach((c, i) => { if (hit) return; const a = [...anc, { node: c, index: i, parent: n }]; if (c.attrs && c.attrs.bid === bid) { hit = { node: c, parent: n, index: i, anc: a }; return; } w(c, a); }); };
  w(doc, []); return hit;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const stamp = (nodes, mk = newId) => { // ids for the new blocks (top level, list items and what they hold), none duplicated
  const used = new Set();
  const w = (n) => { if (BID_TYPES.has(n.type)) { let id; do { id = mk(); } while (used.has(id)); used.add(id); n.attrs = { ...(n.attrs || {}), bid: id }; } (n.content || []).forEach(w); };
  nodes.forEach(w); return nodes;
};

class Anchor extends Error { constructor(msg) { super(msg); this.status = 409; } }

/**
 * Plans "insert `blocks` right after `after`" ("start" | "end" | a block id).
 * Mutates `doc` only to give blocks the ids the plan needs; the insertion itself is returned as `ops` (use applyOps, or replay them on the open editor).
 *   after a block                 -> { op: "after", anchor, nodes }
 *   after a list item, only a list of the same kind  -> its items join that list: { op: "after", anchor: item, nodes: items }
 *   after a list item, anything else -> the list is cut after the (top-level) item: { op: "splitList", item, nodes }
 *   start / end                   -> { op: "start" | "end", nodes }
 * Throws an Error with status 409 when the block does not exist (nothing is changed).
 * -> { ops, nodes, assigned, first, last, count }
 */
function planInsert(doc, after, blocks, { mk = newId } = {}) {
  const nodes = stamp(clone(blocks), mk); let ops, shown = nodes; const assigned = [];
  if (after === "start") ops = [{ op: "start", nodes }];
  else if (after === "end") ops = [{ op: "end", nodes }];
  else {
    const at = locate(doc, after); if (!at) throw new Anchor("that block is not on the page any more");
    if (ITEMS.has(at.node.type)) {
      const merge = nodes.length === 1 && LISTS.has(nodes[0].type) && nodes[0].type === at.parent.type;
      if (merge) { ops = [{ op: "after", anchor: after, nodes: nodes[0].content }]; shown = [nodes[0]]; }
      else {
        const topIdx = at.anc.findIndex((a) => ITEMS.has(a.node.type)); const top = at.anc[topIdx].node; // outermost item = the one of the top-level list
        if (!top.attrs || !top.attrs.bid) { const id = mk(); top.attrs = { ...(top.attrs || {}), bid: id }; assigned.push({ path: at.anc.slice(0, topIdx + 1).map((a) => a.index), bid: id, type: top.type, text: textOf(top).slice(0, 40) }); }
        ops = [{ op: "splitList", item: top.attrs.bid, nodes }];
      }
    } else ops = [{ op: "after", anchor: after, nodes }];
  }
  const ids = blocksOf({ type: "doc", content: shown }).map((e) => e.node.attrs.bid);
  return { ops, nodes, assigned, first: ids[0] || null, last: ids[ids.length - 1] || null, count: ids.length };
}

/** Applies planInsert's ops to a document (JSON). Mutates and returns it. Throws status 409 when the block is gone. */
function applyOps(doc, ops) {
  doc.content = doc.content || [];
  for (const o of ops) {
    if (o.op === "start") doc.content.unshift(...clone(o.nodes));
    else if (o.op === "end") doc.content.push(...clone(o.nodes));
    else if (o.op === "after") { const at = locate(doc, o.anchor); if (!at) throw new Anchor("that block is not on the page any more"); at.parent.content.splice(at.index + 1, 0, ...clone(o.nodes)); }
    else if (o.op === "splitList") {
      const at = locate(doc, o.item); if (!at) throw new Anchor("that block is not on the page any more");
      const L = at.anc[at.anc.length - 2]; const list = L.node; // the list that holds the item, and where that list sits
      const t1 = { ...list, content: list.content.slice(0, at.index + 1) }; const rest = list.content.slice(at.index + 1);
      const t2 = rest.length ? { type: list.type, attrs: { ...(list.attrs || {}), bid: null, ...(list.type === "orderedList" ? { start: ((list.attrs && list.attrs.start) || 1) + at.index + 1 } : {}) }, content: rest } : null;
      L.parent.content.splice(L.index, 1, t1, ...clone(o.nodes), ...(t2 ? [t2] : []));
    }
  }
  return doc;
}

module.exports = { BID_TYPES, LISTS, ITEMS, newId, textOf, blocksOf, assignIds, outline, locate, planInsert, applyOps, Anchor };
