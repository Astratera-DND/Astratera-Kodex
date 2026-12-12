/**
 * NPC names, sorted by Folk (the races / peoples of your world):
 *  - renderNamesView: the "Names" page – add names in bulk, browse by folk, mark names as used
 *  - openNamePicker:  the small quick tool for any page – pick (or add) a name and insert it; it is marked as used on that page
 * A name belongs to a Folk page (or is "unsorted"). Stored in names.json.
 */
import { cx, esc, askText, confirmBox } from "../cx.js";
import { suggest } from "../../src/nameGen.js";
import { parseNameText, formatNameText, formatNameCsv } from "../../src/nameList.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";
import { clashLabel, hitText } from "./nameClash.js";

const folkTitle = (id) => { const m = id && cx.pages.get(id); return m ? m.title || "Untitled" : ""; };
const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** The folk a page belongs to: itself when it is a Folk page, else the first related Folk page. "" when none. */
export function pageFolk(page) {
  if (!page) return ""; if (page.type === "folk") return page.id;
  for (const r of page.relations || []) { const m = cx.pages.get(r.id); if (m && m.type === "folk") return m.id; }
  return "";
}
/** Folk ids that have names, plus every Folk page (so empty ones can be chosen when adding). */
const folkOptions = () => cx.folkPages().map((m) => ({ id: m.id, title: m.title || "Untitled" }));
const knownFolk = (n) => (n.folk && cx.pages.has(n.folk) ? n.folk : "");

// ------------------------------------------------------------------------------------------------- names that are easy to mix up
/** Other names of the list that are still free (used ones are pages by now, and the pages are compared anyway). */
let extraFor = null, extraBase = [];
const listExtra = (exceptId, more = []) => { if (extraFor !== cx.names) { extraFor = cx.names; extraBase = cx.names.filter((n) => !n.used).map((n) => ({ id: "n:" + n.id, title: n.name, type: null })); } const me = "n:" + exceptId; return [...extraBase.filter((x) => x.id !== me), ...more.map((t, i) => ({ id: "t:" + i, title: t, type: null }))]; };
const clashMemo = new Map(); let clashMemoVer = "";
/** Pages and free list names that `name` could be mistaken for (memoised until a page or the list changes). min: "similar" | "close". */
export function clashHits(name, { exceptId = null, min = "similar", more = [] } = {}) {
  const ver = cx.nameClashVersion() + ":" + cx.names.length; if (ver !== clashMemoVer) { clashMemo.clear(); clashMemoVer = ver; }
  const key = fold(name) + "|" + exceptId + "|" + min + "|" + more.join("\u0001"); let r = clashMemo.get(key);
  if (!r) { r = cx.similarNames(name, { min, limit: 6, extra: listExtra(exceptId, more.filter((t) => fold(t) !== fold(name))) }); clashMemo.set(key, r); }
  return r;
}

// ------------------------------------------------------------------------------------------------- the Names page
export function renderNamesView(box) {
  let folkF = "all", showUsed = lsGet("cx.names.used") !== "0", q = "", selectMode = false, sugOpen = false, sugSeed = 1, visIds = []; const selected = new Set();
  const host = document.createElement("div"); host.className = "cx-home cx-names"; box.appendChild(host);
  host.innerHTML = `<h1>🏷 NPC names</h1><div class="cx-home-sub"></div>
    <div class="cx-nm-add"><textarea class="cx-input" rows="2" placeholder="Add names – one per line or separated by commas"></textarea><select class="cx-input cx-nm-folk" title="Which folk these names belong to"></select><button type="button" class="cx-btn cx-btn-primary" data-add>Add</button></div>
    <div class="cx-nm-clash" hidden></div>
    <div class="cx-idea-tools cx-nm-chips"></div>
    <div class="cx-idea-tools"><label class="cx-nm-chk"><input type="checkbox" data-used> show used names</label><button type="button" class="cx-chip" data-tool="collect" title="NPC page titles become used names (of the page's folk)">Collect from pages</button><button type="button" class="cx-chip" data-tool="suggest" title="New names that sound like the ones this folk already has">Suggest names</button><button type="button" class="cx-chip" data-tool="select">Select</button><button type="button" class="cx-chip" data-tool="export">Export ▾</button><span class="cx-spacer"></span><input class="cx-input cx-idea-filter" placeholder="Filter…"></div>
    <div class="cx-nm-selbar" hidden></div><div class="cx-nm-sug" hidden></div>
    <div class="cx-nm-list"></div>`;
  const ta = host.querySelector("textarea"), sel = host.querySelector(".cx-nm-folk"), chips = host.querySelector(".cx-nm-chips"), list = host.querySelector(".cx-nm-list");
  host.querySelector("[data-used]").checked = showUsed;
  const draw = () => {
    const folks = folkOptions(); const all = cx.names;
    if (folkF !== "all" && folkF !== "" && !cx.pages.has(folkF)) folkF = "all";
    const unusedN = (f) => all.filter((n) => knownFolk(n) === f && !n.used).length; const totalN = (f) => all.filter((n) => knownFolk(n) === f).length;
    host.querySelector(".cx-home-sub").textContent = `${all.filter((n) => !n.used).length} unused of ${all.length} names · pick one on any page with Alt+N or “/npc name”`;
    const keep = sel.value; sel.innerHTML = `<option value="">Unsorted</option>${folks.map((f) => `<option value="${f.id}">${esc(f.title)}</option>`).join("")}`; sel.value = folkF !== "all" && [...sel.options].some((o) => o.value === folkF) ? folkF : (keep || "");
    const shown = folks.filter((f) => totalN(f.id) || f.id === folkF);
    chips.innerHTML = `<button type="button" class="cx-chip${folkF === "all" ? " is-on" : ""}" data-f="all">All <b>${all.filter((n) => !n.used).length}</b></button>${shown.map((f) => `<button type="button" class="cx-chip${folkF === f.id ? " is-on" : ""}" data-f="${f.id}">${esc(f.title)} <b>${unusedN(f.id)}</b></button>`).join("")}${totalN("") ? `<button type="button" class="cx-chip${folkF === "" ? " is-on" : ""}" data-f="__none">Unsorted <b>${unusedN("")}</b></button>` : ""}`;
    chips.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { folkF = b.dataset.f === "__none" ? "" : b.dataset.f; draw(); }));
    const f = fold(q.trim());
    const vis = all.filter((n) => (folkF === "all" || knownFolk(n) === folkF) && (showUsed || !n.used) && (!f || fold(n.name).includes(f) || fold(n.note).includes(f)));
    visIds = vis.map((n) => n.id); for (const id of [...selected]) if (!all.some((n) => n.id === id)) selected.delete(id);
    const groups = new Map(); for (const n of vis) { const k = knownFolk(n); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
    const order = [...groups.keys()].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || folkTitle(a).localeCompare(folkTitle(b)));
    list.innerHTML = order.map((k) => `<div class="cx-idea-group"><div class="cx-idea-grouphead">${k ? esc(folkTitle(k)) : "Unsorted"}<span class="cx-side-n">${groups.get(k).length}</span></div><div class="cx-nm-grid">${groups.get(k).sort((a, b) => a.name.localeCompare(b.name)).map(nameHtml).join("")}</div></div>`).join("") || `<div class="cx-empty">${all.length ? "Nothing matches." : "No names yet. Paste a list above – one name per line (or “# Folk” headings) – and pick the folk they belong to."}</div>`;
    drawSel(); drawSug(); scheduleFlags();
  };
  const selbar = host.querySelector(".cx-nm-selbar"), sugBox = host.querySelector(".cx-nm-sug");
  const drawSel = () => {
    host.querySelector('[data-tool="select"]').classList.toggle("is-on", selectMode); selbar.hidden = !selectMode && !selected.size; if (selbar.hidden) return;
    const n = selected.size; selbar.innerHTML = `<b>${n}</b> selected<span class="cx-spacer"></span><button type="button" class="cx-chip" data-sel="all">Select all shown</button><button type="button" class="cx-chip" data-sel="used"${n ? "" : " disabled"}>Mark used</button><button type="button" class="cx-chip" data-sel="unused"${n ? "" : " disabled"}>Mark unused</button><button type="button" class="cx-chip" data-sel="move"${n ? "" : " disabled"}>Move to folk…</button><button type="button" class="cx-chip" data-sel="delete"${n ? "" : " disabled"}>Delete</button><button type="button" class="cx-chip" data-sel="clear">Done</button>`;
  };
  // suggestions: trained on the folk that is shown (all names when “All”), never repeating any existing name
  const sugTarget = () => (folkF !== "all" ? folkF : sel.value);
  const drawSug = () => {
    sugBox.hidden = !sugOpen; if (!sugOpen) return;
    const target = sugTarget(); const key = folkF === "all" ? target : folkF; const train = folkF === "all" && !target ? cx.names : cx.names.filter((n) => knownFolk(n) === key); const pool = train.length >= 5 ? train : cx.names;
    const r0 = suggest(pool.map((n) => n.name), { count: 45, seed: sugSeed, avoid: cx.names.map((n) => n.name) });
    // names that are too close to a page or to a name you already have are left out; weaker matches get a ⚠
    const checked = r0.names.map((name) => ({ name, hits: clashHits(name, { min: "similar" }) })); const kept = checked.filter((x) => !x.hits.some((h) => h.tier !== "similar")).slice(0, 14);
    const skipped = checked.length - checked.filter((x) => !x.hits.some((h) => h.tier !== "similar")).length;
    const r = { names: kept.map((x) => x.name), reason: r0.reason && !kept.length ? r0.reason : null, hits: new Map(kept.map((x) => [x.name, x.hits])) };
    const label = folkTitle(target) || "Unsorted";
    sugBox.innerHTML = r.reason ? `<div class="cx-dim">Add at least five names first – the suggestions copy the style of the names you already have.</div>` : `<div class="cx-dim">Like your ${esc(train.length >= 5 ? label : "existing")} names – click to add to <b>${esc(label)}</b>:</div><div class="cx-nm-grid">${r.names.map((s) => { const h = r.hits.get(s); return `<button type="button" class="cx-nm-sugchip${h.length ? " is-flagged" : ""}" data-sug="${esc(s)}"${h.length ? ` title="${esc(clashLabel(h, 3))}"` : ""}>${esc(s)}</button>`; }).join("")}</div>${skipped ? `<div class="cx-dim cx-nm-skipped">${skipped} suggestion${skipped === 1 ? "" : "s"} left out – too close to a name you already have.</div>` : ""}<div class="cx-taglist"><button type="button" class="cx-chip" data-sugmore>More</button><button type="button" class="cx-chip" data-sugall>Add all</button><button type="button" class="cx-chip" data-sugclose>Close</button></div>`;
  };
  // ⚠ on free names that are close to a page or to another free name; worked out in small batches so a long list does not freeze the page
  const flags = new Map(); let flagsVer = "", flagTimer = null;
  const flagHtml = (n) => { const h = flags.get(n.id); return h && h.length ? `<span class="cx-nm-flag" title="${esc(clashLabel(h, 3))}">⚠</span>` : ""; };
  const scheduleFlags = () => {
    clearTimeout(flagTimer); const ver = cx.nameClashVersion() + ":" + cx.names.length; if (ver !== flagsVer) { flags.clear(); flagsVer = ver; }
    const todo = cx.names.filter((n) => !n.used && !flags.has(n.id)); if (!todo.length) return;
    flagTimer = setTimeout(() => {
      const t0 = performance.now(); for (const n of todo.slice(0, 60)) { if (performance.now() - t0 > 10) break; const h = clashHits(n.name, { exceptId: n.id, min: "close" }); flags.set(n.id, h); const el = list.querySelector(`.cx-nm[data-id="${n.id}"]`); if (el && h.length && !el.querySelector(".cx-nm-flag")) el.querySelector(".cx-nm-name").insertAdjacentHTML("afterend", flagHtml(n)); }
      scheduleFlags();
    }, 0);
  };
  const nameHtml = (n) => `<span class="cx-nm${n.used ? " is-used" : ""}${selected.has(n.id) ? " is-sel" : ""}" data-id="${n.id}" title="${esc(n.note || "")}${n.used && n.usedOn ? (n.note ? " · " : "") + "used on " + esc(folkTitle(n.usedOn) || "a page") : ""}"><button type="button" class="cx-nm-name" data-a="copy">${esc(n.name)}</button>${flagHtml(n)}<button type="button" class="cx-nm-b" data-a="used" title="${n.used ? "Mark as unused" : "Mark as used"}">${n.used ? "↺" : "✓"}</button><button type="button" class="cx-nm-b" data-a="more" title="More">⋯</button></span>`;
  host.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]"); const row = e.target.closest(".cx-nm"); if (!b || !row) return; const n = cx.names.find((x) => x.id === row.dataset.id); if (!n) return; const a = b.dataset.a;
    if (a === "copy" && (selectMode || e.ctrlKey || e.metaKey)) { if (selected.has(n.id)) selected.delete(n.id); else selected.add(n.id); draw(); return; }
    if (a === "copy") { try { await navigator.clipboard.writeText(n.name); cx.toast("Copied “" + n.name + "”"); } catch (_) { /* no clipboard */ } }
    else if (a === "used") await cx.updateName(n.id, { used: !n.used });
    else if (a === "more") { const r = b.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, [{ head: n.name },
      { label: "Rename…", fn: async () => { const v = await askText("Rename", "", n.name); if (v) await cx.updateName(n.id, { name: v }); } },
      { label: "Move to another folk…", fn: async () => { const id = await pickPage({ title: "Which folk?", filter: (m) => m.type === "folk", allowNone: true, noneLabel: "Unsorted" }); if (id !== null) await cx.updateName(n.id, { folk: id || "" }); } },
      { label: n.note ? "Edit note…" : "Add a note…", fn: async () => { const v = await askText("Note for “" + n.name + "”", "e.g. blacksmith, gruff", n.note || ""); if (v !== null) await cx.updateName(n.id, { note: v }); } },
      { label: "Delete", fn: () => cx.removeName(n.id) }]); }
  });
  host.querySelector("[data-add]").onclick = async () => {
    const text = ta.value.trim(); if (!text) return; const dflt = sel.value; const parsed = parseNameText(text); let added = 0, skipped = 0, last = dflt; const unknown = [];
    for (const g of parsed.groups) {
      let folk = dflt; if (g.folk) { const m = folkOptions().find((f) => fold(f.title) === fold(g.folk)); if (m) folk = m.id; else { folk = ""; if (!unknown.includes(g.folk)) unknown.push(g.folk); } }
      const r = await cx.addNames(g.names.map((x) => x.name), folk); added += r.added.length; skipped += r.skipped; last = folk;
      for (const nm of r.added) { const src = g.names.find((x) => x.name.toLowerCase() === nm.name.toLowerCase()); if (src && (src.note || src.used)) await cx.updateName(nm.id, { note: src.note, ...(src.used ? { used: true } : {}) }); }
    }
    ta.value = ""; clashBox.hidden = true; cx.toast(`${added} name${added === 1 ? "" : "s"} added${skipped ? `, ${skipped} already there` : ""}${unknown.length ? ` · no folk page called ${unknown.join(", ")} – put in Unsorted` : ""}`, { ms: unknown.length ? 4500 : 1800 });
    if (parsed.groups.length === 1 && last) folkF = last; draw(); ta.focus();
  };
  // before you commit: names you are about to add that sound like a page or like each other
  const clashBox = host.querySelector(".cx-nm-clash"); let clashT = null;
  const checkTyped = () => {
    const typed = parseNameText(ta.value).groups.flatMap((g) => g.names.map((x) => x.name)).slice(0, 60); const rows = [];
    for (const name of typed) { const h = clashHits(name, { min: "similar", more: typed.filter((t) => t !== name) }); if (h.length) rows.push(`<b>${esc(name)}</b> – ${esc(h.slice(0, 3).map(hitText).join("; "))}${h.length > 3 ? ` +${h.length - 3}` : ""}`); }
    clashBox.hidden = !rows.length; clashBox.innerHTML = rows.length ? `⚠ Easy to mix up:<br>${rows.slice(0, 6).join("<br>")}${rows.length > 6 ? `<br>… and ${rows.length - 6} more` : ""}<div class="cx-dim">Nothing is blocked – you can still add them.</div>` : "";
  };
  ta.addEventListener("input", () => { clearTimeout(clashT); clashT = setTimeout(checkTyped, 300); });
  ta.onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); host.querySelector("[data-add]").click(); } };
  const download = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  host.querySelector('[data-tool="collect"]').onclick = async () => {
    const d = await cx.collectNames(true); if (!d.added && !d.marked && !d.released) return cx.toast("Nothing to collect – every NPC page title is already in the list");
    const bits = []; if (d.added) bits.push(`<b>${d.added}</b> new name${d.added === 1 ? "" : "s"} added (as used)`); if (d.marked) bits.push(`<b>${d.marked}</b> existing name${d.marked === 1 ? "" : "s"} marked as used`); if (d.released) bits.push(`<b>${d.released}</b> name${d.released === 1 ? "" : "s"} of deleted pages set free again`);
    if (!(await confirmBox({ title: "Collect names from NPC pages", body: bits.map((b) => "• " + b).join("<br>") + "<br><br>The folk comes from the page's related Folk page.", ok: "Collect" }))) return;
    const r = await cx.collectNames(false); cx.toast(`${r.added} added, ${r.marked} marked, ${r.released} freed`); draw();
  };
  host.querySelector('[data-tool="suggest"]').onclick = () => { sugOpen = !sugOpen; drawSug(); };
  host.querySelector('[data-tool="select"]').onclick = () => { selectMode = !selectMode; if (!selectMode) selected.clear(); draw(); };
  host.querySelector('[data-tool="export"]').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect(); const names = cx.names.filter((n) => folkF === "all" || knownFolk(n) === folkF); const nm = (n) => ({ ...n, folk: knownFolk(n) });
    popMenu(r.left, r.bottom + 4, [{ head: `${names.length} name${names.length === 1 ? "" : "s"}${folkF === "all" ? "" : " of " + (folkTitle(folkF) || "Unsorted")}` },
      { label: "Copy as text (# Folk headings)", fn: async () => { try { await navigator.clipboard.writeText(formatNameText(names.map(nm), folkTitle)); cx.toast("Copied – paste it into the add box to import"); } catch (_) { /* no clipboard */ } } },
      { label: "Save as .txt", fn: () => download("npc-names.txt", formatNameText(names.map(nm), folkTitle), "text/plain") },
      { label: "Save as .csv (with notes and used)", fn: () => download("npc-names.csv", formatNameCsv(names.map(nm), folkTitle), "text/csv") }]);
  };
  selbar.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-sel]"); if (!b || b.disabled) return; const a = b.dataset.sel; const ids = [...selected];
    if (a === "all") { visIds.forEach((id) => selected.add(id)); selectMode = true; return draw(); }
    if (a === "clear") { selected.clear(); selectMode = false; return draw(); }
    if (a === "used" || a === "unused") await cx.bulkNames(ids, a);
    else if (a === "move") { const id = await pickPage({ title: "Move to which folk?", filter: (m) => m.type === "folk", allowNone: true, noneLabel: "Unsorted" }); if (id === null) return; const r = await cx.bulkNames(ids, "move", id || ""); cx.toast(`${r.n} moved${r.merged ? `, ${r.merged} already there` : ""}`); }
    else if (a === "delete") { if (!(await confirmBox({ title: `Delete ${ids.length} name${ids.length === 1 ? "" : "s"}?`, body: "They are removed from the list.", ok: "Delete", danger: true }))) return; await cx.bulkNames(ids, "delete"); }
    selected.clear(); draw();
  });
  sugBox.addEventListener("click", async (e) => {
    const target = sugTarget();
    if (e.target.closest("[data-sugmore]")) { sugSeed++; return drawSug(); } if (e.target.closest("[data-sugclose]")) { sugOpen = false; return drawSug(); }
    const one = e.target.closest("[data-sug]"); if (one) { await cx.addNames([one.dataset.sug], target); one.remove(); return draw(); }
    if (e.target.closest("[data-sugall]")) { const all = [...sugBox.querySelectorAll("[data-sug]")].map((x) => x.dataset.sug); const r = await cx.addNames(all, target); cx.toast(`${r.added.length} names added`); sugSeed++; draw(); }
  });
  host.querySelector("[data-used]").onchange = (e) => { showUsed = e.target.checked; lsSet("cx.names.used", showUsed ? "1" : "0"); draw(); };
  host.querySelector(".cx-idea-filter").oninput = (e) => { q = e.target.value; draw(); };
  const off = cx.on((w) => { if (w === "names" || w === "pages") draw(); }); cx.refreshNames().then(draw); draw();
  return () => off();
}

// ------------------------------------------------------------------------------------------------- the quick picker
/**
 * Pick or add an NPC name. opts: { pageId, folk (preselected folk id), allowTitle }.
 * Resolves { name, asTitle } (the name is already marked as used on that page) or null.
 */
export function openNamePicker({ pageId = null, folk = "", allowTitle = false } = {}) {
  return new Promise(async (resolve) => {
    await cx.refreshNames();
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker cx-namepick"><div class="cx-modal-title">NPC name</div><div class="cx-idea-tools cx-np-chips"></div><input class="cx-input" placeholder="Search a name – or type a new one …"><div class="cx-picker-list"></div><div class="cx-np-foot"><label class="cx-nm-chk"><input type="checkbox" data-mark> mark as used</label><button type="button" class="cx-chip" data-rand title="Pick a random unused name (Alt+D) – skips names that sound like an existing one">🎲 Random</button><span class="cx-spacer"></span><span class="cx-dim cx-np-hint">Enter inserts${allowTitle ? " · Shift+Enter = page title" : ""} · Esc closes</span></div></div>`;
    const input = wrap.querySelector("input.cx-input"), list = wrap.querySelector(".cx-picker-list"), chips = wrap.querySelector(".cx-np-chips"), mark = wrap.querySelector("[data-mark]");
    mark.checked = lsGet("cx.names.mark") !== "0"; mark.onchange = () => lsSet("cx.names.mark", mark.checked ? "1" : "0");
    let folkF = folk && cx.pages.has(folk) ? folk : "all"; let items = [], pool = [], idx = 0, adding = null, pinned = null;
    const done = (v) => { wrap.remove(); resolve(v); };
    const choose = async (name, asTitle) => { if (mark.checked) { const n = name.id ? name : null; if (n) await cx.updateName(n.id, { used: true, usedOn: pageId || null }); } done({ name: name.name || name, asTitle: !!asTitle }); };
    const pickFlag = (n) => { const h = clashHits(n.name, { exceptId: n.id, min: "close" }); return h.length ? `<span class="cx-nm-flag" title="${esc(clashLabel(h, 3))}">⚠</span>` : ""; };
    const draw = () => {
      const folks = folkOptions().filter((f) => cx.names.some((n) => knownFolk(n) === f.id) || f.id === folkF);
      chips.innerHTML = `<button type="button" class="cx-chip${folkF === "all" ? " is-on" : ""}" data-f="all">All</button>${folks.map((f) => `<button type="button" class="cx-chip${folkF === f.id ? " is-on" : ""}" data-f="${f.id}">${esc(f.title)}</button>`).join("")}${cx.names.some((n) => !knownFolk(n)) ? `<button type="button" class="cx-chip${folkF === "" ? " is-on" : ""}" data-f="__none">Unsorted</button>` : ""}`;
      chips.querySelectorAll("[data-f]").forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); folkF = b.dataset.f === "__none" ? "" : b.dataset.f; pinned = null; idx = 0; draw(); input.focus(); }));
      const f = fold(input.value.trim());
      pool = cx.names.filter((n) => !n.used && (folkF === "all" || knownFolk(n) === folkF) && (!f || fold(n.name).includes(f))).sort((a, b) => a.name.localeCompare(b.name));
      items = pool.slice(0, 60); if (pinned && pool.includes(pinned)) items = [pinned, ...items.filter((x) => x !== pinned)]; else pinned = null;
      const typed = input.value.trim(); const dup = typed && cx.names.some((n) => fold(n.name) === fold(typed) && (folkF === "all" ? true : knownFolk(n) === folkF));
      adding = typed && !dup ? typed : null; const addHits = adding ? clashHits(adding, { min: "similar" }) : []; const target = folkF === "all" ? (folk && cx.pages.has(folk) ? folk : "") : folkF;
      const rows = items.map((n, i) => ({ n, i })); const addRow = adding ? 1 : 0; if (idx >= items.length + addRow) idx = Math.max(0, items.length + addRow - 1);
      list.innerHTML = rows.map(({ n, i }) => `<div class="cx-picker-item${i === idx ? " is-on" : ""}" data-i="${i}"><b>${esc(n.name)}</b>${pickFlag(n)} <span class="cx-dim">${esc(folkTitle(knownFolk(n)) || "Unsorted")}${n.note ? " · " + esc(n.note) : ""}</span>${allowTitle ? `<button type="button" class="cx-nm-b" data-title="${i}" title="Use as the page title">as title</button>` : ""}</div>`).join("")
        + (adding ? `<div class="cx-picker-item${idx === items.length ? " is-on" : ""}" data-add>＋ Add “${esc(adding)}” to ${esc(folkTitle(target) || "Unsorted")} and use it</div>${addHits.length ? `<div class="cx-nm-clash">⚠ ${esc(addHits.slice(0, 3).map(hitText).join("; "))}</div>` : ""}` : "")
        || `<div class="cx-dim cx-picker-empty">${cx.names.length ? "No unused names here. Type one to add it." : "No names yet – type one, or collect them on the Names page."}</div>`;
      list.querySelectorAll("[data-i]").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); const asTitle = !!e.target.closest("[data-title]"); choose(items[Number(n.dataset.i)], asTitle); }));
      const ad = list.querySelector("[data-add]"); if (ad) ad.onmousedown = (e) => { e.preventDefault(); addNew(false); };
      const on = list.querySelector(".is-on"); if (on) on.scrollIntoView({ block: "nearest" });
    };
    const addNew = async (asTitle) => { const typed = input.value.trim(); if (!typed) return; const target = folkF === "all" ? (folk && cx.pages.has(folk) ? folk : "") : folkF; const r = await cx.addNames([typed], target); const n = r.added[0] || cx.names.find((x) => fold(x.name) === fold(typed)); if (n) { if (mark.checked) await cx.updateName(n.id, { used: true, usedOn: pageId || null }); done({ name: n.name, asTitle }); } else done(null); };
    const rand = () => { if (!pool.length) return; let pick = null; for (let i = 0; i < 25 && !pick; i++) { const c = pool[Math.floor(Math.random() * pool.length)]; if (!clashHits(c.name, { exceptId: c.id, min: "close" }).length) pick = c; } pinned = pick || pool[Math.floor(Math.random() * pool.length)]; idx = 0; draw(); }; // 🎲 skips names that sound like another one
    wrap.querySelector("[data-rand]").onmousedown = (e) => { e.preventDefault(); rand(); input.focus(); };
    input.oninput = () => { pinned = null; idx = 0; draw(); };
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (e.altKey && (e.key === "d" || e.key === "D")) { e.preventDefault(); e.stopPropagation(); rand(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length + (adding ? 1 : 0) - 1, idx + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); const asTitle = allowTitle && e.shiftKey; if (idx < items.length) choose(items[idx], asTitle); else if (adding) addNew(asTitle); }
    });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    document.body.appendChild(wrap); draw(); input.focus();
  });
}
