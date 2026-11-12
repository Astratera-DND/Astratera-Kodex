/**
 * Synced (shared) blocks: the content lives once in <workspace>/synced/<id>.json, pages only hold a `sharedBlock` node { id }.
 * Helpers shared by the store, the server and the future Kurator export. CommonJS like schema.js.
 */

/** Ids of the synced blocks a document uses (in order, unique). */
function refsOf(doc) {
  const out = []; (function walk(n) { if (!n) return; if (n.type === "sharedBlock" && n.attrs && n.attrs.id && !out.includes(n.attrs.id)) out.push(n.attrs.id); for (const c of n.content || []) walk(c); })(doc);
  return out;
}

/**
 * A copy of the document with every `sharedBlock` replaced by its content (for search, export, "unsync everywhere").
 * get(id) -> { doc } | null. Missing blocks are dropped; a block inside itself is cut off, so a cycle cannot recurse forever.
 */
function expandSynced(doc, get, seen = new Set()) {
  const walk = (n) => {
    if (!n || typeof n !== "object") return [n];
    if (n.type === "sharedBlock") {
      const id = n.attrs && n.attrs.id; if (!id || seen.has(id)) return [];
      const b = get(id); if (!b || !b.doc) return [];
      const next = new Set(seen); next.add(id);
      return (b.doc.content || []).flatMap((c) => expandSynced({ type: "doc", content: [c] }, get, next).content);
    }
    if (!n.content) return [n];
    return [{ ...n, content: n.content.flatMap(walk) }];
  };
  if (!doc) return doc;
  return { ...doc, content: (doc.content || []).flatMap(walk) };
}

/** A copy of the document where every reference to block `id` is replaced by the block's own content ("unsync"). Returns { doc, n } (n = references replaced). */
function inlineSynced(doc, id, blockDoc) {
  let n = 0;
  const walk = (node) => {
    if (!node || typeof node !== "object") return [node];
    if (node.type === "sharedBlock" && node.attrs && node.attrs.id === id) { n++; return JSON.parse(JSON.stringify(blockDoc.content || [])); }
    if (!node.content) return [node];
    return [{ ...node, content: node.content.flatMap(walk) }];
  };
  return { doc: { ...doc, content: ((doc && doc.content) || []).flatMap(walk) }, n };
}

module.exports = { refsOf, expandSynced, inlineSynced };
