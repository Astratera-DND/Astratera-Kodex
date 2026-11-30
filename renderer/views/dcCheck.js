/**
 * DC checks in the UI: the card (what a check is, with a test roll), the editor dialog, the picker, the popover of an inline chip.
 * Model + rules: src/dcCheck.js (Kurator's model). Texts are Markdown; here they are shown as plain text with line breaks.
 */
import * as DC from "../../src/dcCheck.js";
import { cx, api, esc, confirmBox } from "../cx.js";

const ord = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : n + "th");
const para = (t) => esc(t).replace(/\n/g, "<br>");
const get = (id) => cx.dcChecks.get(id) || null;

/** Store a check on the server and in the cache. Returns the stored check. */
export async function saveCheck(c) { const saved = await api.saveDcCheck(c); cx.dcChecks.set(saved.id, saved); cx.emit("dcchecks", saved.id); return saved; }
export async function deleteCheck(id) { await api.deleteDcCheck(id); cx.dcChecks.delete(id); cx.emit("dcchecks", id); }

// ------------------------------------------------------------------------------------------------- card + test roll
/** What a check says, as HTML (no test roll). */
export function bodyHtml(c) {
  const mode = DC.modeOf(c); const parts = [];
  if (mode === "scale" || c.allowBoth) {
    parts.push(`<div class="cx-dc-sub">Scale${c.stackTiers ? " · tiers stack" : " · highest tier only"}</div>` + (c.table.length ? c.table.map((r) => `<div class="cx-dc-row"><span class="cx-dc-dc">DC ${r.dc}</span><span>${r.text ? para(r.text) : `<i class="cx-dim">(no text)</i>`}</span></div>`).join("") : `<div class="cx-dim">No rows yet.</div>`));
  }
  if (mode === "passfail" || (c.allowBoth && c.conditions.length)) {
    const dc = DC.passDc(c); parts.push(`<div class="cx-dc-sub">Pass / fail${dc != null ? " · DC " + dc : ""}</div>` + (c.conditions.length ? c.conditions.map((k) => `<div class="cx-dc-row"><span class="cx-dc-dc cx-dc-${k.trigger}">${esc(DC.TRIGGER_LABELS[k.trigger])}${k.occurrence > 1 ? " · " + ord(k.occurrence) + " time" : ""}</span><span>${k.text ? para(k.text) : `<i class="cx-dim">(no text)</i>`}</span></div>`).join("") : `<div class="cx-dim">No outcomes yet.</div>`));
  }
  return parts.join("");
}
/** The test-roll strip (preview only – nothing is stored): rolls are kept in `log`, result shown under it. */
export function mountTester(host, getCheck) {
  const log = [];
  const draw = () => {
    const c = getCheck(); const r = DC.resolve(c, log);
    host.innerHTML = `<div class="cx-dc-test"><span class="cx-dim">Test roll</span> <input class="cx-input cx-dc-roll" type="number" min="-5" max="60" placeholder="d20 + mods"> <button type="button" class="cx-btn" data-roll>Roll</button> ${log.length ? `<button type="button" class="cx-btn cx-btn-ghost" data-clear>Clear</button>` : ""}
      ${log.length ? `<div class="cx-dc-log">${log.map((x) => `<span class="cx-chip">${x}</span>`).join("")}</div>` : ""}
      ${log.length ? `<div class="cx-dc-result"><b>${r.outcome === "success" ? "Success" : r.outcome === "failure" ? "Failure" : r.revealed.length ? "Revealed" : "Nothing revealed"}</b>${r.revealed.map((x) => `<div class="cx-dc-row"><span class="cx-dc-dc">${x.kind === "scale" ? "DC " + x.dc : esc(DC.TRIGGER_LABELS[x.trigger]) + (x.occurrence > 1 ? " · " + ord(x.occurrence) : "")}</span><span>${x.text ? para(x.text) : `<i class="cx-dim">(no text)</i>`}</span></div>`).join("")}</div>` : ""}</div>`;
    const inp = host.querySelector(".cx-dc-roll"); const add = () => { const v = parseInt(inp.value, 10); if (Number.isFinite(v)) { log.push(v); draw(); host.querySelector(".cx-dc-roll").focus(); } };
    host.querySelector("[data-roll]").onclick = add; inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); add(); } };
    const cl = host.querySelector("[data-clear]"); if (cl) cl.onclick = () => { log.length = 0; draw(); };
  };
  draw(); return { redraw: draw };
}

// ------------------------------------------------------------------------------------------------- editor dialog
/** Edit (or create when `check` is null) a DC check. Resolves the saved check, null when cancelled, or { deleted: id }. */
export function editDcCheck(check = null, { type = null } = {}) {
  return new Promise((resolve) => {
    const isNew = !check; let c = JSON.parse(JSON.stringify(check || DC.blank(type || "perception")));
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-dc-wrap";
    const typeOptions = `<optgroup label="Skills">${DC.CHECK_TYPES.filter((t) => !t.ability).map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join("")}</optgroup><optgroup label="Abilities (saves)">${DC.CHECK_TYPES.filter((t) => t.ability).map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join("")}</optgroup>`;
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const mode = DC.modeOf(c); const showScale = mode === "scale" || c.allowBoth, showPF = mode === "passfail" || c.allowBoth; const dc = DC.passDc(c) ?? 10;
      wrap.innerHTML = `<div class="cx-modal cx-dc-modal"><div class="cx-modal-title">${isNew ? "New DC check" : "Edit DC check"}</div>
        <div class="cx-dc-cols"><div class="cx-dc-form">
          <div class="cx-dc-line"><label>Name<input class="cx-input" data-k="name" value="${esc(c.name)}" placeholder="${esc(DC.typeLabel(c.checkType))} (empty = the check type)"></label>
            <label>Check<select class="cx-input" data-k="checkType">${typeOptions}</select></label></div>
          <div class="cx-dc-line"><label>Kind<select class="cx-input" data-k="mode"><option value="scale">Scale – what is revealed at which DC</option><option value="passfail">Pass / fail – outcomes</option></select></label>
            ${showScale ? `<label class="cx-dc-check"><input type="checkbox" data-k="stackTiers"${c.stackTiers ? " checked" : ""}> Tiers stack (a 16 shows DC 10 and DC 15; off = only the highest)</label>` : ""}
            <label class="cx-dc-check"><input type="checkbox" data-k="allowBoth"${c.allowBoth ? " checked" : ""}> Scale and pass / fail together (rare)</label></div>
          ${showScale ? `<div class="cx-dc-sub">Scale</div>${c.table.map((r, i) => `<div class="cx-dc-erow" data-t="${i}"><label class="cx-dc-num">DC<input class="cx-input" type="number" min="0" max="40" data-f="dc" value="${r.dc}"></label><textarea class="cx-input" rows="2" data-f="text" placeholder="What the players learn">${esc(r.text)}</textarea><button type="button" class="cx-btn cx-btn-ghost" data-del-t="${i}" title="Remove row">✕</button></div>`).join("")}<button type="button" class="cx-btn" data-add-t>＋ Row</button>` : ""}
          ${showPF ? `<div class="cx-dc-sub">Pass / fail</div><div class="cx-dc-erow"><label class="cx-dc-num">DC<input class="cx-input" type="number" min="0" max="40" data-shared-dc value="${dc}"></label><span class="cx-dim">One DC for all success / failure outcomes. A natural 1 / 20 ignores it.</span></div>
            ${c.conditions.map((k, i) => `<div class="cx-dc-erow" data-c="${i}"><select class="cx-input" data-f="trigger">${DC.TRIGGERS.map((t) => `<option value="${t}"${k.trigger === t ? " selected" : ""}>${DC.TRIGGER_LABELS[t]}</option>`).join("")}</select><label class="cx-dc-num" title="The Nth time this happens (2 = the 2nd failure …)">Nth<input class="cx-input" type="number" min="1" max="20" data-f="occurrence" value="${k.occurrence}"></label><textarea class="cx-input" rows="2" data-f="text" placeholder="What happens">${esc(k.text)}</textarea><button type="button" class="cx-btn cx-btn-ghost" data-del-c="${i}" title="Remove outcome">✕</button></div>`).join("")}<button type="button" class="cx-btn" data-add-c>＋ Outcome</button>` : ""}
        </div><div class="cx-dc-side"><div class="cx-dc-sub">Preview</div><div data-tester></div><div class="cx-dim" style="margin-top:8px">The rolls here are only a test – nothing is saved. Play history (what was rolled at the table) lives in Kurator.</div></div></div>
        <div class="cx-modal-actions">${isNew ? "" : `<button type="button" class="cx-btn cx-btn-danger" data-delete>Delete…</button>`}<span class="cx-spacer"></span><button type="button" class="cx-btn" data-cancel>Cancel</button><button type="button" class="cx-btn cx-btn-primary" data-save>Save</button></div></div>`;
      wrap.querySelector('[data-k="checkType"]').value = c.checkType; wrap.querySelector('[data-k="mode"]').value = mode;
      const tester = mountTester(wrap.querySelector("[data-tester]"), () => DC.normalize(c));
      const refresh = () => tester.redraw();
      wrap.oninput = (e) => {
        const t = e.target; if (t.classList.contains("cx-dc-roll")) return; const row = t.closest("[data-t]"), crow = t.closest("[data-c]");
        if (t.dataset.k === "name") c.name = t.value; else if (t.dataset.k === "stackTiers") c.stackTiers = t.checked;
        else if (t.dataset.sharedDc !== undefined) { const v = Math.max(0, Math.min(40, parseInt(t.value, 10) || 0)); for (const k of c.conditions) if (k.trigger === "success" || k.trigger === "failure") k.dc = v; c._pdc = v; }
        else if (row && t.dataset.f) c.table[Number(row.dataset.t)][t.dataset.f] = t.dataset.f === "dc" ? parseInt(t.value, 10) || 0 : t.value;
        else if (crow && t.dataset.f && t.tagName !== "SELECT") c.conditions[Number(crow.dataset.c)][t.dataset.f] = t.dataset.f === "occurrence" ? Math.max(1, parseInt(t.value, 10) || 1) : t.value;
        refresh();
      };
      wrap.onchange = (e) => {
        const t = e.target;
        if (t.dataset.k === "checkType") { const wasDefault = !c.mode || c.mode === DC.defaultMode(c.checkType); const untouched = c.table.every((r) => !r.text) && c.conditions.every((k) => !k.text) && !c.allowBoth; c.checkType = t.value; if (wasDefault && untouched && DC.defaultMode(t.value) !== DC.modeOf(c)) { const fresh = DC.blank(t.value); c.mode = fresh.mode; c.table = fresh.table; c.conditions = fresh.conditions; } draw(); }
        else if (t.dataset.k === "mode") { c.mode = t.value; if (t.value === "passfail" && !c.conditions.length) c.conditions = DC.blank("wisdom").conditions; if (t.value === "scale" && !c.table.length) c.table = DC.blank("perception").table; draw(); }
        else if (t.dataset.k === "allowBoth") { c.allowBoth = t.checked; if (t.checked) { if (!c.table.length) c.table = DC.blank("perception").table; if (!c.conditions.length) c.conditions = DC.blank("wisdom").conditions; } draw(); }
        else if (t.dataset.f === "trigger") { const crow = t.closest("[data-c]"); c.conditions[Number(crow.dataset.c)].trigger = t.value; draw(); }
      };
      wrap.onclick = async (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.addT !== undefined) { const last = c.table.length ? c.table[c.table.length - 1].dc : 5; c.table.push({ id: "", dc: Math.min(40, last + 5), text: "" }); draw(); }
        else if (b.dataset.delT !== undefined) { c.table.splice(Number(b.dataset.delT), 1); draw(); }
        else if (b.dataset.addC !== undefined) { c.conditions.push({ id: "", trigger: "failure", dc: DC.passDc(c) ?? 12, occurrence: 1, text: "" }); draw(); }
        else if (b.dataset.delC !== undefined) { c.conditions.splice(Number(b.dataset.delC), 1); draw(); }
        else if (b.dataset.cancel !== undefined) done(null);
        else if (b.dataset.save !== undefined) { try { const saved = await saveCheck(DC.normalize({ ...c, mode: c.mode || DC.modeOf(c) })); done(saved); } catch (err) { cx.toast("Could not save the DC check"); } }
        else if (b.dataset.delete !== undefined) {
          const used = (cx.dcUsage[c.id] || []).length;
          if (await confirmBox({ title: "Delete this DC check?", body: used ? `It is shown on ${used} page${used === 1 ? "" : "s"}; those chips will say “deleted check”. Kurator keeps its own copy.` : "Kurator keeps its own copy if it has one.", ok: "Delete", danger: true })) { await deleteCheck(c.id); done({ deleted: c.id }); }
        }
      };
    };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); draw(); const nm = wrap.querySelector('[data-k="name"]'); if (nm) nm.focus();
  });
}

// ------------------------------------------------------------------------------------------------- picker
/** Choose an existing check or make a new one. Resolves a check id or null. */
export function pickDcCheck({ title = "DC check" } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-dc-pick"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" data-q placeholder="Search checks…"><div class="cx-dc-list"></div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-new>＋ New DC check…</button><span class="cx-spacer"></span><button type="button" class="cx-btn" data-cancel>Cancel</button></div></div>`;
    const list = wrap.querySelector(".cx-dc-list"); const q = wrap.querySelector("[data-q]"); const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const f = q.value.trim().toLowerCase(); const all = [...cx.dcChecks.values()].filter((c) => !f || (DC.labelOf(c) + " " + DC.describe(c) + " " + c.table.map((r) => r.text).join(" ")).toLowerCase().includes(f)).sort((a, b) => DC.labelOf(a).localeCompare(DC.labelOf(b)));
      list.innerHTML = all.length ? all.map((c) => `<button type="button" class="cx-dc-item" data-id="${c.id}"><b>${esc(DC.labelOf(c))}</b><span class="cx-dim">${esc(DC.describe(c))}${(cx.dcUsage[c.id] || []).length ? " · on " + cx.dcUsage[c.id].length + " page" + (cx.dcUsage[c.id].length === 1 ? "" : "s") : ""}</span></button>`).join("") : `<div class="cx-dim" style="padding:10px">${cx.dcChecks.size ? "No check matches." : "No DC checks yet – make the first one."}</div>`;
      list.querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => done(b.dataset.id)));
    };
    q.oninput = draw; q.onkeydown = (e) => { if (e.key === "Enter") { const first = list.querySelector("[data-id]"); if (first) { e.preventDefault(); first.click(); } } };
    wrap.querySelector("[data-cancel]").onclick = () => done(null);
    wrap.querySelector("[data-new]").onclick = async () => { wrap.style.display = "none"; const r = await editDcCheck(null); if (r && r.id) done(r.id); else wrap.style.display = ""; };
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); draw(); q.focus();
  });
}

// ------------------------------------------------------------------------------------------------- popover of an inline chip
let pop = null;
export function closeDcPopover() { if (pop) { pop.remove(); pop = null; } }
/** The card of a check next to its chip: what it says, a test roll, Edit. `canEdit` = false in read mode. */
export function openDcPopover(anchor, id, { canEdit = true } = {}) {
  closeDcPopover(); const c = get(id);
  const el = document.createElement("div"); el.className = "cx-dcpop"; pop = el;
  if (!c) el.innerHTML = `<div class="cx-dc-head"><b>Deleted DC check</b></div><div class="cx-dim">This check no longer exists in the workspace. Delete the chip, or make a new check.</div>`;
  else {
    el.innerHTML = `<div class="cx-dc-head"><span>:d20:</span><b>${esc(DC.labelOf(c))}</b><span class="cx-dim">${esc(DC.describe(c))}</span><span class="cx-spacer"></span>${canEdit ? `<button type="button" class="cx-btn" data-edit>Edit</button>` : ""}</div><div class="cx-dc-body">${bodyHtml(c)}</div><div data-tester></div>`;
    mountTester(el.querySelector("[data-tester]"), () => get(id) || c);
    const eb = el.querySelector("[data-edit]"); if (eb) eb.onclick = async () => { closeDcPopover(); await editDcCheck(get(id)); };
  }
  document.body.appendChild(el); const r = anchor.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 12)) + "px"; el.style.top = Math.min(r.bottom + 6, Math.max(8, innerHeight - el.offsetHeight - 12)) + "px";
  const away = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) { closeDcPopover(); document.removeEventListener("mousedown", away, true); } };
  document.addEventListener("mousedown", away, true); document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop === el) closeDcPopover(); }, { once: true, capture: true });
}
