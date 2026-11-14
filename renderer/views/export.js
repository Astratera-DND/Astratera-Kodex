/** "Export to Kurator" dialog: choose what goes in (a place with its sub-places and the NPCs there), then send it to the Kurator inbox, save it as a zip or copy the JSON. */
import { cx, api, esc, TYPES, askText, isPlace } from "../cx.js";

const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Options remembered between exports. The milestones switch is never remembered: it starts off every time. */
function savedOptions() {
  const o = (cx.settings && cx.settings.kuratorExport) || {};
  return { subPlaces: o.subPlaces !== false, residents: o.residents !== false, types: Array.isArray(o.types) && o.types.length ? o.types : ["npc"], cards: o.cards !== false, hidden: o.hidden !== false, exclude: [], checkpoints: { enabled: false, timeline: null, scope: "all" } };
}
function remember(opts) { cx.settings.kuratorExport = { subPlaces: opts.subPlaces, residents: opts.residents, types: opts.types, cards: opts.cards, hidden: opts.hidden }; api.saveSettings(cx.settings).catch(() => {}); }
function saveKurator(patch) { cx.settings.kurator = { ...(cx.settings.kurator || {}), ...patch }; return api.saveSettings(cx.settings).catch(() => {}); }

export async function openExportDialog(rootId) {
  const root = cx.pages.get(rootId); if (!root) return;
  const opts = savedOptions(); let plan = null, cfg = { inbox: "", mode: "folder", openUrl: "" }, timelines = null, note = "", busy = false, showCfg = false, live = { running: false };
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap"; wrap.tabIndex = -1; wrap.style.outline = "none"; document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });

  async function load() {
    const r = await post("/api/export/plan", { id: rootId, options: opts });
    if (!r.ok) { wrap.querySelector(".cx-modal").innerHTML = `<div class="cx-modal-title">:kurator: Export to Kurator</div><div class="cx-dim">Could not read the page.</div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Close</button></div>`; wrap.querySelector("[data-x]").onclick = close; return; }
    plan = await r.json(); cfg = plan.kurator || cfg; try { live = await (await fetch("/api/kurator/live")).json(); } catch (_) { live = { running: false }; } draw();
  }
  async function ensureTimelines() { if (timelines) return; try { timelines = ((await api.timelines()).timelines || []).filter((t) => t.scale === "ordinal"); } catch (_) { timelines = []; } }

  function draw() {
    const items = plan.items.filter((i) => i.role !== "root"); const picked = items.filter((i) => !opts.exclude.includes(i.id));
    const isP = plan.root.type && isPlace(plan.root.type); const isEnc = plan.root.type === "encounter" || plan.root.type === "collection"; const typeKeys = Object.keys(plan.types).sort((a, b) => plan.types[b] - plan.types[a]); const all = opts.types.includes("*");
    const nLoc = picked.filter((i) => i.kind === "location").length, nEmb = picked.filter((i) => i.role === "embedded").length, nRes = picked.length - nLoc - nEmb;
    const chip = (key, label, n, on) => `<button type="button" class="cx-chip${on ? " is-on" : ""}" data-type="${esc(key)}">${esc(label)}${n != null ? ` <b>${n}</b>` : ""}</button>`;
    const t = (k) => (TYPES[k] || { label: k }).label;
    wrap.innerHTML = `<div class="cx-modal cx-fill cx-exp"><div class="cx-modal-title">:kurator: Export to Kurator</div>
      <div><b>${esc(root.icon || "")} ${esc(root.title || "Untitled")}</b> <span class="cx-dim">${isP ? `· ${nLoc} place${nLoc === 1 ? "" : "s"} inside · ${nRes} page${nRes === 1 ? "" : "s"} present${nEmb ? ` · ${nEmb} item${nEmb === 1 ? "" : "s"} written into their page` : ""}` : isEnc ? `· ${picked.filter((i) => i.kind === "encounter").length + (plan.root.type === "encounter" ? 1 : 0)} encounter${(picked.filter((i) => i.kind === "encounter").length + (plan.root.type === "encounter" ? 1 : 0)) === 1 ? "" : "s"} · ${nRes - picked.filter((i) => i.kind === "encounter").length} NPC/page${nRes - picked.filter((i) => i.kind === "encounter").length === 1 ? "" : "s"} present · ${nLoc} place${nLoc === 1 ? "" : "s"}${nEmb ? ` · ${nEmb} item${nEmb === 1 ? "" : "s"} written into their page` : ""}` : nEmb ? `· this page only · ${nEmb} item${nEmb === 1 ? "" : "s"} written into it` : "· this page only"}</span></div>
      <div class="cx-exp-opts">${isP || isEnc ? `
        ${isP ? `<label class="cx-check"><input type="checkbox" data-opt="subPlaces"${opts.subPlaces ? " checked" : ""}/> Include the places inside (districts, venues …)</label>` : ""}
        <label class="cx-check"><input type="checkbox" data-opt="residents"${opts.residents ? " checked" : ""}/> Include the pages located there</label>
        <div class="cx-taglist cx-exp-types"${opts.residents ? "" : " hidden"}><span class="cx-dim">Which:</span>${typeKeys.map((k) => chip(k, t(k), plan.types[k], all || opts.types.includes(k))).join("") || '<span class="cx-dim">nobody is located here yet</span>'}${typeKeys.length > 1 ? chip("*", "All types", null, all) : ""}</div>
        <label class="cx-check"><input type="checkbox" data-opt="cards"${opts.cards ? " checked" : ""}/> ${isEnc ? "Also the NPCs and places shown as cards inside the encounters" : "Also pages shown as page cards on those places"}</label>` : ""}
        <label class="cx-check"><input type="checkbox" data-opt="hidden"${opts.hidden ? " checked" : ""}/> Include sections hidden from players (Secrets …) <span class="cx-dim">– marked <code>hidden</code> in the data</span></label>
        <label class="cx-check"><input type="checkbox" data-cp="enabled"${opts.checkpoints.enabled ? " checked" : ""}/> Timeline milestones as checkpoints <span class="cx-dim">– off by default, the mapping is not always right</span></label>
        ${opts.checkpoints.enabled ? `<div class="cx-exp-cp">${timelines && timelines.length > 1 ? `<select class="cx-input" data-cp="timeline">${timelines.map((tl) => `<option value="${esc(tl.id)}"${opts.checkpoints.timeline === tl.id ? " selected" : ""}>${esc(tl.name)}</option>`).join("")}</select>` : ""}<select class="cx-input" data-cp="scope"><option value="all"${opts.checkpoints.scope === "all" ? " selected" : ""}>All milestones</option><option value="linked"${opts.checkpoints.scope === "linked" ? " selected" : ""}>Only those linked to the exported pages</option></select></div>` : ""}
      </div>
      <div class="cx-exp-list">${items.length ? items.map((i) => `<label class="cx-exp-row"><input type="checkbox" data-pick="${i.id}"${opts.exclude.includes(i.id) ? "" : " checked"}/><span class="cx-exp-title">${esc((cx.pages.get(i.id) || {}).icon || "")} ${esc(i.title)}</span><span class="cx-tag cx-tag-${(TYPES[i.type] || TYPES.page).color}">${esc(t(i.type))}</span><span class="cx-dim cx-exp-via">${i.role === "encounter" ? "encounter #" + i.index : i.role === "place" ? "place" : i.role === "embedded" ? "item → " + ((cx.pages.get(i.via.id) || {}).type && (isPlace(cx.pages.get(i.via.id).type) || cx.pages.get(i.via.id).type === "encounter") ? "section" : "dialogue topic") + " of " + esc(i.via.title) : i.via ? "in " + esc(i.via.title) + (i.source === "card" ? " (card)" : "") : ""}</span></label>`).join("") : '<div class="cx-dim">Only the page itself is exported.</div>'}</div>
      <div class="cx-exp-cfg"><button type="button" class="cx-link" data-cfg>${showCfg ? "▾" : "▸"} Kurator inbox: ${cfg.inbox ? "<code>" + esc(cfg.inbox) + "</code>" : "not set"}</button>
        ${showCfg ? `<div class="cx-exp-cfgbody"><div class="cx-dim">“Send” drops the package into this folder; Kurator (or an importer) picks it up from there.</div><div class="cx-taglist"><button type="button" class="cx-btn" data-set="inbox">${cfg.inbox ? "Change folder…" : "Choose folder…"}</button><button type="button" class="cx-chip${cfg.mode === "folder" ? " is-on" : ""}" data-mode="folder" title="A folder with export.json and assets/">Folder</button><button type="button" class="cx-chip${cfg.mode === "zip" ? " is-on" : ""}" data-mode="zip" title="One .zip file">Zip file</button><button type="button" class="cx-btn" data-set="open">${cfg.openUrl ? "Open-Kurator link ✓" : "Open-Kurator link…"}</button><button type="button" class="cx-btn" data-set="back" title="A folder Kurator writes its packages for Kodex into (with .ready files); they appear in the sidebar for review">${cfg.returnInbox ? "Return folder ✓" : "Return folder…"}</button></div></div>` : ""}</div>
      ${(plan.warnings || []).length ? `<div class="cx-dim cx-exp-warn">${plan.warnings.map((w) => "⚠ " + esc(w)).join("<br>")}</div>` : ""}
      <div class="cx-dim cx-exp-note">${esc(note)}</div>
      <div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Close</button><button type="button" class="cx-btn" data-act="json">Copy JSON</button><button type="button" class="cx-btn" data-act="zip">Save package (.zip)</button><button type="button" class="cx-btn${live.running ? " cx-btn-primary" : ""}" data-act="push"${live.running ? "" : " disabled"} title="${live.running ? "Send it straight to the open Kurator – it shows a review there" : "Kurator is not running (or its live link is off)"}">Push to Kurator${live.running && live.context && live.context.campaignName ? " · " + esc(live.context.campaignName) : ""}</button><button type="button" class="cx-btn${live.running ? "" : " cx-btn-primary"}" data-act="send"${cfg.inbox ? "" : " disabled"} title="${cfg.inbox ? "Write the package into the Kurator inbox" : "Choose an inbox folder first"}">Send to Kurator</button></div></div>`;
    wire(); wrap.focus();
  }
  const refresh = async () => { remember(opts); await load(); };

  function wire() {
    const q = (s) => wrap.querySelectorAll(s);
    wrap.querySelector("[data-x]").onclick = close;
    q("[data-opt]").forEach((el) => (el.onchange = () => { opts[el.dataset.opt] = el.checked; refresh(); }));
    q("[data-type]").forEach((el) => (el.onclick = () => {
      const k = el.dataset.type; const all = opts.types.includes("*");
      if (k === "*") opts.types = all ? ["npc"] : ["*"]; else { const cur = all ? Object.keys(plan.types) : opts.types; opts.types = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]; if (!opts.types.length) opts.types = [k]; }
      refresh();
    }));
    q("[data-pick]").forEach((el) => (el.onchange = () => { const id = el.dataset.pick; opts.exclude = el.checked ? opts.exclude.filter((x) => x !== id) : [...opts.exclude, id]; note = ""; draw(); }));
    q("[data-cp]").forEach((el) => (el.onchange = async () => {
      const k = el.dataset.cp;
      if (k === "enabled") { opts.checkpoints.enabled = el.checked; if (el.checked) { await ensureTimelines(); if (!opts.checkpoints.timeline && timelines[0]) opts.checkpoints.timeline = timelines[0].id; } } else opts.checkpoints[k] = el.value;
      note = ""; draw();
    }));
    wrap.querySelector("[data-cfg]").onclick = () => { showCfg = !showCfg; draw(); };
    q("[data-mode]").forEach((el) => (el.onclick = async () => { await saveKurator({ mode: el.dataset.mode }); cfg.mode = el.dataset.mode; draw(); }));
    q("[data-set]").forEach((el) => (el.onclick = async () => {
      if (el.dataset.set === "inbox") { const v = await askText("Kurator inbox folder (full path on this computer)", "C:\\Users\\you\\Kurator\\inbox", cfg.inbox); if (v === null) return; await saveKurator({ inbox: v }); cfg.inbox = v; }
      else if (el.dataset.set === "back") { const v = await askText("Folder Kurator writes packages for Kodex into (optional, empty = none)", "C:\\Users\\you\\Kurator\\to-kodex", cfg.returnInbox || ""); if (v === null) return; await saveKurator({ returnInbox: v }); cfg.returnInbox = v; }
      else { const v = await askText("Link that opens Kurator after sending (optional, empty = none). {file} is replaced by the package path.", "astratera-kurator://import?file={file}", cfg.openUrl); if (v === null) return; await saveKurator({ openUrl: v }); cfg.openUrl = v; }
      draw();
    }));
    q("[data-act]").forEach((el) => (el.onclick = () => act(el.dataset.act)));
  }

  async function act(what) {
    if (busy) return; busy = true; const body = { id: rootId, options: opts };
    try {
      if (what === "push") {
        const r = await post("/api/export/push", body); const d = await r.json().catch(() => ({}));
        if (!r.ok) note = (d.error || "Pushing failed.") + (d.fallback ? " Use “Send to Kurator” (inbox) or save the package instead." : ""); else { note = `Pushed ${d.entities} page${d.entities === 1 ? "" : "s"} to Kurator${d.campaign ? " (" + d.campaign + ")" : ""} – it opens a review there.`; cx.toast("Pushed to Kurator"); watchPush(d.importId); }
      } else if (what === "send") {
        const r = await post("/api/export/send", body); const d = await r.json().catch(() => ({}));
        if (!r.ok) note = d.error || "Sending failed."; else {
          note = `Sent ${d.entities} page${d.entities === 1 ? "" : "s"} to ${d.path}` + (d.missing && d.missing.length ? ` · ${d.missing.length} picture${d.missing.length === 1 ? "" : "s"} missing in the workspace` : "") + ".";
          cx.toast("Sent to the Kurator inbox");
          if (d.open) { try { window.open(d.open); } catch (_) { /* no handler */ } }
        }
      } else if (what === "zip") {
        const r = await post("/api/export", { ...body, format: "zip" }); if (!r.ok) throw new Error("export failed");
        const blob = await r.blob(); const name = ((/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "") || [])[1]) || "kurator-export.zip";
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        note = "Saved " + name;
      } else if (what === "json") {
        const r = await post("/api/export", { ...body, format: "json" }); if (!r.ok) throw new Error("export failed");
        const text = await r.text(); try { await navigator.clipboard.writeText(text); note = "JSON copied (" + Math.round(text.length / 1024) + " KB). Pictures are not part of it – use the zip or the inbox for those."; cx.toast("Copied the export JSON"); } catch (_) { note = "The clipboard is not available here."; }
      }
    } catch (e) { note = "That did not work: " + e.message; }
    busy = false; draw();
  }

  /** Once Kurator has applied a push it reports which Kurator entity belongs to which page: store those links (for "Open in Kurator"). Gives up after a few minutes. */
  function watchPush(importId) { if (!importId) return; let n = 0; const tick = async () => { n++; try { const d = await (await post("/api/kurator/push-status", { importId })).json(); if (d && (d.status === "applied" || d.status === "cancelled")) return; } catch (_) { /* Kurator closed */ } if (n < 60) setTimeout(tick, 5000); }; setTimeout(tick, 4000); }
  wrap.innerHTML = `<div class="cx-modal cx-fill cx-exp"><div class="cx-modal-title">:kurator: Export to Kurator</div><div class="cx-dim">Looking at ${esc(root.title || "the page")}…</div></div>`;
  await load();
}
