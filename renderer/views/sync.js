/**
 * Online sync (desktop): the Sync dialog, the Settings panel, the sidebar badge and the check at start-up.
 * The work itself is src/sync.js (through /api/sync/…). Manual: nothing is sent or fetched until you press "Sync now".
 */
import { cx, esc } from "../cx.js";

const j = async (method, url, body) => {
  try {
    const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); const d = t ? JSON.parse(t) : {};
    return r.ok ? d : { error: d.error || "HTTP " + r.status, code: d.code, status: r.status };
  } catch (e) { return { error: e.message, code: "offline" }; }
};
export const syncApi = {
  info: () => j("GET", "/api/sync"), config: (c) => j("POST", "/api/sync/config", c), key: () => j("POST", "/api/sync/key", {}), test: (c) => j("POST", "/api/sync/test", c || {}),
  status: () => j("GET", "/api/sync/status"), run: (choices) => j("POST", "/api/sync/run", { choices: choices || {} }), progress: () => j("GET", "/api/sync/progress"),
  changes: () => j("GET", "/api/sync/changes"), diff: (path, kind) => j("POST", "/api/sync/diff", { path, kind }),
};

/** What the sidebar shows: { available, configured, here, there, both, error, checking } */
export const syncState = { available: false, configured: false, here: 0, there: 0, both: 0, inSync: true, error: null, checking: false, lastSync: null };
let onChange = () => {};
const bytes = (n) => (n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB");
const when = (iso) => { if (!iso) return "never"; const d = new Date(iso); return isNaN(d) ? "never" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); };
const nice = (e) => (e.code === "offline" ? "Can't reach the server – check your connection and the address. " + (e.error || "")
  : e.code === "key" ? "The server did not accept the sync key. " + (e.error && e.error !== "wrong sync key" ? e.error + ". " : "") + "Use Generate key in Settings › Online sync and put the line into kodex-config.php on the server."
  : e.code === "disabled" ? "Sync is switched off on the server: add a 'sync_key' to kodex-config.php there (Settings › Online sync › Generate key)." : e.error || "Something went wrong");

export function syncBadge() {
  if (!syncState.available) return "";
  const n = syncState.here + syncState.there + syncState.both;
  const label = !syncState.configured ? "set up" : syncState.checking ? "…" : syncState.error ? "offline" : n ? String(n) : "✓";
  const cls = !syncState.configured ? "" : syncState.error ? " is-err" : n ? " is-due" : " is-ok";
  return `<button type="button" class="cx-side-item" data-sync="1" title="Sync this campaign with your Kodex website">⇅ Online sync<span class="cx-side-n cx-sync-n${cls}">${label}</span></button>`;
}

/** Look at both sides (nothing is changed). Updates the badge; with `notify` a toast says when something is waiting. */
export async function checkSync({ notify = false } = {}) {
  if (!syncState.available || !syncState.configured || syncState.checking) return;
  syncState.checking = true; onChange();
  const s = await syncApi.status(); syncState.checking = false;
  if (s.error) { syncState.error = nice(s); onChange(); return s; }
  Object.assign(syncState, { error: null, here: s.here || 0, there: s.there || 0, both: s.both || 0, inSync: !!s.inSync, lastSync: s.lastSync }); onChange();
  if (notify && !s.inSync) {
    const bits = []; if (s.here) bits.push(`${s.here} changed here`); if (s.there) bits.push(`${s.there} changed on the server`); if (s.both) bits.push(`${s.both} changed on both`);
    cx.toast("Online sync: " + bits.join(", ") + ".", { action: { label: "Sync…", fn: openSyncDialog }, ms: 12000 });
  }
  return s;
}
/** Start-up: find out whether sync exists here (not in the browser version) and whether it is set up; check in the background; re-check when the computer comes back online. */
export async function initSync(redraw) {
  onChange = redraw || (() => {});
  const info = await syncApi.info(); if (info.error) { syncState.available = false; return; }
  syncState.available = true; syncState.configured = !!info.configured; syncState.lastSync = info.lastSync; onChange();
  try { const done = sessionStorage.getItem("codex.syncDone"); if (done) { sessionStorage.removeItem("codex.syncDone"); cx.toast(done, { ms: 6000 }); } } catch (e) { /* none */ }
  if (syncState.configured) {
    setTimeout(() => checkSync({ notify: true }), 2500);
    let last = Date.now(); let onlineT = null; window.addEventListener("online", () => { clearTimeout(onlineT); onlineT = setTimeout(() => { if (!document.hidden) checkSync({ notify: true }); }, 6000); }); // after waking the computer the network needs a moment: not the first thing that happens
    window.addEventListener("focus", () => { if (Date.now() - last > 15 * 60 * 1000) { last = Date.now(); checkSync({ notify: true }); } });
  }
}


// ---------------------------------------------------------------------------------------------- what exactly changed
const KIND = { push: "will be sent", pull: "will be fetched", merge: "will be merged", "delete-remote": "deleted here → will be deleted on the server", "delete-local": "deleted on the server → will be deleted here" };
const GROUPS = [["here", "Changed here", "will be sent to the server"], ["there", "Changed on the server", "will be fetched"], ["both", "Changed on both sides", "will be merged"], ["pictures", "Pictures & audio", "only copied, never changed"]];
const FIELD = { title: "Title", icon: "Icon", type: "Type", tags: "Tags", props: "Properties", relations: "Relations", parentId: "Parent page", cover: "Cover", order: "Order", color: "Colour" };
/** Marks the part of a line that differs (common start / end stay plain). */
function inlineDiff(a, b) {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let ja = a.length, jb = b.length; while (ja > i && jb > i && a[ja - 1] === b[jb - 1]) { ja--; jb--; }
  const f = (t, x, y) => esc(t.slice(0, x)) + (y > x ? `<mark>${esc(t.slice(x, y))}</mark>` : "") + esc(t.slice(y));
  return [f(a, i, ja), f(b, i, jb)];
}
function hunkHtml(h) {
  const one = h.removed.length === 1 && h.added.length === 1; const pair = one ? inlineDiff(h.removed[0], h.added[0]) : null;
  const ln = (cls, sign, t, html) => `<div class="cx-dl ${cls}"><span>${sign}</span><span>${html != null ? html : esc(t)}</span></div>`;
  return `<div class="cx-dhunk">${h.ctx ? `<div class="cx-dctx">in ${esc(h.ctx)}</div>` : ""}${h.before.map((t) => ln("is-ctx", "", t)).join("")}${h.removed.map((t, i) => ln("is-del", "−", t, pair ? pair[0] : null)).join("")}${h.added.map((t, i) => ln("is-add", "+", t, pair ? pair[1] : null)).join("")}${h.after.map((t) => ln("is-ctx", "", t)).join("")}</div>`;
}
function partHtml(p) {
  const out = [`<div class="cx-dside is-${p.side}">${esc(p.label)}</div>`];
  if (p.same) out.push(`<div class="cx-dim">No visible difference (only internal data).</div>`);
  if (p.fields && p.fields.length) out.push(`<table class="cx-dfields">${p.fields.map((f) => `<tr><td>${esc(FIELD[f.field] || f.field)}</td><td class="is-del">${esc(f.before)}</td><td>→</td><td class="is-add">${esc(f.after)}</td></tr>`).join("")}</table>`);
  if (p.hunks && p.hunks.length) out.push(p.hunks.slice(0, 40).map(hunkHtml).join("") + (p.hunks.length > 40 ? `<div class="cx-dim">… and ${p.hunks.length - 40} more places</div>` : ""));
  if (p.tooLarge) out.push(`<div class="cx-dim">The text changed in many places.</div>`);
  if (p.entries && p.entries.length) out.push(`<div class="cx-dhunk">${p.entries.map((e) => `<div class="cx-dpath">${esc(e.path)}</div>` + (e.op !== "added" ? `<div class="cx-dl is-del"><span>−</span><span>${esc(e.before)}</span></div>` : "") + (e.op !== "removed" ? `<div class="cx-dl is-add"><span>+</span><span>${esc(e.after)}</span></div>` : "")).join("")}</div>`);
  return out.join("");
}
export function diffHtml(d) {
  if (d.error) return `<div class="cx-sync-err">${esc(d.error)}</div>`;
  let h = d.note ? `<div class="cx-dnote${d.conflicts && d.conflicts.length ? " is-warn" : ""}">${esc(d.note)}</div>` : "";
  if (d.size != null && !d.parts.length) h += `<div class="cx-dim">${esc(d.title)} · ${bytes(d.size)}</div>`;
  h += d.parts.map(partHtml).join("");
  if (d.conflicts && d.conflicts.length) h += `<div class="cx-dim">Same place edited: ${d.conflicts.slice(0, 6).map((c) => esc(String(c))).join("; ")}</div>`;
  return h;
}
export function changesHtml(items) {
  if (!items.length) return "";
  const pick = (i) => i.group === "pictures" ? "" : i.group === "both"
    ? `<select class="cx-chg-s" title="What to do with this page"><option value="">Merge both</option><option value="mine">Keep mine</option><option value="server">Keep server's</option></select>`
    : `<label class="cx-chg-pick" title="${i.group === "here" ? "Throw away my change: the server's version comes back here" : "Throw away the server's change: my version replaces it there"}"><input type="checkbox" class="cx-chg-x"/> Discard</label>`;
  return `<div class="cx-chg">` + GROUPS.map(([g, name, note]) => {
    const list = items.filter((i) => i.group === g); if (!list.length) return "";
    return `<details class="cx-chg-g"${g === "pictures" ? "" : " open"}><summary>${esc(name)} <span class="cx-dim">· ${list.length} · ${esc(note)}</span></summary>${g === "here" || g === "there" ? `<div class="cx-chg-all"><button type="button" class="cx-link" data-all="${g}">Tick all to discard</button> <button type="button" class="cx-link" data-none="${g}">Untick all</button></div>` : ""}` + list.map((i) => `<div class="cx-chg-i" data-path="${esc(i.path)}" data-kind="${esc(i.kind)}" data-group="${g}"><div class="cx-chg-row">${pick(i)}<button type="button" class="cx-chg-h"><span class="cx-chg-c">▸</span><span class="cx-chg-t">${i.icon ? esc(i.icon) + " " : ""}${esc(i.title)}</span><span class="cx-chip">${esc(i.type || i.label)}</span><span class="cx-dim cx-chg-k" data-k="${esc(KIND[i.kind] || "")}">${esc(KIND[i.kind] || "")}${i.size && g === "pictures" ? " · " + bytes(i.size) : ""}</span></button></div><div class="cx-chg-d" hidden></div></div>`).join("") + `</details>`;
  }).join("") + `</div>`;
}
const DISCARD_TEXT = { push: "my change is thrown away – the server's version comes back", "delete-remote": "my deletion is undone – the page comes back", pull: "the server's change is thrown away – my version replaces it", "delete-local": "the server's deletion is undone – the page is put back there", merge: "" };

// ---------------------------------------------------------------------------------------------- the dialog
export function openSyncDialog() {
  document.querySelector(".cx-sync-wrap")?.remove();
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-sync-wrap";
  wrap.innerHTML = `<div class="cx-modal cx-sync"><div class="cx-modal-title">Online sync</div><div class="cx-sync-body"></div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-settings>Settings…</button><span class="cx-spacer"></span><button type="button" class="cx-btn" data-refresh>Check again</button><button type="button" class="cx-btn cx-btn-primary" data-go>Sync now</button><button type="button" class="cx-btn" data-x>Close</button></div></div>`;
  document.body.appendChild(wrap); const body = wrap.querySelector(".cx-sync-body"); const go = wrap.querySelector("[data-go]"), refresh = wrap.querySelector("[data-refresh]");
  let running = false, timer = null; const close = () => { if (running) return; clearInterval(timer); wrap.remove(); };
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.querySelector("[data-x]").onclick = close; wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  wrap.querySelector("[data-settings]").onclick = async () => { if (running) return; close(); const m = await import("./settings.js"); m.openSettings("sync"); };

  const show = (html, { busy = false } = {}) => { body.innerHTML = html; go.disabled = busy; refresh.disabled = busy; };
  const summary = (s) => {
    if (s.inSync) return `<div class="cx-sync-ok">✓ Everything is in sync.</div>`;
    const row = (n, t) => (n ? `<div class="cx-sync-row"><b>${n}</b> ${t}</div>` : "");
    return row(s.here, `file${s.here === 1 ? "" : "s"} changed <b>here</b> – will be sent to the server`) + row(s.there, `file${s.there === 1 ? "" : "s"} changed <b>on the server</b> – will be fetched`) + row(s.both, `file${s.both === 1 ? "" : "s"} changed on <b>both</b> – will be merged (changes in different places are both kept; if the same place was changed, the newer version wins and the other stays in the page's backups)`)
      + ((s.assets && (s.assets.up || s.assets.down)) ? `<div class="cx-dim">Pictures / audio: ${s.assets.up} to upload (${bytes(s.bytes.up)} in all), ${s.assets.down} to download (${bytes(s.bytes.down)})</div>` : "")
      + (s.skipped ? `<div class="cx-dim">${s.skipped} file${s.skipped === 1 ? "" : "s"} of a type the server does not accept stay local.</div>` : "");
  };
  const choices = {}; // path -> "discard" | "mine" | "server"
  const refreshGo = () => { const n = Object.keys(choices).length; go.textContent = n ? `Sync now · discard ${n}` : "Sync now"; const w = body.querySelector(".cx-chg-warn"); if (w) w.hidden = !n; };
  const setChoice = (it, v) => {
    const p = it.dataset.path; if (v) choices[p] = v; else delete choices[p]; it.classList.toggle("is-discard", !!v);
    const k = it.querySelector(".cx-chg-k"); k.textContent = v ? (v === "discard" ? DISCARD_TEXT[it.dataset.kind] : v === "mine" ? "my version replaces the server's" : "the server's version replaces mine") : k.dataset.k;
    const x = it.querySelector(".cx-chg-x"); if (x) x.checked = v === "discard"; const sel = it.querySelector(".cx-chg-s"); if (sel) sel.value = v === "discard" ? "" : v || ""; refreshGo();
  };
  const wireChanges = (host) => {
    host.addEventListener("click", async (e) => {
      const all = e.target.closest("[data-all],[data-none]"); if (all) { const g = all.dataset.all || all.dataset.none; host.querySelectorAll(`.cx-chg-i[data-group="${g}"]`).forEach((it) => setChoice(it, all.dataset.all ? "discard" : "")); return; }
      const hd = e.target.closest(".cx-chg-h"); if (!hd) return; const it = hd.closest(".cx-chg-i"), box = it.querySelector(".cx-chg-d"); const open = box.hidden; box.hidden = !open; hd.querySelector(".cx-chg-c").textContent = open ? "▾" : "▸";
      if (open && !it.dataset.loaded) { box.innerHTML = `<div class="cx-dim">Loading…</div>`; const d = await syncApi.diff(it.dataset.path, it.dataset.kind); box.innerHTML = diffHtml(d.error ? { error: nice(d) } : d); if (!d.error) it.dataset.loaded = "1"; }
    });
    host.addEventListener("change", (e) => { const it = e.target.closest(".cx-chg-i"); if (!it) return; if (e.target.classList.contains("cx-chg-x")) setChoice(it, e.target.checked ? "discard" : ""); else if (e.target.classList.contains("cx-chg-s")) setChoice(it, e.target.value); });
  };
  const loadChanges = async () => { for (const k of Object.keys(choices)) delete choices[k]; refreshGo();
    const host = body.querySelector(".cx-chg-host"); if (!host) return; const r = await syncApi.changes();
    if (!body.contains(host)) return; if (r.error) { host.innerHTML = ""; return; }
    host.innerHTML = changesHtml(r.items || []) + `<div class="cx-dim cx-chg-warn" hidden>Discarded versions are not lost: they are kept in the page\u2019s version history (and in the workspace folder .sync/discarded).</div>`; wireChanges(host);
  };
  const load = async () => {
    const info = await syncApi.info(); if (!info.configured) { show(`<p>Sync is not set up yet. Open <b>Settings › Online sync</b>, enter the address of your Kodex website and the sync key.</p>`); go.disabled = true; return; }
    show(`<div class="cx-dim">Looking at both sides…</div><div class="cx-sync-bar"><i style="width:30%" class="is-wait"></i></div>`, { busy: true });
    const s = await checkSync(); if (!s || s.error) { show(`<div class="cx-sync-err">${esc(nice(s || { error: "…" }))}</div>`); refresh.disabled = false; go.disabled = true; return; }
    show(`<div class="cx-dim">${esc(info.url)} · ${esc(info.campaign || "")} · last sync: ${esc(when(info.lastSync))}</div>${summary(s)}${s.inSync ? "" : `<div class="cx-chg-host"><div class="cx-dim">Reading the changes…</div></div>`}`); go.disabled = false; go.textContent = s.inSync ? "Sync again" : "Sync now"; if (!s.inSync) loadChanges();
  };
  refresh.onclick = load;
  go.onclick = async () => {
    running = true; show(`<div class="cx-sync-label">Starting…</div><div class="cx-sync-bar"><i style="width:2%"></i></div>`, { busy: true });
    try { await window.codexApp.flush(); } catch (e) { /* ok */ }
    timer = setInterval(async () => { const p = await syncApi.progress(); const pr = p && p.progress; if (!pr) return; const l = body.querySelector(".cx-sync-label"), bar = body.querySelector(".cx-sync-bar i"); if (l) l.textContent = pr.label || ""; if (bar) { bar.classList.remove("is-wait"); bar.style.width = Math.max(2, Math.round((pr.done / Math.max(1, pr.total)) * 100)) + "%"; } }, 350);
    const r = await syncApi.run({ ...choices }); clearInterval(timer); running = false;
    if (r.error) { show(`<div class="cx-sync-err">${esc(nice(r))}</div>`); refresh.disabled = false; go.disabled = false; checkSync(); return; }
    const parts = []; if (r.pushed) parts.push(`${r.pushed} sent`); if (r.pulled) parts.push(`${r.pulled} fetched`); if (r.merged.length) parts.push(`${r.merged.length} merged`); if (r.discarded) parts.push(`${r.discarded} discarded`); if (r.deleted) parts.push(`${r.deleted} removed`);
    const clashes = r.merged.filter((m) => m.conflicts && m.conflicts.length);
    const msg = r.nothing ? "Everything was already in sync." : "Sync done: " + (parts.join(", ") || "nothing to do") + (clashes.length ? ` · ${clashes.length} clash${clashes.length === 1 ? "" : "es"} (see backups)` : "") + (r.errors.length ? ` · ${r.errors.length} problem${r.errors.length === 1 ? "" : "s"}` : "");
    show(`<div class="${r.errors.length ? "cx-sync-err" : "cx-sync-ok"}">${esc(msg)}</div>`
      + (clashes.length ? `<div class="cx-sync-row">Same place edited on both sides – the newer version was kept, the other one is in the page's version history:</div><ul class="cx-sync-list">${clashes.map((m) => `<li>${esc(m.title)} <span class="cx-dim">(${m.conflicts.length})</span></li>`).join("")}</ul>` : "")
      + (r.errors.length ? `<ul class="cx-sync-list">${r.errors.slice(0, 8).map((e) => `<li>${esc(e.path)} – ${esc(e.error)}</li>`).join("")}</ul>` : ""));
    syncState.lastSync = new Date().toISOString(); go.textContent = "Sync again"; refresh.disabled = false; go.disabled = false;
    if (r.pulled || r.merged.length || r.deleted) { try { sessionStorage.setItem("codex.syncDone", msg); } catch (e) { /* none */ } setTimeout(() => location.reload(), 900); } // what came from the server is read fresh (pages, ideas, timelines, settings)
    else { await cx.reloadPages(); checkSync(); }
  };
  load();
}

// ---------------------------------------------------------------------------------------------- Settings tab
export async function renderSyncSettings(body) {
  const info = await syncApi.info();
  if (info.error) { body.innerHTML = `<div class="cx-set-cols"><div class="cx-set-col"><div class="cx-set-h">Online sync</div><div class="cx-dim">Sync is only available in the desktop app.</div></div></div>`; return; }
  body.innerHTML = `<div class="cx-set-cols"><div class="cx-set-col" style="max-width:760px">
    <div class="cx-set-h">Online sync</div>
    <div class="cx-dim">Keeps this campaign and its copy on your Kodex website (<code>…/kodex/</code>) in step – manually, whenever you press <b>Sync now</b>. This computer stays the master: nothing is fetched or sent without you. Pages changed in both places are merged; a page's older versions stay in its backups.</div>
    <label class="cx-set-field">Address of your Kodex<input class="cx-input" data-url placeholder="https://yoursite.de/kodex/" value="${esc(info.url)}"></label>
    <label class="cx-set-field">Sync key <span class="cx-dim">(saved only on this computer)</span><span class="cx-set-keyrow"><input class="cx-input" data-key type="password" placeholder="${info.hasKey ? "••••••••  (saved – type to replace)" : "paste the key from kodex-config.php"}" autocomplete="off"><button type="button" class="cx-btn" data-gen>Generate key</button></span></label>
    <div data-genout></div>
    <label class="cx-set-field">Campaign on the server<select class="cx-input" data-camp><option value="${esc(info.campaign)}">${esc(info.campaign || "– press Test connection –")}</option></select></label>
    <div class="cx-set-row"><button type="button" class="cx-btn cx-btn-primary" data-test>Test connection &amp; save</button><span data-testout class="cx-dim"></span></div>
    <div class="cx-dim" style="margin-top:14px">Last sync: ${esc(when(info.lastSync))}</div>
  </div></div>`;
  const $ = (s) => body.querySelector(s); const out = $("[data-testout]");
  $("[data-gen]").onclick = async () => {
    const r = await syncApi.key(); if (r.error) { $("[data-genout]").innerHTML = `<div class="cx-sync-err">${esc(r.error)}</div>`; return; }
    const line = `'sync_key' => '${r.key}',`;
    $("[data-genout]").innerHTML = `<div class="cx-sync-keybox"><div>New key saved on this computer. Put this line into <b>kodex-config.php</b> on the server (inside <code>return [ … ];</code>; copy <code>kodex-config.sample.php</code> if the file does not exist), then press <b>Test connection</b>:</div><code>${esc(line)}</code><button type="button" class="cx-btn" data-copy>Copy line</button></div>`;
    $("[data-copy]").onclick = () => { try { navigator.clipboard.writeText(line); cx.toast("Copied"); } catch (e) { /* none */ } };
    $("[data-key]").placeholder = "••••••••  (saved)"; syncState.configured = !!($("[data-url]").value.trim());
  };
  $("[data-test]").onclick = async () => {
    out.textContent = "Connecting…"; const url = $("[data-url]").value.trim(); const key = $("[data-key]").value.trim();
    const r = await syncApi.test({ url, ...(key ? { key } : {}), campaign: $("[data-camp]").value });
    if (r.error) { out.innerHTML = `<span class="cx-sync-err">${esc(nice(r))}</span>`; return; }
    const sel = $("[data-camp]"); const cur = r.campaign || sel.value;
    sel.innerHTML = (r.campaigns || []).map((c) => `<option value="${esc(c.dir)}"${c.dir === cur ? " selected" : ""}>${esc(c.name || c.dir)}${c.dir && c.name !== c.dir ? ` (${esc(c.dir)})` : ""}</option>`).join("") || `<option value="">–</option>`;
    if (!r.campaign && (r.campaigns || []).length > 1) { out.innerHTML = `<span class="cx-sync-ok">Connected. Choose the campaign above, then press the button again.</span>`; return; }
    await syncApi.config({ campaign: sel.value }); $("[data-key]").value = "";
    out.innerHTML = `<span class="cx-sync-ok">✓ Connected${r.campaignName ? " – campaign “" + esc(r.campaignName) + "”" : ""}. Saved.</span>`;
    syncState.available = true; syncState.configured = true; onChange(); checkSync();
  };
}
