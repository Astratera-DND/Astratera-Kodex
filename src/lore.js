/**
 * Culture lore. Two kinds of lore entries show up on the Lore page:
 *   - marked entries: text the DM marked inside a Culture section ("Mark as Culture Lore…") and gave a title. They are their own entities in lore.json
 *     (the text also stays where it was written) and can be referenced from anywhere (culture reference = a link with a hover preview).
 *   - whole sections: every Culture section of every page, read straight from the pages (id "sec:<pageId>:<n>"), so nothing has to be marked to be found.
 *
 *   lore.json = { version: 1, entries: [{ id, title, text, doc|null, page: pageId|null, quote, link?, h?, createdAt, updatedAt }] }
 *   `link` = the marked blocks on `page` are the source (attribute xlink "lore:<id>"); `h` = hash of the text the entry was last built from.
 *
 * Shared by the store, the UI and the tests. CommonJS.
 */
const { docText } = require("./docText");

const str = (v) => (v == null ? "" : String(v));

function normalizeEntry(raw) {
  const r = raw && typeof raw === "object" ? raw : {}; const now = new Date().toISOString();
  const doc = r.doc && r.doc.type === "doc" && Array.isArray(r.doc.content) && r.doc.content.length ? r.doc : null; // formatted text (lists, images …); `text` is its plain version for search
  const e = { id: str(r.id), title: str(r.title).replace(/\s+/g, " ").trim().slice(0, 120) || "Untitled", text: (doc ? docText(doc) : str(r.text)).replace(/\r/g, "").trim().slice(0, 20000), doc,
    page: r.page ? str(r.page) : null, quote: str(r.quote).slice(0, 300), createdAt: r.createdAt || now, updatedAt: r.updatedAt || now };
  if (r.link) { e.link = true; e.h = str(r.h); } // the text on the page is the source: the entry follows it (src/xlink.js)
  return e;
}

const textOf = (n) => (!n ? "" : n.type === "text" ? n.text || "" : (n.content || []).map(textOf).join(""));

/** The Culture sections of a document (top-level toggles with the role "culture"): [{ n, title, text }] – `text` = the body, blocks separated by a blank line. Empty sections are left out. `doc` = the body with its formatting. */
function cultureSections(doc, role = "culture") {
  const out = []; let n = 0;
  for (const node of (doc && doc.content) || []) {
    if (node.type !== "toggle" || !node.attrs || node.attrs.role !== role) continue;
    const idx = n++; const body = (node.content || []).slice(1);
    const text = docText({ type: "doc", content: body }).trim(); if (!text) continue;
    out.push({ n: idx, title: textOf((node.content || [])[0]).trim() || "Culture", text, doc: { type: "doc", content: body } });
  }
  return out;
}

/** Folk pages, places (any kind of location) and everything else – the groups the Lore page offers. */
const PLACE_TYPES = ["universe", "system", "planet", "region", "city", "district", "venue", "location"];
const categoryOf = (type) => (type === "folk" ? "folk" : PLACE_TYPES.includes(type) ? "place" : "other");
const CATEGORY_LABEL = { folk: "Folks", place: "Worlds & places", other: "Other" };

/** Lines of the marked text as a document (one paragraph per line), for hover previews and the details view. */
const textToDoc = (text) => ({ type: "doc", content: str(text).split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => ({ type: "paragraph", content: [{ type: "text", text: l }] })) });

/** Does an item match a search? Every word has to occur in title, text or the page title (without case and accents). */
const fold = (s) => str(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function matches(item, q) {
  const words = fold(q).split(/\s+/).filter(Boolean); if (!words.length) return true;
  const hay = fold([item.title, item.text, item.pageTitle].join("\n"));
  return words.every((w) => hay.includes(w));
}

module.exports = { normalizeEntry, cultureSections, categoryOf, CATEGORY_LABEL, PLACE_TYPES, textToDoc, matches };
