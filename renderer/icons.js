/**
 * UI icons. Emoji written in UI strings (menus, buttons, titles …) are swapped for icons automatically (iconize / startIconizer),
 * so new UI text can simply use the emoji or a shortcode like ":kurator:" / ":d20:" / ":bulb:".
 *   - the emoji → icon table is renderer/iconmap.json; the SVGs are generated into iconset.js (scripts/gen-icons.js, Tabler Icons, MIT)
 *   - user content is never touched: the editor, inputs, `[data-emoji]` (a page's own emoji icon) are skipped
 *   - style (restyled for Kodex): sharp joins, thin stroke, cyan gradient from --icon-1/--icon-2; plain (theme text colour) in the sidebar
 */
import { TABLER, KURATOR_PNG } from "./iconset.js";
import CUSTOM from "./iconset.custom.json";
import MAP from "./iconmap.json";

const BODY = { ...TABLER, ...CUSTOM };
const EMOJI = MAP.emoji;
const names = new Set([...Object.keys(BODY), "kurator"]);
/** The icon names a user can choose (":name:") – every icon we ship except the app logo. */
export const iconNames = () => Object.keys(BODY).sort();
const CODE_ONLY = /^\s*:([a-z0-9-]+):\s*$/;
const VS = "️";

/** Icon markup (HTML). name: an icon name, "kurator" for the Kurator app icon. */
export function ico(name, cls = "") {
  if (name === "kurator") return `<span class="cx-i cx-i-img ${cls}" aria-hidden="true"><img src="${KURATOR_PNG}" alt=""></span>`;
  const b = BODY[name]; if (!b) return "";
  return `<span class="cx-i ${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke-linecap="butt" stroke-linejoin="miter">${b}</svg></span>`;
}
/** Markup for an icon value that may be a ":name:" Kodex icon, an emoji we have an icon for, or any other emoji (kept as written). For places the automatic swap does not reach (inside the editor). */
export function iconHtml(v) {
  const t = String(v == null ? "" : v).trim(); if (!t) return "";
  const m = /^:([a-z0-9-]+):$/.exec(t); if (m) return names.has(m[1]) ? ico(m[1]) : "";
  return icoFor(t) || t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
/** A big version for empty states / the home screen: the icon with a soft light at the bottom of its lines. */
export const icoBig = (name, size = 96) => `<span class="cx-i-big" style="--s:${size}px">${ico(name)}</span>`;
/** The icon for an emoji (HTML), or "" when there is none. */
export const icoFor = (emoji) => { const n = EMOJI[String(emoji).replace(/️/g, "")]; return n ? ico(n) : ""; };

const keys = Object.keys(EMOJI).sort((a, b) => b.length - a.length);
const RE = new RegExp("(?:" + keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")" + VS + "?|:([a-z0-9-]+):", "gu");
const stripRe = new RegExp("(?:" + keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")" + VS + "?\\s?", "gu");
/** Text without the emoji we know (tooltips, placeholders, <option>s – places that cannot show an icon). */
export const stripEmoji = (s) => String(s || "").replace(stripRe, "").replace(/:([a-z0-9-]+):/g, (m0, n) => (names.has(n) ? "" : m0)).replace(/^\s+/, "");

const SKIP = "textarea, input, select, script, style, [data-emoji], .cx-i, [contenteditable=true], [contenteditable='']";
function skipped(node) {
  const p = node.parentElement; if (!p) return true;
  if (p.closest(SKIP) && p.tagName !== "OPTION") { // a page's own icon is kept as written – except a chosen Kodex icon, which is stored as ":name:" and is only that
    const own = p.closest("[data-emoji]"); const m = own && !p.closest("textarea, input, select, script, style, .cx-i, [contenteditable=true], [contenteditable='']") ? CODE_ONLY.exec(node.nodeValue) : null;
    return !(m && names.has(m[1]));
  }
  const pm = p.closest(".ProseMirror"); if (pm && !p.closest("[data-iconize]")) return true; // the editor text is the user's – only marked node-view chrome is changed
  return false;
}
function swapText(node) {
  const t = node.nodeValue; RE.lastIndex = 0; if (!RE.test(t)) return; RE.lastIndex = 0;
  if (node.parentElement.tagName === "OPTION") { node.nodeValue = stripEmoji(t); return; }
  const frag = document.createDocumentFragment(); let last = 0, m, any = false;
  while ((m = RE.exec(t))) {
    const name = m[1] ? m[1] : EMOJI[m[0].replace(/️/g, "")];
    if (!name || !names.has(name)) continue; // ":10:" or an unknown shortcode stays text
    if (!m[1] && (t[m.index - 1] === "\u200d" || t[m.index + m[0].length] === "\u200d" || /[\u{1F3FB}-\u{1F3FF}]/u.test(t[m.index + m[0].length] || ""))) continue; // part of a longer emoji (👩‍🚀 = woman + rocket, a skin tone …): stays as it is
    if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index)));
    const span = document.createElement("span"); span.innerHTML = ico(name); frag.appendChild(span.firstChild); last = m.index + m[0].length; any = true;
  }
  if (!any) return; if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
  node.replaceWith(frag);
}
/** Swap emoji for icons below `root` (and strip them from tooltips / placeholders). */
export function iconize(root) {
  if (!root || root.nodeType === 8) return;
  if (root.nodeType === 3) { if (!skipped(root)) swapText(root); return; }
  if (root.nodeType !== 1 || root.closest && root.closest(".cx-i")) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.length > 0 && !skipped(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const list = []; while (w.nextNode()) list.push(w.currentNode); list.forEach(swapText);
  for (const el of [root, ...root.querySelectorAll("[title],[placeholder],[aria-label]")]) { if (el.closest && el.closest(".ProseMirror")) continue; for (const a of ["title", "placeholder", "aria-label"]) { const v = el.getAttribute && el.getAttribute(a); if (v) { const s = stripEmoji(v); if (s !== v) el.setAttribute(a, s); } } }
}
let started = false;
/** Call once at start: defines the gradient and keeps the document iconized (menus, dialogs, re-rendered views …). */
export function startIconizer() {
  if (started) return; started = true;
  const d = document.createElement("div"); d.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
  d.innerHTML = `<svg width="0" height="0" aria-hidden="true"><defs><linearGradient id="cx-ig" gradientUnits="userSpaceOnUse" x1="12" y1="0" x2="12" y2="24"><stop offset="0" style="stop-color:var(--icon-1,#eefcff)"/><stop offset="1" style="stop-color:var(--icon-2,#43cdea)"/></linearGradient></defs></svg>`;
  document.body.appendChild(d);
  iconize(document.body);
  new MutationObserver((muts) => {
    for (const m of muts) { if (m.type === "characterData") iconize(m.target); else for (const n of m.addedNodes) iconize(n); }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
