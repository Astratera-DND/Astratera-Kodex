/**
 * Settings dialog: (1) the shortcut editor – every app shortcut from the SHORTCUTS table, click "Change" and press the new keys;
 * (2) the section roles / page templates editor – the roles a page's sections can have and which sections a new page of each type starts with.
 * Everything is written to codex.json (`shortcuts`, `sectionRoles`, `sectionTemplates`) as differences to the built-in defaults, so a reset removes the entry.
 */
import { cx, api, esc, TYPES, COLOR_NAMES, confirmBox } from "../cx.js";
import { SHORTCUTS, CATEGORIES, FIXED_KEYS, recording, specsOf, specFromEvent, conflictOf, setShortcut, isCustom, prettySpec } from "../shortcuts.js";
import { ROLES, TEMPLATES } from "../../src/editor/roles.js";
import { pickIcon } from "./iconPicker.js";
import * as ENC from "../../src/encounters.js";

const save = () => api.saveSettings(cx.settings).catch(() => {});
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- roles <-> codex.json
/** The entry to store for a role: the whole role when it is new, only the changed fields when it overrides a built-in one, null when nothing differs. */
export function roleEntry(role) {
  const base = ROLES.find((r) => r.id === role.id);
  if (!base) return { id: role.id, name: role.name, icon: role.icon, color: role.color, aliases: role.aliases || [], ...(role.gm ? { gm: true } : {}) };
  const out = { id: role.id };
  for (const k of ["name", "icon", "color"]) if (role[k] !== base[k]) out[k] = role[k];
  if (!eq(role.aliases || [], base.aliases || [])) out.aliases = role.aliases || [];
  if (!!role.gm !== !!base.gm) out.gm = !!role.gm;
  return Object.keys(out).length > 1 ? out : null;
}
/** Replace (or drop) one role in settings.sectionRoles. */
export function writeRole(role) {
  const list = (cx.settings.sectionRoles || []).filter((r) => r.id !== role.id); const e = roleEntry(role); if (e) list.push(e);
  if (list.length) cx.settings.sectionRoles = list; else delete cx.settings.sectionRoles;
}
export function removeRole(id) {
  const list = (cx.settings.sectionRoles || []).filter((r) => r.id !== id); if (list.length) cx.settings.sectionRoles = list; else delete cx.settings.sectionRoles;
  if (ROLES.some((r) => r.id === id)) return; // a built-in role is only reset, it stays in the templates
  for (const [t, ids] of Object.entries(cx.settings.sectionTemplates || {})) if (ids.includes(id)) writeTemplate(t, ids.filter((x) => x !== id));
}
/** Set the section list of a page type; same as the default (or null) removes the override. */
export function writeTemplate(type, ids) {
  const map = { ...(cx.settings.sectionTemplates || {}) };
  if (!ids || eq(ids, TEMPLATES[type] || [])) delete map[type]; else map[type] = ids;
  if (Object.keys(map).length) cx.settings.sectionTemplates = map; else delete cx.settings.sectionTemplates;
}
export const slugId = (label) => String(label).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ---------------------------------------------------------------- dialog
export function openSettings(tab = "shortcuts") {
  document.querySelector(".cx-settings-wrap")?.remove();
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-settings-wrap";
  wrap.innerHTML = `<div class="cx-modal cx-settings"><div class="cx-set-head"><div class="cx-modal-title">Settings</div><div class="cx-set-tabs"><button type="button" class="cx-chip" data-tab="shortcuts">Shortcuts</button><button type="button" class="cx-chip" data-tab="sections">Sections</button><button type="button" class="cx-chip" data-tab="encounters">Encounters</button><button type="button" class="cx-chip" data-tab="editor">Editor</button><button type="button" class="cx-chip" data-tab="sync">Online sync</button></div><button type="button" class="cx-btn" data-x>Close</button></div><div class="cx-set-body"></div></div>`;
  document.body.appendChild(wrap); const body = wrap.querySelector(".cx-set-body");
  let capturing = null;
  const close = () => { stopCapture(); wrap.remove(); };
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); });
  wrap.querySelector("[data-x]").onclick = close;
  wrap.addEventListener("keydown", (e) => { if (e.key === "Escape" && !capturing) close(); });
  const show = (t) => { stopCapture(); tab = t; wrap.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === t)); (t === "sections" ? renderSections : t === "encounters" ? renderEncounters : t === "editor" ? renderEditor : t === "sync" ? () => import("./sync.js").then((m) => m.renderSyncSettings(body)) : renderShortcuts)(); };
  wrap.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => show(b.dataset.tab)));

  // ---- shortcuts
  function stopCapture() { recording.on = false; if (capturing) { window.removeEventListener("keydown", capturing.fn, true); capturing = null; } }
  let query = "";
  function renderShortcuts() {
    const q = query.trim().toLowerCase();
    const hit = (id) => !q || [SHORTCUTS[id].label, SHORTCUTS[id].cat, prettySpec(specsOf(id).join("|"))].some((t) => String(t).toLowerCase().includes(q));
    const rowHtml = (id) => `<div class="cx-set-row" data-id="${id}"><div class="cx-set-name">${esc(SHORTCUTS[id].label)}</div><div class="cx-set-keys${isCustom(id) ? " is-custom" : ""}"><span class="cx-keys" data-keys>${esc(prettySpec(specsOf(id).join("|")))}</span><span class="cx-set-msg" data-msg></span></div><button type="button" class="cx-btn" data-change>Change</button><button type="button" class="cx-btn cx-btn-ghost" data-reset${isCustom(id) ? "" : " disabled"}>Reset</button></div>`;
    const groups = CATEGORIES.map((c) => ({ c, ids: Object.keys(SHORTCUTS).filter((id) => SHORTCUTS[id].cat === c && hit(id)) })).filter((g) => g.ids.length);
    body.innerHTML = `<div class="cx-set-search"><input class="cx-input" data-q placeholder="Search shortcuts (name, key, category)…" value="${esc(query)}"><button type="button" class="cx-btn" data-reset-all${(cx.settings.shortcuts && Object.keys(cx.settings.shortcuts).length) ? "" : " disabled"}>Reset all</button></div>
      <div class="cx-dim">Click <b>Change</b>, then press the new keys (Ctrl, Alt or a function key is needed). <kbd>Esc</kbd> cancels. Copy, paste, undo and <kbd>Tab</kbd> are fixed. A text-editor key you move stops working on its old keys.</div>
      <div class="cx-set-cats">${groups.length ? groups.map((g) => `<div class="cx-set-cat"><div class="cx-set-h">${esc(g.c)}</div><div class="cx-set-list">${g.ids.map(rowHtml).join("")}</div></div>`).join("") : `<div class="cx-dim">No shortcut matches “${esc(query)}”.</div>`}</div>`;
    const qi = body.querySelector("[data-q]"); qi.oninput = () => { const pos = qi.selectionStart; query = qi.value; renderShortcuts(); const n = body.querySelector("[data-q]"); n.focus(); n.setSelectionRange(pos, pos); };
    body.querySelectorAll(".cx-set-row").forEach((row) => {
      const id = row.dataset.id; const msg = row.querySelector("[data-msg]"); const keys = row.querySelector("[data-keys]");
      row.querySelector("[data-change]").onclick = () => {
        stopCapture(); body.querySelectorAll("[data-msg]").forEach((m) => (m.textContent = ""));
        keys.textContent = "Press the new keys…"; keys.classList.add("is-rec");
        const fn = (e) => {
          e.preventDefault(); e.stopPropagation();
          if (e.key === "Escape") { stopCapture(); renderShortcuts(); return; }
          const r = specFromEvent(e); if (!r) return;
          if (!r.valid) { msg.textContent = "Add Ctrl, Alt or use a function key."; return; }
          const c = conflictOf(r.spec, id);
          if (c) { msg.textContent = c.reserved ? "That one belongs to the text editor." : "Already used for “" + c.label + "”."; return; }
          stopCapture(); setShortcut(id, r.spec); save(); renderShortcuts();
        };
        capturing = { fn }; recording.on = true; window.addEventListener("keydown", fn, true);
      };
      row.querySelector("[data-reset]").onclick = () => { setShortcut(id, null); save(); renderShortcuts(); };
    });
    const all = body.querySelector("[data-reset-all]"); all.onclick = () => { delete cx.settings.shortcuts; save(); renderShortcuts(); };
    // keys that work from anywhere on the computer (desktop app only)
    const cats = body.querySelector(".cx-set-cats"); const glob = document.createElement("div"); glob.className = "cx-set-cat"; glob.hidden = true; cats.appendChild(glob); drawGlobal(glob);
    if (!q) cats.insertAdjacentHTML("beforeend", `<div class="cx-set-cat"><div class="cx-set-h">Inside the tools (fixed)</div><div class="cx-set-fixed">${FIXED_KEYS.map((g) => `<div class="cx-set-fg">${esc(g.group)}</div>${g.rows.map(([k, d]) => `<div class="cx-set-row is-fixed"><div class="cx-set-name">${esc(d)}</div><div class="cx-set-keys"><span class="cx-keys">${esc(k)}</span></div></div>`).join("")}`).join("")}</div></div>`);
  }
  /** Global hotkeys of the desktop app: Electron accelerators in its config file ("CommandOrControl+Alt+I"), shown / recorded like the others ("Ctrl+Alt+I"). */
  const toSpec = (a) => String(a || "").replace(/CommandOrControl|CmdOrCtrl|Control/g, "Ctrl").replace(/Command|Cmd/g, "Ctrl");
  const toAccel = (s) => String(s || "").replace(/^Ctrl\b|(?<=\+)Ctrl\b/g, "CommandOrControl");
  async function drawGlobal(box) {
    let h; try { h = await api.hotkeys(); } catch (e) { return; } if (!h || !h.available || !box.isConnected) return; box.hidden = false;
    const defs = [["idea", "Quick idea from anywhere (also while Kurator has focus)"], ["todo", "Quick to-do from anywhere"]];
    const row = ([k, name]) => `<div class="cx-set-row" data-gk="${k}"><div class="cx-set-name">${esc(name)}</div><div class="cx-set-keys${h[k] !== h.defaults[k] ? " is-custom" : ""}"><span class="cx-keys" data-keys>${esc(h[k] ? prettySpec(toSpec(h[k])) : "off")}</span><span class="cx-set-msg" data-msg></span></div><button type="button" class="cx-btn" data-change>Change</button><button type="button" class="cx-btn cx-btn-ghost" data-off>Off</button><button type="button" class="cx-btn cx-btn-ghost" data-reset${h[k] !== h.defaults[k] ? "" : " disabled"}>Reset</button></div>`;
    box.innerHTML = `<div class="cx-set-h">Desktop app – works from anywhere</div><div class="cx-set-list">${defs.map(row).join("")}</div>`;
    const apply = async (k, accel, msg) => { const r = await api.setHotkeys({ [k]: accel }).catch(() => null); if (r && r.failed && r.failed.includes(k)) { msg.textContent = "That key is taken by another program – pick another one."; } drawGlobal(box); if (r && r.failed && r.failed.includes(k)) setTimeout(() => { const m = box.querySelector(`[data-gk="${k}"] [data-msg]`); if (m) m.textContent = "That key is taken by another program."; }, 50); };
    box.querySelectorAll("[data-gk]").forEach((rw) => {
      const k = rw.dataset.gk; const msg = rw.querySelector("[data-msg]"), keys = rw.querySelector("[data-keys]");
      rw.querySelector("[data-off]").onclick = () => apply(k, "", msg); rw.querySelector("[data-reset]").onclick = () => apply(k, h.defaults[k], msg);
      rw.querySelector("[data-change]").onclick = () => {
        stopCapture(); keys.textContent = "Press the new keys…"; keys.classList.add("is-rec");
        const fn = (e) => { e.preventDefault(); e.stopPropagation(); if (e.key === "Escape") { stopCapture(); drawGlobal(box); return; } const r = specFromEvent(e); if (!r) return; if (!r.valid) { msg.textContent = "Add Ctrl or Alt."; return; } stopCapture(); apply(k, toAccel(r.spec), msg); };
        capturing = { fn }; recording.on = true; window.addEventListener("keydown", fn, true);
      };
    });
  }

  // ---- editor behaviour
  function renderEditor() {
    const on = cx.settings.pasteStatBlocks !== false;
    body.innerHTML = `<div class="cx-set-cols"><div class="cx-set-col" style="max-width:720px"><div class="cx-set-h">Pasting</div>
      <label class="cx-set-check"><input type="checkbox" data-paste-sb${on ? " checked" : ""}> Turn a pasted stat block (D&amp;D Beyond, PDF, book) into a stat block</label>
      <div class="cx-dim">When the copied text reads like a stat block (Armor Class, Hit Points, the six ability scores, Challenge), pasting it adds a real stat block to the Stats section instead of plain text. The message that appears has “Paste as text” if you wanted the text. Without this switch you can still use the slash command “Stat block from text”, or select text and use right-click → Resolve.</div></div></div>`;
    body.querySelector("[data-paste-sb]").onchange = (e) => { if (e.target.checked) delete cx.settings.pasteStatBlocks; else cx.settings.pasteStatBlocks = false; save(); };
  }

  // ---- sections: roles + templates
  let openRole = null, tplType = "npc";
  function renderEncounters() {
    const fields = ENC.fieldsFor(cx.settings); const custom = Array.isArray(cx.settings.encounterFields);
    body.innerHTML = `<div class="cx-set-cols"><div class="cx-set-col" style="max-width:720px"><div class="cx-set-h">Encounter fields</div>
      <div class="cx-dim">Every travel encounter page shows these fields as chips (Environment, Danger …); the library can be grouped by them and the collection picker filters by them. One per line: <code>Name: option, option, …</code> – a <code>*</code> after the name allows several values at once (<code>Environment*: Road, Forest</code>). Values already set on pages are kept even when you remove an option.</div>
      <textarea class="cx-input cx-set-fields" rows="10" spellcheck="false">${esc(ENC.fieldsText(fields))}</textarea>
      <div class="cx-set-actions"><button type="button" class="cx-btn cx-btn-primary" data-ef-save>Save</button>${custom ? `<button type="button" class="cx-btn" data-ef-reset>Reset to default</button>` : ""}<span class="cx-dim" data-ef-msg></span></div></div></div>`;
    body.querySelector("[data-ef-save]").onclick = () => { const list = ENC.parseFields(body.querySelector("textarea").value); if (ENC.fieldsText(list) === ENC.fieldsText(ENC.DEFAULT_FIELDS)) delete cx.settings.encounterFields; else cx.settings.encounterFields = list; save(); renderEncounters(); body.querySelector("[data-ef-msg]").textContent = `Saved · ${list.length} field${list.length === 1 ? "" : "s"}`; };
    const rs = body.querySelector("[data-ef-reset]"); if (rs) rs.onclick = () => { delete cx.settings.encounterFields; save(); renderEncounters(); };
  }
  function renderSections() {
    const roles = cx.roles();
    const chips = (r) => `<span class="cx-tag cx-tag-${r.color || "gray"}">${esc(r.icon || "🏷")} ${esc(r.name || r.id)}</span>`;
    body.innerHTML = `<div class="cx-set-cols">
      <div class="cx-set-col"><div class="cx-set-h">Section roles</div><div class="cx-dim">A role gives a toggle a meaning: it can be found, folded, exported to Kurator and (GM-only) kept from players. <b>Aliases</b> are the titles that are recognised automatically (any language, comma separated; start with = to match the whole title only).</div>
        <div class="cx-set-list" data-roles>${roles.map((r) => roleRow(r)).join("")}</div>
        <div class="cx-modal-actions"><button type="button" class="cx-btn" data-add-role>＋ New role</button></div></div>
      <div class="cx-set-col"><div class="cx-set-h">Page templates</div><div class="cx-dim">The sections “Add template” creates on a new page of this type, in this order.</div>
        <select class="cx-input" data-type>${Object.keys(TYPES).filter((k) => k !== "database").map((k) => `<option value="${k}"${k === tplType ? " selected" : ""}>${esc(TYPES[k].label)}${(cx.settings.sectionTemplates || {})[k] ? " •" : ""}</option>`).join("")}</select>
        <div class="cx-set-list" data-tpl></div></div></div>`;
    wireRoles(); renderTemplate();
  }
  function roleRow(r) {
    const builtin = ROLES.some((x) => x.id === r.id); const changed = builtin && !!roleEntry(r);
    const open = openRole === r.id;
    return `<div class="cx-set-role${open ? " is-open" : ""}" data-role="${esc(r.id)}"><div class="cx-set-role-head" data-toggle><span class="cx-tag cx-tag-${r.color || "gray"}">${esc(r.icon || "🏷")} ${esc(r.name || r.id)}</span>${r.gm ? `<span class="cx-dim">GM-only</span>` : ""}${changed ? `<span class="cx-dim">changed</span>` : ""}${builtin ? "" : `<span class="cx-dim">own</span>`}<span class="cx-dim cx-set-id">${esc(r.id)}</span></div>
      ${open ? `<div class="cx-set-role-body"><label>Name<input class="cx-input" data-f="name" value="${esc(r.name || "")}"></label><label>Icon<input type="hidden" data-f="icon" value="${esc(r.icon || "")}"><button type="button" class="cx-btn cx-set-icobtn" data-pick-icon title="Choose an icon">${esc(r.icon || "🏷")}</button></label><label>Colour<select class="cx-input" data-f="color">${COLOR_NAMES.map((c) => `<option${c === r.color ? " selected" : ""}>${c}</option>`).join("")}</select></label><label class="cx-set-wide">Aliases<input class="cx-input" data-f="aliases" value="${esc((r.aliases || []).join(", "))}"></label><label class="cx-set-check"><input type="checkbox" data-f="gm"${r.gm ? " checked" : ""}> GM-only (hidden from players by default)</label>
        <div class="cx-modal-actions">${builtin ? `<button type="button" class="cx-btn" data-role-reset${changed ? "" : " disabled"}>Reset to default</button>` : `<button type="button" class="cx-btn cx-btn-danger-ghost" data-role-del>Delete role</button>`}</div></div>` : ""}</div>`;
  }
  function readRole(el) {
    const id = el.dataset.role; const cur = cx.role(id); const g = (f) => el.querySelector(`[data-f=${f}]`);
    return { ...cur, id, name: g("name").value.trim() || cur.name, icon: g("icon").value.trim() || "🏷", color: g("color").value, aliases: g("aliases").value.split(",").map((s) => s.trim()).filter(Boolean), gm: g("gm").checked };
  }
  function wireRoles() {
    body.querySelectorAll("[data-role]").forEach((el) => {
      const id = el.dataset.role;
      el.querySelector("[data-toggle]").onclick = () => { openRole = openRole === id ? null : id; renderSections(); };
      el.querySelectorAll("[data-f]").forEach((f) => f.addEventListener("change", () => { writeRole(readRole(el)); save(); renderSections(); }));
      const pk = el.querySelector("[data-pick-icon]"); if (pk) pk.onclick = async () => { const h = el.querySelector("[data-f=icon]"); const v = await pickIcon({ current: h.value, title: "Section icon", removable: false }); if (v) { h.value = v; h.dispatchEvent(new Event("change")); } };
      const reset = el.querySelector("[data-role-reset]"); if (reset) reset.onclick = () => { removeRole(id); save(); renderSections(); };
      const del = el.querySelector("[data-role-del]"); if (del) del.onclick = async () => { if (!(await confirmBox({ title: "Delete role", body: "Delete the role “" + cx.role(id).name + "”? Sections that use it keep their content and show the plain role id; it is removed from the page templates.", ok: "Delete", danger: true }))) return; removeRole(id); openRole = null; save(); renderSections(); };
    });
    body.querySelector("[data-add-role]").onclick = () => {
      let id = "new-role", n = 2; while (cx.roles().some((r) => r.id === id)) id = "new-role-" + n++;
      writeRole({ id, name: "New role", icon: "🏷", color: "gray", aliases: [] }); openRole = id; save(); renderSections();
    };
    body.querySelector("[data-type]").onchange = (e) => { tplType = e.target.value; renderTemplate(); };
  }
  function renderTemplate() {
    const box = body.querySelector("[data-tpl]"); const ids = cx.template(tplType); const roles = cx.roles();
    const isOver = !!(cx.settings.sectionTemplates || {})[tplType];
    const free = roles.filter((r) => !ids.includes(r.id));
    box.innerHTML = (ids.length ? ids.map((id, i) => { const r = cx.role(id); return `<div class="cx-set-tpl" data-i="${i}"><span class="cx-tag cx-tag-${r.color || "gray"}">${esc(r.icon || "🏷")} ${esc(r.name || r.id)}</span><span class="cx-set-sp"></span><button type="button" class="cx-btn cx-btn-ghost" data-up title="Move up"${i ? "" : " disabled"}>↑</button><button type="button" class="cx-btn cx-btn-ghost" data-down title="Move down"${i < ids.length - 1 ? "" : " disabled"}>↓</button><button type="button" class="cx-btn cx-btn-ghost" data-rm title="Remove">✕</button></div>`; }).join("") : `<div class="cx-dim">No sections: a new page of this type starts empty.</div>`)
      + `<div class="cx-set-tpl-add"><select class="cx-input" data-add><option value="">＋ Add a section…</option>${free.map((r) => `<option value="${esc(r.id)}">${esc(r.icon || "")} ${esc(r.name || r.id)}</option>`).join("")}</select><button type="button" class="cx-btn" data-tpl-reset${isOver ? "" : " disabled"}>Reset to default</button></div>`;
    const put = (list) => { writeTemplate(tplType, list); save(); renderSections(); };
    box.querySelectorAll("[data-i]").forEach((row) => { const i = +row.dataset.i;
      row.querySelector("[data-up]").onclick = () => { const l = ids.slice(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; put(l); };
      row.querySelector("[data-down]").onclick = () => { const l = ids.slice(); [l[i + 1], l[i]] = [l[i], l[i + 1]]; put(l); };
      row.querySelector("[data-rm]").onclick = () => put(ids.filter((_, k) => k !== i)); });
    box.querySelector("[data-add]").onchange = (e) => { if (e.target.value) put([...ids, e.target.value]); };
    box.querySelector("[data-tpl-reset]").onclick = () => put(null);
  }
  show(tab);
  return { close };
}
