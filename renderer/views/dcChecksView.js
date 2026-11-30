/** The DC checks library (sidebar › DC checks): every check of the workspace, where it is used, new / edit / duplicate / delete. */
import * as DC from "../../src/dcCheck.js";
import { cx, esc } from "../cx.js";
import { editDcCheck, saveCheck, bodyHtml } from "./dcCheck.js";

export function renderDcChecksView(box) {
  let query = ""; let openId = null;
  const draw = () => {
    const f = query.trim().toLowerCase();
    const all = [...cx.dcChecks.values()].filter((c) => !f || (DC.labelOf(c) + " " + DC.describe(c) + " " + c.table.map((r) => r.text).join(" ") + " " + c.conditions.map((r) => r.text).join(" ")).toLowerCase().includes(f)).sort((a, b) => DC.labelOf(a).localeCompare(DC.labelOf(b)));
    box.innerHTML = `<div class="cx-home cx-dc-view"><div class="cx-type-head"><h1>:d20: DC checks</h1><button type="button" class="cx-btn cx-btn-primary" data-new>＋ New DC check</button></div>
      <div class="cx-dim cx-enc-blurb">Difficulty-class checks, shared with Kurator in the same model: a <b>scale</b> reveals more at higher rolls (DC 10: …, DC 15: …); <b>pass / fail</b> has success, failure, natural 1 / 20 and “the 2nd failure” outcomes. A check lives in the workspace, not on one page: show it anywhere with <code>/dc check</code> – usually in a <b>DC Checks</b> section.</div>
      <input class="cx-input" data-q placeholder="Search checks…" value="${esc(query)}" style="margin:10px 0">
      ${all.length ? all.map((c) => { const used = cx.dcUsage[c.id] || []; return `<div class="cx-dc-lib${openId === c.id ? " is-open" : ""}" data-id="${c.id}"><div class="cx-dc-head"><button type="button" class="cx-caret" data-toggle>${openId === c.id ? "▾" : "▸"}</button><b>${esc(DC.labelOf(c))}</b><span class="cx-dim">${esc(DC.describe(c))}</span><span class="cx-spacer"></span><span class="cx-dim">${used.length ? "on " + used.length + " page" + (used.length === 1 ? "" : "s") : "not used yet"}</span><button type="button" class="cx-btn" data-edit>Edit</button><button type="button" class="cx-btn cx-btn-ghost" data-dup title="Duplicate">⧉</button></div>
        ${openId === c.id ? `<div class="cx-dc-body">${bodyHtml(c)}${used.length ? `<div class="cx-dc-sub">Used on</div><div class="cx-taglist">${used.map((u) => `<a href="#" class="cx-chip" data-page="${u.id}">${esc(u.title || "Untitled")}</a>`).join("")}</div>` : ""}</div>` : ""}</div>`; }).join("") : `<div class="cx-dim" style="padding:14px">${cx.dcChecks.size ? "No check matches." : "No DC checks yet. “＋ New DC check” makes the first one; Kurator's checks arrive with an import."}</div>`}</div>`;
    const q = box.querySelector("[data-q]"); q.oninput = () => { query = q.value; const pos = q.selectionStart; draw(); const n = box.querySelector("[data-q]"); n.focus(); n.setSelectionRange(pos, pos); };
    box.querySelector("[data-new]").onclick = async () => { const r = await editDcCheck(null); if (r && r.id) { openId = r.id; await cx.loadDcChecks(); } };
    box.querySelectorAll("[data-id]").forEach((row) => {
      const id = row.dataset.id; const c = cx.dcChecks.get(id);
      row.querySelector("[data-toggle]").onclick = () => { openId = openId === id ? null : id; draw(); };
      row.querySelector("[data-edit]").onclick = async () => { const r = await editDcCheck(c); if (r) await cx.loadDcChecks(); };
      row.querySelector("[data-dup]").onclick = async () => { const copy = await saveCheck({ ...c, id: undefined, name: (c.name || DC.typeLabel(c.checkType)) + " (copy)", table: c.table.map((r) => ({ ...r, id: "" })), conditions: c.conditions.map((r) => ({ ...r, id: "" })) }); openId = copy.id; await cx.loadDcChecks(); };
      row.querySelectorAll("[data-page]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); cx.openPage(a.dataset.page, { newTab: e.ctrlKey || e.metaKey }); }));
    });
  };
  const off = cx.on((w) => { if (w === "dcchecks") draw(); });
  cx.loadDcChecks().then(draw); draw();
  return () => off();
}
