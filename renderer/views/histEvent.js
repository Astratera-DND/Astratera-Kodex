/**
 * "Add to timeline…" for text in a History section.
 *
 *  - Line mode: the selected blocks start with a time line ("980-900 Jahre - Druck", then bullets, paragraphs, images …). Every such line starts one event: the time is read
 *    (point or range, confirmed in the dialog), the rest of the line is the title and the blocks below it are the event's text with their formatting. The blocks are marked
 *    on the page and stay a live link: editing the text there updates the event.
 *  - Sentence mode: running text with time spans in it ("Vor 300 Jahren fiel der Riss. Der Krieg dauerte 200-300 Jahre.") – one event per span, a copy of the sentence.
 *
 * Where it goes: into the "History · <page type>" lanes (hidden unless "Show history entries" is on), or onto a track of the timeline – the track that is named like the
 * page (or points to it) is offered first, a new one can be created.
 */
import * as TL from "../../src/timeline.js";
import * as XL from "../../src/xlink.js";
import { cx, api, esc } from "../cx.js";
import { selectedBlocks, markBlocks } from "../editor/xlink.js";

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** The sentence of `text` around position `i` (what happened at that time), without the time words themselves. */
function sentenceAround(text, i, len) {
  const before = text.slice(0, i), after = text.slice(i + len);
  const s = Math.max(before.lastIndexOf(". "), before.lastIndexOf("\n"), before.lastIndexOf("! "), before.lastIndexOf("? "));
  const e = after.search(/[.!?](\s|$)|\n/);
  const from = s < 0 ? 0 : s + 1, to = e < 0 ? text.length : i + len + e + 1;
  return text.slice(from, to).replace(/\s+/g, " ").trim();
}
const cleanTitle = (sentence, timeText) => {
  const without = sentence.replace(timeText, " ").replace(/\s+/g, " ").replace(/^[\s:–—\-,.]+|[\s:–—\-,]+$/g, "").trim();
  const t = TL.titleFromRest(without || sentence);
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const blockWord = (b) => ({ bulletList: "list", orderedList: "numbered list", taskList: "to-do list", image: "image", paragraph: "paragraph", heading: "heading", blockquote: "quote", table: "table", callout: "callout", toggle: "toggle" }[b.type] || b.type);

/** The track of a timeline that stands for this page: named like it, or pointing to it. */
export function trackForPage(tl, pageId) {
  const title = fold((cx.pages.get(pageId) || {}).title); if (!tl) return null;
  return tl.tracks.find((t) => t.pageId === pageId) || (title && tl.tracks.find((t) => fold(t.name) === title)) || null;
}

/** Split the selected blocks into history entries: a new one starts at every block that begins with a time. Text before the first time line is left out. */
function splitGroups(blocks, json) {
  const groups = []; let cur = null;
  blocks.forEach((b, i) => { if (XL.timeLine(json[i])) { cur = { refs: [b], json: [json[i]] }; groups.push(cur); } else if (cur) { cur.refs.push(b); cur.json.push(json[i]); } });
  return groups;
}

/** Open the dialog. `editor` = the editor the selection is in, `text` = the selected text, `pageId` = the page it is written on. Resolves the created events ([]) or null when cancelled. */
export function openHistoryToTimeline({ editor, text, pageId }) {
  return new Promise((resolve) => {
    const tls = cx.tl.timelines.filter((t) => t.kind === "history");
    if (!tls.length) { cx.toast("There is no timeline with years yet – create one on the Timeline page first"); return resolve(null); }
    const sel = editor ? selectedBlocks(editor, { deep: true }) : null;
    if (sel && sel.linked.length) { cx.toast("This text is already linked – click its 🕰 chip to unlink it first"); return resolve(null); }
    // line mode when the selection starts with a time line – except one running paragraph that holds several time spans (that is sentence mode)
    let groups = sel ? splitGroups(sel.blocks, sel.json) : [];
    if (groups.length === 1 && sel.blocks.length === 1 && /^(paragraph|heading)$/.test(sel.blocks[0].node.type.name) && TL.findTimes(text).length > 1) groups = [];
    // whole blocks without a readable time line (no year, or one somewhere in the text): still one entry that stays linked – the time is set in the dialog
    const found = TL.findTimes(text);
    if (!groups.length && sel && sel.blocks.length && found.length <= 1) groups = [{ refs: sel.blocks, json: sel.json }];
    const line = groups.length > 0;
    const rows = line ? groups.map((g, i) => { const te = XL.timeEvent(g.json); const f0 = te.timed ? te : (found[0] || { at: 0, to: null }); return { id: i, on: true, at: f0.at, to: f0.to, range: f0.to != null, title: te.title, group: g, body: te.body, text: "" }; })
      : (TL.findTimes(text).length ? TL.findTimes(text) : [{ at: 0, to: null, text: "", index: 0, manual: true }]).map((f, i) => ({ id: i, on: true, at: f.at, to: f.to, range: f.to != null, title: f.manual ? "" : cleanTitle(sentenceAround(text, f.index, f.text.length), f.text), text: f.manual ? text.replace(/\s+/g, " ").trim() : sentenceAround(text, f.index, f.text.length), manual: !!f.manual }));
    const st = { tl: tls[0].id, where: "type", track: null, newTrack: false, keep: line };
    const pageTitle = (cx.pages.get(pageId) || {}).title || "this page";
    const curTl = () => tls.find((t) => t.id === st.tl) || tls[0];
    const autoWhere = () => { const t = trackForPage(curTl(), pageId); if (t) { st.where = "track"; st.track = t.id; st.newTrack = false; } else { st.where = "type"; st.track = curTl().tracks[0].id; st.newTrack = false; } };
    autoWhere();

    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap cx-hist-wrap";
    wrap.innerHTML = `<form class="cx-modal cx-hist"><div class="cx-modal-title">🕰 Add to timeline</div>
      <div class="cx-dim cx-hist-sub"></div>
      <div class="cx-hist-opts"></div>
      <div class="cx-hist-rows"></div>
      <div class="cx-modal-actions"><span class="cx-hist-count cx-dim"></span><span class="cx-spacer"></span><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Add</button></div></form>`;
    const f = wrap.querySelector("form"), box = wrap.querySelector(".cx-hist-rows"), count = wrap.querySelector(".cx-hist-count"), opts = wrap.querySelector(".cx-hist-opts");
    wrap.querySelector(".cx-hist-sub").textContent = line ? `Found ${rows.length} entr${rows.length === 1 ? "y" : "ies"}: the line with the time is the title, everything below it (lists, images, formatting) is the text of the event.`
      : (TL.findTimes(text).length ? `Found ${rows.length} time${rows.length === 1 ? "" : "s"} in the marked text. Confirm whether each one is a point in time or a range.` : "No years found in the marked text – set the time yourself.");
    const fmt = (v) => TL.fmtAt(curTl(), v);

    const drawOpts = () => {
      const tl = curTl(); const match = trackForPage(tl, pageId);
      opts.innerHTML = `<label class="cx-sb-f"><span>Timeline</span><select class="cx-input" name="timeline">${tls.map((t) => `<option value="${esc(t.id)}"${t.id === st.tl ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>
        <div class="cx-hist-where"><span class="cx-dim">Put it …</span>
          <label class="cx-hist-radio"><input type="radio" name="where" value="type"${st.where === "type" ? " checked" : ""}> in the <b>History</b> lanes <span class="cx-dim">(one lane per page type, shown with “Show history entries”)</span></label>
          <label class="cx-hist-radio"><input type="radio" name="where" value="track"${st.where === "track" ? " checked" : ""}> on a <b>track</b>
            <select class="cx-input" name="track"${st.where === "track" ? "" : " disabled"}>${tl.tracks.map((t) => `<option value="${esc(t.id)}"${!st.newTrack && t.id === st.track ? " selected" : ""}>${esc(t.name)}${match && match.id === t.id ? "  ← this page" : ""}</option>`).join("")}${match ? "" : `<option value="__new"${st.newTrack ? " selected" : ""}>＋ New track “${esc(pageTitle)}”</option>`}</select></label></div>
        ${line ? `<label class="cx-hist-radio cx-hist-keep"><input type="checkbox" name="keep"${st.keep ? " checked" : ""}> Keep linked to the text – editing it on the page updates the event (the lines get a 🕰 bar)</label>` : ""}`;
      opts.querySelector('[name=timeline]').onchange = (e) => { st.tl = e.target.value; autoWhere(); draw(); drawOpts(); };
      opts.querySelectorAll('[name=where]').forEach((r) => (r.onchange = () => { st.where = r.value; drawOpts(); }));
      const tr = opts.querySelector('[name=track]'); if (tr) tr.onchange = () => { st.newTrack = tr.value === "__new"; st.track = st.newTrack ? null : tr.value; };
      const k = opts.querySelector('[name=keep]'); if (k) k.onchange = () => (st.keep = k.checked);
    };
    const draw = () => {
      box.innerHTML = rows.map((r) => `<div class="cx-hist-row${r.on ? "" : " is-off"}" data-id="${r.id}">
        <label class="cx-hist-on" title="Include"><input type="checkbox" data-k="on" ${r.on ? "checked" : ""}></label>
        <div class="cx-hist-main">
          <input class="cx-input" data-k="title" value="${esc(r.title)}" placeholder="What happened?" autocomplete="off">
          <div class="cx-hist-when">
            <span class="cx-hist-seg"><button type="button" class="cx-kind${!r.range ? " is-on" : ""}" data-m="point">Point in time</button><button type="button" class="cx-kind${r.range ? " is-on" : ""}" data-m="range">Range</button></span>
            <input class="cx-input" data-k="at" value="${esc(fmt(r.at == null ? 0 : r.at))}" title="${r.range ? "Start" : "When"}" placeholder="e.g. 300 years ago">
            ${r.range ? `<span class="cx-dim">→</span><input class="cx-input" data-k="to" value="${esc(fmt(r.to == null ? r.at : r.to))}" title="End" placeholder="e.g. 200 years ago">` : ""}
          </div>
          ${line ? (r.group.json.length > 1 ? `<div class="cx-dim cx-hist-q">+ ${r.group.json.length - 1} more block${r.group.json.length === 2 ? "" : "s"}: ${esc([...new Set(r.group.json.slice(1).map(blockWord))].join(", "))}</div>` : "") : (r.text ? `<div class="cx-dim cx-hist-q">${esc(r.text.length > 220 ? r.text.slice(0, 220) + "…" : r.text)}</div>` : "")}
        </div></div>`).join("");
      const n = rows.filter((r) => r.on).length; count.textContent = n + " event" + (n === 1 ? "" : "s");
      box.querySelectorAll(".cx-hist-row").forEach((el) => {
        const r = rows[Number(el.dataset.id)];
        el.querySelector('[data-k="on"]').onchange = (e) => { r.on = e.target.checked; draw(); };
        el.querySelector('[data-k="title"]').oninput = (e) => (r.title = e.target.value);
        el.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { r.range = b.dataset.m === "range"; if (r.range && (r.to == null || r.to === r.at)) r.to = r.at; draw(); }));
        for (const k of ["at", "to"]) { const inp = el.querySelector(`[data-k="${k}"]`); if (inp) inp.onchange = () => { const v = TL.parseAt(inp.value); if (v == null) { cx.toast("Could not read that time – try “300 years ago”, “now” or “-300”"); inp.value = fmt(r[k] == null ? r.at : r[k]); return; } r[k] = v; if (r.range && r.to != null && r.to < r.at) { const x = r.at; r.at = r.to; r.to = x; } draw(); }; }
      });
    };
    drawOpts(); draw(); document.body.appendChild(wrap);
    const done = (v) => { document.removeEventListener("keydown", onKey, true); wrap.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
    document.addEventListener("keydown", onKey, true);
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.querySelector("[data-act=cancel]").onclick = () => done(null);

    f.onsubmit = async (e) => {
      e.preventDefault(); const chosen = rows.filter((r) => r.on); if (!chosen.length) return cx.toast("Tick at least one entry");
      let tl = curTl(); let trackId = st.where === "track" ? st.track : tl.tracks[0].id;
      if (st.where === "track" && st.newTrack) { // a track for this page
        let id = TL.slug(pageTitle) || "track", k = 2; while (tl.tracks.some((t) => t.id === id)) id = TL.slug(pageTitle) + "-" + k++;
        await api.timelineSave(tl.id, { tracks: [...tl.tracks, { id, name: pageTitle, color: TL.COLORS[tl.tracks.length % TL.COLORS.length], pageId: pageId || null }] }); await cx.refreshTimelines(); trackId = id; tl = cx.timeline(tl.id) || tl;
      }
      const lane = st.where === "track" ? "track" : "type"; const saved = [];
      for (const r of chosen) {
        const to = r.range && r.to != null && r.to !== r.at ? r.to : null;
        if (line) {
          const id = crypto.randomUUID(); const link = !!st.keep && !!pageId; const body = r.body;
          saved.push(await cx.saveEvent({ id, timeline: tl.id, track: trackId, title: r.title.trim() || "Untitled event", at: r.at, to, doc: body.length ? { type: "doc", content: body } : null, text: "", pages: pageId ? [pageId] : [],
            origin: pageId ? { page: pageId, quote: r.title.slice(0, 120), lane, link, h: link ? XL.hash(r.group.json) : "" } : null }));
          if (link) markBlocks(editor, r.group.refs, XL.keyOf("tl", id));
        } else {
          saved.push(await cx.saveEvent({ timeline: tl.id, track: trackId, title: r.title.trim() || "Untitled event", at: r.at, to, text: r.text, pages: pageId ? [pageId] : [], origin: pageId ? { page: pageId, quote: r.text.slice(0, 300), lane } : null }));
        }
      }
      cx.toast(`Added ${saved.length} event${saved.length === 1 ? "" : "s"} to ${tl.name}${lane === "track" ? " (track " + (tl.tracks.find((t) => t.id === trackId) || {}).name + ")" : " (History lanes)"}`);
      done(saved);
    };
    setTimeout(() => { const t = box.querySelector('[data-k="title"]'); if (t) t.focus(); }, 30);
  });
}
