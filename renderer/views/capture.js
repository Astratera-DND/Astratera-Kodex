/**
 * Quick idea capture. One rich-text box (the page editor in compact form: lists, toggles, colours, images, @ links …), two targets:
 * the global Inbox (first press) or the page you are on (press the shortcut again – "double tap"; a third press goes back).
 * Ctrl+Enter or the Save button saves, Enter is a new line like everywhere else, Esc cancels.
 * An idea can get a group ("encounter" …), and "✎ Edit existing…" (Alt+E) loads an open idea to change it instead of adding a new one.
 * Used by the in-app overlay (Alt+I) and by the small always-on-top capture window (global hotkey, works while Kurator has focus).
 */
import { cx, esc, IDEA_KINDS } from "../cx.js";
import { matches, labelOf } from "../shortcuts.js";
import { mountMiniEditor, textToDoc, docIsEmpty, ideaDoc, plainText } from "./idea-editor.js";
import { attachTagInput } from "./tagInput.js";
import * as IT from "../../src/ideaTags.js";

/**
 * @param host      element to fill
 * @param getCurrent  () => {id, title} | null | Promise of that – the page the idea would be attached to
 * @param prefill   a document (or plain text) to start with, e.g. the selected text of the page
 * @param source    { pageId, quote } – where the idea comes from (the page and the selected text); default: the current page
 * @param onClose   ({ saved, label }) => void
 */
export function mountCapture(host, { getCurrent, prefill = null, source = null, onClose = () => {} }) {
  host.innerHTML = `<div class="cx-cap"><div class="cx-cap-head"><span class="cx-cap-title">💡 Quick idea</span><span class="cx-cap-targets"></span><span class="cx-spacer"></span><button type="button" class="cx-link" data-edit title="Change an idea you already saved (Alt+E)">✎ Edit existing…</button></div><div class="cx-cap-kinds"></div><div class="cx-cap-group"><span class="cx-dim">Tags</span><span class="cx-tagfield"><input class="cx-input" maxlength="200" placeholder="# optional, e.g. encounter, lore"></span><span class="cx-cap-gchips"></span></div><div class="cx-cap-ed"></div><div class="cx-cap-foot"><span class="cx-cap-hint"></span><button type="button" class="cx-btn cx-btn-primary" data-save>Save</button></div></div>`;
  const targets = host.querySelector(".cx-cap-targets"), hint = host.querySelector(".cx-cap-hint"), edHost = host.querySelector(".cx-cap-ed");
  const kindsEl = host.querySelector(".cx-cap-kinds"); let target = "inbox", kind = "idea", current = null, closed = false, note = "", editing = null;
  const gin = host.querySelector(".cx-cap-group input"), gchips = host.querySelector(".cx-cap-gchips"), titleEl = host.querySelector(".cx-cap-title"), editBtn = host.querySelector("[data-edit]");
  const draw = () => {
    titleEl.innerHTML = editing ? `<span class="cx-cap-editing">✎ Editing an idea</span>` : "💡 Quick idea"; editBtn.textContent = editing ? "✕ Stop editing" : "✎ Edit existing…";
    const groups = cx.ideaGroups(); const on = new Set(IT.split(gin.value).map((t) => t.toLowerCase()));
    gchips.innerHTML = groups.slice(0, 5).map((g) => `<button type="button" class="cx-chip cx-grp-chip${on.has(g.toLowerCase()) ? " is-on" : ""}" data-g="${esc(g)}" data-c="${cx.ideaTagColor(g)}">#${esc(g)}</button>`).join("");
    gchips.querySelectorAll("[data-g]").forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); const cur = IT.split(gin.value); const k = cur.findIndex((t) => t.toLowerCase() === b.dataset.g.toLowerCase()); if (k >= 0) cur.splice(k, 1); else cur.push(b.dataset.g); gin.value = cur.join(", "); draw(); m.focus(); }));
    targets.style.display = editing ? "none" : "";
    targets.innerHTML = `<button type="button" class="cx-chip${target === "inbox" ? " is-on" : ""}" data-t="inbox">Inbox</button><button type="button" class="cx-chip${target === "page" ? " is-on" : ""}${current ? "" : " is-off"}" data-t="page" title="${current ? "" : "No page is open"}">${current && current.isType ? "This type" : "This page"}${current ? ": " + esc((current.title || "Untitled").slice(0, 28)) : ""}</button>`;
    targets.querySelectorAll("[data-t]").forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); set(b.dataset.t); m.focus(); }));
    kindsEl.innerHTML = Object.entries(IDEA_KINDS).map(([k, v]) => `<button type="button" class="cx-chip${kind === k ? " is-on" : ""}" data-k="${k}" title="${esc(v.label)}">${v.icon} ${esc(v.short)}</button>`).join("");
    kindsEl.querySelectorAll("[data-k]").forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); kind = b.dataset.k; draw(); m.focus(); }));
    hint.textContent = note || (editing ? "Ctrl+Enter saves the changes · Esc cancels" : `Ctrl+Enter saves · Enter = new line · ${labelOf("quickIdea")} again switches target · Alt+E edits an existing idea · Esc cancels`);
  };
  const set = (t) => { if (t === "page" && !current) { note = "No page is open – this idea goes to the Inbox."; draw(); setTimeout(() => { note = ""; draw(); }, 2200); return; } target = t; note = ""; draw(); };
  const load = async () => { try { current = (await getCurrent()) || null; } catch (e) { current = null; } draw(); };
  const tap = async () => { await load(); set(target === "inbox" ? "page" : "inbox"); m.focus(); };
  const finish = (saved, label) => { if (closed) return; closed = true; m.destroy(); onClose({ saved, label }); };
  const save = async () => {
    const doc = m.doc(); if (docIsEmpty(doc)) { edHost.classList.add("is-shake"); setTimeout(() => edHost.classList.remove("is-shake"), 300); return; }
    const toPage = target === "page" && current; m.editor.setEditable(false);
    if (editing) { try { await cx.updateIdea(editing.id, { doc, kind, group: gin.value.trim() }); finish(true, "Idea updated"); } catch (e) { m.editor.setEditable(true); note = "Could not save: " + e.message; draw(); } return; }
    try { await cx.addIdea(doc, toPage ? current.id : null, kind, source || (current ? { pageId: current.id } : null), gin.value.trim()); const as = kind === "idea" ? "" : ` (${IDEA_KINDS[kind].short.toLowerCase()})`; finish(true, toPage ? `Saved to “${current.title || "Untitled"}”${as}` : `Saved to the Inbox${as}`); }
    catch (e) { m.editor.setEditable(true); note = "Could not save: " + e.message; draw(); }
  };
  // a slash / @ menu being open owns Esc and Enter
  const menuOpen = () => [...document.querySelectorAll(".cx-menu")].some((n) => n.isConnected && n.style.display !== "none" && !n.hidden && n.getClientRects().length > 0);
  const m = mountMiniEditor(edHost, {
    doc: prefill ? (typeof prefill === "string" ? textToDoc(prefill) : prefill) : null, placeholder: "Type your idea…  (/ for blocks, @ to link a page)",
    onKey: (e) => {
      if (e.isComposing) return false;
      if (matches(e, "quickIdea")) { if (e.defaultPrevented) return true; e.preventDefault(); tap(); return true; } // the page-level handler may already have taken this press
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "e") { e.preventDefault(); pickIdea(); return true; }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); return true; }
      if (e.key === "Escape" && !menuOpen()) { e.preventDefault(); finish(false); return true; }
      return false;
    },
  });
  // ---- pick an open idea and change it here instead of adding a new one
  const stopEditing = () => { editing = null; m.editor.commands.setContent(textToDoc("")); kind = "idea"; gin.value = ""; draw(); m.focus(); };
  const startEditing = (idea) => { editing = idea; kind = idea.kind || "idea"; gin.value = IT.line(IT.tagsOf(idea)); m.editor.commands.setContent(ideaDoc(idea)); draw(); setTimeout(() => m.focus(), 0); };
  const pickIdea = async () => {
    if (editing) return stopEditing(); if (host.querySelector(".cx-cap-pick")) return;
    await cx.refreshIdeas(); const cap = host.querySelector(".cx-cap"); const box = document.createElement("div"); box.className = "cx-cap-pick";
    box.innerHTML = `<div class="cx-cap-title">✎ Which idea?</div><input class="cx-input" placeholder="Search your open ideas…"><div class="cx-cap-pick-list"></div>`; cap.appendChild(box);
    const inp = box.querySelector("input"), list = box.querySelector(".cx-cap-pick-list"); let items = [], idx = 0;
    const close = () => { box.remove(); m.focus(); };
    const drawList = () => {
      const q = inp.value.trim().toLowerCase();
      items = cx.ideas.filter((i) => !i.done && (!q || i.text.toLowerCase().includes(q) || (i.group || "").toLowerCase().includes(q) || ((cx.pages.get(i.pageId) || {}).title || "").toLowerCase().includes(q))).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))).slice(0, 40);
      if (idx >= items.length) idx = Math.max(0, items.length - 1);
      list.innerHTML = items.map((i, k) => `<div class="cx-cap-pick-it${k === idx ? " is-on" : ""}" data-i="${k}"><div>${esc(plainText(ideaDoc(i)).split("\n")[0].slice(0, 90) || "(empty)")}</div><div class="cx-dim">${i.group ? "#" + esc(i.group) + " · " : ""}${i.pageId ? esc((cx.pages.get(i.pageId) || {}).title || "page") : "Inbox"}</div></div>`).join("") || `<div class="cx-dim">No open ideas${q ? " match" : ""}.</div>`;
      list.querySelectorAll("[data-i]").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); const it = items[Number(n.dataset.i)]; box.remove(); startEditing(it); }));
      const on = list.querySelector(".is-on"); if (on) on.scrollIntoView({ block: "nearest" });
    };
    inp.oninput = () => { idx = 0; drawList(); };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); } else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); drawList(); } else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); drawList(); } else if (e.key === "Enter") { e.preventDefault(); if (items[idx]) { const it = items[idx]; box.remove(); startEditing(it); } } };
    drawList(); inp.focus();
  };
  editBtn.onmousedown = (e) => { e.preventDefault(); pickIdea(); };
  attachTagInput(gin); gin.oninput = () => draw(); gin.onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } else if (e.key === "Enter") { e.preventDefault(); m.focus(); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } };
  host.querySelector("[data-save]").onclick = save;
  draw(); load(); cx.refreshIdeas().then(draw); setTimeout(() => m.focus(), 0);
  return { tap, focus: () => m.focus(), get target() { return target; }, close: () => finish(false) };
}
