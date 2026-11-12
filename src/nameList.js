/**
 * NPC name lists: text / CSV import and export (with "# Folk" headings) and the plan for "collect from pages".
 * Pure functions, shared by the UI, the server and the tests. CommonJS.
 */
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, 80);

function parseCsvLine(line, sep) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ""; } else cur += c; }
  out.push(cur); return out;
}

/**
 * Text -> { csv, groups: [{ folk: string|null, names: [{ name, note, used }] }] }.
 * Text: `# Elves` (any number of #) starts a folk; names one per line or comma/semicolon separated; names before the first heading have folk null.
 * CSV (first line "folk,name,note,used"): one name per row, the folk column may be empty.
 */
function parseNameText(text) {
  const lines = String(text || "").replace(/^﻿/, "").split(/\r?\n/);
  const first = lines.find((l) => l.trim()); const hm = first && /^\s*"?folk"?\s*([,;\t])\s*"?name"?/i.exec(first);
  const groups = []; const group = (folk) => { let g = groups.find((x) => x.folk === folk); if (!g) groups.push((g = { folk, names: [] })); return g; };
  if (hm) {
    const sep = hm[1]; const head = parseCsvLine(first, sep).map((h) => fold(h)); const col = (k) => head.indexOf(k);
    let seenHead = false;
    for (const l of lines) {
      if (!l.trim()) continue; if (!seenHead) { seenHead = true; continue; }
      const c = parseCsvLine(l, sep); const name = clean(c[col("name")]); if (!name) continue;
      const f = col("folk") >= 0 ? clean(c[col("folk")]) : ""; group(f || null).names.push({ name, note: String(c[col("note")] || "").trim().slice(0, 300), used: /^(1|true|yes|x|used)$/i.test(String(c[col("used")] || "").trim()) });
    }
    return { csv: true, groups };
  }
  let folk = null;
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    const h = /^#+\s*(.+?)\s*#*$/.exec(l); if (h) { folk = clean(h[1]) || null; continue; }
    for (const part of l.split(/[,;]+/)) { const name = clean(part); if (name) group(folk).names.push({ name, note: "", used: false }); }
  }
  return { csv: false, groups };
}

/** Plain text: unsorted names first (no heading), then `# Folk` blocks. names: [{ name, folk, used }], folkTitle(id) -> string. */
function formatNameText(names, folkTitle) {
  const by = new Map(); for (const n of names) { const t = (n.folk && folkTitle(n.folk)) || ""; if (!by.has(t)) by.set(t, []); by.get(t).push(n.name); }
  const keys = [...by.keys()].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
  return keys.map((k) => (k ? "# " + k + "\n" : "") + by.get(k).sort((a, b) => a.localeCompare(b)).join("\n")).join("\n\n") + (keys.length ? "\n" : "");
}
function formatNameCsv(names, folkTitle) {
  const q = (v) => (/[",\n;]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  const rows = [...names].sort((a, b) => ((a.folk && folkTitle(a.folk)) || "").localeCompare((b.folk && folkTitle(b.folk)) || "") || a.name.localeCompare(b.name));
  return "folk,name,note,used\n" + rows.map((n) => [(n.folk && folkTitle(n.folk)) || "", n.name, n.note || "", n.used ? "yes" : ""].map(q).join(",")).join("\n") + "\n";
}

/**
 * "Collect from pages": every NPC page title becomes a used name (of the folk the page belongs to). pages: [{ id, title, folk }], pageIds: Set of all page ids.
 * names: current list. Returns { add: [{ name, folk, usedOn }], mark: [{ id, usedOn, folk }], release: [nameId] }.
 *  - a name that exists in the same folk is marked used on that page (when it is not used on another page already)
 *  - an unsorted name of the same spelling is marked and moved into the page's folk; a page without a folk takes any sorted name of that spelling
 *  - otherwise a new used name is added
 *  - release: used names whose page no longer exists become unused again
 */
function planCollect(names, pages, pageIds) {
  const plan = { add: [], mark: [], release: [] }; const planned = new Set(); const marked = new Set();
  for (const n of names) if (n.used && n.usedOn && !pageIds.has(n.usedOn)) plan.release.push(n.id);
  const released = new Set(plan.release);
  for (const p of pages) {
    const title = clean(p.title); const key = fold(title); if (!key || key === "untitled") continue; const folk = p.folk || "";
    const same = (n) => fold(n.name) === key && !marked.has(n.id);
    const free = (n) => !n.used || released.has(n.id) || !n.usedOn || n.usedOn === p.id;
    let hit = names.find((n) => same(n) && (n.folk || "") === folk);
    if (!hit && folk) hit = names.find((n) => same(n) && !n.folk);
    if (!hit && !folk) hit = names.find((n) => same(n));
    if (hit) { if (free(hit) && !(hit.used && hit.usedOn === p.id)) { plan.mark.push({ id: hit.id, usedOn: p.id, folk: folk || hit.folk || "" }); } marked.add(hit.id); continue; }
    const k = folk + "|" + key; if (planned.has(k)) continue; planned.add(k); plan.add.push({ name: title, folk, usedOn: p.id });
  }
  return plan;
}

module.exports = { parseNameText, formatNameText, formatNameCsv, planCollect, parseCsvLine };
