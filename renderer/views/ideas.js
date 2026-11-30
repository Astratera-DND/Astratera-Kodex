/**
 * Ideas: the Inbox page (all ideas, grouped by where they live) and the side panel next to a page (that page's open ideas + the Inbox).
 * An idea is a small rich-text note (the same editor as a page, in compact form): global (Inbox) or attached to a page.
 * Each has Done, Copy (formatted), Insert (panel) and a menu: move / make a page / delete.
 */
import { cx, api, esc, IDEA_KINDS, TYPES, askText, pageIconHtml } from "../cx.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";
import { pickPlace } from "./todoDialogs.js";
import { labelOf } from "../shortcuts.js";
import { docText } from "../../src/docText.js";
import { RowEditors, mountMiniEditor, ideaDoc, docIsEmpty, plainText, copyIdea } from "./idea-editor.js";
import { attachTagInput } from "./tagInput.js";
import * as IT from "../../src/ideaTags.js";
import * as SG from "../../src/ideaSuggest.js";
import * as TD from "../../src/todos.js";
import { fromDoc, withMention } from "./todoRich.js";

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) { const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (_) { /* nothing more to try */ } ta.remove(); }
  cx.toast("Copied");
}

const when = (iso) => { const d = new Date(iso); if (isNaN(d)) return ""; const now = new Date(); const same = d.toDateString() === now.toDateString(); return same ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
const pageChip = (id) => { const p = cx.target(id); return p ? `<a class="cx-rel" href="#" data-open="${p.id}">${pageIconHtml(p)} ${esc(p.title || "Untitled")}${p.isType ? ` <span class="cx-dim">(type)</span>` : ""}</a>` : `<span class="cx-dim">(deleted page)</span>`; };

/** "↗ Page" tag: jumps back to where the idea was captured (the selected text, when there was one). Hidden when it would only repeat the page the idea is attached to. */
function sourceChip(i) {
  const s = i.source; const p = s && cx.pages.get(s.pageId); if (!p || (!s.quote && s.pageId === i.pageId)) return "";
  return ` · <a class="cx-src" href="#" data-src="${esc(i.id)}" title="${s.quote ? `Jump to “${esc(s.quote.slice(0, 80))}”` : "Open where you captured this"}">↗ ${esc(p.title || "Untitled")}</a>`;
}

/** The session an idea written now belongs to (today's / the next one), as a tag text; "" when no sessions are planned. */
const sessionNow = () => SG.sessionTag(cx.todos && cx.todos.sessions, TD.todayStr());
/** Pages the idea is probably about: for every tag that stands for a page type (Monster, NPC…), the pages of that type named in the text. */
function linkCandidates(text, tags) {
  const out = [], seen = new Set(), all = [...cx.pages.values()];
  for (const t of tags) { const ty = SG.typeOfTag(t, TYPES); if (!ty) continue; for (const p of SG.matchPages(all, text, ty)) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); } }
  return out;
}
/** Offer to attach an idea to the page(s) its new tag points at (one page: a single choice; several: the options). */
function offerLink(i, text, newTags, x, y) {
  if (i.pageId) return; const c = linkCandidates(text, newTags); if (!c.length) return;
  popMenu(x, y, [{ head: c.length > 1 ? "Which page is this idea about?" : "Is this idea about this page?" }, ...c.map((p) => ({ label: `Attach to “${p.title || "Untitled"}”`, fn: () => cx.updateIdea(i.id, { pageId: p.id }) })), { label: "No, leave it in the Inbox", fn: () => {} }]);
}
/** Idea -> to-do: the idea's text (and a link to its page) becomes a to-do; the idea is marked complete. `place` = { list, group } or null for the to-do Inbox. */
async function ideaToTodo(i, doc, place = null) {
  let d = doc; if (i.pageId && cx.target(i.pageId)) d = withMention({ doc: d }, i.pageId);
  const r = fromDoc(d, "task"); if (!r.text && !r.doc) { cx.toast("There is nothing to turn into a to-do"); return; }
  const at = place || { list: TD.INBOX, group: null };
  cx.todoOps([{ op: "put", coll: "items", value: { id: TD.newId("i"), list: at.list, group: at.group || null, text: r.text, doc: r.doc, type: r.type, prio: 0, level: 0 } }]);
  await cx.updateIdea(i.id, { done: true }); cx.toast("To-do added → " + (place ? place.path.join(" › ") : "Inbox"));
}

/** A coloured tag: clicking it shows only that tag, right-click / long press opens its menu (colour, rename, remove). */
const tagChip = (t) => `<a class="cx-grp" href="#" data-grp="${esc(t)}" data-c="${cx.ideaTagColor(t)}" title="Show only this tag · right-click: colour, rename">#${esc(t)}</a>`;

function ideaHtml(i, { insert = false, showPage = false } = {}) {
  return `<div class="cx-idea${i.done ? " is-done" : ""}" data-id="${i.id}"><button type="button" class="cx-idea-check" data-a="check" title="${i.done ? "Mark as open again" : "Mark complete"}">${i.done ? "☑" : "☐"}</button><div class="cx-idea-main"><div class="cx-idea-ed" data-id="${i.id}"></div><div class="cx-idea-meta">${i.kind && i.kind !== "idea" ? `<span class="cx-tag cx-tag-${i.kind === "session" ? "orange" : "purple"}">${IDEA_KINDS[i.kind].icon} ${esc(IDEA_KINDS[i.kind].short)}</span> ` : ""}${IT.tagsOf(i).map((t) => tagChip(t) + " ").join("")}${esc(when(i.createdAt))}${sourceChip(i)}${showPage && i.pageId ? " · " + pageChip(i.pageId) : ""}</div></div><div class="cx-idea-actions"><button type="button" class="cx-idea-btn" data-a="copy" title="Copy the idea (with formatting)">Copy</button>${i.done ? "" : `<button type="button" class="cx-idea-btn" data-a="todo" title="Turn this idea into a to-do (the idea is then marked complete)">To-do</button>`}${insert ? `<button type="button" class="cx-idea-btn" data-a="insert" title="Insert into the page at the cursor">Insert</button>` : ""}<button type="button" class="cx-idea-btn" data-a="more" title="More">⋯</button></div></div>`;
}

/** Ask for the tags of an idea: free text separated by commas plus the tags already in use as chips (click = add / remove). Resolves the text ("" = no tags) or null when cancelled. */
export function askGroup(current = "") {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; const groups = cx.ideaGroups();
    wrap.innerHTML = `<form class="cx-modal"><div class="cx-modal-title">Tags</div><div class="cx-dim cx-confirm-body">Tags collect ideas that belong together – “encounter”, “shop”, “session 12”. Separate several with commas. Leave empty for no tags.</div><div class="cx-tagfield"><input class="cx-input" type="text" placeholder="e.g. encounter, lore" maxlength="200"></div><div class="cx-grp-chips"></div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">OK</button></div></form>`;
    const input = wrap.querySelector("input"); input.value = current || ""; const chips = wrap.querySelector(".cx-grp-chips"); const tf = attachTagInput(input, { onChange: () => paint() });
    const done = (v) => { tf.destroy(); wrap.remove(); resolve(v); };
    const paint = () => { const on = new Set(IT.split(input.value).map((t) => t.toLowerCase())); chips.innerHTML = groups.map((g) => `<button type="button" class="cx-chip cx-grp-chip${on.has(g.toLowerCase()) ? " is-on" : ""}" data-g="${esc(g)}" data-c="${cx.ideaTagColor(g)}">#${esc(g)}</button>`).join(""); };
    chips.addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (!b) return; const cur = IT.split(input.value); const k = cur.findIndex((t) => t.toLowerCase() === b.dataset.g.toLowerCase()); if (k >= 0) cur.splice(k, 1); else cur.push(b.dataset.g); input.value = cur.join(", "); paint(); input.focus(); });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    wrap.querySelector("form").onsubmit = (e) => { e.preventDefault(); done(IT.line(IT.split(input.value))); }; wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    paint(); document.body.appendChild(wrap); input.focus(); input.select();
  });
}

/** The menu of a tag (right-click on a tag chip): colour, rename / merge, remove from all ideas. */
export function tagMenu(x, y, name, { show = null } = {}) {
  const cur = cx.ideaTagColor(name); const custom = (cx.settings.ideaGroupColors || {})[name.toLowerCase()];
  popMenu(x, y, [
    ...(show ? [{ label: `Show only #${name}`, fn: () => show(name) }] : []),
    { head: "Colour" },
    ...IT.COLORS.map((c) => ({ label: (c === cur ? "● " : "○ ") + c[0].toUpperCase() + c.slice(1), fn: () => cx.setIdeaTagColor(name, c) })),
    ...(custom ? [{ label: "Back to the automatic colour", fn: () => cx.setIdeaTagColor(name, "") }] : []),
    { head: "Tag" },
    { label: "Rename or merge…", fn: async () => { const to = await askText("Rename tag “" + name + "”", "New name (an existing name merges the tags)", name); if (to && to !== name) await cx.renameGroup(name, to); } },
    { label: "Remove from all ideas", fn: async () => { await cx.renameGroup(name, ""); } },
  ]);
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
  root.addEventListener("contextmenu", (e) => { const g = e.target.closest("a.cx-grp[data-grp]"); if (g && root.contains(g)) { e.preventDefault(); tagMenu(e.clientX, e.clientY, g.dataset.grp, { show: hooks.group || null }); } });
  root.addEventListener("click", async (e) => {
    const row = e.target.closest(".cx-idea"); const link = e.target.closest("[data-open]:not(.cx-toggle)");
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
    else if (a === "todo") {
      const r = btn.getBoundingClientRect();
      popMenu(r.left, r.bottom + 4, [{ head: "Make it a to-do" }, { label: "In the to-do Inbox", fn: () => ideaToTodo(i, liveDoc()) }, { label: "In a list or group…", fn: async () => { const d = await pickPlace({ title: "Which list should the to-do go to?" }); if (d) ideaToTodo(i, liveDoc(), d); } }]);
    }
    else if (a === "more") {
      const r = btn.getBoundingClientRect();
      popMenu(r.left, r.bottom + 4, [
        ...(i.pageId ? [{ label: "Move to the Inbox", fn: () => cx.updateIdea(i.id, { pageId: null }) }] : []),
        { label: i.pageId ? "Attach to another page or type…" : "Attach to a page or type…", fn: async () => { const id = await pickPage({ title: "Attach this idea to a page or type", types: true }); if (id) cx.updateIdea(i.id, { pageId: id }); } },
        i.kind === "later" ? { label: "Bring back from Later", fn: () => cx.updateIdea(i.id, { kind: "idea" }) } : { label: "Park for later – out of the way", fn: () => cx.updateIdea(i.id, { kind: "later" }) },
        ...Object.entries(IDEA_KINDS).filter(([k]) => k !== "later" && k !== (i.kind || "idea")).map(([k, v]) => ({ label: `Mark as “${v.label}”`, fn: () => cx.updateIdea(i.id, { kind: k }) })),
        { label: IT.tagsOf(i).length ? "Tags: " + IT.tagsOf(i).map((t) => "#" + t).join(" ") + " – change…" : "Add tags…", fn: async () => {
          const g = await askGroup(IT.line(IT.tagsOf(i))); if (g === null) return; const had = new Set(IT.tagsOf(i).map((t) => t.toLowerCase()));
          await cx.updateIdea(i.id, { group: g }); offerLink(i, plainText(liveDoc()), IT.split(g).filter((t) => !had.has(t.toLowerCase())), r.left, r.bottom + 4); } },
        ...(IT.tagsOf(i).length ? [{ label: "Remove all tags", fn: () => cx.updateIdea(i.id, { group: "" }) }] : []),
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
function mountAdd(host, { getPageId, label, getKind = () => "idea", getGroup = null, pageChoice = null }) {
  host.innerHTML = `<div class="cx-idea-addwrap"><div class="cx-idea-addbox"></div><div class="cx-idea-addbar">${pageChoice ? `<button type="button" class="cx-chip cx-idea-target" title="Where does this idea go? The Inbox, or one of your pages"></button>` : `<span class="cx-dim cx-idea-addlabel"></span>`}<span class="cx-spacer"></span><span class="cx-tagfield"><input class="cx-input cx-idea-grpin" placeholder="# tags, separated by commas" maxlength="200" title="Optional tags, e.g. encounter, lore"></span><span class="cx-dim cx-idea-addhint">Ctrl+Enter</span><button type="button" class="cx-btn cx-btn-primary" data-add>Add</button></div><div class="cx-idea-sugg" hidden></div></div>`;
  const lab = host.querySelector(".cx-idea-addlabel"), tgt = host.querySelector(".cx-idea-target"), gin = host.querySelector(".cx-idea-grpin"); const sugg = host.querySelector(".cx-idea-sugg");
  /** Suggestions under the field: tags that fit (this session / the type of the page) and, when the tags name a page type, the pages the text mentions. */
  let tmr = null; const later = () => { clearTimeout(tmr); tmr = setTimeout(paintSugg, 150); };
  const paintSugg = () => {
    if (!m) return; const tags = IT.split(gin.value), have = new Set(tags.map((t) => t.toLowerCase())); const pid = getPageId(); const pg = pid && cx.target(pid);
    const ts = SG.tagSuggestions({ kind: getKind(), sessionTag: sessionNow(), pageType: pg ? pg.type : null, typeLabel: pg && TYPES[pg.type] ? TYPES[pg.type].label : "" }).filter((t) => !have.has(t.toLowerCase()));
    const cands = pageChoice && !pid ? linkCandidates(plainText(m.doc()), tags) : [];
    sugg.innerHTML = (ts.length ? `<span class="cx-dim">Suggested tag</span>${ts.map((t) => `<button type="button" class="cx-chip cx-grp-chip" data-sg-tag="${esc(t)}" data-c="${cx.ideaTagColor(t)}">+ #${esc(t)}</button>`).join("")}` : "") + (cands.length ? `<span class="cx-dim">${cands.length > 1 ? "Which page is it about?" : "Is it about this page?"}</span>${cands.map((p) => `<button type="button" class="cx-chip" data-sg-page="${esc(p.id)}" title="Put the idea on this page">${pageIconHtml(p)} ${esc(p.title || "Untitled")}</button>`).join("")}` : "");
    sugg.hidden = !sugg.innerHTML;
  };
  sugg.addEventListener("mousedown", (e) => {
    const t = e.target.closest("[data-sg-tag]"), g = e.target.closest("[data-sg-page]"); if (!t && !g) return; e.preventDefault();
    if (t) { gin.value = IT.line(IT.split(gin.value + "," + t.dataset.sgTag)); gin.dataset.auto = "off"; } else { pageChoice.set(g.dataset.sgPage); }
    setLabel(); m.focus();
  });
  const tf = attachTagInput(gin, { onChange: later });
  const setLabel = () => {
    if (tgt) { const pg = pageChoice.get() && cx.target(pageChoice.get()); if (pageChoice.get() && !pg) pageChoice.set(null); tgt.innerHTML = pg ? `→ ${pageIconHtml(pg)} ${esc(pg.title || "Untitled")} <span class="cx-dim">✕ back to the Inbox</span>` : esc(label()) + " <span class=\"cx-dim\">▾</span>"; tgt.classList.toggle("is-on", !!pg); }
    else lab.textContent = label();
    const g = getGroup && getGroup(); if (gin.dataset.auto !== "off" && document.activeElement !== gin) gin.value = g || "";
    paintSugg();
  };
  gin.addEventListener("input", () => { gin.dataset.auto = "off"; later(); });
  if (tgt) tgt.onclick = async (e) => {
    if (pageChoice.get() && e.target.closest(".cx-dim")) { pageChoice.set(null); setLabel(); m.focus(); return; }
    const id = await pickPage({ title: "Put the new idea on which page or type?", types: true }); if (id) { pageChoice.set(id); setLabel(); } m.focus();
  };
  const submit = async () => { const d = m.doc(); if (docIsEmpty(d)) return; m.clear(); await cx.addIdea(d, getPageId(), getKind(), null, gin.value.trim()); m.focus(); };
  let m = null; m = mountMiniEditor(host.querySelector(".cx-idea-addbox"), { placeholder: "Add an idea…  (type / for blocks, @ to link a page)", onUpdate: later, onKey: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); return true; } return false; } });
  host.querySelector("[data-add]").onclick = submit; setLabel();
  return { setLabel, focus: () => m.focus(), destroy: () => { clearTimeout(tmr); tf.destroy(); m.destroy(); } };
}

// ---------------------------------------------------------------- the Inbox page
export function renderIdeasView(box) {
  let scope = "all", kindF = "all", showDone = false, showLater = false, q = ""; let view = "place", groupF = "all", target = null; try { view = localStorage.getItem("cx.ideas.view") === "group" ? "group" : "place"; } catch { /* private window */ } const rows = new RowEditors(); let stale = false;
  const host = document.createElement("div"); host.className = "cx-home cx-ideas"; box.appendChild(host);
  host.innerHTML = `<h1>💡 Ideas</h1><div class="cx-home-sub"></div><div class="cx-idea-addhost"></div>
    <div class="cx-idea-tools cx-idea-slim"><button type="button" class="cx-chip" data-scope="all">Everything</button><button type="button" class="cx-chip" data-scope="inbox">Inbox</button><button type="button" class="cx-chip" data-scope="pages">On pages</button><span class="cx-idea-sep"></span>${Object.keys(IDEA_KINDS).map((k) => `<button type="button" class="cx-chip cx-chip-kind" data-kind="${k}" title="${esc(IDEA_KINDS[k].label)} (click again for all kinds)"></button>`).join("")}<span class="cx-spacer"></span><input class="cx-input cx-idea-filter" placeholder="Filter…" /></div>
    <div class="cx-idea-tools cx-idea-gtools"></div>
    <div class="cx-idea-list"></div><div class="cx-idea-laterbox"></div><div class="cx-idea-donebox"></div>`;
  const add = mountAdd(host.querySelector(".cx-idea-addhost"), { getPageId: () => target, pageChoice: { get: () => target, set: (v) => { target = v; } }, label: () => (kindF === "all" || kindF === "idea" ? "→ Inbox" : `→ Inbox · ${IDEA_KINDS[kindF].label}`), getKind: () => (kindF === "all" ? "idea" : kindF), getGroup: () => (groupF !== "all" && groupF !== "__none__" ? groupF : kindF === "session" ? sessionNow() : "") });
  const gEl = host.querySelector(".cx-idea-gtools"); const laterEl = host.querySelector(".cx-idea-laterbox"); const listEl = host.querySelector(".cx-idea-list"), doneEl = host.querySelector(".cx-idea-donebox"), fi = host.querySelector(".cx-idea-filter");
  const draw = () => {
    stale = false;
    const info = cx.ideaTagInfo(); if (groupF !== "all" && groupF !== "__none__" && !info.some((g) => g.name.toLowerCase() === groupF.toLowerCase())) groupF = "all"; // the tag is gone (renamed / emptied)
    const hasTag = (i, t) => IT.tagsOf(i).some((x) => x.toLowerCase() === t.toLowerCase());
    const byKind = (i) => (kindF === "all" || (i.kind || "idea") === kindF) && (groupF === "all" || (groupF === "__none__" ? !IT.tagsOf(i).length : hasTag(i, groupF)));
    const open = cx.ideas.filter((i) => !i.done && byKind(i)), done = cx.ideas.filter((i) => i.done && byKind(i));
    const f = q.trim().toLowerCase(); const match = (i) => !f || i.text.toLowerCase().includes(f) || (i.pageId && ((cx.pages.get(i.pageId) || {}).title || "").toLowerCase().includes(f));
    const parkedOn = kindF !== "later"; const isParked = (i) => parkedOn && i.kind === "later"; // "Later" ideas wait in their own fold, unless you look at Later itself
    const live = open.filter((i) => !isParked(i)), parked = open.filter((i) => isParked(i) && match(i)).filter((i) => scope === "all" || (scope === "inbox") === !i.pageId);
    const inbox = live.filter((i) => !i.pageId && match(i)); const onPages = live.filter((i) => i.pageId && match(i));
    const byPage = new Map(); for (const i of onPages) { if (!byPage.has(i.pageId)) byPage.set(i.pageId, []); byPage.get(i.pageId).push(i); }
    const section = (title, list, opts) => (list.length ? `<div class="cx-idea-group"><div class="cx-idea-grouphead">${title}<span class="cx-side-n">${list.length}</span></div>${list.map((i) => ideaHtml(i, opts)).join("")}</div>` : "");
    let body = "";
    if (view === "group") { // alternative view: one block per group (plus the ungrouped ones), wherever the idea lives
      const shown = [...(scope === "pages" ? [] : inbox), ...(scope === "inbox" ? [] : onPages)]; const by = new Map();
      for (const i of shown) for (const t of (IT.tagsOf(i).length ? IT.tagsOf(i) : [""])) { const k = t.toLowerCase(); if (!by.has(k)) by.set(k, { name: t, list: [] }); by.get(k).list.push(i); }
      const order = [...by.values()].sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || a.name.localeCompare(b.name));
      body += order.map((g) => `<div class="cx-idea-group"><div class="cx-idea-grouphead">${g.name ? `<a class="cx-grp" href="#" data-grp="${esc(g.name)}" data-c="${cx.ideaTagColor(g.name)}">#${esc(g.name)}</a>` : "No tags"}<span class="cx-side-n">${g.list.length}</span>${g.name ? `<button type="button" class="cx-link" data-gren="${esc(g.name)}" title="Rename or merge this group">Rename</button><button type="button" class="cx-link" data-gdel="${esc(g.name)}" title="Remove the group, keep the ideas">Ungroup</button>` : ""}</div>${g.list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((i) => ideaHtml(i, { showPage: true })).join("")}</div>`).join("");
    } else {
      if (scope !== "pages") body += section("Inbox", inbox, {});
      if (scope !== "inbox") body += [...byPage.entries()].map(([pid, list]) => section(pageChip(pid), list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))), {})).join("");
    }
    if (!body) body = `<div class="cx-empty">${live.length ? "Nothing matches." : parked.length ? "Nothing to do right now – everything open is parked under Later." : open.length ? "Nothing matches." : `No open ideas. Press <kbd>${esc(labelOf("quickIdea"))}</kbd> anywhere to capture one.`}</div>`;
    const doneList = done.filter(match).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
    host.querySelector(".cx-home-sub").innerHTML = `${live.length} open${parked.length ? ` · ${parked.length} parked` : ""} · <kbd>${esc(labelOf("quickIdea"))}</kbd> captures an idea from anywhere (again = this page)`;
    host.querySelectorAll("[data-scope]").forEach((b) => b.classList.toggle("is-on", b.dataset.scope === scope));
    host.querySelectorAll("[data-kind]").forEach((b) => { const k = b.dataset.kind, on = k === kindF; b.classList.toggle("is-on", on); b.innerHTML = IDEA_KINDS[k].icon + (on ? " " + esc(IDEA_KINDS[k].short) : ""); }); add.setLabel();
    listEl.innerHTML = body;
    laterEl.innerHTML = parked.length ? `<div class="cx-idea-grouphead cx-idea-donehead" data-toggle-later title="Ideas you parked – out of the way until you need them">${showLater ? "▾" : "▸"} Later<span class="cx-side-n">${parked.length}</span></div>${showLater ? `<div class="cx-idea-list">${parked.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map((i) => ideaHtml(i, { showPage: true })).join("")}</div>` : ""}` : "";
    const tl = laterEl.querySelector("[data-toggle-later]"); if (tl) tl.onclick = () => { showLater = !showLater; draw(); };
    { // the tag row: the busiest tags as coloured chips, the rest behind "+N more"; the chosen one is always visible
      const SHOW = 8; let vis = info.slice(0, SHOW); const rest = info.slice(SHOW);
      const sel = groupF !== "all" && groupF !== "__none__" ? info.find((e) => e.name.toLowerCase() === groupF.toLowerCase()) : null; if (sel && !vis.includes(sel)) vis = [...vis, sel];
      const more = rest.filter((e) => !vis.includes(e)); const noTags = true;
      const chip = (e) => `<button type="button" class="cx-chip cx-tagchip${groupF.toLowerCase() === e.name.toLowerCase() ? " is-on" : ""}" data-gf="${esc(e.name)}" data-c="${cx.ideaTagColor(e.name)}" title="Right-click: colour, rename, remove">#${esc(e.name)}<span class="cx-tagchip-n">${e.n}</span></button>`;
      gEl.innerHTML = `<span class="cx-dim">Tags</span>${info.length ? `<button type="button" class="cx-chip${groupF === "all" ? " is-on" : ""}" data-gf="all">All</button>${vis.map(chip).join("")}${more.length ? `<button type="button" class="cx-chip" data-more>+${more.length} more ▾</button>` : ""}${noTags ? `<button type="button" class="cx-chip${groupF === "__none__" ? " is-on" : ""}" data-gf="__none__">No tags</button>` : ""}<span class="cx-spacer"></span><button type="button" class="cx-chip${view === "group" ? " is-on" : ""}" data-view="${view === "group" ? "place" : "group"}" title="Sort the ideas into one block per tag instead of by place">${view === "group" ? "▦ Sorted by tag" : "▦ Sort by tag"}</button>` : `<span class="cx-dim"> – tag an idea (⋯ menu, or the # field when adding) to collect e.g. all “encounter” ideas; separate several tags with commas</span>${view === "group" ? `<span class="cx-spacer"></span><button type="button" class="cx-chip is-on" data-view="place" title="Back to the list by place">▦ Sorted by tag</button>` : ""}`}`;
      const mb = gEl.querySelector("[data-more]"); if (mb) mb.onclick = () => { const r = mb.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, more.map((e) => ({ label: `#${e.name}  (${e.n})`, fn: () => { groupF = e.name; draw(); } }))); };
      gEl.oncontextmenu = (e) => { const c = e.target.closest(".cx-tagchip"); if (c) { e.preventDefault(); tagMenu(e.clientX, e.clientY, c.dataset.gf, { show: (n) => { groupF = n; draw(); } }); } };
    }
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
  host.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { kindF = kindF === b.dataset.kind ? "all" : b.dataset.kind; draw(); }));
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
  let showDone = false, showLater = false, ptag = null; const rows = new RowEditors(); let stale = false;
  box.innerHTML = `<div class="cx-peek-bar"><b>💡 Ideas</b><span class="cx-spacer"></span><button type="button" class="cx-link" data-inbox title="Open the full Inbox">Open Inbox ↗</button><button type="button" class="cx-iconbtn" data-close title="Close (Esc)">×</button></div><div class="cx-ideas-panel"><div class="cx-idea-tools"></div><div class="cx-idea-cloud"></div><div class="cx-idea-addhost"></div><div class="cx-idea-list"></div><div class="cx-idea-laterbox"></div><div class="cx-idea-donebox"></div></div>`;
  const body = box.querySelector(".cx-ideas-panel"), toolsEl = body.querySelector(".cx-idea-tools"), listEl = body.querySelector(".cx-idea-list"), doneEl = body.querySelector(".cx-idea-donebox"), cloudEl = body.querySelector(".cx-idea-cloud"), laterEl = body.querySelector(".cx-idea-laterbox");
  box.querySelector("[data-close]").onclick = () => onClose && onClose();
  box.querySelector("[data-inbox]").onclick = () => cx.openPage("ideas");
  const tabNow = () => (!getTarget() ? "inbox" : panelTab || "page");
  const add = mountAdd(body.querySelector(".cx-idea-addhost"), { getPageId: () => (tabNow() === "page" && getTarget() ? getTarget().id : null), label: () => (tabNow() === "page" ? (getTarget().isType ? "→ This type" : "→ This page") : "→ Inbox") });
  const draw = () => {
    stale = false;
    const t = getTarget(); const tab = tabNow();
    const pageOpen = t ? cx.ideasOf(t.id) : [], inboxOpen = cx.ideasOf(null);
    const all = tab === "page" ? pageOpen : inboxOpen; const doneAll = tab === "page" ? (t ? cx.ideasOf(t.id, { done: true }) : []) : cx.ideasOf(null, { done: true });
    // the tag cloud: only the tags of the ideas shown here (this page, or the Inbox); a click filters
    const cloud = new Map(); for (const i of all) for (const g of IT.tagsOf(i)) { const k = g.toLowerCase(); const e = cloud.get(k) || { name: g, n: 0 }; e.n++; cloud.set(k, e); }
    const cl = [...cloud.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)); if (ptag && !cloud.has(ptag.toLowerCase())) ptag = null;
    const hasP = (i) => !ptag || IT.tagsOf(i).some((g) => g.toLowerCase() === ptag.toLowerCase());
    const live = all.filter((i) => i.kind !== "later" && hasP(i)), parked = all.filter((i) => i.kind === "later" && hasP(i)), list = live, done = doneAll.filter(hasP);
    toolsEl.innerHTML = `${t ? `<button type="button" class="cx-chip${tab === "page" ? " is-on" : ""}" data-tab="page">${t.isType ? "This type" : "This page"} <b>${pageOpen.filter((i) => i.kind !== "later").length}</b></button>` : ""}<button type="button" class="cx-chip${tab === "inbox" ? " is-on" : ""}" data-tab="inbox">Inbox <b>${inboxOpen.filter((i) => i.kind !== "later").length}</b></button>`;
    const SHOWN = 8; const shownTags = cl.slice(0, SHOWN); if (ptag && !shownTags.some((e) => e.name.toLowerCase() === ptag.toLowerCase())) shownTags.push(cloud.get(ptag.toLowerCase()));
    const moreTags = cl.filter((e) => !shownTags.includes(e));
    cloudEl.hidden = !cl.length; cloudEl.innerHTML = cl.length ? shownTags.map((e) => `<button type="button" class="cx-chip cx-tagchip${ptag && ptag.toLowerCase() === e.name.toLowerCase() ? " is-on" : ""}" data-pt="${esc(e.name)}" data-c="${cx.ideaTagColor(e.name)}">#${esc(e.name)}<span class="cx-tagchip-n">${e.n}</span></button>`).join("") + (moreTags.length ? `<button type="button" class="cx-chip" data-pt-more>+${moreTags.length} ▾</button>` : "") : "";
    cloudEl.querySelectorAll("[data-pt]").forEach((b) => (b.onclick = () => { ptag = ptag && ptag.toLowerCase() === b.dataset.pt.toLowerCase() ? null : b.dataset.pt; draw(); }));
    const pm = cloudEl.querySelector("[data-pt-more]"); if (pm) pm.onclick = () => { const r = pm.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, moreTags.map((e) => ({ label: `#${e.name}  (${e.n})`, fn: () => { ptag = e.name; draw(); } }))); };
    listEl.innerHTML = list.map((i) => ideaHtml(i, { insert: !!insert })).join("") || `<div class="cx-dim cx-idea-none">${ptag ? "No idea with this tag." : parked.length ? "Nothing open right now – see Later below." : tab === "page" ? (t && t.isType ? "No open ideas for this type." : "No open ideas for this page.") : "The Inbox is empty."}</div>`;
    laterEl.innerHTML = parked.length ? `<div class="cx-idea-grouphead cx-idea-donehead" data-toggle-later title="Ideas you parked – out of the way until you need them">${showLater ? "▾" : "▸"} Later<span class="cx-side-n">${parked.length}</span></div>${showLater ? `<div class="cx-idea-list">${parked.map((i) => ideaHtml(i, { insert: !!insert })).join("")}</div>` : ""}` : "";
    const tl = laterEl.querySelector("[data-toggle-later]"); if (tl) tl.onclick = () => { showLater = !showLater; draw(); };
    doneEl.innerHTML = done.length ? `<div class="cx-idea-grouphead cx-idea-donehead" data-toggle-done>${showDone ? "▾" : "▸"} Completed<span class="cx-side-n">${done.length}</span></div>${showDone ? `<div class="cx-idea-list">${done.map((i) => ideaHtml(i, {})).join("")}</div>` : ""}` : "";
    add.setLabel();
    toolsEl.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { panelTab = b.dataset.tab; draw(); }));
    const td = doneEl.querySelector("[data-toggle-done]"); if (td) td.onclick = () => { showDone = !showDone; draw(); };
    rows.mount(body);
  };
  wireIdeas(body, { rows, insert, group: (g) => { ptag = ptag && ptag.toLowerCase() === g.toLowerCase() ? null : g; draw(); } });
  draw();
  body.addEventListener("focusout", () => setTimeout(() => { if (stale && !rows.hasFocus()) draw(); }, 50));
  const off = cx.on((w) => { if (w !== "ideas") return; if (rows.hasFocus()) stale = true; else draw(); });
  return { redraw: draw, destroy: () => { off(); rows.flushAll(); rows.destroy(); add.destroy(); }, focusAdd: () => add.focus() };
}
