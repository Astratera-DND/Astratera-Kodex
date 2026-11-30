/**
 * Notion behaviour for the editor: block-type shortcuts (Ctrl+Shift+0..9), Tab / Shift+Tab indentation across
 * lists, toggles and quotes, Enter / Backspace in toggles, move and duplicate blocks, colour shortcuts,
 * and the typing shortcuts ("> " toggle, '" ' quote, "[] " to-do, "~strike~").
 */
import { matches, isUnbound } from "../shortcuts.js";
import { Extension, InputRule, wrappingInputRule, markInputRule } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, NodeSelection, Selection } from "@tiptap/pm/state";
import { Fragment } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { nodeWithoutBids } from "./blockLinks.js";
import { cx } from "../cx.js";

const CONTAINERS = new Set(["toggle", "blockquote", "callout", "listItem", "taskItem"]);
const LISTS = new Set(["bulletList", "orderedList", "taskList"]);

/** The "movable block" at the cursor: a toggle / list item / quote counts as one block with its title paragraph. */
function movableAt(state, $pos) {
  let d = $pos.depth;
  while (d > 0 && !$pos.node(d).isTextblock) d--;
  if (d === 0) return null;
  // the textblock is the title of its container when it is the first child
  if (d > 1 && $pos.index(d - 1) === 0 && CONTAINERS.has($pos.node(d - 1).type.name)) d = d - 1;
  const node = $pos.node(d);
  const parent = $pos.node(d - 1);
  return { depth: d, node, parent, index: $pos.index(d - 1), start: $pos.before(d), end: $pos.before(d) + node.nodeSize };
}

function inList($pos) { for (let d = $pos.depth; d > 0; d--) if (["listItem", "taskItem"].includes($pos.node(d).type.name)) return true; return false; }

/** Change the indent level of a plain block (Notion: children of a text block). Tab never goes deeper than one level below the previous block. */
function indentAttr(editor, m, d) {
  const { state, view } = editor; const node = m.node;
  if (!node.type.spec.attrs || !node.type.spec.attrs.indent) return false;
  const cur = node.attrs.indent || 0; let next = cur + d;
  if (d > 0) { if (m.index === 0) return false; const prev = m.parent.child(m.index - 1); next = Math.min(next, ((prev.attrs && prev.attrs.indent) || 0) + 1, 8); }
  next = Math.max(0, next); if (next === cur) return false;
  view.dispatch(state.tr.setNodeMarkup(m.start, undefined, { ...node.attrs, indent: next }));
  return true;
}

/**
 * The sibling blocks the selection covers: { parent, depth, i0, i1, from, to, nodes } (depth = the depth of `parent`). A toggle / list item whose title is the first
 * selected line counts as a whole. null when there is no block.
 */
function blockRange(state) {
  const { $from, $to } = state.selection; const a = movableAt(state, $from); if (!a) return null;
  let depth = a.depth - 1, i0 = a.index, i1 = a.index + 1;
  if (!state.selection.empty) {
    const r = $from.blockRange($to); if (!r) return null; depth = r.depth; i0 = r.startIndex; i1 = r.endIndex;
    // the first selected line is the title of its container: the container is meant
    while (depth > 0 && i0 === 0 && CONTAINERS.has($from.node(depth).type.name)) { const up = depth - 1; i0 = $from.index(up); i1 = i0 + 1; depth = up; }
  }
  const parent = $from.node(depth); let from = $from.start(depth); for (let i = 0; i < i0; i++) from += parent.child(i).nodeSize;
  const nodes = []; let to = from; for (let i = i0; i < i1; i++) { nodes.push(parent.child(i)); to += parent.child(i).nodeSize; }
  return { parent, depth, i0, i1, from, to, nodes };
}

/** Tab: make the selected block(s) children of the block above them – into a toggle / section / quote, under the last item of a list. Works for several lines and for lists. */
function indent(editor) {
  const { state, view } = editor;
  const { $from, $to } = state.selection;
  const m = movableAt(state, $from);
  if (!m) return true;
  let r = blockRange(state); if (!r) return true;
  const isItem = (n) => n.type.name === "listItem" || n.type.name === "taskItem";
  if (isItem(r.nodes[0])) {
    if (r.i0 > 0) return editor.commands.sinkListItem(r.nodes[0].type.name) || true; // under the item above
    // the first item cannot go under an item above: the list (or its selected first items) moves into the block above the list
    const list = r.parent; const lpos = $from.before(r.depth); const $l = state.doc.resolve(lpos); const whole = r.i1 === list.childCount;
    const moved = whole ? list : list.copy(Fragment.from(r.nodes));
    r = { parent: $l.parent, depth: r.depth - 1, i0: $l.index(), i1: $l.index() + 1, from: whole ? lpos : r.from, to: whole ? lpos + list.nodeSize : r.to, nodes: [moved], listPos: lpos, partial: !whole };
  }
  if (r.nodes.some((n) => n.type.name === "column" || n.type.name === "columnList")) return true;
  const single = r.nodes.length === 1 && !r.listPos;
  // a list as a whole: one level deeper (its own indent) when there is nothing above it to go into
  const listIndent = () => { const node = state.doc.nodeAt(r.listPos); if (!node) return true; const cur = node.attrs.indent || 0; const prevN = r.i0 > 0 ? r.parent.child(r.i0 - 1) : null; const next = Math.min(cur + 1, prevN ? ((prevN.attrs && prevN.attrs.indent) || 0) + 1 : 0, 8); if (next > cur) view.dispatch(state.tr.setNodeMarkup(r.listPos, undefined, { ...node.attrs, indent: next })); return true; };
  if (r.i0 === 0) return r.listPos != null ? listIndent() : (single && indentAttr(editor, m, 1)) || true;
  const prev = r.parent.child(r.i0 - 1); const prevEnd = r.listPos != null ? r.listPos : r.from; const prevStart = prevEnd - prev.nodeSize;
  let insertAt = null; const t = prev.type.name;
  if (t === "toggle" || t === "blockquote" || t === "callout") insertAt = prevEnd - 1;
  else if (LISTS.has(t)) insertAt = prevEnd - 2; // inside the last item of the list above
  else if (t === "listItem" || t === "taskItem") insertAt = prevEnd - 1;
  if (insertAt === null) {
    if (r.listPos != null) return listIndent();
    if (single) return indentAttr(editor, m, 1) || true;
    // several plain lines: one level deeper each (not deeper than one below the line above them)
    const tr = state.tr; let pos = r.from, changed = false; const cap = ((prev.attrs && prev.attrs.indent) || 0) + 1;
    for (const n of r.nodes) { if (n.type.spec.attrs && n.type.spec.attrs.indent) { const next = Math.min((n.attrs.indent || 0) + 1, cap + (n === r.nodes[0] ? 0 : 8), 8); if (next !== (n.attrs.indent || 0)) { tr.setNodeMarkup(pos, undefined, { ...n.attrs, indent: next }); changed = true; } } pos += n.nodeSize; }
    if (changed) view.dispatch(tr); return true;
  }
  const tr = state.tr; const offset = $from.pos - r.from; const len = $to.pos - $from.pos; const frag = Fragment.from(r.nodes);
  const $ins = state.doc.resolve(insertAt); if (!$ins.parent.canReplace($ins.index(), $ins.index(), frag)) return true;
  tr.delete(r.from, r.to);
  // list items that arrive behind a list of the same kind join it (so item after item can be tabbed in)
  const $i = tr.doc.resolve(insertAt); const lastIn = $i.nodeBefore; let joined = false;
  if (r.listPos != null && lastIn && lastIn.type === r.nodes[0].type) { try { tr.insert(insertAt - 1, r.nodes[0].content); joined = true; } catch (e) { joined = false; } }
  if (!joined) { try { tr.insert(insertAt, frag); } catch (e) { return true; } }
  if (t === "toggle" && !prev.attrs.open) tr.setNodeMarkup(prevStart, undefined, { ...prev.attrs, open: true });
  try { const base = joined ? insertAt - 1 + (r.partial ? 0 : -1) : insertAt + (r.partial ? 1 : 0); tr.setSelection(TextSelection.create(tr.doc, Math.min(base + offset, tr.doc.content.size), Math.min(base + offset + len, tr.doc.content.size))); } catch (e) { tr.setSelection(TextSelection.near(tr.doc.resolve(insertAt + 1))); }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Shift+Tab: move the block out of its parent, behind it. Following siblings stay in order. */
function outdent(editor) {
  const { state, view } = editor;
  const { $from, $to } = state.selection;
  const m = movableAt(state, $from);
  if (!m) return true;
  if ((m.node.attrs.indent || 0) > 0 && m.node.type.name !== "listItem" && m.node.type.name !== "taskItem") return indentAttr(editor, m, -1) || true;
  if (m.node.type.name === "listItem" || m.node.type.name === "taskItem") {
    const list = m.parent; const lpos = $from.before(m.depth - 1); const outer = $from.node(m.depth - 2).type.name; // a top-level item of an indented list: the list goes one level back
    if ((list.attrs.indent || 0) > 0 && outer !== "listItem" && outer !== "taskItem") { view.dispatch(state.tr.setNodeMarkup(lpos, undefined, { ...list.attrs, indent: list.attrs.indent - 1 })); return true; }
    return editor.commands.liftListItem(m.node.type.name) || true;
  }
  const parentName = m.parent.type.name;
  if (parentName === "listItem" || parentName === "taskItem") { editor.commands.lift(); return true; }
  if (!["toggle", "blockquote", "callout"].includes(parentName)) return true;
  // container = m.parent at depth m.depth-1; place the block after it, siblings after the block follow it
  const containerDepth = m.depth - 1;
  const containerStart = $from.before(containerDepth);
  const containerEnd = containerStart + m.parent.nodeSize;
  const following = [];
  for (let i = m.index + 1; i < m.parent.childCount; i++) following.push(m.parent.child(i));
  const tr = state.tr;
  const offset = $from.pos - m.start; const len = $to.pos - $from.pos;
  // remove the block and its following siblings from the container
  const cutEnd = m.end + following.reduce((n, f) => n + f.nodeSize, 0);
  tr.delete(m.start, cutEnd);
  const after = tr.mapping.map(containerEnd);
  const canHold = ["toggle", "blockquote", "callout"].includes(m.node.type.name);
  let moved = m.node;
  let rest = following;
  if (canHold && following.length) { moved = m.node.copy(m.node.content.append(Fragment.from(following))); rest = []; }
  try { tr.insert(after, Fragment.from([moved, ...rest])); } catch (e) { return true; }
  tr.setSelection(TextSelection.create(tr.doc, after + offset, after + offset + len));
  view.dispatch(tr.scrollIntoView());
  return true;
}

function toggleOpenAt(editor, forceTo) {
  const { state, view } = editor; const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === "toggle") {
      const open = forceTo === undefined ? !n.attrs.open : forceTo;
      const tr = state.tr.setNodeMarkup($from.before(d), undefined, { ...n.attrs, open });
      if (!open) tr.setSelection(TextSelection.create(tr.doc, $from.before(d) + 2));
      view.dispatch(tr);
      return true;
    }
  }
  return false;
}

function setAllToggles(editor, open) {
  const { state, view } = editor; const tr = state.tr;
  state.doc.descendants((n, pos) => { if (n.type.name === "toggle" && n.attrs.open !== open) tr.setNodeMarkup(pos, undefined, { ...n.attrs, open }); });
  view.dispatch(tr);
}

/** Lift the cursor block out of any list items so it can become another block type. */
function liftOutOfLists(editor) {
  for (let i = 0; i < 12; i++) {
    const { $from } = editor.state.selection;
    if (!inList($from)) return;
    const name = (() => { for (let d = $from.depth; d > 0; d--) { const n = $from.node(d).type.name; if (n === "listItem" || n === "taskItem") return n; } return "listItem"; })();
    if (!editor.commands.liftListItem(name)) return;
  }
}

const isCheck = (v) => v === true || v === false;
/** The container (toggle / bullet, numbered or to-do item) whose TITLE line is the one at `$pos`: { kind: "toggle" | "item", node, pos } or null. */
function titleCtx(state, $pos = state.selection.$from) {
  let d = $pos.depth; while (d > 0 && !$pos.node(d).isTextblock) d--; if (d < 2 || $pos.index(d - 1) !== 0) return null;
  const parent = $pos.node(d - 1), name = parent.type.name, pos = $pos.before(d - 1);
  return name === "toggle" ? { kind: "toggle", node: parent, pos } : name === "listItem" || name === "taskItem" ? { kind: "item", node: parent, pos } : null;
}
/** Every container whose title is inside the selection, and how many other (plain) text lines the selection touches. */
function titleCtxs(state) {
  const { from, to } = state.selection; const items = []; const seen = new Set(); let plain = 0;
  state.doc.nodesBetween(from, to, (n, pos) => { if (!n.isTextblock) return; const c = titleCtx(state, state.doc.resolve(pos + 1)); if (!c) plain++; else if (!seen.has(c.pos)) { seen.add(c.pos); items.push(c); } });
  return { items, plain };
}
/** The heading level the cursor line has: its heading, or the level its toggle / item carries. */
function lineLevel(state) {
  const c = titleCtx(state); if (c) return c.node.attrs.level || 0;
  const { $from } = state.selection; let d = $from.depth; while (d > 0 && !$from.node(d).isTextblock) d--; const tb = $from.node(d); return tb && tb.type.name === "heading" ? tb.attrs.level : 0;
}
/** After a line was turned into / out of a list or to-do: give the new item the heading look the line had, or turn it back into a heading when it is a plain line again. */
function carryLevel(editor, level) {
  if (!level) return;
  const c = titleCtx(editor.state);
  if (c && c.kind === "item") { if ((c.node.attrs.level || 0) !== level) editor.view.dispatch(editor.state.tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, level })); }
  else if (!c) editor.chain().focus().setHeading({ level }).run();
}

/** Unwrap a toggle whose title holds the cursor: title becomes a paragraph, content stays as siblings. `carry`: its heading look / checkbox stay (as heading / to-do). */
function unwrapToggle(editor, carry = false) {
  const { state, view } = editor; const { $from } = state.selection; const m = movableAt(state, $from);
  if (!m || m.node.type.name !== "toggle") return false;
  const level = m.node.attrs.level || 0, check = m.node.attrs.check;
  const tr = state.tr.replaceWith(m.start, m.end, m.node.content);
  tr.setSelection(TextSelection.create(tr.doc, m.start + 1));
  view.dispatch(tr);
  if (carry) {
    if (isCheck(check)) { editor.chain().focus().toggleTaskList().run(); const c = titleCtx(editor.state); if (c && c.kind === "item") editor.view.dispatch(editor.state.tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, checked: check === true, level })); }
    else if (level) editor.chain().focus().setHeading({ level }).run();
  }
  return true;
}

/** Several blocks selected: the first line becomes the title of a toggle, the lines below it (lists, paragraphs …) its content. */
function toggleRange(editor) {
  const { state, view } = editor; if (state.selection.empty) return false; const r = blockRange(state); if (!r || r.nodes.length < 2) return false;
  const first = r.nodes[0]; if (!first.isTextblock || first.type.name === "codeBlock") return false; if (r.nodes.some((n) => n.type.name === "column" || n.type.name === "columnList")) return false;
  const S = state.schema; const title = S.nodes.paragraph.create(null, first.content); let toggle;
  try { toggle = S.nodes.toggle.createChecked({ open: true, level: first.type.name === "heading" ? first.attrs.level : 0 }, [title, ...r.nodes.slice(1)]); } catch (e) { return false; }
  const $f = state.doc.resolve(r.from); if (!$f.parent.canReplaceWith(r.i0, r.i1, S.nodes.toggle)) return false;
  const tr = state.tr.replaceWith(r.from, r.to, toggle); tr.setSelection(TextSelection.create(tr.doc, r.from + 2 + first.content.size)); view.dispatch(tr.scrollIntoView()); return true;
}

function toggleBlock(editor) {
  if (toggleRange(editor)) return true;
  if (unwrapToggle(editor, true)) return true;
  // what the line already is (heading look, to-do box) goes along into the toggle
  const c0 = titleCtx(editor.state); const lvl0 = lineLevel(editor.state); const chk0 = c0 && c0.node.type.name === "taskItem" ? c0.node.attrs.checked === true : null;
  liftOutOfLists(editor);
  const { state, view } = editor; const { $from } = state.selection;
  let d = $from.depth; while (d > 0 && !$from.node(d).isTextblock) d--;
  if (d === 0) return false;
  const tb = $from.node(d);
  if (tb.type.name === "codeBlock") return false;
  const toggleType = state.schema.nodes.toggle;
  const title = state.schema.nodes.paragraph.create(null, tb.content);
  const toggle = toggleType.create({ open: true, level: tb.type.name === "heading" ? tb.attrs.level : lvl0, check: chk0 }, title);
  const from = $from.before(d); const tr = state.tr.replaceWith(from, from + tb.nodeSize, toggle);
  tr.setSelection(TextSelection.create(tr.doc, Math.min(from + 2 + ($from.parentOffset), tr.doc.content.size)));
  view.dispatch(tr); return true;
}

/** Heading look (1-3) or none (0) for the selected lines: a toggle / list item / to-do keeps being what it is and gets the look as an attribute, a plain line becomes a heading. */
function setLevel(editor, lvl) {
  const { items, plain } = titleCtxs(editor.state);
  if (items.length) { const tr = editor.state.tr; for (const c of items) tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, level: lvl }); editor.view.dispatch(tr); }
  if (plain || !items.length) return lvl ? editor.chain().focus().setHeading({ level: lvl }).run() : editor.chain().focus().setParagraph().run();
  editor.commands.focus(); return true;
}
/** A line that is the title of a toggle cannot be a list item or a code block (the title is a text line): say so instead of tearing the toggle apart. */
const notInToggle = (what) => { try { cx.toast(`A toggle title cannot be ${what} – write it inside the toggle instead`, { ms: 3200 }); } catch (e) { /* no UI */ } return true; };

export function setBlockType(editor, kind) {
  const c = () => editor.chain().focus();
  const { items } = titleCtxs(editor.state); const toggles = items.filter((x) => x.kind === "toggle");
  switch (kind) {
    case "text": {
      if (items.some((x) => (x.node.attrs.level || 0) > 0)) return setLevel(editor, 0); // first press: only the heading look goes
      unwrapToggle(editor); liftOutOfLists(editor); return c().setParagraph().run();
    }
    case "h1": case "h2": case "h3": return setLevel(editor, Number(kind[1]));
    case "todo": {
      if (toggles.length) { const tr = editor.state.tr; const off = toggles.some((x) => isCheck(x.node.attrs.check)); for (const x of toggles) tr.setNodeMarkup(x.pos, undefined, { ...x.node.attrs, check: off ? null : false }); editor.view.dispatch(tr); editor.commands.focus(); return true; }
      const lvl = lineLevel(editor.state); const r = c().toggleTaskList().run(); carryLevel(editor, lvl); return r;
    }
    case "bullet": case "numbered": {
      if (toggles.length) return notInToggle("a list item");
      const lvl = lineLevel(editor.state); const r = kind === "bullet" ? c().toggleBulletList().run() : c().toggleOrderedList().run(); carryLevel(editor, lvl); return r;
    }
    case "toggle": return toggleBlock(editor);
    case "code": if (toggles.length) return notInToggle("code"); liftOutOfLists(editor); return c().toggleCodeBlock().run();
    case "quote": return c().toggleBlockquote().run();
    default: return false;
  }
}


/** Ctrl+Shift+↑/↓: one step up / down. The step goes into an open toggle / section next to the block (first / last line) and out of it at its ends. */
function moveBlock(editor, dir) {
  const { state, view } = editor; const { $from, $to } = state.selection; const m = movableAt(state, $from); if (!m) return true;
  const idx = m.index + dir; const tr = state.tr; const offset = $from.pos - m.start; const len = $to.pos - $from.pos; const item = m.node.type.name === "listItem" || m.node.type.name === "taskItem";
  const holder = (n) => n && (n.type.name === "toggle" || n.type.name === "callout"); const pName = m.parent.type.name; const firstIdx = pName === "toggle" ? 1 : 0;
  const finish = (target) => { try { tr.setSelection(TextSelection.create(tr.doc, target + offset, target + offset + len)); } catch (e) { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(target + 1, tr.doc.content.size)))); } view.dispatch(tr.scrollIntoView()); return true; };
  if (!item && holder(m.parent) && (idx < firstIdx || idx >= m.parent.childCount)) { // at the edge of a section: step out of it
    const cStart = $from.before(m.depth - 1); const cEnd = cStart + m.parent.nodeSize; if (m.parent.childCount - firstIdx <= 1 && pName === "callout") return true;
    if (dir < 0) { tr.delete(m.start, m.end); tr.insert(cStart, m.node); return finish(cStart); }
    tr.insert(cEnd, m.node); tr.delete(m.start, m.end); return finish(tr.mapping.map(cEnd, -1) - 0);
  }
  if (idx < 0 || idx >= m.parent.childCount) return true;
  const sib = m.parent.child(idx); let target;
  if (!item && sib.type.name === "toggle" && sib.attrs.open && !(m.node.type.name === "toggle" && m.node.attrs.role && sib.attrs.role)) { // into the open toggle / section: its last line (from below) or first line (from above); two sections just swap
    if (dir < 0) { const sibStart = m.start - sib.nodeSize; target = m.start - 1; tr.delete(m.start, m.end); tr.insert(target, m.node); void sibStart; return finish(target); }
    target = m.end + 1 + sib.firstChild.nodeSize; tr.insert(target, m.node); tr.delete(m.start, m.end); return finish(tr.mapping.map(target, -1));
  }
  if (dir < 0) { target = m.start - sib.nodeSize; tr.delete(m.start, m.end); tr.insert(target, m.node); }
  else { tr.delete(m.start, m.end); target = m.start + sib.nodeSize; tr.insert(target, m.node); }
  return finish(target);
}

function duplicateBlock(editor) {
  const { state, view } = editor; const { $from } = state.selection; const m = movableAt(state, $from); if (!m) return true;
  const tr = state.tr.insert(m.end, nodeWithoutBids(state.schema, m.node));
  tr.setSelection(TextSelection.create(tr.doc, m.end + ($from.pos - m.start)));
  view.dispatch(tr.scrollIntoView()); return true;
}

/** Enter at the end of a toggle title: open toggle -> first child, closed toggle -> new toggle below. Empty lone toggle -> paragraph. */
function enterInToggle(editor) {
  const { state, view } = editor; const { $from, empty } = state.selection;
  if (!empty) return false;
  const m = movableAt(state, $from);
  if (!m || m.node.type.name !== "toggle") return false;
  const titleEnd = m.start + 1 + m.node.firstChild.nodeSize - 1;
  if ($from.pos !== titleEnd) return false;
  const P = state.schema.nodes.paragraph;
  const titleEmpty = m.node.firstChild.content.size === 0;
  if (titleEmpty && m.node.childCount === 1) {
    const tr = state.tr.replaceWith(m.start, m.end, P.create());
    tr.setSelection(TextSelection.create(tr.doc, m.start + 1)); view.dispatch(tr); return true;
  }
  const tr = state.tr;
  if (m.node.attrs.open) { const at = m.start + 1 + m.node.firstChild.nodeSize; tr.insert(at, P.create()); tr.setSelection(TextSelection.create(tr.doc, at + 1)); }
  else { const T = state.schema.nodes.toggle; tr.insert(m.end, T.create({ open: false, level: m.node.attrs.level }, P.create())); tr.setSelection(TextSelection.create(tr.doc, m.end + 2)); }
  view.dispatch(tr.scrollIntoView()); return true;
}

function backspaceInToggle(editor) {
  const { state, view } = editor; const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) return false;
  const m = movableAt(state, $from);
  if (!m || m.node.type.name !== "toggle" || $from.parent !== m.node.firstChild) return false;
  if (m.node.childCount > 1 && m.node.firstChild.content.size === 0) return false;
  return unwrapToggle(editor);
}

/**
 * A collapsed toggle whose title is selected means the toggle with everything folded inside it: before copy / cut / delete the selection grows to the whole toggle
 * (a node selection when only that toggle is selected). Returns true when the selection was changed.
 */
export function growOverCollapsed(view) {
  const { state } = view; const sel = state.selection; if (sel.empty || sel instanceof NodeSelection) return false; const { $from, $to } = sel;
  const closedTitle = ($p) => { for (let d = $p.depth; d > 0; d--) { const n = $p.node(d); if (n.type.name === "toggle") { if (!n.attrs.open && n.childCount > 1 && $p.index(d) === 0) return { node: n, pos: $p.before(d), d }; return null; } } return null; };
  const b = closedTitle($to); if (!b) return false; const titleStart = b.pos + 2, titleEnd = b.pos + 1 + b.node.firstChild.nodeSize - 1;
  if ($to.pos !== titleEnd) return false; // only when the title is selected up to its end
  const a = closedTitle($from);
  if (a && a.pos === b.pos) { if ($from.pos !== titleStart) return false; view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, b.pos))); return true; }
  if ($from.pos > b.pos) return false;
  const end = Selection.near(state.doc.resolve(b.pos + b.node.nodeSize - 1), -1); if (end.to <= $to.pos) return false;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, $from.pos, end.to))); return true;
}

export const LAST_COLOR_KEY = "codex.lastColor";
export function applyColor(editor, kind, color) {
  const type = editor.state.schema.marks.color;
  const sel = editor.state.selection; if (sel.empty) { return false; }
  const existing = {};
  editor.state.doc.nodesBetween(sel.from, sel.to, (n) => { for (const mk of n.marks) if (mk.type === type) { Object.assign(existing, mk.attrs); } });
  const attrs = { color: existing.color || null, bg: existing.bg || null };
  attrs[kind === "bg" ? "bg" : "color"] = color === "default" ? null : color;
  const chain = editor.chain().focus();
  if (!attrs.color && !attrs.bg) chain.unsetMark("color").run(); else chain.setMark("color", attrs).run();
  if (color !== "default") { try { localStorage.setItem(LAST_COLOR_KEY, JSON.stringify({ kind, color })); } catch (e) { /* storage may be unavailable */ } }
  return true;
}

export function applyLastColor(editor) {
  let last = null; try { last = JSON.parse(localStorage.getItem(LAST_COLOR_KEY)); } catch (e) { /* ignore */ }
  if (!last) last = { kind: "bg", color: "yellow" };
  return applyColor(editor, last.kind, last.color);
}


/** Text-editor shortcuts: registry id (renderer/shortcuts.js) -> action. Returning false lets the key fall through. */
const anyClosedToggle = (editor) => { let c = false; editor.state.doc.descendants((n) => { if (n.type.name === "toggle" && !n.attrs.open) c = true; }); return c; };
const mark = (name) => (editor) => editor.chain().focus()["toggle" + name]().run();
const block = (kind) => (editor) => (setBlockType(editor, kind), true);
const ED_ACTIONS = {
  fmtBold: mark("Bold"), fmtItalic: mark("Italic"), fmtUnderline: mark("Underline"), fmtStrike: mark("Strike"), fmtCode: mark("Code"),
  fmtLink: (editor, opts) => { if (editor.state.selection.empty) return false; opts.onLink && opts.onLink(editor); return true; },
  fmtColorMenu: (editor, opts) => (opts.onColorMenu(editor), true), fmtLastColor: (editor) => applyLastColor(editor),
  blockText: block("text"), blockH1: block("h1"), blockH2: block("h2"), blockH3: block("h3"), blockTodo: block("todo"), blockBullet: block("bullet"), blockNumbered: block("numbered"), blockToggle: block("toggle"), blockCode: block("code"),
  blockQuote: (editor) => editor.chain().focus().toggleBlockquote().run(),
  moveUp: (editor) => moveBlock(editor, -1), moveDown: (editor) => moveBlock(editor, 1), duplicate: (editor) => duplicateBlock(editor),
  toggleOpen: (editor) => (toggleOpenAt(editor), true), toggleAll: (editor) => (setAllToggles(editor, anyClosedToggle(editor)), true),
};
const ED_IDS = Object.keys(ED_ACTIONS);

export const Behaviour = Extension.create({
  name: "cxBehaviour",
  priority: 1000,
  addOptions() { return { onColorMenu: () => {}, onSearch: () => {}, onLink: null }; },
  addProseMirrorPlugins() {
    const editor = this.editor; const opts = this.options;
    return [
    // the heading look of a list / to-do item (attribute `level`): the to-do item's own node view does not redraw foreign attributes, so it is set from here
    new Plugin({
      key: new PluginKey("cxItemLevel"),
      props: { decorations(state) {
        const out = []; state.doc.descendants((n, pos) => { if ((n.type.name === "listItem" || n.type.name === "taskItem") && n.attrs.level) out.push(Decoration.node(pos, pos + n.nodeSize, { "data-level": String(n.attrs.level) })); });
        return out.length ? DecorationSet.create(state.doc, out) : null;
      } },
    }),
    new Plugin({
      key: new PluginKey("cxKeys"),
      props: {
        handleDOMEvents: { copy(view) { growOverCollapsed(view); return false; }, cut(view) { growOverCollapsed(view); return false; } },
        handleKeyDown(view, e) {
          const mod = e.ctrlKey || e.metaKey;
          if (isUnbound(e)) { e.preventDefault(); return true; } // the built-in key of an action the user moved to another key
          if (matches(e, "subpage")) { e.preventDefault(); return true; } // new page: handled by the app
          for (const id of ED_IDS) if (matches(e, id)) { const r = ED_ACTIONS[id](editor, opts); if (r !== false) { e.preventDefault(); return true; } }
          if (e.key === "Tab" && !mod && !e.altKey) {
            const { $from } = editor.state.selection;
            // let tables handle their own tab
            for (let d = $from.depth; d > 0; d--) if (["tableCell", "tableHeader"].includes($from.node(d).type.name)) return false;
            e.preventDefault(); if (e.shiftKey) outdent(editor); else indent(editor); return true;
          }
          if ((e.key === "Backspace" || e.key === "Delete") && !mod && growOverCollapsed(view)) return false; // the folded lines go with their title (the key then deletes the grown selection)
          if (e.key === "Enter" && !mod && !e.shiftKey && enterInToggle(editor)) { e.preventDefault(); return true; }
          if (e.key === "Backspace" && !mod && backspaceInToggle(editor)) { e.preventDefault(); return true; }
          return false;
        },
      },
    })];
  },
  addInputRules() {
    const schema = this.editor.schema;
    return [
      // "> " at the start of a line makes a toggle (Notion), '" ' makes a quote. "[] " is handled by the task item itself.
      wrappingInputRule({ find: /^\s*>\s$/, type: schema.nodes.toggle, getAttributes: () => ({ open: true }) }),
      wrappingInputRule({ find: /^\s*["\u201c\u201d]\s$/, type: schema.nodes.blockquote }),
      // "[] " at the start of a toggle title puts a checkbox in front of the title (the to-do item itself cannot wrap a toggle title)
      new InputRule({
        find: /^\[(?:[ xX])?\]\s$/,
        handler: ({ state, range, match, chain }) => {
          const c = titleCtx(state, state.doc.resolve(range.from)); if (!c || c.kind !== "toggle" || isCheck(c.node.attrs.check)) return null;
          chain().deleteRange(range).command(({ tr }) => { tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, check: /x/i.test(match[0]) }); return true; }).run();
        },
      }),
      // single-tilde strikethrough like Notion: ~text~
      markInputRule({ find: /(?:^|\s)(~(?!\s+~)([^~]+)~)$/, type: schema.marks.strike }),
    ];
  },
});
