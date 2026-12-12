/**
 * Astratera Kodex: the document schema, shared by the editor (renderer), the Notion importer tests and
 * the Kurator export. Only schema here (nodes, marks, attributes, HTML parse/render). UI behaviour
 * (node views, keymaps, menus) is added in renderer/editor/ with .extend().
 */
const { Node, Mark, Extension, mergeAttributes } = require("@tiptap/core");
const StarterKit = require("@tiptap/starter-kit").default;
const Link = require("@tiptap/extension-link").default;
const Underline = require("@tiptap/extension-underline").default;
const TaskList = require("@tiptap/extension-task-list").default;
const TaskItem = require("@tiptap/extension-task-item").default;
const Table = require("@tiptap/extension-table").default;
const TableRow = require("@tiptap/extension-table-row").default;
const TableCell = require("@tiptap/extension-table-cell").default;
const TableHeader = require("@tiptap/extension-table-header").default;
const { Plugin, PluginKey } = require("@tiptap/pm/state");
const Code = require("@tiptap/extension-code").default;

/** Notion's colour names. The importer, the colour menu and tag colours all use exactly these. */
const COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];

const attr = (def) => ({ default: def });

/** Text colour and background colour in one mark, like Notion (<mark class="highlight-pink_background">). */
const ColorMark = Mark.create({
  name: "color",
  addAttributes() {
    return {
      color: { default: null, parseHTML: (el) => el.getAttribute("data-color") || null, renderHTML: (a) => (a.color ? { "data-color": a.color } : {}) },
      bg: { default: null, parseHTML: (el) => el.getAttribute("data-bg") || null, renderHTML: (a) => (a.bg ? { "data-bg": a.bg } : {}) },
    };
  },
  parseHTML() { return [{ tag: "span[data-color]" }, { tag: "span[data-bg]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes({ class: "cx-color" }, HTMLAttributes), 0]; },
});

/** Notion allows bold + italic + code at once; the stock Code mark excludes every other mark. */
const CodeMark = Code.extend({ excludes: "" });

/** Toggle block: the first paragraph is the title, everything after it is the hidden content. */
const Toggle = Node.create({
  name: "toggle",
  group: "block",
  content: "paragraph block*",
  defining: true,
  addAttributes() {
    return {
      open: { default: false, parseHTML: (el) => el.getAttribute("data-open") === "true", renderHTML: (a) => ({ "data-open": a.open ? "true" : "false" }) },
      // 0 = plain toggle, 1-3 = toggle heading
      level: { default: 0, parseHTML: (el) => Number(el.getAttribute("data-level") || 0), renderHTML: (a) => (a.level ? { "data-level": a.level } : {}) },
      // section role (appearance, history, secrets …): a toggle with a role is a "section" of the page, see roles.js
      role: { default: null, parseHTML: (el) => el.getAttribute("data-role") || null, renderHTML: (a) => (a.role ? { "data-role": a.role } : {}) },
      // hidden from players: null = the role decides (Secrets is GM-only), true / false = chosen for this section
      // the key a topic / section made in Kurator carries (`k_<id>`): stable, so a later send from Kurator updates this toggle (see src/toggles.js)
      kkey: { default: null, parseHTML: (el) => el.getAttribute("data-kkey") || null, renderHTML: (a) => (a.kkey ? { "data-kkey": a.kkey } : {}) },
      // who speaks in a Dialog section: the id of an NPC page (null = the NPC of the page the section is on)
      who: { default: null, parseHTML: (el) => el.getAttribute("data-who") || null, renderHTML: (a) => (a.who ? { "data-who": a.who } : {}) },
      // a checkbox in front of the title (null = none, false / true = open / done)
      check: { default: null, parseHTML: (el) => (el.getAttribute("data-check") === "on" ? true : el.getAttribute("data-check") === "off" ? false : null), renderHTML: (a) => (a.check === true || a.check === false ? { "data-check": a.check ? "on" : "off" } : {}) },
      hidden: { default: null, parseHTML: (el) => (el.getAttribute("data-hidden") === "true" ? true : el.getAttribute("data-hidden") === "false" ? false : null), renderHTML: (a) => (a.hidden === true || a.hidden === false ? { "data-hidden": String(a.hidden) } : {}) },
    };
  },
  parseHTML() { return [{ tag: 'div[data-type="toggle"]' }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes({ "data-type": "toggle" }, HTMLAttributes), 0]; },
});

const ColumnList = Node.create({
  name: "columnList",
  group: "block",
  content: "column{2,}",
  isolating: true,
  parseHTML() { return [{ tag: 'div[data-type="columnList"]' }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes({ "data-type": "columnList" }, HTMLAttributes), 0]; },
});

const Column = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  defining: true,
  addAttributes() {
    return { width: { default: null, parseHTML: (el) => Number(el.getAttribute("data-width")) || null, renderHTML: (a) => (a.width ? { "data-width": a.width } : {}) } };
  },
  parseHTML() { return [{ tag: 'div[data-type="column"]' }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes({ "data-type": "column" }, HTMLAttributes), 0]; },
});

/** Generic atom block with plain attributes. */
function atomBlock(name, attrs, htmlTag = "div") {
  const attributes = {};
  for (const [k, v] of Object.entries(attrs)) {
    attributes[k] = {
      default: v,
      parseHTML: (el) => { const raw = el.getAttribute("data-" + k.toLowerCase()); if (raw === null) return v; try { return JSON.parse(raw); } catch (e) { return raw; } },
      renderHTML: (a) => (a[k] === null || a[k] === undefined ? {} : { ["data-" + k.toLowerCase()]: typeof a[k] === "string" ? a[k] : JSON.stringify(a[k]) }),
    };
  }
  return Node.create({
    name,
    group: "block",
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes() { return attributes; },
    parseHTML() { return [{ tag: `${htmlTag}[data-type="${name}"]` }]; },
    renderHTML({ HTMLAttributes }) { return [htmlTag, mergeAttributes({ "data-type": name }, HTMLAttributes)]; },
  });
}

const CxImage = atomBlock("image", { src: null, width: null, alt: "", caption: "", missing: null });
const Embed = atomBlock("embed", { url: "", provider: "" });
const Audio = atomBlock("audio", { src: null, name: "", missing: null });
const FileBlock = atomBlock("file", { src: null, name: "", missing: null });
const Bookmark = atomBlock("bookmark", { url: "", title: "", description: "", image: null });
const PageLink = atomBlock("pageLink", { id: "", title: "" });
/** A page shown inside another page (an NPC inside a location …): name / summary / full text, edits go to the real page. `mode` = name | summary | full. */
const PageCard = atomBlock("pageCard", { id: "", title: "", mode: "summary" });
/** A database view placed on a page. filters/sorts come from the Notion metadata; view is table|gallery|list. */
const DatabaseView = atomBlock("databaseView", { databaseId: "", title: "", view: "gallery", filters: [], sorts: [], groupBy: null, opts: {} });
/** A shared (synced) block: lives once in the workspace, pages only hold a reference. */
const SharedBlock = atomBlock("sharedBlock", { id: "" });
/** A creature stat block (2024 layout). `data` is the structured stat block, see src/statblock.js. */
const StatBlock = atomBlock("statBlock", { data: null });
/** A battle encounter: party + creatures with a stat block snapshot each (see src/encounters.js). */
const BattleBlock = atomBlock("battleBlock", { data: null });
/** An encounter collection: the travel encounters picked from the library, in index order (see src/encounters.js). */
const EncounterSet = atomBlock("encounterSet", { data: null });
/** Lists the timeline events that belong to this page (see src/timeline.js). timelineId "" = events of every timeline. */
const TimelineBlock = atomBlock("timelineBlock", { timelineId: "" });
/** One timeline event written in place: the text lives in the event (timelines.json), the block shows and edits it. */
const TimelineEvent = atomBlock("timelineEvent", { eventId: "" });

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      icon: { default: "💡", parseHTML: (el) => el.getAttribute("data-icon") || "💡", renderHTML: (a) => ({ "data-icon": a.icon }) },
      color: { default: "gray", parseHTML: (el) => el.getAttribute("data-color") || "gray", renderHTML: (a) => ({ "data-color": a.color }) },
    };
  },
  parseHTML() { return [{ tag: 'div[data-type="callout"]' }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes({ "data-type": "callout" }, HTMLAttributes), 0]; },
});

/** Inline link to another page. Resolves by id, so renaming a page never breaks it. */
const PageMention = Node.create({
  name: "pageMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    // block + blabel: the link points at one block of that page (its `bid`, see Indent below); blabel is the text of that block when the link was made
    return { id: { default: "" }, label: { default: "" }, block: { default: null }, blabel: { default: "" } };
  },
  parseHTML() { return [{ tag: "a[data-page-id]", priority: 100, getAttrs: (el) => ({ id: el.getAttribute("data-page-id"), label: el.getAttribute("data-label") || el.textContent, block: el.getAttribute("data-block") || null, blabel: el.getAttribute("data-blabel") || "" }) }]; },
  renderHTML({ node, HTMLAttributes }) {
    const { block, blabel, label, id } = node.attrs;
    return ["a", mergeAttributes({ "data-page-id": id, class: "cx-mention", href: "#" }, block ? { "data-block": block, "data-blabel": blabel || "", "data-label": label || "" } : {}), block && blabel ? label + " › " + blabel : label];
  },
  renderText({ node }) { return node.attrs.block && node.attrs.blabel ? node.attrs.label + " › " + node.attrs.blabel : node.attrs.label; },
});

/** Inline chip for a DC check (a workspace-level object, src/dcCheck.js). Resolves by id, so renaming or editing the check changes it everywhere. */
const DcCheck = Node.create({
  name: "dcCheck",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() { return { id: { default: "" } }; },
  parseHTML() { return [{ tag: "span[data-dc-check]", getAttrs: (el) => ({ id: el.getAttribute("data-dc-check") }) }]; },
  renderHTML({ node, HTMLAttributes }) { return ["span", mergeAttributes({ "data-dc-check": node.attrs.id, class: "cx-dcchip" }, HTMLAttributes), "DC check"]; },
  renderText() { return "DC check"; },
});

/**
 * Inline formula element: a number box per variable and the result, calculated live. The formula itself is a preset in the workspace settings
 * (`formulas`, see src/formula.js) – many elements can use the same one. `values` = the numbers typed into this element, `text` = the shown result
 * ("Rest: 12") kept for search and export.
 */
const FormulaCalc = Node.create({
  name: "formula",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() { return { formulaId: { default: "" }, values: { default: {} }, choice: { default: "" }, text: { default: "" } }; },
  parseHTML() { return [{ tag: "span[data-formula]", getAttrs: (el) => { let values = {}; try { values = JSON.parse(el.getAttribute("data-values") || "{}") || {}; } catch (e) { /* none */ } return { formulaId: el.getAttribute("data-formula"), values, choice: el.getAttribute("data-choice") || "", text: el.textContent || "" }; } }]; },
  renderHTML({ node, HTMLAttributes }) { return ["span", mergeAttributes({ "data-formula": node.attrs.formulaId, "data-values": JSON.stringify(node.attrs.values || {}), "data-choice": node.attrs.choice || "", class: "cx-fx" }, HTMLAttributes), node.attrs.text || "formula"]; },
  renderText({ node }) { return node.attrs.text || ""; },
});

/** Inline link to culture lore (a marked entry or a whole Culture section, src/lore.js). Shows its title as a link; hovering shows the full text. Resolves by id. */
const CultureRef = Node.create({
  name: "cultureRef",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() { return { id: { default: "" }, title: { default: "" } }; },
  parseHTML() { return [{ tag: "a[data-culture-ref]", priority: 100, getAttrs: (el) => ({ id: el.getAttribute("data-culture-ref"), title: el.textContent }) }]; },
  renderHTML({ node, HTMLAttributes }) { return ["a", mergeAttributes({ "data-culture-ref": node.attrs.id, class: "cx-cref", href: "#" }, HTMLAttributes), node.attrs.title]; },
  renderText({ node }) { return node.attrs.title; },
});

/** Notion lets any block hold indented children; here that is a plain `indent` level on the block (visual + moves with Tab). */
const INDENT_TYPES = ["paragraph", "heading", "blockquote", "bulletList", "orderedList", "taskList", "codeBlock", "table", "toggle", "callout", "image", "embed", "audio", "file", "bookmark", "pageLink", "pageCard", "databaseView", "sharedBlock", "statBlock", "timelineBlock", "timelineEvent", "columnList"];
const Indent = Extension.create({
  name: "indent",
  addGlobalAttributes() {
    return [{ types: INDENT_TYPES, attributes: {
      indent: { default: 0, parseHTML: (el) => Number(el.getAttribute("data-indent") || 0), renderHTML: (a) => (a.indent ? { "data-indent": a.indent } : {}) },
      // live link to a timeline event / culture lore entry (src/xlink.js): the marked blocks of a section are the source of that entry
      xlink: { default: null, parseHTML: (el) => el.getAttribute("data-xlink") || null, renderHTML: (a) => (a.xlink ? { "data-xlink": a.xlink } : {}) },
      // stable id of a block somebody linked to ("Copy link to block"): only linked blocks have one, it travels with the block when it is moved or turned, and a link finds the block by it, never by position
      // keepOnSplit false: pressing Enter in the middle of a block must not give both halves the same id
      bid: { default: null, keepOnSplit: false, parseHTML: (el) => el.getAttribute("data-bid") || null, renderHTML: (a) => (a.bid ? { "data-bid": a.bid } : {}) },
    } }];
  },
  addProseMirrorPlugins() {
    // a pasted COPY of a linked block must not steal the id (the link would jump to the copy): ids that are now twice in the document are dropped from the pasted part.
    // Moving (drag, cut + paste) keeps the id, because the original is gone by then.
    return [new Plugin({
      key: new PluginKey("cxBlockIds"),
      appendTransaction(trs, oldState, newState) {
        if (!trs.some((t) => t.docChanged && (t.getMeta("paste") || t.getMeta("uiEvent") === "paste"))) return null;
        const seen = new Set(); oldState.doc.descendants((n) => { if (n.attrs && n.attrs.bid) seen.add(n.attrs.bid); });
        if (!seen.size) return null;
        const ranges = []; for (const t of trs) t.mapping.maps.forEach((m) => m.forEach((os, oe, ns, ne) => ranges.push([ns, ne])));
        let tr = null;
        newState.doc.descendants((n, pos) => {
          if (n.attrs && n.attrs.bid && seen.has(n.attrs.bid) && ranges.some(([a, b]) => pos >= a && pos < b)) { tr = tr || newState.tr; tr.setNodeMarkup(pos, undefined, { ...n.attrs, bid: null }); }
        });
        return tr;
      },
    })];
  },
});

/** A bullet / numbered / to-do item can look like a heading (level 1-3, like a toggle heading): the item stays an item. */
const ItemStyle = Extension.create({
  name: "itemStyle",
  addGlobalAttributes() {
    return [{ types: ["listItem", "taskItem"], attributes: {
      level: { default: 0, keepOnSplit: false, parseHTML: (el) => Number(el.getAttribute("data-level") || 0), renderHTML: (a) => (a.level ? { "data-level": a.level } : {}) },
      // list items can be the spot "Push to Kodex" (Kurator) inserts after, so they carry a block id too (see src/pageBlocks.js)
      bid: { default: null, keepOnSplit: false, parseHTML: (el) => el.getAttribute("data-bid") || null, renderHTML: (a) => (a.bid ? { "data-bid": a.bid } : {}) },
    } }];
  },
});

/**
 * Every extension that defines schema. `ui` lets the renderer swap in extended versions
 * (node views, keymaps) without changing the schema.
 */
function schemaExtensions(opts = {}) {
  const { link = {} } = opts;
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, history: opts.history !== false }),
    CodeMark,
    Underline,
    Link.configure({ openOnClick: false, autolink: true, ...link }),
    ColorMark,
    TaskList,
    TaskItem.configure({ nested: true }),
    ItemStyle,
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Toggle,
    ColumnList,
    Column,
    CxImage,
    Embed,
    Audio,
    FileBlock,
    Bookmark,
    PageLink,
    PageCard,
    DatabaseView,
    SharedBlock,
    StatBlock,
    BattleBlock,
    EncounterSet,
    TimelineBlock,
    TimelineEvent,
    Callout,
    PageMention,
    DcCheck,
    FormulaCalc,
    CultureRef,
    Indent,
  ];
}

module.exports = { schemaExtensions, INDENT_TYPES, COLORS, Toggle, ColumnList, Column, ColorMark, CodeMark, PageMention, DcCheck, FormulaCalc, CultureRef, CxImage, Embed, Audio, FileBlock, Bookmark, PageLink, PageCard, DatabaseView, SharedBlock, StatBlock, BattleBlock, EncounterSet, TimelineBlock, TimelineEvent, Callout };
