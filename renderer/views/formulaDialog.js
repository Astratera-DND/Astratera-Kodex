/**
 * Formulas in the UI: the editor (name, formula with autocomplete, variables with defaults, live test) and the picker of the saved presets.
 * Engine: src/formula.js. The presets live in the workspace settings (`cx.formulas()`); a text element only points at one.
 */
import * as FX from "../../src/formula.js";
import { cx, esc, confirmBox } from "../cx.js";

const lang = () => cx.settings.contentLang || (typeof navigator !== "undefined" ? navigator.language : "en");
export const fmt = (v) => FX.formatNumber(v, lang());

/**
 * Autocomplete for a single-line formula box: a list under the caret word with functions, variables and the ", maximal 5" clauses.
 * ↑ ↓ choose, Tab / Enter take, Esc closes, Ctrl+Space opens it on an empty word. `getVars()` = the current variable names.
 */
export function attachFormulaInput(input, getVars, { onChange = () => {} } = {}) {
  const host = input.parentElement; host.classList.add("cx-fx-acwrap");
  const box = document.createElement("div"); box.className = "cx-fx-ac"; box.hidden = true; host.appendChild(box);
  let cur = { from: 0, to: 0, items: [] }, at = 0;
  const close = () => { box.hidden = true; cur = { from: 0, to: 0, items: [] }; };
  const draw = () => {
    box.innerHTML = cur.items.map((it, i) => `<div class="cx-fx-ac-it${i === at ? " is-on" : ""}" data-i="${i}"><b>${esc(it.label)}</b><span>${esc(it.hint || "")}</span></div>`).join("");
    box.hidden = !cur.items.length; box.style.top = input.offsetTop + input.offsetHeight + 2 + "px"; box.style.left = input.offsetLeft + "px"; box.style.minWidth = Math.min(input.offsetWidth, 420) + "px";
  };
  const open = (force = false) => { cur = FX.suggest(input.value, input.selectionStart, getVars(), { ctrl: force }); at = 0; draw(); };
  const take = (i) => {
    const it = cur.items[i]; if (!it) return; const v = input.value; const pos = cur.from + it.insert.length;
    input.value = v.slice(0, cur.from) + it.insert + v.slice(cur.to); input.setSelectionRange(pos, pos); close(); onChange(); input.focus();
    if (it.kind === "fn") open(true); // after "max(" the variables are next
  };
  input.addEventListener("input", () => { open(); onChange(); });
  input.addEventListener("click", close); input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("keydown", (e) => {
    if (e.key === " " && e.ctrlKey) { e.preventDefault(); open(true); return; }
    if (box.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); at = (at + 1) % cur.items.length; draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); at = (at - 1 + cur.items.length) % cur.items.length; draw(); }
    else if (e.key === "Tab" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); take(at); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  });
  box.addEventListener("mousedown", (e) => { e.preventDefault(); const it = e.target.closest(".cx-fx-ac-it"); if (it) take(Number(it.dataset.i)); });
  return { close };
}

/** The formula editor. `id` = edit that preset, null = a new one. Resolves the saved preset (or null when cancelled / deleted). */
export function openFormulaEditor(id = null, { seed = null } = {}) {
  return new Promise((resolve) => {
    const old = id ? cx.formula(id) : null; const src = old || (seed ? FX.normalizePreset(seed) : null);
    const st = { name: src ? src.name : "", expr: src ? src.expr : "", vars: src ? src.vars.map((v) => ({ ...v })) : [], useSel: !!(src && src.select), sel: src && src.select ? { label: src.select.label, options: src.select.options.map((o) => ({ ...o })) } : { label: "", options: [] } };
    if (!src) st.name = "";
    const nextOptId = () => { const used = new Set(st.sel.options.map((o) => o.id)); let k = st.sel.options.length + 1; while (used.has("o" + k)) k++; return "o" + k; };
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<form class="cx-modal cx-ev cx-fx-dlg"><div class="cx-modal-title">${old ? "Edit formula" : "New formula"}</div>
      <label class="cx-sb-f"><span>Name</span><input class="cx-input" name="name" placeholder="e.g. Rest days" value="${esc(st.name)}"></label>
      <label class="cx-fx-selopt"><input type="checkbox" name="usesel"${st.useSel ? " checked" : ""}> <span>A dropdown in the text picks the formula</span> <span class="cx-dim">– each choice gets its own formula</span></label>
      <div class="cx-fx-single"><div class="cx-sb-f cx-fx-exprf"><span>Formula</span><div class="cx-fx-exprwrap"><input class="cx-input cx-fx-expr" name="expr" spellcheck="false" autocomplete="off" placeholder="8 + RF + Etappen - 4" value="${esc(st.expr)}"></div></div><div class="cx-fx-status"></div></div>
      <div class="cx-fx-multi"><label class="cx-sb-f"><span>Dropdown label <span class="cx-dim">(optional, shown small in front of it)</span></span><input class="cx-input" name="sellabel" placeholder="e.g. Terrain" value="${esc(st.sel.label)}"></label><div class="cx-fx-opts"></div></div>
      <div class="cx-fx-vars-h"><b>Variables</b> <span class="cx-dim">– the numbers you type in each time (shared by all choices). The default is used until you do.</span></div>
      <div class="cx-fx-vars"></div>
      <div class="cx-fx-found"></div>
      <div class="cx-dim cx-fx-help">Write it like you would on paper: <code>+ − × ÷ ^ %</code>, brackets, <code>3 (x − 4)</code> means 3 × (x − 4). Functions: <code>max min clamp round floor ceil abs sqrt pow avg sum if</code> – separate the values with <code>;</code>. A limit after a comma: <code>DriftDays ÷ 3, maximal 5</code> / <code>minimal 2</code> / <code>gerundet</code>. Ctrl+Space shows the suggestions. Use <code>.</code> for decimals.</div>
      <div class="cx-modal-actions">${old ? `<button type="button" class="cx-btn cx-btn-danger-ghost" data-act="delete">Delete formula…</button>` : ""}<span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary" data-act="save">Save</button></div></form>`;
    const f = wrap.querySelector("form"), exprIn = f.elements.expr, nameIn = f.elements.name, selBox = f.elements.usesel, labelIn = f.elements.sellabel, status = wrap.querySelector(".cx-fx-status"), varsBox = wrap.querySelector(".cx-fx-vars"), found = wrap.querySelector(".cx-fx-found"), optsBox = wrap.querySelector(".cx-fx-opts"), saveBtn = wrap.querySelector('[data-act="save"]');
    const single = wrap.querySelector(".cx-fx-single"), multi = wrap.querySelector(".cx-fx-multi");
    const done = (v) => { wrap.remove(); resolve(v); };
    const varNames = () => st.vars.map((v) => v.name).filter(Boolean);
    const varProblem = (v, i) => { const e = FX.badVarName(v.name); if (e) return e; return st.vars.some((o, j) => j !== i && FX.fold(o.name) === FX.fold(v.name)) ? "There is already a variable with this name" : ""; };
    /** state of one formula text: { html, bad, unknown:[{key,label}] } */
    const judge = (expr, extra = {}) => {
      const c = FX.compile(expr, { vars: varNames() });
      if (!String(expr).trim()) return { html: `<span class="cx-dim">Write the formula.</span>`, bad: true, unknown: [] };
      if (!c.ok) return { html: `<span class="cx-fx-err">✗ ${esc(c.error.msg)}</span>`, bad: true, unknown: [] };
      if (c.unknown.length) return { html: `<span class="cx-fx-err">✗ ${esc(c.unknown.map((u) => u.label).join(", "))} ${c.unknown.length === 1 ? "is not a variable yet" : "are not variables yet"}</span>`, bad: true, unknown: c.unknown };
      const r = FX.runPreset({ expr, vars: st.vars, ...extra }, {}); return r.ok ? { html: `<span class="cx-fx-okk">= <b>${esc(fmt(r.value))}</b></span> <span class="cx-dim">with the default numbers</span>`, bad: false, unknown: [] } : { html: `<span class="cx-fx-err">✗ ${esc(r.error)}</span>`, bad: true, unknown: [] };
    };

    const refresh = () => {
      st.expr = exprIn.value; st.name = nameIn.value; st.useSel = selBox.checked; st.sel.label = labelIn.value; single.hidden = st.useSel; multi.hidden = !st.useSel;
      const unknown = new Map(); let bad = false;
      if (!st.useSel) { const j = judge(st.expr); status.innerHTML = j.html; bad = j.bad; j.unknown.forEach((u) => unknown.set(u.key, u)); }
      else {
        if (!st.sel.options.length) bad = true; const names = new Set();
        optsBox.querySelectorAll(".cx-fx-opt").forEach((row, i) => { const o = st.sel.options[i]; const j = judge(o.expr); row.querySelector(".cx-fx-ostat").innerHTML = j.html; bad = bad || j.bad; j.unknown.forEach((u) => unknown.set(u.key, u)); const nm = FX.fold(o.name.trim()); const dup = !nm || names.has(nm); names.add(nm); row.classList.toggle("is-bad", dup); row.querySelector('[data-f="oname"]').title = dup ? (nm ? "Two choices have the same name" : "Give the choice a name") : ""; bad = bad || dup; });
      }
      found.innerHTML = unknown.size ? `<span class="cx-dim">Add as variable:</span> ${[...unknown.values()].filter((u) => !FX.badVarName(u.label)).map((u) => `<button type="button" class="cx-btn cx-sb-mini" data-addvar="${esc(u.label)}">+ ${esc(u.label)}</button>`).join(" ")}` : "";
      const varBad = st.vars.some((v, i) => varProblem(v, i)); varsBox.querySelectorAll(".cx-fx-var").forEach((row, i) => { const p = varProblem(st.vars[i], i); row.classList.toggle("is-bad", !!p); row.querySelector('[data-f="name"]').title = p; });
      saveBtn.disabled = bad || varBad || !st.name.trim();
    };
    const drawOpts = () => {
      optsBox.innerHTML = st.sel.options.map((o, i) => `<div class="cx-fx-opt" data-i="${i}"><div class="cx-fx-opt-h"><input class="cx-input" data-f="oname" placeholder="Name of the choice" value="${esc(o.name)}"><button type="button" class="cx-btn cx-sb-mini" data-odel="${i}" title="Remove the choice"${st.sel.options.length < 2 ? " disabled" : ""}>✕</button></div><div class="cx-fx-exprwrap"><input class="cx-input cx-fx-expr" data-f="oexpr" spellcheck="false" autocomplete="off" placeholder="formula for this choice" value="${esc(o.expr)}"></div><div class="cx-fx-ostat"></div></div>`).join("") + `<button type="button" class="cx-btn cx-sb-mini" data-oadd>+ Add choice</button>`;
      optsBox.querySelectorAll(".cx-fx-opt").forEach((row) => { const i = Number(row.dataset.i); row.querySelector('[data-f="oname"]').oninput = (e) => { st.sel.options[i].name = e.target.value; refresh(); }; const ex = row.querySelector('[data-f="oexpr"]'); ex.addEventListener("input", () => { st.sel.options[i].expr = ex.value; refresh(); }); attachFormulaInput(ex, varNames, { onChange: () => { st.sel.options[i].expr = ex.value; refresh(); } }); });
      refresh();
    };
    optsBox.onclick = (e) => { const d = e.target.closest("[data-odel]"); if (d) { st.sel.options.splice(Number(d.dataset.odel), 1); drawOpts(); return; } if (e.target.closest("[data-oadd]")) { st.sel.options.push({ id: nextOptId(), name: "Choice " + (st.sel.options.length + 1), expr: "" }); drawOpts(); const ins = optsBox.querySelectorAll('[data-f="oname"]'); ins[ins.length - 1].select(); } };
    selBox.addEventListener("change", () => { if (selBox.checked && !st.sel.options.length) { st.sel.options = [{ id: "o1", name: "Choice 1", expr: exprIn.value }, { id: "o2", name: "Choice 2", expr: "" }]; drawOpts(); } else if (!selBox.checked && !exprIn.value.trim() && st.sel.options[0]) { exprIn.value = st.sel.options[0].expr; } refresh(); });
    labelIn.addEventListener("input", refresh);
    const drawVars = () => {
      varsBox.innerHTML = st.vars.map((v, i) => `<div class="cx-fx-var" data-i="${i}"><input class="cx-input" data-f="name" placeholder="Name" value="${esc(v.name)}" spellcheck="false"><label class="cx-dim">default <input class="cx-input cx-fx-def" data-f="def" inputmode="decimal" value="${esc(String(v.def))}"></label><button type="button" class="cx-btn cx-sb-mini" data-del="${i}" title="Remove the variable">✕</button></div>`).join("") + `<button type="button" class="cx-btn cx-sb-mini" data-add>+ Add variable</button>`;
      varsBox.querySelectorAll(".cx-fx-var").forEach((row) => { const i = Number(row.dataset.i); row.querySelector('[data-f="name"]').oninput = (e) => { st.vars[i].name = e.target.value.trim(); refresh(); }; row.querySelector('[data-f="def"]').oninput = (e) => { const n = FX.parseNum(e.target.value); st.vars[i].def = n == null ? 0 : n; refresh(); }; });
      refresh();
    };
    varsBox.onclick = (e) => { const d = e.target.closest("[data-del]"); if (d) { st.vars.splice(Number(d.dataset.del), 1); drawVars(); return; } if (e.target.closest("[data-add]")) { st.vars.push({ name: "", def: 0 }); drawVars(); const ins = varsBox.querySelectorAll('[data-f="name"]'); ins[ins.length - 1].focus(); } };
    found.onclick = (e) => { const b = e.target.closest("[data-addvar]"); if (!b) return; st.vars.push({ name: b.dataset.addvar, def: 0 }); drawVars(); };
    attachFormulaInput(exprIn, varNames, { onChange: refresh }); nameIn.addEventListener("input", refresh); exprIn.addEventListener("input", refresh);
    f.onsubmit = async (e) => { e.preventDefault(); if (saveBtn.disabled) return; const select = st.useSel ? { label: st.sel.label.trim(), options: st.sel.options.map((o) => ({ id: o.id, name: o.name.trim(), expr: o.expr.trim() })) } : null; const saved = await cx.saveFormula({ id: old ? old.id : "", name: st.name.trim(), expr: (select ? select.options[0].expr : st.expr).trim(), vars: st.vars, select }); done(saved); };
    wrap.querySelector('[data-act="cancel"]').onclick = () => done(null);
    const del = wrap.querySelector('[data-act="delete"]'); if (del) del.onclick = async () => { if (!(await confirmBox({ title: `Delete “${old.name}”?`, body: "Text elements that use it will show “formula deleted” until you point them at another one.", ok: "Delete", danger: true }))) return; await cx.deleteFormula(old.id); done(null); };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); drawVars(); if (st.useSel) drawOpts(); (old ? exprIn : nameIn).focus();
  });
}

/** Choose one of the saved formulas (or make a new one). Resolves its id, or null when cancelled. */
export function pickFormula({ title = "Which formula?" } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker cx-fx-pick"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" placeholder="Search…"><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let rows = [], idx = 0;
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const q = input.value.trim().toLowerCase(); const all = cx.formulas();
      rows = [{ id: "@new", name: "＋ New formula…", sub: "" }, ...all.map((f) => ({ id: f.id, name: f.name, sub: f.select ? f.select.options.length + " choices: " + f.select.options.map((o) => o.name).join(", ") : f.expr })).filter((r) => !q || (r.name + " " + r.sub).toLowerCase().includes(q))];
      if (idx >= rows.length) idx = rows.length - 1;
      list.innerHTML = rows.map((r, i) => `<div class="cx-picker-it${i === idx ? " is-on" : ""}" data-i="${i}"><span class="cx-picker-t">${esc(r.name)}</span>${r.sub ? `<span class="cx-picker-sub">${esc(r.sub)}</span>` : ""}${r.id !== "@new" ? `<button type="button" class="cx-btn cx-sb-mini" data-edit="${esc(r.id)}" title="Edit this formula">✎</button>` : ""}</div>`).join("");
    };
    const choose = async (i) => { const r = rows[i]; if (!r) return; if (r.id === "@new") { wrap.style.display = "none"; const s = await openFormulaEditor(null); if (s) return done(s.id); wrap.style.display = ""; input.focus(); draw(); return; } done(r.id); };
    list.addEventListener("click", async (e) => { const ed = e.target.closest("[data-edit]"); if (ed) { e.stopPropagation(); wrap.style.display = "none"; await openFormulaEditor(ed.dataset.edit); wrap.style.display = ""; draw(); return; } const it = e.target.closest(".cx-picker-it"); if (it) choose(Number(it.dataset.i)); });
    input.addEventListener("input", () => { idx = 0; draw(); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(rows.length - 1, idx + 1); draw(); } else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); } else if (e.key === "Enter") { e.preventDefault(); choose(rows.length > 1 && input.value.trim() ? 1 : idx); } });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    document.body.appendChild(wrap); draw(); input.focus();
  });
}

/** A fresh element's numbers: the defaults of the preset. */
export const defaultValues = (preset) => Object.fromEntries(preset.vars.map((v) => [v.name, v.def]));

/** What a preset says for the numbers an element holds: { ok, out (shown number), value } or { ok:false, error }. */
export function evalPreset(preset, values, choice = "") { const r = FX.runPreset(preset, values, choice); return r.ok ? { ok: true, value: r.value, out: fmt(r.value) } : { ok: false, error: r.error }; }
/** The text kept in the document for search / export: "Rest days: 12". */
export function shownText(preset, values, choice = "") { const o = FX.activeOption(preset, choice); const nm = o ? `${preset.name} (${o.name})` : preset.name; const r = evalPreset(preset, values, choice); return r.ok ? `${nm}: ${r.out}` : nm; }

/** Slash menu / Alt: pick (or make) a formula and put the element at the cursor. */
export async function insertFormula(editor) {
  const id = await pickFormula({ title: "Insert a formula" }); if (!id) return editor.commands.focus();
  const p = cx.formula(id); if (!p) return editor.commands.focus(); const values = defaultValues(p); const choice = p.select ? p.select.options[0].id : "";
  editor.chain().focus().insertContent([{ type: "formula", attrs: { formulaId: id, values, choice, text: shownText(p, values, choice) } }, { type: "text", text: " " }]).run();
}
