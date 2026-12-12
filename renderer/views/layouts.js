/**
 * Window layouts (desktop app: File › Window layouts, Ctrl+Alt+L): save every open window with its tabs and its place on the screen under a name,
 * and bring such a layout back later from a searchable list. The saving / closing / opening of windows is done by the desktop app (electron/main.js);
 * this is the dialogs. `titleOf(location)` is the same function the tab titles use.
 */
import { cx, api, esc, fold, askText, confirmBox } from "../cx.js";
import * as LAY from "../../src/layouts.js";

const LAST = "cx.layout.last"; // the name used last – offered again when saving
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");

async function fetchList() {
  let info = null; try { info = await api.layouts(); } catch (e) { /* none */ }
  if (!info || !info.available) { cx.toast("Window layouts are part of the desktop app (File › Window layouts)."); return null; }
  return info.layouts || [];
}

/** Ask for a name and store the windows and tabs that are open right now. An existing name is replaced after a question. */
export async function saveLayout() {
  const list = await fetchList(); if (!list) return false;
  let last = ""; try { last = localStorage.getItem(LAST) || ""; } catch (e) { /* none */ }
  const name = await askText("Save current layout", "Name, e.g. Writing or Playing", last); if (!name) return false;
  const old = LAY.byName(list, name);
  if (old && !(await confirmBox({ title: "Replace “" + old.name + "”?", body: "This layout is replaced by the windows and tabs that are open now.", ok: "Replace" }))) return false;
  try {
    const r = await api.layoutAct("save", { name }); try { localStorage.setItem(LAST, r.layout.name); } catch (e) { /* none */ }
    const d = LAY.describe(r.layout); cx.toast((r.replaced ? "Updated" : "Saved") + " layout “" + r.layout.name + "” – " + plural(d.windows, "window") + ", " + plural(d.tabs, "tab"));
    return true;
  } catch (e) { cx.toast(String((e && e.message) || e)); return false; }
}

/** The searchable list. Enter / click loads (this closes the current windows and opens the saved ones); Update, Rename and Delete sit on the row. */
export async function loadLayout({ titleOf = (l) => l } = {}) {
  let list = await fetchList(); if (!list) return;
  const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
  wrap.innerHTML = `<div class="cx-modal cx-picker cx-laypick"><div class="cx-modal-title">Load a window layout</div><input class="cx-input" placeholder="Search by name or by what is open…" /><div class="cx-picker-list"></div>`
    + `<div class="cx-lay-foot"><button type="button" class="cx-btn cx-sb-mini" data-save>Save current layout…</button><span class="cx-dim">Loading closes the windows that are open now.</span></div></div>`;
  const input = wrap.querySelector("input"), box = wrap.querySelector(".cx-picker-list"); let items = [], idx = 0;
  const done = () => wrap.remove();
  const title = (l) => { try { return titleOf(l); } catch (e) { return l; } };
  const draw = () => {
    items = LAY.search(list, input.value, title, fold); idx = Math.min(idx, Math.max(0, items.length - 1));
    if (!items.length) { box.innerHTML = `<div class="cx-dim cx-lay-empty">${list.length ? "No layout matches." : "No layouts yet. Arrange your windows and tabs, then use <b>Save current layout…</b>."}</div>`; return; }
    box.innerHTML = items.map((l, i) => {
      const d = LAY.describe(l, title);
      const sub = d.lines.map((x, k) => (d.windows > 1 ? `<b>${k + 1}</b> ` : "") + esc(x)).join(`<span class="cx-lay-sep"> | </span>`);
      return `<div class="cx-picker-item cx-lay-row${i === idx ? " is-active" : ""}" data-i="${i}"><span class="cx-picker-title">${esc(l.name)}</span><span class="cx-dim">${esc(plural(d.windows, "window") + " · " + plural(d.tabs, "tab"))}</span>`
        + `<span class="cx-lay-acts"><button type="button" class="cx-btn cx-sb-mini" data-act="update" title="Replace it with the windows and tabs open now">Update</button><button type="button" class="cx-btn cx-sb-mini" data-act="rename">Rename</button><button type="button" class="cx-btn cx-sb-mini" data-act="delete">Delete</button></span>`
        + `<span class="cx-picker-sub cx-dim cx-lay-sub">${sub}</span></div>`;
    }).join("");
    const a = box.querySelector(".is-active"); if (a) a.scrollIntoView({ block: "nearest" });
  };
  const refresh = async () => { const l = await fetchList(); if (l) { list = l; draw(); } };
  const open = async (l) => {
    if (!l) return; done(); try { localStorage.setItem(LAST, l.name); } catch (e) { /* none */ }
    try { await api.layoutAct("load", { id: l.id }); } catch (e) { cx.toast(String((e && e.message) || e)); }
  };
  box.addEventListener("mousedown", async (e) => {
    const row = e.target.closest(".cx-lay-row"); if (!row) return; e.preventDefault(); const l = items[Number(row.dataset.i)]; if (!l) return;
    const act = e.target.closest("[data-act]"); if (!act) return open(l);
    const what = act.dataset.act;
    try {
      if (what === "delete") { if (await confirmBox({ title: "Delete “" + l.name + "”?", body: "Only the saved layout is removed – no page is touched.", ok: "Delete", danger: true })) { await api.layoutAct("delete", { id: l.id }); await refresh(); } }
      else if (what === "rename") { const n = await askText("Rename layout", "Name", l.name); if (n && n !== l.name) { await api.layoutAct("rename", { id: l.id, name: n }); await refresh(); } }
      else if (what === "update") { if (await confirmBox({ title: "Update “" + l.name + "”?", body: "It is replaced by the windows and tabs that are open now.", ok: "Update" })) { const r = await api.layoutAct("save", { name: l.name }); const d = LAY.describe(r.layout); cx.toast("Updated “" + l.name + "” – " + plural(d.windows, "window") + ", " + plural(d.tabs, "tab")); await refresh(); } }
    } catch (err) { cx.toast(String((err && err.message) || err)); }
    input.focus();
  });
  wrap.querySelector("[data-save]").onclick = async () => { done(); await saveLayout(); };
  input.addEventListener("input", () => { idx = 0; draw(); });
  wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(); });
  wrap.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    else if (e.key === "Enter" && e.target === input) { e.preventDefault(); open(items[idx]); }
  });
  document.body.appendChild(wrap); draw(); input.focus();
}
