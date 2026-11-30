/**
 * "Resolve selection" (right-click on selected text):
 *   - Names: every title of a page in the campaign found in the selection becomes a page mention.
 *   - Spoken lines ("…" paragraphs): move into the Dialog section of the NPC they belong to – the page being edited when it is an NPC (also inside an NPC card),
 *     else the NPC card above them (asked first), else a chosen NPC. The same rule the Kurator export uses for loose quotes.
 *   - History lines ("200-300 Jahre", "vor 300 Jahren: Der Riss öffnet sich", "in 5 years …"): become timeline events. A single
 *     line opens the event dialog (time, title and links prefilled); several lines are created in one go after a confirmation.
 * The maths of reading a line lives in src/timeline.js (parseTimeLine), shared and unit-tested.
 */
import * as TL from "../../src/timeline.js";
import * as QT from "../../src/quotes.js";
import { cx, api, confirmBox, fold, esc as esc2, TYPES } from "../cx.js";
import { pickPage } from "../views/picker.js";
import { popMenu } from "../views/menu.js";
import { openEventEditor } from "../views/timeline.js";
import { openHistoryToTimeline } from "../views/histEvent.js";
import { editPage } from "../views/pagecard.js";
import { markCultureLore } from "../views/lore.js";
import { selectionIsStatBlock, resolveStatBlock } from "./statPaste.js";
import * as LS from "../../src/lifespan.js";
import * as RA from "../../src/resolveAll.js";
import { TextSelection } from "@tiptap/pm/state";
import { tableMenuItems } from "./tables.js";

const WORD = "[\\p{L}\\p{N}_]";
/** Escapes a title for a unicode-mode RegExp: "-" and "/" must stay as they are there (an escaped "\\-" is a SyntaxError with the u flag – a page called "Bio-Drone" used to break every name search). */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const curPageId = () => (cx.currentPageId && cx.currentPageId()) || ((window.codexApp && window.codexApp.view && window.codexApp.view.page) || {}).id || null;
/** The page this editor edits: the open page, or the page of the card it sits in. */
const ownerIdOf = (editor) => (editor && editor.options && editor.options.cxOwner) || curPageId();

// ------------------------------------------------------------------------------------------------- finding names
/** Names compared without case, accents and odd spaces ("Iron\u00a0Faith" from an import = "iron  faith"). */
const normName = (s) => fold(s).replace(/[\s\u00a0\u200b]+/g, " ").trim();
/**
 * A matcher over the page titles of the campaign. Titles shorter than 3 characters and the page itself are ignored. A title shared by several pages is
 * ambiguous: it is not linked on its own but returned in `ambiguous` (name + the candidate pages) so the DM can choose; `choices` (Map normalised name -> page)
 * holds answers already given.
 */
export function nameMatcher(excludeId, choices = null) {
  const byTitle = new Map();
  for (const p of cx.pages.values()) {
    if (p.id === excludeId || p.kind === "database") continue;
    const t = String(p.title || "").trim(); if (t.length < 3) continue;
    const k = normName(t); (byTitle.get(k) || byTitle.set(k, []).get(k)).push(p);
  }
  const ambig = new Map(), unique = new Map();
  for (const [k, ps] of byTitle) { if (ps.length === 1) unique.set(k, ps[0]); else ambig.set(k, ps); }
  const titles = [...byTitle.values()].map((ps) => ps[0].title.trim()).sort((a, b) => b.length - a.length);
  const pat = (t) => t.split(/[\s\u00a0]+/).map(esc).join("[\\s\\u00a0]+");
  // "Zorans Schiff" / "Zoran's ship": a trailing genitive s may follow the name
  const re = titles.length ? new RegExp(`(?<!${WORD})(?:${titles.map(pat).join("|")})(?=(?:s|['’]s)?(?!${WORD}))`, "giu") : null;
  /** Matches in a plain string: { out: [{ from, to, page }], skipped: Set of names, ambiguous: Map key -> { name, pages } }. */
  const find = (text) => {
    const out = [], skipped = new Set(), ambiguous = new Map(); if (!re) return { out, skipped, ambiguous };
    re.lastIndex = 0; let m;
    while ((m = re.exec(text))) {
      const k = normName(m[0]); const page = unique.get(k) || (choices && choices.get(k));
      if (page) out.push({ from: m.index, to: m.index + m[0].length, page });
      else if (!(choices && choices.has(k))) { skipped.add(m[0]); if (ambig.has(k)) ambiguous.set(k, { key: k, name: m[0], pages: ambig.get(k) }); }
      if (!m[0].length) re.lastIndex++;
    }
    return { out, skipped, ambiguous };
  };
  return { find };
}

const SKIP_MARKS = new Set(["code", "link"]);
/** Replace the page names inside [from, to] with mentions. Returns { count, pages, skipped, ambiguous: [{ key, name, pages }] } and dispatches one transaction. */
export function linkNames(editor, from, to, pageId, choices = null) {
  const { state } = editor, mt = state.schema.nodes.pageMention; const matcher = nameMatcher(pageId, choices); const hits = [], skipped = new Set(), amb = new Map();
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || node.marks.some((m) => SKIP_MARKS.has(m.type.name))) return;
    if (state.doc.resolve(pos).parent.type.spec.code) return;
    const { out, skipped: sk, ambiguous } = matcher.find(node.text); sk.forEach((x) => skipped.add(x)); ambiguous.forEach((v, k) => amb.set(k, v));
    for (const h of out) { const a = pos + h.from, b = pos + h.to; if (a >= from && b <= to) hits.push({ from: a, to: b, page: h.page, marks: node.marks }); }
  });
  if (hits.length) {
    const tr = state.tr; hits.sort((a, b) => b.from - a.from).forEach((h) => tr.replaceWith(h.from, h.to, mt.create({ id: h.page.id, label: h.page.title.trim() }, null, h.marks)));
    editor.view.dispatch(tr);
  }
  return { count: hits.length, pages: new Set(hits.map((h) => h.page.id)).size, skipped: [...skipped], ambiguous: [...amb.values()] };
}

/** "Iron Faith" matches two pages: ask which one is meant (per name). Resolves a Map normalised name -> page (a name the DM skipped is absent). */
function askAmbiguous(list) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-amb-wrap";
    const label = (m) => { const ty = (TYPES[m.type] || TYPES.page).label; const at = (m.places || []).map((id) => cx.pageTitle(id)).filter(Boolean)[0]; return `${m.icon ? m.icon + " " : ""}${esc2(m.title || "Untitled")} <span class="cx-dim">· ${esc2(ty)}${at ? " · " + esc2(at) : ""}</span>`; };
    wrap.innerHTML = `<div class="cx-modal cx-amb"><div class="cx-modal-title">Which page is meant?</div><div class="cx-dim">These names belong to more than one page. Choose where they should link to.</div>${list.map((a, i) => `<fieldset class="cx-amb-set" data-i="${i}"><legend>“${esc2(a.name)}”</legend>${a.pages.map((m, j) => `<label class="cx-amb-opt"><input type="radio" name="a${i}" value="${m.id}"${j === 0 ? " checked" : ""}> ${label(m)}</label>`).join("")}<label class="cx-amb-opt"><input type="radio" name="a${i}" value=""> <span class="cx-dim">Do not link</span></label></fieldset>`).join("")}<div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Skip all</button><span class="cx-spacer"></span><button type="button" class="cx-btn cx-btn-primary" data-ok>Link</button></div></div>`;
    document.body.appendChild(wrap); const done = (map) => { wrap.remove(); resolve(map); };
    wrap.querySelector("[data-x]").onclick = () => done(new Map());
    wrap.querySelector("[data-ok]").onclick = () => { const map = new Map(); list.forEach((a, i) => { const v = wrap.querySelector(`input[name=a${i}]:checked`); const pg = v && v.value ? a.pages.find((m) => m.id === v.value) : null; if (pg) map.set(a.key, pg); }); done(map); };
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(new Map()); } else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); wrap.querySelector("[data-ok]").click(); } });
    wrap.tabIndex = -1; wrap.querySelector("[data-ok]").focus();
  });
}

/** Plain text -> doc with page mentions: paragraphs per line. */
export function docFromText(text, pageId) {
  const matcher = nameMatcher(pageId); const paras = [];
  for (const line of String(text || "").split("\n")) {
    const t = line.trim(); if (!t) continue; const inl = []; let at = 0;
    for (const h of matcher.find(t).out) { if (h.from > at) inl.push({ type: "text", text: t.slice(at, h.from) }); inl.push({ type: "pageMention", attrs: { id: h.page.id, label: h.page.title.trim() } }); at = h.to; }
    if (at < t.length) inl.push({ type: "text", text: t.slice(at) });
    paras.push({ type: "paragraph", content: inl });
  }
  return paras.length ? { type: "doc", content: paras } : null;
}

// ------------------------------------------------------------------------------------------------- history lines
const leaf = (n) => (n.type.name === "pageMention" ? n.attrs.label || "" : n.type.name === "hardBreak" ? " " : "");
/** The text blocks the selection touches: { pos, node, a, b, text } with [a, b] the selected part of the block's content. */
function blocksIn(state, from, to) {
  const out = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      if (node.type.spec.code) return false;
      const a = Math.max(from, pos + 1), b = Math.min(to, pos + node.nodeSize - 1);
      out.push({ pos, node, a, b, text: state.doc.textBetween(a, b, " ", leaf).trim() }); return false;
    }
  });
  return out.filter((x) => x.text);
}

/** Sort the blocks into events: a line that starts with a time opens one, the lines under it that do not are its details. */
export function groupLines(blocks) {
  const groups = []; const loose = [];
  for (const b of blocks) {
    const p = TL.parseTimeLine(b.text);
    if (p) groups.push({ head: b, parsed: p, more: [] });
    else if (groups.length) groups[groups.length - 1].more.push(b); else loose.push(b);
  }
  return { groups, loose };
}

function defaultTimeline(pageId) {
  const lin = cx.tl.timelines.filter((t) => t.scale === "linear"); if (!lin.length) return null;
  let last = null; try { last = localStorage.getItem("cx.tl.last"); } catch (e) { /* ignore */ }
  const tl = lin.find((t) => t.id === last) || lin[0];
  const track = (tl.tracks.find((t) => t.pageId === pageId) || tl.tracks[0]).id;
  return { tl, track };
}

/** Names of pages inside the text nodes of a JSON doc become page mentions (marks stay). */
function linkNamesJson(node, matcher) {
  if (!node.content) return node; const out = [];
  for (const c of node.content) {
    if (c.type === "text" && !(c.marks || []).some((m) => SKIP_MARKS.has(m.type))) {
      let at = 0; const hits = matcher.find(c.text).out;
      for (const h of hits) { if (h.from > at) out.push({ ...c, text: c.text.slice(at, h.from) }); const m = { type: "pageMention", attrs: { id: h.page.id, label: h.page.title.trim() } }; if (c.marks) m.marks = c.marks; out.push(m); at = h.to; }
      if (at < c.text.length) out.push({ ...c, text: c.text.slice(at) }); else if (!hits.length) out.push(c);
    } else out.push(linkNamesJson(c, matcher));
  }
  return { ...node, content: out };
}
const KEEP_WRAP = /^(bulletList|orderedList|listItem|taskList|taskItem|blockquote)$/;
/** Where the text after the time starts inside a head block (doc position), or null when it cannot be told. Mirrors the whitespace handling of parseTimeLine. */
function restPos(b, rest) {
  const chars = [];
  b.node.descendants((n, p) => {
    const abs = b.pos + 1 + p;
    if (n.isText) { for (let i = 0; i < n.text.length; i++) chars.push({ c: n.text[i], pos: abs + i }); }
    else if (n.type.name === "pageMention") { for (const c of n.attrs.label || "") chars.push({ c, pos: abs }); }
    else if (n.type.name === "hardBreak") chars.push({ c: " ", pos: abs });
    return true;
  });
  const sel = chars.filter((x) => x.pos >= b.a && x.pos < b.b); const flat = [];
  for (const x of sel) { if (/\s/.test(x.c)) { if (flat.length && flat[flat.length - 1].c !== " ") flat.push({ c: " ", pos: x.pos }); } else flat.push(x); }
  while (flat.length && flat[flat.length - 1].c === " ") flat.pop();
  const str = flat.map((x) => x.c).join(""); if (!rest || !str.endsWith(rest)) return null;
  return flat[str.length - rest.length].pos;
}
/** A text block as JSON (from `fromPos` on) together with the list / quote wrappers around it. */
function blockPiece(state, b, fromPos) {
  const start = b.pos + 1; const a = fromPos == null ? b.a : fromPos;
  const cut = b.node.cut(Math.max(0, a - start), Math.max(0, b.b - start)); if (!cut.content.size) return null;
  const $in = state.doc.resolve(b.pos + 1); const path = [];
  for (let d = 1; d < $in.depth; d++) { const n = $in.node(d); if (KEEP_WRAP.test(n.type.name)) path.push({ key: $in.before(d), type: n.type.name, attrs: n.attrs }); }
  return { path, json: cut.toJSON() };
}
/** Pieces -> doc: neighbours that share a list (or quote) end up in the same one, so bullets stay bullets. */
function piecesToDoc(pieces) {
  const root = { content: [] };
  for (const it of pieces) {
    let cont = root;
    for (const p of it.path) { let last = cont.content[cont.content.length - 1]; if (!last || last.__k !== p.key) { last = { __k: p.key, type: p.type, attrs: { ...p.attrs }, content: [] }; cont.content.push(last); } cont = last; }
    cont.content.push(it.json);
  }
  const strip = (n) => { delete n.__k; if (n.content) n.content.forEach(strip); return n; };
  root.content.forEach(strip); return root.content.length ? { type: "doc", content: root.content } : null;
}

/** What an event made from a group looks like: title, details (as doc, with the formatting of the text) and time. */
function eventDraft(g, pageId, state) {
  const rest = g.parsed.rest; const title = TL.titleFromRest(rest);
  const same = title && rest.replace(/[.…]$/, "").trim() === title.replace(/…$/, "").trim() && !g.more.length;
  const pieces = [];
  if (!same && rest) { const rp = restPos(g.head, rest); const pc = rp == null ? null : blockPiece(state, g.head, rp); if (pc) { pc.path = []; pieces.push(pc); } else pieces.push({ path: [], json: { type: "paragraph", content: [{ type: "text", text: rest }] } }); }
  for (const m of g.more) { const pc = blockPiece(state, m); if (pc) pieces.push(pc); }
  const doc = piecesToDoc(pieces);
  return { title, at: g.parsed.at, to: g.parsed.to, doc: doc ? linkNamesJson(doc, nameMatcher(pageId)) : null };
}

/** Replace the lines of the groups by timeline blocks (events [{id}] in the order of the groups). One transaction. */
function replaceWithBlocks(editor, groups, events) {
  const { state } = editor; const doc = state.doc; const nodeType = state.schema.nodes.timelineEvent; const tr = state.tr;
  // a unit = the block that goes away (or, when only a part of it is selected, just that text)
  const unitOf = (b) => {
    const $in = doc.resolve(b.pos + 1), d = $in.depth; const start = b.pos + 1, end = b.pos + b.node.nodeSize - 1;
    const outside = (doc.textBetween(start, b.a, " ", leaf) + doc.textBetween(b.b, end, " ", leaf)).trim();
    const cover = !outside; const parent = d > 0 ? $in.node(d - 1) : null; const inItem = parent && /listItem|taskItem/.test(parent.type.name);
    const u = { from: b.pos, to: b.pos + b.node.nodeSize, a: b.a, b: b.b, cover, list: null, item: false };
    if (cover && inItem && parent.childCount === 1) { u.item = true; u.from = $in.before(d - 1); u.to = $in.after(d - 1); u.list = { from: $in.before(d - 2), to: $in.after(d - 2), count: $in.node(d - 2).childCount }; }
    else if (inItem) { const lp = $in.before(d - 2); u.list = { from: lp, to: $in.after(d - 2), count: $in.node(d - 2).childCount, outer: true }; }
    return u;
  };
  const all = [];
  groups.forEach((g, gi) => { all.push({ gi, head: true, u: unitOf(g.head) }); g.more.forEach((m) => all.push({ gi, head: false, u: unitOf(m) })); });
  const consumed = new Map(); all.forEach(({ u }) => { if (u.cover && u.item) consumed.set(u.list.from, (consumed.get(u.list.from) || 0) + 1); });
  const wholeList = (u) => u.list && u.item && consumed.get(u.list.from) === u.list.count;
  // 1) insert the blocks (before anything is removed, so no container is ever left empty) …
  for (const x of all) {
    if (!x.head) continue; const u = x.u;
    const at = u.list ? (wholeList(u) ? u.list.from : u.list.to) : u.cover ? u.from : u.to;
    tr.insert(tr.mapping.map(at, 1), nodeType.create({ eventId: events[x.gi].id }));
  }
  // 2) … then take the lines out
  const doneLists = new Set();
  for (const { u } of all) {
    if (wholeList(u)) { if (doneLists.has(u.list.from)) continue; doneLists.add(u.list.from); tr.delete(tr.mapping.map(u.list.from, 1), tr.mapping.map(u.list.to, -1)); }
    else if (u.cover && !u.list?.outer) tr.delete(tr.mapping.map(u.from, 1), tr.mapping.map(u.to, -1));
    else tr.delete(tr.mapping.map(u.a, 1), tr.mapping.map(u.b, -1));
  }
  editor.view.dispatch(tr.scrollIntoView()); editor.view.focus();
}

/** Turn the history lines of the selection into timeline events. */
export async function resolveTimeline(editor, { from, to } = editor.state.selection, { force = false } = {}) {
  const pageId = ownerIdOf(editor); const blocks = blocksIn(editor.state, from, to); const { groups, loose } = groupLines(blocks);
  // asked for explicitly on a text without a time: the first line becomes the event (time "now", to be set in the dialog)
  if (!groups.length && force && blocks.length) groups.push({ head: blocks[0], parsed: { at: 0, to: null, rest: blocks[0].text }, more: blocks.slice(1) });
  if (!groups.length) { cx.toast("No history line found – start a line with a time like “200-300 Jahre” or “vor 300 Jahren: …”"); return false; }
  const base = defaultTimeline(pageId);
  if (!base) { cx.toast(cx.tl.timelines.length ? "Needs a timeline with years – create one on the Timeline page" : "Create a timeline first (Timeline page → +)"); return false; }
  const { tl, track } = base; const drafts = groups.map((g) => eventDraft(g, pageId, editor.state));
  let events;
  if (groups.length === 1) {
    const d = drafts[0];
    const ev = await openEventEditor({ timelineId: tl.id, trackId: track, at: d.at, to: d.to, title: d.title, doc: d.doc, pages: pageId ? [pageId] : [] });
    if (!ev) return false; events = [ev];
  } else {
    const list = groups.map((g, i) => `${TL.fmtRange(tl, { at: drafts[i].at, to: drafts[i].to }, [])} · ${drafts[i].title || "Untitled event"}`).slice(0, 8).join("\n") + (groups.length > 8 ? "\n…" : "");
    if (!(await confirmBox({ title: `Create ${groups.length} timeline events?`, body: `On “${tl.name}”:\n${list}\n\nThe lines are replaced by event blocks. Undo (Ctrl+Z) brings the text back; the events stay in the timeline until you delete them.`, ok: "Create events" }))) return false;
    events = []; for (const d of drafts) events.push(await cx.saveEvent({ timeline: tl.id, track, title: d.title || "Untitled event", at: d.at, to: d.to, doc: d.doc, pages: pageId ? [pageId] : [], kinds: ["normal"] }));
  }
  try { replaceWithBlocks(editor, groups, events); } catch (e) { console.error(e); cx.toast("The event was created, but the text could not be replaced – find it on the Timeline page"); return false; }
  cx.toast(groups.length === 1 ? "Timeline event created" : `${groups.length} timeline events created` + (loose.length ? ` · ${loose.length} line${loose.length === 1 ? "" : "s"} before the first time left as they are` : ""));
  return true;
}


// ------------------------------------------------------------------------------------------------- spoken lines -> Dialog
const inDialog = (state, pos) => { const $p = state.doc.resolve(pos); for (let d = $p.depth; d > 0; d--) { const n = $p.node(d); if (n.type.name === "toggle" && n.attrs.role === "dialog") return true; } return false; };

/** The speaker named by the line right above a block: a short paragraph "Corvin:" (a page mention or the title of one NPC page). { label, page|null } or null when there is no such line. */
function speakerAbove(state, pos) {
  const $p = state.doc.resolve(pos); let idx = $p.index(); let prev = null;
  while (idx > 0) { const c = $p.parent.child(idx - 1); if (c.type.name === "paragraph" && !c.textContent.trim() && !c.childCount) { idx--; continue; } prev = c; break; } // empty lines between the label and the quote do not matter
  if (!prev || (prev.type.name !== "paragraph" && prev.type.name !== "heading")) return null;
  const text = prev.textBetween(0, prev.content.size, " ", leaf).replace(/[\s\u00a0\u200b]+/g, " ").trim(); const m = /^(.{1,60}?)\s*[:：]$/.exec(text); if (!m) return null;
  let page = null; prev.descendants((n) => { if (!page && n.type.name === "pageMention" && n.attrs.id && cx.pages.get(n.attrs.id)) page = cx.pages.get(n.attrs.id); });
  if (!page) { // the title of one NPC page, or a title followed by a remark: "Corvin (flüstert):"
    const k = normName(m[1]); const npcs = [...cx.pages.values()].filter((q) => q.type === "npc" && String(q.title || "").trim().length >= 2);
    let hits = npcs.filter((q) => normName(q.title) === k); if (!hits.length) hits = npcs.filter((q) => { const t = normName(q.title); return k.startsWith(t) && !new RegExp("^" + WORD).test(k.slice(t.length)); });
    if (hits.length > 1) { const longest = Math.max(...hits.map((q) => q.title.length)); hits = hits.filter((q) => q.title.length === longest); }
    if (hits.length === 1) page = hits[0];
  }
  const from = $p.posAtIndex(idx - 1); const exact = !!page && (normName(m[1]) === normName(page.title) || (prev.childCount <= 2 && prev.firstChild && prev.firstChild.type.name === "pageMention"));
  return { label: m[1], page, from, to: from + prev.nodeSize, exact }; // exact: the line is only the name – the Dialog section's speaker replaces it
}

/**
 * The spoken lines in [from, to]: whole paragraphs that are one quotation, quote blocks, or – when the selection sits inside one paragraph – the selected quotation. Lines already in a Dialog
 * section are left alone. A line with a speaker label above it ("Corvin:" + the quote) carries `label` (and `speaker` = the NPC page when the label names one): that is a script, not loose dialog.
 */
export function quotesIn(editor, from, to) {
  const { state } = editor; const out = [];
  const add = (f) => { const sp = speakerAbove(state, f.pos); if (sp) { f.label = sp.label; f.speaker = sp.page; } out.push(f); };
  const $a = state.doc.resolve(from), $b = state.doc.resolve(to);
  if ($a.sameParent($b) && $a.parent.isTextblock && $a.parent.type.name === "paragraph" && QT.quoteOf($a.parent.toJSON()) == null) {
    // a selection inside the paragraph of a quote block: the quote block is meant
    for (let d = $a.depth - 1; d > 0; d--) { const n = $a.node(d); if (n.type.name === "blockquote" && QT.quoteOf(n.toJSON()) != null) { const pos = $a.before(d); if (!inDialog(state, pos)) { const para = QT.lineNode(n.toJSON()); add({ slice: false, from: pos, to: pos + n.nodeSize, pos, node: state.schema.nodeFromJSON(para), para }); } return out; } }
    const text = state.doc.textBetween(from, to, " "); if (QT.unquote(text) != null && !inDialog(state, from)) out.push({ slice: true, from, to, para: { type: "paragraph", content: state.doc.slice(from, to).content.toJSON() } });
    return out;
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === "blockquote" && QT.quoteOf(node.toJSON()) != null) { // a quote block ( `" ` in the editor, Notion's Quote) is spoken dialog; its paragraphs become one line
      if (!inDialog(state, pos)) { const para = QT.lineNode(node.toJSON()); add({ slice: false, from: pos, to: pos + node.nodeSize, pos, node: state.schema.nodeFromJSON(para), para }); }
      return false;
    }
    if (node.type.name !== "paragraph") return true;
    if (QT.quoteOf(node.toJSON()) != null && !inDialog(state, pos)) add({ slice: false, from: pos, to: pos + node.nodeSize, pos, node, para: node.toJSON() });
    return false;
  });
  return out;
}

const emptyPara = (n) => n.type.name === "paragraph" && !n.childCount;
const newKey = () => "d_" + Math.random().toString(36).slice(2, 10);

/**
 * The blocks to wrap for the spoken lines `found`: the quote paragraph / quote block itself, or the whole list when every item of it is such a line.
 * [{ from, to, sp: speakerAbove | null, slice? }] in page order. Lines that cannot become a section where they are (the first line of a list item, a toggle title) are counted in `skipped`.
 */
function dialogUnits(state, found) {
  const units = new Map(); let skipped = 0; const fset = new Set(found.filter((f) => !f.slice).map((f) => f.pos));
  for (const f of found) {
    if (f.slice) { units.set("s" + f.from, { from: f.from, to: f.to, slice: true, sp: null }); continue; }
    const $p = state.doc.resolve(f.pos); const parent = $p.parent, d = $p.depth; let from = f.from, to = f.to;
    if (/^(listItem|taskItem)$/.test(parent.type.name)) {
      const list = $p.node(d - 1); const lf = $p.before(d - 1); let all = true, o = lf + 1;
      list.forEach((li) => { if (!(li.childCount === 1 && fset.has(o + 1))) all = false; o += li.nodeSize; });
      if (!all) { skipped++; continue; } from = lf; to = lf + list.nodeSize;
    } else if (parent.type.name === "toggle" && $p.index() === 0) { skipped++; continue; }
    if (!units.has(from)) units.set(from, { from, to, sp: speakerAbove(state, from) });
  }
  return { units: [...units.values()].sort((a, b) => a.from - b.from), skipped };
}

/** Whose lines are these? "self" when this editor's page is an NPC, an NPC page id, "" = nobody yet, null = cancelled. */
async function dialogOwner(editor, firstPos, x, y) {
  const ownerId = ownerIdOf(editor); const owner = cx.pages.get(ownerId);
  if (owner && owner.type === "npc") return "self";
  const cards = []; editor.state.doc.descendants((n, pos) => { if (n.type.name === "pageCard" && n.attrs.id && cx.pages.get(n.attrs.id) && cx.pages.get(n.attrs.id).type === "npc" && !cards.some((c) => c.id === n.attrs.id)) cards.push({ id: n.attrs.id, pos }); });
  const above = [...cards].filter((c) => c.pos < firstPos).pop() || null;
  const choose = () => pickPage({ title: "Who is speaking?", filter: (p) => p.type === "npc" && p.id !== ownerId, allowNone: true, noneLabel: "Nobody yet (assign later)" });
  const name = (id) => cx.pageTitle(id) || "this NPC";
  if (!cards.length) return choose();
  return new Promise((resolve) => {
    const items = [{ head: "Who is speaking?" }];
    if (above) items.push({ label: `${name(above.id)} (the card above)`, fn: () => resolve(above.id) });
    for (const c of cards) if (!above || c.id !== above.id) items.push({ label: name(c.id), fn: () => resolve(c.id) });
    items.push({ label: "Another NPC…", fn: async () => resolve(await choose()) }, { label: "Nobody yet (assign later)", fn: () => resolve("") });
    popMenu(x, y, items, { onCancel: () => resolve(null) }); // closing the menu must not leave the caller waiting for ever
  });
}

/**
 * Spoken lines -> a Dialog section right where they are, assigned to the NPC who speaks (`who`). Nothing is moved to another page.
 * A speaker label above the line ("Corvin:") names the NPC and is replaced by the section's speaker; lines without one belong to the NPC of this page / card, else the DM is asked once.
 * Neighbouring lines of the same speaker share one section. `only` = the lines to take (default: all in the selection).
 */
export async function resolveDialog(editor, { from, to } = editor.state.selection, { x = 0, y = 0, quiet = false, only = null } = {}) {
  const found = only || quotesIn(editor, from, to); if (!found.length) { if (!quiet) cx.toast("No spoken lines in the selection – a line in quotation marks (“…”) or a quote block"); return false; }
  if (!x && !y) { try { const c = editor.view.coordsAtPos(from); x = c.left; y = c.bottom + 4; } catch (e) { x = 200; y = 200; } }
  const { state } = editor; const S = state.schema; const ownerId = ownerIdOf(editor); const { units, skipped } = dialogUnits(state, found);
  if (!units.length) { if (!quiet) cx.toast("These lines cannot become a Dialog section where they are (inside a list with other text) – select the whole list or move them out first"); return quiet ? null : false; }
  // runs: neighbouring units of one speaker, the label lines between them dropped
  const runs = []; const container = (pos) => { const $p = state.doc.resolve(pos); return $p.start(); };
  const onlyGap = (a, b, ok) => { let fine = true; if (b > a) state.doc.nodesBetween(a, b, (n, pos) => { if (pos < a) return true; if (!(emptyPara(n) || ok(n, pos))) fine = false; return false; }); return fine; };
  for (const u of units) {
    const prev = runs[runs.length - 1]; const sp = u.sp; const key = sp ? (sp.page ? sp.page.id : "?" + sp.label) : null;
    if (u.slice) { runs.push({ from: u.from, to: u.to, slice: true, key: null, units: [u], drop: [] }); continue; }
    const drop = sp && sp.exact ? [sp] : [];
    if (prev && !prev.slice && container(prev.from) === container(u.from) && (key == null || key === prev.key) && onlyGap(prev.to, u.from, (n, pos) => drop.some((x) => x.from === pos))) { prev.units.push(u); prev.to = u.to; prev.drop.push(...drop); continue; } // a line without a label continues the speaker above it
    let start = u.from; if (drop.length && onlyGap(sp.to, u.from, () => false)) start = sp.from;
    runs.push({ from: start, to: u.to, key, sp, units: [u], drop: start === u.from ? [] : drop });
  }
  // who speaks: the label, else this page's NPC, else asked once
  let asked;
  for (const r of runs) {
    if (r.key && !r.key.startsWith("?")) r.who = r.key === ownerId ? null : r.key;
    else if (r.key) r.who = null; // a label that names no NPC page: the line stays above, the section has no speaker yet
    else { if (asked === undefined) { asked = await dialogOwner(editor, r.from, x, y); if (asked === null) return false; } r.who = asked === "self" || asked === ownerId ? null : asked || null; }
  }
  const tr = editor.state.tr; let made = 0, left = skipped; const names = new Set();
  for (const r of [...runs].reverse()) {
    const title = S.nodes.paragraph.create(null, S.text("Dialog")); const attrs = { open: true, role: "dialog", level: 0, who: r.who || null, kkey: r.who ? newKey() : null };
    if (r.slice) { // a quotation selected inside a paragraph: the paragraph is split around the new section
      const $a = state.doc.resolve(r.from); const para = $a.parent; const ps = $a.before(), start = $a.start(); const before = para.cut(0, r.from - start), after = para.cut(r.to - start);
      const line = S.nodes.paragraph.create(null, para.cut(r.from - start, r.to - start).content); const sec = S.nodes.toggle.create(attrs, [title, line]);
      const $ps = state.doc.resolve(ps); if (!$ps.parent.canReplaceWith($ps.index(), $ps.index() + 1, S.nodes.toggle) || ($ps.index() === 0 && !before.textContent.trim() && !$ps.parent.canReplaceWith(0, 1, S.nodes.toggle))) { left++; continue; }
      tr.replaceWith(ps, ps + para.nodeSize, [...(before.textContent.trim() ? [before] : []), sec, ...(after.textContent.trim() ? [after] : [])]); made++; if (r.who) names.add(cx.pageTitle(r.who)); continue;
    }
    const $f = state.doc.resolve(r.from), $t = state.doc.resolve(r.to); const parent = $f.parent;
    if (!parent.canReplaceWith($f.index(), $t.index(), S.nodes.toggle)) { left += r.units.length; continue; }
    const keep = []; let o = $f.start(); parent.forEach((n, off) => { const pos = $f.start() + off; if (pos < r.from || pos >= r.to) return; if (r.drop.some((d) => d.from === pos) || emptyPara(n)) return; keep.push(n); }); void o;
    if (!keep.length) continue;
    tr.replaceWith(r.from, r.to, S.nodes.toggle.create(attrs, [title, ...keep])); made++; if (r.who) names.add(cx.pageTitle(r.who)); else if (cx.pages.get(ownerId) && cx.pages.get(ownerId).type === "npc") names.add(cx.pageTitle(ownerId));
  }
  if (!made) { if (!quiet) cx.toast("These lines cannot become a Dialog section where they are – move them out of the list first"); return quiet ? null : false; }
  editor.view.dispatch(tr.scrollIntoView()); editor.view.focus();
  const n = found.length - left; const who = [...names].filter(Boolean).join(", ");
  if (!quiet) cx.toast(`${n} spoken line${n === 1 ? "" : "s"} → Dialog section${made === 1 ? "" : "s"}${who ? " · " + who : ""}`);
  return quiet ? { n, owner: who, made } : true;
}

/** Link the names in the selection and say what happened. */
export function resolveNames(editor, { from, to } = editor.state.selection) {
  const r = linkNames(editor, from, to, ownerIdOf(editor)); editor.view.focus(); // so that Ctrl+Z works right away
  const sk = r.skipped.length ? ` · skipped (several pages share the name): ${r.skipped.slice(0, 4).join(", ")}` : "";
  cx.toast(r.count ? `Linked ${r.count} name${r.count === 1 ? "" : "s"} to ${r.pages} page${r.pages === 1 ? "" : "s"}${sk}` : `No page names found in the selection${sk}`);
  return r;
}


// ------------------------------------------------------------------------------------------------- race and age of an NPC
const AGE_RE = /^(?:(?:alter|age)\s*[:=]?\s*)?(?:ca\.?\s*|etwa\s*|about\s*|~\s*)?(\d{1,4})(?:\s*[-\s]?\s*(?:jahre|jahren|jährig|jahre alt|j\.?|years?|yrs?|y|year-old))?(?:\s+(?:alt|old))?$/i;
/**
 * The NPC whose Race / Age a resolve writes to: the open page when it is an NPC, or the NPC of the page card the cursor is in (the card's page is changed in the
 * background). null when the editor is not on an NPC or the app is in read mode. { title, setRace(id), setAge(text) }
 */
export function profileTarget(editor) {
  if (document.body.classList.contains("read-mode")) return null;
  const owner = ownerIdOf(editor); const view = window.codexApp && window.codexApp.view;
  if (view && view.page && view.id === owner) return view.page.type === "npc" && !view.readOnly ? { title: view.page.title, setRace: (id) => view.setRace(id), setAge: (t) => view.setAge(t) } : null;
  const m = owner && cx.pages.get(owner); if (!m || m.type !== "npc") return null;
  return {
    title: m.title,
    setRace: (id) => editPage(owner, (pg) => { pg.relations = (pg.relations || []).filter((r) => r.name !== "Race"); if (id) pg.relations.push({ name: "Race", id, title: cx.pageTitle(id) }); }),
    setAge: (text) => editPage(owner, (pg) => { const t = String(text || "").trim(); pg.props = (pg.props || []).filter((p) => !["age", "alter"].includes(String(p.name).trim().toLowerCase())); if (t) pg.props.push({ name: "Age", type: "text", value: t }); }),
  };
}
/** On an NPC page: a selection that is the name of a Folk / Monster page sets the Race, a number ("35", "Alter: 35", "35 Jahre") sets the Age. { race: page } | { age: "35" } | null */
export function profileFromSelection(editor, from, to) {
  if (!profileTarget(editor)) return null;
  { const a = editor.state.doc.resolve(from); if (!a.parent.isTextblock || !a.sameParent(editor.state.doc.resolve(to))) return null; } // only a bare word / number inside one line
  const text = editor.state.doc.textBetween(from, to, " ").replace(/\s+/g, " ").trim(); if (!text || text.length > 80) return null;
  if (/^(rasse|race|volk|spezies|species|alter|age)\s*[:=]/i.test(text)) return null; // a whole "Rasse: Ironborn" line is resolved as a line: the field is set and the line leaves the text
  const am = AGE_RE.exec(text); if (am) return { age: am[1] };
  const cands = [...cx.pages.values()].filter((m) => (m.type === "folk" || m.type === "monster") && String(m.title || "").trim().length >= 2);
  const exact = cands.filter((m) => fold(m.title.trim()) === fold(text)); if (exact.length === 1) return { race: exact[0] };
  if (exact.length > 1) return { race: exact.find((m) => m.type === "folk") || exact[0] };
  const inside = cands.filter((m) => new RegExp(`(?<!${WORD})${esc(m.title.trim())}(?:e?n|s|er)?(?!${WORD})`, "iu").test(text)).sort((a, b) => b.title.length - a.title.length);
  return inside.length ? { race: inside.find((m) => m.type === "folk") || inside[0] } : null;
}
function applyProfile(editor, prof, from, to) {
  const target = profileTarget(editor); if (!target) return;
  if (prof.race) { target.setRace(prof.race.id); cx.toast(`Race set to ${prof.race.title}`); linkNames(editor, from, to, ownerIdOf(editor)); }
  else { target.setAge(prof.age); cx.toast(`Age set to ${prof.age}`); }
  editor.view.focus();
}

/** "Resolve selection": history lines become events (names inside are linked), everything else gets its names linked. */
/** The Folk / Monster page a word names (exact title first, then a title inside the text). */
function raceByText(text) {
  const t = fold(String(text || "").trim()); if (!t) return null;
  const cands = [...cx.pages.values()].filter((m) => (m.type === "folk" || m.type === "monster") && String(m.title || "").trim().length >= 2);
  const pick = (l) => l.find((m) => m.type === "folk") || l[0];
  const exact = cands.filter((m) => fold(m.title.trim()) === t); if (exact.length) return pick(exact);
  const inside = cands.filter((m) => new RegExp(`(?<!${WORD})${esc(m.title.trim())}(?:e?n|s|er)?(?!${WORD})`, "iu").test(String(text))).sort((a, b) => b.title.length - a.title.length);
  if (inside.length) return pick(inside);
  // the other way round: the word is part of a longer title ("Ironborn (Eisengeborene)", "Stormborn Clans")
  const part = cands.filter((m) => t.length >= 3 && new RegExp(`(?<!${WORD})${esc(t)}(?!${WORD})`, "iu").test(fold(m.title)));
  return part.length === 1 ? part[0] : null;
}

/** "Rasse: Ironborn" and there is no such Folk page: offer to create it or to take another one. Resolves a page meta or null (leave the text). */
function askRace(value, x, y) {
  return new Promise((resolve) => {
    const make = async () => { try { const pg = { id: crypto.randomUUID(), title: value, kind: "page", parentId: await cx.typeGroupId("folk"), type: "folk", tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now() }; const meta = await api.createPage(pg); cx.upsertMeta(meta); return meta; } catch (e) { cx.toast("Could not create the Folk page"); return null; } };
    popMenu(x, y, [{ head: `“${value}” is not in the Folk / Monster library` }, { label: `＋ Create Folk page “${value}” and use it`, fn: async () => resolve(await make()) },
      { label: "Choose an existing Folk / Monster…", fn: async () => { const id = await pickPage({ title: `Which race is “${value}”?`, filter: (p) => p.type === "folk" || p.type === "monster" }); resolve(id ? cx.pages.get(id) || null : null); } },
      { label: "Leave the line as text", fn: () => resolve(null) }], { onCancel: () => resolve(null) });
  });
}

/** Replace the blocks around [from, to] (the children of their common parent) with fn(blocksJson) → blocksJson; the selection then covers the result. Returns false when nothing changed. */
function rewriteBlocks(editor, from, to, fn) {
  const { state } = editor; const doc = state.doc;
  const $a = doc.resolve(from), $b = doc.resolve(Math.max(from, to > from ? to - 1 : to)); let d = $a.sharedDepth($b.pos);
  if ($a.node(d).isTextblock && d > 0) d--; // a selection inside one paragraph: the paragraph is the block (its "Rasse: …" lines, line breaks, section title are resolved too)
  const parent = $a.node(d); if (parent.isTextblock) return false;
  const i0 = $a.index(d), i1 = $b.index(d); let pos = $a.start(d); for (let i = 0; i < i0; i++) pos += parent.child(i).nodeSize;
  const start = pos; const src = []; for (let i = i0; i <= i1; i++) { src.push(parent.child(i).toJSON()); pos += parent.child(i).nodeSize; }
  const end = pos; const res = fn(src); if (!res) return false; if (!res.changed) return { ...res, applied: false };
  const nodes = res.blocks.map((b) => state.schema.nodeFromJSON(b));
  const tr = state.tr.replaceWith(start, end, nodes); const newEnd = start + nodes.reduce((n, x) => n + x.nodeSize, 0);
  tr.setSelection(TextSelection.between(tr.doc.resolve(start), tr.doc.resolve(Math.min(newEnd, tr.doc.content.size))));
  editor.view.dispatch(tr); return { ...res, applied: true };
}

/**
 * Resolve everything in the selection (the whole page when nothing is selected), in one go:
 *   line-break lines → paragraphs · quotes / quote blocks → Dialog · "Alter:" / "Rasse:" lines → the fields of an NPC · "Historie:" … → sections · page names → mentions · time lines → timeline events.
 * The editor steps run in quick succession, so one Ctrl+Z takes them back together.
 */
export async function resolveAll(editor, { compact = false } = {}) {
  let wholePage = false; let { from, to, empty } = editor.state.selection;
  if (empty) wholePage = true;
  const rng = () => (wholePage ? { from: 0, to: editor.state.doc.content.size } : { from: editor.state.selection.from, to: editor.state.selection.to });
  ({ from, to } = rng());
  // all steps belong to one undo step: later transactions are marked as appended to the first one
  let first = null; const view = editor.view; const orig = view.dispatch.bind(view);
  view.dispatch = (tr) => { if (first) { tr.setMeta("appendedTransaction", first); } else if (tr.docChanged) first = tr; orig(tr); }; // focus / blur transactions (a dialog opening) are not the start of the undo step
  const done = {};
  try {
    const owner = ownerIdOf(editor); const target = profileTarget(editor); const isNpc = !!target;
    const roles = (cx.roles && cx.roles()) || undefined;
    // 1. one-paragraph "lines" → paragraphs
    rewriteBlocks(editor, from, to, (b) => RA.explode(b, roles)); ({ from, to } = rng());
    // 2. quotes → a Dialog section where they are, assigned to the speaker ("Corvin:" above the line, the NPC of this page, or asked)
    const qs = quotesIn(editor, from, to);
    if (qs.length) { const r = await resolveDialog(editor, { from, to }, { quiet: true, only: qs }); if (r === false) return; if (r) done.dialog = r; ({ from, to } = rng()); }
    // 3. Alter / Rasse → fields, headings-by-colon → sections
    const raceChoices = new Map(); const findRace = (v) => raceChoices.get(fold(String(v || "").trim())) || raceByText(v);
    if (isNpc) { // a race that is not in the library: create it / pick another one first
      let at = { x: 200, y: 200 }; try { const c = editor.view.coordsAtPos(editor.state.selection.from); at = { x: c.left, y: c.bottom + 4 }; } catch (e) { /* off screen */ }
      for (const b of blocksIn(editor.state, from, to)) { const m = /^(?:rasse|race|volk|spezies|species)\s*[:=]\s*(.+)$/i.exec(b.text); if (!m) continue; const v = m[1].replace(/[\s,;.]+$/, "").trim(); if (!v || findRace(v)) continue; const pg = await askRace(v, at.x, at.y); if (pg) raceChoices.set(fold(v), pg); }
    }
    const st = rewriteBlocks(editor, from, to, (b) => RA.structure(b, { isNpc, roles, findRace }));
    if (st && st.applied) { ({ from, to } = rng()); if (st.age) { target.setAge(st.age); done.age = st.age; } if (st.race) { target.setRace(st.race.id); done.race = st.race.title; } if (st.sections.length) done.sections = st.sections.map((x) => x.title || x.role); }
    // a race word that is not in the library is reported, not guessed
    if (isNpc && st && st.unknownRace) done.unknownRace = st.unknownRace;
    // 4. page names → mentions
    let ln = linkNames(editor, from, to, owner); ({ from, to } = rng());
    if (ln.ambiguous.length) { // a name that two pages share: ask which one
      const pick = await askAmbiguous(ln.ambiguous);
      if (pick.size) { const l2 = linkNames(editor, from, to, owner, pick); ({ from, to } = rng()); ln = { ...ln, count: ln.count + l2.count, pages: ln.pages + l2.pages, skipped: l2.skipped }; }
    }
    if (ln.count) done.names = ln; if (ln.skipped.length) done.skippedNames = ln.skipped;
    // 5. time lines → timeline events (opens the event dialog for a single line)
    if (!compact && !wholePage && blocksIn(editor.state, from, to).some((b) => TL.parseTimeLine(b.text))) { view.dispatch = orig; await resolveTimeline(editor, { from, to }); done.timeline = true; }
  } finally { view.dispatch = orig; }
  editor.view.focus();
  const bits = [];
  if (done.names) bits.push(`${done.names.count} name${done.names.count === 1 ? "" : "s"} linked`);
  if (done.dialog) bits.push(`${done.dialog.n} spoken line${done.dialog.n === 1 ? "" : "s"} → Dialog section${done.dialog.made === 1 ? "" : "s"}${done.dialog.owner ? " · " + done.dialog.owner : ""}`);
  if (done.age) bits.push(`age ${done.age}`); if (done.race) bits.push(`race ${done.race}`);
  if (done.sections) bits.push(`section${done.sections.length === 1 ? "" : "s"}: ${done.sections.join(", ")}`);
  if (done.timeline) bits.push("timeline events");
  const dup = done.skippedNames ? ` · not linked (several pages share the name): ${done.skippedNames.slice(0, 4).join(", ")}` : "";
  const miss = dup + (done.unknownRace ? ` · race “${done.unknownRace}” is not in the Folk / Monster library (left as text)` : "");
  cx.toast((bits.length ? "Resolved: " + bits.join(" · ") : done.skippedNames ? "Nothing linked" : `Nothing to resolve here – no page name, spoken line, Alter / Rasse line or section found in ${blocksIn(editor.state, Math.min(from, editor.state.doc.content.size), Math.min(to, editor.state.doc.content.size)).length} text block(s)`) + miss + (wholePage && bits.length ? " (whole page – Ctrl+Z undoes it)" : ""), { ms: miss || !bits.length ? 4500 : 1800 });
}

export async function resolveSelection(editor, { compact = false } = {}) {
  try {
    const { from, to, empty } = editor.state.selection;
    if (!empty && !compact && selectionIsStatBlock(editor)) { resolveStatBlock(editor); return; } // a whole stat block selected: that is what the DM means
    if (!empty) { const prof = profileFromSelection(editor, from, to); if (prof) { applyProfile(editor, prof, from, to); return; } } // just "Elf" or "35" selected: set the field
    await resolveAll(editor, { compact });
  } catch (e) { console.error("resolve failed", e); cx.toast("Resolve stopped: " + (e && e.message ? e.message : e) + " – right-click the selection → “Copy debug info” and send it to me", { ms: 6000 }); }
}

/** What Resolve sees in the selection, as text for a bug report (right-click → Copy debug info). */
export function debugInfo(editor) {
  const { state } = editor; const { from, to } = state.selection; const info = { version: (window.codexApp && window.codexApp.version) || null, selection: { from, to, type: state.selection.constructor.name }, owner: ownerIdOf(editor), ownerType: (cx.pages.get(ownerIdOf(editor)) || {}).type || null, nested: (editor.options && editor.options.cxNested) || 0 };
  try { info.slice = state.doc.slice(from, to).content.toJSON(); } catch (e) { info.slice = String(e); }
  try { const m = nameMatcher(ownerIdOf(editor)); info.names = m.find(state.doc.textBetween(from, to, "\n", leaf)); info.names = { found: info.names.out.map((h) => h.page.title), skipped: [...info.names.skipped], ambiguous: [...info.names.ambiguous.values()].map((a) => a.name) }; } catch (e) { info.names = String(e); }
  try { info.quotes = quotesIn(editor, from, to).map((f) => ({ label: f.label || null, speaker: f.speaker ? f.speaker.title : null, slice: !!f.slice, text: (f.para && JSON.stringify(f.para)).slice(0, 120) })); } catch (e) { info.quotes = String(e); }
  try { const above = state.doc.resolve(from); info.parents = []; for (let d = above.depth; d >= 0; d--) info.parents.push(above.node(d).type.name + (above.node(d).attrs && above.node(d).attrs.role ? ":" + above.node(d).attrs.role : "")); } catch (e) { /* ignore */ }
  return JSON.stringify(info, null, 1).slice(0, 12000);
}

/** More section-aware right-click items can be registered here: (editor, section|null, {from,to}) => item | [items] | null. */
export const sectionTools = [];
/** The section (toggle with a role) around a position: { role, pos, node } or null. Works inside page cards too (their own editor). */
export function sectionAt(editor, pos) {
  const $p = editor.state.doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) { const n = $p.node(d); if (n.type.name === "toggle" && n.attrs.role) return { role: n.attrs.role, node: n, pos: $p.before(d) }; }
  return null;
}
/** The text of the selection, blocks separated by line breaks. */
export const selectedText = (editor) => { const { from, to } = editor.state.selection; return editor.state.doc.textBetween(from, to, "\n", " ").trim(); };

/** The right-click menu on a selection. */
export function openResolveMenu(editor, x, y, { compact = false } = {}) {
  const { from, to } = editor.state.selection;
  const hasTime = !compact && blocksIn(editor.state, from, to).some((b) => TL.parseTimeLine(b.text));
  const ex = (cmd) => () => { editor.view.focus(); document.execCommand(cmd); };
  const hasQuote = !hasTime && quotesIn(editor, from, to).length > 0;
  const isStat = !compact && selectionIsStatBlock(editor);
  const prof = profileFromSelection(editor, from, to);
  const main = hasTime ? "Resolve selection → everything (incl. timeline events)" : "Resolve selection → names, dialog, sections, age & race";
  const items = [{ head: "Selection" }, ...(prof ? [{ label: prof.race ? `Resolve selection → set race: ${prof.race.title}` : `Resolve selection → set age: ${prof.age}`, fn: () => applyProfile(editor, prof, from, to) }] : []), ...(isStat ? [{ label: "Resolve selection → stat block", fn: () => resolveStatBlock(editor) }] : []), ...(prof || isStat ? [] : [{ label: main, fn: () => resolveSelection(editor, { compact }) }])];
  if (prof || isStat || hasTime || hasQuote) items.push({ label: "Only link the page names", fn: () => resolveNames(editor, { from, to }) });
  if (hasQuote || (hasTime && quotesIn(editor, from, to).length)) items.push({ label: "Quotes → Dialog section (here)", fn: () => resolveDialog(editor, { from, to }, { x, y }) });
  if (!hasTime && !compact) items.push({ label: "Timeline event from selection…", fn: () => resolveTimeline(editor, { from, to }, { force: true }) });
  // tools that depend on the section the selection sits in
  const sec = sectionAt(editor, from);
  if (sec && sec.role === "history") items.push({ head: "History" }, { label: "🕰 Add to timeline…", fn: () => openHistoryToTimeline({ editor, text: selectedText(editor), pageId: ownerIdOf(editor) }) });
  if (sec && sec.role === "culture") items.push({ head: "Culture" }, { label: "🎎 Mark as Culture Lore…", fn: () => markCultureLore({ editor, text: selectedText(editor), pageId: ownerIdOf(editor) }) });
  for (const x2 of sectionTools) { const it = x2(editor, sec, { from, to }); if (it) items.push(...(Array.isArray(it) ? it : [it])); }
  if (editor.isActive("table") && editor.can().deleteRow) { const t = tableMenuItems(editor); if (t.length > 1) items.push(...t); } // a selection inside a table cell: the row / column entries are here too
  items.push({ label: "Cut", fn: ex("cut") }, { label: "Copy", fn: ex("copy") }, { label: "Copy debug info (what Resolve sees)", fn: async () => { try { await navigator.clipboard.writeText(debugInfo(editor)); cx.toast("Copied – paste it into the chat"); } catch (e) { cx.toast("Could not copy: " + e.message); } } });
  popMenu(x, y, items);
}
