/**
 * Notion export (HTML + CSV) -> Astratera Kodex workspace.
 *
 * Reads the folder you get from Notion's "Export > HTML" and writes pages, databases and assets
 * into a Kodex workspace. Page ids are kept (Notion's own page UUIDs), so mentions stay stable and
 * Kurator entities that store a Notion link can be mapped to Kodex pages exactly.
 *
 * Nothing is ever dropped silently: everything the importer does not understand ends up in
 * report.unsupported, and the fidelity test compares every page's text and formatting with the source.
 */
const fs = require("fs");
const path = require("path");
const { Workspace } = require("../store");
const DEFAULT_MAPPING = require("./mapping.default.json");
const { mergeRoles, detectSections, convertHeadings } = require("../editor/roles");

let parse5 = null;

// ---------------------------------------------------------------- small DOM helpers (parse5 default tree)
const isEl = (n) => n && n.tagName !== undefined;
const tag = (n) => (isEl(n) ? n.tagName : n && n.nodeName);
const attr = (n, name) => { const a = (n.attrs || []).find((x) => x.name === name); return a ? a.value : null; };
const classes = (n) => (attr(n, "class") || "").split(/\s+/).filter(Boolean);
const hasClass = (n, c) => classes(n).includes(c);
const kids = (n) => (n && n.childNodes) || [];
const textOf = (n) => (n.nodeName === "#text" ? n.value : kids(n).map(textOf).join(""));
const style = (n) => attr(n, "style") || "";
function findAll(n, pred, out = []) { if (isEl(n) && pred(n)) out.push(n); for (const c of kids(n)) findAll(c, pred, out); return out; }
function find(n, pred) { return findAll(n, pred)[0] || null; }

const dash = (hex) => (hex.length === 32 ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : hex);
const ID_RE = /\s([0-9a-f]{32})$/;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9äöüß]+/g, "");

const BLOCK_TAGS = new Set(["ul", "ol", "blockquote", "details", "figure", "table", "div", "p", "h1", "h2", "h3", "h4", "hr", "aside", "pre"]);
const MARK_ORDER = ["link", "bold", "italic", "underline", "strike", "code", "color"];
const NOTION_COLOR = (c) => (c === "teal" ? "green" : c);

// ---------------------------------------------------------------- inline content
function mkText(text, marks) { const n = { type: "text", text }; if (marks.length) n.marks = marks.slice().sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type)); return n; }

function colorMark(cls) {
  const m = /^highlight-([a-z]+)(_background)?$/.exec(cls || "");
  if (!m || m[1] === "default") return null;
  const c = NOTION_COLOR(m[1]);
  return m[2] ? { type: "color", attrs: { color: null, bg: c } } : { type: "color", attrs: { color: c, bg: null } };
}

/** Text colour and background are one mark; when both apply to the same text they are merged. */
function addColor(marks, cm) {
  const ex = marks.find((x) => x.type === "color");
  if (!ex) return marks.concat(cm);
  const merged = { type: "color", attrs: { color: cm.attrs.color || ex.attrs.color, bg: cm.attrs.bg || ex.attrs.bg } };
  return marks.filter((x) => x !== ex).concat(merged);
}

class Ctx {
  constructor(importer, page) { this.imp = importer; this.page = page; this.toggleDepth = 0; }
  unsupported(what) { this.imp.unsupported(what, this.page && this.page.title); }
}

function inlineOf(nodes, ctx, marks = []) {
  const out = [];
  for (const n of nodes) {
    if (n.nodeName === "#comment") continue;
    if (n.nodeName === "#text") {
      const parts = n.value.split("\n");
      parts.forEach((part, i) => { if (i > 0) out.push({ type: "hardBreak" }); if (part) out.push(mkText(part, marks)); });
      continue;
    }
    const t = tag(n);
    if (t === "br") { out.push({ type: "hardBreak" }); continue; }
    if (t === "input" || t === "img") continue;
    let m = marks;
    if (t === "strong" || t === "b") m = marks.concat({ type: "bold" });
    else if (t === "em" || t === "i") m = marks.concat({ type: "italic" });
    else if (t === "del" || t === "s" || t === "strike") m = marks.concat({ type: "strike" });
    else if (t === "u") m = marks.concat({ type: "underline" });
    else if (t === "code") m = marks.concat({ type: "code" });
    else if (t === "mark") { const cm = colorMark(classes(n).find((c) => c.startsWith("highlight-"))); if (cm) m = addColor(marks, cm); }
    else if (t === "span") {
      if (/border-bottom:\s*0?\.05em solid/.test(style(n))) m = marks.concat({ type: "underline" });
      if (hasClass(n, "icon")) continue;
    } else if (t === "a") {
      const pid = attr(n, "data-notion-page-id");
      const href = attr(n, "href") || "";
      const label = textOf(n);
      if (pid) { out.push({ type: "pageMention", attrs: { id: pid, label }, ...(marks.length ? { marks: marks.slice() } : {}) }); continue; }
      const internal = ctx.imp.pageByHref(ctx.page, href);
      const hid = !/^[a-z][a-z0-9+.-]*:/i.test(href) && /([0-9a-f]{32})(?:\.html|_all\.csv)/i.exec(safeDecode(href));
      if (internal || hid) { out.push({ type: "pageMention", attrs: { id: internal ? internal.id : dash(hid[1]), label }, ...(marks.length ? { marks: marks.slice() } : {}) }); continue; }
      m = marks.concat({ type: "link", attrs: { href: ctx.imp.cleanHref(href) } });
    } else if (t === "time") {
      // keep date text as is
    } else if (!["span", "time"].includes(t)) {
      ctx.unsupported("inline <" + t + ">" + (parse5 && t === "div" ? " " + parse5.serializeOuter(n).slice(0, 160) : ""));
    }
    out.push(...inlineOf(kids(n), ctx, m));
  }
  return out;
}

/** Merge neighbouring text nodes that carry the same marks, drop empty ones. */
function normInline(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === "text") {
      if (!n.text) continue;
      const last = out[out.length - 1];
      if (last && last.type === "text" && JSON.stringify(last.marks || []) === JSON.stringify(n.marks || [])) { last.text += n.text; continue; }
    }
    out.push(n);
  }
  return out;
}

const para = (inl) => { const c = normInline(inl); return c.length ? { type: "paragraph", content: c } : { type: "paragraph" }; };
const isBlockEl = (n) => isEl(n) && BLOCK_TAGS.has(tag(n));
const whitespaceOnly = (nodes) => nodes.every((n) => n.nodeName === "#comment" || (n.nodeName === "#text" && !n.value.trim()));

/** First inline run becomes the title paragraph, everything from the first block element on becomes children. */
function titled(children, ctx) {
  const idx = children.findIndex(isBlockEl);
  const head = idx < 0 ? children : children.slice(0, idx);
  const tail = idx < 0 ? [] : children.slice(idx);
  return [para(inlineOf(head, ctx)), ...blocks(tail, ctx)];
}

// ---------------------------------------------------------------- blocks
function blocks(nodes, ctx) {
  const out = [];
  let run = [];
  let lastList = null; // {kind, node} for merging consecutive list blocks
  const flush = () => {
    if (run.length && !whitespaceOnly(run)) { out.push(para(inlineOf(run, ctx))); lastList = null; }
    run = [];
  };
  const push = (b) => { out.push(b); lastList = null; };
  const pushList = (kind, makeNode, items) => {
    if (lastList && lastList.kind === kind) { lastList.node.content.push(...items); return; }
    const node = makeNode(); node.content = items; out.push(node); lastList = { kind, node };
  };

  for (const n of nodes) {
    if (n.nodeName === "#comment") continue;
    if (!isBlockEl(n)) { run.push(n); continue; }
    flush();
    const t = tag(n);
    const cls = classes(n);

    if (t === "p") {
      const inl = inlineOf(kids(n), ctx);
      push(whitespaceOnly(kids(n)) ? { type: "paragraph" } : para(inl));
    } else if (t === "h1" || t === "h2" || t === "h3" || t === "h4") {
      push({ type: "heading", attrs: { level: Math.min(3, Number(t[1])) }, content: normInline(inlineOf(kids(n), ctx)) });
    } else if (t === "ul" || t === "ol") {
      const items = kids(n).filter((c) => tag(c) === "li");
      if (t === "ul" && cls.includes("to-do-list")) {
        const conv = items.map((li) => {
          const box = find(li, (x) => tag(x) === "input");
          const checked = !!box && hasClass(box, "checkbox-on");
          const rest = kids(li).filter((c) => tag(c) !== "input");
          return { type: "taskItem", attrs: { checked }, content: titled(rest, ctx) };
        });
        pushList("task", () => ({ type: "taskList" }), conv);
      } else if (t === "ul" && cls.includes("toggle")) {
        for (const li of items) out.push(...blocks(kids(li), ctx));
        lastList = null;
      } else if (t === "ol") {
        const start = Number(attr(n, "start") || 1);
        pushList("ordered", () => ({ type: "orderedList", attrs: { start } }), items.map((li) => ({ type: "listItem", content: titled(kids(li), ctx) })));
      } else {
        pushList("bullet", () => ({ type: "bulletList" }), items.map((li) => ({ type: "listItem", content: titled(kids(li), ctx) })));
      }
    } else if (t === "blockquote") {
      push({ type: "blockquote", content: titled(kids(n), ctx) });
    } else if (t === "details") {
      const summary = kids(n).find((c) => tag(c) === "summary");
      const body = kids(n).find((c) => tag(c) === "div" && hasClass(c, "indented"));
      let level = 0; let titleNodes = summary ? kids(summary) : [];
      const h = titleNodes.find((c) => /^h[1-4]$/.test(tag(c)));
      if (h) { level = Math.min(3, Number(tag(h)[1])); titleNodes = kids(h); }
      const open = ctx.toggleDepth === 0; // Notion does not export the open state: first level open, nested ones collapsed
      const title = para(inlineOf(titleNodes, ctx));
      ctx.toggleDepth++;
      const inner = body ? blocks(kids(body), ctx) : [];
      ctx.toggleDepth--;
      push({ type: "toggle", attrs: { open, level }, content: [title, ...inner] });
    } else if (t === "hr") {
      push({ type: "horizontalRule" });
    } else if (t === "pre") {
      const code = find(n, (x) => tag(x) === "code");
      const lang = ((classes(code || n).find((c) => c.startsWith("language-")) || "").slice(9)) || null;
      const txt = textOf(n);
      push({ type: "codeBlock", attrs: { language: lang }, ...(txt ? { content: [{ type: "text", text: txt }] } : {}) });
    } else if (t === "figure") {
      push(figure(n, ctx));
    } else if (t === "table") {
      push(table(n, ctx));
    } else if (t === "aside") {
      const icon = find(n, (x) => hasClass(x, "icon"));
      const inner = kids(n).filter((c) => !hasClass(c, "icon"));
      push({ type: "callout", attrs: { icon: icon ? textOf(icon).trim() || "💡" : "💡", color: "gray" }, content: blocks(inner, ctx) });
    } else if (t === "div") {
      if (cls.includes("column-list")) {
        const cols = kids(n).filter((c) => tag(c) === "div" && hasClass(c, "column"));
        push({ type: "columnList", content: cols.map((c) => ({ type: "column", attrs: { width: Number(attr(c, "data-notion-column-ratio")) || null }, content: ensure(blocks(kids(c), ctx)) })) });
      } else if (cls.includes("collection-content")) {
        push(databaseView(n, ctx));
      } else if (cls.includes("indented")) {
        // children of a plain text block: Kodex keeps them as indent levels
        for (const b of blocks(kids(n), ctx)) { if (INDENTABLE.has(b.type)) b.attrs = { ...(b.attrs || {}), indent: ((b.attrs && b.attrs.indent) || 0) + 1 }; out.push(b); }
        lastList = null;
      } else {
        if (cls.length && !cls.includes("page-body")) ctx.unsupported("div." + cls.join("."));
        out.push(...blocks(kids(n), ctx)); lastList = null;
      }
    }
  }
  flush();
  return out;
}

const INDENTABLE = new Set(require("../editor/schema").INDENT_TYPES);
const ensure = (b) => (b.length ? b : [{ type: "paragraph" }]);

function table(n, ctx) {
  const rows = findAll(n, (x) => tag(x) === "tr");
  const content = rows.map((tr) => ({
    type: "tableRow",
    content: kids(tr).filter((c) => tag(c) === "th" || tag(c) === "td").map((c) => ({
      type: tag(c) === "th" ? "tableHeader" : "tableCell",
      content: [para(inlineOf(kids(c), ctx))],
    })),
  })).filter((r) => r.content.length);
  if (!content.length) return { type: "paragraph" };
  return { type: "table", content };
}

function databaseView(n, ctx) {
  const title = textOf(find(n, (x) => hasClass(x, "collection-title")) || { nodeName: "#text", value: "" }).trim();
  const a = find(n, (x) => tag(x) === "a");
  const m = a && /([0-9a-f]{32})\.html$/.exec(decodeURIComponent(attr(a, "href") || ""));
  const filters = []; const sorts = [];
  const meta = find(n, (x) => /font-size:\s*0\.7em/.test(style(x)));
  if (meta) {
    const rows = findAll(meta, (x) => tag(x) === "tr").slice(1);
    for (const r of rows) {
      const c = kids(r).filter((x) => tag(x) === "td").map((x) => textOf(x).trim());
      if (c.length >= 3) (c[1] === "Sort" ? sorts : filters).push({ property: c[0], type: c[1], condition: c[2] });
    }
  }
  // Notion lists a filter on "Tags" but does not export its value, so the view page's name decides ("Monsters" -> type monster)
  const known = filters.filter((f) => f.condition !== "");
  if (known.length < filters.length) ctx.imp.report.warnings.push(`view on page '${ctx.page.title}': Notion did not export the filter value, guessed from the page name`);
  filters.length = 0; filters.push(...known);
  const inferred = ctx.imp.typeFromTitle(ctx.page.title);
  if (inferred && !filters.length) filters.push({ property: "Type", type: "is", condition: inferred });
  return { type: "databaseView", attrs: { databaseId: m ? dash(m[1]) : "", title, view: "gallery", filters, sorts, groupBy: null } };
}

const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac|aac)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov)$/i;
const PROVIDERS = [["youtube", /youtube\.com|youtu\.be/], ["vimeo", /vimeo\.com/], ["spotify", /spotify\.com/], ["soundcloud", /soundcloud\.com/], ["drive", /drive\.google\.com|docs\.google\.com/], ["figma", /figma\.com/], ["miro", /miro\.com/]];

function figure(n, ctx) {
  const cls = classes(n);
  if (cls.includes("image")) {
    const img = find(n, (x) => tag(x) === "img");
    const src = img ? attr(img, "src") : attr(n, "data-notion-image");
    const w = img && /width:\s*([\d.]+)px/.exec(style(img));
    const cap = find(n, (x) => tag(x) === "figcaption");
    const asset = ctx.imp.asset(ctx.page, src);
    return { type: "image", attrs: { src: asset.rel, width: w ? Math.round(Number(w[1])) : null, alt: img ? attr(img, "alt") || "" : "", caption: cap ? textOf(cap) : "", missing: asset.missing } };
  }
  if (cls.includes("link-to-page")) {
    const a = find(n, (x) => tag(x) === "a");
    const pid = a && attr(a, "data-notion-page-id");
    const hit = a && (pid ? { id: pid } : ctx.imp.pageByHref(ctx.page, attr(a, "href") || ""));
    return { type: "pageLink", attrs: { id: hit ? hit.id : "", title: a ? textOf(a) : "" } };
  }
  const bm = find(n, (x) => tag(x) === "a" && hasClass(x, "bookmark"));
  if (bm) {
    const g = (c) => { const e = find(bm, (x) => hasClass(x, c)); return e ? textOf(e).trim() : ""; };
    const im = find(bm, (x) => hasClass(x, "bookmark-image"));
    return { type: "bookmark", attrs: { url: attr(bm, "href") || "", title: g("bookmark-title"), description: g("bookmark-description"), image: im ? attr(im, "src") : null } };
  }
  const a = find(n, (x) => tag(x) === "a");
  if (a) {
    const href = attr(a, "href") || ""; const label = textOf(a);
    if (/^https?:/i.test(href)) {
      const prov = PROVIDERS.find(([, re]) => re.test(href));
      return { type: "embed", attrs: { url: href, provider: prov ? prov[0] : "link" } };
    }
    const dec = safeDecode(href);
    const name = path.basename(dec.replace(/^attachment:[^:]*:/, ""));
    const asset = ctx.imp.asset(ctx.page, dec);
    if (AUDIO_EXT.test(name)) return { type: "audio", attrs: { src: asset.rel, name, missing: asset.missing } };
    return { type: "file", attrs: { src: asset.rel, name: name || label, missing: asset.missing } };
  }
  const srcDiv = find(n, (x) => hasClass(x, "source"));
  if (srcDiv && /^https?:\/\//i.test(textOf(srcDiv).trim())) {
    const url = textOf(srcDiv).trim(); const prov = PROVIDERS.find(([, re]) => re.test(url));
    return { type: "embed", attrs: { url, provider: prov ? prov[0] : "link" } };
  }
  const vid = find(n, (x) => tag(x) === "video" || tag(x) === "source");
  if (vid) { const asset = ctx.imp.asset(ctx.page, attr(vid, "src")); return { type: "file", attrs: { src: asset.rel, name: path.basename(attr(vid, "src") || "video"), missing: asset.missing } }; }
  ctx.unsupported("figure (unknown): " + (parse5 ? parse5.serializeOuter(n).slice(0, 160) : ""));
  return { type: "paragraph", content: normInline(inlineOf(kids(n), ctx)) };
}

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };

// ---------------------------------------------------------------- properties
function parseProperties(header, ctx) {
  const props = [];
  const tbl = find(header, (x) => tag(x) === "table" && hasClass(x, "properties"));
  if (!tbl) return props;
  for (const tr of findAll(tbl, (x) => tag(x) === "tr")) {
    const type = (classes(tr).find((c) => c.startsWith("property-row-")) || "property-row-text").slice(13);
    const th = kids(tr).find((c) => tag(c) === "th"); const td = kids(tr).find((c) => tag(c) === "td");
    if (!th || !td) continue;
    const name = kids(th).filter((c) => !hasClass(c, "icon")).map(textOf).join("").trim();
    let value;
    if (type === "multi_select" || type === "select") {
      value = findAll(td, (x) => hasClass(x, "selected-value")).map((s) => ({ label: textOf(s).trim(), color: NOTION_COLOR((classes(s).find((c) => c.startsWith("select-value-color-")) || "select-value-color-default").slice(19)) }));
    } else if (type === "number") {
      const raw = textOf(td).trim().replace(",", "."); value = raw === "" ? null : Number(raw);
    } else if (type === "last_edited_time" || type === "created_time" || type === "date") {
      const tm = find(td, (x) => tag(x) === "time"); value = tm ? attr(tm, "datetime") || textOf(tm).trim() : textOf(td).trim();
    } else if (type === "checkbox") {
      value = !!find(td, (x) => hasClass(x, "checkbox-on"));
    } else if (type === "relation") {
      value = findAll(td, (x) => tag(x) === "a").map((a) => ({ id: attr(a, "data-notion-page-id") || (ctx.imp.pageByHref(ctx.page, attr(a, "href") || "") || {}).id || "", title: textOf(a) }));
    } else {
      value = textOf(td).replace(/ /g, " ").trim();
    }
    props.push({ name, type, value });
  }
  return props;
}

const isEmptyValue = (v) => v === null || v === "" || (Array.isArray(v) && !v.length);

// ---------------------------------------------------------------- the importer
class NotionImporter {
  constructor({ srcDir, ws, mapping, sections = true, headings = false }) {
    this.sectionOpts = { toggles: sections !== false, headings: !!headings };
    this.srcDir = srcDir; this.ws = ws; this.mapping = { ...DEFAULT_MAPPING, ...(mapping || {}) };
    this.pages = []; this.byId = new Map(); this.byRel = new Map();
    this.assetCache = new Map();
    this.report = { pages: 0, rows: 0, databases: [], assets: { copied: 0, missing: [], remote: 0 }, unsupported: {}, unresolvedMentions: 0, sections: { pages: 0, toggles: 0, headings: 0, byRole: {} }, mapping: { types: {}, placeTags: {}, leftoverTags: {} }, warnings: [] };
  }

  unsupported(what, where) { const u = this.report.unsupported; (u[what] = u[what] || { count: 0, examples: [] }).count++; if (u[what].examples.length < 3 && where) u[what].examples.push(where); }

  cleanHref(h) { return h; }

  /** "Monsters" -> monster, "NPCs" -> npc: the Notion view pages are named after the type they show. */
  typeFromTitle(title) {
    const k = norm(title); const map = this.mapping.typeTags; const alias = this.mapping.viewAliases || {};
    for (const [name, type] of Object.entries(map)) if ([norm(name), norm(name) + "s", norm(type), norm(type) + "s"].includes(k)) return type;
    for (const [name, type] of Object.entries(alias)) if (norm(name) === k) return type;
    return null;
  }

  pageByHref(from, href) {
    if (!href || /^[a-z]+:/i.test(href)) {
      const m = /([0-9a-f]{32})(\?|$|#)/.exec(href || "");
      if (m && /notion\.(so|com)/.test(href)) return this.byId.get(dash(m[1])) || null;
      return null;
    }
    const dec = safeDecode(href.split("#")[0].split("?")[0]);
    if (!dec.endsWith(".html")) return null;
    const abs = path.posix.normalize(path.posix.join(path.posix.dirname(from.rel), dec.replace(/\\/g, "/")));
    return this.byRel.get(abs) || null;
  }

  /** Copy an asset next to the workspace. Returns {rel, missing}. */
  asset(page, src) {
    if (!src) return { rel: null, missing: null };
    if (/^https?:/i.test(src)) { this.report.assets.remote++; return { rel: src, missing: null }; }
    const dec = safeDecode(src).replace(/^attachment:[^:]*:/, "");
    const abs = path.resolve(this.srcDir, path.dirname(page.rel), dec);
    const alt = path.resolve(this.srcDir, path.dirname(page.rel), path.basename(dec));
    for (const cand of [abs, alt]) {
      if (this.assetCache.has(cand)) return this.assetCache.get(cand);
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        const rel = this.ws.addAsset(fs.readFileSync(cand), path.basename(cand));
        const res = { rel, missing: null }; this.assetCache.set(cand, res); this.report.assets.copied++; return res;
      }
    }
    const res = { rel: null, missing: path.basename(dec) };
    this.report.assets.missing.push({ page: page.title, file: dec });
    return res;
  }

  async run() {
    parse5 = parse5 || (await import("parse5"));
    this.ws.init();
    const files = []; const csvs = [];
    (function walk(dir, rel) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const r = rel ? rel + "/" + e.name : e.name;
        if (e.isDirectory()) walk(path.join(dir, e.name), r);
        else if (e.name.endsWith(".html")) files.push(r);
        else if (e.name.endsWith("_all.csv")) csvs.push(r);
      }
    })(this.srcDir, "");

    // phase 1: parse every page, collect ids and titles (needed to resolve links in phase 2)
    for (const rel of files) {
      const doc = parse5.parse(fs.readFileSync(path.join(this.srcDir, rel), "utf-8"));
      const article = find(doc, (x) => tag(x) === "article");
      if (!article) { this.report.warnings.push("no <article> in " + rel); continue; }
      const m = ID_RE.exec(path.posix.basename(rel, ".html"));
      const id = attr(article, "id") || (m ? dash(m[1]) : null);
      if (!id) { this.report.warnings.push("no id for " + rel); continue; }
      const titleEl = find(article, (x) => hasClass(x, "page-title"));
      const page = { id, rel, article, title: titleEl ? textOf(titleEl).trim() : path.posix.basename(rel, ".html").replace(ID_RE, "") };
      this.pages.push(page); this.byId.set(id, page); this.byRel.set(rel, page);
    }

    // databases from the CSV files
    const dbByDir = new Map();
    for (const rel of csvs) {
      const base = path.posix.basename(rel, "_all.csv"); const m = ID_RE.exec(base);
      if (!m) continue;
      const name = base.replace(ID_RE, "");
      const db = { id: dash(m[1]), name, columns: readCsvHeader(path.join(this.srcDir, rel)), rowCount: 0 };
      dbByDir.set(path.posix.join(path.posix.dirname(rel) === "." ? "" : path.posix.dirname(rel), name), db);
      this.report.databases.push(db);
    }

    // hierarchy: a folder "X/Y" belongs to the page "X/Y <id>.html" or to the database "Y <id>_all.csv"
    const pageByDir = new Map();
    for (const p of this.pages) { const dir = path.posix.dirname(p.rel); const stem = path.posix.basename(p.rel, ".html").replace(ID_RE, ""); pageByDir.set(dir === "." ? stem : dir + "/" + stem, p); }
    // a folder whose page file is missing (deleted, or not exported) gets an empty placeholder page, so the structure survives
    const synthetic = [];
    const ownerOf = (dir) => {
      if (dir === "." || dir === "") return null;
      if (pageByDir.has(dir)) return pageByDir.get(dir);
      const id = dash(require("crypto").createHash("sha1").update("folder:" + dir).digest("hex").slice(0, 32));
      const parent = ownerOf(path.posix.dirname(dir));
      const ph = { id, rel: dir + ".html", title: path.posix.basename(dir), synthetic: true, parentId: parent ? parent.id : null, kind: "page" };
      pageByDir.set(dir, ph); synthetic.push(ph); this.byId.set(id, ph);
      this.report.warnings.push("no page file for folder '" + dir + "', created an empty page");
      return ph;
    };
    for (const p of this.pages.slice()) {
      const dir = path.posix.dirname(p.rel);
      if (dir === ".") { p.parentId = null; continue; }
      const db = dbByDir.get(dir);
      if (db) { p.kind = "row"; p.databaseId = db.id; p.parentId = db.id; db.rowCount++; }
      else { const owner = ownerOf(dir); p.parentId = owner ? owner.id : null; }
    }
    for (const ph of synthetic) { ph.props = []; ph.doc = { type: "doc", content: [{ type: "paragraph" }] }; this.pages.push(ph); }
    // every database is a page of its own (kind "database") that shows its rows, so links to it resolve
    for (const [dir, db] of dbByDir) {
      if (this.byId.has(db.id)) continue;
      const owner = ownerOf(path.posix.dirname(dir) === "." ? "" : path.posix.dirname(dir));
      const pg = { id: db.id, rel: dir + ".html", title: db.name, kind: "database", synthetic: true, parentId: owner ? owner.id : null, props: [], doc: { type: "doc", content: [{ type: "databaseView", attrs: { databaseId: db.id, title: db.name, view: "table", filters: [], sorts: [], groupBy: null } }] } };
      this.pages.push(pg); this.byId.set(db.id, pg);
    }
    for (const ph of synthetic) if (!ph.doc) { ph.props = []; ph.doc = { type: "doc", content: [{ type: "paragraph" }] }; }

    // phase 2: convert
    const used = new Map(); // column -> type counts, to give databases real column types
    for (const p of this.pages) {
      if (p.synthetic) continue;
      const ctx = new Ctx(this, p);
      const header = find(p.article, (x) => tag(x) === "header");
      const bodyEl = find(p.article, (x) => hasClass(x, "page-body"));
      p.kind = p.kind || "page";
      p.props = header ? parseProperties(header, ctx) : [];
      const cover = header && find(header, (x) => hasClass(x, "page-cover-image"));
      if (cover) {
        const a = this.asset(p, attr(cover, "src")); const pos = /center\s+([\d.]+)%/.exec(style(cover));
        p.cover = { src: a.rel, missing: a.missing, posY: pos ? Math.round(Number(pos[1]) * 100) / 100 : 50 };
      }
      const icon = header && find(header, (x) => hasClass(x, "page-header-icon"));
      if (icon) { const e = find(icon, (x) => tag(x) === "img"); p.icon = e ? attr(e, "src") : textOf(icon).trim(); }
      p.doc = { type: "doc", content: ensure(bodyEl ? blocks(kids(bodyEl), ctx) : []) };
      for (const pr of p.props) { const k = p.databaseId + "|" + pr.name; const u = used.get(k) || {}; u[pr.type] = (u[pr.type] || 0) + 1; used.set(k, u); }
    }
    for (const db of this.report.databases) {
      db.columnTypes = {};
      for (const c of db.columns) { const u = used.get(db.id + "|" + c); if (u) db.columnTypes[c] = Object.entries(u).sort((a, b) => b[1] - a[1])[0][0]; }
    }

    this.detectSections();
    this.applyMapping();
    this.write();
    this.report.pages = this.pages.filter((p) => p.kind === "page" || p.kind === "database").length;
    this.report.rows = this.pages.filter((p) => p.kind === "row").length;
    return this.report;
  }

  /**
   * Give top-level toggles titled like a section ("Visuell", "Historie", "Geheim" …) their role right on import – only the `role` attribute is added.
   * With the `headings` option, top-level headings with such a title become sections too (the text below them moves into the section).
   */
  detectSections() {
    const o = this.sectionOpts; if (!o.toggles && !o.headings) return;
    const roles = mergeRoles(this.ws.settings().sectionRoles); const rep = this.report.sections;
    for (const p of this.pages) {
      if (p.kind === "database" || !p.doc) continue; let n = 0;
      const mark = (found, key) => { for (const f of found) { rep.byRole[f.role] = (rep.byRole[f.role] || 0) + 1; } rep[key] += found.length; n += found.length; };
      if (o.toggles) mark(detectSections(p.doc, roles).found, "toggles");
      if (o.headings) mark(convertHeadings(p.doc, roles).found, "headings");
      if (n) rep.pages++;
    }
  }

  /** Type tags -> page type, place-like tags -> Location relation, the rest stays a coloured tag. */
  applyMapping() {
    const typeTags = this.mapping.typeTags; const typeKeys = Object.keys(typeTags);
    const tagColors = this.ws.settings().tagColors || {};
    // pass 1: type and tags
    for (const p of this.pages) {
      p.type = "page"; p.relations = [];
      const tagsProp = p.props.find((x) => x.name === "Tags");
      const edited = p.props.find((x) => x.type === "last_edited_time");
      const created = p.props.find((x) => x.type === "created_time");
      p.updatedAt = edited ? toIso(edited.value) : null; p.createdAt = created ? toIso(created.value) : p.updatedAt;
      let tags = tagsProp ? tagsProp.value.slice() : [];
      for (const t of tags) if (t.color && !tagColors[t.label]) tagColors[t.label] = t.color;
      const typeTag = typeKeys.find((k) => tags.some((t) => t.label === k));
      if (typeTag) { p.type = typeTags[typeTag]; tags = tags.filter((t) => t.label !== typeTag); this.report.mapping.types[typeTag] = (this.report.mapping.types[typeTag] || 0) + 1; }
      p.tags = tags;
      p.props = p.props.filter((x) => x.name !== "Tags" && x.type !== "last_edited_time" && x.type !== "created_time" && !isEmptyValue(x.value));
    }
    // pass 2: a tag that is the exact name of a location or planet page becomes a relation
    if (this.mapping.placeTagsToRelation) {
      const places = new Map();
      for (const p of this.pages) if (p.type === "location" || p.type === "planet") { const k = norm(p.title); if (k && !places.has(k)) places.set(k, p); }
      for (const p of this.pages) {
        const keep = [];
        for (const t of p.tags) {
          const hit = places.get(norm(t.label));
          if (hit && hit.id !== p.id) { p.relations.push({ name: "Location", id: hit.id, title: hit.title }); this.report.mapping.placeTags[t.label] = (this.report.mapping.placeTags[t.label] || 0) + 1; }
          else keep.push(t);
        }
        p.tags = keep;
      }
    }
    for (const p of this.pages) for (const t of p.tags) this.report.mapping.leftoverTags[t.label] = (this.report.mapping.leftoverTags[t.label] || 0) + 1;
    const s = this.ws.settings(); s.tagColors = tagColors; this.ws.saveSettings(s);
  }

  write() {
    const order = new Map();
    for (const p of this.pages) {
      const n = order.get(p.parentId) || 0; order.set(p.parentId, n + 1);
      const rec = { id: p.id, title: p.title, kind: p.kind, parentId: p.parentId || null, databaseId: p.databaseId || null, type: p.type, tags: p.tags, props: p.props, relations: p.relations, icon: p.icon || null, cover: p.cover || null, order: n, createdAt: p.createdAt, updatedAt: p.updatedAt, source: { notionId: p.id, file: p.rel }, doc: p.doc };
      this.ws.savePage(rec, { flush: false });
    }
    this.ws.flushIndex();
    const s = this.ws.settings();
    s.databases = this.report.databases.map((d) => ({ id: d.id, name: d.name, columns: d.columns, columnTypes: d.columnTypes }));
    this.ws.saveSettings(s);
  }
}

function toIso(v) { if (!v) return null; const d = new Date(v); return isNaN(d) ? null : d.toISOString(); }

function readCsvHeader(file) {
  const raw = fs.readFileSync(file, "utf-8").replace(/^﻿/, "");
  const line = raw.split(/\r?\n/)[0] || "";
  const out = []; let cur = ""; let q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur);
  return out.filter((c) => c !== "Name");
}

async function importNotion({ srcDir, workspaceDir, mapping, sections = true, headings = false }) {
  let root = path.resolve(srcDir);
  // an export zip usually unpacks to one folder; step into it
  for (let i = 0; i < 2; i++) {
    const ents = fs.readdirSync(root, { withFileTypes: true });
    if (ents.some((e) => e.isFile() && (e.name.endsWith(".html") || e.name.endsWith(".csv")))) break;
    const dirs = ents.filter((e) => e.isDirectory());
    if (dirs.length === 1) root = path.join(root, dirs[0].name); else break;
  }
  const ws = new Workspace(workspaceDir).init(path.basename(root));
  const imp = new NotionImporter({ srcDir: root, ws, mapping, sections, headings });
  const report = await imp.run();
  return { report, ws, importer: imp };
}

module.exports = { importNotion, NotionImporter, DEFAULT_MAPPING };
