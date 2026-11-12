/**
 * Live links in the editor (src/xlink.js): the blocks of a section that feed a timeline event or a lore entry carry the attribute `xlink`.
 *  - selectedBlocks:  the blocks of the enclosing section the selection touches (what "Add to timeline" / "Mark as Culture Lore" take)
 *  - markBlocks / unmarkKey
 *  - XLinkExt:        a bar and a chip on linked blocks ("🕰 In timeline", "🎎 In lore"), and a copy of linked text is not linked again
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Fragment, Slice } from "@tiptap/pm/model";
import * as XL from "../../src/xlink.js";
import * as TL from "../../src/timeline.js";
import { cx } from "../cx.js";
import { popMenu } from "../views/menu.js";

/** Is the key still backed by a timeline event / lore entry? (A mark left behind by a deleted one is ignored.) */
export function isLive(key) {
  const p = XL.parseKey(key); if (!p) return false;
  return p.kind === "tl" ? cx.tl.events.some((e) => e.id === p.id) : cx.lore.entries.some((e) => e.id === p.id);
}

/**
 * The enclosing section (a toggle with a role) and the blocks inside it that the selection touches, without the title line. null when the selection is not in a section.
 * `deep`: a plain toggle that only groups entries (no time in its own title) is looked into – its toggles / lines with a time are the blocks (History).
 */
export function selectedBlocks(editor, { deep = false } = {}) {
  const { from, to } = editor.state.selection; const doc = editor.state.doc; const $f = doc.resolve(from); let sec = null;
  for (let d = $f.depth; d > 0; d--) { const n = $f.node(d); if (n.type.name === "toggle" && n.attrs.role) { sec = { node: n, pos: $f.before(d), start: $f.start(d) }; break; } }
  if (!sec || to > sec.pos + sec.node.nodeSize) return null;
  const blocks = [];
  const hasTime = (n) => { let hit = false; n.forEach((c, _o, i) => { if (hit || i === 0) return; if (c.type.name === "toggle") hit = !!XL.timeLine(c.toJSON()) || hasTime(c); else if (c.type.name === "paragraph" || c.type.name === "heading") hit = !!XL.timeLine(c.toJSON()); }); return hit; };
  const collect = (node, start) => node.forEach((child, off, idx) => {
    if (idx === 0) return; const cs = start + off, ce = cs + child.nodeSize; if (!(ce > from && cs < to)) return;
    if (deep && child.type.name === "toggle" && !child.attrs.role && !XL.timeLine(child.toJSON()) && hasTime(child)) collect(child, cs + 1); else blocks.push({ pos: cs, node: child });
  });
  collect(sec.node, sec.start);
  if (!blocks.length) return null;
  const linked = [...new Set(blocks.map((b) => b.node.attrs.xlink).filter((k) => k && isLive(k)))];
  return { role: sec.node.attrs.role, blocks, linked, json: blocks.map((b) => { const j = b.node.toJSON(); if (j.attrs) { delete j.attrs.xlink; } return j; }) };
}

/** Put the mark on blocks ([{ pos, node }]). One undo step. */
export function markBlocks(editor, blocks, key) {
  const tr = editor.state.tr;
  for (const b of blocks) { const n = tr.doc.nodeAt(b.pos); if (n && n.type === b.node.type) tr.setNodeMarkup(b.pos, undefined, { ...n.attrs, xlink: key }); }
  editor.view.dispatch(tr);
}
/** Take the mark with this key off every block of the document. */
export function unmarkKey(editor, key) {
  const tr = editor.state.tr; const hits = [];
  editor.state.doc.descendants((n, pos) => { if (n.attrs && n.attrs.xlink === key) { hits.push([pos, n]); return false; } return true; });
  for (const [pos, n] of hits) tr.setNodeMarkup(pos, undefined, { ...n.attrs, xlink: null });
  if (hits.length) editor.view.dispatch(tr); return hits.length;
}

const stripFragment = (frag) => { const out = []; frag.forEach((n) => { if (n.isText) { out.push(n); return; } const attrs = n.attrs && n.attrs.xlink ? { ...n.attrs, xlink: null } : n.attrs; out.push(n.type.create(attrs, stripFragment(n.content), n.marks)); }); return Fragment.fromArray(out); };

/** "980 years ago → 900 years ago" for a timeline link (the time of the event as the timeline writes it), "" when the event is gone. */
function rangeOf(k) {
  const p = XL.parseKey(k); if (!p || p.kind !== "tl") return "";
  const ev = cx.tl.events.find((e) => e.id === p.id); if (!ev) return ""; const tl = cx.timeline(ev.timeline);
  try { return tl ? TL.fmtRange(tl, ev, []) : ""; } catch (e) { return ""; }
}
const KINDS = { tl: { icon: "🕰", label: "In timeline", cls: "cx-xl-tl" }, lore: { icon: "🎎", label: "In culture lore", cls: "cx-xl-lore" } };
const colorVar = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : `var(--c-${c || "gray"}, var(--c-gray))`);
/** What the bar of a timeline link shows: the colour of the event (its own, or its track's), "Timeline · Track". null for lore / a missing event. */
function tlInfo(k) {
  const p = XL.parseKey(k); if (!p || p.kind !== "tl") return null; const ev = cx.tl.events.find((e) => e.id === p.id); if (!ev) return null;
  const tl = cx.timeline(ev.timeline); const hist = TL.isHistEntry(ev); const track = tl && !hist ? tl.tracks.find((t) => t.id === ev.track) : null;
  const color = ev.color || (track && track.color) || null;
  return { color: color ? colorVar(color) : "", ref: tl ? tl.name + (hist ? " · History" : track && tl.tracks.length > 1 ? " · " + track.name : "") : "" };
}
const key = new PluginKey("cxXLink");

function openTarget(k) {
  const p = XL.parseKey(k); if (!p) return;
  if (p.kind === "lore") return cx.openPage("lore:" + p.id);
  const ev = cx.tl.events.find((e) => e.id === p.id); if (ev) import("../views/timeline.js").then((m) => m.openEventEditor({ id: ev.id }));
}
function chipMenu(e, k, editor) {
  const p = XL.parseKey(k); const r = e.currentTarget.getBoundingClientRect();
  popMenu(r.left, r.bottom + 4, [{ head: p.kind === "tl" ? "Linked to the timeline" : "Linked to culture lore" }, { label: p.kind === "tl" ? "Open the event" : "Open in the Lore page", fn: () => openTarget(k) },
    ...(editor.isEditable ? [{ label: "Unlink (the entry stays, the text no longer feeds it)", fn: () => { unmarkKey(editor, k); cx.toast("Unlinked"); } }] : [])]);
}

export const XLinkExt = Extension.create({
  name: "cxXLink",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      key,
      view(v) { const off = cx.on((w) => { if (w === "lore" || w === "timeline") { try { v.dispatch(v.state.tr.setMeta("cxXLinkRefresh", true)); } catch (e) { /* the editor is gone */ } } }); return { destroy: off }; },
      props: {
        decorations(state) {
          const decos = []; let prev = null;
          state.doc.descendants((n, pos) => {
            const k = n.attrs && n.attrs.xlink;
            if (!k) { prev = null; return true; }
            const kind = XL.parseKey(k) && KINDS[XL.parseKey(k).kind];
            if (!kind || !isLive(k)) return false;
            const first = prev !== k; const when = first ? rangeOf(k) : ""; const info = tlInfo(k);
            decos.push(Decoration.node(pos, pos + n.nodeSize, { class: `cx-xl ${kind.cls}${first ? " cx-xl-first" : ""}`, "data-xlink": k, ...(info && info.color ? { style: `--xl:${info.color}` } : {}) }));
            if (first) {
              decos.push(Decoration.widget(pos, () => {
                const row = document.createElement("div"); row.className = `cx-xl-chiprow ${kind.cls}`; row.contentEditable = "false"; if (info && info.color) row.style.setProperty("--xl", info.color);
                const b = document.createElement("button"); b.type = "button"; b.className = "cx-xl-chip"; b.textContent = info ? `${kind.icon} ${when || kind.label}` : `${kind.icon} ${kind.label}`; b.title = "Live link: editing this text updates it there. Click for options.";
                b.onmousedown = (e) => e.preventDefault(); b.onclick = (e) => chipMenu(e, k, editor); row.appendChild(b);
                if (info) { // like an event block: where it lives, Edit, more
                  const ref = document.createElement("span"); ref.className = "cx-xl-ref cx-dim"; ref.textContent = info.ref; row.appendChild(ref);
                  const ed = document.createElement("button"); ed.type = "button"; ed.className = "cx-synced-btn cx-xl-edit"; ed.textContent = "Edit"; ed.title = "Edit the timeline event"; ed.onmousedown = (e) => e.preventDefault(); ed.onclick = () => openTarget(k); row.appendChild(ed);
                  const more = document.createElement("button"); more.type = "button"; more.className = "cx-synced-btn cx-xl-more"; more.textContent = "⋯"; more.title = "More"; more.onmousedown = (e) => e.preventDefault(); more.onclick = (e) => chipMenu(e, k, editor); row.appendChild(more);
                }
                return row;
              }, { side: -1, key: "xl-" + k + "-" + pos + "-" + when + "-" + (info ? info.color + info.ref : ""), ignoreSelection: true }));
            }
            prev = k; return false;
          });
          return decos.length ? DecorationSet.create(state.doc, decos) : null;
        },
        // a copy of linked text must not feed the same entry twice; moving it by drag keeps the link
        transformPasted(slice, view) { if (view && view.dragging && view.dragging.move) return slice; return new Slice(stripFragment(slice.content), slice.openStart, slice.openEnd); },
      },
    })];
  },
});

/** Redraw the link bars after the timeline / lore changed (an entry was deleted or restored). */
export function refreshLinkDecorations(editor) { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("cxXLinkRefresh", true)); }
