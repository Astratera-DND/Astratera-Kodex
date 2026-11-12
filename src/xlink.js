/**
 * Live links between text on a page and something that lives elsewhere (a timeline event, a culture lore entry).
 *
 * The blocks of a section that were marked carry the attribute `xlink` = "tl:<eventId>" | "lore:<entryId>". Blocks with the same key (next to each
 * other) are one group; the store reads them every time the page is saved and updates the event / lore entry when the text changed
 * (`h` = hash of the group the entry was last built from, so a change made on the other side is not overwritten until the text changes again).
 *
 *   groups(doc)        -> [{ key, kind, id, blocks }]  blocks without the attribute, in page order (a marked block is not searched further)
 *   strip(doc, pred)   -> number of blocks unmarked (mutates)
 *   hash(blocks)       -> short stable hash
 *   timeEvent(blocks)  -> { at, to, title, body: [blocks], timed } from a group whose first line reads "980-900 Jahre - Druck"
 *   loreDoc(blocks)    -> { doc, text }
 *
 * Shared by the store, the UI and the tests. CommonJS.
 */
const TL = require("./timeline");
const { docText } = require("./docText");

const ATTR = "xlink";
const keyOf = (kind, id) => `${kind}:${id}`;
const parseKey = (k) => { const m = /^(tl|lore):([\w-]+)$/.exec(String(k || "")); return m ? { kind: m[1], id: m[2] } : null; };

function clone(n) { return JSON.parse(JSON.stringify(n)); }
function without(n) { const c = clone(n); if (c.attrs) { delete c.attrs[ATTR]; if (!Object.keys(c.attrs).length) delete c.attrs; } return c; }

function groups(doc) {
  const out = []; const byKey = new Map();
  (function walk(node) {
    for (const ch of (node && node.content) || []) {
      const key = ch.attrs && ch.attrs[ATTR];
      if (key && parseKey(key)) {
        const p = parseKey(key); let g = byKey.get(key);
        if (!g) { g = { key, kind: p.kind, id: p.id, blocks: [] }; byKey.set(key, g); out.push(g); }
        g.blocks.push(without(ch));
      } else walk(ch);
    }
  })(doc);
  return out;
}

/** Remove the mark from every block whose key satisfies `pred(key)` (default: all). */
function strip(doc, pred = () => true) {
  let n = 0;
  (function walk(node) {
    for (const ch of (node && node.content) || []) {
      const key = ch.attrs && ch.attrs[ATTR];
      if (key !== undefined && key !== null) { if (pred(key)) { delete ch.attrs[ATTR]; n++; } continue; }
      walk(ch);
    }
  })(doc);
  return n;
}

const stable = (v) => (Array.isArray(v) ? "[" + v.map(stable).join(",") + "]" : v && typeof v === "object" ? "{" + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}" : JSON.stringify(v));
/** A toggle that is folded or open is still the same text: the hash ignores `open` (and the mark itself). */
const calm = (n) => { if (Array.isArray(n)) return n.map(calm); if (!n || typeof n !== "object") return n; const o = {}; for (const k of Object.keys(n)) { if (k === "attrs" && n.attrs) { const a = { ...n.attrs }; delete a.open; delete a[ATTR]; o.attrs = a; } else o[k] = calm(n[k]); } return o; };
function hash(blocks) { const s = stable(calm(blocks)); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + "." + s.length.toString(36); }

const para = (text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] });
const textBlock = (b) => docText({ type: "doc", content: [b] }).replace(/\s+$/, "");

/** The line of a block that can carry the time: the paragraph / heading itself, or the title of a toggle ("980-900 Jahre - Druck" with its bullets folded inside). */
const headOf = (b) => (b && b.type === "toggle" ? ((b.content || [])[0] || null) : b);
/** Does this block start a history entry ("980-900 Jahre - Druck")? Returns the parsed line or null. */
function timeLine(block) {
  const head = headOf(block); if (!head || (head.type !== "paragraph" && head.type !== "heading")) return null;
  const first = textBlock(head).split("\n")[0]; return TL.parseHead(first);
}

/**
 * A group of blocks as one timeline event. The first block is the line with the time and the title; the rest (lists, paragraphs, images, formatting) is the body.
 * `timed` = the first line could be read as a time (otherwise at / to are null and the caller keeps what it has).
 */
function timeEvent(blocks) {
  const list = (blocks || []).map(clone); const first = list[0]; const t = timeLine(first);
  if (!t) { const title = TL.titleFromRest(docText({ type: "doc", content: list }).trim()); return { at: null, to: null, title, body: list, timed: false }; }
  const head = headOf(first); const inner = first.type === "toggle" ? (first.content || []).slice(1) : []; // a toggle: its title is the line, what is folded inside is the text
  const lines = textBlock(head).split("\n"); const rest = t.rest; let body = [...inner, ...list.slice(1)];
  if (lines.length > 1) { const extra = lines.slice(1).join("\n").trim(); if (extra) body = [para(extra), ...body]; } // more lines in the same paragraph stay as text
  let title = rest.replace(/[.:;,\s]+$/, "");
  if (!title) { const fb = body.length ? TL.titleFromRest(docText({ type: "doc", content: [body[0]] }).trim()) : ""; title = fb; }
  else if (title.length > 90) { const full = title; title = TL.titleFromRest(full); body = [para(full), ...body]; }
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return { at: t.at, to: t.to, title, body, timed: true };
}

const loreDoc = (blocks) => { const doc = { type: "doc", content: (blocks || []).map(clone) }; return { doc, text: docText(doc).trim() }; };

module.exports = { ATTR, keyOf, parseKey, groups, strip, hash, timeLine, timeEvent, loreDoc, headOf };
