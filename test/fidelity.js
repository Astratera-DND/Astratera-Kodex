/**
 * Fidelity check for the Notion import. For every exported page it compares the source HTML with the
 * imported document:
 *   - text and its order (whitespace ignored)
 *   - how many characters carry bold / italic / strike / underline / code / link / colour / background
 *   - how many of each block exist (toggles, list items, quotes, images, columns, tables, ...)
 *   - the document is valid against the real editor schema
 * Usage: node test/fidelity.js <export folder> [workspace folder]
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { getSchema } = require("@tiptap/core");
const { schemaExtensions } = require("../src/editor/schema");
const { importNotion } = require("../src/importer/notion");
const { docText, squash } = require("../src/docText");

const isEl = (n) => n && n.tagName !== undefined;
const tag = (n) => (isEl(n) ? n.tagName : n && n.nodeName);
const attr = (n, name) => { const a = (n.attrs || []).find((x) => x.name === name); return a ? a.value : null; };
const classes = (n) => (attr(n, "class") || "").split(/\s+/).filter(Boolean);
const hasClass = (n, c) => classes(n).includes(c);
const kids = (n) => (n && n.childNodes) || [];
const findAll = (n, pred, out = []) => { if (isEl(n) && pred(n)) out.push(n); for (const c of kids(n)) findAll(c, pred, out); return out; };
const find = (n, pred) => findAll(n, pred)[0] || null;
const textOf = (n) => (n.nodeName === "#text" ? n.value : kids(n).map(textOf).join(""));
const len = (s) => squash(s).length;

/** What the source page contains, by the rules the importer is supposed to follow. */
function expected(body, knownIds) {
  const text = []; const marks = {}; const add = (k, n) => { marks[k] = (marks[k] || 0) + n; };
  (function walk(n, active, insideSummary) {
    if (n.nodeName === "#text") {
      const l = len(n.value); if (!l) return; text.push(n.value);
      for (const m of active) add(m, l);
      return;
    }
    if (!isEl(n)) return;
    const t = tag(n);
    if (t === "input" || t === "img") return;
    if (hasClass(n, "collection-content")) return;
    if (t === "figure") {
      if (hasClass(n, "link-to-page")) { text.push(textOf(n)); return; }
      const cap = find(n, (x) => tag(x) === "figcaption"); if (cap) text.push(textOf(cap));
      return;
    }
    const href = attr(n, "href") || "";
    const relId = t === "a" && !/^[a-z][a-z0-9+.-]*:/i.test(href) && /([0-9a-f]{32})(?:\.html|_all\.csv)/i.exec(decodeURIComponent(href));
    if (t === "a" && (attr(n, "data-notion-page-id") || relId)) { text.push(textOf(n)); add("mention", len(textOf(n))); return; }
    const a = active.slice();
    if (t === "strong" || t === "b") a.push("bold");
    else if (t === "em" || t === "i") a.push("italic");
    else if (t === "del" || t === "s") a.push("strike");
    else if (t === "u") a.push("underline");
    else if (t === "code") a.push("code");
    else if (t === "mark") { const c = classes(n).find((x) => x.startsWith("highlight-")) || ""; if (c && c !== "highlight-default") a.push(c.endsWith("_background") ? "colorBg" : "colorText"); }
    else if (t === "span" && /border-bottom:\s*0?\.05em solid/.test(attr(n, "style") || "")) a.push("underline");
    else if (t === "a" && /^https?:/i.test(attr(n, "href") || "")) a.push("link");
    for (const c of kids(n)) walk(c, a, insideSummary || t === "summary");
  })(body, [], false);

  const nodes = {
    toggle: findAll(body, (x) => tag(x) === "details").length,
    listItem: findAll(body, (x) => tag(x) === "li" && tag(x.parentNode) === "ul" && !hasClass(x.parentNode, "to-do-list") && !hasClass(x.parentNode, "toggle")).length + findAll(body, (x) => tag(x) === "li" && tag(x.parentNode) === "ol").length,
    taskItem: findAll(body, (x) => tag(x) === "li" && hasClass(x.parentNode, "to-do-list")).length,
    blockquote: findAll(body, (x) => tag(x) === "blockquote").length,
    heading: findAll(body, (x) => /^h[1-3]$/.test(tag(x))).filter((h) => { let p = h.parentNode; while (p) { if (tag(p) === "summary") return false; p = p.parentNode; } return true; }).length,
    horizontalRule: findAll(body, (x) => tag(x) === "hr").length,
    image: findAll(body, (x) => tag(x) === "figure" && hasClass(x, "image")).length,
    table: findAll(body, (x) => tag(x) === "table").filter((tb) => { let p = tb.parentNode; while (p) { if (hasClass(p, "collection-content")) return false; p = p.parentNode; } return true; }).length,
    columnList: findAll(body, (x) => hasClass(x, "column-list")).length,
    column: findAll(body, (x) => tag(x) === "div" && hasClass(x, "column")).length,
    pageLink: findAll(body, (x) => tag(x) === "figure" && hasClass(x, "link-to-page")).length,
    bookmark: findAll(body, (x) => tag(x) === "a" && hasClass(x, "bookmark")).length,
    databaseView: findAll(body, (x) => hasClass(x, "collection-content")).length,
    media: findAll(body, (x) => tag(x) === "figure" && !hasClass(x, "image") && !hasClass(x, "link-to-page") && !find(x, (y) => hasClass(y, "bookmark"))).length,
  };
  return { text: text.join(""), marks, nodes };
}

/** The same numbers from the imported document. */
function actual(doc) {
  const marks = {}; const add = (k, n) => { marks[k] = (marks[k] || 0) + n; };
  const nodes = {};
  (function walk(n) {
    nodes[n.type] = (nodes[n.type] || 0) + 1;
    if (n.type === "text") {
      const l = len(n.text);
      for (const m of n.marks || []) {
        if (m.type === "color") { if (m.attrs.color) add("colorText", l); if (m.attrs.bg) add("colorBg", l); } else add(m.type, l);
      }
    }
    if (n.type === "pageMention") add("mention", len(n.attrs.label));
    for (const c of n.content || []) walk(c);
  })(doc);
  nodes.media = (nodes.embed || 0) + (nodes.audio || 0) + (nodes.file || 0);
  return { text: docText(doc), marks, nodes };
}

/** Count CSV records (header included), quotes and line breaks inside cells respected. */
function csvRows(raw) {
  let rows = 0; let q = false; let any = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') { if (q && raw[i + 1] === '"') i++; else q = !q; any = true; }
    else if (ch === "\n" && !q) { if (any) rows++; any = false; }
    else if (ch !== "\r") any = true;
  }
  return rows + (any ? 1 : 0);
}

function firstDiff(a, b) {
  const n = Math.min(a.length, b.length); let i = 0; while (i < n && a[i] === b[i]) i++;
  return `at ${i}: source «${a.slice(Math.max(0, i - 25), i + 25)}» vs imported «${b.slice(Math.max(0, i - 25), i + 25)}»`;
}

async function run(srcDir, workspaceDir, { quiet = false } = {}) {
  const parse5 = await import("parse5");
  const dir = workspaceDir || fs.mkdtempSync(path.join(os.tmpdir(), "codex-fid-"));
  const { report, ws, importer } = await importNotion({ srcDir, workspaceDir: dir });
  const schema = getSchema(schemaExtensions());
  const problems = []; const notes = []; let checked = 0; const totals = { nodes: {}, marks: {} };
  let mentions = 0; let unresolved = 0;

  for (const p of importer.pages) {
    if (p.synthetic) continue;
    checked++;
    const saved = ws.getPage(p.id);
    const html = fs.readFileSync(path.join(importer.srcDir, p.rel), "utf-8");
    const article = (function f(n) { if (tag(n) === "article") return n; for (const c of kids(n)) { const r = f(c); if (r) return r; } return null; })(parse5.parse(html));
    const body = find(article, (x) => hasClass(x, "page-body"));
    const exp = expected(body); const act = actual(saved.doc);
    const label = p.title || p.rel;

    if (squash(exp.text) !== squash(act.text)) problems.push(`[text] ${label}: ${firstDiff(squash(exp.text), squash(act.text))}`);
    for (const k of new Set([...Object.keys(exp.marks), ...Object.keys(act.marks)])) if ((exp.marks[k] || 0) !== (act.marks[k] || 0)) problems.push(`[format] ${label}: ${k} covers ${act.marks[k] || 0} characters, source has ${exp.marks[k] || 0}`);
    for (const [k, v] of Object.entries(exp.nodes)) { const a = k === "listItem" ? (act.nodes.listItem || 0) : (act.nodes[k] || 0); if (a !== v) problems.push(`[blocks] ${label}: ${k} imported ${a}, source ${v}`); }
    try { schema.nodeFromJSON(saved.doc).check(); } catch (e) { problems.push(`[schema] ${label}: ${String(e.message).slice(0, 160)}`); }
    for (const [k, v] of Object.entries(act.nodes)) totals.nodes[k] = (totals.nodes[k] || 0) + v;
    for (const [k, v] of Object.entries(act.marks)) totals.marks[k] = (totals.marks[k] || 0) + v;
    (function walk(n) { if (n.type === "pageMention") { mentions++; if (!ws.index().has(n.attrs.id)) unresolved++; } for (const c of n.content || []) walk(c); })(saved.doc);
  }

  // every CSV row must exist as a page
  for (const db of report.databases) {
    const csv = (function find(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { const r = find(f); if (r) return r; } else if (e.name.includes(db.id.replace(/-/g, "")) && e.name.endsWith("_all.csv")) return f; } return null; })(importer.srcDir);
    if (csv) { const n = csvRows(fs.readFileSync(csv, "utf-8")) - 1; if (db.rowCount < n) problems.push(`[rows] database ${db.name}: CSV has ${n} rows, only ${db.rowCount} pages imported`); else if (db.rowCount > n) notes.push(`database ${db.name}: ${db.rowCount - n} more page files than CSV rows (Notion exports some untitled rows only as files)`); }
  }
  const ids = importer.pages.map((p) => p.id);
  if (new Set(ids).size !== ids.length) problems.push("[ids] duplicate page ids");
  for (const db of report.databases) if (db.rowCount === 0 && !/Untitled/.test(db.name)) report.warnings.push(`database ${db.name} has no rows`);

  const result = { checked, problems, notes, mentions, unresolved, totals, report, workspaceDir: dir };
  if (!quiet) {
    console.log(`Checked ${checked} pages. Problems: ${problems.length}`);
    for (const p of problems.slice(0, 40)) console.log("  " + p);
    for (const n of notes) console.log("  note: " + n);
    console.log(`Mentions: ${mentions} (${mentions - unresolved} resolve to a page, ${unresolved} point outside this export)`);
    console.log("Blocks:", JSON.stringify(totals.nodes));
    console.log("Formatted characters:", JSON.stringify(totals.marks));
  }
  return result;
}

if (require.main === module) {
  const [src, out] = process.argv.slice(2);
  if (!src) { console.error("usage: node test/fidelity.js <export folder> [workspace folder]"); process.exit(2); }
  run(src, out).then((r) => process.exit(r.problems.length ? 1 : 0));
}

module.exports = { run, expected, actual };
