/** Builds the TipTap editor: shared schema + node views + Notion behaviour + menus + paste/drop handling. */
import { Editor, Extension, wrappingInputRule } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { schemaExtensions } from "../../src/editor/schema.js";
import { Behaviour } from "./behaviour.js";
import { BlockTools } from "./blocks.js";
import { TableTools } from "./tables.js";
import { Suggest, SelectionToolbar, openColorMenu, insertImageFile, insertAudioFile, insertBlock, providerOf } from "./menus.js";
import { withToggle, withColumn, withCallout, withMention, withImage, withAudio, withEmbed, withBookmark, withPageLink, withPageCard, withDatabaseView, withSharedBlock, withStatBlock, withDcCheck, withFormula, withCultureRef, withBattleBlock, withEncounterSet, withTimelineBlock, withTimelineEvent } from "./nodeviews.js";
import { cx, askText } from "../cx.js";
import { openResolveMenu } from "./resolve.js";
import { XLinkExt } from "./xlink.js";
import { tryPasteStatBlock } from "./statPaste.js";
import { parseBlockUrl, pasteBlockLink } from "./blockLinks.js";

const VIEWS = { toggle: withToggle, column: withColumn, callout: withCallout, pageMention: withMention, image: withImage, audio: withAudio, embed: withEmbed, bookmark: withBookmark, pageLink: withPageLink, pageCard: withPageCard, databaseView: withDatabaseView, sharedBlock: withSharedBlock, statBlock: withStatBlock, dcCheck: withDcCheck, formula: withFormula, cultureRef: withCultureRef, battleBlock: withBattleBlock, encounterSet: withEncounterSet, timelineBlock: withTimelineBlock, timelineEvent: withTimelineEvent };

function extensions() {
  return schemaExtensions().map((ext) => (VIEWS[ext.name] ? VIEWS[ext.name](ext) : ext));
}

/** Extra keys and typing shortcuts that are not part of the Behaviour module. */
const Extras = Extension.create({
  name: "cxExtras",
  priority: 950,
  addInputRules() {
    const schema = this.editor.schema;
    // "." at the start of a line makes a bullet, like "-" and "*"
    return [wrappingInputRule({ find: /^\s*(\.)\s$/, type: schema.nodes.bulletList })];
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      key: new PluginKey("cxIndent"),
      props: {
        decorations(state) {
          const decos = [];
          state.doc.descendants((node, pos) => { if (node.attrs && node.attrs.indent > 0) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: "cx-indented", style: `--indent:${node.attrs.indent}` })); });
          return decos.length ? DecorationSet.create(state.doc, decos) : null;
        },
      },
    }), new Plugin({
      key: new PluginKey("cxPaste"),
      props: {
        handlePaste(view, e) {
          const dt = e.clipboardData; if (!dt) return false;
          const files = [...(dt.files || [])];
          if (files.length) {
            e.preventDefault();
            (async () => { for (const f of files) { if (f.type.startsWith("image/")) await insertImageFile(editor, f); else if (f.type.startsWith("audio/")) await insertAudioFile(editor, f); } })();
            return true;
          }
          const text = (dt.getData("text/plain") || "").trim();
          const bl = parseBlockUrl(text); if (bl) { e.preventDefault(); pasteBlockLink(editor, bl); return true; } // a copied block link becomes a link chip
          if (text.length > 60 && tryPasteStatBlock(editor, dt.getData("text/plain"))) { e.preventDefault(); return true; } // a D&D Beyond / book stat block becomes a stat block
          if (/^https?:\/\/\S+$/.test(text)) {
            const prov = providerOf(text);
            const { $from, empty } = view.state.selection;
            if (prov !== "link" && empty && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0) {
              e.preventDefault(); insertBlock(editor, { type: "embed", attrs: { url: text, provider: prov } }); return true;
            }
          }
          return false;
        },
        handleDrop(view, e) {
          const files = [...((e.dataTransfer && e.dataTransfer.files) || [])].filter((f) => f.type.startsWith("image/") || f.type.startsWith("audio/"));
          if (!files.length) return false;
          e.preventDefault();
          const pos = view.posAtCoords({ left: e.clientX, top: e.clientY });
          if (pos) editor.commands.setTextSelection(pos.pos);
          (async () => { for (const f of files) { if (f.type.startsWith("image/")) await insertImageFile(editor, f); else await insertAudioFile(editor, f); } })();
          return true;
        },
      },
    })];
  },
});

/** compact = small embedded editor (ideas, synced blocks): own placeholder, optional key hook (return true to swallow). */
export function createEditor({ element, doc, editable = true, onUpdate, onSearch, placeholder = null, compact = false, blockTools = false, onKeyDown = null, nested = false, ownerId = null, chain = null, todoLink = null }) {
  const editor = new Editor({
    cxNested: nested, // an editor inside a page card: how deep (1 = in a card, 2 = in a card inside a card …); cards only nest up to a limit
    cxTodoLink: todoLink, // to-do rows: a function that links another to-do here (adds "Link a to-do…" to the @ menu)
    cxOwner: ownerId, // the page this editor edits when it is not the open page (the real page of a card)
    cxChain: chain,   // the pages above it (open page, card, card …) – a card never shows a page that contains it
    element,
    editable,
    content: doc && doc.content ? doc : { type: "doc", content: [{ type: "paragraph" }] },
    extensions: [
      ...extensions(),
      Behaviour.configure({ onColorMenu: (ed) => openColorMenu(ed), onSearch, onLink: (ed) => {
        const prev = ed.getAttributes("link").href || "";
        askText("Link", "https://…", prev).then((url) => {
          if (url === null) return ed.commands.focus();
          if (url === "") ed.chain().focus().unsetLink().run(); else ed.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
        });
      } }),
      Extras,
      XLinkExt,
      TableTools,
      ...(compact && !blockTools ? [] : [BlockTools]), // small embedded editors have no drag handle unless asked (synced blocks do)
      Suggest,
      SelectionToolbar,
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === "paragraph" ? (placeholder || "Type '/' for commands, '@' to link a page") : ""), showOnlyCurrent: true }),
    ],
    editorProps: {
      handleKeyDown: onKeyDown ? (view, e) => onKeyDown(e, view) : undefined,
      // right-click on a selection: resolve it (link names / make timeline events). Shift + right-click keeps the browser's own menu.
      handleDOMEvents: { contextmenu: (view, e) => { if (!editable || e.shiftKey || view.state.selection.empty || view.state.selection.node || view.state.selection.$anchorCell) return false; e.preventDefault(); openResolveMenu(editor, e.clientX, e.clientY, { compact }); return true; } },
      attributes: { class: "cx-prose" + (compact ? " cx-compact" : ""), spellcheck: "true", lang: cx.settings.contentLang || navigator.language || "en" } },
    onUpdate: ({ editor: ed }) => onUpdate && onUpdate(ed),
  });
  return editor;
}
