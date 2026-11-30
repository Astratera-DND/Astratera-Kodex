/**
 * Table tools: hover "+" at the right and bottom edge of a table (add a column / a row), a ⋯ at its top-left corner and the right-click menu in a cell
 * (insert row above / below, insert column left / right, delete row / column / table, header row / column, merge / split cells).
 * All of it uses the table commands of TipTap (prosemirror-tables); nothing is drawn in read-only editors.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { popMenu } from "../views/menu.js";

/** The table entries of the right-click menu (only those that make sense where the cursor is). */
export function tableMenuItems(editor) {
  const c = editor.can(), ch = () => editor.chain().focus(); const row = (label, cmd) => (c[cmd]() ? [{ label, fn: () => ch()[cmd]().run() }] : []);
  return [{ head: "Table" }, ...row("Insert row above", "addRowBefore"), ...row("Insert row below", "addRowAfter"), ...row("Insert column left", "addColumnBefore"), ...row("Insert column right", "addColumnAfter"),
    ...row("Toggle header row", "toggleHeaderRow"), ...row("Toggle header column", "toggleHeaderColumn"), ...row("Merge cells", "mergeCells"), ...row("Split cell", "splitCell"),
    ...row("Delete row", "deleteRow"), ...row("Delete column", "deleteColumn"), ...row("Delete table", "deleteTable")];
}

export const TableTools = Extension.create({
  name: "cxTableTools",
  priority: 900,
  addProseMirrorPlugins() {
    const editor = this.editor; let tbl = null, hideT = null;
    const mk = (cls, text, title) => { const b = document.createElement("div"); b.className = "cx-tbl-add " + cls; b.textContent = text; b.title = title; b.style.display = "none"; b.addEventListener("mousedown", (e) => e.preventDefault()); document.body.appendChild(b); return b; };
    const colBtn = mk("cx-tbl-col", "+", "Add a column"), rowBtn = mk("cx-tbl-row", "+", "Add a row"), menuBtn = mk("cx-tbl-menu", "⋯", "Table menu (right-click a cell does the same)");
    const all = [colBtn, rowBtn, menuBtn];
    const hide = () => { tbl = null; all.forEach((b) => (b.style.display = "none")); };
    const place = (t) => {
      const r = t.getBoundingClientRect(); if (r.width < 4) return hide();
      Object.assign(colBtn.style, { display: "flex", left: r.right + 4 + "px", top: r.top + "px", height: r.height + "px" });
      Object.assign(rowBtn.style, { display: "flex", top: r.bottom + 4 + "px", left: r.left + "px", width: r.width + "px" });
      Object.assign(menuBtn.style, { display: "flex", left: Math.max(2, r.right - 20) + "px", top: Math.max(2, r.top - 22) + "px" });
    };
    /** Put the cursor into a cell of the table (so the table commands act on it). */
    const into = (cell) => { const pos = editor.view.posAtDOM(cell, 0); editor.chain().focus().setTextSelection(pos).run(); };
    const run = (cell, cmd) => { if (!tbl || !cell) return; into(cell); editor.chain().focus()[cmd]().run(); hide(); };
    colBtn.addEventListener("click", () => run(tbl && tbl.querySelector("tr > :last-child"), "addColumnAfter"));
    rowBtn.addEventListener("click", () => run(tbl && [...tbl.querySelectorAll("tr")].pop() && [...tbl.querySelectorAll("tr")].pop().firstElementChild, "addRowAfter"));
    const items = () => tableMenuItems(editor);
    menuBtn.addEventListener("click", () => { const r = menuBtn.getBoundingClientRect(); if (tbl) into(tbl.querySelector("td, th")); popMenu(r.right + 4, r.top, items()); });
    const onMove = (e) => {
      if (!editor.isEditable || !editor.view.dom.isConnected) { if (tbl) hide(); return; }
      if (all.some((b) => b.contains(e.target))) { clearTimeout(hideT); return; }
      const t = e.target && e.target.closest ? e.target.closest("table") : null;
      if (t && editor.view.dom.contains(t)) { clearTimeout(hideT); if (t !== tbl || true) { tbl = t; place(t); } } else if (tbl) { clearTimeout(hideT); hideT = setTimeout(hide, 350); }
    };
    const onScroll = () => { if (tbl) hide(); };
    document.addEventListener("mousemove", onMove); document.addEventListener("scroll", onScroll, true);
    return [new Plugin({
      key: new PluginKey("cxTableTools"),
      props: { handleDOMEvents: { contextmenu: (view, e) => {
        if (!editor.isEditable || e.shiftKey) return false; const cell = e.target && e.target.closest ? e.target.closest("td, th") : null; if (!cell || !view.dom.contains(cell)) return false;
        const sel = view.state.selection; if (!sel.empty && !sel.$anchorCell) return false; // text selected: the Resolve menu
        e.preventDefault(); if (!sel.$anchorCell) { const pos = view.posAtCoords({ left: e.clientX, top: e.clientY }); if (pos) editor.chain().setTextSelection(pos.pos).run(); }
        popMenu(e.clientX, e.clientY, items()); return true;
      } } },
      view: () => ({ update: () => { if (tbl && !tbl.isConnected) hide(); }, destroy: () => { clearTimeout(hideT); document.removeEventListener("mousemove", onMove); document.removeEventListener("scroll", onScroll, true); all.forEach((b) => b.remove()); } }),
    })];
  },
});
