/**
 * The pinned to-do note: one list (or one group of a list) pinned to the top bar – for notes while the session runs.
 * Folded it is a small chip (name, open count, the newest item); a click (or Alt+P) unfolds the whole content with an add box,
 * Esc (or a click elsewhere) folds it again. Items can be ticked, edited in place and raised / lowered. Only one thing is pinned at a time;
 * the pin is kept in the browser (localStorage "cx.todo.pin").
 */
import { cx, esc } from "../cx.js";
import * as TD from "../../src/todos.js";
import { matches, labelOf } from "../shortcuts.js";
import { mountMiniEditor } from "./idea-editor.js";
import { docHtml, itemDoc, fromDoc, bang } from "./todoRich.js";
import { textHtml } from "./todo.js";

const KEY = "cx.todo.pin";
const lsGet = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && v.list ? { list: String(v.list), group: v.group ? String(v.group) : null } : null; } catch { return null; } };
const lsSet = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* private window */ } };

/** The pinned place as data: { name, list (or null = Inbox), sections: [{ gid, label, depth, items }] } – or null when it is gone. */
export function pinView(t, pin) {
  if (!pin) return null;
  const inbox = pin.list === TD.INBOX; const list = inbox ? null : TD.listById(t, pin.list); if (!inbox && (!list || list.archived)) return null;
  const itemsOf = (gid) => TD.arrange(t.items.filter((i) => i.list === pin.list && (i.group || null) === (gid || null)).sort(TD.byOrder));
  const sections = []; let name;
  if (inbox) { name = "Inbox"; sections.push({ gid: null, label: "", depth: 0, items: itemsOf(null) }); }
  else if (!pin.group) {
    name = list.name; sections.push({ gid: null, label: "", depth: 0, items: itemsOf(null) });
    const walk = (parent, d) => { for (const g of list.groups.filter((x) => (x.parent || null) === parent).sort(TD.byOrder)) { sections.push({ gid: g.id, label: g.name, depth: d, items: itemsOf(g.id) }); walk(g.id, d + 1); } }; walk(null, 0);
  } else {
    const g = list.groups.find((x) => x.id === pin.group); if (!g) return null; name = g.name;
    sections.push({ gid: g.id, label: "", depth: 0, items: itemsOf(g.id) });
    const walk = (parent, d) => { for (const c of list.groups.filter((x) => x.parent === parent).sort(TD.byOrder)) { sections.push({ gid: c.id, label: c.name, depth: d, items: itemsOf(c.id) }); walk(c.id, d + 1); } }; walk(g.id, 1);
  }
  return { name, where: inbox ? "Inbox" : pin.group ? list.name + " › " + name : list.name, list: pin.list, sections };
}
const openOf = (sec) => sec.items.filter((i) => !(TD.isTask(i) && i.done));

export function mountTodoPin({ before = null } = {}) {
  const chip = document.createElement("button"); chip.type = "button"; chip.id = "btn-pin"; chip.className = "cx-pinchip"; chip.hidden = true;
  const bar = document.getElementById("topbar"); (before || (bar && bar.querySelector(".cx-spacer")) || bar).insertAdjacentElement("afterend", chip);
  const panel = document.createElement("div"); panel.className = "cx-pinpanel"; panel.hidden = true; document.body.appendChild(panel);
  panel.innerHTML = `<div class="cx-pin-head"><b class="cx-pin-title"></b><span class="cx-spacer"></span><button type="button" class="cx-link" data-open title="Open the list in the To-do view">Open list</button><button type="button" class="cx-link" data-unpin title="Take it off the top bar">Unpin</button><button type="button" class="cx-link" data-fold title="Fold (Esc)">✕</button></div>
    <div class="cx-pin-list"></div><div class="cx-pin-add"><div class="cx-pin-ed"></div><div class="cx-pin-foot"><select class="cx-pin-dest" title="Where the new item goes"></select><span class="cx-dim cx-pin-hint">Enter adds · Shift+Enter new line · !!! = priority</span></div></div>`;
  const listEl = panel.querySelector(".cx-pin-list"), titleEl = panel.querySelector(".cx-pin-title"), destSel = panel.querySelector(".cx-pin-dest"), edHost = panel.querySelector(".cx-pin-ed");
  let pin = lsGet(), open = false, editing = null, dirty = false, showDone = false, destKey = null;

  const view = () => pinView(cx.todos, pin);
  const textOf = (it) => (it.doc ? docHtml(it.doc) : textHtml(it.text) || `<span class="cx-dim">empty</span>`);
  const prioChip = (it) => (it.prio ? `<span class="cx-td-prio ${it.prio > 0 ? "is-up" : "is-down"}">${(it.prio > 0 ? "▲" : "▼").repeat(Math.abs(it.prio))}</span>` : "");

  function drawChip() {
    const v = view(); chip.hidden = !v; if (!v) { if (open) fold(); return; }
    const all = v.sections.flatMap((s) => s.items).filter((i) => TD.isTask(i) && !i.done); const last = [...all].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    chip.classList.toggle("is-open", open);
    chip.innerHTML = `<span class="cx-pin-ico">📌</span><b>${esc(v.name)}</b><span class="cx-pin-n">${all.length}</span>${last ? `<span class="cx-pin-last">${esc(String(last.text || "").split("\n")[0].replace(/⟦[\w-]+⟧/g, "@…").slice(0, 46))}</span>` : ""}`;
    chip.title = `Pinned: ${v.where} – click to unfold (${labelOf("pinnedNote")})`;
  }
  function drawList() {
    const v = view(); if (!v) return; titleEl.textContent = "📌 " + v.where;
    const doneN = v.sections.reduce((n, s) => n + s.items.filter((i) => TD.isTask(i) && i.done).length, 0);
    const many = v.sections.length > 1;
    listEl.innerHTML = v.sections.map((s) => {
      const items = s.items.filter((i) => showDone || !(TD.isTask(i) && i.done)); if (!items.length && !(many && s.label)) return "";
      return `<div class="cx-pin-sec" style="--d:${s.depth}">${s.label ? `<div class="cx-pin-sech">${esc(s.label)}</div>` : ""}${items.map((i) => `<div class="cx-pin-row is-${i.type}${i.done ? " is-done" : ""}" data-id="${esc(i.id)}" style="--lv:${i.level}">${TD.isTask(i) ? `<button type="button" class="cx-td-chk${i.type === "decision" ? " is-dec" : ""}${i.done ? " is-done" : ""}" data-act="chk">${i.done ? "✓" : i.type === "decision" ? "?" : ""}</button>` : `<span class="cx-td-nochk"></span>`}<span class="cx-pin-text${i.doc ? " cx-td-rich" : ""}" data-act="edit">${textOf(i)}</span>${prioChip(i)}<span class="cx-pin-acts">${TD.isTask(i) && !i.done ? `<button type="button" data-act="up" title="Raise">▲</button><button type="button" data-act="down" title="Lower">▼</button>` : ""}</span></div>`).join("")}</div>`;
    }).join("") || `<div class="cx-dim cx-pin-empty">Nothing here yet – write the first note below.</div>`;
    if (doneN) listEl.insertAdjacentHTML("beforeend", `<button type="button" class="cx-link cx-pin-done" data-act="showdone">${showDone ? "Hide" : "Show"} ${doneN} done</button>`);
    const opts = v.sections.map((s) => ({ key: s.gid || "", label: s.label || v.name })); if (!opts.some((o) => o.key === (destKey || ""))) destKey = (pin.group || "");
    destSel.innerHTML = opts.map((o) => `<option value="${esc(o.key)}"${o.key === (destKey || "") ? " selected" : ""}>${esc(o.label)}</option>`).join(""); destSel.hidden = opts.length < 2;
  }
  const redraw = () => { drawChip(); if (open && !editing) drawList(); else if (open) dirty = true; };

  // ---- the add box
  let m = null; // the add box exists only while the panel is unfolded (an editor owns menus and listeners)
  const mountAdd = () => { if (m) return; m = mountMiniEditor(edHost, {
    placeholder: "Write a note…  (@ links a page, ! raises)",
    onKey: (e) => {
      if (e.isComposing) return false;
      if (matches(e, "pinnedNote")) { e.preventDefault(); fold(); return true; }
      const menuOpen = [...document.querySelectorAll(".cx-menu")].some((n) => n.isConnected && n.style.display !== "none" && !n.hidden && n.offsetParent !== null); if (menuOpen) return false;
      const { $from } = m.editor.state.selection; let inList = false; for (let d = $from.depth; d > 0; d--) if (["listItem", "taskItem", "codeBlock"].includes($from.node(d).type.name)) inList = true;
      if (e.key === "Enter" && !e.shiftKey && !inList) { e.preventDefault(); add(); return true; }
      if (e.key === "Enter" && e.shiftKey && !inList) { e.preventDefault(); m.editor.commands.splitBlock(); return true; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fold(); return true; }
      return false;
    },
  }); };
  function add() {
    const v = view(); if (!v) return; const b = bang(m.doc()); const r = fromDoc(b.doc, "task"); if (!r.text && !r.doc) return;
    const gid = destSel.value || null; destKey = gid || "";
    cx.todoOps([{ op: "put", coll: "items", value: { id: TD.newId("i"), list: pin.list, group: gid, text: r.text, doc: r.doc, type: r.type, prio: b.prio, level: 0 } }]);
    m.clear(); m.focus(); setTimeout(() => { listEl.scrollTop = listEl.scrollHeight; }, 30);
  }
  destSel.onchange = () => { destKey = destSel.value; if (m) m.focus(); };

  // ---- the items
  function startEdit(id) {
    const row = listEl.querySelector(`.cx-pin-row[data-id="${CSS.escape(id)}"]`); const it = cx.todos.items.find((x) => x.id === id); if (!row || !it || editing) return;
    const span = row.querySelector(".cx-pin-text"); const host = document.createElement("div"); host.className = "cx-pin-edit"; span.replaceWith(host); let done = false;
    const finish = (save) => {
      if (done) return; done = true; const doc = ed.doc(); editing = null; ed.destroy();
      if (save) { const r = fromDoc(doc, it.type); if (!r.text && !r.doc) cx.todoOps([{ op: "del", coll: "items", id }]); else if (r.text !== it.text || JSON.stringify(r.doc || null) !== JSON.stringify(it.doc || null) || r.type !== it.type) cx.todoOps([{ op: "put", coll: "items", value: { id, text: r.text, doc: r.doc, type: r.type } }]); }
      dirty = false; drawList(); if (m) m.focus();
    };
    const ed = mountMiniEditor(host, { doc: itemDoc(it), placeholder: "Item…", onKey: (e) => {
      if (e.isComposing) return false;
      const menuOpen = [...document.querySelectorAll(".cx-menu")].some((n) => n.isConnected && n.style.display !== "none" && !n.hidden && n.offsetParent !== null); if (menuOpen) return false;
      const { $from } = ed.editor.state.selection; let inList = false; for (let d = $from.depth; d > 0; d--) if (["listItem", "taskItem", "codeBlock"].includes($from.node(d).type.name)) inList = true;
      if (e.key === "Enter" && !e.shiftKey && !inList) { e.preventDefault(); finish(true); return true; }
      if (e.key === "Enter" && e.shiftKey && !inList) { e.preventDefault(); ed.editor.commands.splitBlock(); return true; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); return true; }
      return false;
    } });
    editing = { id, kill: () => { if (!done) { done = true; ed.destroy(); } } }; ed.focus();
    host.addEventListener("focusout", () => setTimeout(() => { if (!done && !ed.editor.isDestroyed && !host.contains(document.activeElement) && !document.querySelector(".cx-menu[style*='block'], .cx-modal-wrap")) finish(true); }, 150));
  }
  listEl.addEventListener("click", (e) => {
    const lk = e.target.closest(".cx-td-link"); if (lk) { e.preventDefault(); if (cx.pages.has(lk.dataset.page)) { fold(); cx.openPage(lk.dataset.page, { newTab: e.ctrlKey || e.metaKey }); } return; }
    if (e.target.closest("summary, a.cx-td-ext")) return;
    const a = e.target.closest("[data-act]"); if (!a) return; const row = a.closest(".cx-pin-row"); const it = row ? cx.todos.items.find((x) => x.id === row.dataset.id) : null; const act = a.dataset.act;
    if (act === "showdone") { showDone = !showDone; return drawList(); }
    if (!it) return;
    if (act === "chk") return cx.todoOps([{ op: "put", coll: "items", value: { id: it.id, done: !it.done } }]);
    if (act === "up" || act === "down") return cx.todoOps([{ op: "put", coll: "items", value: { id: it.id, prio: Math.max(-TD.PRIO_MAX, Math.min(TD.PRIO_MAX, (it.prio || 0) + (act === "up" ? 1 : -1))) } }]);
    if (act === "edit") return startEdit(it.id);
  });

  // ---- fold / unfold
  function unfold(focusAdd = true) {
    if (!view()) { cx.toast("Nothing is pinned yet – use ⋯ on a list or group › Pin to the top bar"); return; }
    open = true; panel.hidden = false; mountAdd(); drawChip(); drawList(); positionPanel();
    listEl.scrollTop = listEl.scrollHeight; if (focusAdd) m.focus();
    setTimeout(() => { if (open) { document.addEventListener("mousedown", away, true); document.addEventListener("keydown", onKey, true); } }, 0);
  }
  function fold() { if (!open) return; if (editing) { editing.kill(); editing = null; } open = false; panel.hidden = true; if (m) { m.destroy(); m = null; } document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", onKey, true); drawChip(); }
  const toggle = () => (open ? fold() : unfold());
  const away = (e) => { if (panel.contains(e.target) || chip.contains(e.target) || e.target.closest && e.target.closest(".cx-menu, .cx-modal-wrap, .cx-search-wrap")) return; fold(); };
  const onKey = (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".cx-modal-wrap, .cx-menu[style*='block']")) { e.preventDefault(); fold(); } };
  const positionPanel = () => { const r = chip.getBoundingClientRect(); const w = Math.min(470, window.innerWidth - 16); panel.style.width = w + "px"; panel.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px"; panel.style.top = Math.round(r.bottom + 6) + "px"; };
  window.addEventListener("resize", () => { if (open) positionPanel(); });
  chip.onclick = toggle;
  panel.querySelector("[data-fold]").onclick = fold;
  panel.querySelector("[data-unpin]").onclick = () => { api.unpin(); };
  panel.querySelector("[data-open]").onclick = () => { if (!pin) return; fold(); try { localStorage.setItem("cx.todo.sel", pin.list); } catch { /* none */ } cx.openPage("todo:" + pin.list); };

  const api = {
    toggle, isOpen: () => open, current: () => pin,
    pin(list, group = null) { pin = { list, group: group || null }; lsSet(pin); destKey = pin.group || ""; drawChip(); cx.toast("📌 Pinned to the top bar – " + labelOf("pinnedNote") + " opens it"); },
    unpin() { fold(); pin = null; lsSet(null); drawChip(); },
  };
  cx.on((w) => { if (w === "todos") redraw(); });
  drawChip();
  return api;
}
