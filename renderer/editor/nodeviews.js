/**
 * Node views: how every block looks and behaves inside the editor. Each export takes the schema extension and
 * returns a version with a node view attached; editor.js swaps them in.
 */
import { mountSyncedBlock } from "../views/synced.js";
import { pageIconHtml, cx, esc } from "../cx.js";
import { iconHtml } from "../icons.js";
import { renderDatabase } from "../views/database.js";
import { pickRole, setSectionHidden } from "../views/sections.js";
import { pickPage } from "../views/picker.js";
import { NodeSelection } from "@tiptap/pm/state";
import { popMenu } from "../views/menu.js";
import { isHidden } from "../../src/editor/roles.js";
import { mountStatBlock } from "../views/statblock.js";
import * as DCM from "../../src/dcCheck.js";
import * as FX from "../../src/formula.js";
import { openFormulaEditor, pickFormula, evalPreset, shownText, defaultValues } from "../views/formulaDialog.js";
import { openDcPopover } from "../views/dcCheck.js";
import { loreItem, attachLoreHover } from "../views/lore.js";
import * as SB from "../../src/statblock.js";
import { mountPageCard } from "../views/pagecard.js";
import { mountBattleBlock } from "../views/battle.js";
import { mountEncounterSet } from "../views/encounterSet.js";
import { mountTimelineBlock, mountTimelineEvent, sortTimelineBlocks } from "../views/timeline.js";

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

function setAttrs(editor, getPos, patch) {
  const pos = getPos(); if (typeof pos !== "number") return;
  const node = editor.state.doc.nodeAt(pos); if (!node) return;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch }));
}

// ---------------------------------------------------------------- toggle
export const withToggle = (Toggle) => Toggle.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-toggle"); const arrow = el("button", "cx-toggle-arrow", "▶"); arrow.type = "button"; arrow.contentEditable = "false"; arrow.tabIndex = -1;
      const badge = el("button", "cx-toggle-badge"); badge.type = "button"; badge.contentEditable = "false"; badge.tabIndex = -1; badge.hidden = true;
      const vis = el("button", "cx-toggle-vis"); vis.type = "button"; vis.contentEditable = "false"; vis.tabIndex = -1; vis.hidden = true;
      const who = el("button", "cx-toggle-who"); who.type = "button"; who.contentEditable = "false"; who.tabIndex = -1; who.hidden = true; // Dialog sections: the NPC who speaks
      const check = el("button", "cx-toggle-check"); check.type = "button"; check.contentEditable = "false"; check.tabIndex = -1; check.hidden = true; // a checkbox in front of the title
      const content = el("div", "cx-toggle-content");
      const bar = el("div", "cx-toggle-bar"); bar.contentEditable = "false"; bar.draggable = true; bar.hidden = true; bar.title = "Drag to move this section with everything in it";
      dom.append(bar, arrow, check, badge, vis, who, content);
      // the coloured bar of a section is its drag handle: the whole section (nested ones too) moves, see BlockTools for where it lands
      bar.addEventListener("dragstart", (e) => {
        if (!editor.isEditable) { e.preventDefault(); return; } e.stopPropagation(); const v = editor.view; const pos = getPos(); if (typeof pos !== "number") return;
        const sel = NodeSelection.create(v.state.doc, pos); v.dispatch(v.state.tr.setSelection(sel)); v.dragging = { slice: sel.content(), move: true };
        e.dataTransfer.effectAllowed = "copyMove"; e.dataTransfer.setData("text/plain", " "); try { e.dataTransfer.setDragImage(dom, 12, 12); } catch (err) { /* no drag image */ }
      });
      bar.addEventListener("mousedown", (e) => e.stopPropagation());
      const apply = (n) => {
        dom.dataset.open = n.attrs.open ? "true" : "false"; dom.dataset.level = n.attrs.level || 0;
        const ck = n.attrs.check; check.hidden = !(ck === true || ck === false); if (check.hidden) delete dom.dataset.check; else { dom.dataset.check = ck ? "on" : "off"; check.textContent = ck ? "✓" : ""; check.title = ck ? "Done – click to undo" : "Click to tick off"; }
        const role = n.attrs.role;
        if (role) {
          const r = cx.role(role); const hid = isHidden(n, cx.roles()); dom.dataset.role = role; dom.dataset.gm = hid ? "1" : "0"; dom.style.setProperty("--rolec", `var(--c-${r.color}, var(--border))`);
          bar.hidden = false; badge.hidden = false; badge.innerHTML = iconHtml(r.icon); badge.style.setProperty("--ik", `var(--c-${r.color || "gray"}, var(--text-dim))`); badge.title = `${cx.sectionTitle(r)}${hid ? " (hidden from players)" : ""} – click to change the role`;
          vis.hidden = false; vis.innerHTML = iconHtml(hid ? "🔒" : "👁"); vis.dataset.state = hid ? "hidden" : "shown"; vis.title = hid ? "Hidden from players – click to show it to them" : "Shown to players – click to hide it from them";
        } else { delete dom.dataset.role; delete dom.dataset.gm; dom.style.removeProperty("--rolec"); badge.hidden = true; vis.hidden = true; bar.hidden = true; }
        if (role === "dialog") {
          const id = n.attrs.who; const meta = id ? cx.pages.get(id) : null; who.hidden = false; who.classList.toggle("is-empty", !id); who.classList.toggle("is-dead", !!id && !meta);
          who.innerHTML = id ? `<span class="cx-mention-ico">${meta ? pageIconHtml(meta) : iconHtml("🗣")}</span><span>${esc(meta ? meta.title || "Untitled" : "Unknown NPC")}</span>` : "＋ Speaker";
          who.title = id ? "Who speaks these lines – click to open or change" : "Assign the NPC who speaks these lines (sent to Kurator with the dialog)"; if (id) dom.dataset.who = id; else delete dom.dataset.who;
        } else { who.hidden = true; delete dom.dataset.who; }
      };
      apply(node);
      arrow.addEventListener("mousedown", (e) => { e.preventDefault(); const n = editor.state.doc.nodeAt(getPos()); setAttrs(editor, getPos, { open: !n.attrs.open }); });
      check.addEventListener("mousedown", (e) => { e.preventDefault(); if (!editor.isEditable) return; const n = editor.state.doc.nodeAt(getPos()); if (n) setAttrs(editor, getPos, { check: !n.attrs.check }); });
      vis.addEventListener("mousedown", (e) => { e.preventDefault(); if (!editor.isEditable) return; const pos = getPos(); const n = editor.state.doc.nodeAt(pos); if (n) setSectionHidden(editor, pos, !isHidden(n, cx.roles())); });
      badge.addEventListener("mousedown", async (e) => {
        e.preventDefault(); if (!editor.isEditable) return; const n = editor.state.doc.nodeAt(getPos());
        const r = await pickRole({ current: n.attrs.role, allowNone: true, title: "Section role" }); if (r === null) return; setAttrs(editor, getPos, { role: r || null });
      });
      who.addEventListener("mousedown", (e) => {
        e.preventDefault(); e.stopPropagation(); const n = editor.state.doc.nodeAt(getPos()); if (!n) return; const id = n.attrs.who; const r = who.getBoundingClientRect();
        const choose = async () => { const v = await pickPage({ title: "Who speaks these lines?", filter: (p) => p.type === "npc" }); if (v) { const cur = editor.state.doc.nodeAt(getPos()); setAttrs(editor, getPos, { who: v, kkey: (cur && cur.attrs.kkey) || "d_" + Math.random().toString(36).slice(2, 10) }); } };
        if (!editor.isEditable) { if (id && cx.pages.get(id)) cx.openPage(id); return; }
        if (!id) return void choose();
        popMenu(r.left, r.bottom + 4, [{ head: "Speaker" }, ...(cx.pages.get(id) ? [{ label: "Open " + (cx.pageTitle(id) || "the NPC"), fn: () => cx.openPage(id) }] : []), { label: "Change speaker…", fn: choose }, { label: "Remove speaker", fn: () => setAttrs(editor, getPos, { who: null }) }]);
      });
      // the badge is not part of the document: ignore changes to it, but watch the content
      return { dom, contentDOM: content, ignoreMutation: (m) => m.type !== "selection" && !content.contains(m.target) && m.target !== content, update(n) { if (n.type !== node.type) return false; node = n; apply(n); return true; } };
    };
  },
});

// ---------------------------------------------------------------- columns
export const withColumn = (Column) => Column.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("div", "cx-column");
      const apply = (n) => { dom.style.flex = (n.attrs.width || 1) + " 1 0"; };
      apply(node);
      return { dom, contentDOM: dom, update(n) { if (n.type !== node.type) return false; apply(n); return true; } };
    };
  },
});

// ---------------------------------------------------------------- callout
export const withCallout = (Callout) => Callout.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("div", "cx-callout"); const icon = el("span", "cx-callout-icon"); icon.contentEditable = "false"; const content = el("div", "cx-callout-content");
      dom.append(icon, content);
      const apply = (n) => { icon.textContent = n.attrs.icon || "💡"; dom.dataset.color = n.attrs.color || "gray"; };
      apply(node);
      return { dom, contentDOM: content, update(n) { if (n.type !== node.type) return false; apply(n); return true; } };
    };
  },
});

// ---------------------------------------------------------------- inline page mention (live title)
export const withMention = (PageMention) => PageMention.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("a", "cx-mention"); dom.href = "#"; dom.contentEditable = "false";
      const draw = (n) => {
        const live = cx.pageTitle(n.attrs.id);
        const meta = cx.target(n.attrs.id);
        dom.dataset.pageId = n.attrs.id;
        dom.classList.toggle("is-dead", !meta);
        dom.innerHTML = `<span class="cx-mention-ico">${pageIconHtml(meta)}</span><span class="cx-mention-label">${esc(live || n.attrs.label || "Untitled")}</span>` + (n.attrs.block ? `<span class="cx-mention-block"> › ${esc(n.attrs.blabel || "block")}</span>` : "");
        dom.classList.toggle("is-block", !!n.attrs.block); dom.title = n.attrs.block ? "Link to a block – follows it when it is moved" : "";
      };
      draw(node);
      const off = cx.on((w) => { if (w === "pages") draw(node); });
      dom.addEventListener("click", (e) => { e.preventDefault(); const id = node.attrs.id; if (node.attrs.block) { cx.openBlock(id, node.attrs.block, { newTab: e.ctrlKey || e.metaKey }); return; } if (cx.target(id)) cx.openPage(id, { newTab: e.ctrlKey || e.metaKey, peek: e.shiftKey }); });
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; draw(n); return true; }, destroy() { off(); } };
    };
  },
});

// ---------------------------------------------------------------- image
export const withImage = (CxImage) => CxImage.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("figure", "cx-image");
      const draw = (n) => {
        const a = n.attrs;
        dom.innerHTML = "";
        if (a.missing && !a.src) { dom.append(el("div", "cx-missing", `🖼 Missing image<br><small>${esc(a.missing)}</small>`)); return; }
        const img = el("img"); img.src = cx.assetUrl(a.src); img.alt = a.alt || ""; img.draggable = false; if (a.width) img.style.width = a.width + "px";
        const h = el("span", "cx-image-handle"); h.contentEditable = "false";
        h.addEventListener("mousedown", (e) => {
          e.preventDefault(); e.stopPropagation();
          const startX = e.clientX, startW = img.getBoundingClientRect().width;
          const move = (ev) => { img.style.width = Math.max(60, Math.round(startW + ev.clientX - startX)) + "px"; };
          const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); setAttrs(editor, getPos, { width: Math.round(img.getBoundingClientRect().width) }); };
          document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
        });
        const wrap = el("div", "cx-image-wrap"); wrap.append(img, h); dom.append(wrap);
        if (a.caption) dom.append(el("figcaption", "", esc(a.caption)));
      };
      draw(node);
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; draw(n); return true; } };
    };
  },
});

// ---------------------------------------------------------------- audio mini player
const fmt = (s) => { if (!isFinite(s)) return "0:00"; const m = Math.floor(s / 60); return m + ":" + String(Math.floor(s % 60)).padStart(2, "0"); };
export const withAudio = (Audio) => Audio.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("div", "cx-audio"); dom.contentEditable = "false";
      const draw = (n) => {
        const a = n.attrs; dom.innerHTML = "";
        if (a.missing && !a.src) { dom.append(el("div", "cx-missing", `♪ Missing audio file: ${esc(a.missing)}`)); return; }
        const au = new window.Audio(); au.preload = "metadata"; au.src = cx.assetUrl(a.src);
        const btn = el("button", "cx-audio-btn", "▶"); btn.type = "button";
        const name = el("span", "cx-audio-name", esc(a.name || "Audio"));
        const bar = el("input", "cx-audio-bar"); bar.type = "range"; bar.min = 0; bar.max = 1000; bar.value = 0;
        const time = el("span", "cx-audio-time", "0:00");
        dom.append(btn, name, bar, time);
        btn.onclick = () => { if (au.paused) { document.querySelectorAll("audio").forEach((x) => x.pause()); au.play(); } else au.pause(); };
        au.addEventListener("play", () => (btn.textContent = "❚❚")); au.addEventListener("pause", () => (btn.textContent = "▶")); au.addEventListener("ended", () => (btn.textContent = "▶"));
        au.addEventListener("timeupdate", () => { if (!bar.matches(":active")) bar.value = au.duration ? (au.currentTime / au.duration) * 1000 : 0; time.textContent = fmt(au.currentTime) + " / " + fmt(au.duration); });
        au.addEventListener("loadedmetadata", () => (time.textContent = "0:00 / " + fmt(au.duration)));
        bar.addEventListener("input", () => { if (au.duration) au.currentTime = (bar.value / 1000) * au.duration; });
        dom._audio = au;
      };
      draw(node);
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; if (n.attrs.src !== node.attrs.src) { node = n; draw(n); } return true; }, destroy() { if (dom._audio) dom._audio.pause(); } };
    };
  },
});

// ---------------------------------------------------------------- embed (YouTube etc.)
export function embedSrc(url, provider) {
  try {
    const u = new URL(url);
    if (provider === "youtube") {
      let id = u.hostname.includes("youtu.be") ? u.pathname.slice(1) : u.searchParams.get("v") || (/\/(embed|shorts|live)\/([\w-]+)/.exec(u.pathname) || [])[2];
      if (!id) return null;
      const t = u.searchParams.get("t") || u.searchParams.get("start");
      return "https://www.youtube-nocookie.com/embed/" + id + (t ? "?start=" + parseInt(t, 10) : "");
    }
    if (provider === "vimeo") { const m = /(\d{6,})/.exec(u.pathname); return m ? "https://player.vimeo.com/video/" + m[1] : null; }
    if (provider === "spotify") return "https://open.spotify.com/embed" + u.pathname;
    if (provider === "soundcloud") return "https://w.soundcloud.com/player/?url=" + encodeURIComponent(url);
  } catch (e) { /* fall through */ }
  return null;
}
export const withEmbed = (Embed) => Embed.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("div", "cx-embed"); dom.contentEditable = "false";
      const draw = (n) => {
        const { url, provider } = n.attrs; const src = embedSrc(url, provider);
        dom.innerHTML = "";
        if (src) {
          const f = el("iframe"); f.src = src; f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"; f.allowFullscreen = true; f.loading = "lazy"; f.referrerPolicy = "strict-origin-when-cross-origin";
          dom.dataset.provider = provider; dom.append(f);
        } else dom.append(el("a", "cx-embed-link", `🔗 ${esc(url)}`)), dom.querySelector("a").href = url, dom.querySelector("a").target = "_blank";
      };
      draw(node);
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; if (n.attrs.url !== node.attrs.url) { node = n; draw(n); } return true; } };
    };
  },
});

// ---------------------------------------------------------------- bookmark card
export const withBookmark = (Bookmark) => Bookmark.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("a", "cx-bookmark"); dom.contentEditable = "false"; dom.target = "_blank"; dom.rel = "noopener noreferrer";
      const draw = (n) => { const a = n.attrs; dom.href = a.url; dom.innerHTML = `<div class="cx-bookmark-text"><div class="cx-bookmark-title">${esc(a.title || a.url)}</div>${a.description ? `<div class="cx-bookmark-desc">${esc(a.description)}</div>` : ""}<div class="cx-bookmark-url">${esc(a.url)}</div></div>${a.image ? `<img src="${esc(cx.assetUrl(a.image))}" alt=""/>` : ""}`; };
      draw(node);
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; draw(n); return true; } };
    };
  },
});

// ---------------------------------------------------------------- block link to a page
export const withPageLink = (PageLink) => PageLink.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("a", "cx-pagelink"); dom.href = "#"; dom.contentEditable = "false";
      const draw = (n) => { const meta = cx.pages.get(n.attrs.id); dom.classList.toggle("is-dead", !meta); dom.innerHTML = `<span class="cx-mention-ico">${pageIconHtml(meta)}</span><span>${esc(cx.pageTitle(n.attrs.id) || n.attrs.title || "Untitled")}</span>`; };
      draw(node);
      const off = cx.on((w) => { if (w === "pages") draw(node); });
      dom.addEventListener("click", (e) => { e.preventDefault(); if (cx.pages.has(node.attrs.id)) cx.openPage(node.attrs.id, { newTab: e.ctrlKey || e.metaKey }); });
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; draw(n); return true; }, destroy() { off(); } };
    };
  },
});

// ---------------------------------------------------------------- page card (another page shown inside this one)
export const withPageCard = (PageCard) => PageCard.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-pcard"); dom.contentEditable = "false";
      const at = () => { const pos = getPos(); const n = typeof pos === "number" ? editor.state.doc.nodeAt(pos) : null; return n && n.type === node.type ? { pos, n } : null; };
      const h = mountPageCard(dom, {
        attrs: () => node.attrs, editable: () => editor.isEditable, nested: () => !!(editor.options && editor.options.cxNested), depth: () => Number(editor.options && editor.options.cxNested) || (editor.options && editor.options.cxNested ? 1 : 0), ownerId: () => (editor.options && editor.options.cxOwner) || null, chain: () => (editor.options && editor.options.cxChain) || null, setAttrs: (patch) => setAttrs(editor, getPos, patch),
        remove: () => { const x = at(); if (!x) return; editor.chain().focus().deleteRange({ from: x.pos, to: x.pos + x.n.nodeSize }).run(); cx.toast("Card removed – the page itself is kept", { action: { label: "Undo", fn: () => editor.commands.undo() } }); },
      });
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; node = n; h.update(); return true; }, destroy() { h.destroy(); } };
    };
  },
});

// ---------------------------------------------------------------- database view block
export const withDatabaseView = (DatabaseView) => DatabaseView.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-dbblock"); dom.contentEditable = "false";
      let handle = null;
      const draw = (n) => { handle = renderDatabase(dom, n.attrs, (patch) => setAttrs(editor, getPos, patch), { editable: editor.isEditable }); };
      draw(node);
      const off = cx.on((w) => { if (w === "pages" && handle) handle.redraw(); });
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; node = n; return true; }, destroy() { off(); } };
    };
  },
});

// ---------------------------------------------------------------- synced (shared) block
export const withSharedBlock = (SharedBlock) => SharedBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-synced"); dom.contentEditable = "false"; dom.dataset.syncId = node.attrs.id;
      const at = () => { const pos = getPos(); const n = typeof pos === "number" ? editor.state.doc.nodeAt(pos) : null; return n && n.type === node.type ? { pos, n } : null; };
      const handle = mountSyncedBlock(dom, node.attrs.id, {
        isEditable: () => editor.isEditable,
        // unsync: this page gets its own copy of the content
        unsync: (doc) => { const a = at(); if (a) editor.chain().focus().insertContentAt({ from: a.pos, to: a.pos + a.n.nodeSize }, doc.content).run(); },
        remove: () => { const a = at(); if (!a) return; editor.chain().focus().deleteRange({ from: a.pos, to: a.pos + a.n.nodeSize }).run(); cx.toast("Removed from this page – the block itself is kept", { action: { label: "Undo", fn: () => editor.commands.undo() } }); },
      });
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { return n.type === node.type && n.attrs.id === node.attrs.id; }, destroy() { handle.destroy(); } };
    };
  },
});

// ---------------------------------------------------------------- DC check chip
export const withDcCheck = (DcCheck) => DcCheck.extend({
  addNodeView() {
    return ({ node, editor }) => {
      const dom = el("span", "cx-dcchip"); dom.contentEditable = "false";
      const draw = (n) => {
        const c = cx.dcChecks.get(n.attrs.id); dom.dataset.dcCheck = n.attrs.id; dom.classList.toggle("is-dead", !c);
        dom.innerHTML = c ? `<span class="cx-dcchip-ico">${iconHtml(":d20:")}</span><span class="cx-dcchip-label">${esc(DCM.labelOf(c))}</span><span class="cx-dcchip-meta">${esc(DCM.describe(c).split(" · ").slice(1).join(" · "))}</span>` : `<span class="cx-dcchip-ico">🎯</span><span class="cx-dcchip-label">deleted check</span>`;
      };
      draw(node); const off = cx.on((w) => { if (w === "dcchecks") draw(node); });
      dom.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openDcPopover(dom, node.attrs.id, { canEdit: editor.isEditable }); });
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; draw(n); return true; }, stopEvent: (e) => e.type === "mousedown" || e.type === "click", destroy() { off(); } };
    };
  },
});

// ---------------------------------------------------------------- formula element: number boxes + live result (the formula is a preset, see src/formula.js)
export const withFormula = (FormulaCalc) => FormulaCalc.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("span", "cx-fx"); dom.contentEditable = "false"; let sig = null, timer = null, selEl = null, out = null; const inputs = new Map();
      const preset = () => cx.formula(node.attrs.formulaId);
      const sigOf = (p) => (p ? JSON.stringify([p.id, p.name, p.expr, p.vars.map((v) => v.name), p.select && [p.select.label, p.select.options.map((o) => [o.id, o.name])]]) : "dead");
      const lang = () => cx.settings.contentLang || navigator.language || "en";
      const held = () => { const p = preset(); const o = {}; if (!p) return o; for (const v of p.vars) { const n = FX.parseNum((node.attrs.values || {})[v.name]); if (n != null) o[v.name] = n; } return o; };
      /** what the boxes say right now (an empty box = the preset's default) */
      const typed = () => { const o = {}; for (const [name, inp] of inputs) { const n = FX.parseNum(inp.value); if (n != null) o[name] = n; } return o; };
      const choice = () => (selEl ? selEl.value : node.attrs.choice || "");
      const commit = () => { clearTimeout(timer); timer = null; const p = preset(); if (!p) return; const values = typed(), c = choice(); setAttrs(editor, getPos, { values, choice: c, text: shownText(p, values, c) }); };
      const later = () => { clearTimeout(timer); timer = setTimeout(commit, 350); };
      const show = (values) => { const p = preset(); const r = evalPreset(p, values, choice()); out.textContent = r.ok ? r.out : "–"; dom.classList.toggle("is-err", !r.ok); dom.title = r.ok ? `${p.name}: ${FX.exprOf(p, choice())}` : `${p.name}: ${r.error}`; };
      const menu = (x, y) => popMenu(x, y, [{ head: (preset() || {}).name || "Formula" },
        ...(preset() ? [{ label: "Edit formula…", fn: () => openFormulaEditor(node.attrs.formulaId) }] : []),
        { label: preset() ? "Use another formula…" : "Pick a formula…", fn: async () => { const id = await pickFormula({ title: "Which formula should this use?" }); if (!id) return; const p = cx.formula(id); if (!p) return; const old = held(); const values = { ...defaultValues(p), ...Object.fromEntries(Object.entries(old).filter(([k]) => p.vars.some((v) => v.name === k))) }; const c = p.select ? FX.activeOption(p, node.attrs.choice).id : ""; setAttrs(editor, getPos, { formulaId: id, values, choice: c, text: shownText(p, values, c) }); } },
        ...(preset() ? [{ label: "Copy the result", fn: () => navigator.clipboard && navigator.clipboard.writeText(out.textContent) }] : []),
        { label: "Remove", fn: () => { const pos = getPos(); if (typeof pos === "number") editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run(); } }]);
      const build = () => {
        const p = preset(); inputs.clear(); selEl = null; dom.classList.toggle("is-dead", !p);
        if (!p) { sig = "dead"; dom.innerHTML = `<button type="button" class="cx-fx-name">formula deleted</button>`; dom.querySelector(".cx-fx-name").onclick = (e) => menu(e.clientX, e.clientY); out = el("b"); return; }
        sig = sigOf(p);
        const sel = p.select ? `<label class="cx-fx-v cx-fx-sel">${p.select.label ? `<small>${esc(p.select.label)}</small>` : ""}<select data-sel>${p.select.options.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select></label>` : "";
        dom.innerHTML = `<button type="button" class="cx-fx-name" title="Edit or change the formula">${esc(p.name)}</button>${sel}${p.vars.map((v) => `<label class="cx-fx-v"><small>${esc(v.name)}</small><input data-v="${esc(v.name)}" inputmode="decimal" autocomplete="off" spellcheck="false"></label>`).join("")}<span class="cx-fx-eq">=</span><b class="cx-fx-out"></b>`;
        out = dom.querySelector(".cx-fx-out"); dom.querySelector(".cx-fx-name").onclick = (e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 4); };
        selEl = dom.querySelector("select[data-sel]"); if (selEl) selEl.addEventListener("change", () => { show(typed()); commit(); });
        dom.querySelectorAll("input[data-v]").forEach((inp) => {
          inputs.set(inp.dataset.v, inp); const grow = () => { inp.style.width = Math.max(3, inp.value.length + 1.5) + "ch"; };
          inp.addEventListener("input", () => { grow(); show(typed()); later(); }); inp.addEventListener("change", commit); inp.addEventListener("blur", () => { if (timer) commit(); });
          inp.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); inp.blur(); editor.commands.focus(); }
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); const cur = FX.parseNum(inp.value); const base = cur == null ? (p.vars.find((v) => v.name === inp.dataset.v) || {}).def || 0 : cur; const step = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === "ArrowUp" ? 1 : -1); inp.value = String(Math.round((base + step) * 1000) / 1000).replace(".", FX.formatNumber(1.5, lang()).includes(",") ? "," : "."); grow(); show(typed()); later(); }
          });
        });
      };
      const refresh = () => {
        const p = preset(); if (!p) return; const h = held();
        if (selEl) selEl.value = FX.activeOption(p, node.attrs.choice).id;
        for (const [name, inp] of inputs) { const v = p.vars.find((x) => x.name === name); inp.placeholder = FX.formatNumber(v.def, lang()); if (document.activeElement !== inp) { inp.value = h[name] != null ? FX.formatNumber(h[name], lang()) : ""; inp.style.width = Math.max(3, inp.value.length + 1.5) + "ch"; } }
        show(document.activeElement && [...inputs.values()].includes(document.activeElement) ? typed() : h);
      };
      build(); refresh();
      dom.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); menu(e.clientX, e.clientY); });
      const off = cx.on((w) => { if (w === "formulas") { if (sigOf(preset()) !== sig) build(); refresh(); } });
      return {
        dom, ignoreMutation: () => true,
        stopEvent: (e) => !!(e.target && e.target.closest && e.target.closest("input, button, select")),
        update(n) { if (n.type !== node.type) return false; node = n; if (sigOf(preset()) !== sig) build(); refresh(); return true; },
        destroy() { off(); clearTimeout(timer); },
      };
    };
  },
});

// ---------------------------------------------------------------- culture reference (link to culture lore, full text on hover)
export const withCultureRef = (CultureRef) => CultureRef.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = el("a", "cx-cref"); dom.href = "#"; dom.contentEditable = "false";
      const draw = (n) => { const it = loreItem(n.attrs.id); dom.dataset.cultureRef = n.attrs.id; dom.classList.toggle("is-dead", cx.lore.loaded && cx.lore.full && !it && !String(n.attrs.id).startsWith("sec:")); dom.textContent = (it && it.kind === "entry" ? it.title : null) || n.attrs.title || "Culture lore"; };
      draw(node); attachLoreHover(dom, () => node.attrs.id);
      const off = cx.on((w) => { if (w === "lore") draw(node); });
      dom.addEventListener("click", (e) => { e.preventDefault(); cx.openPage("lore:" + node.attrs.id, { newTab: e.ctrlKey || e.metaKey }); });
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; draw(n); return true; }, stopEvent: (e) => e.type === "click", destroy() { off(); } };
    };
  },
});

// ---------------------------------------------------------------- stat block
export const withStatBlock = (StatBlock) => StatBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-statblock"); dom.contentEditable = "false";
      const isNew = !!(node.attrs.data && node.attrs.data.__new); // a block just inserted from the slash menu opens in edit mode
      const h = mountStatBlock(dom, {
        get: () => node.attrs.data, editable: () => editor.isEditable,
        startEditing: () => isNew,
        set: (data) => setAttrs(editor, getPos, { data }),
        remove: () => { const p = getPos(); if (typeof p !== "number") return; const n = editor.state.doc.nodeAt(p); if (!n) return; editor.chain().focus().deleteRange({ from: p, to: p + n.nodeSize }).run(); cx.toast("Stat block deleted", { action: { label: "Undo", fn: () => editor.commands.undo() } }); },
      });
      if (isNew) setTimeout(() => { try { setAttrs(editor, getPos, { data: SB.normalize(node.attrs.data) }); } catch (e) { /* the block may be gone already */ } }, 0);
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; node = n; h.update(n.attrs.data); return true; }, destroy() { h.destroy(); } };
    };
  },
});

// ---------------------------------------------------------------- battle encounter + encounter collection blocks
const ownerOf = (editor) => (editor.options && editor.options.cxOwner) || (cx.currentPageId && cx.currentPageId()) || null;
const dataBlock = (cls, mount) => (Base) => Base.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", cls); dom.contentEditable = "false";
      const h = mount(dom, { data: () => node.attrs.data, editable: () => editor.isEditable, set: (data) => setAttrs(editor, getPos, { data }), pageId: () => ownerOf(editor) });
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; node = n; h.update(); return true; }, destroy() { h.destroy(); } };
    };
  },
});
export const withBattleBlock = dataBlock("cx-battle", mountBattleBlock);
export const withEncounterSet = dataBlock("cx-encset", mountEncounterSet);

// ---------------------------------------------------------------- timeline block (events of this page)
export const withTimelineBlock = (TimelineBlock) => TimelineBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-tlblock"); dom.contentEditable = "false";
      const h = mountTimelineBlock(dom, { attrs: () => node.attrs, editable: () => editor.isEditable, setAttrs: (patch) => setAttrs(editor, getPos, patch) });
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; node = n; h.redraw(); return true; }, destroy() { h.destroy(); } };
    };
  },
});

// ---------------------------------------------------------------- timeline event written in place
export const withTimelineEvent = (TimelineEvent) => TimelineEvent.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = el("div", "cx-tle"); dom.contentEditable = "false";
      const io = { attrs: () => node.attrs, editable: () => editor.isEditable, sort: () => sortTimelineBlocks(editor),
        remove: () => { const pos = getPos(); if (typeof pos === "number") editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize)); } };
      const h = mountTimelineEvent(dom, io);
      return { dom, stopEvent: () => true, ignoreMutation: () => true, update(n) { if (n.type !== node.type) return false; node = n; h.redraw(); return true; }, destroy() { h.destroy(); } };
    };
  },
});
