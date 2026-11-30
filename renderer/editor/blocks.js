/**
 * Block tools: hover handle ("+" and grip), drag to reorder, block menu, and "drop on the left / right edge of a block
 * to make columns" (works for dragged blocks and for image / audio files dropped from the desktop).
 */
import { copyBlockLink, nodeWithoutBids, blockText } from "./blockLinks.js";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { Fragment, Slice } from "@tiptap/pm/model";
import { api, cx } from "../cx.js";
import { pickRole, headingsToSections, setSectionHidden } from "../views/sections.js";
import { roleOfTitle, isHidden } from "../../src/editor/roles.js";
import { inSynced, askSyncedName } from "../views/synced.js";
import { Popup } from "./menus.js";
import { setBlockType } from "./behaviour.js";

const FLOW = new Set(["doc", "column", "callout"]);
const LISTS = new Set(["bulletList", "orderedList", "taskList"]);
const ITEMS = new Set(["listItem", "taskItem"]);

/** The block that "owns" the given chain entry: something that can be moved on its own. */
function isUnit(c) {
  const p = c.parent.type.name;
  if (!c.node.isBlock) return false;
  if (FLOW.has(p) || LISTS.has(p)) return true;
  if (p === "toggle" || ITEMS.has(p)) return c.index > 0;
  return false;
}

export function findBlock(view, x, y) {
  const rect = view.dom.getBoundingClientRect(); const g = parseFloat(getComputedStyle(view.dom).paddingLeft) || 0;
  const hit = view.posAtCoords({ left: Math.min(Math.max(x, rect.left + g + 6), rect.right - g - 6), top: y });
  if (!hit) return null;
  const doc = view.state.doc; const chain = [];
  const push = (pos) => { const $p = doc.resolve(pos); const node = doc.nodeAt(pos); if (node) chain.push({ node, pos, parent: $p.parent, index: $p.index() }); };
  if (hit.inside >= 0) {
    push(hit.inside); const $i = doc.resolve(hit.inside);
    for (let d = $i.depth; d > 0; d--) chain.push({ node: $i.node(d), pos: $i.before(d), parent: $i.node(d - 1), index: $i.index(d - 1) });
  } else {
    const $p = doc.resolve(hit.pos);
    for (let d = $p.depth; d > 0; d--) chain.push({ node: $p.node(d), pos: $p.before(d), parent: $p.node(d - 1), index: $p.index(d - 1) });
  }
  const unit = chain.find(isUnit) || null;
  return unit ? descend(view, unit, y) : null;
}

const rectOf = (view, pos) => { const d = view.nodeDOM(pos); return d && d.nodeType === 1 ? d.getBoundingClientRect() : null; };
/**
 * The deepest movable block at this height. The pointer in the gutter left of a line inside a section / toggle / list still means that line
 * (not the container the gutter belongs to): from the block that was hit, go down by y. The title line of a toggle / the first line of a list item is the container itself.
 */
function descend(view, unit, y) {
  for (let guard = 0; guard < 12; guard++) {
    const n = unit.node; const t = n.type.name; if (!(t === "toggle" || t === "callout" || LISTS.has(t) || ITEMS.has(t))) break;
    if (t === "toggle" && !n.attrs.open) break;
    let hit = null, off = 0;
    for (let i = 0; i < n.childCount; i++) { const c = n.child(i); const pos = unit.pos + 1 + off; off += c.nodeSize; const r = rectOf(view, pos); if (!r || !r.height) continue; if (y >= r.top - 1 && y <= r.bottom + 1) { hit = { node: c, pos, parent: n, index: i }; break; } }
    if (!hit || !hit.node.isBlock) break;
    if ((t === "toggle" || ITEMS.has(t)) && hit.index === 0) break; // the title: the container is meant
    unit = hit;
  }
  return unit;
}

/** Remove a block; empty columns / lists disappear with it and a column list with one column left dissolves. */
export function removeBlock(tr, pos) {
  let $p = tr.doc.resolve(pos); let node = tr.doc.nodeAt(pos);
  // climb while the block is the only child of a list
  while ($p.parent.childCount === 1 && LISTS.has($p.parent.type.name)) { pos = $p.before(); node = tr.doc.nodeAt(pos); $p = tr.doc.resolve(pos); }
  const parent = $p.parent;
  if (parent.type.name === "column" && parent.childCount === 1) {
    const list = $p.node($p.depth - 1); const listPos = $p.before($p.depth - 1); const colPos = $p.before();
    if (list.childCount <= 2) {
      const other = list.childCount === 2 ? list.child($p.index($p.depth - 1) === 0 ? 1 : 0) : null;
      tr.replaceWith(listPos, listPos + list.nodeSize, other ? other.content : []);
    } else tr.delete(colPos, colPos + parent.nodeSize);
  } else tr.delete(pos, pos + node.nodeSize);
}

function findNode(doc, node) { let at = -1; doc.descendants((n, p) => { if (at < 0 && n === node) at = p; return at < 0; }); return at; }

/** Put `src` beside `target` (left or right). srcPos = where the source currently lives (moved), or null for a new node. */
export function sideDrop(view, { src, srcPos, target, side }) {
  const { state } = view; const tr = state.tr; const { column, columnList } = state.schema.nodes;
  if (srcPos != null) removeBlock(tr, srcPos);
  const at = findNode(tr.doc, target.node); if (at < 0) return false;
  const $t = tr.doc.resolve(at);
  const fresh = column.create({ width: null }, src);
  if ($t.parent.type === column) {
    const colPos = $t.before(); const col = $t.parent; const listPos = $t.before($t.depth - 1);
    tr.insert(side === "left" ? colPos : colPos + col.nodeSize, fresh);
    const list = tr.doc.nodeAt(listPos); list.forEach((c, off) => tr.setNodeMarkup(listPos + 1 + off, undefined, { ...c.attrs, width: null }));
  } else {
    const t = tr.doc.nodeAt(at); const old = column.create({ width: null }, t);
    tr.replaceWith(at, at + t.nodeSize, columnList.create(null, side === "left" ? [fresh, old] : [old, fresh]));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Is the pointer in the thin zone next to the left / right edge of a block that may be split into columns? */
function sideAt(view, e) {
  const target = findBlock(view, e.clientX, e.clientY); if (!target) return null;
  if (target.node.type.name === "columnList" || !(target.parent.type.name === "doc" || target.parent.type.name === "column")) return null;
  const dom = view.nodeDOM(target.pos); if (!dom || dom.nodeType !== 1) return null;
  const inner = dom.querySelector(".cx-image-wrap"); const r = (inner || dom).getBoundingClientRect();
  const vr = view.dom.getBoundingClientRect(); const gut = Math.min(36, (r.left - vr.left) || 36);
  // an image (or any block narrower than the text column) takes the whole free space beside it; a full-width block the strip along its left / right edge
  const inside = inner ? 12 : Math.min(28, r.width / 4); const free = inner ? Math.max(gut, vr.right - r.right) : gut;
  if (e.clientX >= r.left - gut && e.clientX <= r.left + inside) return { side: "left", target, rect: r };
  if (e.clientX <= r.right + free && e.clientX >= r.right - inside) return { side: "right", target, rect: r };
  return null;
}

/** Blocks with a coloured band at their left edge: dragging the band moves the whole block (see the band grip in BlockTools). Sections have their own bar in the node view. */
const BAND_SEL = ".cx-pcard, .cx-synced, .cx-tlblock, .cx-tle, .cx-xl";

/** The block (or group of linked blocks) whose band is under the pointer: { from, to, nodes, rect, color } or null. */
function bandAt(view, e) {
  const t = e.target; if (!t || !t.closest) return null; let el = t.closest(BAND_SEL);
  while (el && view.dom.contains(el)) {
    if (el.closest(".ProseMirror") === view.dom) {
      const r = el.getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left - 7 && e.clientX <= r.left + 9) { const g = bandBlock(view, el); if (g) return { ...g, color: getComputedStyle(el).borderLeftColor }; }
    }
    el = el.parentElement ? el.parentElement.closest(BAND_SEL) : null;
  }
  return null;
}
function bandBlock(view, el) {
  const doc = view.state.doc; let pos = -1;
  try { pos = view.posAtDOM(el, 0); } catch (err) { return null; }
  const cands = []; if (pos >= 0 && pos <= doc.content.size) { cands.push(pos); const $p = doc.resolve(pos); for (let d = $p.depth; d > 0; d--) cands.push($p.before(d)); }
  const at = cands.find((c) => { const n = doc.nodeAt(c); return n && view.nodeDOM(c) === el; }); if (at == null) return null;
  const node = doc.nodeAt(at); const $a = doc.resolve(at); const parent = $a.parent; let i0 = $a.index(), i1 = i0 + 1; let from = at, to = at + node.nodeSize;
  const key = node.attrs && node.attrs.xlink;
  if (key && el.classList.contains("cx-xl")) { // linked text: all the neighbouring blocks of the same link move together
    while (i0 > 0 && parent.child(i0 - 1).attrs && parent.child(i0 - 1).attrs.xlink === key) { i0--; from -= parent.child(i0).nodeSize; }
    while (i1 < parent.childCount && parent.child(i1).attrs && parent.child(i1).attrs.xlink === key) { to += parent.child(i1).nodeSize; i1++; }
  }
  const nodes = []; for (let i = i0; i < i1; i++) nodes.push(parent.child(i));
  const first = view.nodeDOM(from), last = view.nodeDOM(to - nodes[nodes.length - 1].nodeSize); if (!first || !last || first.nodeType !== 1 || last.nodeType !== 1) return null;
  const a = first.getBoundingClientRect(), b = last.getBoundingClientRect();
  return { from, to, nodes, node: nodes[0], rect: { left: a.left, top: a.top - (key ? 24 : 0), bottom: b.bottom, height: b.bottom - a.top + (key ? 24 : 0) } };
}

const HOLDERS = new Set(["toggle", "callout"]);
/**
 * Where a dragged block (the node selection `sel`) lands for this pointer: { at, node, y, left, right, open } – `y / left / right` place the line that shows it,
 * `open` = a closed toggle to open, `node` = the block as it is inserted (a list item dropped outside a list keeps its bullet). null = onto itself, false = let the editor decide.
 */
function dropAt(view, e, sel) {
  const tgt = findBlock(view, e.clientX, e.clientY); const r = tgt && rectOf(view, tgt.pos); if (!tgt || !r) return false;
  if (tgt.pos >= sel.from && tgt.pos < sel.to) return null;
  const range = sel.nodes && sel.nodes.length > 1; void range;
  const doc = view.state.doc; const t = tgt.node.type.name; let at, y, left = r.left, right = r.right, open = null; let after = false;
  const tr0 = t === "toggle" ? rectOf(view, tgt.pos + 1) : null;
  if (t === "toggle" && tr0 && e.clientY >= tr0.top + tr0.height / 2 && e.clientY <= tr0.bottom + 3 && !(sel.node.type.name === "toggle" && sel.node.attrs.role && tgt.node.attrs.role && e.clientX < tr0.left + 30)) {
    // lower half of the title of a toggle / section: the first line inside it
    at = tgt.pos + 1 + tgt.node.firstChild.nodeSize; y = tr0.bottom + 1; left = r.left + 28; if (!tgt.node.attrs.open) open = tgt.pos;
  } else if (t === "toggle" && tr0 && e.clientY < tr0.top + tr0.height / 2) { at = tgt.pos; y = r.top - 2; }
  else if (t === "toggle") { at = tgt.pos + tgt.node.nodeSize; y = r.bottom + 2; after = true; }
  else { const before = e.clientY < r.top + r.height / 2; at = before ? tgt.pos : tgt.pos + tgt.node.nodeSize; y = before ? r.top - 2 : r.bottom + 2; after = !before; }
  // behind the last line of a section, with the pointer left of that line: behind the section (one level out per step)
  if (after) {
    let pos = tgt.pos; let $p = doc.resolve(pos);
    while ($p.depth > 0 && HOLDERS.has($p.parent.type.name) && $p.index() === $p.parent.childCount - 1 && e.clientX < left - 4) {
      const cpos = $p.before(); const cr = rectOf(view, cpos); if (!cr) break; if (cpos >= sel.from && cpos < sel.to) break;
      at = cpos + $p.parent.nodeSize; y = cr.bottom + 2; left = cr.left; right = cr.right; pos = cpos; $p = doc.resolve(cpos);
    }
  }
  if (at > sel.from && at < sel.to) return null;
  let node = sel.node; let $at = doc.resolve(at);
  const fits = () => $at.parent.canReplace($at.index(), $at.index(), Fragment.from(node === sel.node && sel.nodes ? sel.nodes : node));
  if (!fits() && ITEMS.has(node.type.name)) { const lt = doc.resolve(sel.from).parent.type; node = lt.create(null, node); } // a list item outside a list: its own list
  if (!fits() && LISTS.has($at.parent.type.name)) { // a plain block between list items: before / behind the list at its ends, else inside the item above
    const list = $at.parent; const lpos = $at.before(); const idx = $at.index();
    if (idx === 0) { at = lpos; } else if (idx === list.childCount) { at = lpos + list.nodeSize; } else { at = at - 1; left += 24; }
    $at = doc.resolve(at);
  }
  if (!fits()) return false;
  return { at, node, y, left, right, open };
}

export const BlockTools = Extension.create({
  name: "cxBlocks",
  priority: 960,
  addProseMirrorPlugins() {
    const editor = this.editor;
    let handle = null, cue = null, current = null, hideTimer = null; const menu = new Popup();
    const mk = (cls, html) => { const e = document.createElement("div"); e.className = cls; if (html) e.innerHTML = html; return e; };
    handle = mk("cx-handle", `<button type="button" class="cx-h-plus" title="Add a block below">+</button><div class="cx-h-grip" draggable="true" title="Drag to move, click for menu">⋮⋮</div>`);
    handle.style.display = "none"; document.body.appendChild(handle);
    cue = mk("cx-sidecue"); cue.style.display = "none"; document.body.appendChild(cue);
    const line = mk("cx-dropline"); line.style.display = "none"; document.body.appendChild(line);
    // the band grip: one overlay that sits on the coloured band of the block under the pointer (cards, synced blocks, timeline / lore links); dragging it moves the block
    const bandGrip = mk("cx-bandgrip"); bandGrip.draggable = true; bandGrip.style.display = "none"; bandGrip.title = "Drag to move this block"; document.body.appendChild(bandGrip);
    let bandDrag = null, bandHide = null;
    const hideBand = () => { if (!bandDrag) bandGrip.style.display = "none"; };
    const onBandMove = (e) => {
      if (!editor.isEditable || bandDrag || e.buttons || menu.open) return; if (bandGrip.contains(e.target)) { clearTimeout(bandHide); return; }
      const inside = view().dom.contains(e.target); const b = inside ? bandAt(view(), e) : null;
      if (!b) { clearTimeout(bandHide); bandHide = setTimeout(hideBand, 120); return; }
      clearTimeout(bandHide); bandGrip.style.display = "block"; bandGrip.style.left = b.rect.left - 7 + "px"; bandGrip.style.top = b.rect.top + "px"; bandGrip.style.height = Math.max(14, b.rect.height) + "px"; bandGrip.style.setProperty("--bandc", b.color); bandGrip._band = b;
    };
    document.addEventListener("mousemove", onBandMove);
    bandGrip.addEventListener("dragstart", (e) => {
      const b = bandGrip._band; if (!b) { e.preventDefault(); return; } const v = view(); bandDrag = { from: b.from, to: b.to, nodes: b.nodes, node: b.node };
      try { v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, b.from))); } catch (err) { /* a selection is only a nicety */ }
      v.dragging = { slice: new Slice(Fragment.from(b.nodes), 0, 0), move: true }; e.dataTransfer.effectAllowed = "copyMove"; e.dataTransfer.setData("text/plain", " ");
      const dom = v.nodeDOM(b.from); if (dom && dom.nodeType === 1) { try { e.dataTransfer.setDragImage(dom, 12, 12); } catch (err) { /* no drag image */ } }
    });
    bandGrip.addEventListener("dragend", () => { bandDrag = null; bandGrip.style.display = "none"; hideCue(); hideLine(); });
    const hideLine = () => { line.style.display = "none"; document.body.classList.remove("cx-blockdrag"); };
    const hideHandle = () => { handle.style.display = "none"; current = null; };
    const hideCue = () => { cue.style.display = "none"; };
    const view = () => editor.view;

    function place(block) {
      const dom = view().nodeDOM(block.pos); if (!dom || dom.nodeType !== 1) return hideHandle();
      const r = dom.getBoundingClientRect(); const n = block.node.type.name; const p = block.parent.type.name;
      const extra = n === "sharedBlock" ? 34 : n === "toggle" || ITEMS.has(n) ? 20 : p === "listItem" ? 18 : LISTS.has(p) ? 22 : 0;
      handle.style.display = "flex"; handle.style.left = Math.max(2, r.left - 50 - extra) + "px"; handle.style.top = r.top + 2 + "px";
      current = block;
    }

    const onMove = (e) => {
      if (!editor.isEditable || menu.open || e.buttons) return; // while a button is down the grip must stay put (drag in progress)
      if (handle.contains(e.target)) { clearTimeout(hideTimer); return; }
      // over the embedded editor of a synced block: its own handle works there, the page-level one steps aside
      if (e.target.closest && e.target.closest(".cx-synced-body") && !view().dom.closest(".cx-synced")) { clearTimeout(hideTimer); hideHandle(); return; }
      // on the way to the handle: between the handle and the block it belongs to, at the height of that block, nothing changes
      if (current && handle.style.display !== "none") { const hr = handle.getBoundingClientRect(); const cr = rectOf(view(), current.pos); if (cr && e.clientX >= hr.left - 14 && e.clientX <= cr.left + 2 && e.clientY >= Math.min(hr.top, cr.top) - 6 && e.clientY <= Math.max(hr.bottom, Math.min(cr.bottom, hr.bottom + 28)) + 6) { clearTimeout(hideTimer); return; } }
      const box = view().dom.parentElement.getBoundingClientRect();
      if (e.clientX < box.left - 10 || e.clientX > box.right + 10 || e.clientY < box.top || e.clientY > box.bottom) { clearTimeout(hideTimer); hideTimer = setTimeout(hideHandle, 250); return; }
      clearTimeout(hideTimer);
      const b = findBlock(view(), e.clientX, e.clientY); if (b) place(b); else hideHandle();
    };
    document.addEventListener("mousemove", onMove);

    // ---- "+" : new paragraph below, slash menu open
    handle.querySelector(".cx-h-plus").addEventListener("mousedown", (e) => {
      e.preventDefault(); if (!current) return; const { pos, node } = current; const end = pos + node.nodeSize;
      const empty = node.type.name === "paragraph" && node.content.size === 0;
      if (empty) editor.chain().focus().setTextSelection(pos + 1).insertContent("/").run();
      else editor.chain().focus().insertContentAt(end, { type: "paragraph" }).setTextSelection(end + 1).insertContent("/").run();
      hideHandle();
    });

    // ---- grip: drag (native ProseMirror move) or click for the menu
    const grip = handle.querySelector(".cx-h-grip"); let dragged = false;
    grip.addEventListener("dragstart", (e) => {
      if (!current) return; dragged = true; const v = view();
      const sel = NodeSelection.create(v.state.doc, current.pos); v.dispatch(v.state.tr.setSelection(sel));
      v.dragging = { slice: sel.content(), move: true };
      const dom = v.nodeDOM(current.pos); e.dataTransfer.effectAllowed = "copyMove"; e.dataTransfer.setData("text/plain", " ");
      if (dom && dom.nodeType === 1) e.dataTransfer.setDragImage(dom, 0, 0);
    });
    grip.addEventListener("dragend", () => { dragged = false; hideCue(); hideLine(); hideHandle(); });
    grip.addEventListener("click", () => { if (!dragged && current) openMenu(current); dragged = false; });

    const run = (fn) => { fn(); menu.hide(); };
    function openMenu(block) {
      const { pos, node } = block; const v = view();
      const select = () => { const $in = v.state.doc.resolve(pos + 1); editor.view.dispatch(v.state.tr.setSelection(node.isTextblock || node.firstChild ? TextSelection.near($in) : NodeSelection.create(v.state.doc, pos))); };
      const turn = (kind) => () => { select(); setBlockType(editor, kind); };
      const items = [
        { title: "Delete", icon: "🗑", run: () => { const tr = v.state.tr; removeBlock(tr, pos); v.dispatch(tr); } },
        { title: "Duplicate", icon: "⧉", hint: "Ctrl+D", run: () => { const tr = v.state.tr; tr.insert(pos + node.nodeSize, nodeWithoutBids(v.state.schema, node)); v.dispatch(tr); } },
        { title: "Copy link to this block", icon: "🔗", hint: "paste anywhere to link", run: () => copyBlockLink(editor, pos) },
        { title: "Move up", icon: "↑", run: () => { select(); editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, shiftKey: true, bubbles: true })); } },
        { title: "Move down", icon: "↓", run: () => { select(); editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, shiftKey: true, bubbles: true })); } },
      ];
      if (node.isTextblock || ["toggle", "blockquote", "bulletList", "orderedList", "taskList"].includes(node.type.name)) {
        for (const [t, k] of [["Text", "text"], ["Heading 1", "h1"], ["Heading 2", "h2"], ["Heading 3", "h3"], ["Bulleted list", "bullet"], ["Numbered list", "numbered"], ["To-do", "todo"], ["Toggle", "toggle"], ["Quote", "quote"]]) items.push({ title: "Turn into " + t, icon: "↻", run: turn(k) });
      }
      // synced block: the block moves into the shared store, this page keeps a reference (Duplicate of a synced block = a second reference)
      if (node.type.name !== "sharedBlock" && !inSynced(editor) && !JSON.stringify(node.toJSON()).includes('"sharedBlock"')) {
        items.push({ title: "Make synced block", icon: "🔗", run: async () => { const n = v.state.doc.nodeAt(pos); if (!n) return; const name = await askSyncedName(blockText(n)); if (name === null) return; const b = await api.syncedNew({ type: "doc", content: [n.toJSON()] }, name); cx.syncedCache.set(b.id, b); const at = editor.state.doc.nodeAt(pos); if (!at) return; editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + at.nodeSize, editor.schema.nodes.sharedBlock.create({ id: b.id }))); } });
      }
      if (node.type.name === "heading") {
        items.push({ title: "Make section…", icon: "§", run: async () => { const guess = roleOfTitle(node.textContent, cx.roles()); const r = await pickRole({ title: "Section role for this heading", prefer: guess ? [guess] : [] }); if (r) { const n = headingsToSections(editor, [{ pos, role: r }]); if (n) cx.toast("Heading and the text below it are now a section"); } } });
      }
      if (node.type.name === "toggle") {
        const setRole = (role) => { const n = v.state.doc.nodeAt(pos); if (n) editor.view.dispatch(v.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, role: role || null })); };
        items.push({ title: node.attrs.role ? "Change section role…" : "Make section…", icon: "§", run: async () => { const r = await pickRole({ current: node.attrs.role, title: "Section role" }); if (r) setRole(r); } });
        if (node.attrs.role) items.push({ title: isHidden(node, cx.roles()) ? "Show to players" : "Hide from players", icon: isHidden(node, cx.roles()) ? "👁" : "🔒", run: () => setSectionHidden(editor, pos, !isHidden(node, cx.roles())) });
        if (node.attrs.role) items.push({ title: "Remove section role", icon: "∅", run: () => setRole(null) });
      }
      const r = grip.getBoundingClientRect();
      menu.show(items, { left: r.left, bottom: r.bottom, top: r.top }, (it) => { menu.hide(); const res = it.run(); if (res && res.then) res.then(() => editor.commands.focus()); else editor.commands.focus(); }); // a dialog opened by the item keeps the focus until it is closed
      const away = (ev) => { if (!menu.el.contains(ev.target)) { menu.hide(); document.removeEventListener("mousedown", away, true); } };
      setTimeout(() => document.addEventListener("mousedown", away, true), 0);
    }

    /** What is being dragged by the grip / a band / a section bar: { from, to, nodes, node } or null. */
    const dragInfo = (v) => { if (bandDrag) return bandDrag; const sel = v.state.selection; return sel instanceof NodeSelection ? { from: sel.from, to: sel.to, nodes: [sel.node], node: sel.node } : null; };
    return [new Plugin({
      key: new PluginKey("cxBlocks"),
      view() { return { destroy() { document.removeEventListener("mousemove", onMove); document.removeEventListener("mousemove", onBandMove); bandGrip.remove(); handle.remove(); cue.remove(); line.remove(); menu.el.remove(); } }; },
      props: {
        handleDrop(v, e, slice, moved) {
          const s = sideAt(v, e); hideCue();
          hideLine();
          const di = dragInfo(v);
          if (!s && moved && di) {
            // a moved block lands where the line showed it: before / after the block under the pointer, as the first line of a section (lower half of its title), or behind a section (pointer left of its last line)
            const d = dropAt(v, e, di); if (d === false) return false; if (!d) { e.preventDefault(); bandDrag = null; return true; }
            if (d.at === di.from || d.at === di.to) { e.preventDefault(); bandDrag = null; return true; }
            e.preventDefault(); const tr = v.state.tr; const frag = d.node === di.node ? Fragment.from(di.nodes) : Fragment.from(d.node);
            if (d.open != null) { const tn = tr.doc.nodeAt(d.open); if (tn) tr.setNodeMarkup(d.open, undefined, { ...tn.attrs, open: true }); }
            tr.insert(d.at, frag);
            if (di.nodes.length > 1) tr.delete(tr.mapping.map(di.from, 1), tr.mapping.map(di.to, -1)); else removeBlock(tr, tr.mapping.map(di.from, 1));
            try { const np = tr.mapping.map(d.at, -1); const $n = tr.doc.resolve(Math.min(np, tr.doc.content.size)); if ($n.nodeAfter) tr.setSelection(NodeSelection.create(tr.doc, np)); } catch (err) { /* selection is a nicety */ }
            bandDrag = null; v.dispatch(tr.scrollIntoView()); return true;
          }
          if (!s) return false;
          const files = [...((e.dataTransfer && e.dataTransfer.files) || [])].filter((f) => f.type.startsWith("image/") || f.type.startsWith("audio/"));
          if (moved) {
            const sel = v.state.selection; if (!(sel instanceof NodeSelection)) return false;
            const n = sel.node.type.name; if (n === "columnList" || n === "column") return false;
            if (s.target.pos >= sel.from && s.target.pos < sel.to) return false;
            e.preventDefault(); return sideDrop(v, { src: sel.node, srcPos: sel.from, target: s.target, side: s.side });
          }
          if (files.length) {
            e.preventDefault();
            (async () => {
              let target = s.target; let side = s.side;
              for (const f of files) {
                const rel = await api.uploadAsset(f);
                const node = f.type.startsWith("image/") ? v.state.schema.nodes.image.create({ src: rel, alt: f.name }) : v.state.schema.nodes.audio.create({ src: rel, name: f.name });
                sideDrop(v, { src: node, srcPos: null, target, side });
                break; // one file per side drop; extra files are inserted below by the normal path
              }
            })();
            return true;
          }
          return false;
        },
        handleDOMEvents: {
          dragover(v, e) {
            const dragging = v.dragging || (e.dataTransfer && [...e.dataTransfer.types].includes("Files"));
            if (!dragging) return false;
            const s = sideAt(v, e);
            if (!s && v.dragging && v.dragging.move && dragInfo(v)) { // show where the block will land
              const d = dropAt(v, e, dragInfo(v));
              if (d) { document.body.classList.add("cx-blockdrag"); line.style.display = "block"; line.style.top = d.y - 1 + "px"; line.style.left = d.left + "px"; line.style.width = Math.max(40, d.right - d.left) + "px"; } else hideLine();
            } else hideLine();
            if (!s) { hideCue(); return false; }
            e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = v.dragging ? "move" : "copy";
            cue.style.display = "block"; cue.style.top = s.rect.top + "px"; cue.style.height = s.rect.height + "px"; cue.style.left = (s.side === "left" ? s.rect.left - 8 : s.rect.right + 5) + "px";
            return true;
          },
          dragleave(v, e) { hideCue(); if (!e.relatedTarget || !v.dom.contains(e.relatedTarget)) hideLine(); return false; },
          drop() { hideCue(); return false; },
          dragend() { hideCue(); hideLine(); return false; },
        },
      },
    })];
  },
});
