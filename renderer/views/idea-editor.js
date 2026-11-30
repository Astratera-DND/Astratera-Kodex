/**
 * Rich text for ideas (and other small embedded fields): the same editor as a page, in compact form.
 * Also the helpers around it: plain text <-> document, copy with formatting, nodes to insert into a page.
 */
import { Editor } from "@tiptap/core";
import { createEditor } from "../editor/editor.js";
import { schemaExtensions } from "../../src/editor/schema.js";
import { docText } from "../../src/docText.js";
import { cx } from "../cx.js";

export const textToDoc = (t) => ({ type: "doc", content: String(t || "").split(/\n/).map((l) => (l ? { type: "paragraph", content: [{ type: "text", text: l }] } : { type: "paragraph" })) });
/** The document of an idea; ideas made by v0.5 only have `text`. */
export const ideaDoc = (i) => (i && i.doc && Array.isArray(i.doc.content) ? i.doc : textToDoc(i && i.text));
export const plainText = (doc) => docText(doc).replace(/\n{3,}/g, "\n\n").trim();
export const docIsEmpty = (doc) => !plainText(doc) && !/"type":"(image|audio|embed|bookmark|pageLink|databaseView|sharedBlock)"/.test(JSON.stringify(doc || {}));

/** Mount a compact rich-text editor. onKey(e) -> true swallows the key. Returns { editor, destroy, focus, doc, clear }. */
export function mountMiniEditor(host, { doc = null, placeholder = "Type '/' for commands", editable = true, onUpdate = null, onKey = null, autofocus = false, nested = false, ownerId = null, chain = null, todoLink = null, blockTools = false } = {}) {
  host.classList.add("cx-mini");
  const editor = createEditor({ element: host, doc: doc || textToDoc(""), editable, placeholder, compact: true, blockTools, nested, ownerId, chain, todoLink, onUpdate: (ed) => onUpdate && onUpdate(ed.getJSON(), ed), onKeyDown: onKey });
  if (autofocus) setTimeout(() => { if (!editor.isDestroyed) editor.commands.focus("end"); }, 0);
  return {
    editor,
    focus: () => { if (!editor.isDestroyed) editor.commands.focus("end"); },
    doc: () => editor.getJSON(),
    clear: () => editor.commands.setContent(textToDoc("")),
    isFocused: () => !editor.isDestroyed && editor.isFocused,
    destroy: () => { if (!editor.isDestroyed) editor.destroy(); },
  };
}

/** HTML of a document without showing it (for the clipboard). */
export function docToHtml(doc) {
  const ed = new Editor({ element: document.createElement("div"), extensions: schemaExtensions(), content: doc });
  try { return ed.getHTML(); } finally { ed.destroy(); }
}

/** Copy an idea: plain text plus formatted HTML, so pasting into a page / mail / Discord keeps what the target supports. */
export async function copyIdea(idea) {
  const doc = ideaDoc(idea); const text = plainText(doc);
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([docToHtml(doc)], { type: "text/html" }) })]);
    } else await navigator.clipboard.writeText(text);
  } catch (e) {
    try { await navigator.clipboard.writeText(text); }
    catch (e2) { const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (_) { /* nothing more to try */ } ta.remove(); }
  }
  cx.toast("Copied");
}

/**
 * Editors for a list of idea rows. Rows are drawn as `.cx-idea-ed[data-id]` placeholders; the editor of a row is created when it
 * comes near the viewport (so a long Inbox stays cheap) and saves its changes 600 ms after the last key.
 */
export class RowEditors {
  constructor() { this.eds = new Map(); this.timers = new Map(); this.pending = new Map(); this.io = null; }
  mount(root) {
    this.destroy();
    const hosts = [...root.querySelectorAll(".cx-idea-ed[data-id]")];
    const make = (h) => {
      if (h.dataset.ready) return; h.dataset.ready = "1"; const id = h.dataset.id; const idea = cx.ideas.find((x) => x.id === id); if (!idea) return;
      const m = mountMiniEditor(h, { doc: ideaDoc(idea), placeholder: "Empty idea", onUpdate: (doc) => this.changed(id, doc), onKey: (e) => { if (e.key === "Escape") { m.editor.commands.blur(); return true; } return false; } });
      this.eds.set(id, m);
    };
    if ("IntersectionObserver" in window) {
      this.io = new IntersectionObserver((entries) => { for (const en of entries) if (en.isIntersecting) { make(en.target); this.io.unobserve(en.target); } }, { rootMargin: "500px" });
      hosts.forEach((h) => this.io.observe(h));
    } else hosts.forEach(make);
  }
  changed(id, doc) {
    this.pending.set(id, doc); clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => this.flushOne(id), 600));
  }
  async flushOne(id) {
    clearTimeout(this.timers.get(id)); const doc = this.pending.get(id); if (!doc) return; this.pending.delete(id);
    if (docIsEmpty(doc)) return; // never wipe an idea by accident; delete it explicitly
    await cx.updateIdea(id, { doc });
  }
  async flushAll() { for (const id of [...this.pending.keys()]) await this.flushOne(id); }
  hasFocus() { for (const m of this.eds.values()) if (m.isFocused()) return true; return false; }
  /** The live document of a row (what is on screen), else the stored one. */
  docOf(id) { const m = this.eds.get(id); return m && !m.editor.isDestroyed ? m.doc() : null; }
  destroy() { if (this.io) { this.io.disconnect(); this.io = null; } for (const m of this.eds.values()) m.destroy(); this.eds.clear(); }
}
