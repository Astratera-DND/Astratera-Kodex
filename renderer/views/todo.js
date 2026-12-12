/**
 * To-do lists. Left: Inbox, "By kind", checkboxes written in pages, and the lists (soonest due first; done lists archive themselves).
 * Right: the selected list with its groups (work kinds in colour), items, focus mode, quick filter, drag & drop.
 * Items are typed text: Enter = next item, Tab / Shift+Tab = indent, "@" = link a page, a trailing "?" = open decision, a trailing ":" = header, paste a messy list = items.
 * The page panel (renderPageTodos) shows the open to-dos that link a page.
 */
import { icoBig } from "../icons.js";
import { cx, api, esc, fold, askText, confirmBox, askMulti, pageIconHtml } from "../cx.js";
import * as TD from "../../src/todos.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";
import { pickIcon } from "./iconPicker.js";
import { Popup } from "../editor/menus.js";
import { mountMiniEditor } from "./idea-editor.js";
import { docHtml, textLine, itemDoc, withMention, trimDoc, fromDoc, interpretText } from "./todoRich.js";
import { colorVar, dueText, dueMenu, openNewList, openTemplates, openCalendar, pickPlace, pickTodo } from "./todoDialogs.js";

const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const today = () => TD.todayStr();
const SHOW = 8; // open items per container before "show more"
const put = (coll, value) => cx.todoOps([{ op: "put", coll, value }]);
const pageTitle = (id) => { const m = cx.target(id); return m ? m.title || "Untitled" : null; };
const KIND_NAMES = { task: "To-do", decision: "Open decision (?)", head: "Header", note: "Note" };

/** Item text as HTML: page tokens become link chips. */
export function textHtml(text) {
  return esc(text).replace(/\n/g, "<br>").replace(/⟦([\w:-]+)⟧/g, (m, id) => { const t = pageTitle(id); return `<a class="cx-td-link${t ? "" : " is-dead"}" data-page="${esc(id)}" title="Open the page">${esc("@" + (t || "page"))}</a>`; });
}

// ---------------------------------------------------------------------------------------------------------------- the view
export function renderTodoView(box, { sel: wanted = null } = {}) {
  const root = document.createElement("div"); root.className = "cx-td"; box.appendChild(root);
  root.innerHTML = `<aside class="cx-td-rail"></aside><section class="cx-td-main"></section>`;
  const rail = root.querySelector(".cx-td-rail"), main = root.querySelector(".cx-td-main");
  let showDone = lsGet("cx.todo.done") === "1", focus = lsGet("cx.todo.focus") === "1", quick = false, archiveOpen = false;
  const collapsed = new Set(JSON.parse(lsGet("cx.todo.collapsed", "[]"))); const more = new Set(), laterOpen = new Set(), doneOpen = new Set();
  let addLvl = 0, editing = null, dirty = false, pendingEdit = null, pageTasks = null, dead = false, dragId = null, dragRef = null, dragG = null, flashId = null, revealScroll = false;
  const T = () => cx.todos;

  const resolveSel = () => {
    const t = T(); let s = wanted || lsGet("cx.todo.sel") || "";
    if (s === "inbox" || s === "kinds" || s === "pages" || s === "archive" || t.lists.some((l) => l.id === s)) return s;
    const act = activeLists()[0]; return act ? act.id : "inbox";
  };
  const activeLists = () => T().lists.filter((l) => !l.archived).sort((a, b) => { const da = TD.dueOf(T(), a).date, db = TD.dueOf(T(), b).date; if (da && db) return da.localeCompare(db) || a.order - b.order; return da ? -1 : db ? 1 : a.order - b.order; });
  let sel = resolveSel();
  const go = (s) => { lsSet("cx.todo.sel", s); cx.openPage("todo:" + s); };

  // ------------------------------------------------------------------ rail
  const railRow = (s, ico, name, n, extra = "", k = "gray", dim = false) => `<div class="cx-td-rl${sel === s ? " is-sel" : ""}${dim ? " is-dim" : ""}" data-sel="${esc(s)}" style="--k:${colorVar(k)}"><span class="cx-td-rico">${ico}</span><span class="cx-td-rtxt"><span class="cx-td-rname">${esc(name)}</span>${extra}</span>${n ? `<span class="cx-td-rn">${n}</span>` : ""}</div>`;
  function drawRail() {
    const t = T(); const inbox = TD.stats(t, TD.INBOX).open; const act = activeLists(); const arch = t.lists.filter((l) => l.archived).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
    const kindsOpen = act.reduce((n, l) => n + TD.stats(t, l.id).open, 0) + inbox; const pg = pageTasks ? pageTasks.reduce((n, p) => n + p.tasks.filter((x) => !x.checked).length, 0) : 0;
    rail.innerHTML = `<div class="cx-td-railhead"><b>To-do</b><button type="button" class="cx-iconbtn" data-cal title="Calendar & session dates">📅</button><button type="button" class="cx-iconbtn" data-tpl title="Templates & work kinds">🧩</button></div>
      ${railRow("inbox", "📥", "Inbox", inbox)}${railRow("kinds", "🎨", "By kind", kindsOpen)}${pageTasks === null || pg ? railRow("pages", "☑️", "Checkboxes in pages", pg) : ""}
      <div class="cx-td-railsec"><span>Lists</span><button type="button" class="cx-btn cx-btn-ghost" data-new>＋ New</button></div>
      ${act.map((l) => { const st = TD.stats(t, l.id, true); const d = TD.dueOf(t, l); const n = d.date ? TD.daysBetween(today(), d.date) : null; return railRow(l.id, esc(l.icon), l.name, st.open, `<span class="cx-td-rdue">${d.date ? (d.session ? esc(d.session.title) + " · " : "") + esc(TD.inDays(n)) : ""}</span>`, l.color); }).join("") || `<div class="cx-dim cx-td-railempty">No list yet.</div>`}
      ${arch.length ? `<div class="cx-td-railsec is-click" data-archtoggle><span>${archiveOpen ? "▾" : "▸"} Archive (${arch.length})</span></div>` : ""}${archiveOpen ? arch.map((l) => railRow(l.id, esc(l.icon), l.name, 0, "", l.color, true)).join("") : ""}`;
  }

  // ------------------------------------------------------------------ item rows
  const prioChip = (it) => (it.prio && !it.done ? `<span class="cx-td-prio ${it.prio > 0 ? "is-up" : "is-down"}" title="${it.prio > 0 ? "Raised" : "Lowered"} priority">${(it.prio > 0 ? "▲" : "▼").repeat(Math.abs(it.prio))}</span>` : "");
  const effortChip = (it) => (it.effort ? `<span class="cx-td-eff" title="Effort">${TD.EFFORT_LABEL[it.effort]}</span>` : "");
  const itemTextSpan = (it) => (it.doc ? `<span class="cx-td-text cx-td-rich" data-act="edit">${docHtml(it.doc)}</span>` : `<span class="cx-td-text" data-act="edit">${textHtml(it.text) || '<span class="cx-dim">empty</span>'}</span>`);
  function rowHtml(it, { showList = false } = {}) {
    const task = TD.isTask(it); const l = TD.listById(T(), it.list); const lc = showList ? `<span class="cx-td-lchip" data-openlist="${esc(it.list)}" style="--k:${colorVar(l ? l.color : "gray")}">${esc(l ? l.icon + " " + l.name : "📥 Inbox")}</span>` : "";
    const chk = task ? `<button type="button" class="cx-td-chk${it.type === "decision" ? " is-dec" : ""}${it.done ? " is-done" : ""}" data-act="chk" title="${it.done ? "Not done" : "Done"} (Ctrl+Enter)">${it.done ? "✓" : it.type === "decision" ? "?" : ""}</button>` : `<span class="cx-td-nochk"></span>`;
    const ref = it._ref; const rl = ref ? TD.listById(T(), it.list) : null;
    const from = ref ? `<button type="button" class="cx-td-from" data-openref="${esc(it.id)}" title="This is the same to-do as in “${esc(rl ? rl.name : "Inbox")}” – ticking it there or here is one and the same. Click to go to the original." style="--k:${colorVar(rl ? rl.color : "gray")}">↗ ${esc(rl ? rl.name : "Inbox")}</button>` : "";
    return `<div class="cx-td-row is-${it.type}${it.done ? " is-done" : ""}${it.now ? " is-now" : ""}${it.later ? " is-later" : ""}${ref ? " is-ref" : ""}" data-id="${esc(it.id)}"${ref ? ` data-ref="${esc(ref.list)}|${esc(ref.group || "")}"` : ""} style="--lv:${it.level}">${ref ? `<span class="cx-td-grip is-ref" draggable="true" title="Drag the link to move it – into another group, or before / after another row">↗</span>` : `<span class="cx-td-grip" draggable="true" title="Drag to move (Ctrl+drag onto a list or group = also show it there)">⋮⋮</span>`}${chk}${itemTextSpan(it)}${lc}${from}${prioChip(it)}${effortChip(it)}${it.later ? `<span class="cx-td-eff">later</span>` : ""}<span class="cx-td-acts">${task && !it.done ? `<button type="button" data-act="pup" title="Raise priority (Alt+↑ while editing)">▲</button><button type="button" data-act="pdown" title="Lower priority (Alt+↓ while editing)">▼</button><button type="button" data-act="now" class="${it.now ? "is-on" : ""}" title="Focus on this now">★</button>` : ""}<button type="button" data-act="menu" title="More">⋯</button></span></div>`;
  }
  const addRow = (list, group, label = "Add a to-do… (paste a whole list)") => `<div class="cx-td-addrow" data-cont="${esc(list)}|${esc(group || "")}"><span class="cx-td-plus">＋</span><input class="cx-td-addin" data-addin placeholder="${esc(label)}" spellcheck="true"></div>`;

  /** One container (list root or a group): its items, "later" and "done" folded away, "show more". */
  function containerHtml(list, group) {
    const t = T(); const gid = group ? group.id : null;
    const all = TD.containerRows(t, list.id, gid); const key = list.id + "|" + (group ? group.id : "");
    let open = all.filter((i) => !TD.isTask(i) || (!i.done && !i.later)); const later = all.filter((i) => TD.isTask(i) && !i.done && i.later); const done = all.filter((i) => TD.isTask(i) && i.done);
    if (quick) open = open.filter((i) => !TD.isTask(i) || i.effort === "s");
    if (focus) open = open.filter((i) => TD.isTask(i) && i.now);
    open = TD.arrange(open);
    let shown = open, hidden = 0; if (!focus && !more.has(key) && open.filter(TD.isTask).length > SHOW) { let c = 0; shown = []; for (const i of open) { if (TD.isTask(i)) { if (c >= SHOW) { hidden++; continue; } c++; } shown.push(i); } }
    let h = shown.map((i) => rowHtml(i)).join("");
    if (hidden) h += `<button type="button" class="cx-td-more" data-more="${esc(key)}">show ${hidden} more</button>`;
    if (!focus && later.length) h += `<div class="cx-td-fold" data-later="${esc(key)}">${laterOpen.has(key) ? "▾" : "▸"} Later · ${later.length}</div>${laterOpen.has(key) ? later.map((i) => rowHtml(i)).join("") : ""}`;
    if (!focus && done.length) h += `<div class="cx-td-fold" data-doned="${esc(key)}">${showDone || doneOpen.has(key) ? "▾" : "▸"} ✓ Done · ${done.length}</div>${showDone || doneOpen.has(key) ? done.map((i) => rowHtml(i)).join("") : ""}`;
    return h + (focus ? "" : addRow(list.id, group ? group.id : null));
  }

  function groupHtml(list, g, depth = 0) {
    const t = T(); const k = TD.kindById(t, g.kind); const col = TD.groupColor(t, list, g); const items = [...t.items.filter((i) => i.list === list.id && i.group === g.id), ...TD.linkedAt(t, list.id, g.id)].filter(TD.isTask); const open = items.filter((i) => !i.done).length; const isC = collapsed.has(g.id);
    const kids = list.groups.filter((c) => c.parent === g.id).sort(TD.byOrder);
    if (focus && !items.some((i) => i.now && !i.done) && !TD.descendants(list, g.id).some((id) => [...t.items.filter((i) => i.list === list.id && i.group === id), ...TD.linkedAt(t, list.id, id)].some((i) => i.now && !i.done && TD.isTask(i)))) return "";
    return `<div class="cx-td-group" data-g="${esc(g.id)}" style="--k:${colorVar(col)};--d:${depth}"><div class="cx-td-gh" data-gh="${esc(g.id)}" draggable="true" title="Drag to move the group with everything inside"><span class="cx-td-caret" data-act="gcollapse">${isC ? "▸" : "▾"}</span><span class="cx-td-gico">${esc(k ? k.icon : "•")}</span><b class="cx-td-gname">${esc(g.name)}</b>${k ? `<span class="cx-td-gkind">${esc(k.name)}</span>` : ""}<span class="cx-td-gn">${open ? open + " open" : items.length ? "all done" : ""}</span><span class="cx-td-gacts"><button type="button" data-act="gadd" title="Add a sub-group">＋</button><button type="button" data-act="gmenu" title="Group menu">⋯</button></span></div>${isC ? "" : `<div class="cx-td-gb">${containerHtml(list, g)}${kids.map((c) => groupHtml(list, c, depth + 1)).join("")}</div>`}</div>`;
  }

  // ------------------------------------------------------------------ main views
  function listHtml(list) {
    const t = T(); const st = TD.stats(t, list.id, true); const pct = st.total ? Math.round((st.done / st.total) * 100) : 0; const tpl = t.templates.find((x) => x.id === list.templateId); const due = dueText(list);
    const roots = list.groups.filter((g) => !g.parent).sort(TD.byOrder);
    const noneNow = focus && !TD.itemsIn(t, list.id).some((i) => TD.isTask(i) && !i.done && i.now);
    return `<div class="cx-td-list" style="--k:${colorVar(list.color)}">
      <div class="cx-td-lh"><span class="cx-td-licon" data-act="licon" title="Change icon & colour">${esc(list.icon)}</span><div class="cx-td-ltitle"><h1 contenteditable="plaintext-only" spellcheck="false" data-title>${esc(list.name)}</h1><div class="cx-td-lsub">${tpl ? `<span class="cx-td-chip">${esc(tpl.icon)} ${esc(tpl.name)}</span>` : ""}<button type="button" class="cx-td-chip cx-td-due${due ? "" : " is-none"}" data-act="due">${due ? "📅 " + esc(due) : "📅 No due date"}</button><span class="cx-dim">${st.done} / ${st.total} done</span></div><div class="cx-td-bar"><i style="width:${pct}%"></i></div></div>
        <div class="cx-td-lbtns"><button type="button" class="cx-btn${focus ? " cx-btn-primary" : ""}" data-act="focus" title="Show only what you starred for now">🎯 Focus</button><button type="button" class="cx-btn${quick ? " cx-btn-primary" : ""}" data-act="quick" title="Only quick (5 min) things">⚡ Quick</button><button type="button" class="cx-btn${showDone ? " cx-btn-primary" : ""}" data-act="showdone" title="Show finished items">✓ Done</button><button type="button" class="cx-btn" data-act="lmenu">⋯</button></div></div>
      ${list.archived ? `<div class="cx-td-banner">Archived ${esc((list.archivedAt || "").slice(0, 10))} · <button type="button" class="cx-btn" data-act="restore">Restore</button></div>` : ""}
      ${focus ? `<div class="cx-td-focusbar">${noneNow ? "Nothing starred yet. Star ★ the few things for now, or " : "Only the ★ items are shown. "}<button type="button" class="cx-btn" data-act="pick">🎲 Pick one for me</button></div>` : ""}
      <div class="cx-td-roots">${containerHtml(list, null)}</div>${roots.map((g) => groupHtml(list, g)).join("")}
      ${focus ? "" : `<button type="button" class="cx-btn cx-btn-ghost cx-td-addgroup" data-act="addgroup">＋ Group</button>`}</div>`;
  }
  function inboxHtml() {
    const l = { id: TD.INBOX, groups: [], color: "gray" };
    return `<div class="cx-td-list" style="--k:${colorVar("gray")}"><div class="cx-td-lh"><span class="cx-td-licon">📥</span><div class="cx-td-ltitle"><h1>Inbox</h1><div class="cx-dim">Write or paste everything here first, sort it later: drag an item onto a list on the left, or use ⋯ › Move to…</div></div><div class="cx-td-lbtns"><button type="button" class="cx-btn${showDone ? " cx-btn-primary" : ""}" data-act="showdone">✓ Done</button></div></div>${containerHtml(l, null)}</div>`;
  }
  // "By kind" and its options (kept in the browser): how to group, and what to leave out
  const KO_DEF = { mode: "kind", high: false, star: false, quick: false, later: false, inbox: true, due: false, skip: [] };
  const getKO = () => { try { return { ...KO_DEF, ...JSON.parse(lsGet("cx.todo.ko", "{}")) }; } catch { return { ...KO_DEF }; } };
  const setKO = (patch) => { lsSet("cx.todo.ko", JSON.stringify({ ...getKO(), ...patch })); render(); };
  function kindsHtml() {
    const t = T(); const ko = getKO(); const lists = activeLists(); const act = new Set(lists.map((l) => l.id)); if (ko.inbox) act.add(TD.INBOX);
    const soon = new Set(lists.filter((l) => { const d = TD.dueOf(t, l).date; return d && TD.daysBetween(today(), d) <= 7; }).map((l) => l.id));
    const base = t.items.filter((i) => TD.isTask(i) && act.has(i.list) && (showDone || !i.done));
    const pass = (i) => (ko.later || !i.later) && (!ko.high || (i.prio || 0) > 0 || i.now) && (!ko.star || i.now) && (!ko.quick || i.effort === "s") && (!ko.due || soon.has(i.list)) && !ko.skip.includes(TD.kindOf(t, i) || "");
    const items = base.filter(pass).sort(TD.byRank);
    const chip = (on, k, v, label, tip = "") => `<button type="button" class="cx-chip${on ? " is-on" : ""}" data-act="kopt" data-k="${k}" data-v="${v}" title="${esc(tip)}">${label}</button>`;
    const kindSel = ko.skip.length ? `${t.kinds.length - ko.skip.filter((x) => x !== "").length} kinds` : "All kinds";
    const bar = `<div class="cx-td-kbar"><span class="cx-td-kgrp"><span class="cx-dim">Group by</span>${chip(ko.mode === "kind", "mode", "kind", "Kind")}${chip(ko.mode === "list", "mode", "list", "List")}${chip(ko.mode === "flat", "mode", "flat", "Nothing – by priority", "One list, ordered by ★ and priority, whatever the kind")}</span>
      <span class="cx-td-kgrp"><span class="cx-dim">Only</span>${chip(ko.high, "high", ko.high ? 0 : 1, "▲ High priority", "Raised items and ★")}${chip(ko.star, "star", ko.star ? 0 : 1, "★ Now")}${chip(ko.quick, "quick", ko.quick ? 0 : 1, "⚡ Quick")}${chip(ko.due, "due", ko.due ? 0 : 1, "📅 Due within 7 days", "Only lists that are due in the next 7 days (or overdue)")}</span>
      <span class="cx-td-kgrp"><span class="cx-dim">Include</span>${chip(ko.later, "later", ko.later ? 0 : 1, "Later")}${chip(ko.inbox, "inbox", ko.inbox ? 0 : 1, "📥 Inbox")}<button type="button" class="cx-chip${ko.skip.length ? " is-on" : ""}" data-act="kkinds">🎨 ${esc(kindSel)} ▾</button></span>
      <span class="cx-spacer"></span><span class="cx-dim">${items.filter((i) => !i.done).length} shown</span>${JSON.stringify(ko) !== JSON.stringify(KO_DEF) ? `<button type="button" class="cx-link" data-act="kreset">Reset</button>` : ""}</div>`;
    const title = ko.mode === "kind" ? "By kind" : ko.mode === "list" ? "By list" : "By priority";
    const blurb = ko.mode === "kind" ? "Everything open across your lists, sorted by the kind of work – pick a mood (music day, painting day) and go." : ko.mode === "list" ? "Everything open, one block per list – ★ and raised items first." : "Everything open in one list: ★ first, then by priority – whatever kind of work it is.";
    let h = `<div class="cx-td-list"><div class="cx-td-lh"><span class="cx-td-licon">🎨</span><div class="cx-td-ltitle"><h1>${title}</h1><div class="cx-dim">${blurb}</div></div><div class="cx-td-lbtns"><button type="button" class="cx-btn${showDone ? " cx-btn-primary" : ""}" data-act="showdone">✓ Done</button></div></div>${bar}`;
    const block = (color, ico, name, arr) => `<div class="cx-td-group" style="--k:${colorVar(color)}"><div class="cx-td-gh"><span class="cx-td-gico">${esc(ico)}</span><b class="cx-td-gname">${esc(name)}</b><span class="cx-td-gn">${arr.filter((i) => !i.done).length} open</span></div><div class="cx-td-gb">${arr.map((i) => rowHtml(i, { showList: true })).join("")}</div></div>`;
    if (ko.mode === "flat") { if (items.length) h += `<div class="cx-td-gb cx-td-flat">${items.map((i) => rowHtml(i, { showList: true })).join("")}</div>`; }
    else if (ko.mode === "list") {
      const order = [...lists.map((l) => l.id), TD.INBOX]; for (const id of order) { const arr = items.filter((i) => i.list === id); if (!arr.length) continue; const l = TD.listById(t, id); h += block(l ? l.color : "gray", l ? l.icon : "📥", l ? l.name : "Inbox", arr); }
    } else {
      const by = new Map(); for (const i of items) { const k0 = TD.kindOf(t, i) || ""; const k = TD.kindById(t, k0) ? k0 : ""; (by.get(k) || by.set(k, []).get(k)).push(i); } // a kind that no longer exists counts as "Other"
      for (const k of [...t.kinds.map((x) => x.id), ""]) { const arr = by.get(k); if (!arr || !arr.length) continue; const kd = TD.kindById(t, k); h += block(kd ? kd.color : "gray", kd ? kd.icon : "•", kd ? kd.name : "Other", arr); }
    }
    return h + (items.length ? "" : `<div class="cx-dim cx-td-empty cx-td-big">${icoBig("d20", 88)}<div>Nothing ${base.length ? "matches these options" : "open"}.</div></div>`) + `</div>`;
  }
  function pagesHtml() {
    const h0 = `<div class="cx-td-list"><div class="cx-td-lh"><span class="cx-td-licon">☑️</span><div class="cx-td-ltitle"><h1>Checkboxes in pages</h1><div class="cx-dim">The to-do checkboxes you wrote inside your pages. Ticking one here ticks it on the page.</div></div><div class="cx-td-lbtns"><button type="button" class="cx-btn${showDone ? " cx-btn-primary" : ""}" data-act="showdone">✓ Done</button></div></div>`;
    if (pageTasks === null) return h0 + `<div class="cx-dim cx-td-empty">Reading the pages…</div></div>`;
    const pgs = pageTasks.map((p) => ({ ...p, tasks: p.tasks.filter((x) => showDone || !x.checked) })).filter((p) => p.tasks.length);
    return h0 + (pgs.map((p) => `<div class="cx-td-group" style="--k:${colorVar("gray")}" data-pg="${esc(p.id)}"><div class="cx-td-gh"><span class="cx-td-gico">${pageIconHtml(cx.pages.get(p.id))}</span><b class="cx-td-gname cx-td-pglink" data-openpage="${esc(p.id)}">${esc(p.title)}</b><span class="cx-td-gn">${p.tasks.filter((x) => !x.checked).length} open</span></div><div class="cx-td-gb">${p.tasks.map((x) => `<div class="cx-td-row${x.checked ? " is-done" : ""}" data-pgkey="${esc(x.key)}"><span class="cx-td-nochk"></span><button type="button" class="cx-td-chk${x.checked ? " is-done" : ""}" data-act="pgchk">${x.checked ? "✓" : ""}</button><span class="cx-td-text" data-openpage="${esc(p.id)}">${esc(x.text) || '<span class="cx-dim">empty</span>'}</span></div>`).join("")}</div></div>`).join("") || `<div class="cx-dim cx-td-empty">No open checkboxes in your pages. 🎉</div>`) + `</div>`;
  }
  function archiveHtml() {
    const arch = T().lists.filter((l) => l.archived).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
    return `<div class="cx-td-list"><div class="cx-td-lh"><span class="cx-td-licon">🗄️</span><div class="cx-td-ltitle"><h1>Archive</h1><div class="cx-dim">Finished lists. Open one to look at it, or restore it.</div></div></div>${arch.map((l) => { const st = TD.stats(T(), l.id); return `<div class="cx-td-rl cx-td-arch" data-sel="${esc(l.id)}" style="--k:${colorVar(l.color)}"><span class="cx-td-rico">${esc(l.icon)}</span><span class="cx-td-rname">${esc(l.name)}</span><span class="cx-dim">${st.done}/${st.total} · ${esc((l.archivedAt || "").slice(0, 10))}</span><button type="button" class="cx-btn" data-restore="${esc(l.id)}">Restore</button><button type="button" class="cx-btn cx-btn-danger-ghost" data-delarch="${esc(l.id)}">Delete</button></div>`; }).join("") || `<div class="cx-dim cx-td-empty">Nothing archived yet.</div>`}</div>`;
  }

  function render() {
    if (dead) return; if (editing) { dirty = true; return; }
    const keep = main.scrollTop; sel = resolveSel(); cx.todoSel = sel; drawRail();
    if (sel === "inbox") main.innerHTML = inboxHtml(); else if (sel === "kinds") main.innerHTML = kindsHtml(); else if (sel === "pages") main.innerHTML = pagesHtml(); else if (sel === "archive") main.innerHTML = archiveHtml();
    else { const l = TD.listById(T(), sel); main.innerHTML = l ? listHtml(l) : `<div class="cx-dim cx-td-empty">This list does not exist any more.</div>`; }
    main.scrollTop = keep;
    if (flashId) { const r = main.querySelector(`.cx-td-row[data-id="${CSS.escape(flashId)}"]`); flashId = null; if (r) { r.classList.add("is-flash"); setTimeout(() => r.classList.remove("is-flash"), 1100); if (revealScroll) r.scrollIntoView({ block: "center" }); } revealScroll = false; }
    if (pendingEdit) { const p = pendingEdit; pendingEdit = null; if (p.add) { const inp = main.querySelector(`.cx-td-addrow[data-cont="${CSS.escape(p.add)}"] input`); if (inp) { inp.focus(); setAddLvl(inp); } } else startEdit(p.id, p.caret, p.split); }
  }

  // ------------------------------------------------------------------ editing (one input at a time)
  const known = {}; // title -> id for the @links of the text being edited
  function startEdit(id, caret = "end", split = false) {
    const row = main.querySelector(`.cx-td-row[data-id="${CSS.escape(id)}"]`); const it = T().items.find((x) => x.id === id); if (!row || !it) return;
    const span = row.querySelector(".cx-td-text"); const host = document.createElement("div"); host.className = "cx-td-edit";
    span.replaceWith(host);
    let finished = false; const ctx = { id, ref: row.dataset.ref || null };
    const menuOpen = () => [...document.querySelectorAll(".cx-menu")].some((n) => n.isConnected && n.style.display !== "none" && !n.hidden && n.getClientRects().length > 0);
    const done = (opts = {}) => { if (finished) return; finished = true; const doc = mini.doc(); editing = null; mini.destroy(); commitItem(ctx, doc, opts); };
    const cancel = () => { if (finished) return; finished = true; editing = null; mini.destroy(); dirty = false; const cur = T().items.find((x) => x.id === id); if (cur && !cur.text && !cur.doc) cx.todoOps([{ op: "del", coll: "items", id }]); render(); };
    const inList = (ed) => { const { $from } = ed.state.selection; for (let d = $from.depth; d > 0; d--) if (["listItem", "taskItem", "codeBlock"].includes($from.node(d).type.name)) return true; return false; };
    const mini = mountMiniEditor(host, {
      doc: itemDoc(it), placeholder: "To-do…  (@ links a page or a to-do, / for blocks, Shift+Enter = new line)",
      todoLink: async () => { const c = ctx.ref ? ctx.ref.split("|") : [it.list, it.group || null]; await linkTodoHere(c[0], c[1] || null, it.id); if (!mini.editor.isDestroyed) mini.editor.commands.focus(); },
      onKey: (e, view) => {
        if (e.isComposing) return false; const ed = mini.editor;
        if (menuOpen()) return false; // the slash / @ menu owns Enter, Tab, Esc and the arrows
        if (e.key === "Enter") { if (e.ctrlKey || e.metaKey) { e.preventDefault(); done({ toggle: true }); return true; } if (e.shiftKey) { if (inList(ed)) return false; e.preventDefault(); ed.commands.splitBlock(); return true; } if (inList(ed)) return false; e.preventDefault(); done({ next: true }); return true; }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); return true; }
        if (e.key === "Tab") { if (inList(ed)) return false; e.preventDefault(); done({ indent: e.shiftKey ? -1 : 1, stay: true }); return true; }
        if (e.key === "Backspace" && !e.ctrlKey && !e.altKey && !ed.getText().trim() && ed.state.doc.childCount <= 1 && !ed.state.doc.firstChild.childCount) { e.preventDefault(); done({ remove: true }); return true; }
        if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); const up = e.key === "ArrowUp"; done({ stay: true, prio: e.shiftKey ? (up ? TD.PRIO_MAX : -TD.PRIO_MAX) : up ? 1 : -1, abs: e.shiftKey }); return true; }
        if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && ed.state.selection.empty) {
          const up = e.key === "ArrowUp"; const { $from } = ed.state.selection; const idx = $from.index(0);
          if ((up ? idx === 0 : idx === ed.state.doc.childCount - 1) && view.endOfTextblock(up ? "up" : "down")) { e.preventDefault(); done({ move: up ? -1 : 1 }); return true; }
        }
        return false;
      },
    });
    editing = { id, mini };
    host.addEventListener("focusout", () => setTimeout(() => { if (finished || mini.editor.isDestroyed || host.contains(document.activeElement) || menuOpen() || document.querySelector(".cx-modal-wrap")) return; done({ blur: true }); }, 150));
    host.addEventListener("paste", (e) => { const txt = (e.clipboardData || window.clipboardData).getData("text"); if (txt && /\n/.test(txt.trim()) && !(e.clipboardData.files && e.clipboardData.files.length)) { e.preventDefault(); e.stopPropagation(); finished = true; const doc = mini.doc(); editing = null; mini.destroy(); pasteLines(ctx, txt, doc); } }, true);
    mini.editor.commands.focus(caret === "start" ? "start" : "end"); if (split) mini.editor.commands.splitBlock();
  }
  /** Shared by an item being edited and the "add" rows. ctx: { id } or { cont: "list|group" } */
  function wireInput(inp, ctx) {
    const popup = new Popup(); let finished = false, picking = false;
    const closePop = () => popup.hide();
    const atQuery = () => { const v = inp.value.slice(0, inp.selectionStart); const m = /(?:^|\s)@([^@\n]{0,30})$/.exec(v); return m ? { q: m[1], from: v.length - m[1].length - 1 } : null; };
    const refreshPop = () => {
      const aq = atQuery(); if (!aq) return closePop(); const q = fold(aq.q);
      const hits = [...cx.pages.values()].filter((p) => p.kind !== "database" && (!q || fold(p.title).includes(q))).sort((a, b) => (fold(a.title).startsWith(q) ? 0 : 1) - (fold(b.title).startsWith(q) ? 0 : 1) || String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 7);
      const link = ctx.cont && (!q || fold("link to-do todo").includes(q)) ? [{ title: "Link a to-do…", icon: icoBig("checklist", 16), todoLink: true }] : [];
      if (!hits.length && !link.length) return closePop(); const r = inp.getBoundingClientRect();
      popup.show([...link, ...hits.map((p) => ({ title: p.title || "Untitled", icon: pageIconHtml(p), page: p }))], { left: r.left, top: r.top, bottom: r.bottom }, async (it) => { const a = atQuery(); if (!a) return;
        if (it.todoLink) { inp.value = inp.value.slice(0, a.from) + inp.value.slice(inp.selectionStart); closePop(); picking = true; const [l, g] = ctx.cont.split("|"); await linkTodoHere(l, g || null, null); picking = false; finished = true; popup.el.remove(); editing = null; dirty = false; pendingEdit = { add: ctx.cont }; render(); return; } const title = it.page.title || "Untitled"; known[title] = it.page.id; inp.value = inp.value.slice(0, a.from) + "@" + title + " " + inp.value.slice(inp.selectionStart); const pos = a.from + title.length + 2; inp.setSelectionRange(pos, pos); closePop(); inp.focus(); }, "Link a page");
    };
    const finish = (opts = {}) => {
      if (finished) return;
      if (ctx.cont && !inp.value.trim()) { if (opts.blur) { addLvl = 0; setAddLvl(inp); closePop(); editing = null; if (dirty) { dirty = false; render(); } } return; } // an empty add row just stays
      finished = true; closePop(); popup.el.remove(); editing = null; commit(ctx, inp.value, opts);
    };
    inp.addEventListener("input", refreshPop);
    inp.addEventListener("blur", () => setTimeout(() => { if (!picking) finish({ blur: true }); }, 120));
    inp.addEventListener("paste", (e) => { const txt = (e.clipboardData || window.clipboardData).getData("text"); if (/\n/.test(txt.trim())) { e.preventDefault(); finished = true; closePop(); popup.el.remove(); editing = null; pasteLines(ctx, txt, inp.value); } });
    inp.addEventListener("keydown", (e) => {
      if (popup.open) { if (e.key === "ArrowDown") { e.preventDefault(); popup.move(1); return; } if (e.key === "ArrowUp") { e.preventDefault(); popup.move(-1); return; } if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); popup.pick(); return; } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePop(); return; } }
      if (e.key === "Enter" && e.shiftKey && ctx.cont) { e.preventDefault(); const { text } = interpret(inp.value, "task"); if (!text) return; finished = true; closePop(); popup.el.remove(); editing = null; newLined(ctx.cont, text); return; }
      if (e.key === "Enter") { e.preventDefault(); finish({ next: true }); }
      else if (e.key === "Escape") { e.preventDefault(); inp.value = ""; finished = true; closePop(); popup.el.remove(); editing = null; if (ctx.cont) { inp.blur(); finished = false; } else { dirty = false; render(); } }
      else if (e.key === "Tab") { e.preventDefault(); if (!ctx.cont) finish({ indent: e.shiftKey ? -1 : 1, stay: true }); else { addLvl = Math.max(0, Math.min(3, addLvl + (e.shiftKey ? -1 : 1))); setAddLvl(inp); } }
      else if (e.key === "Backspace" && !inp.value && !ctx.cont) { e.preventDefault(); finish({ remove: true }); }
      else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !ctx.cont) { e.preventDefault(); finish({ move: e.key === "ArrowUp" ? -1 : 1 }); }
    });
  }
  /** Tab in an add row: the next item starts indented (shown by shifting the row). */
  function setAddLvl(inp) { const r = inp.closest(".cx-td-addrow"); if (r) r.style.marginLeft = addLvl * 22 + "px"; }
  /** What the typed text means: stored text, item type (a trailing ? / :). */
  function interpret(raw, cur) {
    let text = TD.fromTyped(raw.replace(/\s+/g, " ").trim(), known); let type = cur || "task";
    if (type === "task" || type === "decision") { if (/:$/.test(text) && text.length > 1) { type = "head"; text = text.replace(/:$/, "").trim(); } else type = /\?$/.test(text) ? "decision" : "task"; }
    return { text, type };
  }
  function siblings(it) { return T().items.filter((x) => x.list === it.list && (x.group || null) === (it.group || null)).sort(TD.byOrder); }
  function commit(ctx, raw, o = {}) {
    const t = T(); const after = () => { if (pendingEdit || dirty) { dirty = false; render(); } };
    if (ctx.cont) { // an "add" row: a new item at the end of its container
      const [list, group] = ctx.cont.split("|"); const { text, type } = interpret(raw, "task"); if (!text) return after();
      put("items", { id: TD.newId("i"), list, group: group || null, text, type, level: type === "head" ? 0 : addLvl }); if (type === "head" || !o.next) addLvl = 0; if (o.next) pendingEdit = { add: ctx.cont }; return after();
    }
    return after();
  }
  /** Shift+Enter in an add row: the item is created with its first line and opens for the next one. */
  function newLined(cont, text) {
    const [list, group] = cont.split("|"); const id = TD.newId("i");
    put("items", { id, list, group: group || null, text, type: "task", level: addLvl }); addLvl = 0; pendingEdit = { id, caret: "end", split: true }; dirty = false; render();
  }
  /** An item left its editor: the document is stored as `doc` when it is more than one plain line, otherwise as plain `text`. */
  function commitItem(ctx, rawDoc, o = {}) {
    const t = T(); const after = () => { if (pendingEdit || dirty) { dirty = false; render(); } };
    const it = t.items.find((x) => x.id === ctx.id); if (!it) return after();
    const { text, doc, type } = fromDoc(rawDoc, it.type);
    if (!text && !doc) { const prev = o.remove ? prevRow(it.id) : null; cx.todoOps([{ op: "del", coll: "items", id: it.id }]); if (prev) pendingEdit = { id: prev }; return after(); }
    const patch = { id: it.id, text, doc: doc || null, type }; if (o.indent && !ctx.ref) patch.level = Math.max(0, Math.min(3, it.level + o.indent));
    if (o.toggle && TD.isTask(it)) patch.done = !it.done;
    if (o.prio && TD.isTask(it)) { const v = o.abs ? o.prio : Math.max(-TD.PRIO_MAX, Math.min(TD.PRIO_MAX, (it.prio || 0) + o.prio)); if (v !== (it.prio || 0)) { patch.prio = v; flashId = it.id; } }
    const changed = text !== it.text || type !== it.type || JSON.stringify(doc || null) !== JSON.stringify(it.doc || null) || patch.level !== undefined || patch.done !== undefined || patch.prio !== undefined;
    if (changed) put("items", patch); else restoreRow(it.id);
    if (o.stay) pendingEdit = { id: it.id };
    else if (o.next && !ctx.ref) { const sib = siblings(it); const i = sib.findIndex((x) => x.id === it.id); const nx = sib[i + 1]; const nid = TD.newId("i"); put("items", { id: nid, list: it.list, group: it.group, text: "", type: "task", level: it.type === "head" ? 0 : it.level, order: TD.orderBetween(it.order, nx ? nx.order : null) }); pendingEdit = { id: nid }; }
    else if (o.move) { const rows = [...main.querySelectorAll(".cx-td-row[data-id]")].map((r) => r.dataset.id); const j = rows.indexOf(it.id) + o.move; if (rows[j]) pendingEdit = { id: rows[j], caret: o.move < 0 ? "end" : "start" }; }
    after();
  }
  /** The input of a row that was not changed goes back to plain text. */
  function restoreRow(id) { const row = main.querySelector(`.cx-td-row[data-id="${CSS.escape(id)}"]`); const ed = row && row.querySelector(".cx-td-edit"); const it = T().items.find((x) => x.id === id); if (!ed || !it) return; const tmp = document.createElement("div"); tmp.innerHTML = itemTextSpan(it); ed.replaceWith(tmp.firstElementChild); }
  const prevRow = (id) => { const rows = [...main.querySelectorAll(".cx-td-row[data-id]")].map((r) => r.dataset.id); const i = rows.indexOf(id); return i > 0 ? rows[i - 1] : null; };
  /** Several lines pasted into an item / an add row: the messy list becomes items (after the item, or at the end of the container). */
  function pasteLines(ctx, text, current) {
    const parsed = TD.parsePaste(text); const t = T();
    if (ctx.cont) { const [list, group] = ctx.cont.split("|"); const typed = current.trim() ? [{ text: interpret(current, "task").text, type: interpret(current, "task").type, done: false, level: 0 }] : []; if (parsed.length || typed.length) insertParsed(list, group || null, [...typed, ...parsed]); dirty = false; return render(); }
    const it = t.items.find((x) => x.id === ctx.id); if (!it) { dirty = false; return render(); }
    const rich = TD.normDoc(trimDoc(current)); const plain = TD.docToText(trimDoc(current)).replace(/\s+/g, " ").trim(); const r = rich ? { text: TD.docToText(rich), type: it.type } : interpretText(plain, it.type);
    if (r.text) { if (r.text !== it.text || r.type !== it.type || rich) put("items", { id: it.id, text: r.text, doc: rich || null, type: r.type }); } else cx.todoOps([{ op: "del", coll: "items", id: it.id }]);
    if (parsed.length) insertParsed(it.list, it.group, parsed, it); dirty = false; render();
  }
  function insertParsed(list, group, parsed, after = null) {
    const t = T(); let orders;
    if (after) { const sib = t.items.filter((x) => x.list === list && (x.group || null) === (group || null)).sort(TD.byOrder); const i = sib.findIndex((x) => x.id === after.id); const nx = sib[i + 1]; const a = after.order, b = nx ? nx.order : null; orders = parsed.map((_, k) => (b == null ? a + k + 1 : a + ((b - a) * (k + 1)) / (parsed.length + 1))); }
    else { const base = TD.nextOrder(t.items, list, group); orders = parsed.map((_, k) => base + k); }
    cx.todoOps(parsed.map((p, k) => ({ op: "put", coll: "items", value: { id: TD.newId("i"), list, group: group || null, text: p.text, type: p.type, done: p.done, level: p.level, order: orders[k] } })));
    cx.toast(`${parsed.length} item${parsed.length === 1 ? "" : "s"} added`);
  }

  // ------------------------------------------------------------------ actions
  const itemOf = (el) => { const r = el.closest(".cx-td-row[data-id]"); return r ? T().items.find((x) => x.id === r.dataset.id) : null; };
  function toggleDone(it) {
    const done = !it.done; cx.todoOps([{ op: "put", coll: "items", value: { id: it.id, done, now: done ? false : it.now } }]);
    if (done && it.list !== TD.INBOX) { const l = TD.listById(T(), it.list); const st = TD.stats(T(), it.list); if (l && !l.archived && st.total > 0 && st.open === 0) { cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, archived: true } }]); cx.toast(`“${l.name}” is done and archived`, { action: { label: "Undo", fn: () => cx.todoOps([{ op: "put", coll: "lists", value: { id: l.id, archived: false } }]) }, ms: 6000 }); } }
  }
  function moveTo(ids, listId, groupId, beforeId = null, afterId = null, prio = null) {
    const t = T(); const items = ids.map((id) => t.items.find((x) => x.id === id)).filter(Boolean); if (!items.length) return;
    const cont = t.items.filter((x) => x.list === listId && (x.group || null) === (groupId || null) && !ids.includes(x.id)).sort(TD.byOrder);
    let a = null, b = null; if (beforeId) { const i = cont.findIndex((x) => x.id === beforeId); b = cont[i] ? cont[i].order : null; a = i > 0 ? cont[i - 1].order : null; } else if (afterId) { const i = cont.findIndex((x) => x.id === afterId); a = cont[i] ? cont[i].order : null; b = cont[i + 1] ? cont[i + 1].order : null; } else a = cont.length ? cont[cont.length - 1].order : null;
    const ops = items.map((it, k) => ({ op: "put", coll: "items", value: { id: it.id, list: listId, group: groupId || null, ...(prio != null && TD.isTask(it) ? { prio } : {}), order: a != null && b != null ? a + ((b - a) * (k + 1)) / (items.length + 1) : a != null ? a + k + 1 : b != null ? b - items.length + k : k } }));
    cx.todoOps(ops);
  }
  /** Show an item of any list: open the list, unfold what hides it (group, "show more", Later, Done, Focus / Quick filters), scroll to it and light it up. */
  function revealItem(id) {
    const it = T().items.find((x) => x.id === id); if (!it) return;
    const at = resolveSel() === it.list ? { list: it.list, group: it.group || null } : ((it.also || []).find((a) => a.list === resolveSel()) || null); // where it is shown right now: at home or as a link
    if (!at) { cx.pendingReveal = id; return go(it.list); }
    const list = TD.listById(T(), at.list); const key = at.list + "|" + (at.group || "");
    more.add(key); if (it.done) doneOpen.add(key); else if (it.later) laterOpen.add(key);
    if (focus && !it.now) { focus = false; lsSet("cx.todo.focus", "0"); } if (quick && it.effort !== "s") quick = false;
    for (let g = list && at.group ? list.groups.find((x) => x.id === at.group) : null, n = 0; g && n < 9; n++) { collapsed.delete(g.id); g = g.parent ? list.groups.find((x) => x.id === g.parent) : null; }
    lsSet("cx.todo.collapsed", JSON.stringify([...collapsed])); flashId = id; revealScroll = true; render();
  }
  /** Raise / lower an item one step (or straight to the end of the range with `to`); the row is lit up where it lands. */
  function nudge(it, delta, to = null) {
    const v = to != null ? to : Math.max(-TD.PRIO_MAX, Math.min(TD.PRIO_MAX, (it.prio || 0) + delta)); if (v === (it.prio || 0)) return;
    flashId = it.id; put("items", { id: it.id, prio: v });
  }
  const placeName = (list, group) => { const l = TD.listById(T(), list); if (!l) return "?"; const g = group ? l.groups.find((x) => x.id === group) : null; return l.name + (g ? " › " + g.name : ""); };
  /** Show an item in one more place (a list or group) – it stays ONE item: ticking it anywhere ticks it everywhere. */
  function linkInto(it, list, group, order = null) {
    if (!list || list === TD.INBOX) return cx.toast("The Inbox cannot hold links"); if (list === it.list && (group || null) === (it.group || null)) return cx.toast("It already lives there");
    if ((it.also || []).some((a) => a.list === list && (a.group || null) === (group || null))) return cx.toast("Already shown there");
    put("items", { id: it.id, also: [...(it.also || []), { list, group: group || null, order: order != null ? order : TD.orderAfter(T(), list, group || null, null) }] }); cx.toast("Also shown in " + placeName(list, group));
  }
  const samePlace = (a, b) => a.list === b.list && (a.group || null) === (b.group || null);
  /** Move a LINK of an item (not the item): to another group / list, or before / after a row. The to-do itself stays where it lives. */
  function moveLink(it, from, to, pos = {}) {
    if (!to.list || to.list === TD.INBOX) return cx.toast("The Inbox cannot hold links");
    if (samePlace(to, { list: it.list, group: it.group })) return cx.toast("It already lives there");
    const t = T(); const g = to.group || null;
    const order = pos.before ? TD.orderBefore(t, to.list, g, pos.before) : pos.after ? TD.orderAfter(t, to.list, g, pos.after) : TD.orderAfter(t, to.list, g, null);
    put("items", { id: it.id, also: [...(it.also || []).filter((a) => !samePlace(a, from) && !samePlace(a, { list: to.list, group: g })), { list: to.list, group: g, order }] }); flashId = it.id;
  }
  /** "@ › Link a to-do": pick a to-do and show it right here – in this group, after the row `afterId` (or at the end). */
  async function linkTodoHere(list, group, afterId = null) {
    if (!list || list === TD.INBOX) { cx.toast("The Inbox cannot hold links"); return; }
    const here = { list, group: group || null };
    const it = await pickTodo({ title: "Link which to-do into " + placeName(list, group) + "?", skip: (x) => samePlace(x, here) || (x.also || []).some((a) => samePlace(a, here)) });
    if (it) { flashId = it.id; linkInto(it, list, group || null, TD.orderAfter(T(), list, group || null, afterId)); }
  }
  const unlink = (it, list, group) => put("items", { id: it.id, also: (it.also || []).filter((a) => !(a.list === list && (a.group || null) === (group || null))) });
  async function itemMenu(it, x, y, ref = null) {
    const t = T(); const items = [{ head: "Item" }];
    if (ref) { // a linked row: the item lives elsewhere
      const [rl, rg] = ref.split("|"); items.push({ label: "Go to the original (" + placeName(it.list, it.group) + ")", fn: () => { cx.pendingReveal = it.id; go(it.list); } }, { label: "Move this link to…  (or drag it)", fn: async () => { const d = await pickPlace({ title: "Show “" + String(TD.toTyped(it.text, pageTitle)).slice(0, 40) + "” in …", skip: [it.list + "|" + (it.group || "")] }); if (d) moveLink(it, { list: rl, group: rg || null }, { list: d.list, group: d.group }); } }, { label: "Remove this link (the to-do stays in " + placeName(it.list, it.group) + ")", fn: () => unlink(it, rl, rg || null) }, { head: "Edit" });
    }
    for (const [k, l] of Object.entries(KIND_NAMES)) if (k !== it.type) items.push({ label: "Make it: " + l, fn: () => put("items", { id: it.id, type: k }) });
    items.push({ head: "Effort" }, ...["", "s", "m", "l"].filter((e) => e !== it.effort).map((e) => ({ label: e ? "Effort: " + TD.EFFORT_LABEL[e] : "No effort tag", fn: () => put("items", { id: it.id, effort: e }) })));
    if (TD.isTask(it) && !it.done) items.push({ label: it.later ? "Back to the active list" : "Later (hide for now)", fn: () => put("items", { id: it.id, later: !it.later, now: false }) });
    items.push({ head: "Organise" }, { label: "Link a page…", fn: async () => { const id = await pickPage({ title: "Link which page or type?", types: true }); if (id) put("items", it.doc ? { id: it.id, doc: withMention(it, id) } : { id: it.id, text: (it.text + " ⟦" + id + "⟧").trim() }); } }, ...(ref ? [] : [{ label: "Move to…", fn: () => moveDialog(it, x, y) }]));
    if (!ref) {
      items.push({ label: "Also show in another list…  (or Ctrl+drag)", fn: async () => { const d = await pickPlace({ title: "Also show “" + String(TD.toTyped(it.text, pageTitle)).slice(0, 40) + "” in …", skip: [it.list + "|" + (it.group || "")] }); if (d) linkInto(it, d.list, d.group); } });
      for (const a of it.also || []) items.push({ label: "Stop showing it in " + placeName(a.list, a.group), fn: () => unlink(it, a.list, a.group) });
      items.push({ label: "Delete", fn: () => cx.todoOps([{ op: "del", coll: "items", id: it.id }]) });
    }
    popMenu(x, y, items);
  }
  function moveDialog(it, x, y) {
    const t = T(); popMenu(x, y, [{ head: "Move to list" }, { label: "📥 Inbox", fn: () => moveTo([it.id], TD.INBOX, null) }, ...activeLists().map((l) => ({ label: `${l.icon} ${l.name}`, fn: () => { if (!l.groups.length) return moveTo([it.id], l.id, null); popMenu(x, y, [{ head: l.name }, { label: "(no group)", fn: () => moveTo([it.id], l.id, null) }, ...flatGroups(l).map(({ g, d }) => ({ label: "   ".repeat(d) + (d ? "↳ " : "") + g.name, fn: () => moveTo([it.id], l.id, g.id) }))]); } }))]);
  }
  const pinned = (l, g) => { const p = cx.todoPin && cx.todoPin.current(); return !!p && p.list === l && (p.group || null) === (g || null); };
  const togglePin = (l, g) => { if (!cx.todoPin) return; if (pinned(l, g)) cx.todoPin.unpin(); else cx.todoPin.pin(l, g); };
  function groupMenu(list, g, x, y) {
    popMenu(x, y, [{ head: g.name }, { label: "Rename…", fn: async () => { const v = await askText("Group name", "", g.name); if (v) saveGroups(list, (gs) => gs.map((q) => (q.id === g.id ? { ...q, name: v } : q))); } },
      { label: "Work kind…", fn: () => popMenu(x, y, [{ head: "Work kind" }, { label: "– none –", fn: () => saveGroups(list, (gs) => gs.map((q) => (q.id === g.id ? { ...q, kind: null } : q))) }, ...T().kinds.map((k) => ({ label: k.icon + " " + k.name, fn: () => saveGroups(list, (gs) => gs.map((q) => (q.id === g.id ? { ...q, kind: k.id } : q))) }))]) },
      { label: "Colour…", fn: () => popMenu(x, y, [{ head: "Colour of “" + g.name + "”" }, { label: "– automatic (parent / kind / list) –", fn: () => saveGroups(list, (gs) => gs.map((q) => (q.id === g.id ? { ...q, color: null } : q))) }, ...TD.COLORS.map((c) => ({ label: c, color: colorVar(c), fn: () => saveGroups(list, (gs) => gs.map((q) => (q.id === g.id ? { ...q, color: c } : q))) }))]) },
      { label: pinned(list.id, g.id) ? "Unpin from the top bar" : "📌 Pin to the top bar", fn: () => togglePin(list.id, g.id) },
      { label: "Paste a list into this group…", fn: async () => { const v = await askMulti("Paste into “" + g.name + "”", { note: "One item per line. Indentation, ~~strikethrough~~, “Name:” headers and “?” decisions are understood.", ok: "Add" }); if (v) insertParsed(list.id, g.id, TD.parsePaste(v)); } },
      { label: "Move up", fn: () => swapGroup(list, g, -1) }, { label: "Move down", fn: () => swapGroup(list, g, 1) },
      { label: "Delete group (items and sub-groups move up)", fn: async () => { const ops = T().items.filter((i) => i.list === list.id && i.group === g.id).map((i) => ({ op: "put", coll: "items", value: { id: i.id, group: g.parent || null } })); ops.push({ op: "put", coll: "lists", value: { id: list.id, groups: list.groups.filter((q) => q.id !== g.id).map((q) => (q.parent === g.id ? { ...q, parent: g.parent || null } : q)) } }); cx.todoOps(ops); } }]);
  }
  /** The groups of a list in tree order, with their depth. */
  const flatGroups = (list) => { const out = []; const walk = (p, d) => { for (const g of list.groups.filter((x) => (x.parent || null) === p).sort(TD.byOrder)) { out.push({ g, d }); walk(g.id, d + 1); } }; walk(null, 0); return out; };
  const saveGroups = (list, fn) => put("lists", { id: list.id, groups: fn(list.groups.map((g) => ({ ...g }))) });
  function swapGroup(list, g, d) { const sib = list.groups.filter((q) => q.parent === g.parent).sort(TD.byOrder); const i = sib.findIndex((q) => q.id === g.id); const o = sib[i + d]; if (!o) return; saveGroups(list, (gs) => gs.map((q) => (q.id === g.id ? { ...q, order: o.order } : q.id === o.id ? { ...q, order: g.order } : q))); }
  async function addGroup(list, parent = null) { const name = await askText(parent ? "New sub-group (a scene, a moment …)" : "New group", "Name"); if (!name) return; const par = parent ? list.groups.find((g) => g.id === parent) : null; saveGroups(list, (gs) => [...gs, { id: TD.newId("g"), name, kind: par ? par.kind : null, parent: parent || null, order: gs.length }]); }
  function listMenu(list, x, y) {
    popMenu(x, y, [{ head: list.name }, { label: "Rename…", fn: async () => { const v = await askText("List name", "", list.name); if (v) put("lists", { id: list.id, name: v }); } }, { label: "Icon & colour…", fn: () => iconColour(list, x, y) },
      { label: pinned(list.id, null) ? "Unpin from the top bar" : "📌 Pin to the top bar", fn: () => togglePin(list.id, null) },
      { label: "Add group…", fn: () => addGroup(list) }, { label: "Paste a list…", fn: async () => { const v = await askMulti("Paste into “" + list.name + "”", { note: "One item per line. Indentation, ~~strikethrough~~, “Name:” headers and “?” decisions are understood.", ok: "Add" }); if (v) insertParsed(list.id, null, TD.parsePaste(v)); } },
      { label: "Save as template…", fn: async () => { const n = await askText("Template name", "", list.name); if (n) { await put("templates", TD.templateFromList(list, n)); cx.toast("Template saved – find it under 🧩 and in “New list”"); } } },
      { label: list.archived ? "Restore from archive" : "Archive", fn: () => put("lists", { id: list.id, archived: !list.archived }) },
      { label: "Delete list…", fn: async () => { if (await confirmBox({ title: "Delete “" + list.name + "”?", body: "The list and all its items are removed.", ok: "Delete", danger: true })) { await cx.todoOps([{ op: "del", coll: "lists", id: list.id }]); go("inbox"); } } }]);
  }
  function iconColour(list, x, y) {
    popMenu(x, y, [{ head: "Colour" }, ...TD.COLORS.map((c) => ({ label: "● " + c, fn: () => put("lists", { id: list.id, color: c }) })), { label: "Change icon…", fn: async () => { const v = await pickIcon({ current: list.icon, title: "Icon of “" + list.name + "”", removable: false }); if (v) put("lists", { id: list.id, icon: v }); } }]);
  }

  // ------------------------------------------------------------------ events
  root.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-act]"); const rl = e.target.closest(".cx-td-rl[data-sel]");
    if (e.target.closest("[data-cal]")) return openCalendar(e.target.closest("[data-cal]"));
    if (e.target.closest("[data-tpl]")) return openTemplates();
    if (e.target.closest("[data-new]")) { const id = await openNewList(); if (id) go(id); return; }
    if (e.target.closest("[data-archtoggle]")) { archiveOpen = !archiveOpen; return render(); }
    const rb = e.target.closest("[data-restore]"); if (rb) return put("lists", { id: rb.dataset.restore, archived: false });
    const db = e.target.closest("[data-delarch]"); if (db) { const l = TD.listById(T(), db.dataset.delarch); if (l && await confirmBox({ title: "Delete “" + l.name + "”?", body: "This cannot be undone.", ok: "Delete", danger: true })) cx.todoOps([{ op: "del", coll: "lists", id: l.id }]); return; }
    if (rl && !a) { go(rl.dataset.sel); return; }
    const ol = e.target.closest("[data-openlist]"); if (ol) return go(ol.dataset.openlist);
    const orf = e.target.closest("[data-openref]"); if (orf) { const o = T().items.find((x) => x.id === orf.dataset.openref); if (o) { cx.pendingReveal = o.id; go(o.list); } return; }
    const lk = e.target.closest(".cx-td-link"); if (lk) { e.preventDefault(); if (cx.target(lk.dataset.page)) cx.openPage(lk.dataset.page, { newTab: e.ctrlKey || e.metaKey }); return; }
    const op = e.target.closest("[data-openpage]"); if (op) { cx.openPage(op.dataset.openpage, { newTab: e.ctrlKey || e.metaKey }); return; }
    const mo = e.target.closest("[data-more]"); if (mo) { more.add(mo.dataset.more); return render(); }
    const lf = e.target.closest("[data-later]"); if (lf) { const k = lf.dataset.later; laterOpen.has(k) ? laterOpen.delete(k) : laterOpen.add(k); return render(); }
    const df = e.target.closest("[data-doned]"); if (df) { const k = df.dataset.doned; doneOpen.has(k) ? doneOpen.delete(k) : doneOpen.add(k); return render(); }
    if (!a) { const gh = e.target.closest(".cx-td-gh[data-gh]"); if (gh) { const id = gh.dataset.gh; collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id); lsSet("cx.todo.collapsed", JSON.stringify([...collapsed])); render(); } return; }
    const act = a.dataset.act; const list = TD.listById(T(), sel); const it = itemOf(a); const rect = a.getBoundingClientRect();
    if (act === "chk" && it) return toggleDone(it);
    if (act === "edit" && it) return startEdit(it.id);
    if (act === "now" && it) return put("items", { id: it.id, now: !it.now });
    if ((act === "pup" || act === "pdown") && it) return nudge(it, act === "pup" ? 1 : -1);
    if (act === "menu" && it) return itemMenu(it, rect.left, rect.bottom + 4, a.closest(".cx-td-row").dataset.ref || null);
    if (act === "pgchk") { const row = a.closest("[data-pgkey]"), pg = a.closest("[data-pg]"); const p = pageTasks.find((x) => x.id === pg.dataset.pg); const tk = p && p.tasks.find((x) => x.key === row.dataset.pgkey); if (!tk) return; tk.checked = !tk.checked; render(); try { if (cx.beforeBulk) await cx.beforeBulk(); const r = await api.setPageTask(p.id, tk.key, tk.checked); if (!r.ok) throw new Error("changed"); } catch (err) { cx.toast("That page changed meanwhile – reloaded"); } await loadPageTasks(); return; }
    if (act === "kopt") { const k = a.dataset.k, v = a.dataset.v; return setKO({ [k]: k === "mode" ? v : v === "1" }); }
    if (act === "kreset") return setKO({ ...KO_DEF, skip: [] });
    if (act === "kkinds") { const ko = getKO(); const skip = new Set(ko.skip); const kinds = [...T().kinds.map((k) => ({ id: k.id, label: k.icon + " " + k.name })), { id: "", label: "• Other" }]; return popMenu(rect.left, rect.bottom + 4, [{ head: "Show which kinds?" }, { label: "All kinds", fn: () => setKO({ skip: [] }) }, ...kinds.map((k) => ({ label: (skip.has(k.id) ? "☐ " : "☑ ") + k.label, fn: () => { skip.has(k.id) ? skip.delete(k.id) : skip.add(k.id); setKO({ skip: [...skip] }); } }))]); }
    if (act === "showdone") { showDone = !showDone; lsSet("cx.todo.done", showDone ? "1" : "0"); return render(); }
    if (act === "focus") { focus = !focus; lsSet("cx.todo.focus", focus ? "1" : "0"); return render(); }
    if (act === "quick") { quick = !quick; return render(); }
    if (act === "pick" && list) { const pool = TD.itemsIn(T(), list.id).filter((i) => TD.isTask(i) && !i.done && !i.later && !i.now && (!quick || i.effort === "s")); if (!pool.length) return cx.toast("Nothing left to pick"); const w = pool.map((i) => 2 ** (i.prio || 0)); let r = Math.random() * w.reduce((a, b) => a + b, 0), k = 0; while (k < pool.length - 1 && r >= w[k]) { r -= w[k]; k++; } const c = pool[k]; // higher priority = more likely
    put("items", { id: c.id, now: true }); return cx.toast("★ " + TD.toTyped(c.text, pageTitle)); }
    if (act === "gcollapse") { const id = a.closest("[data-g]").dataset.g; collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id); lsSet("cx.todo.collapsed", JSON.stringify([...collapsed])); return render(); }
    if (act === "gmenu" && list) { const g = list.groups.find((q) => q.id === a.closest("[data-g]").dataset.g); return g && groupMenu(list, g, rect.left, rect.bottom + 4); }
    if (act === "gadd" && list) return addGroup(list, a.closest("[data-g]").dataset.g);
    if (act === "addgroup" && list) return addGroup(list);
    if (act === "lmenu" && list) return listMenu(list, rect.left - 120, rect.bottom + 4);
    if (act === "licon" && list) return iconColour(list, rect.left, rect.bottom + 4);
    if (act === "due" && list) return dueMenu(rect.left, rect.bottom + 4, list);
    if (act === "restore" && list) return put("lists", { id: list.id, archived: false });
  });
  root.addEventListener("keydown", (e) => {
    if (e.target.matches("[data-title]")) { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } else if (e.key === "Escape") { e.target.textContent = (TD.listById(T(), sel) || {}).name || ""; e.target.blur(); } }
  });
  root.addEventListener("focusin", (e) => {
    const inp = e.target.closest && e.target.closest("[data-addin]"); if (!inp) return;
    for (const k of Object.keys(known)) delete known[k]; editing = { cont: true, input: inp };
    if (!inp.dataset.live) { inp.dataset.live = "1"; wireInput(inp, { cont: inp.closest("[data-cont]").dataset.cont }); }
  });
  root.addEventListener("focusout", (e) => { if (e.target.matches && e.target.matches("[data-title]")) { const l = TD.listById(T(), sel); const v = e.target.textContent.replace(/\s+/g, " ").trim(); if (l && v && v !== l.name) put("lists", { id: l.id, name: v }); } });
  // drag & drop: the grip of an item; targets: a row (before / after), a group (end), a list in the rail (its root)
  root.addEventListener("dragstart", (e) => {
    const gh = e.target.closest && e.target.closest(".cx-td-gh[data-gh]"); if (gh && !e.target.closest(".cx-td-grip")) { dragG = gh.dataset.gh; dragId = null; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "group:" + dragG); gh.parentElement.classList.add("is-gdrag"); return; }
    const g = e.target.closest(".cx-td-grip"); const it = g && itemOf(g); if (!it) return; dragId = it.id; dragRef = g.closest(".cx-td-row").dataset.ref || null; e.dataTransfer.effectAllowed = "copyMove"; e.dataTransfer.setData("text/plain", it.id); const row = g.closest(".cx-td-row"); row.classList.add("is-drag"); });
  root.addEventListener("dragend", () => { dragId = null; dragRef = null; dragG = null; root.querySelectorAll(".is-drag,.is-gdrag,.is-over,.is-over-b,.is-over-a,.is-over-in").forEach((n) => n.classList.remove("is-drag", "is-gdrag", "is-over", "is-over-b", "is-over-a", "is-over-in")); });
  /** Which part of a group header the pointer is on: upper quarter = before, lower quarter = after, the middle = inside. */
  const gZone = (gh, e) => { const r = gh.getBoundingClientRect(); const y = (e.clientY - r.top) / Math.max(1, r.height); return y < 0.28 ? "before" : y > 0.72 ? "after" : "inside"; };
  root.addEventListener("dragover", (e) => {
    if (dragId && !dragG && e.dataTransfer) e.dataTransfer.dropEffect = e.ctrlKey || e.metaKey ? "copy" : "move"; // Ctrl = show it there as well
    if (dragG) {
      const gh = e.target.closest(".cx-td-gh[data-gh]"), end = e.target.closest(".cx-td-addgroup");
      root.querySelectorAll(".is-over-b,.is-over-a,.is-over-in,.is-over").forEach((n) => n.classList.remove("is-over-b", "is-over-a", "is-over-in", "is-over"));
      if (gh && gh.dataset.gh !== dragG) { const list = TD.listById(T(), sel); const ok = list && TD.moveGroup(list.groups, dragG, gh.dataset.gh, gZone(gh, e)).ok; if (ok) { e.preventDefault(); gh.classList.add({ before: "is-over-b", after: "is-over-a", inside: "is-over-in" }[gZone(gh, e)]); } }
      else if (end) { e.preventDefault(); end.classList.add("is-over"); }
      return;
    }
    if (!dragId) return; const row = e.target.closest(dragRef ? ".cx-td-row[data-id]" : ".cx-td-row[data-id]:not([data-ref])"), gh = e.target.closest(".cx-td-gh[data-gh]"), rl = e.target.closest(".cx-td-rl[data-sel]"), add = e.target.closest(".cx-td-addrow");
    root.querySelectorAll(".is-over,.is-over-b,.is-over-a").forEach((n) => n.classList.remove("is-over", "is-over-b", "is-over-a"));
    if (row && row.dataset.id !== dragId) { e.preventDefault(); const r = row.getBoundingClientRect(); row.classList.add(e.clientY < r.top + r.height / 2 ? "is-over-b" : "is-over-a"); }
    else if (gh || add) { e.preventDefault(); (gh || add).classList.add("is-over"); } else if (rl && (rl.dataset.sel === "inbox" || TD.listById(T(), rl.dataset.sel))) { e.preventDefault(); rl.classList.add("is-over"); }
  });
  root.addEventListener("drop", (e) => {
    if (dragG) {
      const id = dragG; dragG = null; const list = TD.listById(T(), sel); if (!list) return; const gh = e.target.closest(".cx-td-gh[data-gh]"), end = e.target.closest(".cx-td-addgroup");
      let r = null; if (gh && gh.dataset.gh !== id) r = TD.moveGroup(list.groups, id, gh.dataset.gh, gZone(gh, e)); else if (end) r = TD.moveGroup(list.groups, id, null);
      if (r && r.ok) { e.preventDefault(); put("lists", { id: list.id, groups: r.groups }); } else if (r) cx.toast("Not possible: " + r.reason);
      return;
    }
    if (!dragId) return; const id = dragId; const refFrom = dragRef; dragId = null; dragRef = null; const row = e.target.closest(refFrom ? ".cx-td-row[data-id]" : ".cx-td-row[data-id]:not([data-ref])"), gh = e.target.closest(".cx-td-gh[data-gh]"), rl = e.target.closest(".cx-td-rl[data-sel]"), add = e.target.closest(".cx-td-addrow");
    if (refFrom) { // a LINK is dragged: only the link moves
      const it = T().items.find((x) => x.id === id); if (!it) return; const [fl, fg] = refFrom.split("|"); const from = { list: fl, group: fg || null };
      if (row && row.dataset.id !== id) { e.preventDefault(); const tgt = T().items.find((x) => x.id === row.dataset.id); if (!tgt) return; const [tl, tg] = row.dataset.ref ? row.dataset.ref.split("|") : [tgt.list, tgt.group || ""]; const r = row.getBoundingClientRect(); return moveLink(it, from, { list: tl, group: tg || null }, e.clientY < r.top + r.height / 2 ? { before: tgt.id } : { after: tgt.id }); }
      if (gh) { e.preventDefault(); return moveLink(it, from, { list: sel, group: gh.dataset.gh }); } if (add) { e.preventDefault(); const [l, g] = add.dataset.cont.split("|"); return moveLink(it, from, { list: l, group: g || null }); }
      if (rl && TD.listById(T(), rl.dataset.sel)) { e.preventDefault(); return moveLink(it, from, { list: rl.dataset.sel, group: null }); }
      return;
    }
    if (e.ctrlKey || e.metaKey) { // Ctrl + drop = show the item there as well (a link), instead of moving it
      const it = T().items.find((x) => x.id === id); if (!it) return;
      if (gh) { e.preventDefault(); return linkInto(it, sel, gh.dataset.gh); } if (add) { e.preventDefault(); const [l, g] = add.dataset.cont.split("|"); return linkInto(it, l, g || null); } if (rl && TD.listById(T(), rl.dataset.sel)) { e.preventDefault(); return linkInto(it, rl.dataset.sel, null); }
      if (row) { e.preventDefault(); const tgt = T().items.find((x) => x.id === row.dataset.id); if (tgt) { const r = row.getBoundingClientRect(); return linkInto(it, tgt.list, tgt.group, e.clientY < r.top + r.height / 2 ? TD.orderBefore(T(), tgt.list, tgt.group || null, tgt.id) : TD.orderAfter(T(), tgt.list, tgt.group || null, tgt.id)); } }
    }
    if (row && row.dataset.id !== id) { e.preventDefault(); const tgt = T().items.find((x) => x.id === row.dataset.id); if (!tgt) return; const r = row.getBoundingClientRect(); const pr = TD.isTask(tgt) ? tgt.prio || 0 : null; if (e.clientY < r.top + r.height / 2) moveTo([id], tgt.list, tgt.group, tgt.id, null, pr); else moveTo([id], tgt.list, tgt.group, null, tgt.id, pr); }
    else if (gh) { e.preventDefault(); moveTo([id], sel, gh.dataset.gh); } else if (add) { e.preventDefault(); const [l, g] = add.dataset.cont.split("|"); moveTo([id], l, g || null); }
    else if (rl && (rl.dataset.sel === "inbox" || TD.listById(T(), rl.dataset.sel))) { e.preventDefault(); moveTo([id], rl.dataset.sel, null); cx.toast("Moved"); }
  });

  // ------------------------------------------------------------------ data
  let ptSig = null; // the list is only drawn again when it really changed (it is asked for every few seconds)
  async function loadPageTasks() { let r; try { r = await api.pageTasks(); } catch (e) { r = []; } const sig = JSON.stringify(r); if (dead || sig === ptSig) return; ptSig = sig; pageTasks = r; render(); }
  const off = cx.on((w) => { if (w === "todos" || w === "pages") { if (!dead) requestAnimationFrame(render); } });
  cx.refreshTodos().then(() => { render(); loadPageTasks(); });
  render();
  const poll = setInterval(() => { if (!document.hidden && !editing) { cx.refreshTodos(); if (sel === "pages") loadPageTasks(); } }, 4000);
  cx.revealTodo = revealItem; if (cx.pendingReveal) { const id = cx.pendingReveal; cx.pendingReveal = null; setTimeout(() => revealItem(id), 80); }
  return () => { dead = true; off(); clearInterval(poll); if (cx.revealTodo === revealItem) cx.revealTodo = null; };
}

// ---------------------------------------------------------------------------------------------------------------- the panel on a page
/** Open to-dos that link this page (and a way to add one). Returns a teardown. */
export function renderPageTodos(box, pageId) {
  let dead = false;
  const draw = () => {
    if (dead) return; const items = TD.itemsLinking(cx.todos, pageId); const t = cx.todos;
    box.innerHTML = items.length ? `<div class="cx-pgtd"><div class="cx-pgtd-head"><b>☑️ To-do for this ${(cx.target(pageId) || {}).isType ? "type" : "page"}</b><span class="cx-dim">${items.length} open</span><button type="button" class="cx-btn cx-btn-ghost" data-add>＋ Add</button></div>${items.map((i) => { const l = TD.listById(t, i.list); return `<div class="cx-pgtd-row" data-id="${esc(i.id)}"><button type="button" class="cx-td-chk${i.type === "decision" ? " is-dec" : ""}" data-chk>${i.type === "decision" ? "?" : ""}</button><span class="cx-pgtd-text">${textHtml(i.text.replace(new RegExp("⟦" + pageId + "⟧", "g"), "⟦" + pageId + "⟧"))}</span><span class="cx-td-lchip" data-list="${esc(i.list)}" style="--k:${colorVar(l ? l.color : "gray")}">${esc(l ? l.icon + " " + l.name : "📥 Inbox")}</span></div>`; }).join("")}</div>` : "";
    box.querySelectorAll("[data-chk]").forEach((b) => (b.onclick = () => { const id = b.closest("[data-id]").dataset.id; cx.todoOps([{ op: "put", coll: "items", value: { id, done: true } }]); }));
    box.querySelectorAll("[data-list]").forEach((b) => (b.onclick = () => { lsSet("cx.todo.sel", b.dataset.list); cx.openPage("todo:" + b.dataset.list); }));
    box.querySelectorAll(".cx-td-link").forEach((a) => (a.onclick = (e) => { e.preventDefault(); if (cx.target(a.dataset.page) && a.dataset.page !== pageId) cx.openPage(a.dataset.page); }));
    const add = box.querySelector("[data-add]"); if (add) add.onclick = () => addTodoForPage(pageId);
  };
  const off = cx.on((w) => { if (w === "todos" || w === "pages") draw(); }); draw(); cx.refreshTodos();
  return () => { dead = true; off(); };
}
/** A new to-do (in the Inbox) that links the page; asks for the text. */
export async function addTodoForPage(pageId) {
  const text = await askText("New to-do for this " + ((cx.target(pageId) || {}).isType ? "type" : "page"), "What needs doing?"); if (!text) return null;
  const id = TD.newId("i"); await cx.todoOps([{ op: "put", coll: "items", value: { id, list: TD.INBOX, text: text.trim() + " ⟦" + pageId + "⟧", type: /\?$/.test(text.trim()) ? "decision" : "task" } }]); cx.toast("To-do added to the Inbox"); return id;
}
