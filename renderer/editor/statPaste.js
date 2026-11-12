/**
 * Text → stat block in the editor: pasting a D&D Beyond block, Resolve on selected text, "Paste from D&D Beyond / text…" on a stat block, the slash command.
 * The reading itself is src/statText.js (pure, unit-tested); this file only puts the result on the page.
 */
import * as ST from "../../src/statText.js";
import { cx } from "../cx.js";
import { addStatBlock, showStatsSection } from "../views/sections.js";

const ownerPage = () => { const id = (cx.currentPageId && cx.currentPageId()) || null; return id ? cx.pages.get(id) : null; };

/** Only the open page's own editor takes pasted stat blocks (not ideas, synced blocks or cards). */
export const isMainEditor = (editor) => !!editor && !(editor.options && editor.options.cxOwner) && !editor.view.dom.classList.contains("cx-compact") && !!editor.state.schema.nodes.statBlock;

/** What was and was not recognised, in one line. */
export function describeParse(r) {
  const f = r.found || {}; const miss = [];
  if (!f.ac) miss.push("Armor Class"); if (!f.hp) miss.push("Hit Points"); if ((f.abilities || 0) < 6) miss.push("the six ability scores"); if (!f.cr && !f.subtitle) miss.push("Challenge");
  return miss.length ? "Missing: " + miss.join(", ") : "";
}

/** Put a parsed stat block on the page (Stats section). `text` is kept for “Paste as text instead”. Returns true when it was added. */
export function insertParsed(editor, r, { text = "", from = null, to = null, undoText = null } = {}) {
  if (!r || !r.ok) return false;
  const data = { ...r.sb }; if (!data.name) { const pg = ownerPage(); data.name = (pg && pg.title) || "Creature"; }
  if (from != null && to != null && to > from) { try { editor.view.dispatch(editor.state.tr.deleteRange(from, to)); } catch (e) { /* the text stays */ } }
  const pg = ownerPage(); const res = addStatBlock(editor, { data, extra: true, type: (pg || {}).type || "page", edit: false, where: "cursor" }); showStatsSection(editor); // an existing Stats section takes it (that is where stat blocks live); a missing one is made where the cursor is
  const warn = r.warnings && r.warnings.length ? " · " + r.warnings[0] + (r.warnings.length > 1 ? " (+" + (r.warnings.length - 1) + " more)" : "") : "";
  cx.toast("Stat block “" + data.name + "” " + (res === "created" ? "made in a new Stats section" : "added to the Stats section") + warn, { action: { label: undoText ? "Paste as text" : "Undo", fn: () => { editor.commands.undo(); if (undoText) { bypass = true; try { editor.view.pasteText(undoText); } finally { bypass = false; } } } } });
  return true;
}

let bypass = false;
/** Paste handler hook: returns true when the clipboard text was turned into a stat block. */
export function tryPasteStatBlock(editor, text) {
  if (bypass || cx.settings.pasteStatBlocks === false || !isMainEditor(editor) || !editor.isEditable) return false;
  if (!ST.looksLikeStatBlock(text)) return false;
  const r = ST.parseStatText(text); if (!r.ok) return false;
  return insertParsed(editor, r, { text, undoText: text });
}

/** The text of the selected blocks, one block per line. */
export function selectionLines(editor, { from, to } = editor.state.selection) {
  const out = []; const st = editor.state;
  st.doc.nodesBetween(from, to, (node, pos) => { if (node.isTextblock) { const a = Math.max(from, pos + 1), b = Math.min(to, pos + node.nodeSize - 1); const t = st.doc.textBetween(a, b, "\n", (n) => (n.type.name === "pageMention" ? n.attrs.label || "" : n.type.name === "hardBreak" ? "\n" : "")); if (t.trim()) out.push(t); return false; } });
  return out.join("\n");
}
export const selectionIsStatBlock = (editor) => { const { from, to, empty } = editor.state.selection; return !empty && isMainEditor(editor) && ST.looksLikeStatBlock(selectionLines(editor, { from, to })); };

/** Resolve → stat block: the selected text is replaced by a stat block in the Stats section. */
export function resolveStatBlock(editor) {
  const { from, to } = editor.state.selection; const r = ST.parseStatText(selectionLines(editor, { from, to }));
  if (!r.ok) { cx.toast("That text does not read like a stat block. " + describeParse(r)); return false; }
  return insertParsed(editor, r, { from, to });
}

/** Ask for text (slash command) – parse – add. */
export async function pasteStatDialog(editor, askMulti) {
  const txt = await askMulti("Stat block from text", { ok: "Make stat block", placeholder: "Zombie\nMedium Undead, Neutral Evil\nArmor Class 8\nHit Points 22 (3d8 + 9)\n…", note: "Paste a stat block from D&D Beyond, a PDF or a book (2014 and 2024 layouts). It is added to the Stats section." });
  if (!txt) return editor.commands.focus();
  const r = ST.parseStatText(txt); if (!r.ok) { cx.toast("That text does not read like a stat block. " + describeParse(r)); return editor.commands.focus(); }
  insertParsed(editor, r);
}
