/** One open page: cover, icon, title, type/tags/relations/properties, the editor and backlinks. Autosaves. */
import { renderPageTodos } from "./todo.js";
import { pageIconHtml, cx, api, askText, esc, debounce, TYPES, isPlace, CHILD_TYPE } from "../cx.js";
import { pickPage } from "./picker.js";
import { createEditor } from "../editor/editor.js";
import { tagHtml } from "./database.js";
import { mountSectionBar } from "./sections.js";
import { openExportDialog } from "./export.js";
import { openInKurator } from "./kuratorReview.js";
import * as ENC from "../../src/encounters.js";
import * as LS from "../../src/lifespan.js";
import { docText } from "../../src/docText.js";
import { pickIcon } from "./iconPicker.js";
import { chooseCategory } from "./concepts.js";
import { mountClashHint } from "./nameClash.js";

const SAVE_MS = 700;
const live = new Set(); // open page views, flushed on unload
window.addEventListener("beforeunload", () => live.forEach((v) => v.flush(true)));

/** Open views of one page (editor may be null while loading). */
export const viewsOfPage = (id) => [...live].filter((v) => v.id === id);

export class PageView {
  constructor(container, id, { onSearch, readOnly = false, peek = false } = {}) {
    this.root = container; this.id = id; this.onSearch = onSearch; this.readOnly = readOnly; this.peek = peek;
    this.dirty = false; this.page = null; this.editor = null; this.dead = false;
    this.save = debounce(() => this.flush(), SAVE_MS);
    live.add(this);
    this.load();
  }

  async load() {
    this.root.innerHTML = `<div class="cx-loading">Loading…</div>`;
    let pg;
    try { pg = await api.page(this.id); } catch (e) { if (!this.dead) this.root.innerHTML = `<div class="cx-empty">This page does not exist (any more).</div>`; return; }
    if (this.dead) return;
    this.page = pg; this.render();
  }

  setReadOnly(v) { this.readOnly = v; this.root.classList.toggle("is-read", v); if (this.editor) this.editor.setEditable(!v); const t = this.root.querySelector(".cx-title"); if (t) t.contentEditable = v ? "false" : "plaintext-only"; }

  render() {
    const pg = this.page;
    this.root.classList.toggle("is-read", this.readOnly);
    this.root.innerHTML = `<article class="cx-page${this.peek ? " is-peek" : ""}">
      <div class="cx-clash-hint" hidden></div>
      <div class="cx-cover-wrap"></div>
      <div class="cx-head">
        <div class="cx-icon-row"><button class="cx-pageicon" type="button" data-emoji title="Change icon"></button><span class="cx-head-actions"><button type="button" class="cx-link" data-act="icon">Add icon</button><button type="button" class="cx-link" data-act="cover">Add cover</button></span></div>
        <div class="cx-title" role="textbox" aria-label="Title" data-placeholder="Untitled"></div>
        <div class="cx-meta"></div>
        <div class="cx-props" hidden></div>
      </div>
      <div class="cx-secbar" hidden></div>
      <div class="cx-pgtodo"></div>
      <div class="cx-editor"></div>
      <div class="cx-backlinks"></div>
    </article>`;
    this.drawCover(); this.drawIcon(); this.drawTitle(); this.drawMeta();
    if (!this.readOnly) this.todoOff = renderPageTodos(this.root.querySelector(".cx-pgtodo"), this.id); // open to-dos that link this page
    this.off = cx.on((w, d) => {
      // the same page edited in a page card elsewhere: take over its text unless I am typing here
      if (w === "pagedoc" && d && d.id === this.id && d.source !== this && this.editor && !this.dirty && !this.dead && !this.editor.isFocused) { this.editor.commands.setContent(d.doc); return; }
      if (w === "pages" && this.page && !this.dead && !this.dirty) { const m = cx.pages.get(this.id); if (m && typeof m.title === "string" && m.title !== (this.page.title || "") && document.activeElement !== this.root.querySelector(".cx-title")) { this.page.title = m.title; this.drawTitle(); } } // renamed in a card
      if (w === "pages" && this.page && !this.dead) { const m = cx.pages.get(this.id); if (m && (m.placeParent || null) !== (this.page.placeParent || null)) { this.page.placeParent = m.placeParent || null; } if (!this.root.contains(document.activeElement) || !document.activeElement.closest(".cx-meta")) this.drawMeta(); } });
    this.editor = createEditor({ element: this.root.querySelector(".cx-editor"), doc: pg.doc, editable: !this.readOnly, onSearch: this.onSearch, onUpdate: () => this.touch() });
    this.root.querySelector("[data-act=cover]").addEventListener("click", () => this.pickCover());
    this.secbar = mountSectionBar(this.root.querySelector(".cx-secbar"), this.editor, () => this.page.type);
    this.drawBacklinks();
    this.clash = mountClashHint(this); // the hint about names that sound like this title
    if (!pg.title && !this.readOnly) this.root.querySelector(".cx-title").focus();
    else this.restorePos();
    this.trackPos();
  }

  // ---------------------------------------------------------------- where you were: cursor line + scroll, per page, kept across restarts
  posKey() { return "codex.pos"; }
  readPos() { try { return JSON.parse(localStorage.getItem(this.posKey()) || "{}"); } catch (e) { return {}; } }
  savePos() {
    if (this.peek || !this.editor || this.dead || !this.page) return;
    try {
      const all = this.readPos(); const sc = this.root.closest("#content"); const sel = this.editor.state.selection;
      all[this.id] = { head: sel.head, anchor: sel.anchor, scroll: sc ? sc.scrollTop : 0, t: Date.now() };
      const keys = Object.keys(all); if (keys.length > 300) for (const k of keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - 300)) delete all[k];
      localStorage.setItem(this.posKey(), JSON.stringify(all));
    } catch (e) { /* storage unavailable */ }
  }
  trackPos() {
    if (this.peek || !this.editor) return;
    const later = debounce(() => this.savePos(), 400); const sc = this.root.closest("#content");
    this.editor.on("selectionUpdate", later); if (sc) { this._scEl = sc; this._scFn = later; sc.addEventListener("scroll", later, { passive: true }); }
    this._posFlush = () => this.savePos(); window.addEventListener("pagehide", this._posFlush); window.addEventListener("beforeunload", this._posFlush);
  }
  restorePos() {
    if (this.peek || !this.editor) return; const p = this.readPos()[this.id]; if (!p) return;
    const sc = this.root.closest("#content"); const size = this.editor.state.doc.content.size;
    try { const head = Math.min(Math.max(1, p.head), size - 1), anchor = Math.min(Math.max(1, p.anchor), size - 1); this.editor.commands.setTextSelection({ from: anchor, to: head }); } catch (e) { /* position no longer valid */ }
    // pictures and stat blocks change the height while they load: set the scroll again a few times
    const apply = () => { if (this.dead || !sc) return; sc.scrollTop = p.scroll || 0; };
    requestAnimationFrame(apply); setTimeout(apply, 150); setTimeout(apply, 600);
  }

  touch() { this.dirty = true; this.save(); }

  // ---------------------------------------------------------------- cover / icon / title
  drawCover() {
    const wrap = this.root.querySelector(".cx-cover-wrap"); const c = this.page.cover;
    const addBtn = this.root.querySelector("[data-act=cover]");
    if (!c) { wrap.innerHTML = ""; wrap.style.display = "none"; addBtn.style.display = ""; return; }
    addBtn.style.display = "none"; wrap.style.display = "";
    if (c.src) wrap.innerHTML = `<div class="cx-cover" style="background-image:url('${esc(cx.assetUrl(c.src))}');background-position:center ${c.posY != null ? c.posY : 50}%"></div><div class="cx-cover-tools"><button type="button" data-c="pos">Reposition</button><button type="button" data-c="change">Change</button><button type="button" data-c="remove">Remove</button></div>`;
    else wrap.innerHTML = `<div class="cx-cover is-missing"><span>Cover image missing: ${esc(c.missing || "")}</span></div><div class="cx-cover-tools"><button type="button" data-c="change">Replace</button><button type="button" data-c="remove">Remove</button></div>`;
    wrap.querySelectorAll("[data-c]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.c === "change") this.pickCover(); else if (b.dataset.c === "remove") { this.page.cover = null; this.metaChanged(); this.drawCover(); } else this.reposition();
    }));
  }
  pickCover() {
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/*";
    input.onchange = async () => { const f = input.files[0]; if (!f) return; const rel = await api.uploadAsset(f); this.page.cover = { src: rel, posY: 50 }; this.metaChanged(); this.drawCover(); };
    input.click();
  }
  reposition() {
    const cover = this.root.querySelector(".cx-cover"); const c = this.page.cover; if (!cover || !c.src) return;
    cover.classList.add("is-moving"); let y = c.posY != null ? c.posY : 50;
    const down = (e) => {
      e.preventDefault(); const sy = e.clientY, y0 = y;
      const move = (ev) => { y = Math.max(0, Math.min(100, y0 - ((ev.clientY - sy) / cover.clientHeight) * 100)); cover.style.backgroundPosition = `center ${y}%`; };
      const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); };
      document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
    };
    cover.addEventListener("mousedown", down);
    const done = el("button", "cx-cover-done", "Save position"); done.type = "button";
    done.onclick = () => { cover.removeEventListener("mousedown", down); cover.classList.remove("is-moving"); done.remove(); c.posY = Math.round(y * 10) / 10; this.metaChanged(); };
    cover.parentElement.appendChild(done);
  }
  /** The icon is optional: without one the button disappears and "Add icon" shows on hover next to "Add cover". */
  drawIcon() {
    const b = this.root.querySelector(".cx-pageicon"), add = this.root.querySelector("[data-act=icon]"); const icon = this.page.icon;
    b.hidden = !icon; add.hidden = !!icon; b.textContent = icon || "";
    const edit = async () => { if (this.readOnly) return; const v = await pickIcon({ current: this.page.icon || "", title: "Page icon" }); if (v === null) return; this.page.icon = v || null; this.drawIcon(); this.metaChanged(); };
    b.onclick = edit; add.onclick = edit;
  }
  drawTitle() {
    const t = this.root.querySelector(".cx-title"); t.textContent = this.page.title || ""; t.contentEditable = this.readOnly ? "false" : "plaintext-only";
    t.addEventListener("input", () => { this.page.title = t.textContent.replace(/\n/g, " "); this.metaChanged(); if (this.clash) this.clash.check(); });
    t.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); this.editor.commands.focus("start"); } });
  }

  // ---------------------------------------------------------------- type / tags / relations / properties
  drawMeta() {
    const pg = this.page; const box = this.root.querySelector(".cx-meta"); const t = TYPES[pg.type] || TYPES.page;
    const typeOpts = Object.entries(TYPES).filter(([k]) => k !== "database").map(([k, v]) => `<option value="${k}"${k === pg.type ? " selected" : ""}>${esc(v.label)}</option>`).join("");
    box.innerHTML = `<label class="cx-meta-row"><span class="cx-meta-key">Type</span><span class="cx-typechip cx-tag-${t.color}"><select class="cx-type">${typeOpts}</select></span></label>
      <div class="cx-meta-row"><span class="cx-meta-key">Tags</span><span class="cx-taglist">${(pg.tags || []).map((x, i) => `<span class="cx-tag cx-tag-${x.color || cx.tagColor(x.label) || "gray"}">${esc(x.label)}<button type="button" class="cx-tag-x" data-i="${i}" title="Remove">×</button></span>`).join("")}<input class="cx-tag-input" list="cx-taglist-all" placeholder="${(pg.tags || []).length ? "" : "Add tag…"}" /></span></div>
      ${pg.type === "npc" ? this.profileRows() : ""}
      ${pg.type === "concept" ? this.conceptRow() : ""}
      ${this.placeRows()}
      ${(pg.props || []).length ? `<button type="button" class="cx-link cx-propsbtn">${(pg.props || []).length} properties ▸</button>` : ""}`;
    let dl = document.getElementById("cx-taglist-all");
    if (!dl) { dl = document.createElement("datalist"); dl.id = "cx-taglist-all"; document.body.appendChild(dl); }
    const all = new Set(); for (const p of cx.pages.values()) for (const x of p.tags || []) all.add(x.label); dl.innerHTML = [...all].sort().map((l) => `<option value="${esc(l)}">`).join("");
    const sel = box.querySelector(".cx-type"); sel.disabled = this.readOnly;
    sel.onchange = () => { pg.type = sel.value; this.metaChanged(); this.drawMeta(); if (this.clash) this.clash.check(true); };
    box.querySelectorAll(".cx-tag-x").forEach((b) => (b.onclick = () => { pg.tags.splice(Number(b.dataset.i), 1); this.metaChanged(); this.drawMeta(); }));
    const inp = box.querySelector(".cx-tag-input"); inp.disabled = this.readOnly;
    const add = () => { const v = inp.value.trim(); if (!v) return; pg.tags = pg.tags || []; if (!pg.tags.some((x) => x.label === v)) { const color = cx.ensureTagColor(v); pg.tags.push({ label: v, color }); } this.metaChanged(); this.drawMeta(); box.querySelector(".cx-tag-input").focus(); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } else if (e.key === "Backspace" && !inp.value && pg.tags && pg.tags.length) { pg.tags.pop(); this.metaChanged(); this.drawMeta(); box.querySelector(".cx-tag-input").focus(); } });
    inp.addEventListener("change", add);
    box.querySelectorAll(".cx-rel").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); cx.openPage(a.dataset.id, { newTab: e.ctrlKey || e.metaKey }); }));
    this.wirePlaceRows(box);
    this.wireProfile(box);
    this.wireConcept(box);
    const pb = box.querySelector(".cx-propsbtn"); const props = this.root.querySelector(".cx-props");
    if (pb) pb.onclick = () => { props.hidden = !props.hidden; pb.textContent = `${pg.props.length} properties ${props.hidden ? "▸" : "▾"}`; if (!props.hidden) props.innerHTML = pg.props.map((p) => `<div class="cx-prop"><span class="cx-meta-key">${esc(p.name)}</span><span>${Array.isArray(p.value) ? p.value.map((v) => esc(typeof v === "object" ? v.label || v.title || JSON.stringify(v) : v)).join(", ") : esc(typeof p.value === "object" && p.value ? JSON.stringify(p.value) : p.value)}</span></div>`).join(""); };
  }



  // ---------------------------------------------------------------- concept: its category (the Concepts viewer groups by it)
  conceptRow() {
    const info = cx.conceptInfo({ type: "concept", conceptCat: this.page.conceptCat }); if (!info) return "";
    return `<div class="cx-meta-row"><span class="cx-meta-key">Category</span><span class="cx-taglist"><button type="button" class="cx-cv-chip cx-concept-cat" data-c="${info.color}"${this.readOnly ? " disabled" : ""} title="Choose the category">${esc(info.label)}</button><button type="button" class="cx-link cx-concept-open">Show in Concepts ▸</button></span></div>`;
  }
  wireConcept(box) {
    const b = box.querySelector(".cx-concept-cat"), o = box.querySelector(".cx-concept-open"); if (!b) return;
    b.onclick = async () => { const r = b.getBoundingClientRect(); const c = await chooseCategory(r.left, r.bottom + 2, { current: this.page.conceptCat || null, title: "Category" }); if (c === undefined) return; if (c) this.page.conceptCat = c; else delete this.page.conceptCat; this.metaChanged(); this.drawMeta(); };
    if (o) o.onclick = () => cx.openPage("concepts:" + (this.page.conceptCat || ""));
  }

  // ---------------------------------------------------------------- NPC profile: Race (a Folk or Monster page) and Age, coloured by the race's lifespan
  raceId() { const r = (this.page.relations || []).find((x) => x.name === "Race"); return r ? r.id : ""; }
  ageText() { const p = (this.page.props || []).find((x) => ["age", "alter"].includes(String(x.name).trim().toLowerCase())); return p ? String(Array.isArray(p.value) ? p.value.join(", ") : p.value == null ? "" : p.value) : ""; }
  profileRows() {
    const folk = cx.folkPages(); const mons = [...cx.pages.values()].filter((m) => m.type === "monster").sort((a, b) => String(a.title).localeCompare(String(b.title)));
    const cur = this.raceId(); const opt = (m) => `<option value="${m.id}"${m.id === cur ? " selected" : ""}>${esc(m.title || "Untitled")}</option>`;
    const orphan = cur && !folk.some((m) => m.id === cur) && !mons.some((m) => m.id === cur) ? `<option value="${cur}" selected>${esc(cx.pageTitle(cur) || "?")}</option>` : "";
    return `<div class="cx-meta-row cx-profile"><span class="cx-meta-key">Race</span><span class="cx-taglist"><select class="cx-race"${this.readOnly ? " disabled" : ""}><option value="">—</option>${orphan}${folk.length ? `<optgroup label="Folk">${folk.map(opt).join("")}</optgroup>` : ""}${mons.length ? `<optgroup label="Monsters">${mons.map(opt).join("")}</optgroup>` : ""}</select>${cur ? `<a class="cx-rel" href="#" data-id="${cur}" title="Open">↗</a>` : ""}</span>
      <span class="cx-meta-key" style="margin-left:22px">Age</span><span class="cx-taglist"><input class="cx-age" size="9" placeholder="e.g. 35" value="${esc(this.ageText())}"${this.readOnly ? " disabled" : ""}/><span class="cx-lifespan"></span></span></div>`;
  }
  wireProfile(box) {
    if (this.page.type !== "npc") return;
    const sel = box.querySelector(".cx-race"), age = box.querySelector(".cx-age"); if (!sel || !age) return;
    sel.onchange = () => { this.setRace(sel.value); };
    const commit = () => { if (age.value.trim() !== this.ageText().trim()) this.setAge(age.value); else this.showLifespan(); };
    age.onchange = commit; age.oninput = () => this.showLifespan(age.value); age.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); age.blur(); } };
    this.showLifespan();
  }
  setRace(id) {
    const pg = this.page; pg.relations = (pg.relations || []).filter((r) => r.name !== "Race");
    if (id) pg.relations.push({ name: "Race", id, title: cx.pageTitle(id) });
    this.metaChanged(); this.drawMeta();
  }
  setAge(text) {
    const pg = this.page; const t = String(text || "").trim(); pg.props = (pg.props || []).filter((p) => !["age", "alter"].includes(String(p.name).trim().toLowerCase()));
    if (t) pg.props.push({ name: "Age", type: "text", value: t });
    this.metaChanged(); this.drawMeta();
  }
  /** Colours the age by the lifespan of the race: green = typical, amber = younger than the typical range, red = older than it. */
  async showLifespan(live = null) {
    const box = this.root.querySelector(".cx-lifespan"), age = this.root.querySelector(".cx-age"); if (!box) return;
    const clear = () => { box.textContent = ""; box.className = "cx-lifespan"; if (age) age.className = "cx-age"; };
    const rid = this.raceId(); const n = LS.parseAge(live != null ? live : this.ageText()); if (!rid || n == null) return clear();
    let rng = (this._lsCache || {})[rid];
    if (rng === undefined) {
      const m = cx.pages.get(rid); let text = m ? LS.lifespanText(m) : "";
      if (!text) { try { const rp = await api.page(rid); text = LS.lifespanText(rp, docText); } catch (e) { /* page gone */ } }
      rng = LS.parseLifespan(text); (this._lsCache = this._lsCache || {})[rid] = rng || null;
    }
    if (this.dead || !box.isConnected) return;
    const st = LS.ageStatus(n, rng); if (!st) return clear();
    const range = rng.min != null ? `${rng.min}–${rng.max}` : `up to ${rng.max}`; const who = cx.pageTitle(rid) || "this race";
    box.className = "cx-lifespan is-" + st; if (age) age.className = "cx-age is-" + st;
    box.textContent = st === "ok" ? `✓ typical for ${who} (${range})` : st === "old" ? `▲ older than ${who} usually gets (${range})` : `▼ younger than the typical ${who} range (${range})`;
  }

  // ---------------------------------------------------------------- places (location hierarchy)
  placeRows() {
    const pg = this.page; const lc = (title) => { const c = cx.ensureTagColor(title || "Untitled"); return `style="border-left:3px solid var(--b-${c === "default" ? "blue" : c})"`; }; // every place has its own colour
    const chip = (p) => `<a class="cx-rel" href="#" data-id="${p.id}" ${lc(p.title)}>${esc(p.icon || "📍")} ${esc(p.title || "Untitled")}</a>`;
    if (isPlace(pg.type)) {
      const chain = cx.placeChain(pg.id); const subs = cx.subPlaces(pg.id); const here = cx.residents(pg.id);
      const childType = TYPES[CHILD_TYPE[pg.type]] || TYPES.location;
      return `<div class="cx-meta-row"><span class="cx-meta-key">Part of</span><span class="cx-taglist">${chain.map(chip).join('<span class="cx-sep">›</span>') || '<span class="cx-dim">Top level</span>'}${this.readOnly ? "" : '<button type="button" class="cx-link" data-place="parent">Change…</button>'}</span></div>
      <div class="cx-meta-row"><span class="cx-meta-key">Contains</span><span class="cx-taglist">${subs.slice(0, 14).map(chip).join("")}${subs.length > 14 ? `<span class="cx-dim">+${subs.length - 14}</span>` : ""}${this.readOnly ? "" : `<button type="button" class="cx-link" data-place="add">+ ${esc(childType.label)}</button>`}<button type="button" class="cx-link" data-place="atlas">Show in Atlas</button><button type="button" class="cx-link" data-place="export" title="Send this place with its sub-places and NPCs to Kurator">:kurator: Export to Kurator…</button>${this.page.external && this.page.external.kurator ? '<button type="button" class="cx-link" data-place="kurator">Open in Kurator</button>' : ""}</span></div>
      ${here.length ? `<div class="cx-meta-row"><span class="cx-meta-key">Here</span><span class="cx-taglist">${here.slice(0, 14).map((p) => `<a class="cx-rel" href="#" data-id="${p.id}">${esc(p.icon || "")} ${esc(p.title || "Untitled")}</a>`).join("")}${here.length > 14 ? `<span class="cx-dim">+${here.length - 14}</span>` : ""}</span></div>` : ""}`;
    }
    if (pg.type === "battle") return `<div class="cx-meta-row"><span class="cx-meta-key">Battle</span><span class="cx-dim">Stays in Kodex – battles are not exported to Kurator.</span></div>`;
    if (pg.type === "collection") return `<div class="cx-meta-row"><span class="cx-meta-key">Collection</span><span class="cx-taglist"><span class="cx-dim">Encounters from the library, in index order.</span><button type="button" class="cx-link" data-place="export" title="Send the collection with its encounters to Kurator">:kurator: Export to Kurator…</button></span></div>`;
    const rels = pg.relations || [];
    return (pg.type === "encounter" ? this.encounterRow() : "") + `<div class="cx-meta-row"><span class="cx-meta-key">Location</span><span class="cx-taglist">${rels.map((r, i) => r.name === "Race" ? "" : `<span class="cx-rel-wrap"><a class="cx-rel" href="#" data-id="${r.id}" ${lc(cx.pageTitle(r.id) || r.title)}>📍 ${esc(cx.pageTitle(r.id) || r.title)}</a>${this.readOnly ? "" : `<button type="button" class="cx-tag-x" data-reldel="${i}" title="Remove">×</button>`}</span>`).join("")}${this.readOnly ? "" : '<button type="button" class="cx-link" data-place="rel">+ Location</button>'}<button type="button" class="cx-link" data-place="export" title="Send this page to Kurator">:kurator: Export to Kurator…</button>${this.page.external && this.page.external.kurator ? '<button type="button" class="cx-link" data-place="kurator">Open in Kurator</button>' : ""}</span></div>`;
  }

  /** The default fields of a travel encounter (Environment, Danger, Time …): chips to switch on; the choices come from Settings › Encounters. */
  encounterRow() {
    const pg = this.page; const fields = ENC.fieldsFor(cx.settings); if (!fields.length) return "";
    return fields.map((f) => { const have = ENC.fieldValue(pg, f.name); const opts = [...f.options, ...have.filter((v) => !f.options.includes(v))];
      const chips = this.readOnly ? have.map((v) => `<span class="cx-tag cx-tag-gray">${esc(v)}</span>`).join("") || '<span class="cx-dim">—</span>' : opts.map((o) => `<button type="button" class="cx-chip cx-ef${have.includes(o) ? " is-on" : ""}" data-ef="${esc(f.name)}" data-eo="${esc(o)}">${esc(o)}</button>`).join("");
      return `<div class="cx-meta-row"><span class="cx-meta-key">${esc(f.name)}</span><span class="cx-taglist">${chips}</span></div>`; }).join("");
  }

  wirePlaceRows(box) {
    const pg = this.page; const placeFilter = (p) => isPlace(p.type) && p.id !== pg.id;
    box.querySelectorAll("[data-ef]").forEach((b) => (b.onclick = () => {
      const f = ENC.fieldsFor(cx.settings).find((x) => x.name === b.dataset.ef); if (!f) return; const have = ENC.fieldValue(pg, f.name); const o = b.dataset.eo;
      const next = have.includes(o) ? have.filter((x) => x !== o) : f.multi ? [...have, o] : [o];
      pg.props = ENC.withField(pg.props, f, next); this.metaChanged(); this.drawMeta();
    }));
    box.querySelectorAll("[data-reldel]").forEach((b) => (b.onclick = () => { pg.relations.splice(Number(b.dataset.reldel), 1); this.metaChanged(); this.drawMeta(); }));
    box.querySelectorAll("[data-place]").forEach((b) => (b.onclick = async () => {
      const act = b.dataset.place;
      if (act === "atlas") return cx.openPage("atlas:" + pg.id);
      if (act === "export") return openExportDialog(pg.id);
      if (act === "kurator") return openInKurator(pg.id);
      if (act === "rel") {
        const id = await pickPage({ title: "Located in…", filter: placeFilter }); if (!id) return;
        pg.relations = pg.relations || []; if (!pg.relations.some((r) => r.id === id)) pg.relations.push({ name: "Location", id, title: cx.pageTitle(id) });
        this.metaChanged(); this.drawMeta();
      } else if (act === "parent") {
        const id = await pickPage({ title: "Part of…", allowNone: true, filter: (p) => placeFilter(p) && !cx.isInside(p.id, pg.id) });
        if (id === null) return; pg.placeParent = id || null; this.metaChanged(); this.drawMeta();
      } else if (act === "add") {
        const type = CHILD_TYPE[pg.type] || "location"; const name = await askText("New " + TYPES[type].label + " in " + (pg.title || "this place"), "Name"); if (!name) return;
        const child = { id: crypto.randomUUID(), title: name, kind: "page", parentId: await cx.typeGroupId(type), type, tags: [], props: [], relations: [], icon: null, cover: null, order: Date.now(), placeParent: pg.id };
        cx.upsertMeta(await api.createPage(child)); this.drawMeta();
      }
    }));
  }

  async drawBacklinks() {
    const box = this.root.querySelector(".cx-backlinks");
    let list = []; try { list = await api.backlinks(this.id); } catch (e) { /* none */ }
    if (this.dead || !box.isConnected) return;
    list = list.filter((p) => p.id !== this.id);
    if (!list.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="cx-backlinks-title">Mentioned in ${list.length}</div><div class="cx-backlinks-list">${list.slice(0, 30).map((p) => `<a href="#" data-id="${p.id}">${pageIconHtml(p)} ${esc(p.title || "Untitled")}<span class="cx-tag cx-tag-${(TYPES[p.type] || TYPES.page).color}">${esc((TYPES[p.type] || TYPES.page).label)}</span></a>`).join("")}</div>`;
    box.querySelectorAll("a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); cx.openPage(a.dataset.id, { newTab: e.ctrlKey || e.metaKey }); }));
  }

  metaChanged() { if (this.secbar) this.secbar.refresh(); this.touch(); cx.upsertMeta({ ...cx.pages.get(this.id), title: this.page.title, type: this.page.type, tags: this.page.tags, icon: this.page.icon, cover: this.page.cover, placeParent: this.page.placeParent || null, places: (this.page.relations || []).filter((r) => r.name !== "Race").map((r) => r.id), ...(this.page.type === "encounter" ? { props: (this.page.props || []).map((x) => ({ n: x.name, t: x.type, v: Array.isArray(x.value) ? x.value.join(", ") : String(x.value == null ? "" : x.value) })).filter((x) => x.v !== "") } : {}) }); }

  // ---------------------------------------------------------------- saving
  async flush(unloading = false) {
    if (!this.dirty || !this.page || !this.editor) return;
    this.dirty = false;
    const meta = cx.pages.get(this.id); this.page.placeParent = meta ? meta.placeParent || null : this.page.placeParent || null; // the Atlas may have moved this page meanwhile
    const body = { ...this.page, doc: this.editor.getJSON() };
    try {
      if (unloading) fetch("/api/page/" + this.id, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      else { const meta = await api.savePage(body); if (meta) cx.upsertMeta(meta); cx.emit("pagedoc", { id: this.id, doc: body.doc, source: this }); } // page cards showing this page follow
    } catch (e) { this.dirty = true; console.error("save failed", e); }
  }

  /** Flush pending edits and tear down. */
  async destroy() {
    this.savePos(); if (this._scEl) this._scEl.removeEventListener("scroll", this._scFn); if (this._posFlush) { window.removeEventListener("pagehide", this._posFlush); window.removeEventListener("beforeunload", this._posFlush); }
    this.dead = true; live.delete(this); if (this.off) this.off();
    this.save.flush && this.save.flush();
    await this.flush();
    if (this.clash) { this.clash.destroy(); this.clash = null; }
    if (this.secbar) { this.secbar.destroy(); this.secbar = null; }
    if (this.todoOff) { this.todoOff(); this.todoOff = null; }
    if (this.editor) { this.editor.destroy(); this.editor = null; }
    this.root.innerHTML = "";
  }
}

function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
