/** Small context menu at a position. items: { head } | { label, fn, color? (a dot in front) } */
import { esc } from "../cx.js";

/** `onCancel` runs when the menu is closed without choosing (click elsewhere, Escape) – so something waiting for the choice can stop waiting. */
export function popMenu(x, y, items, { onCancel = null } = {}) {
  document.querySelectorAll(".cx-at-menu").forEach((m) => m.remove());
  const m = document.createElement("div"); m.className = "cx-menu cx-at-menu"; m.style.display = "block";
  m.innerHTML = items.map((it, i) => it.head ? `<div class="cx-menu-head">${esc(it.head)}</div>` : `<div class="cx-menu-item" data-i="${i}"><span class="cx-menu-text"><span class="cx-menu-title">${it.color ? `<i class="cx-menu-dot" style="background:${it.color}"></i>` : ""}${esc(it.label)}</span></span></div>`).join("");
  document.body.appendChild(m);
  m.style.left = Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 8)) + "px"; m.style.top = Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 8)) + "px";
  let picked = false; const close = () => { m.remove(); document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", onKey, true); if (!picked && onCancel) onCancel(); };
  const away = (e) => { if (!m.contains(e.target)) close(); }; const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("mousedown", away, true); document.addEventListener("keydown", onKey, true);
  m.querySelectorAll("[data-i]").forEach((n) => (n.onclick = () => { const it = items[Number(n.dataset.i)]; picked = true; close(); it.fn(); }));
}
