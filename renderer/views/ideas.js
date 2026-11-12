/**
 * Ideas: the Inbox page (all ideas, grouped by where they live) and the side panel next to a page (that page's open ideas + the Inbox).
 * An idea is a small rich-text note (the same editor as a page, in compact form): global (Inbox) or attached to a page.
 * Each has Done, Copy (formatted), Insert (panel) and a menu: move / make a page / delete.
 */
import { cx, api, esc, IDEA_KINDS, askText } from "../cx.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";
import { labelOf } from "../shortcuts.js";
import { docText } from "../../src/docText.js";
import { RowEditors, mountMiniEditor, ideaDoc, docIsEmpty, plainText, copyIdea } from "./idea-editor.js";

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) { const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (_) { /* nothing more to try */ } ta.remove(); }
  cx.toast("Copied");
}

const when = (iso) => { const d = new Date(iso); if (isNaN(d)) return ""; const now = new Date(); const same = d.toDateString() === now.toDateString(); return same ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
const pageChip = (id) => { const p = cx.pages.get(id); return p ? `<a class="cx-rel" href="#" data-open="${p.id}">${esc(p.icon || "")} ${esc(p.title || "Untitled")}</a>` : `<span class="cx-dim">(deleted page)</span>`; };

/** "↗ Page" tag: jumps back to where the idea was captured (the selected text, when there was one). Hidden when it would only repeat the page the idea is attached to. */
function sourceChip(i) {
  const s = i.source; const p = s && cx.pages.get(s.pageId); if (!p || (!s.quote && s.pageId === i.pageId)) return "";
  return ` · <a class="cx-src" href="#" data-src="${esc(i.id)}" title="${s.quote ? `Jump to “${esc(s.quote.slice(0, 80))}”` : "Open where you captured this"}">↗ ${esc(p.title || "Untitled")}</a>`;
}

function ideaHtml(i, { insert = false, showPage = false } = {}) {
  return `<div class="cx-idea${i.done ? " is-done" : ""}" data-id="${i.id}"><button type="button" class="cx-idea-check" data-a="check" title="${i.done ? "Mark as open again" : "Mark complete"}">${i.done ? "☑" : "☐"}</button><div class="cx-idea-main"><div class="cx-idea-ed" data-id="${i.id}"></div><div class="cx-idea-meta">${i.kind && i.kind !== "idea" ? `<span class="cx-tag cx-tag-${i.kind === "session" ? "orange" : "purple"}">${IDEA_KINDS[i.kind].icon} ${esc(IDEA_KINDS[i.kind].short)}</span> ` : ""}${i.group ? `<a class="cx-grp" href="#" data-grp="${esc(i.group)}" title="Show only this group">#${esc(i.group)}</a> ` : ""}${esc(when(i.createdAt))}${sourceChip(i)}${showPage && i.pageId ? " · " + pageChip(i.pageId) : ""}</div></div><div class="cx-idea-actions"><button type="button" class="cx-idea-btn" data-a="copy" title="Copy the idea (with formatting)">Copy</button>${insert ? `<button type="button" class="cx-idea-btn" data-a="insert" title="Insert into the page at the cursor">Insert</button>` : ""}<button type="button" class="cx-idea-btn" data-a="more" title="More">⋯</button></div></div>`;
}

/** Ask for a group: free text plus the groups already in use as chips. Resolves the name ("" = no group) or null when cancelled. */
export function askGroup(current = "") {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; const groups = cx.ideaGroups();
    wrap.innerHTML = `<form class="cx-modal"><div class="cx-modal-title">Group</div><div class="cx-dim cx-confirm-body">Groups collect ideas that belong together – “encounter”, “shop”, “session 12”. Leave empty for no group.</div><input class="cx-input" type="text" placeholder="e.g. encounter" maxlength="60"><div class="cx-grp-chips">${groups.map((g) => `<button type="button" class="cx-chip" data-g="${esc(g)}">#${esc(g)}</button>`).join("")}</div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">OK</button></div></form>`;
    const input = wrap.querySelector("input"); input.value = current || ""; const done = (v) => { wrap.remove(); resolve(v); };
    wrap.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => { input.value = b.dataset.g; input.focus(); }));
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    wrap.querySelector("form").onsubmit = (e) => { e.preventDefault(); done(input.value.trim()); }; wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); input.focus(); input.select();
  });
}

/** Turn an idea into a page: first line = title, the rest of the rich text = the page. The idea is marked complete. */
async function makePage(i, doc) {
  const blocks = (doc.content || []).slice(); const first = blocks[0]; let title = "";
  if (first && (first.type === "paragraph" || first.type === "heading") && docText(first).trim()) { title = docText(first).trim(); blocks.shift(); if (title.length > 120) { blocks.unshift(first); title = title.slice(0, 120); } }
  else title = plainText(doc).split("\n")[0] || "";
  const pg = { id: crypto.randomUUID(), title: title.slice(0, 120) || "Untitled", kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now(), doc: { type: "doc", content: blocks.length ? blocks : [{ type: "paragraph" }] } };
  cx.upsertMeta(await api.createPage(pg)); await cx.updateIdea(i.id, { done: true }); cx.openPage(pg.id);
}

/** Click handling for idea rows inside `root` (event delegation, survives redraws). hooks: { rows, insert(doc) } */
function wireIdeas(root, hooks = {}) {
  root.addEventListener("click", async (e) => {
    const row = e.target.closest(".cx-idea"); const link = e.target.closest("[data-open]");
    const src = e.target.closest("[data-src]"); const grp = e.target.closest("[data-grp]");
    if (grp && root.contains(grp)) { e.preventDefault(); if (hooks.group) hooks.group(grp.dataset.grp); return; }
    if (src && root.contains(src)) { e.preventDefault(); const i = cx.ideas.find((x) => x.id === src.dataset.src); if (i && i.source) { if (hooks.rows) await hooks.rows.flushOne(i.id); cx.openAt(i.source.pageId, i.source.quote, { newTab: e.ctrlKey || e.metaKey }); } return; }
    if (link && root.contains(link)) { e.preventDefault(); cx.openPage(link.dataset.open, { newTab: e.ctrlKey || e.metaKey }); return; }
    if (!row || !root.contains(row)) return; const i = cx.ideas.find((x) => x.id === row.dataset.id); if (!i) return;
    const btn = e.target.closest("[data-a]"); if (!btn) return; const a = btn.dataset.a;
    const liveDoc = () => (hooks.rows && hooks.rows.docOf(i.id)) || ideaDoc(i);
    if (a === "check") { if (hooks.rows) await hooks.rows.flushOne(i.id); cx.updateIdea(i.id, { done: !i.done }); }
    else if (a === "copy") copyIdea({ ...i, doc: liveDoc() });
    else if (a === "insert") { hooks.insert && hooks.insert(liveDoc()); }
    else if (a === "more") {
      const r = btn.getBoundingClientRect();
      popMenu(r.left, r.bottom + 4, [
        ...(i.pageId ? [{ label: "Move to the Inbox", fn: () => cx.updateIdea(i.id, { pageId: null }) }] : []),
        { label: i.pageId ? "Attach to another page…" : "Attach to a page…", fn: async () => { const id = await pickPage({ title: "Attach this idea to a page" }); if (id) cx.updateIdea(i.id, { pageId: id }); } },
        ...Object.entries(IDEA_KINDS).filter(([k]) => k !== (i.kind || "idea")).map(([k, v]) => ({ label: `Mark as “${v.label}”`, fn: () => cx.updateIdea(i.id, { kind: k }) })),
        { label: i.group ? `Group: #${i.group} – change…` : "Add to a group…", fn: async () => { const g = await askGroup(i.group || ""); if (g !== null) cx.updateIdea(i.id, { group: g }); } },
        ...(i.group ? [{ label: "Remove from the group", fn: () => cx.updateIdea(i.id, { group: "" }) }] : []),
        { label: "Make it a page", fn: () => makePage(i, liveDoc()) },
        { label: "Delete", fn: () => cx.removeIdea(i.id) },
      ]);
    }
  });
}

/**
 * The "add an idea" box at the top of the Inbox / panel: a rich-text field, Ctrl+Enter or the button adds it.
 * Lives outside the redrawn list, so what you are typing is never lost. Returns { setLabel, focus, destroy }.
 */
function mountAdd(host, { getPageId, label, getKind = () => "idea", getGroup = null }) {
  host.innerHTML = `<div class="cx-idea-addwrap"><div class="cx-idea-addbox"></div><div class="cx-idea-addbar"><span class="cx-dim cx-idea-addlabel"></span><span class="cx-spacer"></span><input class="cx-input cx-idea-grpin" placeholder="# group" maxlength="60" list="cx-idea-groups" title="Optional group, e.g. encounter"><datalist id="cx-idea-groups"></datalist><span class="cx-dim cx-idea-addhint">Ctrl+Enter</span><button type="button" class="cx-btn cx-btn-primary" data-add>Add</button></div></div>`;
  const lab = host.querySelector(".cx-idea-addlabel"), gin = host.querySelector(".cx-idea-grpin"), dl = host.querySelector("datalist");
  const setLabel = () => { lab.textContent = label(); dl.innerHTML = cx.ideaGroups().map((g) => `<option value="${esc(g)}">`).join(""); const g = getGroup && getGroup(); if (gin.dataset.auto !== "off" && document.activeElement !== gin) gin.value = g || ""; };
  gin.oninput = () => { gin.dataset.auto = "off"; };
  const submit = async () => { const d = m.doc(); if (docIsEmpty(d)) return; m.clear(); await cx.addIdea(d, getPageId(), getKind(), null, gin.value.trim()); m.focus(); };
  const m = mountMiniEditor(host.querySelector(".cx-idea-addbox"), { placeholder: "Add an idea…  (type / for blocks, @ to link a page)", onKey: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); return true; } return false; } });
  host.querySelector("[data-add]").onclick = submit; setLabel();
  return { setLabel, focus: () => m.focus(), destroy: () => m.destroy() };
}

// ---------------------------------------------------------------- the Inbox page
export function renderIdeasView(box) {
  let scope = "all", kindF = "all", showDone = false, q = ""; let view = "place", groupF = "all"; try { view = localStorage.getItem("cx.ideas.view") === "group" ? "group" : "place"; } catch { /* private window */ } const rows = new RowEditors(); let stale = false;
  const host = document.createElement("div"); host.className = "cx-home cx-ideas"; box.appendChild(host);
  host.innerHTML = `<h1>💡 Ideas</h1><div class="cx-home-sub"></div><div class="cx-idea-addhost"></div>
    <div class="cx-idea-tools"><button type="button" class="cx-chip" data-scope="all">Everything</button><button type="button" class="cx-chip" data-scope="inbox">Inbox</button><button type="button" class="cx-chip" data-scope="pages">On pages</button><span class="cx-idea-sep"></span>${["all", ...Object.keys(IDEA_KINDS)].map((k) => `<button type="button" class="cx-chip" data-kind="${k}">${k === "all" ? "All kinds" : IDEA_KINDS[k].icon + " " + esc(IDEA_KINDS[k].short)}</button>`).join("")}<span class="cx-spacer"></span><input class="cx-input cx-idea-filter" placeholder="Filter…" /></div>
    <div class="cx-idea-tools cx-idea-gtools"></div>
    <div class="cx-idea-list"></div><div class="cx-idea-donebox"></div>`;
  const add = mountAdd(host.querySelector(".cx-idea-addhost"), { getPageId: () => null, label: () => (kindF === "all" || kindF === "idea" ? "→ Inbox" : `→ Inbox · ${IDEA_KINDS[kindF].label}`), getKind: () => (kindF === "all" ? "idea" : kindF), getGroup: () => (groupF !== "all" && groupF !== "__none__" ? groupF : "") });
  const gEl = host.querySelector(".cx-idea-gtools"); const listEl = host.querySelector(".cx-idea-list"), doneEl = host.querySelector(".cx-idea-donebox"), fi = host.querySelector(".cx-idea-filter");
  const draw = () => {
    stale = false;
    const groups = cx.ideaGroups(); if (groupF !== "all" && groupF !== "__none__" && !groups.some((g) => g.toLowerCase() === groupF.toLowerCase())) groupF = "all"; // the group is gone (renamed / emptied)
    const byKind = (i) => (kindF === "all" || (i.kind || "idea") === kindF) && (groupF === "all" || (groupF === "__none__" ? !i.group : (i.group || "").toLowerCase() === groupF.toLowerCase()));
    const open = cx.ideas.filter((i) => !i.done && byKind(i)), done = cx.ideas.filter((i) => i.done && byKind(i));
    const f = q.trim().toLowerCase(); const match = (i) => !f || i.text.toLowerCase().includes(f) || (i.pageId && ((cx.pages.get(i.pageId) || {}).title || "").toLowerCase().includes(f));
    const inbox = open.filter((i) => !i.pageId && match(i)); const onPages = open.filter((i) => i.pageId && match(i));
    const byPage = new Map(); for (const i of onPages) { if (!byPage.has(i.pageId)) byPage.set(i.pageId, []); byPage.get(i.pageId).push(i); }
    const section = (title, list, opts) => (list.length ? `<div class="cx-idea-group"><div class="cx-idea-grouphead">${title}<span class="cx-side-n">${list.length}</span></div>${list.map((i) => ideaHtml(i, opts)).join("")}</div>` : "");
    let body = "";
    if (view === "group") { // alternative view: one block per group (plus the ungrouped ones), wherever the idea lives
      const shown = [...(scope === "pages" ? [] : inbox), ...(scope === "inbox" ? [] : onPages)]; const by = new Map();
      for (const i of shown) { const k = i.group ? i.group.toLowerCase() : ""; if (!by.has(k)) by.set(k, { name: i.group || "", list: [] }); by.get(k).list.push(i); }
      const order = [...by.values()].sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || a.name.localeCompare(b.name));
      body += order.map((g) => `<div class="cx-idea-group"><div class="cx-idea-grouphead">${g.name ? `<span class="cx-grp">#${esc(g.name)}</span>` : "No group"}<span class="cx-side-n">${g.list.length}</span>${g.name ? `<button type="button" class="cx-link" data-gren="${esc(g.name)}" title="Rename or merge this group">Rename</button><button type="button" class="cx-link" data-gdel="${esc(g.name)}" title="Remove the group, keep the ideas">Ungroup</button>` : ""}</div>${g.list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((i) => ideaHtml(i, { showPage: true })).join("")}</div>`).join("");
    } else {
      if (scope !== "pages") body += section("Inbox", inbox, {});
      if (scope !== "inbox") body += [...byPage.entries()].map(([pid, list]) => section(pageChip(pid), list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))), {})).join("");
    }
    if (!body) body = `<div class="cx-empty">${open.length ? "Nothing matches." : `No open ideas. Press <kbd>${esc(labelOf("quickIdea"))}</kbd> anywhere to capture one.`}</div>`;
    const doneList = done.filter(match).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
    host.querySelector(".cx-home-sub").innerHTML = `${open.length} open · <kbd>${esc(labelOf("quickIdea"))}</kbd> captures an idea from anywhere (again = this page)`;
    host.querySelectorAll("[data-scope]").forEach((b) => b.classList.toggle("is-on", b.dataset.scope === scope));
    host.querySelectorAll("[data-kind]").forEach((b) => b.classList.toggle("is-on", b.dataset.kind === kindF)); add.setLabel();
    listEl.innerHTML = body;
    gEl.innerHTML = `<span class="cx-dim">Group</span><button type="button" class="cx-chip${view === "group" ? " is-on" : ""}" data-view="${view === "group" ? "place" : "group"}" title="Show the ideas grouped by group instead of by place">${view === "group" ? "▦ Grouped" : "▦ Group by…"}</button>${groups.length ? `<span class="cx-idea-sep"></span><button type="button" class="cx-chip${groupF === "all" ? " is-on" : ""}" data-gf="all">All</button>${groups.map((g) => `<button type="button" class="cx-chip${groupF.toLowerCase() === g.toLowerCase() ? " is-on" : ""}" data-gf="${esc(g)}">#${esc(g)}</button>`).join("")}<button type="button" class="cx-chip${groupF === "__none__" ? " is-on" : ""}" data-gf="__none__">No group</button>` : `<span class="cx-dim"> – give an idea a group (⋯ menu, or the # field when adding) to collect e.g. all “encounter” ideas</span>`}`;
    gEl.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { view = b.dataset.view; try { localStorage.setItem("cx.ideas.view", view); } catch { /* ignore */ } draw(); }));
    gEl.querySelectorAll("[data-gf]").forEach((b) => (b.onclick = () => { groupF = b.dataset.gf; draw(); }));
    listEl.querySelectorAll("[data-gren]").forEach((b) => (b.onclick = async () => { const to = await askText("Rename group “" + b.dataset.gren + "”", "New name (an existing name merges the groups)", b.dataset.gren); if (to && to !== b.dataset.gren) await cx.renameGroup(b.dataset.gren, to); }));
    listEl.querySelectorAll("[data-gdel]").forEach((b) => (b.onclick = async () => { await cx.renameGroup(b.dataset.gdel, ""); }));
    doneEl.innerHTML = done.length ? `<div class="cx-idea-grouphead cx-idea-donehead" data-toggle-done>${showDone ? "▾" : "▸"} Completed<span class="cx-side-n">${done.length}</span>${showDone ? `<button type="button" class="cx-link" data-clear>Delete all completed</button>` : ""}</div>${showDone ? `<div class="cx-idea-list">${doneList.map((i) => ideaHtml(i, { showPage: true })).join("")}</div>` : ""}` : "";
    const td = doneEl.querySelector("[data-toggle-done]"); if (td) td.onclick = (e) => { if (e.target.closest("[data-clear]")) return; showDone = !showDone; draw(); };
    const cl = doneEl.querySelector("[data-clear]"); if (cl) cl.onclick = async () => { for (const i of cx.ideas.filter((x) => x.done)) await cx.removeIdea(i.id); };
    rows.mount(host);
  };
  host.querySelectorAll("[data-scope]").forEach((b) => (b.onclick = () => { scope = b.dataset.scope; draw(); }));
  host.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { kindF = b.dataset.kind; draw(); }));
  fi.oninput = () => { q = fi.value; draw(); };
  wireIdeas(host, { rows, group: (g) => { groupF = g; draw(); } }); draw();
  // never redraw under the cursor: while an idea is being edited, remember that the list changed and catch up afterwards
  host.addEventListener("focusout", () => setTimeout(() => { if (stale && !rows.hasFocus()) draw(); }, 50));
  const off = cx.on((w) => { if (w !== "ideas") return; if (rows.hasFocus()) stale = true; else draw(); });
  return () => { off(); rows.flushAll(); rows.destroy(); add.destroy(); };
}

// ---------------------------------------------------------------- side panel next to a page
let panelTab = null;
/**
 * @param getTarget () => { id, title } | null   the page the panel belongs to
 * @param insert    (doc) => void                  inserts the idea's rich text into the open page (null = no Insert button)
 */
export function renderIdeasPanel(box, { getTarget, insert, onClose }) {
  let showDone = false; const rows = new RowEditors(); let stale = false;
  box.innerHTML = `<div class="cx-peek-bar"><b>💡 Ideas</b><span class="cx-spacer"></span><button type="button" class="cx-link" data-inbox title="Open the full Inbox">Open Inbox ↗</button><button type="button" class="cx-iconbtn" data-close title="Close (Esc)">×</button></div><div class="cx-ideas-panel"><div class="cx-idea-tools"></div><div class="cx-idea-addhost"></div><div class="cx-idea-list"></div><div class="cx-idea-donebox"></div></div>`;
  const body = box.querySelector(".cx-ideas-panel"), toolsEl = body.querySelector(".cx-idea-tools"), listEl = body.querySelector(".cx-idea-list"), doneEl = body.querySelector(".cx-idea-donebox");
  box.querySelector("[data-close]").onclick = () => onClose && onClose();
  box.querySelector("[data-inbox]").onclick = () => cx.openPage("ideas");
  const tabNow = () => (!getTarget() ? "inbox" : panelTab || "page");
  const add = mountAdd(body.querySelector(".cx-idea-addhost"), { getPageId: () => (tabNow() === "page" && getTarget() ? getTarget().id : null), label: () => (tabNow() === "page" ? "→ This page" : "→ Inbox") });
  const draw = () => {
    stale = false;
    const t = getTarget(); const tab = tabNow();
    const pageOpen = t ? cx.ideasOf(t.id) : [], inboxOpen = cx.ideasOf(null);
    const list = tab === "page" ? pageOpen : inboxOpen; const done = tab === "page" ? (t ? cx.ideasOf(t.id, { done: true }) : []) : cx.ideasOf(null, { done: true });
    toolsEl.innerHTML = `${t ? `<button type="button" class="cx-chip${tab === "page" ? " is-on" : ""}" data-tab="page">This page <b>${pageOpen.length}</b></button>` : ""}<button type="button" class="cx-chip${tab === "inbox" ? " is-on" : ""}" data-tab="inbox">Inbox <b>${inboxOpen.length}</b></button>`;
    listEl.innerHTML = list.map((i) => ideaHtml(i, { insert: !!insert })).join("") || `<div class="cx-dim cx-idea-none">${tab === "page" ? "No open ideas for this page." : "The Inbox is empty."}</div>`;
    doneEl.innerHTML = done.length ? `<div class="cx-idea-grouphead cx-idea-donehead" data-toggle-done>${showDone ? "▾" : "▸"} Completed<span class="cx-side-n">${done.length}</span></div>${showDone ? `<div class="cx-idea-list">${done.map((i) => ideaHtml(i, {})).join("")}</div>` : ""}` : "";
    add.setLabel();
    toolsEl.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { panelTab = b.dataset.tab; draw(); }));
    const td = doneEl.querySelector("[data-toggle-done]"); if (td) td.onclick = () => { showDone = !showDone; draw(); };
    rows.mount(body);
  };
  wireIdeas(body, { rows, insert });
  draw();
  body.addEventListener("focusout", () => setTimeout(() => { if (stale && !rows.hasFocus()) draw(); }, 50));
  const off = cx.on((w) => { if (w !== "ideas") return; if (rows.hasFocus()) stale = true; else draw(); });
  return { redraw: draw, destroy: () => { off(); rows.flushAll(); rows.destroy(); add.destroy(); }, focusAdd: () => add.focus() };
}
