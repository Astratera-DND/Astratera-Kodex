/**
 * App-level shortcuts as data: id -> key spec. A spec is "Ctrl+Shift+K"; several alternatives are separated by "|".
 * `Ctrl` also matches Cmd on macOS. Users can override any of them in codex.json ("shortcuts": { "quickIdea": "Alt+N" });
 * the Settings dialog (views/settings.js) writes that same object. Editor typing shortcuts (Ctrl+B, Ctrl+Shift+7 …) are not part of this table yet.
 */
import { cx } from "./cx.js";

const S = (keys, label, cat, extra = {}) => ({ keys, label, cat, ...extra });
export const CATEGORIES = ["Navigation", "Tabs", "Page", "Text formatting", "Blocks", "Block actions"];
export const SHORTCUTS = {
  // ---- app (handled in app.js)
  searchWide: S("Ctrl+K", "Search (type → everything → this page)", "Navigation"),
  searchPage: S("Ctrl+F", "Search this page", "Navigation"),
  quickOpen: S("Ctrl+P", "Quick open", "Navigation"),
  back: S("Alt+ArrowLeft|Ctrl+[", "Back", "Navigation"),
  forward: S("Alt+ArrowRight|Ctrl+]", "Forward", "Navigation"),
  sidebar: S("Ctrl+\\", "Toggle sidebar", "Navigation"),
  settings: S("Ctrl+,", "Settings (shortcuts, sections)", "Navigation"),
  loadLayout: S("Ctrl+Alt+L", "Load a window layout (desktop app: File › Window layouts)", "Navigation"),
  newTab: S("Ctrl+T", "New tab", "Tabs"),
  closeTab: S("Ctrl+W", "Close tab", "Tabs"),
  nextTab: S("Ctrl+Tab", "Next tab", "Tabs"),
  prevTab: S("Ctrl+Shift+Tab", "Previous tab", "Tabs"),
  subpage: S("Ctrl+Shift+9", "New sub page", "Page"),
  addSection: S("Alt+A", "Add a section to this page", "Page"),
  blockLink: S("Alt+L", "Copy a link to a block (current line preselected)", "Page"),
  npcName: S("Alt+N", "Pick an NPC name (insert at the cursor)", "Page"),
  resolveSelection: S("Alt+R", "Resolve selection (link names / make timeline events)", "Page"),
  quickIdea: S("Alt+I", "Quick idea (press again: this page)", "Page"),
  quickTodo: S("Alt+T", "Quick to-do (press again: link this page)", "Page"),
  pinnedNote: S("Alt+P", "Pinned to-do note (unfold / fold)", "Page"),
  ideasPanel: S("Alt+Shift+I", "Ideas panel of this page", "Page"),
  searchEvents: S("Alt+E", "Search timeline events (press again: everything) – from anywhere", "Navigation"),
  searchConcepts: S("Alt+K", "Search concepts (press again: culture lore) – from anywhere", "Navigation"),
  // ---- text editor (handled in editor/behaviour.js; the built-in key of a rebound action stops working)
  fmtBold: S("Ctrl+B", "Bold", "Text formatting", { ed: true }),
  fmtItalic: S("Ctrl+I", "Italic", "Text formatting", { ed: true }),
  fmtUnderline: S("Ctrl+U", "Underline", "Text formatting", { ed: true }),
  fmtStrike: S("Ctrl+Shift+S", "Strikethrough", "Text formatting", { ed: true }),
  fmtCode: S("Ctrl+E", "Inline code (red)", "Text formatting", { ed: true }),
  fmtLink: S("Ctrl+Shift+L", "Link (with a selection)", "Text formatting", { ed: true }),
  fmtColorMenu: S("Ctrl+H", "Colour menu", "Text formatting", { ed: true }),
  fmtLastColor: S("Ctrl+Shift+H", "Apply the last colour again", "Text formatting", { ed: true }),
  blockText: S("Ctrl+Shift+0", "Turn into plain text", "Blocks", { ed: true }),
  blockH1: S("Ctrl+Shift+1", "Turn into heading 1", "Blocks", { ed: true }),
  blockH2: S("Ctrl+Shift+2", "Turn into heading 2", "Blocks", { ed: true }),
  blockH3: S("Ctrl+Shift+3", "Turn into heading 3", "Blocks", { ed: true }),
  blockTodo: S("Ctrl+Shift+4", "Turn into to-do list", "Blocks", { ed: true }),
  blockBullet: S("Ctrl+Shift+5", "Turn into bulleted list", "Blocks", { ed: true }),
  blockNumbered: S("Ctrl+Shift+6", "Turn into numbered list", "Blocks", { ed: true }),
  blockToggle: S("Ctrl+Shift+7", "Turn into toggle list", "Blocks", { ed: true }),
  blockCode: S("Ctrl+Shift+8", "Turn into code block", "Blocks", { ed: true }),
  blockQuote: S("Ctrl+Shift+B", "Turn into quote", "Blocks", { ed: true }),
  moveUp: S("Ctrl+Shift+ArrowUp", "Move block up", "Block actions", { ed: true }),
  moveDown: S("Ctrl+Shift+ArrowDown", "Move block down", "Block actions", { ed: true }),
  duplicate: S("Ctrl+D", "Duplicate block", "Block actions", { ed: true }),
  toggleOpen: S("Ctrl+Enter", "Open / close the toggle at the cursor", "Block actions", { ed: true }),
  toggleAll: S("Ctrl+Alt+T", "Open / close all toggles", "Block actions", { ed: true }),
};

/** Keys that work inside a tool and are fixed (shown in the shortcut editor for reference, not assignable). */
export const FIXED_KEYS = [
  { group: "To-do lists", rows: [["Enter", "Finish the item and start the next one"], ["Shift+Enter", "New line inside the item"], ["Tab / Shift+Tab", "Indent / outdent"], ["Alt+↑ / Alt+↓", "Raise / lower the priority (Alt+Shift: all the way)"], ["Ctrl+Enter", "Tick the item"], ["Esc", "Stop editing (an empty new item disappears)"], ["Ctrl+drag", "Drop an item on a list or group = also show it there"]] },
  { group: "Quick to-do box", rows: [["Enter", "Where to? Enter again saves"], ["Tab", "Choose the place without saving"], ["Alt+1 … Alt+5", "Save in one of the recent places"], ["Ctrl+Enter", "Save in the suggested place and close"], ["! / !! / !!!", "At the end of the text: priority steps"], ["Esc", "Close"]] },
  { group: "Quick idea box", rows: [["Ctrl+Enter", "Save"], ["Enter", "New line"], ["Alt+E", "Edit an idea you saved earlier"], ["Esc", "Close"]] },
  { group: "Pinned note", rows: [["Enter", "Add the note"], ["Shift+Enter", "New line"], ["Esc", "Fold the panel"]] },
  { group: "Search", rows: [["Ctrl+F (again)", "This page → everything; in the To-do view: this list → all to-dos; on the Timeline page: events ↔ everything"], ["Ctrl+K (again)", "Search wider (on the Timeline page: events ↔ everything)"], ["↑ / ↓ / Enter", "Choose a result / open it"]] },
];

const NAMED = { "\\": "Backslash", "[": "BracketLeft", "]": "BracketRight", "/": "Slash", ",": "Comma", ".": "Period", ";": "Semicolon", "'": "Quote", "-": "Minus", "=": "Equal", " ": "Space", Space: "Space" };
const codeOf = (k) => (/^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : /^[0-9]$/.test(k) ? "Digit" + k : NAMED[k] || k);

/** Key specs of an id, user override first. */
export const specsOf = (id) => String((cx.settings.shortcuts && cx.settings.shortcuts[id]) || (SHORTCUTS[id] || {}).keys || "").split("|").filter(Boolean);

function matchSpec(e, spec) {
  const parts = spec.split("+"); const key = parts.pop(); const mods = new Set(parts.map((p) => p.toLowerCase()));
  const mod = e.ctrlKey || e.metaKey;
  return !!mods.has("ctrl") === mod && !!mods.has("alt") === e.altKey && !!mods.has("shift") === e.shiftKey && e.code === codeOf(key);
}
/** Does this keydown event trigger the shortcut `id`? */
/** While the shortcut editor records a new key combination, no shortcut fires. */
export const recording = { on: false };
export const matches = (e, id) => !recording.on && specsOf(id).some((s) => matchSpec(e, s));
/** Text for tooltips: first spec. */
export const labelOf = (id) => specsOf(id)[0] || "";

// ---------------------------------------------------------------- helpers for the shortcut editor
const REV = Object.fromEntries(Object.entries(NAMED).filter(([k]) => k !== "Space").map(([k, v]) => [v, k]));
/** Fixed keys of the text editor (copy / paste / undo …) – not assignable. */
const RESERVED = new Set(["ctrl+a", "ctrl+c", "ctrl+v", "ctrl+x", "ctrl+z", "ctrl+y", "ctrl+shift+z", "ctrl+shift+v"]);
const MOD_CODES = /^(Control|Shift|Alt|Meta)(Left|Right)$/;
/** "Ctrl+Shift+K" from a keydown event; null while only a modifier is held. Needs Ctrl/Alt (or an F key), so plain typing can never be taken over. */
export function specFromEvent(e) {
  if (MOD_CODES.test(e.code || "") || !e.code) return null;
  let key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit[0-9]$/.test(e.code) ? e.code.slice(5) : e.code === "Space" ? "Space" : REV[e.code] || e.code;
  const mods = []; if (e.ctrlKey || e.metaKey) mods.push("Ctrl"); if (e.altKey) mods.push("Alt"); if (e.shiftKey) mods.push("Shift");
  return { spec: [...mods, key].join("+"), valid: !!(e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(key)) };
}
const norm = (s) => String(s).toLowerCase();
/** Which other shortcut already uses this spec? { id, label } | { reserved: true } | null. */
export function conflictOf(spec, exceptId) {
  if (RESERVED.has(norm(spec))) return { reserved: true };
  for (const id of Object.keys(SHORTCUTS)) if (id !== exceptId && specsOf(id).some((s) => norm(s) === norm(spec))) return { id, label: SHORTCUTS[id].label };
  return null;
}
/** Set (spec) or reset (null) a shortcut in the settings object; the caller saves. */
export function setShortcut(id, spec) {
  const map = { ...(cx.settings.shortcuts || {}) };
  if (!spec || spec === SHORTCUTS[id].keys) delete map[id]; else map[id] = spec;
  if (Object.keys(map).length) cx.settings.shortcuts = map; else delete cx.settings.shortcuts;
}
export const isCustom = (id) => !!(cx.settings.shortcuts && cx.settings.shortcuts[id] && cx.settings.shortcuts[id] !== SHORTCUTS[id].keys);
/** "Ctrl+Shift+K | Alt+X" -> readable text. */
export const prettySpec = (keys) => String(keys).split("|").filter(Boolean).map((s) => s.replace(/Arrow(Left|Right|Up|Down)/, (m, d) => ({ Left: "←", Right: "→", Up: "↑", Down: "↓" })[d]).replace(/\+/g, " + ").replace("Backslash", "\\")).join("  or  ");

const defaultSpecsOf = (id) => String((SHORTCUTS[id] || {}).keys || "").split("|").filter(Boolean);
/** Does this key press run the text-editor action `id`? */
export const edMatches = (e, id) => matches(e, id);
/** A key that was the built-in key of an editor action the user has moved elsewhere: it must do nothing any more (and is not bound to another action now). */
export function isUnbound(e) {
  for (const id of Object.keys(SHORTCUTS)) {
    if (!SHORTCUTS[id].ed || !isCustom(id)) continue;
    if (defaultSpecsOf(id).some((sp) => matchSpec(e, sp)) && !Object.keys(SHORTCUTS).some((o) => specsOf(o).some((sp) => matchSpec(e, sp)))) return true;
  }
  return false;
}
