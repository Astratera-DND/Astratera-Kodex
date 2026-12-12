/**
 * Changes the live API ("Push to Kodex" from Kurator) made to a page that is open in an editor: blocks that were inserted and ids that were given out.
 * The server has already written the page; this replays the same operations on the open editor, so what the person has typed is kept,
 * the new blocks show up at once and one Ctrl+Z takes an insertion away. Safe to run twice (the new blocks carry ids; seen ids are skipped).
 */
import { closeHistory } from "@tiptap/pm/history";
import { findBid } from "./blockLinks.js";

const norm = (s) => String(s || "").replace(/\s+/g, "");
const has = (editor, bid) => findBid(editor.state.doc, bid) !== null;
const firstBid = (nodes) => { let b = null; (function w(n) { if (!b && n && n.attrs && n.attrs.bid) b = n.attrs.bid; if (!b) (n.content || []).forEach(w); })({ content: nodes }); return b; };

/** Replays an insert on the editor. -> true when something was inserted. */
export function applyInsert(editor, ev) {
  const { state } = editor; const schema = state.schema; const op = (ev.ops || [])[0]; if (!op) return false;
  const probe = firstBid(op.nodes || []); if (probe && has(editor, probe)) return false; // the editor already has it (page opened after the insert)
  let nodes; try { nodes = (op.nodes || []).map((n) => schema.nodeFromJSON(n)); } catch (e) { return false; }
  const tr = state.tr; const doc = state.doc; let pos = null;
  if (op.op === "start") pos = 0;
  else if (op.op === "end") pos = doc.content.size;
  else if (op.op === "after") { const at = findBid(doc, op.anchor); if (at === null) return false; pos = at + doc.nodeAt(at).nodeSize; }
  else if (op.op === "splitList") {
    const at = findBid(doc, op.item); if (at === null) return false;
    const $p = doc.resolve(at); const list = $p.parent; const item = doc.nodeAt(at); const cut = $p.parentOffset + item.nodeSize; const from = $p.before();
    const head = list.type.create(list.attrs, list.content.cut(0, cut), list.marks); const rest = list.content.cut(cut);
    const tail = rest.childCount ? list.type.create({ ...list.attrs, bid: null, ...(list.type.name === "orderedList" ? { start: (list.attrs.start || 1) + $p.index() + 1 } : {}) }, rest, list.marks) : null;
    tr.replaceWith(from, from + list.nodeSize, [head, ...nodes, ...(tail ? [tail] : [])]);
  }
  if (pos !== null) tr.insert(pos, nodes);
  closeHistory(tr); editor.view.dispatch(tr); return true;
}

/** Gives ids the server handed out to the blocks they were meant for (found by their place in the page, checked by type and the start of the text). */
export function applyBids(editor, ev) {
  let n = 0;
  for (const a of ev.assigned || []) {
    if (has(editor, a.bid)) continue;
    let node = editor.state.doc, start = 0, pos = -1, ok = true;
    for (const i of a.path) { if (i >= node.childCount) { ok = false; break; } let off = 0; for (let k = 0; k < i; k++) off += node.child(k).nodeSize; pos = start + off; node = node.child(i); start = pos + 1; }
    if (!ok || pos < 0 || node.type.name !== a.type || (node.attrs && node.attrs.bid) || !node.type.spec.attrs || !("bid" in node.type.spec.attrs)) continue;
    const mine = norm(node.textContent).slice(0, 12), theirs = norm(a.text).slice(0, 12);
    if (mine && theirs && !theirs.startsWith(mine.slice(0, Math.min(mine.length, theirs.length)))) continue;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, bid: a.bid }).setMeta("addToHistory", false)); n++;
  }
  return n;
}

/**
 * Poll the server for those changes (about once a second, also while the window is in the background) and hand them to the open editors.
 * views(pageId) -> the open page views of that page ({ editor, dead }).
 */
export function startLiveEvents(views, { onInserted = () => {} } = {}) {
  let since = null; let busy = false;
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      const r = await fetch("/api/live/events" + (since == null ? "" : "?since=" + since)); if (!r.ok) return; const d = await r.json();
      if (since == null) { since = d.seq; return; } since = d.seq;
      for (const ev of d.events || []) {
        const vs = views(ev.pageId).filter((v) => v.editor && !v.dead); let did = false;
        for (const v of vs) { try { if (ev.kind === "bids") applyBids(v.editor, ev); else if (ev.kind === "insert") { applyBids(v.editor, ev); if (applyInsert(v.editor, ev)) did = true; } } catch (e) { console.error("live event failed", e); } }
        if (ev.kind === "insert") onInserted(ev, did, vs.length);
      }
    } catch (e) { /* server busy */ } finally { busy = false; }
  };
  const t = setInterval(tick, 1000); tick(); return { stop: () => clearInterval(t), poll: tick };
}
