/** Small modal to choose a page. Resolves to a page id, "" for "none" (when allowed) or null when cancelled. */
import { pageIconHtml, cx, esc, fold, TYPES, ENCOUNTER_TYPES } from "../cx.js";

export function pickPage({ title = "Choose a page", filter = () => true, allowNone = false, noneLabel = "No parent (top level)", types = false } = {}) {
  // types: also offer the type overviews ("Monster" = all monsters) – for things that can belong to a whole type, like ideas and to-dos
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-picker"><div class="cx-modal-title">${esc(title)}</div><input class="cx-input" placeholder="Search…" /><div class="cx-picker-list"></div></div>`;
    const input = wrap.querySelector("input"), list = wrap.querySelector(".cx-picker-list"); let items = [], idx = 0;
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const q = fold(input.value);
      items = [...cx.pages.values()].filter((p) => p.kind !== "database" && filter(p) && (!q || fold(p.title).includes(q))).sort((a, b) => String(a.title).localeCompare(String(b.title))).slice(0, 60);
      if (types) { const ts = Object.keys(TYPES).filter((k) => k !== "page" && k !== "database" && !ENCOUNTER_TYPES.includes(k) && (!q || fold(TYPES[k].label).includes(q))).map((k) => cx.target("type:" + k)).filter(Boolean); items = [...ts, ...items]; }
      if (allowNone && !q) items.unshift({ id: "", title: noneLabel, none: true });
      idx = Math.min(idx, Math.max(0, items.length - 1));
      list.innerHTML = items.map((p, i) => { const t = TYPES[p.type] || TYPES.page; return `<div class="cx-picker-item${i === idx ? " is-active" : ""}" data-i="${i}">${p.none ? "∅" : pageIconHtml(p)} <span class="cx-picker-title">${esc(p.title || "Untitled")}</span>${p.none ? "" : p.isType ? `<span class="cx-tag cx-tag-${t.color}">Type · all ${esc(t.label)}</span>` : `<span class="cx-tag cx-tag-${t.color}">${esc(t.label)}</span>`}</div>`; }).join("") || `<div class="cx-search-empty">Nothing found</div>`;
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
