/**
 * Stat block card (2024 layout) and its edit form. Used by the `statBlock` node view.
 * The data shape and all the maths live in src/statblock.js (shared with the future Kurator export).
 */
import * as SB from "../../src/statblock.js";
import * as PRE from "../../src/statPresets.js";
import * as ST from "../../src/statText.js";
import { cx, api, esc, confirmBox, askMulti } from "../cx.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";

const num = (v) => (v === "" || v == null ? "" : String(v));

/** Escape + keep line breaks. */
const para = (t) => esc(t).replace(/\n/g, "<br>");

export function cardHtml(sb) {
  const lines = SB.lines(sb), props = SB.propLines(sb);
  const abil = (keys) => keys.map((k) => { const a = SB.abilityLine(sb, k); return `<div class="cx-sb-ab" title="${SB.ABILITY_NAMES[k]}"><span class="cx-sb-abn">${k.toUpperCase()}</span><span>${a.score}</span><span>${SB.signed(a.mod)}</span><span class="${a.prof ? "is-prof" : ""}" title="Saving throw${a.prof ? " (proficient)" : ""}">${SB.signed(a.save)}</span></div>`; }).join("");
  const group = (key, label) => {
    const list = sb[key]; if (!list.length) return "";
    return `<div class="cx-sb-h">${label}</div>${key === "legendary" && sb.legendaryIntro ? `<p>${para(sb.legendaryIntro)}</p>` : ""}${list.map((e) => `<p>${e.name ? `<b><i>${esc(e.name)}.</i></b> ` : ""}${para(e.text)}</p>`).join("")}`;
  };
  return `<div class="cx-sb-name">${esc(sb.name || "Unnamed creature")}</div><div class="cx-sb-sub">${esc(SB.subtitle(sb))}</div><hr>
    <div class="cx-sb-lines">${lines.map((l) => `<div><b>${esc(l.k)}</b> ${esc(l.v)}</div>`).join("")}</div><hr>
    <div class="cx-sb-legend">Score · Mod · Save</div><div class="cx-sb-abils">${abil(["str", "dex", "con", "int", "wis", "cha"])}</div><hr>
    <div class="cx-sb-props">${props.map((l) => `<div><b>${esc(l.k)}</b> ${esc(l.v)}</div>`).join("")}</div>
    ${["traits", "actions", "bonusActions", "reactions", "legendary"].map((k) => group(k, SB.GROUPS.find((g) => g[0] === k)[1])).join("")}
    ${sb.note ? `<hr><div class="cx-sb-note">${para(sb.note)}</div>` : ""}`;
}

const field = (label, html, cls = "") => `<label class="cx-sb-f ${cls}"><span>${label}</span>${html}</label>`;
const inp = (key, v, ph = "", type = "text") => `<input class="cx-input" data-k="${key}" type="${type}" value="${esc(num(v))}" placeholder="${esc(ph)}">`;

function formHtml(sb) {
  const opt = (list, cur) => list.map((x) => `<option${x === cur ? " selected" : ""}>${esc(x)}</option>`).join("");
  const groupForm = (key, label) => `<div class="cx-sb-grp" data-g="${key}"><div class="cx-sb-grp-h"><b>${label}</b><span class="cx-spacer"></span>${key === "actions" ? `<button type="button" class="cx-btn cx-sb-mini" data-atk>+ Attack…</button>` : ""}<button type="button" class="cx-btn cx-sb-mini" data-add="${key}">+ Add</button></div>${key === "legendary" ? `<textarea class="cx-input" rows="2" data-k="legendaryIntro" placeholder="Intro, e.g. Legendary Action Uses: 3. Immediately after another creature's turn…">${esc(sb.legendaryIntro)}</textarea>` : ""}${sb[key].map((e, i) => `<div class="cx-sb-ent" data-i="${i}"><div class="cx-sb-ent-top"><input class="cx-input" data-e="name" placeholder="Name" value="${esc(e.name)}"><button type="button" class="cx-sb-x" data-del="${key}:${i}" title="Remove">✕</button></div><textarea class="cx-input" data-e="text" rows="2" placeholder="Text">${esc(e.text)}</textarea></div>`).join("")}</div>`;
  return `<div class="cx-sb-form">
    <div class="cx-sb-row">${field("Name", inp("name", sb.name), "w2")}${field("Size", `<select class="cx-input" data-k="size">${opt(SB.SIZES, sb.size)}</select>`)}${field("Type", `<input class="cx-input" data-k="type" list="cx-sb-types" value="${esc(sb.type)}"><datalist id="cx-sb-types">${SB.TYPES.map((t) => `<option>${t}</option>`).join("")}</datalist>`)}${field("Tags", inp("tags", sb.tags, "e.g. Any"))}${field("Alignment", inp("alignment", sb.alignment, "e.g. Neutral"))}</div>
    <div class="cx-sb-row">${field("AC", inp("ac", sb.ac, "", "number"))}${field("AC note", inp("acNote", sb.acNote, "e.g. leather armor"))}${field("Initiative", inp("initiative", sb.initiative, "auto: " + SB.signed(SB.abilityMod(sb.abilities.dex)), "number"))}${field("HP", inp("hp", sb.hp, "", "number"))}${field(`HP dice <button type="button" class="cx-sb-link" data-hpavg title="Set HP to the average of the dice">avg</button>`, inp("hpFormula", sb.hpFormula, "e.g. 2d8 + 2"))}${field("Speed", inp("speed", sb.speed, "30 ft."), "w2")}</div>
    <div class="cx-sb-abform">${SB.ABILITIES.map((k) => { const a = SB.abilityLine(sb, k); return `<div class="cx-sb-abf" data-ab="${k}"><b>${k.toUpperCase()}</b><input class="cx-input" data-a="${k}" type="number" min="1" max="30" value="${a.score}"><span class="cx-dim" data-mod>${SB.signed(a.mod)}</span><label class="cx-sb-prof" title="Proficient in this saving throw"><input type="checkbox" data-sp="${k}"${a.prof ? " checked" : ""}> save <span data-save>${SB.signed(a.save)}</span></label></div>`; }).join("")}</div>
    <div class="cx-sb-row">${field("Skills", inp("skills", sb.skills, "Perception +4, Stealth +2"), "w2")}${field("Gear", inp("gear", sb.gear, ""), "w2")}</div>
    <div class="cx-sb-row">${field("Resistances", inp("resist", sb.resist))}${field("Vulnerabilities", inp("vulnerable", sb.vulnerable))}${field("Damage immunities", inp("immune", sb.immune))}${field("Condition immunities", inp("condImmune", sb.condImmune))}</div>
    <div class="cx-sb-row">${field("Senses", inp("senses", sb.senses), "w2")}${field("Languages", inp("languages", sb.languages), "w2")}${field(`CR <span class="cx-dim" data-crinfo></span>`, `<select class="cx-input" data-k="cr">${opt(SB.CR_LIST, sb.cr)}</select>`)}</div>
    ${["traits", "actions", "bonusActions", "reactions", "legendary"].map((k) => groupForm(k, SB.GROUPS.find((g) => g[0] === k)[1])).join("")}
    ${field("Notes (shown at the bottom of the card)", `<textarea class="cx-input" rows="2" data-k="note">${esc(sb.note)}</textarea>`)}
    <div class="cx-modal-actions"><button type="button" class="cx-btn cx-btn-primary" data-done>Done</button></div></div>`;
}

/** Small dialog for the attack helper. Resolves { name, kind, ability, dice, type, reach, range } or null. */
function askAttack(sb) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<form class="cx-modal"><div class="cx-modal-title">Add an attack</div>
      <div class="cx-sb-row">${field("Name", `<input class="cx-input" name="name" placeholder="Scimitar">`, "w2")}${field("Kind", `<select class="cx-input" name="kind"><option value="melee">Melee</option><option value="ranged">Ranged</option></select>`)}</div>
      <div class="cx-sb-row">${field("Ability", `<select class="cx-input" name="ability">${SB.ABILITIES.map((k) => `<option value="${k}">${k.toUpperCase()}</option>`).join("")}</select>`)}${field("Damage dice", `<input class="cx-input" name="dice" value="1d6">`)}${field("Damage type", `<input class="cx-input" name="type" value="Slashing">`)}${field("Reach / range", `<input class="cx-input" name="reach" value="5" title="Melee: reach in ft. Ranged: e.g. 80/320">`)}</div>
      <div class="cx-dim cx-sb-preview"></div>
      <div class="cx-modal-actions"><button type="button" class="cx-btn" data-act="cancel">Cancel</button><button type="submit" class="cx-btn cx-btn-primary">Add</button></div></form>`;
    const f = wrap.querySelector("form"); const val = () => { const o = Object.fromEntries(new FormData(f).entries()); const ranged = o.kind === "ranged"; return { name: o.name, kind: o.kind, ability: o.ability, dice: o.dice, type: o.type, reach: ranged ? undefined : o.reach, range: ranged ? o.reach : undefined }; };
    const pre = wrap.querySelector(".cx-sb-preview"); const upd = () => { const e = SB.attackEntry(sb, val()); pre.textContent = (e.name ? e.name + ". " : "") + e.text; };
    f.addEventListener("input", upd); f.elements.kind.addEventListener("change", () => { f.elements.reach.value = f.elements.kind.value === "ranged" ? "80/320" : "5"; f.elements.ability.value = f.elements.kind.value === "ranged" ? "dex" : "str"; upd(); });
    const done = (v) => { wrap.remove(); resolve(v); };
    f.onsubmit = (e) => { e.preventDefault(); done(val()); }; wrap.querySelector("[data-act=cancel]").onclick = () => done(null);
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); }); wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    document.body.appendChild(wrap); upd(); f.elements.name.focus();
  });
}

/**
 * Fill `dom` with a stat block. io: { get() -> data, set(data), editable() }. Returns { update(data), destroy() }.
 * The node view calls update() when the document changes from outside (undo, another view).
 */
export function mountStatBlock(dom, io) {
  let mode = io.startEditing && io.startEditing() ? "edit" : "view"; let sb = SB.normalize(io.get()); let timer = null; let dead = false;
  const save = () => { clearTimeout(timer); timer = setTimeout(() => { timer = null; if (!dead) io.set(sb); }, 250); };
  const flush = () => { if (timer) { clearTimeout(timer); timer = null; io.set(sb); } };
  const thisPage = () => cx.pages.get(cx.currentPageId && cx.currentPageId());

  const drawView = () => {
    dom.classList.remove("is-editing");
    dom.oninput = dom.onchange = dom.onclick = null;
    dom.innerHTML = `<div class="cx-sb-tools"><span class="cx-sb-badge">Stat block · 2024</span><span class="cx-spacer"></span>${io.editable() ? `<button type="button" class="cx-synced-btn" data-a="edit">Edit</button>` : ""}<button type="button" class="cx-synced-btn" data-a="more" title="More">⋯</button></div><div class="cx-sb-card">${cardHtml(sb)}</div>`;
    dom.querySelector('[data-a="edit"]') && (dom.querySelector('[data-a="edit"]').onclick = () => { mode = "edit"; draw(); });
    dom.querySelector('[data-a="more"]').onclick = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const copy = async (txt, ok) => { try { await navigator.clipboard.writeText(txt); } catch (_) { const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (__) { /* nothing */ } ta.remove(); } cx.toast(ok); };
      popMenu(r.left, r.bottom + 4, [
        { label: "Copy as text", fn: () => copy(SB.statBlockText(sb), "Copied") },
        { label: "Copy as Markdown", fn: () => copy(SB.statBlockMarkdown(sb), "Copied as Markdown") },
        { label: ":kurator: Copy for Kurator (JSON)", fn: () => copy(JSON.stringify(SB.toKurator(sb), null, 2), "Copied in Kurator's format") },
        ...(io.editable() ? [
          { label: "Copy from another page…", fn: () => copyFrom() },
          { label: "Paste from D&D Beyond / text…", fn: () => pasteText() },
          { label: ":kurator: Paste from Kurator…", fn: () => pasteKurator() },
          { label: "Replace with a preset…", fn: async () => { const d = await pickStatPreset(); if (!d) return; if (!(await confirmBox({ title: "Replace this stat block?", body: "The current values are replaced by the preset “" + d.name + "”. You can undo with Ctrl+Z.", ok: "Replace", danger: true }))) return; const t = thisPage(); if (t && t.title) d.name = t.title; sb = d; io.set(sb); draw(); } },
          ...(io.remove ? [{ label: "Delete stat block", danger: true, fn: () => io.remove() }] : []),
          { label: "Reset to Villager (2024)", fn: async () => { if (await confirmBox({ title: "Replace this stat block?", body: "The current values are replaced by the 2024 Villager. You can undo with Ctrl+Z.", ok: "Replace", danger: true })) { sb = SB.villager(); const t = thisPage(); if (t) sb.name = t.title; io.set(sb); draw(); } } },
        ] : []),
      ]);
    };
  };

  const pasteText = async () => {
    const txt = await askMulti("Paste a stat block as text", { ok: "Import", placeholder: "Zombie\nMedium Undead, Neutral Evil\nArmor Class 8\nHit Points 22 (3d8 + 9)\n…", note: "Paste it from D&D Beyond, a PDF or a book (2014 and 2024 layouts). The current stat block is replaced – Ctrl+Z undoes it." });
    if (!txt) return; const r = ST.parseStatText(txt, { name: sb.name });
    if (!r.ok) { const f = r.found || {}; const miss = [!f.ac && "Armor Class", !f.hp && "Hit Points", (f.abilities || 0) < 6 && "the six ability scores", !f.cr && !f.subtitle && "Challenge"].filter(Boolean); return cx.toast("That text does not read like a stat block." + (miss.length ? " Missing: " + miss.join(", ") : "")); }
    if (!r.sb.name) { const t = thisPage(); r.sb.name = (t && t.title) || sb.name; } sb = r.sb; io.set(sb); draw(); cx.toast("Imported from text" + (r.warnings.length ? " · " + r.warnings[0] : ""));
  };

  const pasteKurator = async () => {
    const txt = await askMulti("Paste a Kurator stat block", { ok: "Import", placeholder: '{ "size": "Small", "creatureType": "Humanoid", "ac": 15, … }', note: "Paste the \"statblock\" object of a Kurator NPC (characterCard.statblock) or the whole NPC. The current stat block is replaced – Ctrl+Z undoes it." });
    if (!txt) return; let data; try { data = JSON.parse(txt); } catch (e) { return cx.toast("That is not valid JSON"); }
    const k = SB.fromKurator(data); if (!k) return cx.toast("No Kurator stat block found in that text");
    if (!k.name) { const t = thisPage(); k.name = (t && t.title) || sb.name; } sb = k; io.set(sb); draw(); cx.toast("Imported from Kurator");
  };

  const copyFrom = async () => {
    const id = await pickPage({ title: "Copy the stat block of…", filter: (p) => !!p.stat && p.id !== (cx.currentPageId && cx.currentPageId()) }); if (!id) return;
    const pg = await api.page(id).catch(() => null); const src = pg && (SB.findStatBlocks(pg.doc)[0] || SB.fromProps(pg)); if (!src) return cx.toast("That page has no stat block");
    const t = thisPage(); sb = SB.normalize({ ...src, name: (t && t.title) || src.name, note: [src.note, "Based on: " + (pg.title || src.name)].filter(Boolean).join("\n") });
    io.set(sb); draw(); cx.toast("Copied – rename and adjust it as you like");
  };

  const drawForm = () => {
    dom.classList.add("is-editing");
    dom.innerHTML = `<div class="cx-sb-tools"><span class="cx-sb-badge">Stat block · editing</span></div>${formHtml(sb)}`;
    const derived = () => {
      for (const k of SB.ABILITIES) { const a = SB.abilityLine(sb, k); const row = dom.querySelector(`[data-ab="${k}"]`); row.querySelector("[data-mod]").textContent = SB.signed(a.mod); row.querySelector("[data-save]").textContent = SB.signed(a.save); }
      dom.querySelector("[data-crinfo]").textContent = `XP ${SB.crXp(sb.cr).toLocaleString("en-US")} · PB ${SB.signed(SB.profBonus(sb.cr))}`;
      const ini = dom.querySelector('[data-k="initiative"]'); ini.placeholder = "auto: " + SB.signed(SB.abilityMod(sb.abilities.dex));
    };
    derived();
    const rebuild = () => { sb = SB.normalize(sb); drawForm(); };
    dom.oninput = (e) => {
      const t = e.target; const k = t.dataset.k, a = t.dataset.a, en = t.dataset.e;
      if (k) { sb[k] = t.type === "number" ? (t.value === "" ? (k === "initiative" ? null : 0) : Number(t.value)) : t.value; }
      else if (a) sb.abilities[a] = Math.min(30, Math.max(1, Number(t.value) || 10));
      else if (en) { const i = Number(t.closest("[data-i]").dataset.i), g = t.closest("[data-g]").dataset.g; sb[g][i][en] = t.value; }
      else if (t.dataset.sp) { const s = new Set(sb.saveProf); t.checked ? s.add(t.dataset.sp) : s.delete(t.dataset.sp); sb.saveProf = SB.ABILITIES.filter((x) => s.has(x)); }
      if (k === "cr" || a || t.dataset.sp || k === "initiative") derived();
      save();
    };
    dom.onchange = (e) => { if (e.target.dataset.k === "cr") { sb.cr = SB.normCr(e.target.value); derived(); save(); } };
    dom.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.done !== undefined) { flush(); mode = "view"; return draw(); }
      if (b.dataset.hpavg !== undefined) { const v = SB.diceAvg(sb.hpFormula); if (v == null) return cx.toast("Write the dice first, e.g. 2d8 + 2"); sb.hp = v; dom.querySelector('[data-k="hp"]').value = v; return save(); }
      if (b.dataset.add) { sb[b.dataset.add].push(SB.entry()); rebuild(); const l = dom.querySelectorAll(`[data-g="${b.dataset.add}"] [data-e="name"]`); l[l.length - 1].focus(); return save(); }
      if (b.dataset.del) { const [g, i] = b.dataset.del.split(":"); sb[g].splice(Number(i), 1); rebuild(); return save(); }
      if (b.dataset.atk !== undefined) { const o = await askAttack(sb); if (o) { sb.actions.push(SB.attackEntry(sb, o)); rebuild(); save(); } }
    };
  };

  const draw = () => { if (mode === "edit" && io.editable()) drawForm(); else drawView(); };
  draw();
  return {
    update(data) { if (mode === "edit") return; const n = SB.normalize(data); if (JSON.stringify(n) === JSON.stringify(sb)) return; sb = n; draw(); },
    destroy() { dead = true; flush(); },
  };
}

/** Preset picker: search + groups; resolves a fresh copy of the chosen preset's stat block, or null. */
export function pickStatPreset() {
  return new Promise((resolve) => {
    const wrap = document.createElement("div"); wrap.className = "cx-modal-wrap";
    wrap.innerHTML = `<div class="cx-modal cx-fill"><div class="cx-modal-title">Stat block from a preset</div><input class="cx-input" data-q placeholder="Search by name, type or CR…"><div class="cx-fill-list cx-sbp-list"></div><div class="cx-dim cx-sbp-attr">2024 layout; every value can be edited afterwards. <span data-attr>Licence ▸</span></div><div class="cx-modal-actions"><button type="button" class="cx-btn" data-x>Cancel</button></div></div>`;
    document.body.appendChild(wrap); const list = wrap.querySelector(".cx-sbp-list"), q = wrap.querySelector("[data-q]");
    const done = (v) => { wrap.remove(); resolve(v); };
    const draw = () => {
      const t = q.value.trim().toLowerCase(); const hit = (p) => !t || (p.data.name + " " + PRE.blurb(p) + " " + p.group).toLowerCase().includes(t);
      list.innerHTML = PRE.GROUPS.map((g) => { const items = PRE.PRESETS.filter((p) => p.group === g && hit(p)); return items.length ? `<div class="cx-sbp-g">${esc(g)}</div>${items.map((p) => `<button type="button" class="cx-sbp-row" data-id="${p.id}"><b>${esc(p.data.name)}</b><span class="cx-dim">${esc(PRE.blurb(p))}</span></button>`).join("")}` : ""; }).join("") || `<div class="cx-dim">No preset matches.</div>`;
      list.querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => done(PRE.presetData(b.dataset.id))));
    };
    q.oninput = draw; draw(); q.focus();
    wrap.querySelector("[data-attr]").onclick = (e) => { const d = wrap.querySelector(".cx-sbp-attr"); d.textContent = PRE.ATTRIBUTION; e.stopPropagation(); };
    wrap.querySelector("[data-x]").onclick = () => done(null);
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) done(null); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") done(null); if (e.key === "Enter") { const f = list.querySelector("[data-id]"); if (f) f.click(); } });
  });
}
