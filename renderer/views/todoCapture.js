/**
 * Quick to-do. One compact editor, a destination line ("→ List › Group") and a few chips with the places you used lately.
 *  Enter asks WHERE (the suggestion – the place used last / the Inbox – is already highlighted: Enter again saves, or type a few letters: "s14 mu"), then the box stays open for the next one
 *  Shift+Enter new line · Ctrl+Enter saves in the suggested place and closes · Esc closes · Tab picks the place without saving
 *  Alt+1…5: save in one of the recent places right away · a trailing "!" "!!" "!!!" = priority steps
 *  A second press of the shortcut links the page that is open in Kodex.
 * The place you used last stays selected for 30 minutes, then the Inbox is the default again.
 * Used by the in-app overlay (Alt+T) and by the small always-on-top window (global hotkey, also while Kurator has focus).
 */
import { cx, esc } from "../cx.js";
import * as TD from "../../src/todos.js";
import { matches, labelOf } from "../shortcuts.js";
import { mountMiniEditor } from "./idea-editor.js";
import { fromDoc, bang, withMention } from "./todoRich.js";

const STICKY_MS = 30 * 60 * 1000;
const KEY = "cx.todo.dest";
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && typeof v === "object" ? { usage: v.usage || {}, last: v.last || null } : { usage: {}, last: null }; } catch { return { usage: {}, last: null }; } };
const store = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } };
const labelOfDest = (d) => d.path.join(" › ");

/**
 * @param host        element to fill
 * @param getCurrent  () => {id, title} | null | Promise – the page open in Kodex (for the "link this page" tap)
 * @param startKey    destination key to start with (e.g. the list shown in the To-do view); otherwise the sticky place, otherwise the Inbox
 * @param onClose     ({ saved, label }) => void
 */
export function mountTodoCapture(host, { getCurrent, startKey = null, onClose = () => {} }) {
  host.innerHTML = `<div class="cx-cap cx-tcap"><div class="cx-cap-head"><span class="cx-cap-title">☑ Quick to-do</span><span class="cx-tcap-prio"></span><button type="button" class="cx-chip cx-tcap-link" data-link hidden></button><button type="button" class="cx-link" data-close title="Close (Esc)">✕</button></div>
    <div class="cx-cap-ed cx-tcap-ed"></div>
    <div class="cx-tcap-dest"><span class="cx-dim">→</span><button type="button" class="cx-tcap-cur" data-pick title="Choose the place (Tab)"></button></div>
    <div class="cx-tcap-chips"></div>
    <div class="cx-cap-hint"></div>
    <div class="cx-cap-pick cx-tcap-pickbox" hidden><input class="cx-input" placeholder="Where? A few letters of each part, e.g. s14 mu" spellcheck="false"><div class="cx-tcap-res"></div></div></div>`;
  const edHost = host.querySelector(".cx-tcap-ed"), curBtn = host.querySelector(".cx-tcap-cur"), chips = host.querySelector(".cx-tcap-chips"), hint = host.querySelector(".cx-cap-hint");
  const prioEl = host.querySelector(".cx-tcap-prio"), linkBtn = host.querySelector("[data-link]"), pickBox = host.querySelector(".cx-tcap-pickbox"), pickIn = pickBox.querySelector("input"), res = host.querySelector(".cx-tcap-res");
  let closed = false, pickMode = "choose", pendingLines = null, linkPage = false, current = null, destKey = null, note = "", noteTimer = null, hits = [], sel = 0, saving = false;
  let mem = load();

  const dests = () => TD.destinations(cx.todos);
  const destOf = (key) => dests().find((d) => d.key === key) || null;
  const initial = () => { const ds = dests(); const want = startKey || (mem.last && Date.now() - mem.last.at < STICKY_MS ? mem.last.key : null); return (ds.find((d) => d.key === want) || ds[0]).key; };
  const recents = () => { const ds = dests(); return Object.entries(mem.usage).filter(([k]) => ds.some((d) => d.key === k)).sort((a, b) => (b[1].last || 0) - (a[1].last || 0)).slice(0, 5).map(([k]) => ds.find((d) => d.key === k)); };

  const draw = () => {
    if (!destKey || !destOf(destKey)) destKey = initial(); const d = destOf(destKey);
    curBtn.textContent = labelOfDest(d); curBtn.title = "Choose the place (Tab)";
    const rec = recents();
    chips.innerHTML = rec.map((r, i) => `<button type="button" class="cx-chip${r.key === destKey ? " is-on" : ""}" data-key="${esc(r.key)}" title="${esc(labelOfDest(r))} (Alt+${i + 1})"><span class="cx-tcap-n">${i + 1}</span>${esc(r.path[r.path.length - 1])}${r.path.length > 1 ? `<span class="cx-dim"> · ${esc(r.path[0])}</span>` : ""}</button>`).join("");
    chips.querySelectorAll("[data-key]").forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); chooseOrSave(b.dataset.key); }));
    linkBtn.hidden = !current; linkBtn.classList.toggle("is-on", linkPage); linkBtn.textContent = current ? "🔗 " + (current.title || "Untitled") : "";
    hint.textContent = note || `Enter = where to? (Enter again saves) · Shift+Enter new line · Alt+1–5 save in a recent place · !!! = priority · Ctrl+Enter saves here & closes · ${labelOf("quickTodo")} again links the page`;
    hint.classList.toggle("is-note", !!note);
  };
  const setDest = (key) => { destKey = key; draw(); m.focus(); };
  /** A recent place picked directly: with something typed it saves right there, otherwise it only switches the place. */
  const chooseOrSave = (key) => { destKey = key; if (hasText()) save(false); else { draw(); m.focus(); } };
  const hasText = () => { const b = bang(m.doc()); const r = fromDoc(b.doc, "task"); return !!(r.text || r.doc); };
  const flash = (t) => { note = t; draw(); clearTimeout(noteTimer); noteTimer = setTimeout(() => { note = ""; if (!closed) draw(); }, 2600); };

  // ---- the place picker
  /** mode: "choose" (Tab: just pick the place) · "save" (Enter: pick the place and save the to-do) · "lines" (a pasted list waits for its place) */
  const openPicker = (mode = "choose") => { pickMode = mode; pickBox.hidden = false; pickIn.value = ""; pickIn.placeholder = mode === "choose" ? "Which place? A few letters of each part, e.g. s14 mu" : mode === "lines" ? "Where do these to-dos go? Enter = the highlighted place" : "Where does it go? Enter = the highlighted place, or type a few letters (s14 mu)"; sel = 0; drawPicker(); pickIn.focus(); };
  const closePicker = (back = true) => { pickBox.hidden = true; pendingLines = null; if (back) m.focus(); };
  const drawPicker = () => {
    let r = TD.rankDestinations(dests(), pickIn.value, mem.usage);
    if (!pickIn.value.trim()) { const i = r.findIndex((d) => d.key === destKey); if (i > 0) r = [r[i], ...r.slice(0, i), ...r.slice(i + 1)]; } // nothing typed: the suggestion first
    hits = r.slice(0, 9); sel = Math.min(sel, Math.max(0, hits.length - 1));
    res.innerHTML = hits.map((d, i) => `<div class="cx-cap-pick-it${i === sel ? " is-on" : ""}" data-i="${i}">${d.path.length > 1 ? `<span class="cx-dim">${esc(d.path.slice(0, -1).join(" › "))} › </span>` : ""}<b>${esc(d.path[d.path.length - 1])}</b>${d.key === destKey ? ` <span class="cx-dim">(suggested)</span>` : ""}</div>`).join("") || `<div class="cx-dim cx-tcap-none">No place matches.</div>`;
    res.querySelectorAll("[data-i]").forEach((n) => (n.onmousedown = (e) => { e.preventDefault(); pick(Number(n.dataset.i)); }));
  };
  const pick = (i) => { const d = hits[i]; if (!d) return; const mode = pickMode, lines = pendingLines; pickBox.hidden = true; pendingLines = null; destKey = d.key; if (mode === "save") save(false); else if (mode === "lines" && lines) { saveLines(lines); m.focus(); } else { draw(); m.focus(); } };
  pickIn.addEventListener("input", () => { sel = 0; drawPicker(); });
  pickIn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(hits.length - 1, sel + 1); drawPicker(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); drawPicker(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(sel); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePicker(); }
    else if (e.altKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); const r = recents()[Number(e.key) - 1]; if (r) { const mode = pickMode, lines = pendingLines; pickBox.hidden = true; pendingLines = null; destKey = r.key; if (mode === "save") save(false); else if (mode === "lines" && lines) { saveLines(lines); m.focus(); } else { draw(); m.focus(); } } }
  });
  curBtn.onclick = () => openPicker("choose");
  host.querySelector("[data-close]").onclick = () => close(false);
  linkBtn.onmousedown = (e) => { e.preventDefault(); tap(); };

  // ---- saving
  const place = () => { const d = destOf(destKey) || dests()[0]; return d; };
  const remember = (d) => { const u = mem.usage[d.key] || { n: 0, last: 0 }; mem.usage[d.key] = { n: u.n + 1, last: Date.now() }; mem.last = { key: d.key, at: Date.now() }; store(mem); };
  function save(closeAfter) {
    if (saving || closed) return; const d = place();
    const b = bang(m.doc()); let doc = b.doc; if (linkPage && current) doc = withMention({ doc }, current.id);
    const r = fromDoc(doc, "task"); if (!r.text && !r.doc) { flash("Nothing to save yet"); return; }
    saving = true;
    cx.todoOps([{ op: "put", coll: "items", value: { id: TD.newId("i"), list: d.list, group: d.group, text: r.text, doc: r.doc, type: r.type, prio: b.prio, level: 0 } }]);
    remember(d); m.clear(); updatePrio(); saving = false;
    const label = `Saved → ${labelOfDest(d)}${b.prio ? " " + "▲".repeat(b.prio) : ""}`;
    if (closeAfter) { close(true, label); return; }
    linkPage = false; flash("✓ " + label); m.focus();
  }
  function saveLines(text) { // a pasted list: one to-do per line, in the chosen place
    const parsed = TD.parsePaste(text); if (!parsed.length) return; const d = place();
    cx.todoOps(parsed.map((p) => ({ op: "put", coll: "items", value: { id: TD.newId("i"), list: d.list, group: d.group, text: p.text, type: p.type, done: p.done, level: p.level } })));
    remember(d); flash(`✓ ${parsed.length} to-do${parsed.length === 1 ? "" : "s"} → ${labelOfDest(d)}`);
  }
  function close(saved, label = "") { if (closed) return; closed = true; clearTimeout(noteTimer); try { m.destroy(); } catch { /* gone */ } onClose({ saved: !!saved, label }); }
  function tap() { if (!current) { flash("No page is open in Kodex"); return; } linkPage = !linkPage; draw(); m.focus(); }
  const updatePrio = () => { const p = m && m.doc ? bang(m.doc()).prio : 0; prioEl.textContent = p ? "▲".repeat(p) : ""; prioEl.title = p ? "Priority raised by " + p : ""; prioEl.hidden = !p; };

  const menuOpen = () => [...document.querySelectorAll(".cx-menu")].some((n) => n.isConnected && n.style.display !== "none" && !n.hidden && n.offsetParent !== null);
  const inList = (ed) => { const { $from } = ed.state.selection; for (let dd = $from.depth; dd > 0; dd--) if (["listItem", "taskItem", "codeBlock"].includes($from.node(dd).type.name)) return true; return false; };
  const m = mountMiniEditor(edHost, {
    placeholder: "To-do…  (! raises, @ links a page, / for blocks)", onUpdate: () => updatePrio(),
    onKey: (e) => {
      if (e.isComposing) return false; const ed = m.editor;
      if (matches(e, "quickTodo")) { if (e.defaultPrevented) return true; e.preventDefault(); tap(); return true; }
      if (menuOpen()) return false; // the slash / @ menu owns Enter, Tab and Esc
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); const r = recents()[Number(e.key) - 1]; if (r) chooseOrSave(r.key); return true; }
      if (e.key === "Enter") { if (e.ctrlKey || e.metaKey) { e.preventDefault(); save(true); return true; } if (e.shiftKey) { if (inList(ed)) return false; e.preventDefault(); ed.commands.splitBlock(); return true; } if (inList(ed)) return false; e.preventDefault(); if (hasText()) openPicker("save"); else flash("Nothing to save yet"); return true; }
      if (e.key === "Escape") { e.preventDefault(); close(false); return true; }
      if (e.key === "Tab" && !e.shiftKey && !inList(ed)) { e.preventDefault(); openPicker("choose"); return true; }
      return false;
    },
  });
  edHost.addEventListener("paste", (e) => { const txt = (e.clipboardData || window.clipboardData).getData("text"); if (txt && /\n/.test(txt.trim()) && !(e.clipboardData.files && e.clipboardData.files.length)) { e.preventDefault(); e.stopPropagation(); pendingLines = txt; openPicker("lines"); pendingLines = txt; } }, true);

  Promise.resolve(getCurrent ? getCurrent() : null).then((c) => { current = c && c.id ? c : null; draw(); }).catch(() => {});
  const off = cx.on((w) => { if (w === "todos" && !closed) draw(); });
  cx.refreshTodos().then(() => { if (!closed) { destKey = null; draw(); } }).catch(() => {});
  draw(); updatePrio(); m.focus();
  return {
    tap, close: () => close(false), focus: () => { if (!pickBox.hidden) pickIn.focus(); else m.focus(); },
    destroy: () => { off(); },
  };
}
