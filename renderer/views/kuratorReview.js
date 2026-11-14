/**
 * "Import from Kurator" review: what Kurator sent, compared with the pages (three-way: base / Kurator / Kodex). Nothing changes until Apply;
 * conflicts need an explicit choice; nothing is ever deleted. Also: the pending-package poller, the file import and "Open in Kurator".
 */
import { cx, esc, TYPES } from "../cx.js";
import { pickPage } from "./picker.js";

const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
const j = async (r) => { try { return await r.json(); } catch { return {}; } };

const STATUS = { new: ["New", "green"], update: ["Changed in Kurator", "blue"], conflict: ["Conflict", "red"], same: ["Same", "gray"], kodex: ["Changed in Kodex", "yellow"], readonly: ["Info only", "gray"] };
const ACTIONS = { take: "Take Kurator", both: "Keep both", note: "Add as a note", skip: "Keep Kodex" };
const statLine = (v) => (v && typeof v === "object" ? `AC ${v.ac ?? "–"} · HP ${v.hp ?? "–"} · CR ${v.cr ?? "–"}${v.skills && Object.keys(v.skills).length ? " · skills: " + Object.keys(v.skills).join(", ") : ""}` : "");
const show = (row, side) => { const v = side === "kodex" ? row.kodex : row.kurator; if (v == null || v === "") return "<i>nothing</i>"; if (row.base === "statblock") return esc(statLine(v)); if (row.base === "presence") return esc((v || []).length + " listed"); return esc(typeof v === "string" ? v : JSON.stringify(v)); };

export async function openKuratorReview(importId) {
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.tabIndex = -1; wrap.style.outline = "none"; document.body.appendChild(wrap);
  const close = () => { wrap.remove(); cx.emit && cx.emit("kurator"); };
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  wrap.innerHTML = `<div class="cx-modal cx-fill cx-kr"><div class="cx-modal-title">:kurator: Import from Kurator</div><div class="cx-dim">Reading the package…</div></div>`;
  const r = await fetch(`/api/kurator/import/${importId}/plan`); if (!r.ok) { wrap.querySelector(".cx-modal").innerHTML = `<div class="cx-modal-title">:kurator: Import from Kurator</div><div class="cx-dim">This package is not waiting any more.</div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Close</button></div>`; wrap.querySelector("[data-x]").onclick = close; return; }
  const info = await r.json(); const plan = info.plan; let sel = (plan.entities || []).length ? 0 : -1; let filter = "all"; let doneReport = null;
  // decisions: link per entity, action per row (defaults come from the plan; a conflict starts as "Keep Kodex" = nothing happens)
  const dec = {}; for (const e of plan.entities) { dec[e.kuratorId] = { link: e.link.pageId || "new", targets: Object.fromEntries(e.rows.map((x) => [x.key, x.defaultAction])) }; }
  const checks = plan.checks || []; const decChecks = Object.fromEntries(checks.map((c) => [c.kuratorId || c.id, c.defaultAction]));
  const checkApplies = () => checks.filter((c) => decChecks[c.kuratorId || c.id] === "take" && c.options.includes("take")).length;
  const rowsOf = (e) => e.rows.filter((x) => filter === "all" || (filter === "changes" ? x.status === "update" || x.status === "new" || x.status === "conflict" : x.status === filter));
  const willApply = (e) => e.rows.filter((x) => dec[e.kuratorId].link !== "skip" && dec[e.kuratorId].targets[x.key] && dec[e.kuratorId].targets[x.key] !== "skip" && x.status !== "readonly").length;
  const linkTitle = (e) => { const d = dec[e.kuratorId].link; return d === "skip" ? "skipped" : d === "new" ? "new page" : (cx.pages.get(d) || {}).title || e.link.title || "page"; };

  function draw() {
    const e = plan.entities[sel]; const total = plan.entities.reduce((a, x) => a + willApply(x), 0) + checkApplies(); const nothing = !total && !plan.entities.some((x) => dec[x.kuratorId].link === "new");
    const counts = plan.counts; const chip = (k, label) => `<button type="button" class="cx-chip${filter === k ? " is-on" : ""}" data-filter="${k}">${label}</button>`;
    wrap.innerHTML = `<div class="cx-modal cx-fill cx-kr"><div class="cx-modal-title">:kurator: Import from Kurator${info.campaignName ? ` · ${esc(info.campaignName)}` : ""}</div>
      <div class="cx-dim">${plan.entities.length} entit${plan.entities.length === 1 ? "y" : "ies"} · ${counts.newEntities || 0} new page${counts.newEntities === 1 ? "" : "s"} · ${counts.update || 0} changed in Kurator · ${counts.conflict || 0} conflict${counts.conflict === 1 ? "" : "s"} · ${counts.new || 0} new part${counts.new === 1 ? "" : "s"}. Nothing is written until you press Apply; a backup of every changed page is kept.</div>
      <div class="cx-taglist">${chip("all", "All")}${chip("changes", "Changes")}${chip("conflict", "Conflicts")}${chip("new", "New")}<span class="cx-spacer"></span><button type="button" class="cx-chip" data-bulk="take">Take Kurator for all changes</button><button type="button" class="cx-chip" data-bulk="reset">Reset</button></div>
      <div class="cx-kr-body"><div class="cx-kr-list">${plan.entities.map((x, i) => `<div class="cx-kr-ent${i === sel ? " is-on" : ""}" data-ent="${i}"><span class="cx-kr-name">${esc(x.name)}</span><span class="cx-tag cx-tag-${x.kind === "location" ? "green" : x.kind === "encounter" ? "orange" : "blue"}">${x.kind}</span><span class="cx-dim">${esc(linkTitle(x))}</span>${Object.entries(x.counts).map(([k, n]) => `<span class="cx-kr-n cx-kr-${k}" title="${esc((STATUS[k] || [k])[0])}">${n}</span>`).join("")}</div>`).join("")}${checks.length ? `<div class="cx-kr-ent${sel === -1 ? " is-on" : ""}" data-ent="-1"><span class="cx-kr-name">🎯 DC checks</span><span class="cx-tag cx-tag-purple">${checks.length}</span><span class="cx-dim">${checkApplies()} will be applied</span></div>` : ""}</div>
      <div class="cx-kr-detail">${sel === -1 ? checksDetail() : e ? detail(e) : ""}</div></div>
      <div class="cx-modal-actions"><span class="cx-dim cx-kr-sum">${nothing ? "Nothing to apply – see the note on the right" : `${total} change${total === 1 ? "" : "s"} will be applied`}</span><span class="cx-spacer"></span><button type="button" class="cx-btn" data-x>Cancel import</button><button type="button" class="cx-btn" data-later>Decide later</button><button type="button" class="cx-btn cx-btn-primary" data-apply${total || plan.entities.some((x) => dec[x.kuratorId].link === "new") ? "" : " disabled title=\"Nothing selected that could be applied\""}>Apply</button></div></div>`;
    wire();
  }
  function checksDetail() {
    const label = { new: ["New in Kodex", "green"], update: ["Changed in Kurator", "blue"], conflict: ["Changed in both", "red"], same: ["Same", "gray"], kodex: ["Changed in Kodex", "gray"] };
    return `<div class="cx-kr-note">DC checks are shared objects (one check can be shown on many pages). Taking Kurator's version replaces the whole check in Kodex; “Keep Kodex” changes nothing. Nothing is deleted.</div>` + checks.map((c) => { const k = c.kuratorId || c.id; return `<div class="cx-kr-row"><div class="cx-kr-head"><b>${esc(c.name)}</b><span class="cx-tag cx-tag-${(label[c.status] || ["", "gray"])[1]}">${esc((label[c.status] || [c.status])[0])}</span>${c.nobase && c.status === "conflict" ? '<span class="cx-dim">(no earlier version to compare)</span>' : ""}</div>
      <div class="cx-kr-cols"><div><div class="cx-dim">Kodex now</div><pre>${esc(c.kodex || "(none)")}</pre></div><div><div class="cx-dim">Kurator</div><pre>${esc(c.kurator)}</pre></div></div>
      ${c.options.length ? `<div class="cx-taglist">${c.options.map((o) => `<button type="button" class="cx-chip${decChecks[k] === o ? " is-on" : ""}" data-cact="${o}" data-ck="${esc(k)}">${o === "take" ? "Take Kurator" : "Keep Kodex"}</button>`).join("")}</div>` : ""}</div>`; }).join("");
  }
  function detail(e) {
    const d = dec[e.kuratorId]; const m = e.link.match;
    const linkRow = `<div class="cx-kr-link">${d.link === "skip" ? "<b>Skipped</b>" : d.link === "new" ? "<b>A new page will be created</b>" : `Goes into <b>${esc(linkTitle(e))}</b>${m === "name" ? " <span class=\"cx-dim\">(matched by name – check)</span>" : ""}`}
      <span class="cx-spacer"></span>${e.link.pageId || d.link !== "new" ? `<button type="button" class="cx-chip${d.link === e.link.pageId ? " is-on" : ""}" data-link="page">${e.link.pageId ? "Use this page" : ""}</button>` : ""}<button type="button" class="cx-chip${d.link === "new" ? " is-on" : ""}" data-link="new">Create new page</button><button type="button" class="cx-chip" data-link="pick">Pick another page…</button><button type="button" class="cx-chip${d.link === "skip" ? " is-on" : ""}" data-link="skip">Skip</button></div>`;
    const rows = rowsOf(e); const todo = e.rows.filter((x) => x.options.length && x.status !== "same" && x.status !== "kodex").length; const info = e.rows.filter((x) => x.status === "readonly").length;
    const banner = !todo && d.link !== "skip" && d.link !== "new" ? `<div class="cx-kr-note"><b>Nothing to apply for this page.</b> ${e.rows.every((x) => x.status === "same") ? "Kurator sent the same text Kodex already has." : info ? "Everything Kurator sent is <i>info only</i> (Kodex has no place to write it back) or unchanged on the Kurator side." : "Kurator did not change anything that Kodex does not already have."} Close this window with <b>Cancel import</b> (discard) or <b>Decide later</b> (keep it in the list).</div>` : "";
    return linkRow + banner + (rows.length ? rows.map((x) => `<div class="cx-kr-row" data-key="${esc(x.key)}"><div class="cx-kr-head"><b>${esc(x.label)}</b><span class="cx-tag cx-tag-${(STATUS[x.status] || ["", "gray"])[1]}">${esc((STATUS[x.status] || [x.status])[0])}</span>${x.nobase && x.status === "conflict" ? '<span class="cx-dim">(no earlier version to compare)</span>' : ""}${x.combined ? '<span class="cx-dim">(Kurator joined several sections here)</span>' : ""}${x.status === "readonly" ? '<span class="cx-dim">Kodex has no place to write this back – for your information only</span>' : ""}</div>
      ${x.status === "same" ? "" : `<div class="cx-kr-cols"><div><div class="cx-dim">Kodex now</div><pre>${show(x, "kodex")}</pre></div><div><div class="cx-dim">Kurator</div><pre>${show(x, "kurator")}</pre></div></div>`}
      ${x.options.length ? `<div class="cx-taglist">${x.options.map((o) => `<button type="button" class="cx-chip${d.targets[x.key] === o ? " is-on" : ""}" data-act="${o}" data-k="${esc(x.key)}">${ACTIONS[o]}</button>`).join("")}</div>` : ""}</div>`).join("") : '<div class="cx-dim">Nothing to show with this filter.</div>');
  }
  function wire() {
    const q = (s) => wrap.querySelectorAll(s); const e = plan.entities[sel];
    wrap.querySelector("[data-x]").onclick = async () => { await fetch(`/api/kurator/import/${importId}`, { method: "DELETE" }); close(); };
    wrap.querySelector("[data-later]").onclick = close;
    q("[data-filter]").forEach((b) => (b.onclick = () => { filter = b.dataset.filter; draw(); }));
    q("[data-ent]").forEach((b) => (b.onclick = () => { sel = Number(b.dataset.ent); draw(); }));
    q("[data-bulk]").forEach((b) => (b.onclick = () => { for (const c of checks) decChecks[c.kuratorId || c.id] = b.dataset.bulk === "reset" ? c.defaultAction : (c.status === "update" || c.status === "new") ? "take" : decChecks[c.kuratorId || c.id]; for (const x of plan.entities) for (const row of x.rows) dec[x.kuratorId].targets[row.key] = b.dataset.bulk === "reset" ? row.defaultAction : (row.status === "update" || row.status === "new") && row.options.includes("take") ? "take" : dec[x.kuratorId].targets[row.key]; draw(); }));
    q("[data-cact]").forEach((b) => (b.onclick = () => { decChecks[b.dataset.ck] = b.dataset.cact; draw(); }));
    q("[data-act]").forEach((b) => (b.onclick = () => { dec[e.kuratorId].targets[b.dataset.k] = b.dataset.act; draw(); }));
    q("[data-link]").forEach((b) => (b.onclick = async () => { if (!e) return; const k = b.dataset.link; if (k === "page") dec[e.kuratorId].link = e.link.pageId; else if (k === "pick") { const id = await pickPage({ title: "Which page is “" + e.name + "”?", filter: (p) => p.kind !== "database" }); if (!id) return; dec[e.kuratorId].link = id; } else dec[e.kuratorId].link = k; draw(); }));
    wrap.querySelector("[data-apply]").onclick = async () => {
      const b = wrap.querySelector("[data-apply]"); b.disabled = true; if (cx.beforeBulk) await cx.beforeBulk(); const res = await post(`/api/kurator/import/${importId}/apply`, { decisions: { ...dec, checks: decChecks } }); const out = await j(res);
      if (!res.ok) { cx.toast(out.error || "Applying failed"); draw(); return; }
      doneReport = out.report; await cx.reloadPages(); if (cx.reloadView) await cx.reloadView();
      wrap.querySelector(".cx-modal").innerHTML = `<div class="cx-modal-title">Done</div><div>${doneReport.created} page${doneReport.created === 1 ? "" : "s"} created, ${doneReport.updated} updated, ${doneReport.skipped} skipped.</div><div class="cx-dim">Changed pages keep a backup snapshot. Kurator can read this report to update its own records.</div><div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-x>Close</button></div>`;
      wrap.querySelector("[data-x]").onclick = close;
    };
    wrap.focus();
  }
  draw();
}

/** Ask the server for packages waiting for review and "open this page" requests from Kurator. onChange(count) is told how many packages wait. */
export function startKuratorWatch(onChange, openPage) {
  const seen = new Set(); let last = -1;
  const tick = async () => {
    if (document.hidden) return; let d; try { d = await (await fetch("/api/kurator/pending")).json(); } catch { return; }
    for (const id of d.opens || []) openPage(id);
    if (d.pending.length !== last) { last = d.pending.length; onChange(d.pending); }
    for (const p of d.pending) if (!seen.has(p.id)) { seen.add(p.id); cx.toast(`Kurator sent a package${p.campaignName ? " (" + p.campaignName + ")" : ""}`, { action: { label: "Review", fn: () => openKuratorReview(p.id) } }); }
  };
  setInterval(tick, 3000); window.addEventListener("focus", tick); tick(); return { refresh: () => { last = -1; return tick(); } };
}

/** Choose a package file (.json) from Kurator and put it into the review. */
export function importKuratorFile() {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json";
  inp.onchange = async () => { const f = inp.files[0]; if (!f) return; let pkg; try { pkg = JSON.parse(await f.text()); } catch { return cx.toast("That file is not readable JSON"); } const res = await post("/api/kurator/import", pkg); const out = await j(res); if (!res.ok) return cx.toast(out.error || "That is not a Kurator package"); openKuratorReview(out.importId); };
  inp.click();
}

/** "Open in Kurator" for a page that has a Kurator id: live if Kurator runs, else the astratera-kurator:// link. */
export async function openInKurator(pageId) {
  const out = await j(await post("/api/kurator/open", { id: pageId })); if (out.url) { try { window.open(out.url); } catch { /* no handler */ } cx.toast("Opening Kurator…"); } else if (out.opened === "live") cx.toast("Opened in Kurator"); else cx.toast(out.error || "Could not open Kurator");
}
