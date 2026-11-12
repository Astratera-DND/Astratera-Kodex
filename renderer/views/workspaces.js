/**
 * Workspace switcher (the button under the brand in the sidebar, and File › Workspace in the desktop app):
 * recent workspaces, new workspace, save as (a copy), rename. Switching is done by the desktop app (it restarts the local server on the other
 * folder and reloads the windows); in a plain browser only rename is available.
 */
import { cx, api, askText, confirmBox, esc } from "../cx.js";
import { popMenu } from "./menu.js";

/** Write everything that is still waiting to be saved (pages, settings) – the server is about to move to another folder. */
export async function flushAll() { window.dispatchEvent(new Event("beforeunload")); await new Promise((r) => setTimeout(r, 350)); }

export async function renameWorkspace() {
  const cur = cx.settings.name || ""; const name = await askText("Rename workspace", "Name", cur); if (!name || name.trim() === cur) return;
  const r = await api.workspaceAct("rename", { name: name.trim() }); cx.settings.name = r.name; document.title = r.name + " – Astratera Kodex";
  document.querySelectorAll(".cx-ws-name").forEach((e) => (e.textContent = r.name)); const h1 = document.querySelector(".cx-home h1"); if (h1) h1.textContent = r.name;
  cx.toast("Workspace renamed to “" + r.name + "” (the folder keeps its name)");
}
export async function newWorkspace() {
  const name = await askText("New workspace", "Name of the new world", ""); if (!name) return;
  cx.toast("Choose where the new workspace folder goes…"); await flushAll(); await api.workspaceAct("new", { name: name.trim() });
}
export async function saveWorkspaceAs() {
  const name = await askText("Save workspace as…", "Name of the copy", (cx.settings.name || "Workspace") + " (copy)"); if (!name) return;
  cx.toast("Choose the folder for the copy…"); await flushAll(); await api.workspaceAct("save-as", { name: name.trim() });
}
export async function openWorkspaceFolder(dir = null) { await flushAll(); await api.workspaceAct("open", dir ? { dir } : {}); }

export async function openWorkspaceMenu(x, y) {
  let info = null; try { info = await api.workspaces(); } catch (e) { /* offline */ }
  const items = [];
  if (info && info.canSwitch) {
    items.push({ head: "Recent workspaces" });
    const rec = info.recent.slice(0, 10);
    if (!rec.length) items.push({ label: "(none yet)", fn: () => {} });
    for (const r of rec) items.push({ label: (r.current ? "✓ " : "") + r.name + (r.missing ? " – folder missing" : ""), fn: async () => {
      if (r.current) return;
      if (r.missing) { if (await confirmBox({ title: "Folder missing", body: "“" + r.name + "” is not at " + r.dir + " any more. Remove it from the list?", ok: "Remove" })) await api.workspaceAct("forget", { dir: r.dir }); return; }
      await openWorkspaceFolder(r.dir);
    } });
    items.push({ head: "Workspace" }, { label: "New workspace…", fn: newWorkspace }, { label: "Open another folder…", fn: () => openWorkspaceFolder() }, { label: "Save workspace as…", fn: saveWorkspaceAs });
  } else items.push({ head: "Workspace" });
  if (window.KODEX_ONLINE && window.KODEX_ONLINE.campaigns > 1) items.push({ label: "Switch campaign…", fn: async () => { await flushAll(); location.href = location.pathname; } });
  items.push({ label: "Rename workspace…", fn: renameWorkspace });
  popMenu(x, y, items);
}
