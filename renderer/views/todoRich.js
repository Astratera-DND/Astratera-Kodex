/**
 * Rich to-do items: show an item document without an editor (formatting, lists, toggles, @mentions, several lines)
 * and the conversions between the stored text (⟦pageId⟧ tokens) and a document the mini editor can edit.
 */
import { esc, cx } from "../cx.js";
import * as TD from "../../src/todos.js";

const pageTitle = (id) => { const m = cx.target(id); return m ? m.title || "Untitled" : null; };

const mention = (id, label) => { const t = pageTitle(id); return `<a class="cx-td-link${t ? "" : " is-dead"}" data-page="${esc(id)}" title="Open the page">${esc("@" + (t || label || "page"))}</a>`; };

function marks(html, ms) {
  let h = html;
  for (const m of ms || []) {
    if (m.type === "bold") h = `<b>${h}</b>`; else if (m.type === "italic") h = `<i>${h}</i>`; else if (m.type === "strike") h = `<s>${h}</s>`; else if (m.type === "underline") h = `<u>${h}</u>`;
    else if (m.type === "code") h = `<code>${h}</code>`;
    else if (m.type === "link" && m.attrs && /^(https?:|mailto:)/i.test(m.attrs.href || "")) h = `<a class="cx-td-ext" href="${esc(m.attrs.href)}" target="_blank" rel="noopener">${h}</a>`;
    else if (m.type === "color" && m.attrs) h = `<span class="cx-color"${m.attrs.color ? ` data-color="${esc(m.attrs.color)}"` : ""}${m.attrs.bg ? ` data-bg="${esc(m.attrs.bg)}"` : ""}>${h}</span>`;
  }
  return h;
}
const inline = (n) => (n.content || []).map((c) => {
  if (c.type === "text") return marks(esc(c.text), c.marks);
  if (c.type === "hardBreak") return "<br>";
  if (c.type === "pageMention" && c.attrs) return mention(c.attrs.id, c.attrs.label);
  if (c.content) return inline(c);
  return c.attrs && (c.attrs.label || c.attrs.title) ? esc(c.attrs.label || c.attrs.title) : "";
}).join("");

function block(n) {
  const kids = () => (n.content || []).map(block).join("");
  switch (n.type) {
    case "paragraph": return `<p>${inline(n) || "<br>"}</p>`;
    case "heading": return `<p class="cx-td-h"><b>${inline(n)}</b></p>`;
    case "bulletList": return `<ul>${kids()}</ul>`;
    case "orderedList": return `<ol>${kids()}</ol>`;
    case "listItem": return `<li${n.attrs && n.attrs.level ? ' class="cx-td-big"' : ""}>${kids()}</li>`;
    case "taskList": return `<ul class="cx-td-tl">${kids()}</ul>`;
    case "taskItem": return `<li class="${n.attrs && n.attrs.checked ? "is-on" : ""}${n.attrs && n.attrs.level ? " cx-td-big" : ""}">${kids()}</li>`;
    case "blockquote": return `<blockquote>${kids()}</blockquote>`;
    case "codeBlock": return `<pre>${esc((n.content || []).map((c) => c.text || "").join(""))}</pre>`;
    case "callout": return `<div class="cx-td-callout">${kids()}</div>`;
    case "toggle": { const [first, ...rest] = n.content || []; const box = n.attrs && (n.attrs.check === true ? "☑ " : n.attrs.check === false ? "☐ " : ""); return `<details class="cx-td-toggle"><summary>${box}${first ? (first.type === "paragraph" || first.type === "heading" ? inline(first) : esc(TD.docToText({ type: "doc", content: [first] }))) : ""}</summary>${rest.map(block).join("")}</details>`; }
    default: { const t = TD.docToText({ type: "doc", content: [n] }); return t ? `<p>${esc(t).replace(/\n/g, "<br>")}</p>` : ""; }
  }
}
/** Static HTML of an item document. */
export const docHtml = (doc) => (doc && Array.isArray(doc.content) ? doc.content.map(block).join("") : "");

/** The stored text of an item as plain text with page mentions, one line each. */
export const textLine = (t) => esc(t).replace(/\n/g, "<br>");

/** The document an item is edited as: its `doc`, or its text (⟦id⟧ → mention, newline → line break). */
export function itemDoc(it) {
  if (it && it.doc && Array.isArray(it.doc.content)) return it.doc;
  const lines = String((it && it.text) || "").split("\n");
  const para = (line) => {
    const content = []; let at = 0; const re = /⟦([\w:-]+)⟧/g; let m;
    while ((m = re.exec(line))) { if (m.index > at) content.push({ type: "text", text: line.slice(at, m.index) }); content.push({ type: "pageMention", attrs: { id: m[1], label: pageTitle(m[1]) || "page" } }); at = m.index + m[0].length; }
    if (at < line.length) content.push({ type: "text", text: line.slice(at) });
    return content.length ? { type: "paragraph", content } : { type: "paragraph" };
  };
  return { type: "doc", content: lines.map(para) };
}

/** An item document with one more page mention at its end. */
export function withMention(it, id) {
  const d = JSON.parse(JSON.stringify(itemDoc(it))); const last = d.content[d.content.length - 1];
  const m = { type: "pageMention", attrs: { id, label: pageTitle(id) || "page" } };
  if (last && last.type === "paragraph") { last.content = [...(last.content || []), ...(last.content && last.content.length ? [{ type: "text", text: " " }] : []), m]; } else d.content.push({ type: "paragraph", content: [m] });
  return d;
}

/** A document without its trailing empty lines / line breaks (what Shift+Enter leaves behind). Does not change the original. */
export function trimDoc(doc) {
  const d = JSON.parse(JSON.stringify(doc || { type: "doc", content: [] })); if (!Array.isArray(d.content)) d.content = [];
  for (;;) {
    const l = d.content[d.content.length - 1]; if (!l || l.type !== "paragraph") break;
    const c = l.content || []; const last = c[c.length - 1];
    if (last && last.type === "hardBreak") { c.pop(); l.content = c; continue; }
    if (!c.length && d.content.length > 1) { d.content.pop(); continue; }
    break;
  }
  return d;
}

/** The type that a plain line means (already stored text): a trailing ? is a decision, a trailing : a header. */
export function interpretText(text, cur) {
  let type = cur || "task";
  if (type === "task" || type === "decision") { if (/:$/.test(text) && text.length > 1) { type = "head"; text = text.replace(/:$/, "").trim(); } else type = /\?$/.test(text) ? "decision" : "task"; }
  return { text, type };
}
/** What an edited document means as an item: { text, doc (only when it is more than one plain line, else null), type }. */
export function fromDoc(rawDoc, cur) {
  const d = trimDoc(rawDoc); const doc = TD.normDoc(d);
  if (doc) return { text: TD.docToText(doc), doc, type: cur || "task" };
  const r = interpretText(TD.docToText(d).replace(/\s+/g, " ").trim(), cur);
  return { text: r.text, doc: null, type: r.type };
}
/** Trailing "!" / "!!" / "!!!" at the end of a document = priority steps; returns the document without them. */
export function bang(rawDoc) {
  const d = trimDoc(rawDoc); const p = d.content[d.content.length - 1];
  if (!p || p.type !== "paragraph" || !p.content || !p.content.length) return { doc: d, prio: 0 };
  const last = p.content[p.content.length - 1]; if (last.type !== "text") return { doc: d, prio: 0 };
  const m = /^([\s\S]*?)\s*(!{1,3})$/.exec(last.text); if (!m || (!m[1].trim() && p.content.length === 1)) return { doc: d, prio: 0 };
  if (m[1].trim()) last.text = m[1]; else p.content.pop();
  return { doc: d, prio: m[2].length };
}
