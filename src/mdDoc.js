/**
 * Markdown (the small subset Kurator and the export use) -> ProseMirror document blocks.
 * Paragraphs (blank line), soft line breaks, headings, bullet / numbered lists (nesting by tab or 2+ spaces), block quotes, rules,
 * **bold**, *italic* / _italic_, ~~strike~~, `code`, [text](url), [Name](kodex:<page id>) = a page mention, and a paragraph that is only
 * `[Dialog: Name](kodex-dialog:<key>)` = a `dialogMarker` block (not a schema node: the import swaps it for the page's own Dialog section or drops it).
 * Everything else is plain text. The inverse of `renderDoc(…, "md")` for these blocks. CommonJS like the other shared modules.
 */
const text = (t, marks) => ({ type: "text", text: t, ...(marks && marks.length ? { marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)) } : {}) });

/** Inline Markdown -> nodes. */
function inline(src) {
  const out = []; let i = 0, buf = ""; const flush = () => { if (buf) { out.push(text(buf)); buf = ""; } };
  const wrap = (open, type) => { const j = src.indexOf(open, i + open.length); if (j <= i + open.length) return false; const inner = src.slice(i + open.length, j); if (!inner.trim() || /^\s|\s$/.test(inner)) return false; flush(); for (const n of inline(inner)) out.push(n.type === "text" ? { ...n, marks: [...(n.marks || []), { type }] } : n); i = j + open.length; return true; };
  while (i < src.length) {
    const c = src[i];
    if (c === "\\" && i + 1 < src.length && /[\\`*_[\]~^]/.test(src[i + 1])) { buf += src[i + 1]; i += 2; continue; }
    if (c === "`") { const j = src.indexOf("`", i + 1); if (j > i + 1) { flush(); out.push(text(src.slice(i + 1, j), ["code"])); i = j + 1; continue; } }
    if (c === "*" && src[i + 1] === "*" && wrap("**", "bold")) continue;
    if (c === "~" && src[i + 1] === "~" && wrap("~~", "strike")) continue;
    if (c === "*" && src[i + 1] !== "*" && wrap("*", "italic")) continue;
    if (c === "_" && (i === 0 || /[\s(]/.test(src[i - 1])) && wrap("_", "italic")) continue;
    if (c === "[") {
      const m = /^\[([^\]]*)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m) { flush(); const k = /^kodex:([\w-]+)$/.exec(m[2]); const dc = /^kodex-check:([\w-]+)$/.exec(m[2]); if (k) out.push({ type: "pageMention", attrs: { id: k[1], label: m[1] } }); else if (dc) out.push({ type: "dcCheck", attrs: { id: dc[1] } }); else out.push(text(m[1] || m[2], [{ type: "link", attrs: { href: m[2] } }])); i += m[0].length; continue; }
    }
    buf += c; i++;
  }
  flush(); return out;
}
/** A paragraph's lines joined with hard breaks. */
function paraNodes(lines) { const out = []; lines.forEach((l, k) => { if (k) out.push({ type: "hardBreak" }); out.push(...inline(l)); }); return out; }
const para = (lines) => { const c = paraNodes(lines); return c.length ? { type: "paragraph", content: c } : { type: "paragraph" }; };

/** Markdown -> array of block nodes (never empty: an empty text gives []). */
function mdToBlocks(md) {
  const lines = String(md == null ? "" : md).replace(/\r\n?/g, "\n").split("\n"); const blocks = []; let i = 0;
  const depthOf = (l) => { const m = /^((?:\t| {2})*)/.exec(l); return m[1].replace(/ {2}/g, "\t").length; };
  const itemRe = /^((?:\t| {2})*)([-*•]|\d+[.)])\s+(.*)$/;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) { blocks.push({ type: "heading", attrs: { level: Math.min(3, m[1].length) }, content: inline(m[2]) }); i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { blocks.push({ type: "horizontalRule" }); i++; continue; }
    if (/^```/.test(l)) { const code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; blocks.push({ type: "codeBlock", content: code.length ? [text(code.join("\n"))] : undefined }); continue; }
    if (/^>\s?/.test(l)) { const q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, "")); blocks.push({ type: "blockquote", content: mdToBlocks(q.join("\n")).length ? mdToBlocks(q.join("\n")) : [{ type: "paragraph" }] }); continue; }
    if (itemRe.test(l)) {
      const items = []; while (i < lines.length && (itemRe.test(lines[i]) || (lines[i].trim() && /^\s+\S/.test(lines[i]) && items.length))) { const mm = itemRe.exec(lines[i]); if (mm) items.push({ depth: depthOf(lines[i]), ordered: /\d/.test(mm[2]), text: mm[3] }); else items[items.length - 1].text += "\n" + lines[i].trim(); i++; }
      const build = (from, depth) => { // list of the items at `depth`, children = the deeper ones that follow
        const first = items[from]; const list = { type: first.ordered ? "orderedList" : "bulletList", content: [] }; let k = from;
        while (k < items.length && items[k].depth >= depth) {
          if (items[k].depth > depth) { const sub = build(k, items[k].depth); const li = list.content[list.content.length - 1]; if (li) li.content.push(sub.list); k = sub.next; continue; }
          list.content.push({ type: "listItem", content: [para(items[k].text.split("\n"))] }); k++;
        }
        return { list, next: k };
      };
      let k = 0; while (k < items.length) { const r = build(k, items[k].depth); blocks.push(r.list); k = r.next; }
      continue;
    }
    const p = []; while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|```|\s*([-*_])\2{2,}\s*$)/.test(lines[i]) && !itemRe.test(lines[i])) p.push(lines[i++].replace(/\s{2,}$/, "")); if (!p.length) { p.push(lines[i++]); }
    const dm = p.length === 1 && /^\[Dialog(?::[^\]]*)?\]\(kodex-dialog:([\w-]+)\)\s*$/.exec(p[0]); // where a Dialog section sits (export marker): resolved against the page by the import
    blocks.push(dm ? { type: "dialogMarker", attrs: { key: dm[1] } } : para(p));
  }
  return blocks;
}

module.exports = { mdToBlocks, inline };
