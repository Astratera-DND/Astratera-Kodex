/**
 * Icon picker: choose an emoji (search by English words, categories, recently used, or paste any emoji) or one of the Kodex icons.
 * pickIcon() resolves: the chosen value (an emoji, or ":name:" for a Kodex icon) · "" (remove the icon) · null (cancelled).
 * Emoji data: renderer/emojiset.json (scripts/gen-emoji.js, emojibase-data, MIT).
 */
import { esc } from "../cx.js";
import { ico, iconNames } from "../icons.js";
import GROUPS from "../emojiset.json";

const RECENT = "cx.icon.recent";
const recentGet = () => { try { const v = JSON.parse(localStorage.getItem(RECENT) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 18) : []; } catch { return []; } };
const recentAdd = (v) => { try { localStorage.setItem(RECENT, JSON.stringify([v, ...recentGet().filter((x) => x !== v)].slice(0, 18))); } catch { /* private window */ } };
const isCode = (v) => /^:[a-z0-9-]+:$/.test(v || "");
const ALL = GROUPS.flatMap((g) => g.items.map(([e, w]) => ({ e, w })));
const hasPictograph = (s) => /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|[←-⇿☀-➿⬀-⯿]/u.test(s);
/** The first emoji (grapheme) of pasted text. */
const firstGlyph = (s) => { const t = String(s || "").trim(); if (!t) return ""; try { const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" }); for (const x of seg.segment(t)) return x.segment; } catch { /* old engine */ } return Array.from(t)[0] || ""; };

export function pickIcon({ current = "", title = "Choose an icon", removable = true, tab = null } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-ipk-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-ipk" role="dialog"><div class="cx-ipk-head"><span class="cx-modal-title"></span><span class="cx-spacer"></span><span class="cx-ipk-cur" data-emoji></span><button type="button" class="cx-btn cx-btn-ghost" data-none title="Remove the icon">Remove</button><button type="button" class="cx-link" data-x title="Close (Esc)">✕</button></div>
      <div class="cx-ipk-tabs"><button type="button" data-tab="emoji">Emoji</button><button type="button" data-tab="kodex">Kodex icons</button><input class="cx-input cx-ipk-q" type="text" spellcheck="false" placeholder="Search… (heart, sword, ship)"></div>
      <div class="cx-ipk-cats"></div><div class="cx-ipk-grid" tabindex="-1"></div>
      <div class="cx-ipk-foot"><input class="cx-input cx-ipk-paste" type="text" spellcheck="false" placeholder="…or paste / type any emoji"><button type="button" class="cx-btn" data-use>Use</button></div></div>`;
    wrap.querySelector(".cx-modal-title").textContent = title;
    const q = wrap.querySelector(".cx-ipk-q"), grid = wrap.querySelector(".cx-ipk-grid"), cats = wrap.querySelector(".cx-ipk-cats"), paste = wrap.querySelector(".cx-ipk-paste"), cur = wrap.querySelector(".cx-ipk-cur"), none = wrap.querySelector("[data-none]");
    let mode = tab || (isCode(current) ? "kodex" : "emoji");
    cur.innerHTML = current ? (isCode(current) ? ico(current.slice(1, -1)) : esc(current)) : ""; cur.hidden = !current; none.hidden = !removable || !current;
    const done = (v) => { document.removeEventListener("keydown", onKey, true); wrap.remove(); resolve(v); };
    const choose = (v) => { if (v) recentAdd(v); done(v); };
    const emojiBtn = (e) => `<button type="button" class="cx-ipk-e" data-v="${esc(e)}" data-emoji>${esc(e)}</button>`;
    const kodexBtn = (n) => `<button type="button" class="cx-ipk-e cx-ipk-k" data-v=":${n}:" title="${esc(n)}">${ico(n)}</button>`;

    const draw = () => {
      wrap.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === mode));
      const term = q.value.trim().toLowerCase(); const words = term.split(/\s+/).filter(Boolean);
      paste.parentElement.hidden = mode !== "emoji";
      if (mode === "kodex") {
        cats.innerHTML = ""; const names = iconNames().filter((n) => words.every((w) => n.includes(w)));
        grid.innerHTML = names.length ? `<div class="cx-ipk-sec is-icons">${names.map(kodexBtn).join("")}</div>` : `<div class="cx-dim cx-ipk-none">No Kodex icon matches.</div>`; return;
      }
      if (words.length) {
        cats.innerHTML = ""; const hits = ALL.filter((x) => words.every((w) => x.w.split(" ").some((t) => t.startsWith(w)))).slice(0, 240); // word beginnings only ("ship" must not find "worship")
        grid.innerHTML = hits.length ? `<div class="cx-ipk-sec">${hits.map((x) => emojiBtn(x.e)).join("")}</div>` : `<div class="cx-dim cx-ipk-none">No emoji matches – paste one below.</div>`; return;
      }
      const rec = recentGet();
      cats.innerHTML = [rec.length ? `<button type="button" data-jump="r" title="Recent">🕘</button>` : "", ...GROUPS.map((g, i) => `<button type="button" data-jump="${i}" title="${esc(g.name)}">${esc(g.items[0][0])}</button>`)].join("");
      grid.innerHTML = (rec.length ? `<div class="cx-ipk-h" data-sec="r">Recent</div><div class="cx-ipk-sec">${rec.map((v) => (isCode(v) ? kodexBtn(v.slice(1, -1)) : emojiBtn(v))).join("")}</div>` : "") + GROUPS.map((g, i) => `<div class="cx-ipk-h" data-sec="${i}">${esc(g.name)}</div><div class="cx-ipk-sec">${g.items.map(([e]) => emojiBtn(e)).join("")}</div>`).join("");
    };

    grid.addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) choose(b.dataset.v); });
    cats.addEventListener("click", (e) => { const b = e.target.closest("[data-jump]"); if (!b) return; const h = grid.querySelector(`[data-sec="${b.dataset.jump}"]`); if (h) grid.scrollTo({ top: h.offsetTop - grid.offsetTop - 2 }); });
    wrap.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { mode = b.dataset.tab; draw(); q.focus(); }));
    q.addEventListener("input", draw);
    const use = () => { const g = firstGlyph(paste.value); if (g && hasPictograph(g)) choose(g); else if (g) { paste.classList.add("is-bad"); setTimeout(() => paste.classList.remove("is-bad"), 600); } };
    wrap.querySelector("[data-use]").onclick = use;
    paste.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); use(); } });
    paste.addEventListener("input", () => { const g = firstGlyph(paste.value); if (g && hasPictograph(g) && paste.value.trim() === g) setTimeout(use, 0); });
    none.onclick = () => done("");
    wrap.querySelector("[data-x]").onclick = () => done(null);
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    q.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); const b = grid.querySelector("[data-v]"); if (b && q.value.trim()) choose(b.dataset.v); }
      else if (e.key === "ArrowDown") { e.preventDefault(); const b = grid.querySelector("[data-v]"); if (b) b.focus(); }
    });
    grid.addEventListener("keydown", (e) => {
      const bs = [...grid.querySelectorAll("[data-v]")]; const i = bs.indexOf(document.activeElement); if (i < 0) return;
      const per = Math.max(1, Math.floor(grid.clientWidth / (bs[0].offsetWidth || 36)));
      const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowDown" ? i + per : e.key === "ArrowUp" ? i - per : null;
      if (to === null) return; e.preventDefault(); if (to < 0) q.focus(); else if (bs[to]) bs[to].focus();
    });
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); } };
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(wrap); draw(); q.focus();
  });
}
