/** Trash: deleted pages (with the sub pages that went with them). Restore puts them back; "Delete forever" is the only way anything is really removed. */
import { pageIconHtml, cx, api, esc, confirmBox, TYPES } from "../cx.js";

const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) + " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };

export function renderTrashView(box) {
  let dead = false;
  box.innerHTML = `<div class="cx-home cx-trash"><h1>🗑 Trash</h1><div class="cx-home-sub">Deleted pages stay here until you delete them forever. Sub pages come back with their parent.</div><div class="cx-trash-list"></div></div>`;
  const list = box.querySelector(".cx-trash-list");
  const draw = async () => {
    const items = await api.trash().catch(() => []); if (dead) return;
    list.innerHTML = items.map((p) => `<div class="cx-trash-row" data-id="${p.id}"><span class="cx-node-ico">${pageIconHtml(p)}</span><div class="cx-trash-main"><div class="cx-trash-title">${esc(p.title || "Untitled")}</div><div class="cx-dim">${esc((TYPES[p.type] || TYPES.page).label)} · deleted ${esc(when(p.trashedAt))}${p.pages > 1 ? ` · with ${p.pages - 1} sub page${p.pages === 2 ? "" : "s"}` : ""}</div></div><button type="button" class="cx-btn" data-a="restore">Restore</button><button type="button" class="cx-btn cx-btn-danger-ghost" data-a="purge">Delete forever</button></div>`).join("") || `<div class="cx-dim cx-trash-empty">The Trash is empty.</div>`;
    list.querySelectorAll("[data-a]").forEach((b) => (b.onclick = async () => {
      const id = b.closest("[data-id]").dataset.id; const it = items.find((x) => x.id === id);
      if (b.dataset.a === "restore") { await api.restoreTrash(id); await cx.reloadPages(); cx.toast(`Restored “${it.title || "Untitled"}”`); draw(); }
      else if (await confirmBox({ title: `Delete “${it.title || "Untitled"}” forever?`, body: `This removes the page${it.pages > 1 ? ` and its ${it.pages - 1} sub page${it.pages === 2 ? "" : "s"}` : ""} from the Trash. It cannot be undone.`, ok: "Delete forever", danger: true })) { await api.purgeTrash(id); draw(); }
    }));
  };
  draw();
  return () => { dead = true; };
}
