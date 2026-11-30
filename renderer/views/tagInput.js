/**
 * Tag field for ideas: type tags separated by commas; the list below suggests the tags already in use, one at a time
 * (picking "Ruinen" while typing "Archi, Ru" gives "Archi, Ruinen, "). Arrow keys + Enter/Tab pick, Esc closes.
 * attachTagInput(input) -> { destroy }. The field's parent should be position: relative (it is made so).
 */
import { cx, esc } from "../cx.js";
import * as IT from "../../src/ideaTags.js";

export function attachTagInput(input, { onChange = null } = {}) {
  const host = input.parentElement; if (host && getComputedStyle(host).position === "static") host.style.position = "relative";
  const pop = document.createElement("div"); pop.className = "cx-tagsug"; pop.hidden = true; host.appendChild(pop);
  let items = [], idx = -1;
  const close = () => { pop.hidden = true; idx = -1; };
  const draw = () => {
    const tok = IT.lastToken(input.value); const head = input.value.replace(/[^,;\n]*$/, ""); const have = new Set(IT.split(head).map((t) => t.toLowerCase()));
    items = cx.ideaTagInfo().filter((e) => !have.has(e.name.toLowerCase()) && (!tok || e.name.toLowerCase().includes(tok)) && e.name.toLowerCase() !== tok).slice(0, 8);
    if (!items.length) { close(); return; }
    pop.innerHTML = items.map((e, k) => `<div class="cx-tagsug-it${k === idx ? " is-on" : ""}" data-k="${k}"><span class="cx-dot cx-dot-${cx.ideaTagColor(e.name)}"></span>${esc(e.name)}<span class="cx-dim">${e.all}</span></div>`).join(""); pop.hidden = false;
  };
  const pick = (k) => { const e = items[k]; if (!e) return false; input.value = IT.complete(input.value, e.name); close(); input.focus(); if (onChange) onChange(); draw(); return true; };
  const onInput = () => { idx = -1; draw(); if (onChange) onChange(); };
  const onKey = (e) => {
    if (pop.hidden) { if (e.key === "ArrowDown") draw(); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); idx = (idx + 1) % items.length; draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); idx = (idx - 1 + items.length) % items.length; draw(); }
    else if ((e.key === "Enter" || e.key === "Tab") && idx >= 0) { e.preventDefault(); e.stopImmediatePropagation(); pick(idx); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  };
  pop.addEventListener("mousedown", (e) => { const it = e.target.closest("[data-k]"); if (it) { e.preventDefault(); pick(Number(it.dataset.k)); } });
  input.addEventListener("input", onInput); input.addEventListener("focus", draw); input.addEventListener("keydown", onKey, true); input.addEventListener("blur", () => setTimeout(close, 120));
  return { destroy() { pop.remove(); input.removeEventListener("input", onInput); input.removeEventListener("focus", draw); input.removeEventListener("keydown", onKey, true); } };
}
