/**
 * Battle encounter block: the party, the creatures (each with a stat block snapshot, from a monster / NPC page, a preset or blank) and the
 * XP / difficulty of the fight. The data shape and the maths are in src/encounters.js. Battles never go to Kurator.
 */
import { cx, api, esc, askText, confirmBox } from "../cx.js";
import * as SB from "../../src/statblock.js";
import * as ENC from "../../src/encounters.js";
import { popMenu } from "./menu.js";
import { pickPage } from "./picker.js";
import { pickStatPreset, cardHtml } from "./statblock.js";

const signed = SB.signed;

/** a: { data(), editable(), set(data), pageId() } – returns { update(), destroy() } */
export function mountBattleBlock(dom, a) {
  const open = new Set(); let dead = false;
  const data = () => ENC.normBattle(a.data());
  const commit = (b) => { if (!dead) a.set(ENC.normBattle(b)); };
  const edit = () => a.editable() && !document.body.classList.contains("read-mode");

  const addCreature = (b, c) => {
    const same = b.creatures.find((x) => (c.pageId && x.pageId === c.pageId) || (c.presetId && x.presetId === c.presetId && !x.pageId));
    if (same) same.count = Math.min(99, same.count + 1); else b.creatures.push(ENC.normCreature({ ...c, id: "c" + Math.random().toString(36).slice(2, 9) }));
    return b;
  };
  const fromPage = async () => {
    const id = await pickPage({ title: "Add a creature from…", filter: (p) => !!p.stat && p.id !== a.pageId() }); if (!id) return;
    const pg = await api.page(id).catch(() => null); const sb = pg && (SB.findStatBlocks(pg.doc)[0] || SB.fromProps(pg)); if (!sb) return cx.toast("That page has no stat block");
    commit(addCreature(data(), { name: pg.title || sb.name, pageId: id, sb: { ...sb, name: pg.title || sb.name } }));
  };
  const fromPreset = async () => { const sb = await pickStatPreset(); if (!sb) return; commit(addCreature(data(), { name: sb.name, presetId: null, sb })); };
  const fromBlank = () => { const sb = SB.blank(); sb.name = "Creature"; commit(addCreature(data(), { name: "Creature", sb })); };
  const refresh = async (i) => {
    const b = data(); const c = b.creatures[i]; if (!c || !c.pageId) return; const pg = await api.page(c.pageId).catch(() => null); const sb = pg && (SB.findStatBlocks(pg.doc)[0] || SB.fromProps(pg));
    if (!sb) return cx.toast("The page has no stat block any more"); c.sb = { ...sb, name: pg.title || sb.name }; c.name = pg.title || c.name; commit(b); cx.toast("Updated from the page");
  };

  // ---- run mode: initiative order, HP, conditions. Works in read mode too, so a fight can be run from the reading view.
  const run = () => data().run || null;
  const setRun = (r) => { const b = data(); if (r) b.run = r; else delete b.run; commit(b); };
  const mod = (fn) => { const r = run(); if (!r) return; fn(r); setRun(r); };
  const drawRun = () => {
    const r = run(); const foesUp = r.combatants.filter((c) => c.side === "foe" && !ENC.isDown(c)).length;
    const rows = r.combatants.map((c, i) => {
      const down = ENC.isDown(c); const pct = c.max ? Math.round((100 * c.hp) / c.max) : 0; const tone = pct <= 25 ? "low" : pct <= 60 ? "mid" : "ok";
      return `<div class="cx-bt-run-row${i === r.turn ? " is-turn" : ""}${down ? " is-down" : ""} is-${c.side}" data-k="${esc(c.id)}">
        <span class="cx-bt-turn" title="Make this the active turn" data-a="turn">${i === r.turn ? "▶" : ""}</span>
        <input class="cx-input cx-bt-init" type="number" data-a="init" value="${c.init}" title="Initiative">
        <span class="cx-bt-rname"><b>${esc(c.name)}</b>${c.side === "pc" ? ` <span class="cx-dim">PC</span>` : ""}${c.creatureId ? `<button type="button" class="cx-btn cx-btn-ghost cx-bt-ic" data-a="card" title="Stat block">▤</button>` : ""}</span>
        <span class="cx-dim cx-bt-ac">${c.ac != null ? "AC " + c.ac : ""}</span>
        <span class="cx-bt-hp">${c.max || c.side === "foe" ? `<input class="cx-input cx-bt-hpin" type="number" data-a="hp" value="${c.hp}" title="Current HP"><span class="cx-dim">/ ${c.max}</span>${c.temp ? `<span class="cx-bt-temp" title="Temporary HP">+${c.temp}</span>` : ""}` : `<span class="cx-dim">–</span>`}</span>
        ${c.max ? `<span class="cx-bt-bar"><i class="is-${tone}" style="width:${pct}%"></i></span>` : `<span class="cx-bt-bar"></span>`}
        <span class="cx-bt-dmg"><input class="cx-input cx-bt-amt" type="number" min="0" data-a="amt" placeholder="±" title="Amount (Enter = damage)"><button type="button" class="cx-btn cx-btn-ghost" data-a="dmg" title="Damage">−</button><button type="button" class="cx-btn cx-btn-ghost" data-a="heal" title="Heal">+</button><button type="button" class="cx-btn cx-btn-ghost" data-a="tmp" title="Set temporary HP from the amount">T</button></span>
        <span class="cx-bt-conds">${c.conditions.map((x) => `<button type="button" class="cx-chip cx-bt-cond" data-a="cond-x" data-c="${esc(x)}" title="Remove">${esc(x)} ×</button>`).join("")}<button type="button" class="cx-btn cx-btn-ghost cx-bt-ic" data-a="cond" title="Add a condition">＋</button></span>
        <button type="button" class="cx-btn cx-btn-ghost cx-bt-ic" data-a="rm" title="Remove from the fight">✕</button>
        <div class="cx-bt-runcard" hidden></div></div>`;
    }).join("");
    dom.innerHTML = `<div class="cx-bt-head"><span class="cx-bt-badge">⚔ Battle running</span><b class="cx-bt-round">Round ${r.round}</b><span class="cx-dim">${foesUp} foe${foesUp === 1 ? "" : "s"} standing</span>
      <span class="cx-bt-runbtns"><button type="button" class="cx-btn" data-a="prev" title="Previous turn">◀</button><button type="button" class="cx-btn cx-btn-primary" data-a="next">Next turn ▶</button><button type="button" class="cx-btn" data-a="reroll" title="Roll initiative again for all foes">🎲 Initiative</button><button type="button" class="cx-btn" data-a="addc">＋ Combatant</button><button type="button" class="cx-btn" data-a="end">End battle</button></span></div>
      <div class="cx-bt-runlist">${rows}</div>`;
    const q = (sel) => dom.querySelector(sel);
    q('[data-a="next"]').onclick = () => setRun(ENC.nextTurn(run())); q('[data-a="prev"]').onclick = () => setRun(ENC.prevTurn(run()));
    q('[data-a="reroll"]').onclick = () => mod((x) => { x.combatants.forEach((c) => { if (c.side === "foe") c.init = 1 + Math.floor(Math.random() * 20) + c.mod; }); ENC.sortRun(x); });
    q('[data-a="addc"]').onclick = async () => {
      const name = await askText("Add a combatant", "Name, e.g. Aria"); if (!name) return;
      const init = await askText("Initiative of " + name, "e.g. 14", ""); const hp = await askText("Max HP of " + name + " (empty = not tracked)", "e.g. 38", "");
      setRun(ENC.addCombatant(run(), { name, side: "pc", init: Number(init) || 0, hp: Number(hp) || 0, max: Number(hp) || 0 }));
    };
    q('[data-a="end"]').onclick = async () => { if (await confirmBox({ title: "End the battle?", body: "The initiative order and the HP of this fight are discarded. The creatures stay.", ok: "End battle", danger: true })) setRun(null); };
    dom.querySelectorAll(".cx-bt-run-row").forEach((row) => {
      const id = row.dataset.k; const on = (act, fn) => { const n = row.querySelector(`[data-a="${act}"]`); if (n) n.onclick = fn; };
      const amt = () => { const n = row.querySelector('[data-a="amt"]'); return Math.abs(Math.trunc(Number(n.value) || 0)); };
      const upd = (fn) => mod((x) => { const i = x.combatants.findIndex((c) => c.id === id); if (i >= 0) fn(x, i); });
      on("turn", () => upd((x, i) => { x.turn = i; }));
      on("dmg", () => { const n = amt(); if (n) upd((x, i) => { x.combatants[i] = ENC.applyHp(x.combatants[i], n); }); });
      on("heal", () => { const n = amt(); if (n) upd((x, i) => { x.combatants[i] = ENC.applyHp(x.combatants[i], -n); }); });
      on("tmp", () => { const n = amt(); upd((x, i) => { x.combatants[i].temp = n; }); });
      on("rm", () => upd((x, i) => { const r2 = ENC.removeCombatant(x, id); x.combatants = r2.combatants; x.turn = r2.turn; }));
      row.querySelectorAll('[data-a="cond-x"]').forEach((bt) => { bt.onclick = () => upd((x, i) => { x.combatants[i].conditions = x.combatants[i].conditions.filter((k) => k !== bt.dataset.c); }); });
      on("cond", () => { const bt = row.querySelector('[data-a="cond"]'); const r2 = bt.getBoundingClientRect(); const have = new Set((run().combatants.find((c) => c.id === id) || {}).conditions || []);
        popMenu(r2.left, r2.bottom + 4, [...ENC.CONDITIONS.filter((k) => !have.has(k)).map((k) => ({ label: k, fn: () => upd((x, i) => { x.combatants[i].conditions.push(k); }) })), { label: "Other…", fn: async () => { const t = await askText("Condition or note", "e.g. Burning"); if (t) upd((x, i) => { x.combatants[i].conditions.push(t); }); } }]); });
      const amtIn = row.querySelector('[data-a="amt"]'); if (amtIn) amtIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const n = amt(); if (n) upd((x, i) => { x.combatants[i] = ENC.applyHp(x.combatants[i], n); }); } });
      const hp = row.querySelector('[data-a="hp"]'); if (hp) hp.addEventListener("change", () => upd((x, i) => { const c = x.combatants[i]; c.hp = Math.max(0, Math.min(c.max || Infinity, Math.trunc(Number(hp.value) || 0))); }));
      const init = row.querySelector('[data-a="init"]'); if (init) init.addEventListener("change", () => upd((x, i) => { x.combatants[i].init = Math.trunc(Number(init.value) || 0); ENC.sortRun(x); }));
      on("card", () => { const box = row.querySelector(".cx-bt-runcard"); const cr = data().creatures.find((c) => c.id === (run().combatants.find((c) => c.id === id) || {}).creatureId); if (!cr || !cr.sb) return;
        box.hidden = !box.hidden; if (!box.hidden) box.innerHTML = `<div class="cx-statblock cx-bt-card">${cardHtml(cr.sb)}</div>`; });
    });
  };
  const startFight = async () => {
    const b = data(); if (!b.creatures.length) return cx.toast("Add creatures first");
    if (run() && !(await confirmBox({ title: "Restart the battle?", body: "Initiative and HP are rolled again.", ok: "Restart" }))) return; setRun(ENC.startRun(b));
  };

  const draw = () => {
    if (run()) return drawRun();
    const b = data(); const st = ENC.battleStats(b); const ed = edit();
    const head = `<div class="cx-bt-head"><span class="cx-bt-badge">⚔ Battle encounter</span><span class="cx-bt-party">${ed ? `Party <input class="cx-input cx-bt-num" type="number" min="1" max="12" data-p="size" value="${b.party.size}"> × level <input class="cx-input cx-bt-num" type="number" min="1" max="20" data-p="level" value="${b.party.level}">` : `Party ${b.party.size} × level ${b.party.level}`}</span><span class="cx-spacer"></span><span class="cx-bt-total" title="XP budget for this party: Low ${st.budget.low.toLocaleString("en-US")} · Moderate ${st.budget.moderate.toLocaleString("en-US")} · High ${st.budget.high.toLocaleString("en-US")}">${esc(ENC.battleLine(st))}</span></div>`;
    const rows = st.rows.map((r, i) => { const c = b.creatures[i]; const meta = c.sb ? `CR ${r.cr} · AC ${r.ac} · HP ${r.hp} · Init ${signed(r.init)}` : "no stat block";
      return `<div class="cx-bt-item${open.has(c.id) ? " is-open" : ""}" data-i="${i}"><div class="cx-bt-row"><button type="button" class="cx-bt-fold" data-a="fold" title="Show the stat block">${open.has(c.id) ? "▾" : "▸"}</button>
        ${ed ? `<button type="button" class="cx-btn cx-btn-ghost cx-bt-step" data-a="dec" title="One less">−</button><b class="cx-bt-count">${c.count}</b><button type="button" class="cx-btn cx-btn-ghost cx-bt-step" data-a="inc" title="One more">+</button>` : `<b class="cx-bt-count">${c.count}×</b>`}
        <span class="cx-bt-name">${ed ? `<input class="cx-input" data-a="name" value="${esc(c.name)}">` : esc(c.name)}</span><span class="cx-dim cx-bt-meta">${esc(meta)}</span><span class="cx-bt-xp" title="${r.xp} XP each">${r.total.toLocaleString("en-US")} XP</span>
        ${c.pageId ? `<button type="button" class="cx-btn cx-btn-ghost cx-bt-ic" data-a="open" title="Open the page">↗</button>${ed ? `<button type="button" class="cx-btn cx-btn-ghost cx-bt-ic" data-a="refresh" title="Update the snapshot from the page">↻</button>` : ""}` : ""}${ed ? `<button type="button" class="cx-btn cx-btn-ghost cx-bt-ic" data-a="rm" title="Remove">✕</button>` : ""}</div>
        ${open.has(c.id) && c.sb ? `<div class="cx-statblock cx-bt-card">${cardHtml(c.sb)}</div>` : ""}</div>`; }).join("");
    dom.innerHTML = head + `<div class="cx-bt-list">${rows || `<div class="cx-dim cx-bt-empty">No creatures yet.</div>`}</div>` + (ed || b.creatures.length ? `<div class="cx-bt-foot">${ed ? `<button type="button" class="cx-btn" data-a="add">＋ Add creature…</button>` : ""}${b.creatures.length ? `<button type="button" class="cx-btn cx-btn-primary" data-a="run" title="Roll initiative and track HP, turns and conditions">▶ Run battle</button>` : ""}</div>` : "");
    dom.querySelectorAll("[data-p]").forEach((inp) => inp.addEventListener("change", () => { const x = data(); x.party[inp.dataset.p] = Number(inp.value); commit(x); }));
    dom.querySelectorAll(".cx-bt-item").forEach((row) => {
      const i = Number(row.dataset.i); const on = (act, fn) => { const n = row.querySelector(`[data-a="${act}"]`); if (n) n.onclick = fn; };
      on("fold", () => { const c = data().creatures[i]; if (open.has(c.id)) open.delete(c.id); else open.add(c.id); draw(); });
      on("inc", () => { const x = data(); x.creatures[i].count++; commit(x); }); on("dec", () => { const x = data(); x.creatures[i].count = Math.max(1, x.creatures[i].count - 1); commit(x); });
      on("rm", () => { const x = data(); x.creatures.splice(i, 1); commit(x); }); on("open", () => cx.openPage(data().creatures[i].pageId)); on("refresh", () => refresh(i));
      const nm = row.querySelector('[data-a="name"]'); if (nm) nm.addEventListener("change", () => { const x = data(); x.creatures[i].name = nm.value.trim() || x.creatures[i].name; commit(x); });
    });
    const go = dom.querySelector('[data-a="run"]'); if (go) go.onclick = startFight;
    const add = dom.querySelector('[data-a="add"]'); if (add) add.onclick = () => { const r = add.getBoundingClientRect(); popMenu(r.left, r.bottom + 4, [{ label: "From a monster / NPC page…", fn: fromPage }, { label: "From a preset…", fn: fromPreset }, { label: "Blank creature", fn: fromBlank }]); };
  };
  draw();
  return { update() { draw(); }, destroy() { dead = true; } };
}
