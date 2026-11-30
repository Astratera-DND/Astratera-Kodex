/**
 * Links to one block (paragraph, section, heading, list …) of a page. The block gets a stable id (`bid`) the first time it is linked;
 * the id travels with the block, so a link survives moving it, turning it into another block type and (via the server lookup) moving it to another page.
 * The link itself is an ordinary page mention that also carries the id. Copied as `astratera-lore://open/<workspace>/<page>?block=<id>` – pasting that anywhere in an editor makes the chip.
 */
import { cx, api, askText } from "../cx.js";

const rand = () => "b_" + Math.random().toString(36).slice(2, 10);
const clip = (t, n = 48) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
export const blockText = (node) => clip(node.type.name === "toggle" && node.firstChild ? node.firstChild.textContent : node.textContent);

/** Position of the block with that id, or null. */
export function findBid(doc, bid) { let at = null; doc.descendants((n, pos) => { if (at === null && n.attrs && n.attrs.bid === bid) { at = pos; return false; } return at === null; }); return at; }

/** Gives the block at `pos` an id (when it has none yet) and returns it; null when this kind of block cannot carry one. */
export function ensureBid(editor, pos) {
  const node = editor.state.doc.nodeAt(pos); if (!node || !node.type.spec.attrs || !("bid" in node.type.spec.attrs)) return null;
  if (node.attrs.bid) return node.attrs.bid;
  const bid = rand(); editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, bid }).setMeta("addToHistory", false)); return bid;
}

export const ownerOf = (editor) => (editor.options && editor.options.cxOwner) || (cx.currentPageId && cx.currentPageId()) || null;
export function blockUrl(pageId, bid) { return `astratera-lore://open/${encodeURIComponent((cx.settings && cx.settings.name) || "workspace")}/${pageId}?block=${bid}&focus=0`; }
export const parseBlockUrl = (t) => { const m = /^astratera-lore:\/\/open\/[^/]+\/([\w-]+)\?(?:[^#\s]*&)?block=([\w-]+)/.exec(String(t || "").trim()); return m ? { pageId: m[1], bid: m[2] } : null; };

/** Block menu: copy a link to the block at `pos`. */
export async function copyBlockLink(editor, pos) {
  const pid = ownerOf(editor); if (!pid) return cx.toast("Save this page first");
  const bid = ensureBid(editor, pos); if (!bid) return cx.toast("This kind of block cannot be linked – link its section or paragraph instead");
  const url = blockUrl(pid, bid);
  try { await navigator.clipboard.writeText(url); cx.toast("Link to this block copied – paste it into any text to link here"); } catch (e) { await askText("Link to this block", "", url); }
}

/** The chip for a block of a page: { type: "pageMention", … } */
export function mentionFor(pageId, bid, blabel) {
  const pg = cx.pages.get(pageId);
  return { type: "pageMention", attrs: { id: pageId, label: (pg && pg.title) || "Page", block: bid, blabel: clip(blabel, 40) } };
}

/** Pasted block URL -> chip (the text of the block is read from the page when it is another page). */
export async function pasteBlockLink(editor, link) {
  let label = ""; const ownId = ownerOf(editor);
  if (link.pageId === ownId) { const at = findBid(editor.state.doc, link.bid); if (at !== null) label = blockText(editor.state.doc.nodeAt(at)); }
  else { try { const pg = await api.page(link.pageId); let found = null; (function walk(n) { if (found || !n) return; if (n.attrs && n.attrs.bid === link.bid) { found = n; return; } (n.content || []).forEach(walk); })(pg.doc); if (found) { const t = (x) => (x.text || "") + (x.content || []).map(t).join(""); label = clip(found.type === "toggle" ? t((found.content || [])[0] || {}) : t(found)); } } catch (e) { /* page unknown here: the chip still works by id */ } }
  editor.chain().focus().insertContent([mentionFor(link.pageId, link.bid, label), { type: "text", text: " " }]).run();
}

/** Every block of the page that has text (paragraph, heading, list item, toggle / section title): { pos, end, text, kind } – `pos..end` is the text line that stands for the block. */
export function listBlocks(editor) {
  const items = []; editor.state.doc.descendants((n, pos, parent, index) => {
    if (n.isTextblock && parent && parent.type.name === "toggle" && index === 0) return false; // a toggle's title is the toggle itself
    if (!n.isTextblock && n.type.name !== "toggle") return true;
    const text = blockText(n); if (!text) return true;
    const line = n.type.name === "toggle" ? n.firstChild : n; const from = n.type.name === "toggle" ? pos + 1 : pos;
    items.push({ pos, end: from + line.nodeSize, text, kind: n.type.name === "toggle" ? (n.attrs.role ? "§" : "▸") : n.type.name === "heading" ? "H" : "¶" });
    return n.type.name === "toggle"; // text blocks of a toggle's body are reached through the toggle node; its title paragraph is the toggle itself
  });
  return items;
}

/** The block the cursor is in – when that line has no text (or is no block of its own) the closest one before / after it. */
export function currentBlock(editor, items = listBlocks(editor)) {
  const c = editor.state.selection.$from.pos; let best = null, bd = Infinity;
  for (const it of items) { const d = c < it.pos ? it.pos - c : c > it.end ? c - it.end : 0; if (d < bd || (d === bd && best && it.pos > best.pos)) { best = it; bd = d; } }
  return best;
}

/** A small picker of the blocks of this page; `preselect` (a block) is highlighted at the start. Resolves with the chosen block or null. */
function pickBlock(editor, { title = "Link to a block of this page", preselect = null } = {}) {
  return new Promise((resolve) => {
    const items = listBlocks(editor);
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker"><div class="cx-modal-title">${title}</div><input class="cx-input" placeholder="Search blocks…" /><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let shown = [], idx = 0, first = true;
    const fold = (s) => String(s).toLowerCase(); const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const q = fold(input.value); shown = items.filter((i) => !q || fold(i.text).includes(q)).slice(0, 400);
      if (first) { first = false; const k = preselect ? shown.findIndex((i) => i.pos === preselect.pos) : -1; if (k >= 0) idx = k; }
      idx = Math.min(idx, Math.max(0, shown.length - 1));
      list.innerHTML = shown.map((i, k) => `<div class="cx-picker-item${k === idx ? " is-active" : ""}" data-i="${k}"><span class="cx-picker-ico">${i.kind}</span><span class="cx-picker-title">${esc(i.text)}</span></div>`).join("") || `<div class="cx-dim" style="padding:8px">No blocks with text yet.</div>`;
      list.querySelectorAll(".cx-picker-item").forEach((n) => { n.onmousedown = (e) => { e.preventDefault(); done(shown[Number(n.dataset.i)]); }; });
      const a = list.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" });
    };
    input.addEventListener("input", () => { idx = 0; draw(); });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); } else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(shown.length - 1, idx + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); } else if (e.key === "Enter") { e.preventDefault(); if (shown[idx]) done(shown[idx]); }
    });
    document.body.appendChild(wrap); draw(); input.focus();
  });
}

/** "/" menu: pick a block of this page and insert a link chip to it. */
export function pickBlockOfThisPage(editor) {
  return pickBlock(editor).then((hit) => {
    if (!hit) return editor.commands.focus();
    const bid = ensureBid(editor, hit.pos); const pid = ownerOf(editor);
    if (!bid || !pid) return cx.toast("That block cannot be linked");
    editor.chain().focus().insertContent([mentionFor(pid, bid, hit.text), { type: "text", text: " " }]).run();
  });
}

/** Alt+L / toolbar: the block picker with the line of the cursor already selected; the chosen block's link goes to the clipboard (pasting it makes the chip). */
export async function linkBlockHere(editor) {
  if (!editor || editor.isDestroyed) return;
  if (editor.view.dom.closest && editor.view.dom.closest(".cx-synced")) return cx.toast("Blocks inside a synced block cannot be linked – link the page or a block around it");
  if (!ownerOf(editor)) return cx.toast("Save this page first");
  const hit = await pickBlock(editor, { title: "Copy a link to a block", preselect: currentBlock(editor) });
  if (!hit) return editor.commands.focus();
  await copyBlockLink(editor, hit.pos); editor.commands.focus();
}

/** A copy of a block (JSON or node) without block ids – a duplicate must not take over the id of the original. */
export function withoutBids(json) { const strip = (n) => { if (!n || typeof n !== "object") return n; const o = { ...n }; if (o.attrs && o.attrs.bid) { o.attrs = { ...o.attrs, bid: null }; } if (o.content) o.content = o.content.map(strip); return o; }; return strip(json); }

/** Node -> the same node without block ids (for duplicate). */
export function nodeWithoutBids(schema, node) { try { return schema.nodeFromJSON(withoutBids(node.toJSON())); } catch (e) { return node; } }
