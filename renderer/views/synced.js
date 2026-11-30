/**
 * Synced blocks in the editor and in the app.
 *  - mountSyncedBlock: the node view body – a header ("Synced · used in N places") and an embedded rich-text editor that edits the shared content
 *  - pickSynced: choose an existing block (or make a new one) to insert
 *  - renderSyncedManager: the "Synced blocks" page – every block, where it is used, rename / delete (only unused blocks)
 */
import { cx, api, esc, askText, confirmBox } from "../cx.js";
import { popMenu } from "./menu.js";
import { createEditor } from "../editor/editor.js";
import { docText } from "../../src/docText.js";

const label = (b) => (b && b.name) || "";
const firstLine = (t) => String(t || "").split("\n").map((x) => x.trim()).find(Boolean) || "(empty)";

/**
 * Fill `dom` (the node view element) with a synced block. Returns { destroy, flush, ...}.
 * actions: { unsync(doc), remove(), isEditable() }
 */
export function mountSyncedBlock(dom, id, actions) {
  let m = null, editor = null, dead = false, timer = null, pending = null, remoteWhileFocused = false;
  dom.innerHTML = `<div class="cx-synced-bar"><span class="cx-synced-tag">🔗</span><span class="cx-synced-name">Synced block</span><span class="cx-synced-used"></span><span class="cx-spacer"></span><button type="button" class="cx-synced-btn" data-a="where" title="Where is this block used?">Used in …</button><button type="button" class="cx-synced-btn" data-a="more" title="More">⋯</button></div><div class="cx-synced-body"></div>`;
  const body = dom.querySelector(".cx-synced-body"), nameEl = dom.querySelector(".cx-synced-name"), usedEl = dom.querySelector(".cx-synced-used"), whereBtn = dom.querySelector('[data-a="where"]');
  const users = () => cx.syncedUsers(id);
  const drawBar = () => {
    const b = cx.syncedCache.get(id); const u = users(); nameEl.textContent = (b && b.name) || "Synced block";
    usedEl.textContent = u.length > 1 ? `· used in ${u.length} places` : u.length === 1 ? "· used in 1 place" : "· not saved on a page yet";
    whereBtn.textContent = u.length > 1 ? `${u.length} places` : "Where used"; dom.classList.toggle("is-shared", u.length > 1);
  };
  const flush = async () => { clearTimeout(timer); if (pending) { const d = pending; pending = null; await cx.syncedSave(id, d, dom); } };
  const showWhere = (el) => {
    const u = users(); const r = el.getBoundingClientRect(); const here = (cx.currentPageId && cx.currentPageId()) || null;
    popMenu(r.left, r.bottom + 4, [{ head: u.length ? `Used in ${u.length} page${u.length === 1 ? "" : "s"}` : "Not used on any saved page" }, ...u.map((p) => ({ label: `${p.icon || "📄"} ${p.title || "Untitled"}${p.id === here ? "  (this page)" : ""}`, fn: () => cx.openPage(p.id, { newTab: true }) }))]);
  };
  const menu = (el) => {
    const r = el.getBoundingClientRect(); const ed = actions.isEditable();
    popMenu(r.left, r.bottom + 4, [
      { head: "Synced block" },
      { label: "Where is it used…", fn: () => showWhere(el) },
      ...(ed ? [
        { label: "Rename…", fn: async () => { const n = await askText("Name of this synced block", "e.g. Mara – harbour contact", (cx.syncedCache.get(id) || {}).name || ""); if (n !== null) { await cx.syncedRename(id, n); } } },
        { label: "Unsync – make this a normal copy", fn: async () => { await flush(); const b = await cx.syncedGet(id, true); if (b && b.doc) actions.unsync(b.doc); } },
        { label: "Remove from this page", fn: () => actions.remove() },
        { label: "Unsync everywhere…", fn: async () => { await flush(); await unsyncEverywhere(id, { inPage: true }); } },
      ] : []),
      { label: "Version history…", fn: async () => { await flush(); historyDialog(id); } },
      { label: "Open Synced blocks list", fn: () => cx.openPage("synced") },
    ]);
  };
  dom.querySelector('[data-a="where"]').onclick = (e) => { e.preventDefault(); showWhere(e.currentTarget); };
  dom.querySelector('[data-a="more"]').onclick = (e) => { e.preventDefault(); menu(e.currentTarget); };

  const readOnlyNow = () => !actions.isEditable() || document.body.classList.contains("read-mode");
  const start = async () => {
    const b = await cx.syncedGet(id); if (dead) return;
    if (!b || b.missing) { dom.classList.add("is-missing"); body.innerHTML = `<div class="cx-synced-missing">This synced block no longer exists.${actions.isEditable() ? ` <button type="button" class="cx-link" data-a="drop">Remove it from this page</button>` : ""}</div>`; const d = body.querySelector("[data-a=drop]"); if (d) d.onclick = () => actions.remove(); drawBar(); return; }
    // a block inside itself would recurse: show a notice instead of the editor
    const up = dom.parentElement && dom.parentElement.closest(".cx-synced");
    if (up && up.dataset.syncId === id) { body.innerHTML = `<div class="cx-synced-missing">This block contains itself.</div>`; return; }
    dom.dataset.syncId = id; drawBar();
    editor = createEditor({ element: body, doc: b.doc, editable: !readOnlyNow(), compact: true, blockTools: true, placeholder: "Synced content – shown on every page that uses this block",
      onUpdate: (ed) => { pending = ed.getJSON(); clearTimeout(timer); timer = setTimeout(flush, 600); } });
    // Ctrl+Home / Ctrl+End: some browsers move the caret out of an embedded editor to the page editor around it – keep it inside
    body.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "End" || e.key === "Home") && editor && !editor.isDestroyed) { e.preventDefault(); editor.commands.focus(e.key === "End" ? "end" : "start"); } });
    body.addEventListener("focusout", () => setTimeout(() => { if (remoteWhileFocused && editor && !editor.isFocused) { remoteWhileFocused = false; applyRemote(); } }, 60));
  };
  const applyRemote = () => { const b = cx.syncedCache.get(id); if (!b || b.missing || !editor || editor.isDestroyed) return; if (JSON.stringify(editor.getJSON()) !== JSON.stringify(b.doc)) editor.commands.setContent(b.doc, false); };
  const off = cx.on((w, d) => {
    if (w === "pages" || w === "synced-list") drawBar();
    if (w === "synced" && d && d.id === id) {
      drawBar(); if (d.source === dom) return; // our own save
      if (editor && !editor.isDestroyed) { if (editor.isFocused) remoteWhileFocused = true; else applyRemote(); }
    }
  });
  const obs = new MutationObserver(() => { if (editor && !editor.isDestroyed) editor.setEditable(!readOnlyNow()); }); obs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  start();
  return { flush, destroy() { dead = true; off(); obs.disconnect(); if (pending) { const d = pending; pending = null; cx.syncedSave(id, d, dom).catch(() => {}); } clearTimeout(timer); if (editor && !editor.isDestroyed) editor.destroy(); } };
}

/** True when `editor` is the embedded editor of a synced block (blocks cannot be nested). */
/** Name for a synced block that is about to be made (null = cancelled; an empty name is allowed). */
export const askSyncedName = (preset = "") => askText("Name of the new synced block", "e.g. Mara – harbour contact", preset).then((n) => (n === null ? null : n.trim().slice(0, 120)));
export const inSynced = (editor) => !!(editor && editor.view && editor.view.dom.closest && editor.view.dom.closest(".cx-synced"));

// ---------------------------------------------------------------- version history / unsync everywhere
const stamp = (t) => { const d = new Date(Number(t)); return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) + ", " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };

/** Earlier versions of a synced block, with Restore. The current content is kept as a version first. */
export async function historyDialog(id) {
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
  wrap.innerHTML = `<div class="cx-modal cx-history"><div class="cx-modal-title">Version history</div><div class="cx-dim">Every few minutes of editing keeps the previous state. Restoring keeps the current content as a version too, so nothing is lost.</div><div class="cx-hist-list"></div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Close</button></div></div>`;
  document.body.appendChild(wrap); const close = () => wrap.remove(); wrap.querySelector("[data-x]").onclick = close;
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) close(); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  const list = wrap.querySelector(".cx-hist-list"); const [versions, cur] = await Promise.all([api.syncedVersions(id).catch(() => []), cx.syncedGet(id, true)]);
  const curText = cur && cur.doc ? docText(cur.doc).trim().slice(0, 400) : "";
  list.innerHTML = `<div class="cx-hist-row is-current"><div class="cx-hist-when">Current${cur && cur.updatedAt ? ` · ${esc(stamp(Date.parse(cur.updatedAt)))}` : ""}</div><div class="cx-hist-text">${esc(curText || "(empty)")}</div></div>` +
    (versions.map((v) => `<div class="cx-hist-row" data-t="${v.t}"><div class="cx-hist-main"><div class="cx-hist-when">${esc(stamp(v.t))}</div><div class="cx-hist-text">${esc(v.text || "(empty)")}</div></div><button type="button" class="cx-btn" data-restore>Restore</button></div>`).join("") || `<div class="cx-dim cx-hist-none">No earlier versions yet – they appear as the block is edited.</div>`);
  list.querySelectorAll("[data-restore]").forEach((b) => (b.onclick = async () => {
    const t = b.closest("[data-t]").dataset.t; b.disabled = true; await api.syncedRestore(id, t); await cx.syncedGet(id, true); cx.emit("synced", { id, remote: true }); cx.toast(`Restored the version from ${stamp(t)}`); close();
  }));
  wrap.querySelector("[data-x]").focus();
}

/** Give every page that uses the block its own copy; the block stays (unused). inPage = called from an open page, which must be reloaded afterwards. */
export async function unsyncEverywhere(id, { inPage = false } = {}) {
  const users = cx.syncedUsers(id); const b = cx.syncedCache.get(id) || cx.syncedMeta.find((x) => x.id === id) || {};
  const ok = await confirmBox({ title: "Unsync everywhere?", body: `${users.length ? `<b>${users.length}</b> page${users.length === 1 ? "" : "s"} (${users.slice(0, 4).map((p) => esc(p.title || "Untitled")).join(", ")}${users.length > 4 ? ", …" : ""}) get their own normal copy of this content. ` : ""}From then on they are independent: editing one no longer changes the others. The synced block itself stays in the Synced blocks list, unused.`, ok: "Unsync everywhere", danger: true });
  if (!ok) return false;
  if (inPage && cx.beforeBulk) await cx.beforeBulk();
  const r = await api.syncedUnsyncAll(id); await cx.reloadPages(); await cx.refreshSynced(true);
  if (inPage && cx.reloadView) await cx.reloadView();
  cx.emit("synced-list"); cx.toast(`${r.pages} page${r.pages === 1 ? "" : "s"} now ${r.pages === 1 ? "has its" : "have their"} own copy`); return true;
}

// ---------------------------------------------------------------- picker
/** Choose a synced block to insert. Resolves to a block id, "" for "new empty block" or null when cancelled. */
export function pickSynced() {
  return new Promise(async (resolve) => {
    await cx.refreshSynced(true);
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker"><div class="cx-modal-title">Insert a synced block</div><input class="cx-input" placeholder="Search synced blocks…" /><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let items = [], idx = 0;
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      items = [{ id: "", create: true }, ...cx.syncedMeta.filter((b) => !q || (b.name + " " + b.text).toLowerCase().includes(q))];
      idx = Math.min(idx, items.length - 1);
      list.innerHTML = items.map((b, i) => `<div class="cx-picker-item${i === idx ? " is-active" : ""}" data-i="${i}">${b.create ? `＋ <span class="cx-picker-title">New empty synced block</span>` : `🔗 <span class="cx-picker-title">${esc(b.name || firstLine(b.text))}</span><span class="cx-dim">${b.refs.length ? `used in ${b.refs.length}` : "unused"}</span>`}${!b.create && b.name ? `<div class="cx-dim cx-picker-sub">${esc(firstLine(b.text))}</div>` : ""}</div>`).join("");
      list.querySelectorAll(".cx-picker-item").forEach((n) => { n.onmousedown = (e) => { e.preventDefault(); done(items[Number(n.dataset.i)].id); }; });
      const a = list.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" });
    };
    input.addEventListener("input", () => { idx = 0; draw(); });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      else if (e.key === "Enter") { e.preventDefault(); if (items[idx]) done(items[idx].id); }
    });
    document.body.appendChild(wrap); draw(); input.focus();
  });
}

// ---------------------------------------------------------------- manager page
export function renderSyncedManager(box) {
  const host = document.createElement("div"); host.className = "cx-home cx-syncedlist"; box.appendChild(host); let dead = false;
  const draw = async () => {
    await cx.reloadPages(); await cx.refreshSynced(true); if (dead) return;
    const list = cx.syncedMeta;
    host.innerHTML = `<h1>🔗 Synced blocks</h1><div class="cx-home-sub">Content that lives once and is shown on several pages. Editing it anywhere changes it everywhere. Removing a block from a page never deletes its content – unused blocks stay here until you delete them.</div>
      <div class="cx-sync-rows">${list.map((b) => `<div class="cx-sync-row" data-id="${b.id}"><div class="cx-sync-main"><div class="cx-sync-title">🔗 ${esc(b.name || firstLine(b.text))}${b.refs.length ? "" : ` <span class="cx-tag cx-tag-yellow">unused</span>`}</div>${b.name ? `<div class="cx-dim cx-sync-prev">${esc(firstLine(b.text))}</div>` : ""}<div class="cx-sync-pages">${b.refs.length ? b.refs.map((pid) => { const p = cx.pages.get(pid); return p ? `<a class="cx-rel" href="#" data-open="${p.id}">${esc(p.icon || "📄")} ${esc(p.title || "Untitled")}</a>` : ""; }).join(" ") : `<span class="cx-dim">Not used on any page.</span>`}</div></div><button type="button" class="cx-btn" data-a="history">History</button><button type="button" class="cx-btn" data-a="rename">Rename</button><button type="button" class="cx-btn" data-a="unsyncall" ${b.refs.length ? "" : 'disabled title="Not used on any page"'}>Unsync everywhere</button><button type="button" class="cx-btn cx-btn-danger-ghost" data-a="delete" ${b.refs.length ? 'disabled title="Still used on pages – remove or unsync it there first"' : ""}>Delete</button></div>`).join("") || `<div class="cx-dim cx-trash-empty">No synced blocks yet. In a page type <kbd>/synced</kbd>, or use a block's ⋮⋮ menu › <i>Make synced block</i>.</div>`}</div>`;
    host.querySelectorAll("[data-open]:not(.cx-toggle)").forEach((a) => (a.onclick = (e) => { e.preventDefault(); cx.openPage(a.dataset.open, { newTab: e.ctrlKey || e.metaKey }); }));
    host.querySelectorAll("[data-a]").forEach((b) => (b.onclick = async () => {
      const id = b.closest("[data-id]").dataset.id; const it = cx.syncedMeta.find((x) => x.id === id);
      if (b.dataset.a === "history") { historyDialog(id); return; }
      if (b.dataset.a === "unsyncall") { if (await unsyncEverywhere(id)) draw(); return; }
      if (b.dataset.a === "rename") { const n = await askText("Name of this synced block", "e.g. Mara – harbour contact", it.name || ""); if (n !== null) { await cx.syncedRename(id, n); draw(); } }
      else if (await confirmBox({ title: "Delete this synced block?", body: `“${esc(it.name || firstLine(it.text))}” is not used on any page. Its content is deleted (older versions stay in the workspace's backups folder).`, ok: "Delete", danger: true })) {
        try { await api.syncedDelete(id); cx.syncedCache.delete(id); draw(); } catch (e) { cx.toast("Still in use – not deleted"); draw(); }
      }
    }));
  };
  draw(); const off = cx.on((w) => { if (w === "synced-list") draw(); });
  return () => { dead = true; off(); };
}
