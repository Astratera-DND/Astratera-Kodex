/**
 * Name clashes in the UI (the engine is src/nameClash.js):
 *  - renderClashReport(host): the "Name clashes" report on Home – every pair of names that could be mixed up, worst first, "This is fine" per pair
 *  - mountClashHint(view):    the hint at the top of a page while its title is typed – stays until it is dismissed
 *  - clashLabel(hits):        short text for the NPC names page ("close to Siren (Monster)")
 */
import { cx, esc, TYPES, confirmBox } from "../cx.js";

const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const tagOf = (type) => { const t = TYPES[type] || TYPES.page; return `<span class="cx-tag cx-tag-${t.color}">${esc(t.label)}</span>`; };
const nearChip = (n) => (n ? `<span class="cx-clash-near is-${n.level}" title="Both pages are in the same part of your world – your players are likely to meet them together">${esc(n.label)}</span>` : "");
const TIER_LABEL = { same: "same name", close: "very close", similar: "similar" };
const open = (id, e) => cx.openPage(id, e && (e.shiftKey ? { peek: true } : { newTab: e.ctrlKey || e.metaKey }));

const nameOf = (h) => h.title + (h.type && TYPES[h.type] ? " (" + TYPES[h.type].label + ")" : String(h.id || "").startsWith("n:") ? " (name list)" : "");
/** "Siren (Monster) – one letter apart" */
export const hitText = (h) => `${nameOf(h)} – ${h.reason}`;
/** Short label for a list of hits: "close to Siren (Monster), Dagan (NPC) +2" */
export function clashLabel(hits, n = 2) { return hits.length ? "close to " + hits.slice(0, n).map(nameOf).join(", ") + (hits.length > n ? ` +${hits.length - n}` : "") : ""; }

// ------------------------------------------------------------------------------------------------- Home report
let cache = null; // { key, groups }
export function renderClashReport(host) {
  let weak = lsGet("cx.clash.weak") === "1", bySound = lsGet("cx.clash.sort") === "sound", all = false, showIgnored = false, dead = false;
  host.className = "cx-home-clash"; host.innerHTML = `<h2>Name clashes <span class="cx-clash-n"></span></h2><div class="cx-dim cx-clash-sub">Names of NPCs, places, factions, folk, monsters and ships that are easy to mix up – by spelling or by sound (English first, German as a soft second reading).</div><div class="cx-clash-body"><div class="cx-dim">Checking names…</div></div>`;
  const body = host.querySelector(".cx-clash-body"), nEl = host.querySelector(".cx-clash-n");
  let run = 0; const keyNow = () => cx.nameClashVersion() + (weak ? "w" : "c") + (bySound ? "s" : "n");
  /** The groups for the current settings: from the cache, else worked out in the background (null = a newer request took over). */
  const groupsNow = async () => {
    const key = keyNow(); if (cache && cache.key === key) return cache.groups;
    const my = ++run; const groups = await cx.nameClashGroupsAsync({ min: weak ? "similar" : "close", sort: bySound ? "sound" : "near" }, () => dead || my !== run);
    if (!groups) return null; cache = { key, groups }; return groups;
  };
  const link = (m) => `<a href="#" class="cx-clash-name" data-id="${m.id}" title="Click: open · Ctrl+click: new tab · Shift+click: peek">${tagOf(m.type)} ${esc(m.title)}</a>`;
  const draw = async () => {
    if (dead) return; if (!cache || cache.key !== keyNow()) { nEl.textContent = "…"; if (!body.firstChild) body.innerHTML = `<div class="cx-dim">Checking names…</div>`; }
    const groups = await groupsNow(); if (!groups || dead) return; const pairsN = groups.reduce((n, g) => n + g.pairs.length, 0);
    nEl.textContent = groups.length ? `${groups.length}` : "";
    const ign = cx.nameClashIgnore().map((k) => k.split("|")).filter(([a, b]) => cx.pages.has(a) && cx.pages.has(b));
    const shown = all ? groups : groups.slice(0, 8);
    const rows = shown.map((g) => `<div class="cx-clash-group is-${g.worst}">${g.members.length > 2 ? `<div class="cx-clash-members">${g.members.map(link).join("")}<button type="button" class="cx-link" data-groupfine="${g.pairs.map((p) => p.a.id + "|" + p.b.id).join(",")}" title="Stop warning about every pair in this group">All of these are fine</button></div>` : ""}${g.pairs.map((p) => `<div class="cx-clash-pair">${g.members.length > 2 ? `<span class="cx-clash-short">${esc(p.a.title)} ↔ ${esc(p.b.title)}</span>` : `${link(p.a)}<span class="cx-clash-eq">↔</span>${link(p.b)}`}<span class="cx-clash-why is-${p.tier}" title="${TIER_LABEL[p.tier]}">${esc(p.reason)}</span>${nearChip(p.near)}<button type="button" class="cx-link" data-fine="${p.a.id}|${p.b.id}" title="They are meant to be similar – don't warn about this pair again">This is fine</button></div>`).join("")}</div>`).join("");
    body.innerHTML = `${groups.length ? rows : `<div class="cx-clash-ok">✓ No names that are easy to mix up${weak ? "" : " (very close ones only)"}.</div>`}
      <div class="cx-clash-foot">${groups.length ? `<button type="button" class="cx-chip" data-allfine title="Stop warning about every pair that is listed here – you can bring them back under “Marked as fine”">Mark all as fine (${pairsN})</button>` : ""}${groups.length > 8 && !all ? `<button type="button" class="cx-chip" data-all>Show all ${groups.length} groups (${pairsN} pairs)</button>` : ""}<button type="button" class="cx-chip${bySound ? "" : " is-on"}" data-sort title="Same place first: names whose pages share a location come before names that are far apart. Off: the most alike come first">Same place first</button><button type="button" class="cx-chip${weak ? " is-on" : ""}" data-weak title="Also list names that only share a first name, an ending or a similar sound">Include weaker matches</button>${ign.length ? `<button type="button" class="cx-chip${showIgnored ? " is-on" : ""}" data-ign>Marked as fine (${ign.length})</button>` : ""}</div>
      ${showIgnored ? `<div class="cx-clash-ignored">${ign.map(([a, b]) => `<div class="cx-clash-pair"><span class="cx-clash-short">${esc(cx.pageTitle(a))} ↔ ${esc(cx.pageTitle(b))}</span><button type="button" class="cx-link" data-unfine="${a}|${b}">Warn again</button></div>`).join("")}</div>` : ""}`;
  };
  host.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-id]"); if (a) { e.preventDefault(); return open(a.dataset.id, e); }
    const f = e.target.closest("[data-fine]"); if (f) { const [x, y] = f.dataset.fine.split("|"); return void cx.ignoreNameClash(x, y, true); }
    const u = e.target.closest("[data-unfine]"); if (u) { const [x, y] = u.dataset.unfine.split("|"); return void cx.ignoreNameClash(x, y, false); }
    const gf = e.target.closest("[data-groupfine]"); if (gf) return void cx.ignoreNameClashes(gf.dataset.groupfine.split(",").map((k) => k.split("|")));
    if (e.target.closest("[data-allfine]")) { const pairs = ((cache && cache.groups) || []).flatMap((g) => g.pairs.map((p) => [p.a.id, p.b.id])); return void confirmBox({ title: `Mark ${pairs.length} pair${pairs.length === 1 ? "" : "s"} as fine?`, body: `Kodex stops warning about every pair that is listed here${weak ? "" : " (the weaker matches are not listed and stay as they are)"}. You can undo this right away, or bring pairs back later under “Marked as fine”.`, ok: "Mark all as fine" }).then((yes) => { if (yes) cx.ignoreNameClashes(pairs); }); }
    if (e.target.closest("[data-sort]")) { bySound = !bySound; all = false; lsSet("cx.clash.sort", bySound ? "sound" : "near"); return draw(); }
    if (e.target.closest("[data-all]")) { all = true; return draw(); }
    if (e.target.closest("[data-weak]")) { weak = !weak; all = false; lsSet("cx.clash.weak", weak ? "1" : "0"); return draw(); }
    if (e.target.closest("[data-ign]")) { showIgnored = !showIgnored; return draw(); }
  });
  let timer = null; const schedule = () => { clearTimeout(timer); timer = setTimeout(draw, 250); };
  const off = cx.on((w) => { if (!host.isConnected) { dead = true; off(); return; } if (w === "nameclash" || w === "pages") schedule(); });
  setTimeout(draw, 30); // let Home paint first; the comparison of a few hundred names takes a moment
}

// ------------------------------------------------------------------------------------------------- hint at the top of a page
/** view: the PageView (needs .root with a .cx-clash-hint, .page, .id, .readOnly). Returns { check, destroy }. */
export function mountClashHint(view) {
  const box = view.root.querySelector(".cx-clash-hint"); if (!box) return { check() {}, destroy() {} };
  let timer = null, clearTimer = null, warned = false; const dismissed = new Set();
  const hide = () => { box.hidden = true; box.innerHTML = ""; };
  const render = (title, hits) => {
    const worst = hits[0].tier; const more = hits.length > 5 ? hits.length - 5 : 0;
    box.hidden = false; box.className = "cx-clash-hint is-" + worst;
    box.innerHTML = `<div class="cx-clash-card"><span class="cx-clash-ico" aria-hidden="true">⚠</span><div class="cx-clash-main"><div class="cx-clash-head"><b>“${esc(title.trim())}”</b> is easy to mix up with:${hits.length > 1 ? ` <button type="button" class="cx-link" data-allfine title="Stop warning about every name in this list">All fine</button>` : ""}</div>${hits.slice(0, 5).map((h) => `<div class="cx-clash-hit"><a href="#" data-peek="${h.id}" title="Click: look at that page (side peek) · Ctrl+click: open it">${tagOf(h.type)} ${esc(h.title)}</a><span class="cx-clash-why is-${h.tier}">${esc(h.reason)}</span>${nearChip(h.near)}<button type="button" class="cx-link" data-fine="${h.id}" title="They are meant to be similar – don't warn about this pair again">This is fine</button></div>`).join("")}${more ? `<div class="cx-dim">+${more} more</div>` : ""}</div><button type="button" class="cx-clash-x" data-x title="Dismiss">✕</button></div>`;
  };
  const run = () => {
    clearTimeout(clearTimer); const pg = view.page; if (!pg || view.dead || view.readOnly || !cx.isClashType(pg.type) || !(pg.title || "").trim()) return hide();
    const hits = cx.similarNames(pg.title, { selfId: view.id, min: "similar", limit: 8 }).filter((h) => h.id && !dismissed.has(h.id));
    if (hits.length) { warned = true; return render(pg.title, hits); }
    if (warned && !box.hidden) { box.className = "cx-clash-hint is-ok"; box.innerHTML = `<div class="cx-clash-card"><span class="cx-clash-ico" aria-hidden="true">✓</span><div class="cx-clash-main">No other name is close to “${esc(pg.title.trim())}” any more.</div><button type="button" class="cx-clash-x" data-x title="Dismiss">✕</button></div>`; clearTimer = setTimeout(hide, 6000); } else hide();
  };
  box.addEventListener("click", (e) => {
    const p = e.target.closest("[data-peek]"); if (p) { e.preventDefault(); return cx.openPage(p.dataset.peek, e.ctrlKey || e.metaKey ? { newTab: true } : { peek: true }); }
    const f = e.target.closest("[data-fine]"); if (f) { cx.ignoreNameClash(view.id, f.dataset.fine, true).then(() => { warned = false; run(); }); return; }
    if (e.target.closest("[data-allfine]")) { const ids = [...box.querySelectorAll("[data-fine]")].map((b) => b.dataset.fine); cx.ignoreNameClashes(ids.map((id) => [view.id, id])).then(() => { warned = false; run(); }); return; }
    if (e.target.closest("[data-x]")) { // stays away until a name that was not in it shows up
      for (const h of cx.similarNames((view.page && view.page.title) || "", { selfId: view.id, min: "similar", limit: 20 })) if (h.id) dismissed.add(h.id);
      warned = false; hide();
    }
  });
  const off = cx.on((w) => { if (w === "pages" && !view.dead && !box.hidden) schedule(600); });
  const schedule = (ms = 350) => { clearTimeout(timer); timer = setTimeout(run, ms); };
  return { check: (now) => (now ? run() : schedule()), destroy() { clearTimeout(timer); clearTimeout(clearTimer); off(); } };
}
