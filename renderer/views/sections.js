/**
 * Sections: top-level toggles with a role (appearance, dialog, history, secrets …).
 * This file has the role picker, the editor operations (add / template / detect / expand) and the section bar
 * that sits between the page header and the text.
 */
import { cx, api, esc, fold } from "../cx.js";
import { roleOfTitle, headingEnd, isHidden } from "../../src/editor/roles.js";
import { focusSection } from "./search.js";
import { labelOf } from "../shortcuts.js";
import * as SB from "../../src/statblock.js";
import { TextSelection } from "@tiptap/pm/state";

// ---------------------------------------------------------------- role picker
/** Modal to choose a role. Resolves to a role id, "" for "no role" (when allowed) or null when cancelled. Typing a new name offers to create a role. */
export function pickRole({ current = null, allowNone = false, title = "Choose a section role", prefer = [], extras = [] } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" placeholder="Search roles, or type a new one…" /><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let items = [], idx = 0;
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const q = fold(input.value.trim());
      const roles = cx.roles(); const rank = (r) => { const i = prefer.indexOf(r.id); return i < 0 ? 999 : i; };
      items = roles.filter((r) => !q || fold([r.id, r.name, ...(r.aliases || [])].join(" ")).includes(q)).sort((a, b) => rank(a) - rank(b));
      items.push(...extras.filter((x) => !q || fold([x.label, x.keywords || ""].join(" ")).includes(q)).map((x) => ({ ...x, extra: true })));
      if (allowNone && !q) items.unshift({ id: "", none: true });
      if (q && !roles.some((r) => fold(r.name) === q)) items.push({ create: input.value.trim() });
      idx = Math.min(idx, Math.max(0, items.length - 1));
      list.innerHTML = items.map((r, i) => `<div class="cx-picker-item${i === idx ? " is-active" : ""}" data-i="${i}">${r.none ? "∅ <span class='cx-picker-title'>No role (plain toggle)</span>" : r.extra ? `${esc(r.icon)} <span class="cx-picker-title">${esc(r.label)}</span><span class="cx-dim">${esc(r.hint || "")}</span>` : r.create ? `＋ <span class="cx-picker-title">Create role “${esc(r.create)}”</span>` : `<span class="cx-pk-ic" style="--ik:var(--c-${esc(r.color || "gray")})">${esc(r.icon)}</span> <span class="cx-picker-title">${esc(cx.sectionTitle(r))}</span>${r.gm ? '<span class="cx-tag cx-tag-red">GM</span>' : ""}${r.id === current ? '<span class="cx-dim">current</span>' : ""}`}</div>`).join("") || `<div class="cx-search-empty">Nothing found</div>`;
      list.querySelectorAll(".cx-picker-item").forEach((n) => { n.onmousedown = (e) => { e.preventDefault(); pick(Number(n.dataset.i)); }; });
      const a = list.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" });
    };
    const pick = (i) => { const it = items[i]; if (!it) return; done(it.none ? "" : it.extra ? it.id : it.create ? cx.addRole(it.create) : it.id); };
    input.addEventListener("input", () => { idx = 0; draw(); });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(idx); }
    });
    document.body.appendChild(wrap); draw(); input.focus();
  });
}

// ---------------------------------------------------------------- editor operations
/** Top-level toggles of the page: sections (with role) and plain toggles (with the role their title suggests, if any). */
export function sectionsIn(editor) {
  const sections = [], plain = []; const roles = cx.roles();
  editor.state.doc.forEach((node, offset) => {
    if (node.type.name !== "toggle") return;
    const title = (node.firstChild ? node.firstChild.textContent : "").trim();
    if (node.attrs.role) sections.push({ pos: offset, role: node.attrs.role, title, open: !!node.attrs.open, hidden: isHidden(node, roles) });
    else plain.push({ pos: offset, title, guess: roleOfTitle(title, roles) });
  });
  return { sections, plain };
}

/** Top-level headings of the page, each with the role its title suggests (or null). */
export function headingsIn(editor) {
  const out = []; const roles = cx.roles();
  editor.state.doc.forEach((node, offset) => { if (node.type.name === "heading") { const title = node.textContent.trim(); out.push({ pos: offset, level: node.attrs.level || 1, title, guess: roleOfTitle(title, roles) }); } });
  return out;
}

/**
 * Make sections of top-level headings: each heading and the blocks below it (up to the next heading of the same or a higher level) go into a
 * toggle with the role; the heading level stays as the toggle level so it still looks like a heading. `picks` = [{ pos, role }].
 * One transaction (one undo). Returns how many sections were made.
 */
export function headingsToSections(editor, picks) {
  const { state } = editor; const doc = state.doc, sc = state.schema; const kids = []; doc.forEach((n, off) => kids.push({ n, off }));
  const levels = kids.map((k) => (k.n.type.name === "heading" ? k.n.attrs.level || 1 : 0));
  const byPos = new Map(picks.filter((p) => p.role).map((p) => [p.pos, p.role])); const jobs = []; let skipTo = -1;
  kids.forEach((k, i) => { if (i < skipTo || !byPos.has(k.off) || !levels[i]) return; const end = headingEnd(levels, i); jobs.push({ i, end, role: byPos.get(k.off) }); skipTo = end; });
  if (!jobs.length) return 0;
  const tr = state.tr;
  for (const j of jobs.reverse()) {
    const h = kids[j.i].n; const head = sc.nodes.paragraph.create(null, h.content);
    const body = kids.slice(j.i + 1, j.end).map((k) => k.n);
    const node = sc.nodes.toggle.create({ open: true, level: h.attrs.level || 0, role: j.role }, [head, ...body]);
    const from = kids[j.i].off, last = kids[j.end - 1]; tr.replaceWith(from, last.off + last.n.nodeSize, node);
  }
  editor.view.dispatch(tr); return jobs.length;
}

/** Every top-level heading whose title names a role becomes a section. Returns how many. */
export function convertHeadingsInEditor(editor) {
  return headingsToSections(editor, headingsIn(editor).filter((h) => h.guess).map((h) => ({ pos: h.pos, role: h.guess })));
}

/** Show or hide a section for players: null follows the role (Secrets is GM-only), otherwise the choice is stored on the section. */
export function setSectionHidden(editor, pos, hidden) {
  const n = editor.state.doc.nodeAt(pos); if (!n || n.type.name !== "toggle" || !n.attrs.role) return;
  const roleDefault = !!cx.role(n.attrs.role).gm; editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, hidden: hidden === roleDefault ? null : hidden }));
}

/** The Stats section is where the stat block lives: a new one starts with a stat block (the 2024 Villager named like the page, opens in edit mode). */
let draftEdit = true; // false while a block made from text is inserted: it shows as a card, not as the edit form
function statDraft(data) { const pg = window.codexApp && window.codexApp.view && window.codexApp.view.page; const d = data || SB.villager(); if (!data && pg && pg.title) d.name = pg.title; return draftEdit ? { ...d, __new: true } : { ...d }; }

function sectionNode(editor, roleId, title, { data = null, attrs = null } = {}) {
  const { schema } = editor.state; const role = cx.role(roleId); const t = title != null ? title : cx.sectionTitle(role);
  const head = schema.nodes.paragraph.create(null, t ? schema.text(t) : null);
  if (roleId === "stats" && schema.nodes.statBlock) return schema.nodes.toggle.create({ open: true, level: 0, role: roleId }, [head, schema.nodes.statBlock.create({ data: statDraft(data) }), schema.nodes.paragraph.create()]);
  return schema.nodes.toggle.create({ open: true, level: 0, role: roleId, ...(attrs || {}) }, [head, schema.nodes.paragraph.create()]);
}

/**
 * Put a stat block on the page: into the Stats section (made first when the page has none). With `extra` it is added as one more
 * stat block in that section (another form of the creature). Returns "created" | "added" | "exists".
 */
export function addStatBlock(editor, { data = null, extra = false, type = "page", edit = true, where = "template" } = {}) {
  draftEdit = edit !== false; try { return addStatBlockNow(editor, { data, extra, type, where }); } finally { draftEdit = true; }
}
/** Bring the page's Stats section into view (a stat block that went there from far away would otherwise seem lost). */
export function showStatsSection(editor) {
  const f = sectionsIn(editor).sections.find((x) => x.role === "stats"); if (!f) return; const dom = editor.view.nodeDOM(f.pos);
  if (dom && dom.scrollIntoView) requestAnimationFrame(() => { try { dom.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { /* ok */ } });
}
function addStatBlockNow(editor, { data, extra, type, where }) {
  const found = sectionsIn(editor).sections.find((x) => x.role === "stats");
  if (!found) { insertSection(editor, "stats", { at: where === "cursor" ? "cursor" : "template", type, focus: false, data }); return "created"; } // "cursor": a new Stats section starts after the block the cursor is in
  const sec = editor.state.doc.nodeAt(found.pos); let has = false; sec.descendants((n) => { if (n.type.name === "statBlock") has = true; });
  if (has && !extra && !data) { focusSection(editor, found.pos); return "exists"; }
  const at = found.pos + sec.nodeSize - 1; // end of the section's content
  editor.view.dispatch(editor.state.tr.insert(at, editor.schema.nodes.statBlock.create({ data: statDraft(data) })));
  if (!sec.attrs.open) editor.view.dispatch(editor.state.tr.setNodeMarkup(found.pos, undefined, { ...sec.attrs, open: true }));
  return "added";
}

/**
 * Put a DC check chip into the page's "DC Checks" section (made first when missing, at its place in the type's template). A fresh section's empty line is used.
 * Returns "created" | "added".
 */
export function addDcCheck(editor, id, { type = "page" } = {}) {
  let found = sectionsIn(editor).sections.find((x) => x.role === "dcchecks"); let created = false;
  if (!found) { insertSection(editor, "dcchecks", { at: "template", type, focus: false }); found = sectionsIn(editor).sections.find((x) => x.role === "dcchecks"); created = true; }
  if (!found) return null;
  const sec = editor.state.doc.nodeAt(found.pos); const { schema } = editor.state; const chip = schema.nodes.dcCheck.create({ id });
  const last = sec.lastChild; const lastPos = found.pos + sec.nodeSize - 1 - last.nodeSize;
  const tr = editor.state.tr;
  if (last.type.name === "paragraph" && last.content.size === 0 && sec.childCount > 1) tr.insert(lastPos + 1, chip);
  else tr.insert(found.pos + sec.nodeSize - 1, schema.nodes.paragraph.create(null, chip));
  editor.view.dispatch(tr);
  if (!sec.attrs.open) editor.view.dispatch(editor.state.tr.setNodeMarkup(found.pos, undefined, { ...sec.attrs, open: true }));
  return created ? "created" : "added";
}

/** Where a new section goes: after the last section that comes before it in the type's template, else before the first one that comes after it, else at the end. */
function templatePos(editor, roleId, type) {
  const doc = editor.state.doc; const tmpl = cx.template(type); const idx = tmpl.indexOf(roleId); const { sections } = sectionsIn(editor);
  if (idx < 0 || !sections.length) return doc.content.size;
  const order = (s) => tmpl.indexOf(s.role);
  const before = sections.filter((s) => order(s) >= 0 && order(s) < idx).pop();
  if (before) return before.pos + doc.nodeAt(before.pos).nodeSize;
  const after = sections.find((s) => order(s) > idx);
  return after ? after.pos : doc.content.size;
}

/** Containers a section may be cut out of: the section then goes between the two halves (everything else is moved past as a whole). */
const SPLITTABLE = /^(bulletList|orderedList|taskList|listItem|taskItem|blockquote)$/;

/**
 * Put `node` exactly where the cursor is. A section is a top-level block, so the block under the cursor is cut in two when the cursor is in its middle
 * (also a paragraph with Shift+Enter lines, a list item, a quote); at its very start / end nothing is cut and the section goes before / after it.
 * Only when the cursor is in something that cannot be cut – another section, a toggle, a table, columns – the section goes after that block.
 * An empty paragraph under the cursor is replaced. One transaction = one undo step. Returns { tr, pos }.
 */
export function cursorPlan(state, node) {
  const tr = state.tr; const $f = state.selection.$from;
  if ($f.depth < 1) { const at = $f.parent === state.doc ? $f.pos : state.doc.content.size; tr.insert(at, node); return { tr, pos: at }; }
  // base = the depth the section is made a child of: the page (0), or the innermost plain toggle whose BODY holds the cursor (not its title line, not a section – sections are page-level)
  let base = 0; for (let d = $f.depth; d >= 1; d--) { const a = $f.node(d); if (a.type.name === "toggle" && !a.attrs.role && $f.index(d) > 0) { base = d; break; } }
  const top = $f.node(base + 1); const afterTop = () => { const t = state.tr, at = $f.after(base + 1); t.insert(at, node); return { tr: t, pos: at }; };
  if (top.type.name === "paragraph" && top.content.size === 0) { const from = $f.before(base + 1); tr.replaceWith(from, from + top.nodeSize, node); return { tr, pos: from }; }
  const tb = $f.parent; let cuttable = tb.type.name === "paragraph" || tb.type.name === "heading";
  for (let d = base + 1; cuttable && d < $f.depth; d++) if (!SPLITTABLE.test($f.node(d).type.name)) cuttable = false;
  if (!cuttable) return afterTop();
  // a Shift+Enter line break right at the cut would leave an empty line behind – it goes
  let from = $f.pos, to = $f.pos; const nb = $f.nodeBefore, na = $f.nodeAfter;
  if (nb && nb.type.name === "hardBreak") from -= nb.nodeSize; if (na && na.type.name === "hardBreak") to += na.nodeSize;
  if (from !== to) tr.delete(from, to);
  const $c = tr.doc.resolve(tr.mapping.map(from)); let q, D, side = null;
  if ($c.parentOffset === 0) { q = $c.before($c.depth); D = $c.depth - 1; side = "start"; }
  else if ($c.parentOffset === $c.parent.content.size) { q = $c.after($c.depth); D = $c.depth - 1; side = "end"; }
  else { q = $c.pos; D = $c.depth; }
  let $q = tr.doc.resolve(q);
  // at the very start / end of a block nothing is cut: climb out of every container the cut would only leave empty
  while (side && D > base && (side === "end" ? q === $q.end() : q === $q.start())) { q = side === "end" ? $q.after() : $q.before(); D--; $q = tr.doc.resolve(q); }
  if (D === base) { tr.insert(q, node); return { tr, pos: q }; }
  const n = $q.parent, off = q - $q.start();
  if (!n.type.validContent(n.content.cut(0, off)) || !n.type.validContent(n.content.cut(off))) return afterTop(); // cutting would leave an invalid half (a list item without its text …)
  const types = []; for (let d = base + 1; d <= D; d++) { const a = $q.node(d); types.push({ type: a.type, attrs: a.attrs && "bid" in a.attrs ? { ...a.attrs, bid: null } : a.attrs }); } // the second half is a new block: it must not inherit the block id
  tr.split(q, D - base, types);
  const at = q + (D - base); tr.insert(at, node); return { tr, pos: at };
}

/** at: "template" (keep the type's order), "end", or "cursor" (exactly at the cursor, see cursorPlan). */
export function insertSection(editor, roleId, { at = "template", type = "page", title = null, focus = true, data = null, attrs = null } = {}) {
  const { state } = editor; let pos; const node = sectionNode(editor, roleId, title, { data, attrs });
  if (at === "cursor") { const plan = cursorPlan(state, node); pos = plan.pos; editor.view.dispatch(plan.tr); }
  else { pos = at === "end" ? state.doc.content.size : templatePos(editor, roleId, type); editor.view.dispatch(state.tr.insert(pos, node)); }
  if (focus && roleId === "stats") focus = false; // the body is a stat block, not text
  if (focus) { const body = pos + 1 + node.firstChild.nodeSize + 1; editor.commands.setTextSelection(body); editor.commands.focus(null, { scrollIntoView: false }); requestAnimationFrame(() => { try { const dom = editor.view.nodeDOM(pos); if (dom && dom.scrollIntoView) { dom.scrollIntoView({ block: "center", behavior: "smooth" }); dom.classList.add("cx-flash"); setTimeout(() => dom.classList.remove("cx-flash"), 1600); } } catch (e) { /* gone */ } }); }
  return pos;
}

/**
 * Alt+A with text selected: the selected text goes INTO the new section, and the section takes the place of the first selected line.
 * Whole blocks are moved as they are (lists, quotes, images …); a part of one paragraph is cut out as a paragraph of its own and the section is put right after that paragraph.
 * A selection inside a list / table / the title of a toggle moves the whole list / table / toggle. Returns the position of the section, or null when this is not possible (stat blocks …).
 */
export function wrapInSection(editor, roleId, { from, to }) {
  if (roleId === "stats" || from === to) return null;
  const { state } = editor; const doc = state.doc; const S = state.schema; const role = cx.role(roleId); const title = cx.sectionTitle(role);
  const head = S.nodes.paragraph.create(null, title ? S.text(title) : null); const mk = (body) => S.nodes.toggle.create({ open: true, level: 0, role: roleId }, [head, ...body]);
  const last = Math.max(from, to - 1); const $a = doc.resolve(from), $b = doc.resolve(last); const tr = state.tr; let pos;
  if ($a.parent.isTextblock && $a.sameParent($b)) {
    const start = $a.start(), end = $a.end(); const para = $a.parent;
    if (from <= start && to >= end) { const r = blockRange(doc, from, last); tr.replaceWith(r.start, r.end, mk(r.nodes)); pos = r.start; }
    else { const body = S.nodes.paragraph.create(null, doc.slice(from, to).content); const after = $a.after($a.depth); tr.delete(from, to); tr.insert(tr.mapping.map(after), mk([body])); pos = tr.mapping.map(after); void para; }
  } else { const r = blockRange(doc, from, last); tr.replaceWith(r.start, r.end, mk(r.nodes)); pos = r.start; }
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, pos + 1 + head.nodeSize + 1)))).scrollIntoView(); editor.view.dispatch(tr); editor.commands.focus(null, { scrollIntoView: false });
  return pos;
}
/** The sibling blocks that hold positions [a, b]: { start, end, nodes } – climbing out of lists, tables and toggle titles, where blocks cannot be taken apart. */
function blockRange(doc, a, b) {
  const $a = doc.resolve(a), $b = doc.resolve(b); let d = $a.sharedDepth(b);
  while (d > 0 && $a.node(d).isTextblock) d--;
  const bad = (n, i0) => /^(bulletList|orderedList|taskList|listItem|taskItem|table|tableRow|tableCell|tableHeader|columnList|column|blockquote)$/.test(n.type.name) || (n.type.name === "toggle" && i0 === 0);
  let i0 = $a.index(d), i1 = $b.index(d);
  while (d > 0 && bad($a.node(d), i0)) { d--; i0 = $a.index(d); i1 = i0; }
  const parent = $a.node(d); let start = $a.start(d); for (let i = 0; i < i0; i++) start += parent.child(i).nodeSize;
  const nodes = []; let end = start; for (let i = i0; i <= i1; i++) { nodes.push(parent.child(i)); end += parent.child(i).nodeSize; }
  return { start, end, nodes };
}

/** Add every section of the type's template that the page does not have yet. Returns how many were added. */
export function applyTemplate(editor, type) {
  const have = new Set(sectionsIn(editor).sections.map((s) => s.role)); let n = 0;
  for (const r of cx.template(type)) if (!have.has(r)) { insertSection(editor, r, { at: "template", type, focus: false }); have.add(r); n++; }
  return n;
}

/** Give plain top-level toggles the role their title names ("Visuell" -> appearance). One undo step. Returns how many. */
export function detectInEditor(editor) {
  const { plain } = sectionsIn(editor); const todo = plain.filter((p) => p.guess); if (!todo.length) return 0;
  let tr = editor.state.tr; for (const p of todo) tr = tr.setNodeMarkup(p.pos, undefined, { ...editor.state.doc.nodeAt(p.pos).attrs, role: p.guess });
  editor.view.dispatch(tr); return todo.length;
}

export function setAllOpen(editor, open) {
  let tr = editor.state.tr; let n = 0;
  editor.state.doc.forEach((node, offset) => { if (node.type.name === "toggle" && node.attrs.role && !!node.attrs.open !== open) { tr = tr.setNodeMarkup(offset, undefined, { ...node.attrs, open }); n++; } });
  if (n) editor.view.dispatch(tr);
}

// ---------------------------------------------------------------- section bar
/** The strip under the page header: jump to a section, add one, start from the type's template. */
export function mountSectionBar(host, editor, getType) {
  host.classList.add("cx-secbar"); let timer = 0; let dead = false;
  const draw = () => {
    if (dead || editor.isDestroyed) return;
    const type = getType(); const { sections, plain } = sectionsIn(editor); const editable = editor.isEditable;
    const have = new Set(sections.map((s) => s.role)); const tmpl = cx.template(type); const missing = tmpl.filter((r) => !have.has(r));
    const guessable = plain.filter((p) => p.guess).length; const headings = headingsIn(editor).filter((h) => h.guess).length;
    const page = host.closest(".cx-page"); const pv = !!(page && page.classList.contains("is-player-view"));
    const chip = (s) => { const r = cx.role(s.role); return `<button type="button" class="cx-chip cx-sec-chip${s.hidden ? " is-gm" : ""}" data-pos="${s.pos}" style="--ik:var(--c-${esc(r.color || "gray")})" title="${esc(cx.sectionTitle(r))}${s.hidden ? " (hidden from players)" : ""}"><span>${esc(r.icon)}</span>${esc(s.title || cx.sectionTitle(r))}</button>`; };
    let html = sections.map(chip).join("");
    if (editable) {
      const guessableMissing = new Set(plain.filter((p) => p.guess).map((p) => p.guess));
      if (!sections.length && guessable) html += `<button type="button" class="cx-chip cx-sec-detect" data-act="detect" title="Toggles titled like a section (“Visuell”, “Historie” …) become sections of that role. Only adds the role; nothing else changes.">Detect ${guessable} section${guessable === 1 ? "" : "s"} from your toggles</button>`;
      const addable = missing.filter((r) => !guessableMissing.has(r));
      if (!sections.length && addable.length) html += `<span class="cx-dim cx-sec-label">Add sections:</span>` + addable.map((id) => { const r = cx.role(id); return `<button type="button" class="cx-chip cx-sec-add" data-add="${esc(id)}" style="--ik:var(--c-${esc(r.color || "gray")})" title="Add this section"><span>${esc(r.icon)}</span>${esc(cx.sectionTitle(r))}</button>`; }).join("") + `<button type="button" class="cx-link" data-act="template">Add all</button>`;
      else if (sections.length && missing.length) html += `<button type="button" class="cx-link" data-act="template" title="Add the missing sections of this type's template: ${esc(missing.map((m) => cx.sectionTitle(cx.role(m))).join(", "))}">+ template (${missing.length})</button>`;
      html += `<button type="button" class="cx-link" data-act="more" title="Add a section (${esc(labelOf("addSection"))})">＋ Section…</button>`;
      if (sections.length && guessable) html += `<button type="button" class="cx-link" data-act="detect" title="Toggles titled like a section (e.g. “Visuell”, “Historie”) become sections of that role">Detect (${guessable})</button>`;
    }
    if (editable && headings) html += `<button type="button" class="cx-link" data-act="headings" title="Headings titled like a section (“Geschichte”, “Aussehen” …) become sections with the text below them. The heading level is kept.">Headings → sections (${headings})</button>`;
    if (sections.some((x) => x.hidden) || pv) html += `<button type="button" class="cx-link${pv ? " is-on" : ""}" data-act="player" title="Preview the page without the sections that are hidden from players">${pv ? "Showing the player view" : "Player view"}</button>`;
    if (sections.length > 1) html += `<span class="cx-spacer"></span><button type="button" class="cx-link" data-act="expand">Expand all</button><button type="button" class="cx-link" data-act="collapse">Collapse all</button>`;
    host.innerHTML = html; host.hidden = !html;
    host.querySelectorAll("[data-pos]").forEach((b) => (b.onclick = () => focusSection(editor, Number(b.dataset.pos))));
    host.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => insertSection(editor, b.dataset.add, { at: "template", type: getType() })));
    const act = (name, fn) => { const b = host.querySelector(`[data-act=${name}]`); if (b) b.onclick = fn; };
    act("template", () => { applyTemplate(editor, getType()); });
    act("detect", () => { detectInEditor(editor); });
    act("headings", () => { const n = convertHeadingsInEditor(editor); cx.toast(n ? `${n} heading${n === 1 ? "" : "s"} turned into sections` : "No heading with a section title found"); });
    act("player", () => { if (page) page.classList.toggle("is-player-view"); draw(); });
    act("expand", () => setAllOpen(editor, true)); act("collapse", () => setAllOpen(editor, false));
    act("more", async () => { const r = await pickRole({ title: "Add a section", prefer: tmpl }); if (r) insertSection(editor, r, { at: tmpl.includes(r) ? "template" : "end", type: getType() }); });
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(draw, 150); };
  editor.on("update", later); draw();
  return { refresh: later, destroy() { dead = true; clearTimeout(timer); try { editor.off("update", later); } catch (e) { /* destroyed */ } } };
}
