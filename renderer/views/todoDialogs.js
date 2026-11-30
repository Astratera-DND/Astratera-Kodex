/** Dialogs of the to-do feature: new list (from a template), templates & work kinds, due-date menu, calendar with session dates, "have you done that?". */
import { cx, esc, fold, askText, confirmBox } from "../cx.js";
import * as TD from "../../src/todos.js";
import { popMenu } from "./menu.js";
import { pickIcon } from "./iconPicker.js";

export const colorVar = (c) => `var(--c-${c || "gray"}, var(--c-gray))`;
const today = () => TD.todayStr();
const modal = (html, cls = "") => { const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.innerHTML = `<div class="cx-modal cx-tdm ${cls}">${html}</div>`; document.body.appendChild(wrap); return wrap; };
const closeOnEsc = (wrap, done) => { wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } }); wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); };
const kindOpts = (sel, sub) => `<option value="">${sub ? "↑ same as parent" : "– no kind –"}</option>` + cx.todos.kinds.map((k) => `<option value="${esc(k.id)}"${k.id === sel ? " selected" : ""}>${esc(k.icon + " " + k.name)}</option>`).join("");
const colorDots = (sel, attr) => TD.COLORS.map((c) => `<button type="button" class="cx-td-cdot${c === sel ? " is-on" : ""}" ${attr}="${c}" style="background:${colorVar(c)}" title="${c}"></button>`).join("");

/** Label of when a list is due, e.g. "Session 14 · Sat 20 Nov · in 7 days". "" when it has no date. */
export function dueText(list) {
  const d = TD.dueOf(cx.todos, list); if (!d.date) return ""; const n = TD.daysBetween(today(), d.date);
  return (d.session ? d.session.title + " · " : "") + TD.fmtDate(d.date) + " · " + TD.inDays(n);
}

// ---------------------------------------------------------------- sessions
/** Ask for a session date (and name). Resolves the new session or null. */
export function askSession({ date = "", title = "" } = {}) {
  return new Promise((resolve) => {
    const n = cx.todos.sessions.length + 1;
    const wrap = modal(`<div class="cx-modal-title">Session date</div><label class="cx-set-field">Date<input class="cx-input" type="date" data-d value="${esc(date || TD.addDays(today(), 7))}"></label><label class="cx-set-field">Name<input class="cx-input" data-t value="${esc(title || "Session " + n)}"></label><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-ok>Add</button></div>`);
    const done = (v) => { wrap.remove(); resolve(v); }; closeOnEsc(wrap, done);
    wrap.querySelector("[data-x]").onclick = () => done(null);
    wrap.querySelector("[data-ok]").onclick = async () => { const d = wrap.querySelector("[data-d]").value; if (!TD.isDate(d)) return; const s = { id: TD.newId("s"), date: d, title: wrap.querySelector("[data-t]").value.trim() || "Session" }; await cx.todoOps([{ op: "put", coll: "sessions", value: s }]); done(s); };
    wrap.querySelector("[data-t]").focus();
  });
}

// ---------------------------------------------------------------- due date of a list
/** Menu to change when a list is due: follow a session / a date / none. */
export function dueMenu(x, y, list) {
  const sess = TD.upcomingSessions(cx.todos, today()); const set = (due) => cx.todoOps([{ op: "put", coll: "lists", value: { id: list.id, due, snoozeUntil: null } }]);
  const items = [{ head: "Due" }, ...sess.map((s) => ({ label: `${s.title} · ${TD.fmtDate(s.date)}${list.due.mode === "session" && list.due.session === s.id ? "  ✓" : ""}`, fn: () => set({ mode: "session", session: s.id }) })),
    { label: "＋ New session date…", fn: async () => { const s = await askSession(); if (s) set({ mode: "session", session: s.id }); } },
    { label: "Pick a date…", fn: async () => { const v = await pickDate(list.due.mode === "date" ? list.due.date : TD.addDays(today(), 7)); if (v) set({ mode: "date", date: v }); } },
    { label: "No due date", fn: () => set({ mode: "none" }) }];
  popMenu(x, y, items);
}
export function pickDate(value, title = "Pick a date") {
  return new Promise((resolve) => {
    const wrap = modal(`<div class="cx-modal-title">${esc(title)}</div><input class="cx-input" type="date" data-d value="${esc(value || today())}"><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-ok>OK</button></div>`);
    const done = (v) => { wrap.remove(); resolve(v); }; closeOnEsc(wrap, done);
    wrap.querySelector("[data-x]").onclick = () => done(null); wrap.querySelector("[data-ok]").onclick = () => { const d = wrap.querySelector("[data-d]").value; done(TD.isDate(d) ? d : null); };
    wrap.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); wrap.querySelector("[data-ok]").click(); } }); wrap.querySelector("[data-d]").focus();
  });
}

// ---------------------------------------------------------------- new list
/** Choose a template, name, due date and groups. Resolves the new list id or null. */
export function openNewList({ templateId = null, name = "" } = {}) {
  return new Promise((resolve) => {
    const T = cx.todos; let tpl = T.templates.find((t) => t.id === templateId) || T.templates[0] || null; const next = TD.nextSession(T, today());
    const wrap = modal(`<div class="cx-modal-title">New to-do list</div><div class="cx-tdm-body"></div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-ok>Create list</button></div>`, "cx-tdm-wide");
    const offByDefault = (nodes) => { for (const n of nodes || []) { if (n.off && !(n.id in picks)) picks[n.id] = false; offByDefault(n.children); } };
    const body = wrap.querySelector(".cx-tdm-body"); let due = next ? { mode: "session", session: next.id } : { mode: "none" }; let nm = name; const picks = {}; let extra = "";
    const done = (v) => { wrap.remove(); resolve(v); }; closeOnEsc(wrap, done);
    /** The template groups as a nested checklist; unticking a group leaves out everything inside it. */
    const gtree = (nodes, inherit, picks) => nodes.map((g) => { const kind = g.kind || inherit; const ic = (cx.todos.kinds.find((k) => k.id === kind) || {}).icon || "•"; const off = picks[g.id] === false;
      return `<div class="cx-tdm-gn${off ? " is-off" : ""}"><label><input type="checkbox" data-g="${esc(g.id)}"${off ? "" : " checked"}> ${esc(ic)} ${esc(g.name)}</label>${g.children && g.children.length ? `<div class="cx-tdm-gnk">${gtree(g.children, kind, picks)}</div>` : ""}</div>`; }).join("");
    const draw = () => {
      if (tpl) offByDefault(tpl.groups);
      const sessOpts = TD.upcomingSessions(T, today()).map((s) => `<option value="s:${esc(s.id)}"${due.mode === "session" && due.session === s.id ? " selected" : ""}>${esc(s.title + " · " + TD.fmtDate(s.date))}</option>`).join("");
      body.innerHTML = `<div class="cx-tdm-tpls">${T.templates.map((t) => `<button type="button" class="cx-tdm-tpl${tpl && tpl.id === t.id ? " is-on" : ""}" data-t="${esc(t.id)}" style="--k:${colorVar(t.color)}"><span>${esc(t.icon)}</span>${esc(t.name)}</button>`).join("")}<button type="button" class="cx-tdm-tpl${!tpl ? " is-on" : ""}" data-t="" style="--k:${colorVar("gray")}"><span>＋</span>Blank</button></div>
        <label class="cx-set-field">Name<input class="cx-input" data-name placeholder="${esc(tpl ? tpl.name : "New list")}" value="${esc(nm)}"></label>
        <label class="cx-set-field">Due<span class="cx-tdm-due"><select class="cx-input" data-due><option value="none"${due.mode === "none" ? " selected" : ""}>No date</option>${sessOpts}<option value="new">＋ New session date…</option><option value="date"${due.mode === "date" ? " selected" : ""}>A date…</option></select>${due.mode === "date" ? `<input class="cx-input" type="date" data-date value="${esc(due.date || TD.addDays(today(), 7))}">` : ""}</span></label>
        ${tpl && tpl.groups.length ? `<div class="cx-set-field">Groups <span class="cx-dim">(untick what you do not need this time)</span><div class="cx-tdm-groups">${gtree(tpl.groups, null, picks)}</div></div>` : ""}
        <label class="cx-set-field">Own groups <span class="cx-dim">(comma separated, optional – e.g. scenes)</span><input class="cx-input" data-extra value="${esc(extra)}" placeholder="Intro scene, Finale"></label>`;
      body.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { nm = body.querySelector("[data-name]").value; extra = body.querySelector("[data-extra]").value; tpl = T.templates.find((t) => t.id === b.dataset.t) || null; draw(); }));
      body.querySelector("[data-due]").onchange = async (e) => {
        nm = body.querySelector("[data-name]").value; extra = body.querySelector("[data-extra]").value; const v = e.target.value;
        if (v === "none") due = { mode: "none" }; else if (v === "date") due = { mode: "date", date: TD.addDays(today(), 7) }; else if (v === "new") { const s = await askSession(); due = s ? { mode: "session", session: s.id } : due; } else if (v.startsWith("s:")) due = { mode: "session", session: v.slice(2) };
        draw();
      };
      const dt = body.querySelector("[data-date]"); if (dt) dt.onchange = () => { if (TD.isDate(dt.value)) due = { mode: "date", date: dt.value }; };
      body.querySelectorAll("[data-g]").forEach((c) => (c.onchange = () => { picks[c.dataset.g] = c.checked; c.closest(".cx-tdm-gn").classList.toggle("is-off", !c.checked); }));
      const inp = body.querySelector("[data-name]"); inp.focus();
    };
    draw();
    wrap.querySelector("[data-x]").onclick = () => done(null);
    wrap.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("[data-name], [data-extra]")) { e.preventDefault(); wrap.querySelector("[data-ok]").click(); } });
    wrap.querySelector("[data-ok]").onclick = async () => {
      const n = body.querySelector("[data-name]").value.trim() || nm; const ex = body.querySelector("[data-extra]").value.split(",").map((s) => s.trim()).filter(Boolean).map((s) => ({ name: s, kind: null }));
      const list = TD.listFromTemplate(tpl, { name: n, due, picks, extra: ex }); await cx.todoOps([{ op: "put", coll: "lists", value: list }]); done(list.id);
    };
  });
}

// ---------------------------------------------------------------- templates and work kinds
/** Edit templates and work kinds. Changes are saved as you go. */
export function openTemplates() {
  return new Promise((resolve) => {
    const uis = new Map(); const uiState = (id) => { if (!uis.has(id)) uis.set(id, { sel: new Set(), anchor: null, collapsed: new Set(), edit: null }); return uis.get(id); }; let tab = "templates", cur = (cx.todos.templates[0] || {}).id || null;
    const wrap = modal(`<div class="cx-modal-title">Templates & work kinds</div><div class="cx-tdm-tabs"><button type="button" data-tab="templates">Templates</button><button type="button" data-tab="kinds">Work kinds</button></div><div class="cx-tdm-body"></div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>Done</button></div>`, "cx-tdm-wide");
    const body = wrap.querySelector(".cx-tdm-body"); const done = () => { wrap.remove(); resolve(); }; closeOnEsc(wrap, done); wrap.querySelector("[data-x]").onclick = done;
    const put = (coll, value) => cx.todoOps([{ op: "put", coll, value }]);
    const draw = () => {
      wrap.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === tab));
      if (tab === "kinds") {
        body.innerHTML = `<div class="cx-dim cx-tdm-note">A work kind is the colour and icon of a group (music, art, dev …). The groups of a template get a kind, and "By kind" shows the open to-dos of all lists by it.</div>` + cx.todos.kinds.map((k) => `<div class="cx-tdm-row" data-k="${esc(k.id)}"><button type="button" class="cx-input cx-tdm-ico cx-tdm-icobtn" data-ipk title="Choose an icon">${esc(k.icon)}</button><input class="cx-input" data-f="name" value="${esc(k.name)}"><span class="cx-tdm-cdots">${colorDots(k.color, "data-c")}</span><button type="button" class="cx-btn" data-del>✕</button></div>`).join("") + `<button type="button" class="cx-btn" data-add>＋ Work kind</button>`;
        body.querySelectorAll("[data-k]").forEach((row) => { const id = row.dataset.k; row.querySelectorAll("[data-f]").forEach((i) => (i.onchange = () => put("kinds", { id, [i.dataset.f]: i.value }))); row.querySelector("[data-ipk]").onclick = async () => { const v = await pickIcon({ current: (cx.todos.kinds.find((x) => x.id === id) || {}).icon, title: "Icon of this work kind", removable: false }); if (v) { await put("kinds", { id, icon: v }); draw(); } }; row.querySelectorAll("[data-c]").forEach((b) => (b.onclick = async () => { await put("kinds", { id, color: b.dataset.c }); draw(); })); row.querySelector("[data-del]").onclick = async () => { await cx.todoOps([{ op: "del", coll: "kinds", id }]); draw(); }; });
        body.querySelector("[data-add]").onclick = async () => { await put("kinds", { id: TD.newId("k"), name: "New kind", icon: "•", color: "gray" }); draw(); }; return;
      }
      const t = cx.todos.templates.find((x) => x.id === cur) || null;
      body.innerHTML = `<div class="cx-tdm-split"><div class="cx-tdm-tlist">${cx.todos.templates.map((x) => `<button type="button" class="cx-tdm-tpl${x.id === cur ? " is-on" : ""}" data-t="${esc(x.id)}" style="--k:${colorVar(x.color)}"><span>${esc(x.icon)}</span>${esc(x.name)}</button>`).join("")}<button type="button" class="cx-btn" data-new>＋ New template</button><button type="button" class="cx-btn cx-btn-ghost" data-restore title="Put the built-in templates back">Restore defaults</button></div>
        <div class="cx-tdm-edit">${t ? `<div class="cx-tdm-row"><button type="button" class="cx-input cx-tdm-ico cx-tdm-icobtn" data-ipk title="Choose an icon">${esc(t.icon)}</button><input class="cx-input" data-f="name" value="${esc(t.name)}"><span class="cx-tdm-cdots">${colorDots(t.color, "data-c")}</span><button type="button" class="cx-btn" data-deltpl title="Delete this template">🗑</button></div>
          <div class="cx-tdm-treebox"></div>` : `<div class="cx-dim">No template yet.</div>`}</div></div>`;
      body.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { cur = b.dataset.t; draw(); }));
      body.querySelector("[data-new]").onclick = async () => { const id = TD.newId("tpl"); await put("templates", { id, name: "New template", icon: "✅", color: "gray", groups: [] }); cur = id; draw(); };
      body.querySelector("[data-restore]").onclick = async () => { await cx.todoOps([{ op: "restoreTemplates" }]); draw(); };
      if (!t) return;
      const save = (patch) => put("templates", { id: t.id, ...patch });
      body.querySelectorAll(".cx-tdm-edit > .cx-tdm-row [data-f]").forEach((i) => (i.onchange = async () => { await save({ [i.dataset.f]: i.value }); draw(); }));
      body.querySelector(".cx-tdm-edit > .cx-tdm-row [data-ipk]").onclick = async () => { const v = await pickIcon({ current: t.icon, title: "Icon of this template", removable: false }); if (v) { await save({ icon: v }); draw(); } };
      body.querySelectorAll(".cx-tdm-edit > .cx-tdm-row [data-c]").forEach((b) => (b.onclick = async () => { await save({ color: b.dataset.c }); draw(); }));
      body.querySelector("[data-deltpl]").onclick = async () => { await cx.todoOps([{ op: "del", coll: "templates", id: t.id }]); cur = (cx.todos.templates[0] || {}).id || null; draw(); };
      mountTree(body.querySelector(".cx-tdm-treebox"), t.id, uiState(t.id));
    };
    wrap.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); })); draw();
  });
}


// ---------------------------------------------------------------- the group tree of a template (select, drag to nest, copy / paste)
let tplClip = null; // copied groups (with their sub-groups); survives switching template, so they can be pasted into another one
/** An outline of the template's groups. Click = select (Ctrl/Shift for several), drag = nest / reorder, ＋ Add = a sub-group of the selected one. */
function mountTree(box, tplId, st) {
  const tpl = () => cx.todos.templates.find((x) => x.id === tplId);
  const groups = () => TD.cloneTree((tpl() || { groups: [] }).groups);
  const save = (g) => cx.todoOps([{ op: "put", coll: "templates", value: { id: tplId, groups: g } }]);
  const kinds = () => cx.todos.kinds; const kindById = (id) => kinds().find((k) => k.id === id);
  const visible = (g) => TD.treeFlat(g).filter((e) => { let p = TD.treeFlat(g).find((x) => x.node.children.includes(e.node)); while (p) { if (st.collapsed.has(p.node.id)) return false; const q = p; p = TD.treeFlat(g).find((x) => x.node.children.includes(q.node)); } return true; });
  const toast = (m) => cx.toast(m);
  let drag = null;
  const nodeHtml = (n, inherit, inhColor = null) => {
    const kid = n.kind || inherit; const k = kindById(kid); const colr = n.color || inhColor; const open = n.children.length && !st.collapsed.has(n.id);
    return `<div class="cx-tdm-n"><div class="cx-tdm-tn${st.sel.has(n.id) ? " is-sel" : ""}" data-id="${esc(n.id)}" draggable="${st.edit === n.id ? "false" : "true"}" style="--k:${colr ? colorVar(colr) : k ? colorVar(k.color) : "var(--text-dim)"}"><span class="cx-tdm-caret" data-caret>${n.children.length ? (st.collapsed.has(n.id) ? "▸" : "▾") : ""}</span><span class="cx-tdm-ki${n.kind ? "" : " is-inh"}">${k ? esc(k.icon) : "•"}</span>${st.edit === n.id ? `<input class="cx-input cx-tdm-ren" value="${esc(n.name)}">` : `<span class="cx-tdm-nm">${esc(n.name)}</span>`}${k ? `<span class="cx-tdm-kn">${esc(k.name)}${n.kind ? "" : " (inherited)"}</span>` : ""}${n.off ? `<span class="cx-tdm-badge">off by default</span>` : ""}${n.children.length && st.collapsed.has(n.id) ? `<span class="cx-tdm-badge">${n.children.length}</span>` : ""}</div>${open ? `<div class="cx-tdm-kids">${n.children.map((c) => nodeHtml(c, kid, colr)).join("")}</div>` : ""}</div>`;
  };
  const render = () => {
    const body = box.closest(".cx-tdm-body"); const keep = { body: body ? body.scrollTop : 0, tree: (box.querySelector(".cx-tdm-tree") || {}).scrollTop || 0 };
    const g = groups(); const ids = new Set(TD.treeFlat(g).map((e) => e.node.id)); for (const id of [...st.sel]) if (!ids.has(id)) st.sel.delete(id);
    const n = st.sel.size; const first = n ? TD.treeTop(g, [...st.sel])[0] : null; const par = first ? (TD.treeFind(g, first) || {}).node : null;
    const sel = TD.treeFlat(g).filter((e) => st.sel.has(e.node.id)).map((e) => e.node);
    const allKind = (id) => sel.length && sel.every((x) => (x.kind || null) === id);
    box.innerHTML = `<div class="cx-tdm-tbar"><button type="button" class="cx-btn" data-a="add">＋ ${par ? "Add sub-group to “" + esc(par.name.length > 22 ? par.name.slice(0, 21) + "…" : par.name) + "”" : "Add group"}</button><button type="button" class="cx-btn" data-a="top"${n ? "" : " hidden"}>＋ Top level</button><span class="cx-spacer"></span><button type="button" class="cx-btn cx-btn-ghost" data-a="copy"${n ? "" : " disabled"}>Copy</button><button type="button" class="cx-btn cx-btn-ghost" data-a="paste"${tplClip ? "" : " disabled"} title="${tplClip ? "Paste " + tplClip.length + " group(s) into the selected group (or at the top level)" : "Copy groups first"}">Paste</button><button type="button" class="cx-btn cx-btn-ghost" data-a="del"${n ? "" : " disabled"}>Delete</button></div>
      <div class="cx-tdm-tree" tabindex="0">${g.length ? g.map((x) => nodeHtml(x, null)).join("") : `<div class="cx-dim cx-tdm-treeempty">No groups yet. Click “Add group”.</div>`}</div>
      <div class="cx-dim cx-tdm-hint">Click to select · Ctrl/Shift-click for several · drag onto a group to nest it, between groups to reorder · double-click to rename · Ctrl+C / Ctrl+V · Delete</div>
      ${n ? `<div class="cx-tdm-insp"><b>${n} selected</b><span class="cx-dim">Work kind</span><span class="cx-tdm-kinds"><button type="button" class="cx-tdm-kc${allKind(null) ? " is-on" : ""}" data-kind="">none / inherit</button>${kinds().map((k) => `<button type="button" class="cx-tdm-kc${allKind(k.id) ? " is-on" : ""}" data-kind="${esc(k.id)}" style="--k:${colorVar(k.color)}">${esc(k.icon)} ${esc(k.name)}</button>`).join("")}</span><span class="cx-dim">Colour</span><span class="cx-tdm-kinds cx-tdm-cdots"><button type="button" class="cx-tdm-kc${sel.every((x) => !x.color) ? " is-on" : ""}" data-gcolor="">automatic</button>${TD.COLORS.map((c) => `<button type="button" class="cx-td-cdot${sel.length && sel.every((x) => x.color === c) ? " is-on" : ""}" data-gcolor="${c}" style="background:${colorVar(c)}" title="${c}"></button>`).join("")}</span><label class="cx-tdm-opt"><input type="checkbox" data-off${sel.every((x) => x.off) ? " checked" : ""}> leave out by default when creating a list</label></div>` : ""}`;
    if (body) body.scrollTop = keep.body; { const tr = box.querySelector(".cx-tdm-tree"); if (tr) tr.scrollTop = keep.tree; } // clicking in the outline never jumps the view
    if (st.edit) { const inp = box.querySelector(".cx-tdm-ren"); if (inp) { inp.focus(); inp.select(); wireRename(inp, st.edit); } }
  };
  const wireRename = (inp, id) => {
    let done = false; const end = async (ok) => { if (done) return; done = true; const v = inp.value.trim(); st.edit = null; if (st.afterAdd !== undefined) { const p = st.afterAdd; st.afterAdd = undefined; st.sel = p ? new Set([p]) : new Set(); st.anchor = p; } /* after adding, the parent is selected again: another Add makes the next sibling */ if (ok && v) { const g = groups(); const e = TD.treeFind(g, id); if (e && e.node.name !== v) { e.node.name = v; await save(g); } } render(); const t = box.querySelector(".cx-tdm-tree"); if (t) t.focus(); };
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); end(true); } else if (e.key === "Escape") { e.preventDefault(); end(false); } });
    inp.addEventListener("blur", () => end(true));
    inp.addEventListener("mousedown", (e) => e.stopPropagation()); inp.addEventListener("dblclick", (e) => e.stopPropagation());
  };
  const add = async (asTop) => {
    const g = groups(); const first = !asTop && st.sel.size ? TD.treeTop(g, [...st.sel])[0] : null; const node = { id: TD.newId("g"), name: first ? "New sub-group" : "New group", kind: null, optional: true, off: false, children: [] };
    const r = TD.treeInsert(g, first, [node]); if (!r.ok) return toast("Not possible: " + r.reason);
    if (first) st.collapsed.delete(first); await save(r.groups); st.sel = new Set([node.id]); st.anchor = node.id; st.edit = node.id; st.afterAdd = first || null; render();
  };
  const copy = () => { const g = groups(); const top = TD.treeTop(g, [...st.sel]); if (!top.length) return; tplClip = top.map((id) => TD.treeFind(g, id).node); toast(`Copied ${top.length} group${top.length === 1 ? "" : "s"}`); render(); };
  const paste = async () => {
    if (!tplClip) return; const g = groups(); const into = st.sel.size ? TD.treeTop(g, [...st.sel])[0] : null; const fresh = TD.freshTree(tplClip);
    const r = TD.treeInsert(g, into, fresh); if (!r.ok) return toast("Not possible: " + r.reason);
    if (into) st.collapsed.delete(into); await save(r.groups); st.sel = new Set(fresh.map((x) => x.id)); st.anchor = fresh[0].id; render();
  };
  const del = async () => {
    const g = groups(); const top = TD.treeTop(g, [...st.sel]); if (!top.length) return; const kids = top.reduce((c, id) => c + TD.treeFlat(TD.treeFind(g, id).node.children).length, 0);
    if (kids && !(await confirmBox({ title: "Delete groups?", body: `${top.length} group${top.length === 1 ? "" : "s"} and ${kids} sub-group${kids === 1 ? "" : "s"} inside will be removed from this template.`, ok: "Delete", danger: true }))) return;
    await save(TD.treeRemove(g, top)); st.sel = new Set(); render();
  };
  const move = async (ids, target, pos) => { const r = TD.treeMove(groups(), ids, target, pos); if (!r.ok) return toast("Not possible: " + r.reason); if (pos === "inside" && target) st.collapsed.delete(target); await save(r.groups); render(); };
  const select = (id, e) => {
    const g = groups();
    if (e.shiftKey && st.anchor) { const vis = visible(g).map((x) => x.node.id); const a = vis.indexOf(st.anchor), b = vis.indexOf(id); if (a >= 0 && b >= 0) { const [lo, hi] = a < b ? [a, b] : [b, a]; st.sel = new Set(vis.slice(lo, hi + 1)); } }
    else if (e.ctrlKey || e.metaKey) { if (st.sel.has(id)) st.sel.delete(id); else st.sel.add(id); st.anchor = id; }
    else { st.sel = new Set([id]); st.anchor = id; }
    render(); box.querySelector(".cx-tdm-tree").focus({ preventScroll: true });
  };
  box.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-a]"); if (a) { const k = a.dataset.a; if (k === "add") await add(false); else if (k === "top") await add(true); else if (k === "copy") copy(); else if (k === "paste") await paste(); else if (k === "del") await del(); return; }
    const gc = e.target.closest("[data-gcolor]"); if (gc) { await save(TD.treeSet(groups(), [...st.sel], { color: gc.dataset.gcolor || null })); render(); return; }
    const kc = e.target.closest("[data-kind]"); if (kc) { await save(TD.treeSet(groups(), [...st.sel], { kind: kc.dataset.kind || null })); render(); return; }
    const caret = e.target.closest("[data-caret]"); if (caret) { const id = caret.closest(".cx-tdm-tn").dataset.id; if (st.collapsed.has(id)) st.collapsed.delete(id); else st.collapsed.add(id); render(); return; }
    const row = e.target.closest(".cx-tdm-tn");
    // the first click re-renders the tree, so the browser's own dblclick never arrives: the click count does the job
    if (row && e.detail >= 2 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.target.closest("input")) { st.sel = new Set([row.dataset.id]); st.anchor = row.dataset.id; st.edit = row.dataset.id; return render(); }
    if (row && !e.target.closest("input")) return select(row.dataset.id, e);
    if (e.target.closest(".cx-tdm-tree") && !row) { st.sel = new Set(); render(); }
  });
  box.addEventListener("change", async (e) => { if (e.target.matches("[data-off]")) { await save(TD.treeSet(groups(), [...st.sel], { off: e.target.checked })); render(); } });
  box.addEventListener("dblclick", (e) => { const row = e.target.closest(".cx-tdm-tn"); if (!row || e.target.closest("[data-caret]")) return; st.sel = new Set([row.dataset.id]); st.anchor = row.dataset.id; st.edit = row.dataset.id; render(); });
  box.addEventListener("keydown", async (e) => {
    if (e.target.matches("input")) return; const mod = e.ctrlKey || e.metaKey; const g = groups();
    if (mod && e.key.toLowerCase() === "c") { e.preventDefault(); copy(); }
    else if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); await paste(); }
    else if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); st.sel = new Set(TD.treeFlat(g).map((x) => x.node.id)); render(); box.querySelector(".cx-tdm-tree").focus({ preventScroll: true }); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); await del(); }
    else if ((e.key === "Enter" || e.key === "F2") && st.sel.size === 1) { e.preventDefault(); st.edit = [...st.sel][0]; render(); }
    else if (e.key === "Tab" && st.sel.size) { e.preventDefault(); // indent: into the previous sibling; Shift+Tab: out, after the parent
      const top = TD.treeTop(g, [...st.sel]); const f = TD.treeFind(g, top[0]);
      if (e.shiftKey) { if (f.parent) await move(top, f.parent.id, "after"); } else if (f.index > 0) await move(top, f.siblings[f.index - 1].id, "inside"); box.querySelector(".cx-tdm-tree").focus({ preventScroll: true }); }
    else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && st.sel.size) { e.preventDefault(); const vis = visible(g).map((x) => x.node.id); const cur = vis.indexOf(st.anchor || [...st.sel][0]); const nx = vis[cur + (e.key === "ArrowUp" ? -1 : 1)]; if (nx) select(nx, e); }
    else if (e.key === "Escape" && st.sel.size) { e.stopPropagation(); st.sel = new Set(); render(); box.querySelector(".cx-tdm-tree").focus({ preventScroll: true }); }
  });
  // drag & drop: onto a group = nest it (last child), upper / lower edge of a row = before / after
  const zone = (row, e) => { const r = row.getBoundingClientRect(); const y = (e.clientY - r.top) / r.height; return y < 0.28 ? "before" : y > 0.72 ? "after" : "inside"; };
  const clearDrop = () => box.querySelectorAll(".drop-before, .drop-after, .drop-inside, .drop-end").forEach((x) => x.classList.remove("drop-before", "drop-after", "drop-inside", "drop-end"));
  box.addEventListener("dragstart", (e) => { const row = e.target.closest && e.target.closest(".cx-tdm-tn"); if (!row) return; const id = row.dataset.id; if (!st.sel.has(id)) { st.sel = new Set([id]); st.anchor = id; box.querySelectorAll(".cx-tdm-tn").forEach((r) => r.classList.toggle("is-sel", r.dataset.id === id)); } drag = TD.treeTop(groups(), [...st.sel]); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "cx-tpl-groups"); });
  box.addEventListener("dragover", (e) => {
    if (!drag) return; clearDrop(); const row = e.target.closest(".cx-tdm-tn"); const tree = e.target.closest(".cx-tdm-tree"); if (!tree) return;
    if (row) { const pos = zone(row, e); if (!TD.treeMove(groups(), drag, row.dataset.id, pos).ok) return; e.preventDefault(); row.classList.add("drop-" + pos); }
    else { if (!TD.treeMove(groups(), drag, null).ok) return; e.preventDefault(); tree.classList.add("drop-end"); }
  });
  box.addEventListener("dragleave", (e) => { if (!box.contains(e.relatedTarget)) clearDrop(); });
  box.addEventListener("drop", async (e) => { if (!drag) return; e.preventDefault(); const row = e.target.closest(".cx-tdm-tn"); const ids = drag; const pos = row ? zone(row, e) : "inside"; clearDrop(); drag = null; await move(ids, row ? row.dataset.id : null, pos); });
  box.addEventListener("dragend", () => { clearDrop(); drag = null; });
  render();
}

// ---------------------------------------------------------------- calendar
/** Month calendar: session dates (purple) and list due dates (dots in the list's colour). Anchored under the top-bar chip. */
export function openCalendar(anchor) {
  if (document.querySelector(".cx-tdcal")) { document.querySelector(".cx-tdcal").remove(); return; }
  const pop = document.createElement("div"); pop.className = "cx-tdcal cx-menu"; pop.style.display = "block"; document.body.appendChild(pop);
  let month = today().slice(0, 7); let day = null;
  const close = () => { pop.remove(); document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", key, true); off(); };
  const away = (e) => { if (!pop.contains(e.target) && !(anchor && anchor.contains(e.target)) && !document.querySelector(".cx-modal-wrap, .cx-at-menu")) close(); };
  const key = (e) => { if (e.key === "Escape" && !document.querySelector(".cx-modal-wrap")) { e.stopPropagation(); close(); } };
  const off = cx.on((w) => { if (w === "todos" && document.body.contains(pop)) draw(); });
  const place = () => { const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth - 360, bottom: 44 }; pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + "px"; pop.style.top = r.bottom + 6 + "px"; };
  const draw = () => {
    const T = cx.todos; const t = today(); const y = +month.slice(0, 4), m = +month.slice(5, 7); const first = `${month}-01`; const lead = (TD.weekday(first) + 6) % 7; const dim = new Date(y, m, 0).getDate();
    const nd = TD.nextDate(T, t);
    let cells = ""; for (let i = 0; i < lead; i++) cells += `<span class="cx-tdcal-c is-void"></span>`;
    for (let d = 1; d <= dim; d++) {
      const ds = `${month}-${String(d).padStart(2, "0")}`; const marks = TD.onDay(T, ds); const sess = marks.some((x) => x.type === "session"); const lists = marks.filter((x) => x.type === "list");
      cells += `<button type="button" class="cx-tdcal-c${ds === t ? " is-today" : ""}${sess ? " is-session" : ""}${day === ds ? " is-sel" : ""}" data-d="${ds}"><span>${d}</span><i>${lists.slice(0, 3).map((x) => `<b style="background:${colorVar(x.color)}"></b>`).join("")}</i></button>`;
    }
    const sel = day ? TD.onDay(T, day) : [];
    pop.innerHTML = `<div class="cx-tdcal-head"><button type="button" data-nav="-1">‹</button><b>${TD.MONTHS[m - 1]} ${y}</b><button type="button" data-nav="1">›</button><button type="button" class="cx-tdcal-today" data-today>Today</button></div>
      ${nd ? `<div class="cx-tdcal-next">${nd.kind === "session" ? "🎲" : "⏳"} <b>${esc(nd.title)}</b> · ${TD.fmtDate(nd.date)} · ${TD.inDays(nd.days)}${nd.open ? ` · ${nd.open} open` : ""}</div>` : `<div class="cx-tdcal-next cx-dim">No upcoming date yet – add a session date.</div>`}
      <div class="cx-tdcal-wd">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => `<span>${w}</span>`).join("")}</div><div class="cx-tdcal-grid">${cells}</div>
      <div class="cx-tdcal-legend"><span><i class="cx-tdcal-sw is-session"></i> session</span><span><i class="cx-tdcal-sw"></i> list due (its colour)</span></div>
      <div class="cx-tdcal-day">${day ? `<div class="cx-tdcal-dt">${TD.fmtDate(day)}</div>${sel.map((x) => x.type === "session" ? `<div class="cx-tdcal-row is-session" data-s="${esc(x.id)}">🎲 <span>${esc(x.title)}</span><button type="button" data-ren title="Rename">✎</button><button type="button" data-delsession title="Remove this session date">✕</button></div>` : `<div class="cx-tdcal-row" data-l="${esc(x.listId)}"><i class="cx-tdcal-dot" style="background:${colorVar(x.color)}"></i><span>${esc(x.title)}${x.viaSession ? ' <span class="cx-dim">(follows the session)</span>' : ""}</span></div>`).join("") || `<div class="cx-dim">Nothing on this day.</div>`}<button type="button" class="cx-btn" data-addsession>＋ Session on this day</button>` : `<div class="cx-dim">Click a day to see what is due, or to set a session date.</div>`}</div>
      <div class="cx-tdcal-foot"><button type="button" class="cx-btn" data-open>Open to-do lists</button></div>`;
    pop.querySelectorAll("[data-nav]").forEach((b) => (b.onclick = () => { const d = new Date(y, m - 1 + Number(b.dataset.nav), 1); month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; draw(); }));
    pop.querySelector("[data-today]").onclick = () => { month = t.slice(0, 7); day = t; draw(); };
    pop.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => { day = b.dataset.d; draw(); }));
    pop.querySelectorAll("[data-l]").forEach((r) => (r.onclick = () => { close(); cx.openPage("todo:" + r.dataset.l); }));
    const as = pop.querySelector("[data-addsession]"); if (as) as.onclick = async () => { await askSession({ date: day }); draw(); };
    pop.querySelectorAll("[data-delsession]").forEach((b) => (b.onclick = async () => { await cx.todoOps([{ op: "del", coll: "sessions", id: b.closest("[data-s]").dataset.s }]); }));
    pop.querySelectorAll("[data-ren]").forEach((b) => (b.onclick = async () => { const id = b.closest("[data-s]").dataset.s; const s = T.sessions.find((x) => x.id === id); const v = await askText("Session name", "", s ? s.title : ""); if (v) cx.todoOps([{ op: "put", coll: "sessions", value: { id, title: v } }]); }));
    pop.querySelector("[data-open]").onclick = () => { close(); cx.openPage("todo"); };
    place();
  };
  draw(); document.addEventListener("mousedown", away, true); document.addEventListener("keydown", key, true);
}

// ---------------------------------------------------------------- "have you done that?"
let reviewing = false;
/** Lists whose date has passed: ask once per list what to do (archive / next session / new date / later). */
export async function reviewDue() {
  if (reviewing) return; reviewing = true;
  try {
    for (;;) {
      const t = today(); const l = TD.needsReview(cx.todos, t)[0]; if (!l) break;
      const st = TD.stats(cx.todos, l.id); const d = TD.dueOf(cx.todos, l); const ns = TD.nextSession(cx.todos, t); const same = ns && l.due.mode === "session" && l.due.session === ns.id;
      const choice = await new Promise((resolve) => {
        const wrap = modal(`<div class="cx-modal-title">Have you done that?</div><div class="cx-tdrev"><span class="cx-tdrev-ico" style="--k:${colorVar(l.color)}">${esc(l.icon)}</span><div><b>${esc(l.name)}</b><div class="cx-dim">was due ${esc(TD.fmtDate(d.date))}${d.session ? " (" + esc(d.session.title) + ")" : ""} · ${st.open ? `${st.open} open, ${st.done} done` : `all ${st.done} done`}</div></div></div>
          <div class="cx-tdrev-acts">${st.open ? "" : ""}<button type="button" class="cx-btn cx-btn-primary" data-a="archive">✓ Yes – archive it</button>${ns && !same ? `<button type="button" class="cx-btn" data-a="next">→ Not yet – move it to ${esc(ns.title)} · ${esc(TD.fmtDate(ns.date))}</button>` : ""}<button type="button" class="cx-btn" data-a="date">📅 Not yet – pick a new date…</button><button type="button" class="cx-btn cx-btn-ghost" data-a="later">Ask me tomorrow</button></div>`);
        const done = (v) => { wrap.remove(); resolve(v); }; wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done("later"); } }); wrap.querySelectorAll("[data-a]").forEach((b) => (b.onclick = () => done(b.dataset.a)));
      });
      if (choice === "archive") await cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, archived: true } }]);
      else if (choice === "next") await cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, due: { mode: "session", session: ns.id }, snoozeUntil: null } }]);
      else if (choice === "date") { const v = await pickDate(TD.addDays(t, 7), "New date for “" + l.name + "”"); if (v && v >= t) await cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, due: { mode: "date", date: v }, snoozeUntil: null } }]); else await cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, snoozeUntil: t } }]); }
      else await cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, snoozeUntil: t } }]);
    }
  } finally { reviewing = false; }
}

/** Pick a list or group (a "place"): a few letters of each part find it ("s14 mu"). Resolves { list, group, path } or null. `skip` = place keys to leave out. */
export function pickPlace({ title = "Which place?", skip = [] } = {}) {
  return new Promise((resolve) => {
    const wrap = modal(`<div class="cx-modal-title"></div><input class="cx-input" placeholder="A few letters of each part, e.g. s14 mu" spellcheck="false"><div class="cx-tdm-places"></div>`);
    wrap.querySelector(".cx-modal-title").textContent = title; const inp = wrap.querySelector("input"), box = wrap.querySelector(".cx-tdm-places"); let hits = [], at = 0;
    const done = (v) => { wrap.remove(); resolve(v); }; closeOnEsc(wrap, done);
    const draw = () => {
      hits = TD.rankDestinations(TD.destinations(cx.todos).filter((d) => d.list !== TD.INBOX && !skip.includes(d.list + "|" + (d.group || ""))), inp.value, {}).slice(0, 12); at = Math.min(at, Math.max(0, hits.length - 1));
      box.innerHTML = hits.map((d, i) => `<div class="cx-cap-pick-it${i === at ? " is-on" : ""}" data-i="${i}">${d.path.length > 1 ? `<span class="cx-dim">${esc(d.path.slice(0, -1).join(" › "))} › </span>` : ""}<b>${esc(d.path[d.path.length - 1])}</b></div>`).join("") || `<div class="cx-dim cx-tdm-none">No place matches.</div>`;
      box.querySelectorAll("[data-i]").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); done(hits[Number(n.dataset.i)]); }));
    };
    inp.addEventListener("input", () => { at = 0; draw(); });
    inp.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); at = Math.min(hits.length - 1, at + 1); draw(); } else if (e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, at - 1); draw(); } else if (e.key === "Enter") { e.preventDefault(); if (hits[at]) done(hits[at]); } });
    draw(); inp.focus();
  });
}

/**
 * Pick one to-do (to link it): a search box and the open to-dos, each with its list › group and its kind. Resolves the item or null.
 * `skip(item)` hides to-dos that make no sense (the one already here).
 */
export function pickTodo({ title = "Link which to-do?", skip = () => false } = {}) {
  return new Promise((resolve) => {
    const wrap = modal(`<div class="cx-modal-title"></div><input class="cx-input" placeholder="Search to-dos, lists, kinds…" spellcheck="false"><div class="cx-tdm-places cx-tdm-todos"></div>`);
    wrap.querySelector(".cx-modal-title").textContent = title; const inp = wrap.querySelector("input"), box = wrap.querySelector(".cx-tdm-places"); let hits = [], at = 0;
    const done = (v) => { wrap.remove(); resolve(v); }; closeOnEsc(wrap, done);
    const plain = (it) => String(TD.toTyped(it.text, (id) => { const m = cx.target(id); return m ? m.title || "Untitled" : null; })).replace(/\s+/g, " ").trim();
    const place = (it) => { const l = TD.listById(cx.todos, it.list); if (!l) return "Inbox"; const g = it.group ? l.groups.find((x) => x.id === it.group) : null; return l.name + (g ? " › " + g.name : ""); };
    const kindOf = (it) => { const k = TD.kindById(cx.todos, TD.kindOf(cx.todos, it)); return k ? k.icon + " " + k.name : ""; };
    const rows = () => cx.todos.items.filter((it) => TD.isTask(it) && !it.done && !skip(it)).map((it) => ({ it, text: plain(it), place: place(it), kind: kindOf(it) })).filter((r) => r.text);
    let all = rows();
    const draw = () => {
      const words = fold(inp.value).split(/\s+/).filter(Boolean);
      hits = all.filter((r) => words.every((w) => fold(r.text + " " + r.place + " " + r.kind + " " + (r.it.type === "decision" ? "decision" : "")).includes(w))).sort((x, y) => (words.every((w) => fold(y.text).includes(w)) ? 1 : 0) - (words.every((w) => fold(x.text).includes(w)) ? 1 : 0)).slice(0, 40); at = Math.min(at, Math.max(0, hits.length - 1)); // the to-dos whose own text matches come first
      box.innerHTML = hits.map((r, i) => `<div class="cx-cap-pick-it cx-tdm-todo${i === at ? " is-on" : ""}" data-i="${i}"><div class="cx-tdm-todo-t">${r.it.type === "decision" ? "? " : ""}${esc(r.text)}</div><div class="cx-dim cx-tdm-todo-m">${esc(r.place)}${r.kind ? " · " + esc(r.kind) : ""}${r.it.type === "decision" ? " · Decision" : ""}</div></div>`).join("") || `<div class="cx-dim cx-tdm-none">No open to-do matches.</div>`;
      box.querySelectorAll("[data-i]").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); done(hits[Number(n.dataset.i)].it); }));
      const a = box.querySelector(".is-on"); if (a) a.scrollIntoView({ block: "nearest" });
    };
    inp.addEventListener("input", () => { at = 0; draw(); });
    inp.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); at = Math.min(hits.length - 1, at + 1); draw(); } else if (e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, at - 1); draw(); } else if (e.key === "Enter") { e.preventDefault(); if (hits[at]) done(hits[at].it); } });
    draw(); inp.focus();
  });
}
