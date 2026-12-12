# Changelog

Internal per-version notes of Astratera Kodex (newest first). For what the tool does and how to use it, see [README.md](README.md).

## v0.60.0 – Window layouts

- **File › Window layouts** (desktop app): **Save current layout…** stores every open window – size, place, maximised – and its tabs with their back/forward history under a name; **Load layout…** (also **Ctrl+Alt+L**, shortcut id `loadLayout`) opens a searchable list (name *and* the titles of the tabs inside, all words must match, name hits first; arrows + Enter or click). Loading closes the current windows and opens the saved ones. The File menu also lists the first 12 layouts directly. Row buttons **Update** (replace with what is open now), **Rename**, **Delete**; saving under an existing name (any capitals) asks, then keeps the old spelling and place in the list.
- **How it works:** `src/layouts.js` (pure: `cleanTabs/cleanList/save/rename/remove/describe/search`, `encodeBoot/decodeBoot`), `electron/layoutHost.js` (`capture`, `load` – takes its windows and functions as arguments so it is tested with fakes), `electron/main.js` (`workspaceHost.layouts`, File menu, `openWindow({boot})`), routes `GET /api/layouts`, `POST /api/layouts/save|rename|delete|load` (`load` answers 202 first, the asking window is closed ~60 ms later), `renderer/views/layouts.js` (`saveLayout`, `loadLayout`), `window.codexApp.tabState()`. Layouts live in the Electron `config.json` under `layouts[<workspace folder>]` (positions are per computer; not synced, not in the online package).
- **Loading order:** the new windows are opened first (each gets a free window id and its tabs in the address as `&boot=<base64url JSON>`, read once by `renderer/app.js` and stored as that window's tab list, then removed from the address), the old ones are closed afterwards – the app never has zero windows, and no closing window can overwrite a new window's tabs. A saved position that is on a monitor that is gone is moved onto a connected one (`restoreBounds`). Cursor and scroll position of each page come back through the existing per-page memory.
- Not part of a layout (on purpose, for now): the sidebar fold state, an open side panel (peek / ideas), read mode, zoom.
- Tests: `layouts.test.js`, `layoutHost.test.js`, `layouts.e2e.js` (boot tabs, save, replace, searchable list, Update / Rename / Delete, plain browser). **Electron itself is untested** (window closing/opening order, real bounds, multi-monitor).

## v0.59.1 – No freeze after standby (performance pass)

- **Why the window froze for a second after the laptop slept:** coming back, the window gets focus and the network reports `online` at the same moment. Every part of the app then refreshed at once (pages, to-dos, name clashes, sidebar, a full sync scan of the workspace files), and the server part runs in the same process as the window in Electron, so any synchronous work there blocks clicks. The exact standby trigger could not be reproduced in a headless test; the causes below were found and measured on a synthetic workspace of ~490 pages.
- **Waking up is gentle now:** refreshing on focus waits 700 ms and runs one step after the other when the browser is idle (`pollData` in `renderer/app.js`); the `online` sync check waits 6 s, and is skipped while the window is hidden (`renderer/views/sync.js`); the sidebar and views redraw at most once per 250 ms after data changes (`redrawSoon`).
- **Sync scan no longer blocks:** `Sync.scanLocalAsync()` hands the thread back between files and re-uses hashes of files whose size and modification time did not change (`scanLocal()` stays for tests and the CLI).
- **Name-clash engine 3–7× faster, same answers** (`src/nameClash.js`): typed lookup tables instead of function calls in the distance loop, early exit when a pair cannot reach the threshold, cheaper anchor checks. `scanAsync()` works in time slices; `prepare()` builds the lookups once for `similarTo`. The Home report, the Names page and the title hint use them and are cached per data revision (`cx._pagesRev`, `cx.nameClashVersion()`); Home shows "Checking names…" while it works.
- **Sidebar tree:** children and sub-places come from an index built once per revision instead of filtering all pages for every node.
- **Server:** whole-workspace scans (page checkboxes, DC usage, lore sections) are remembered until a page is saved or deleted; `index.json` is written 600 ms after the last save (and on exit) instead of after every save, which was most of the cost of a save.
- **To-do page:** the checkbox-list of pages is redrawn only when it actually changed (it is asked for every 4 s).
- Tests: `perf.test.js` (fast engine = v0.59.0 reference engine in `test/fixtures/nameClash.reference.js` on 40,000 random pairs, scan = scanAsync, prepared lookups, speed bound, memo invalidation, delayed index write, async sync scan = sync scan).

## v0.59.0 – "All fine", clashes in the same place first, Push to Kodex

- **Name clashes:** **Mark all as fine (N)** on the Home report (asks first, one Undo toast, `cx.ignoreNameClashes(pairs,{undoable})`), **All of these are fine** per group, **All fine** next to the hint at the top of a page (hint hides at once). Clashes are **weighted by place**: `locator(pages)` in `src/nameClash.js` finds how close two pages are (`place` > `area` > `region` > `planet` > `far`, via `placeParent`; non-place pages use their first Location), `NEAR_BONUS` raises `priority`, groups sort by it (`sort: "near"`, default; the *Same place first* chip on Home switches to pure sound, remembered in `localStorage cx.clash.sort`). Each pair shows a chip *same place: Rust Gate*.
- **Push to Kodex (Kurator v148):** `GET /astratera/v1/page/<id>/outline` and `POST …/insert` (spec: handover/kodex-open-api-for-kurator.md §5), `features: ["page-outline","page-insert"]` in ping and the endpoint file.
  - `src/pageBlocks.js` (pure): `outline` (blocks with persistent `bid`s, dedupes copies left by a split), `planInsert` (after block / list item / section / start / end → `ops`, 409 `Anchor` error when the block is gone, nothing changed), `applyOps` (the same ops on JSON). List items can now carry a `bid` (`ItemStyle` in `src/editor/schema.js`); `bid` is no longer copied when a block is split (`keepOnSplit: false`).
  - `src/server.js`: handlers `pageOutline` / `pageInsert` (markdown through `mdToBlocks`, `requestId` retry guard 10 min, `updatedAt`), an event ring buffer (`pushEvent`, `GET /api/live/events?since=N` → `{seq, events}`) with `bids` and `insert` events.
  - `renderer/editor/liveInsert.js`: `startLiveEvents(viewsOfPage)` polls once a second (also in a background window) and replays an `insert` on every open editor of that page as **one** history step (`closeHistory`), so unsaved typing is kept and Ctrl+Z removes it; `applyBids` gives server-assigned ids to the matching blocks (path + type + start of text). Both skip what the editor already has (a page opened after an insert does not get it twice). Small toast *Kurator added text to this page*.
  - Known edge: if the person types in a page and the editor saves before the first poll sees the insert, the file briefly lacks the insert; the replay then puts it back and the next save writes both.
- Tests: `pageBlocks.test.js` (outline, ids, every insert shape, 409), `pushTo.e2e.js` (HTTP: outline, insert, retry guard, 400/401/404/409; browser: open page, unsaved typing kept, Ctrl+Z / redo, list cut, opened after insert), `nameClashWeight.e2e.js`, `nameClash.test.js` (weighting).

## v0.58.0 – Names that are easy to mix up

- **New engine `src/nameClash.js`** (pure, offline, shared by UI/tests): `compare(a,b)` → `{score, tier: same|close|similar, reason}`. Titles (`TITLES`) and place words (`GENERIC`) are set aside, plural/possessive *s* is dropped (not in Marcus/Thomas), the rest gets an English sound skeleton (`phonEn`: th/ph/ch/sh/ck, soft c, silent final e, doubled letters, vowel runs) and a softer German one (`phonDe`, ×0.92: w=v, v=f, z=ts, sch, ei/ie, final devoicing, umlauts). A weighted Damerau edit distance treats vowel↔vowel (0.35) and easily confused consonants (`fvT`, `szS`, `bp`, `dt`, `gk`, `mn`, …, 0.5) as cheap substitutions. ≥0.84 = *close*, ≥0.72 = *similar* (needs the same start sound or the same ending); same rank adds 0.05; two-word names that only share a first name are *similar* ("shares the name Mara"); a single word contained in a longer name is *close*; two different kinds of place that share a word (Iron Hold / Iron Gate) are only *similar*. `scan(pages,{ignore,min})`, `clusters(pairs)` (Dagon/Dagan/Degan = one group), `similarTo(name,pages,{selfId,ignore,extra})`; pages compared: `CLASH_TYPES` = npc, monster, folk, faction, ship and every place type; a place never clashes with its own ancestors (`placeParent`); deleted pages and Untitled are skipped. 1,500 pages scan in ~4 s.
- **Home › Name clashes** (`renderer/views/nameClash.js`): groups worst first, reason per pair, **This is fine** (stored as `settings.nameClashIgnore` = sorted `idA|idB` keys; saved through the patch-based settings call so other windows cannot overwrite it), *Marked as fine (n)* › *Warn again*, *Include weaker matches*, *Show all*. Links: click opens, Ctrl+click new tab, Shift+click peek. Drawn after Home has painted; cached per `cx.nameClashVersion()`.
- **Hint at the top of a page** while typing the title of a compared type (`mountClashHint` in `PageView`; also after changing the type): sticky banner above the cover, debounced 350 ms, stays until **✕** (the ids in it are remembered for that page view, a new match brings it back), click = side peek, **This is fine** per name, all-clear (“No other name is close …”) that fades after 6 s.
- **NPC names page and picker:** ⚠ on free names that are close to a page or another free name (worked out in batches of 30, memoised), live hint under the add box (also between the typed names themselves), suggestions that are close are dropped (“n left out”) and weaker ones get a ⚠, the Alt+N picker shows ⚠ on list items and a warning under *Add “…”*, and 🎲 / Alt+D skips close names. Nothing blocks adding.
- Tests: `nameClash.test.js` (your examples + 10 “far apart” cases + scan/clusters/ignore/typing/speed), `nameClash.e2e.js` (Home report, hint, sticky, dismiss, fine), `nameClashNames.e2e.js` (names page, suggestions, picker, 🎲).

## v0.57.1 – Timeline tabs are independent, "Close all windows" remembers every window

- **Two Timeline tabs no longer follow each other.** The selected timeline was one setting for the whole window; now a tab writes its timeline into its own location (`timeline:<id>`, so the tab title reads *Timeline · Name*) and shows it again when you come back. (`onSelect` of `renderTimelineView`; a new tab on *Timeline* still starts at the one you used last.)
- **Closing all windows (taskbar right-click › Close all windows) brings every window back.** The windows close one after the other and each close rewrote the remembered list, so only the last one survived. A closed window now updates the list 1.5 s later and not at all when the app quits meanwhile (`saveSessionLater` in `electron/windowState.js`); closing a single window on purpose still removes it from the next start (if you quit within 1.5 s of that, it may come back once). Not run in the sandbox (no Electron): the timing logic is unit-tested, the real window close needs a check on Windows.
- Tests: `timelineTabs.e2e.js`, `windowState.test.js`.

## v0.57.0 – Delete one copy or all copies of an event, Alt+E, search on the Timeline page

- **Events have copies, and Delete only removes the one you are on.** An event is shown on its timeline, as `timelineEvent` blocks on pages and in the *Events of this page* list of linked pages. Deleting it from the timeline (editor dialog, right-click menu) used to remove all of that without saying so. Now: when pages show it, Kodex asks *Remove from the timeline* (the pages keep the event with its text; it becomes a **detached** event – `detached[]` in `timelines.json`, each with `off {name, when}` = where it was – shown on pages as *Off the timeline*, editable there, with *Put back on the timeline* in the block menu / the dialog) or *Delete all copies* (gone everywhere; blocks leave a small “no longer exists” note, as before). An event nobody else shows is deleted after a plain confirm. Detached events never appear on a timeline, in the Today panel, playhead, `after` links or the Kurator checkpoints; their text still counts for page search and the Kurator page text. Detached events that no page shows any more are dropped at the next start.
  - In an event block's dialog (opened from a page) **Delete** reads *Remove from this page* (removes the block only) and **Delete all copies** sits next to it; the same from a row of *Events of this page* (*Remove from this page* = the page's link). The block menu's *Delete the event…* is now *Delete all copies…*.
  - `Workspace.removeEvent(id, {mode: "timeline"|"all"})`, `restoreEvent`, `copiesOf`; routes `POST /api/events/:id/remove`, `POST /api/events/restore`, `GET /api/events/:id/copies` (`DELETE /api/events/:id` still deletes completely). Undo restores the playhead and `after` links too.
- **Ctrl+Z for deletions:** `cx.pushUndo / runUndo` – an event removed from the timeline (or a detached one, or *Put back*) is undone with Ctrl+Z as well as the toast button. In a text field the editor's own undo comes first: Ctrl+Z only undoes the deletion when nothing was typed since and it happened within 20 seconds; elsewhere (the timeline page) it works for 15 minutes.
- An event block whose event was missing could not come back to life when the event returned (Undo): the block now keeps its structure and redraws.
- **Alt+E** (shortcut `searchEvents`, editable in Settings) opens the search on *Timeline events* from anywhere; again = Everything. It does nothing inside the quick idea box (there Alt+E edits an idea).
- **Timeline page:** Ctrl+K *and* Ctrl+F start at *Timeline events* (the chip row starts with it); pressing the same key again toggles Everything ↔ events (`ctx.timeline` in `openSearch`).
- Tests: `eventCopies.test.js`, `eventDelete.e2e.js`, `searchEventsKey.e2e.js`.

## v0.56.0 – Ctrl+K finds the pages of the sidebar

- **Ctrl+K navigates:** the search (in *Everything* and the page-type scope) also lists the places of the sidebar when what you type matches their name or a related word – Home, Atlas, Timeline, Culture lore, Concepts, To-do, Ideas, NPC names, Synced blocks, DC checks, Battle, Traveling · Library, Collections, Trash and **Settings** (badge *Go to*, listed after the type overviews and before the pages; `NAV` / `navHits` in `renderer/views/search.js`). Enter opens it (Ctrl+Enter new tab, like any result); Settings opens the dialog. Concepts is not listed twice when the type row already offers it. Related words: *map* → Atlas, *events* / *history* → Timeline, *todo* → To-do, *traveling* → Traveling · Library, *shortcuts* → Settings …
- Not changed: there is still no key of its own for the *Timeline events* scope (a chip in the search; not part of the Ctrl+K ring or Alt+K).
- Test: `test/searchNav.e2e.js`.

## v0.55.2 – Kurator open reuses a tab, Timeline page remembers its state

- **Kurator's "open this page"** (live `POST /astratera/v1/open` and `astratera-lore://open/…?tab=new`) no longer opens a page a second time: when a tab of the receiving window already shows that page it is switched to, otherwise a new tab is made as before (`openLink` in renderer/app.js). Opening pages inside Kodex (Ctrl+click, "Open in new tab", …) is unchanged and may open the same page as often as wanted. Limit: only the tabs of the window that receives the request are looked at (a page open in another window still gets a tab here).
- **The Timeline page remembers its last state:** selected timeline, Lanes / List, zoom per timeline (also the days zoom), pinned year and scroll position are kept in localStorage (`cx.tl.sel|mode|zoom|pin|scroll`), so a new window (Ctrl+Shift+N) or a restart no longer starts with the defaults. (Titles/With text, Today panel, history entries, rows, side-panel view and day mode were already remembered.)
- Docs: `handover/kodex-open-api-for-kurator.md`. Test: `test/viewMemory.e2e.js`.

## v0.55.1 – Fixes: toggle checkbox only on request, bullets next to to-dos

- **A toggle no longer always shows a checkbox.** The box is only there when it was asked for (Ctrl+Shift+4 on the toggle, or typing `[] ` at the start of the title). Cause: `.cx-toggle-check { display: flex }` beat the `hidden` attribute; now `.cx-toggle-check[hidden] { display: none }`.
- **Bullets next to / inside to-dos stay visible.** The to-do list rules were written for every `li` below a to-do list, so a bullet item nested in a to-do item became `display: flex` and lost its marker (it came back when the to-do was removed). The rules (page editor and the to-do panel preview) now only apply to the to-do items themselves (`ul[data-type="taskList"] > li`, `ul.cx-td-tl > li`).
- Tests: `test/blockCombos.e2e.js` (plain toggle has no box, nested bullet in a to-do keeps its marker).

## v0.55.0 – Dialog on places: markers, speakers, keys (Kurator handover)

- **Package** gets `features: ["dialog-markers"]` (schema stays 2). On **location and encounter** pages every Dialog section – wherever it sits (page level, inside a section, inside a toggle topic, columns / callouts / quotes) – is replaced in the rendered text by one marker paragraph `[Dialog: <speaker>](kodex-dialog:<key>)` (plain text: `Dialog: <speaker>`; no speaker: `Dialog`). The lines are NOT repeated in the parent's `body` / `sections[]` / `toggles[]` / `description`; they live only in the topic `topic:d_…` target (`markdown`), which has `dialog: true`, `assignee` (`{id, name, kuratorId}` or `null`) and `placedIn` (`description` for the page text, `beat:<role>` / `note:<role>` / `summary` for a section, `beat:t_<slug>` for a toggle topic). Parent hashes are over text with markers and without dialog bodies; a dialog's own hash is its lines.
- **Every Dialog section on a place has a key** (`kkey`, `d_…`), with or without a speaker: new ones get it when added (Alt+A), older ones are given one once on the first export (`Workspace.ensureDialogKeys`, nothing visible changes). A Dialog section with nothing in it but empty lines is not exported (no topic, no marker).
- **Speakers are entities:** every NPC that is the assignee of an exported dialog is in `entities[]` with `role: "speaker"` (`id` = assignee id, same fields as any NPC, `presentIn: []`, so not "present here"), also when types / residents / scope would not include it; closes over speakers of speakers.
- NPC pages are unchanged (only Dialog sections with a speaker, as topics, no markers).
- **Import:** `mdToBlocks` reads a marker paragraph as a `dialogMarker` block; `placeDialogs` (kuratorImport.js) puts the page's own Dialog section back where the marker sits when a section / toggle text is taken, keeps Dialog sections without a marker at the end (a deleted marker never deletes anything), and drops markers when text is added ("both" / note / new section). `TG.scanDialogs`, `TG.toggleTopics(doc, kind, {pageId})`.
- Handover answers for Kurator: `handover/kodex-dialog-markers-for-kurator.md`. Tests: `test/dialogMarkers.test.js`.

## v0.54.0 – Blocks combine (heading look, checkbox, lists, toggles)

- **Schema:** `toggle.check` (null | false | true, `data-check` on|off), new `ItemStyle` extension: `level` (0–3, `data-level`, `keepOnSplit: false`) on `listItem` and `taskItem`. Old documents are untouched (defaults).
- **`setBlockType` (renderer/editor/behaviour.js)** works on the *title line* of a container (`titleCtx` / `titleCtxs`, selection aware): 1/2/3 set `level` on toggle / list item / to-do (plain lines still become headings); 0 clears a level first, then behaves as before; 4 on a toggle sets/clears `check`, elsewhere `toggleTaskList` + `carryLevel`; 5/6 `toggleBulletList/OrderedList` + `carryLevel` (list off → heading again); 7 carries level / to-do state into the toggle (`toggleBlock`) and out of it (`unwrapToggle(editor, true)`); 5/6/8 on a toggle title do nothing and toast (they used to tear the toggle apart; 1/2/4 used to unwrap it).
- **UI:** `.cx-toggle-check` button in the toggle node view (click ticks, only when editable), `[] ` input rule in toggle titles, decoration plugin `cxItemLevel` (sets `data-level` on list / to-do items live), CSS for the heading look of items and the title box.
- **Elsewhere:** `TD.pageTasks/setPageTask` count toggles with a box ("Checkboxes in pages"); `TD.docToText` and to-do item rendering show `☑/☐` for toggles; export writes `☑ Title` (toggle) and `- ## text` (item with a level).
- Tests: `test/blockCombos.e2e.js` (new), additions in `todos.test.js` and `export.test.js`.

## v0.53.1 – Checkboxes in to-do items

- Checkboxes typed inside a to-do (`[ ]`) were drawn as a ☐/☑ glyph on its own line above the text once the field was left (the list item's paragraph kept the browser's 16 px margin and the glyph was inline). `.cx-td-rich ul.cx-td-tl li` is now a two-column grid: a 15 px box (ticked = filled with ✓, text struck through and dimmed) next to the text, nested lists in column 2, `li > p { margin: 0 }`. Same in the pinned note. Test in `test/todo.e2e.js` (box size and text beside it).

## v0.53.0 – Formulas with a dropdown

- **Selector formulas:** a preset may carry `select: { label, options: [{ id, name, expr }] }` (max 24 choices, ids kept, missing/duplicate ids become `o<k>`); then `expr` of the preset is unused and the element holds `choice` (node attr + `data-choice`). Variables are shared across choices. Engine (`src/formula.js`): `normalizePreset` returns `select`, new `activeOption / exprOf / allExprs`, `runPreset(preset, values, choice)` (unknown choice → first).
- **Editor:** checkbox "A dropdown in the text picks the formula", label, per-choice name + formula (own autocomplete + status), + Add choice / ✕; Save needs every choice named (unique) and valid; quick-add chips cover all choices. Unticking brings the first choice's formula back as the single formula.
- **Element:** `<select>` (+ small label) before the number boxes; change commits `{choice, text}`; text for search/export reads `Name (Choice): result`. Picking another formula keeps the choice if it exists, else the first. Picker lists the choice names.
- Tests: selector block in `test/formula.test.js`, dropdown scenario in `test/formula.e2e.js`.

## v0.52.0 – Formulas, table menu with a selection

- **Formulas:** new inline element (`/formula`). Presets live in the workspace setting `formulas` (`[{id, name, expr, vars:[{name, def}]}]`, `cx.formulas()/saveFormula/deleteFormula`, event `formulas`); the element (`formula` node: `formulaId`, `values`, `text`) shows a number box per variable and the result, live. Many elements share a preset; editing the preset updates them all. Editor dialog (`renderer/views/formulaDialog.js`): name, formula with autocomplete (`attachFormulaInput`, `FX.suggest`: functions, variables, clauses), variable editor with defaults, quick-add buttons for unknown names, live result with the defaults. Element menu (click the name / right-click): edit, use another formula, copy result, remove. ↑/↓ change a number; works in read mode; comma or dot as decimal sign in the boxes.
- **Engine `src/formula.js`** (safe parser, no eval): `+ - * / ÷ × ^ %`, comparison, implicit multiplication (`3 (x - 4)`, `2 RF`), functions `max min clamp round floor ceil trunc abs sign sqrt pow log avg sum if` (+ German aliases), clauses after a comma (`maximal / minimal / gerundet / aufgerundet / abgerundet`), friendly errors. `docText` / export write the shown text (`Name: 12`).
- **Tables:** the right-click menu with insert / delete row and column is now also in the menu you get when text is selected inside a cell (before, a selection opened only the Resolve menu).
- Tests: `formula.test.js`, `formula.e2e.js` (new, in run.js), `tablesConcepts.e2e.js`.

## v0.51.0 – Sections inside toggles, Dialog asks who speaks

- **Section inside a toggle:** with the cursor in the body of a plain toggle (not its title line, not a real section) Alt+A now puts the section **into that toggle** – cut at the cursor, an empty line is replaced, nested toggles use the innermost one. In a toggle's title line or inside a real section it works as before (after it). `cursorPlan` got a base depth.
- **Dialog on an empty line:** Alt+A › Dialog on an empty line opens the NPC picker at once; the NPC becomes the speaker (`who` + `kkey` set), Esc adds the section without a speaker. `insertSection(..., { attrs })`.
- Tests: `sectionInToggle.e2e.js` (new, in run.js).

## v0.50.0 – Table rows & columns, concept handles back, own colours

- **Tables:** hover a table → **+** at the right edge adds a column, **+** below adds a row, **⋯** (top right corner) opens the table menu; **right-click** in a cell does the same. Menu: insert row above / below, insert column left / right, toggle header row / column, merge / split cells (select several cells by dragging), delete row / column / table. New `renderer/editor/tables.js` (`TableTools`, overlay buttons on `document.body`, commands from TipTap's table extension).
- **Concepts:** the small **+** and drag grip next to a line are back in the concept viewer (while editing) – `mountMiniEditor({ blockTools: true })`.
- **Own colours for player-related and rumor events:** Timeline settings → *Event colours* (valid for all timelines). Workspace setting `kindColors {player, rumor}`, default `#d9a21b` / **`#cc18ac`**; `TL.kindColors()` validates, `applyKindColors()` sets `--k-player` / `--k-rumor` at start and on save. Reset button.
- Tests: `tablesConcepts.e2e.js` (new, in run.js), `timelineView.e2e.js`, `timeline.test.js`.

## v0.49.0 – Colours, Rows menu, a better Today panel, pick-an-event, drag order

- **Colours:** player-related = the former rumor orange (`--k-player #d9a21b`), rumors = purple (`--k-rumor #9b6bd6`, changed to `#cc18ac` in v0.50.0). The player bands on the sides of cards and panel items are 9 px wide (were 5).
- **Rows (hide / fold):** header button **Rows** – an eye and an arrow per track and subtrack (+ Show all / Collapse all / Expand all). *Hidden* rows disappear from the lanes, the list **and the Today panel**; *folded* rows shrink to a thin lane with small markers (`.is-mini`, hover = tooltip). Also the ▾ at a lane / row name and a right-click on a name. Remembered per timeline (`cx.tl.rows` = `{hide:[…], fold:[…]}`, keys `track` / `track/sub`). The calendar still uses every event, hidden or not.
- **Today panel:** now by **days** (`TL.playState(tl, events)` → `now | past | ahead` + `age`; without days by order). *Now* = running at the playhead (player, rumor, then the rest), *Earlier* = newest first by when it ended, **fading with age** (`--f`), ongoing ones bright with a colour bar. This fixes milestones that come later in the order but already ended being missing / in the wrong place. **By time | By track** (collapsible track groups, 5 each + more), filter chips (*Now only · Players · Rumors · Unused · Newest per track*) and a text filter – remembered (`cx.tl.side`).
- **Position without a giant menu:** the Position select is short now (Keep / Where you clicked / At the start / At the end / Linked: …). **Pick on the timeline** hides the window, shows a bar, you click the event, then choose *Starts when it ends* or *Starts when it starts*; **Choose from a list…** is a searchable list by track sorted by time. *Until* works the same way (`Pick…`, ✕). New link mode `event.afterAt: "end" | "start" | null` (`TL.withDays` anchors on the end / the start; “starts with” joins the column of the event). **Fix:** a link and an own start day no longer fight – picking a link clears the start day (and a derived end), typing a start day removes the link.
- **Tracks dialog:** drag the ⠿ grip to order tracks (their subtracks go with them) and subtracks within their track (pointer based, drop line); the ▲▼ buttons are gone.
- Tests: `timelineView.e2e.js` (new, in run.js), `timeline.test.js`, `timeline.e2e.js` / `timeDays.e2e.js` / `subtracks.e2e.js` follow the new menus.

## v0.48.0 – Playhead on days, dragging in Days view, plus-click, player tracks

- **Playhead snaps to days (Days view):** dropping the playhead picks a whole **day** (or the edge of a timed milestone when it is within a few pixels), not just a milestone start. It is stored as `timeline.currentDay` next to `current` (= the milestone running on that day, `TL.eventAtDay`; ties → the one that started last, a long running one beats an ended small one). `TL.playDay(tl, events)` only trusts the day while it still lies in that milestone (moving it falls back to its start); `TL.infoAtDay` feeds the handle, header and Today panel (*Day 14 · 14 days since the beginning*). Setting the playhead on a milestone (Order view, menu, Today button) clears the day; deleting the milestone too (`store.saveTimeline` / `deleteEvent`).
- **Dragging in edit mode works in Days view again:** move a card = new start day with the same length (`day`, `len`, `dayEnd:null`, link `after` removed); the left edge changes the start (end stays), the right edge the length (a milestone whose start is only implied keeps its link). Whole days; snaps to the edges of other timed milestones. Lane / row drags as before; ranges still cannot be dragged in Days view. Fit now uses the width of the lanes (the side panel used to be counted).
- **Ctrl + click on a lane:** the cursor turns into a **plus** while Ctrl (⌘) is held; a click creates an event in that track and subtrack row and opens the editor – history: at the clicked year; Order view: in the clicked column (Position “Where you clicked”); Days view: at the clicked day (start day filled in, placed in the milestone running then or after the latest one). Not on cards / ranges / history lanes.
- **Player tracks:** `track.type = "player"` (Tracks… › *👥 Player track*; a 👥 shows in the lane label). New events in such a track are player related (`store.addEvent` when no `kinds` given; the editor switches the Type chips when the Track changes until you picked a type yourself).
- Tests: `timelinePlus.e2e.js` (new, in run.js), `timeline.test.js`.

## v0.47.0 – Position links + to-scale days

- **Fix – the Position menu forgot “After: …”:** it only picked a rank (a new column shared by *all* tracks – hence the gap in the other tracks) and was never stored, so editing an event showed “Keep position” again. Now the choice is a **stored link** (`event.after` = id of the event it follows, milestones only): the event **starts when that event ends** (`TL.withDays`: link → the followed event's end, else its start). The menu re-opens on *After: X – linked*; *Keep the place, remove the link* and *Start / End of the timeline* drop it; saving untouched keeps it. Deleting the followed event clears the link (`store._cleanAfter`).
- **No more gaps:** “After X” on another track **joins the column right after X** (`TL.atJoin`) instead of opening a new column for every track. Only an event of the *same* track already sitting there gets a column of its own (a half step between). So Track 2 event 1 after Track 1 event 1 sits in the same column as Track 1 event 2.
- **Days view (new default when days exist):** header toggle **Order | Days**. Days draws the milestones **to scale like the history mode** – left edge = start day, width = length (min. card width) – on an axis “Day 0 / 5 / 10 …”. Untimed milestones are *estimated* between the known days (`TL.dayLayout`, dashed card, “≈” in the tooltip). Playhead, sample, zoom (Ctrl+wheel / −/+ / Fit) work in days; the playhead snaps to the nearest event start. Order is the old equal-step view. In Days view horizontal drag / stretch in edit mode is off (lane / row drags still work).
- Tests: `timeline.test.js` (links, chains, dayLayout, atJoin, store), `timeDays.e2e.js` (the Position scenario, widths ∝ days, Order/Days).

## v0.46.1 – a length alone is enough

- **Fix:** a milestone that only had a *length* (e.g. "Lasts 14 days") had no place on the calendar, so the playhead kept saying day 0. Now it **starts where the milestones before it end** (`TL.withDays`: latest known end of the earlier columns; the very first milestone starts at day 0), so day 0 → "14 days" → the next milestone is *at least day 14*. The card, axis, playhead, counters, day sample and the Kurator export all use the implied days; the tooltip says when a start is implied. The editor hint says so too.

## v0.46.0 – Days on milestone timelines

- **Time per milestone (optional):** `day` (start), `len` (length), `dayEnd` (end) – any two give the third (`TL.normalizeDays`; start + length win when all three arrive). Entered as "14", "2 weeks", "36 h" (`TL.parseDays`). Editor: *Starts on day / Lasts / Ends on day* (the field typed longest ago is the calculated one, shown dimmed) and a **Major event** checkbox (`event.major`, ⚑ on cards). Milestones without days stay purely relative; history events have none.
- **One calendar for all tracks (`TL.dayColumns / timeAt`):** every timed milestone pins its column; between pins the calendar interpolates, before / after it gives bounds. **Axis:** `#3` plus *Day 4–18* and *+4d* (gap to the previous known end). **Playhead:** shows its day (*Day 25*), or what is known (*Day 14+*); header line and Today panel: *N days since the beginning · N days since “last major event”* (`+` = at least). Cards show their days; a day that contradicts the order gets a ⚠ in its tooltip (`TL.dayConflicts`).
- **Day sample:** on milestones too – hover shows the day (≈ when guessed between two known points), a click pins it (× removes), like the year sample in history.
- **Zoom:** Ctrl+wheel and −/+ now zoom around the **sample if set, else the playhead** (history: *Now*) when it is on screen, else around the mouse. Milestone timelines can be zoomed now as well (column spacing; cards narrow a little when zoomed out) – before, Ctrl+wheel there zoomed the whole window.
- Kurator export: checkpoints carry optional `day`, `length`, `dayEnd`, `major` when set.
- Tests: `timeDays.e2e.js` (new), `timeline.test.js`.

## v0.45.0 – Timeline subtracks

- **Subtracks:** a track can have any number of extra rows (max 12) inside its lane – campaign (milestones) and history timeline alike. The main row stays first, subtracks follow in your order; each row is labelled in the lane's name column and sits on its own faintly tinted band.
- **Colours:** a new subtrack gets a random shade (brighter / darker, kept apart from the other rows) of the track colour; the ☀ slider changes it, the dot sets an own colour (reset = back to the shade). Cards, list mode, the block view and the editor dot use the row colour; an event's own colour still wins.
- **Tracks… dialog:** per track *+ Subtrack*, rename, shade slider, colour, move up / down, remove (its events go back to the main row). Event editor: a **Subtrack** picker appears when the track has any. **Edit mode:** drag a card vertically onto another row (or lane) to move it. "With text" mode and the list keep working (the list chip shows *Track · Subtrack*).
- Data: `track.subs: [{ id, name, shade (-0.4…0.4), color|null }]`, `event.sub` (null = main row); older files load unchanged. The Kurator export gets an optional `subtrack` name on checkpoints.
- Tests: `subtracks.e2e.js` (new), `timeline.test.js`.

## v0.44.0 – Lore page: less clutter

- **Marked passages are not shown twice:** in “All”, a Culture section card shows the passages that were marked out of it as a small link (🎎 *title* – marked as its own entry) instead of repeating their text, as long as that entry is on screen. It works through the `xlink = lore:<id>` mark the linked blocks carry on the page; entries made before live links existed (no mark) still show twice. “Whole sections” always shows the complete section.
- **Groups are folded at first:** a folded page group shows its name, the titles of its lore in one line and the count. **Fold all / Unfold all** (top right) – remembered between visits (`cx.lore.open`, the open page groups; `cx.lore.collapsed`, folded folk / place / other headings). A search opens every group with a hit; a link to one lore (`lore:<id>`) opens its group.
- **Compact view** (Cards | Compact, remembered): one line per lore – kind, title, first line, *Open in page* / *Edit* on hover; click a row to read it in full right there.
- Tests: `loreLayout.e2e.js` (new); `lore.e2e.js` / `liveLink.e2e.js` unfold first.

## v0.43.1 – Lore page colours, Ctrl+K finds type pages, all windows come back

- **Lore page:** every page group (Forgekin, Warborn …) is a tinted panel with its own colour and a coloured edge, so you see where one area ends and the next begins. The colour is stable per page (hash of the page id; six hues) and neighbours never share one.
- **Ctrl+K finds type overview pages:** searching “npc” lists *NPC pages* (badge *Type*) first; Enter opens the overview (`typeHits` in search.js – only types that have pages, plural “s” tolerated, Concepts open the Concepts viewer). In the “everything” and the page-type scope.
- **Several windows survive a restart (Electron):** `config.windowSession = { dir, list: [{ win, bounds }] }` is kept up to date (open / move / resize / close) and written when the app quits; at start every window comes back at its place with its own tabs (`?win=<id>` → `tabs.w<id>` in localStorage). Closing one of several windows on purpose removes it from the session; when you close the windows one by one, the last one is what comes back (quit with Ctrl+Q / File › Quit to keep all). New window (Ctrl+Shift+N) now has its own tab list (`fresh=1`) – before it shared the main window's tabs. Reloading a torn-off window keeps its tabs (the `tab` / `fresh` parameters are removed from the URL once read). Switching workspace reloads every window with its own id. Pure helpers `nextWinId`, `sessionFor` in `electron/windowState.js` (tested; the Electron part itself is not runnable here).

## v0.43.0 – Culture lore on Alt+K, images beside anything

- **Culture lore search:** Alt+K opens the search on Concepts as before; **Alt+K again switches to Culture lore** (and once more back to Concepts). The scope lists marked lore entries and whole Culture sections (full-text over title, text and source page; `loreHits` in `renderer/views/search.js`). **Enter opens the item in the right-hand side panel** (like a concept; `mountLorePeek` in `renderer/views/lore.js`, `openPeek("lore:<id>")` in app.js; “Open in Lore” = the Lore page focused on it, “Open in page” = where it is written), **Shift+Enter** the Lore page, **Ctrl+Enter** a new tab. In the Concepts viewer a second Alt+K (search box focused) opens the lore search. Scope chip “Culture lore” (not part of the Ctrl+K ring, like Concepts / Timeline events).
- **Images next to text or other images:** this was always possible (drag a block / image by its grip to the left or right edge of another block, or drop an image file there → columns), but the drop zone was only a thin strip along the edge and nearly impossible to hit beside an image. `sideAt` (renderer/editor/blocks.js): beside an image the whole free space to its right (and the gutter left of it) is the zone; full-width blocks get a strip of up to 28 px (was 12). The blue cue bar shows where it lands. README explains it.
- Tests: `loreSearch.e2e.js`, `imageSide.e2e.js` (new).

## v0.42.1 – bug: clicking into a toggle list in an idea

- **Bug fixed:** clicking into the text of an idea that contains a toggle list (Ctrl+Shift+7 – in the add box or in a saved idea) jumped to an empty page “This page does not exist (any more)”. Cause: a toggle's DOM carries `data-open="true"` (open state) and the Ideas click handler treated every `[data-open]` as a page link and opened the page “true”. The Ideas handler, the middle-click link list (`LINKISH`), the timeline chips, the synced manager and the search overlay now ignore `.cx-toggle`.
- Tests: `test/ideaToggle.e2e.js` (new); `synced.e2e.js` follows the new name prompt of v0.42.0 (it was failing in the v0.42.0 suite run – the tests only, not the feature).

## v0.42.0 – sections exactly at the cursor, Alt+L block links, synced block names

- **Section lands exactly at the cursor** (`cursorPlan` in `renderer/views/sections.js`): the block under the cursor is cut in two when the cursor is in its middle – also a paragraph with Shift+Enter lines (a line break right at the cut is dropped, no empty line is left), a list item (the list is cut into two lists) or a quote; at the very start / end of a block nothing is cut and the section goes before / after it. Only inside something that cannot be cut (another section, a toggle, a table, columns) it still goes after that block. The second half of a cut block gets no copy of the block id. One undo step. An empty paragraph under the cursor is still replaced.
- **Alt+A (and Alt+N) work in the Concepts viewer:** `writingTarget()` accepts the editors of the viewer (`.cx-cv-ed`) and no longer needs an open page (`view` is null there).
- **Alt+L – copy a block link** (`linkBlockHere` in `renderer/editor/blockLinks.js`, shortcut `blockLink`, also in Settings): opens the block picker with the line of the cursor preselected (an empty line preselects the closest block above / below); Enter copies the `astratera-lore://…?block=` link, pasting it makes the chip. The selection toolbar has a ⚓ button for the same. The picker code is shared with “/ › Link to a block of this page” (`pickBlock`, `listBlocks`, `currentBlock`).
- **New synced block asks for its name** (slash menu “Synced block (new)”, “New empty synced block” in the picker, block menu “Make synced block” – preset with the block's text); Cancel aborts, an empty name is allowed.
- **Bug fixed – synced picker showed only “used in”:** the second line (first text of the block) was a flex child of the row and took the width of the long title; rows now wrap (`.cx-picker-item` flex-wrap, title `flex: 1 1 0; min-width: 0`).
- Tests: `test/cursorSection.e2e.js` (cut / start / end / list / inside a section / undo / block id, Alt+L incl. toolbar and paste, Alt+A in Concepts, synced name and long-name picker); `wrapSection.e2e.js` sets its caret explicitly.

## v0.41.1 – paste fix, section colours, Concepts polish

- **Bug fixed – pasted mentions:** copying text with page mentions (and Culture references) and pasting it made them plain, unclickable links without thumbnails: the clipboard `<a data-page-id>` was read by the Link mark first. The mention / Culture-reference rules now have priority over links (`src/editor/schema.js`); web links stay links. Test `pasteMention.e2e.js`.
- **Section icons keep their colour band:** the icon of a section (badge on the toggle), in the Alt+A menu and in the page outline search uses the role's colour.
- **Concepts:** typing in a concept's title no longer throws the cursor out after every save (the view skips redrawing a field you are typing in); long category names wrap instead of being cut off (columns a little wider); the level list in the second column now lists every concept of the category *and its sub-categories* (those in a sub-category show its name), so it matches the content on the right; jumping to a concept keeps your category when possible.

## v0.41.0 – Concepts

- **Concepts viewer** (`renderer/views/concepts.js`, sidebar entry *Concepts*, route `concepts[:categoryId]`): pages of the new type **Concept** ("how things work"), read in three panes – main categories | the level you are in (sub-categories with a back button, and the concepts of that level) | content = all concepts of the selection and below, in the category colour. Full-text search box, fold / fold all, pin, *Edit* (texts editable in place), hide the navigation, drag a concept onto a category to move it, **+ New concept** (always created in the sidebar folder *Concepts* and in the open category).
- **Categories** (`src/concepts.js`): a tree of any depth in the workspace settings (`conceptCats: [{ id, name, icon, color, parent, order }]`; nothing is stored until you change something – 8 defaults with icons and colours: Economy & Trade, Knowledge & Law, Communication & Media, Weapons & Gear, Ships & Travel, Survival & Environment, Energy & Technology, Sayings & Adverts). Sub-categories inherit colour and icon. Rename / icon / colour / add sub-category / move up, down, under… / delete (pages and sub-categories move up) from the **⋯** menu or right-click. A concept's category is the page field `conceptCat` (index version 13); on a concept page it is a chip in the header.
- **Search from anywhere:** **Alt+K** (shortcut `searchConcepts`, editable in Settings) opens the search on the new scope *Concepts* (also a chip in Ctrl+K): pinned first, every row names its category, Enter = side panel, Ctrl+Enter = new tab, Shift+Enter = in the viewer. Pins: settings `conceptPins`.
- **Split an old Concepts page** (Home › Tools, `POST /api/tools/split-concepts`): every top-level toggle becomes one concept page (one level; nested toggles stay toggles), a category is suggested from the title (German and English words), changeable per row, rows can be unticked; the source page is never changed; a second run skips what exists (`splitFrom`).
- Icons added: scale, radioactive, gavel, broadcast, packages, building-store. Tests: `concepts.test.js`, `concepts.e2e.js`.

## v0.40.0 – Linking to-dos properly, New page, middle click, tabs in their own window

- **Link a to-do (to-do lists):** type `@` in an add row or in a to-do being edited and the first entry is **Link a to-do…**: a searchable list of the open to-dos with their list › group and kind. The to-do is shown right there – at the end of the add row's group, or right after the row you were editing. It stays ONE to-do (ticking it ticks it everywhere).
- **Links can be moved:** a link has its own position (`also: [{ list, group, order }]`), so it sits among the group's own to-dos instead of at the very top. New on a linked row: ⋯ › **Move this link to…**, and the ↗ handle can be **dragged** into another group / list or before / after any row (only the link moves; the to-do stays home). Ctrl+drop of a to-do onto a row links it at that row. Old links without a position keep their place (after the group's own items). `src/todos.js`: `containerRows`, `orderAfter`, `orderBefore`.
- **/ New page…:** asks for a name, creates the page as a sub page of the page you are on (shown in the sidebar under it) and puts a mention link where the cursor is.
- **Middle click on any link opens it in a new tab** (mentions, to-do links, backlinks, idea links, tiles…): it is turned into a Ctrl+click; links that already handled the middle button (sidebar, database cards) are left alone.
- **Tabs:** drag a tab out of the top bar (below it or outside the window) and it opens in a **window of its own** at the drop position (desktop app; in a plain browser a new browser tab). Each such window keeps its own tab list (`?win=N&tab=…`). Drag a tab onto another tab to reorder. Route `POST /api/window` → `workspaceHost.openTab`.
- **Bug fixed:** with a `/` or `@` menu open, Enter in a to-do row / quick to-do / quick idea / pinned note could still commit the row instead of picking the menu entry (the menu is `position: fixed`, which the “is a menu open?” check mistook for hidden).
- Tests: `todoLinks.test.js`, `linksUi.e2e.js`. Not tested in the sandbox: the real Electron window placement of a torn-off tab.

## v0.39.4 – Ideas and to-dos can belong to a whole type

- A **type overview** (Monster, NPC, Location… in the sidebar) is now a place for ideas and to-dos, like a page: the Ideas panel (button in the top bar) works there (“This type”), the badge counts them, **Alt+I** / **Alt+T** capture onto it, and the overview shows an *open to-dos for this type* strip with **＋ Add**.
- Attach from anywhere: the page picker (Ideas target button, ⋯ › *Attach to a page or type…*, to-do ⋯ › *Link a page…*) lists the types at the top (“Type · all Monster”). An idea on a type suggests the matching tag; idea → to-do keeps the link.
- How: the type is addressed as `type:monster` (`cx.target(id)` returns a page or a type; `cx.pageTitle` uses it). To-do links `⟦type:monster⟧` and mention chips resolve it, so nothing shows as a dead link. Existing data is unchanged.
- **Start Kodex.bat / start-kodex.sh:** if Electron is installed but its program file (`node_modules\electron\dist\electron.exe`) is missing – an interrupted download or antivirus removing it, so `npm install` believes all is well – the script now downloads it directly (`electron\install.js`) and, if that fails, explains what to do instead of the Windows “cannot find electron.exe” box.
- Not included: the `@` menu in page text still offers pages only. Tests: `typeAttach.e2e.js`.

## v0.39.3 – Ideas round 2, d20 for DC checks, icons from one file

- **One slim filter row** on the Ideas page: Everything / Inbox / On pages, three small kind icons (the active one shows its name; click it again for all kinds) and the filter box – no more wrapping into two rows. The “All kinds” chip is gone.
- **Suggested tags** under the add box (`src/ideaSuggest.js`, pure + tested): a “This session” idea starts with the current session as its tag (today’s session, else the next one, else the latest – from the to-do calendar); an idea on a page of a type (Monster, NPC…) offers that type as a tag. One click adds it.
- **The reverse – link to the matching page:** when the tags name a page type (“Monster”, “npc”, plural or German-case does not matter) and the idea’s text names pages of that type, the add box offers them (“Is it about this page?” / “Which page is it about?”; one click puts the idea on that page). Adding such a tag to an existing idea (menu › Add tags…) opens a small menu “Attach to ‘Dire Wolf’”.
- **Idea → to-do:** every open idea has a **To-do** button: into the to-do Inbox or into a list/group you pick. The text (and a link to the idea’s page) becomes the to-do; the idea is marked complete.
- **Tag cloud in a page’s idea panel:** only the tags of that page’s (or the Inbox’s) ideas, busiest first, click filters, click again clears; tags on idea rows filter too.
- **Later / parked:** the existing “Later” kind now means “out of the way”: those ideas wait in a collapsed *Later* fold (Ideas page and panel), are not counted in the badge, and come back with menu › *Bring back from Later* (*Park for later* parks any idea). Filtering by the Later kind shows them in the list.
- **Bug fixed:** the idea-tag colour function was named `tagColor` and silently replaced the page-tag colour function of the same name; renamed to `ideaTagColor` / `setIdeaTagColor`.
- **DC checks use the d20 icon** everywhere (heading, sidebar, menu, chip in a page, popover, role); `docs/img/09-dc-checks.png` retaken.
- **Icons from one file:** `scripts/make-icons.js` derives `electron/icon.png`, `renderer/icon-64.png` and `renderer/favicon-32.png` from `electron/icon.ico`; `scripts/build.js` runs it when the .ico is newer than the PNGs (also `node scripts/make-icons.js [file.ico]`).
- README: Getting started points at the latest release (no install), banner header, “work from anywhere” in the online section. Screenshots retaken with the new logo.
- Tests: `ideaSuggest.test.js`, `ideas3.e2e.js`; `ideas.e2e.js` follows the Later fold and kind chips.

## v0.39.2 – Ideas: several tags per idea, colours, page on creation

- **Bug fixed:** typing several tags (“Architects, Ruinen, Encounter, Lore”) made ONE tag. An idea now holds a list of tags (`idea.groups`; `idea.group` stays as the same list written as one line for older clients). Comma, semicolon or new line separate tags; a leading `#` is ignored; max 8 per idea, 40 characters each (`src/ideaTags.js`). Existing ideas are split automatically on first load and saved.
- **Tag field with suggestions** (`renderer/views/tagInput.js`): suggests one existing tag at a time and completes only the word being typed (“Archi, Ru” → “Archi, Ruinen, ”); arrows + Enter/Tab, Esc. Used in the Ideas page, the quick-idea box and the tags dialog (idea ⋯ menu › Tags…, chips toggle tags on and off).
- **Colour:** every tag has a colour – automatic and steady per name, or chosen (right-click a tag › colour; saved as `ideaGroupColors` in the workspace settings). Tag chips on ideas, in the filter row and in the dialog use it.
- **Page on creation:** the add bar of the Ideas page has a target button (“→ Inbox ▾”): pick a page and the idea is saved there; it stays chosen until you click “✕ back to the Inbox”.
- **Tidier tag filter row:** the busiest eight tags with open counts, “+N more ▾” for the rest, the chosen tag always visible; “Sort by tag” puts an idea under each of its tags. Right-click a tag: colour, rename / merge, remove from all ideas.
- Tests: `ideaTags.test.js`, `ideaTags.e2e.js`; `ideas2.e2e.js` follows the new filter row.

## v0.39.1 – Polish, licence notes, Kodex icons everywhere

- **Licence:** every stat block preset now carries a `source` (`srd` / `original`); the SRD 5.2 (CC-BY 4.0) attribution is in `THIRD-PARTY-LICENSES.md`, the README and the preset picker (*Licence ▸*); the code comments no longer claim the numbers follow the Monster Manual. A test keeps Sci-fi = original and the rest = SRD.
- **Icons:** a page icon chosen from the Kodex set (`:name:`) now also shows inside the editor – in mentions, page cards, section headers (role icons, lock / eye) – instead of as plain text or emoji. The demo campaign and the README screenshots use Kodex icons only.
- **Settings › Sections:** the role icon is chosen in the icon picker instead of a 4-character text box.
- **To-do rail:** the list name has the whole width; the due date sits on its own line under it.
- **Atlas:** long place names wrap (board columns and cards); an empty map shows a hint with a *Place N places for me* button.
- **To-do links:** dragging with Ctrl shows a copy cursor; the menu entry says “(or Ctrl+drag)”.
- **Home:** new tool *Import from Notion* below *Import from Kurator* (desktop app; same as File › Import Notion export, route `POST /api/import-notion` → `workspaceHost.importNotion()`). The section-detection text says that English and German titles are recognised.
- Tests: `polish.e2e.js`; two fixtures that my privacy rename had broken (`raceSearch`, `resolveAll`) fixed.

## v0.39.0 – Pinned note stays open, linked to-dos, editable hotkeys, README

- **Pinned note:** an unfolded note no longer folds when you click elsewhere – only its bar at the top, Alt+P or Esc folds it.
- **Linked to-dos:** one to-do can live in several lists (`…` menu › *Also show in another list…*, or Ctrl+drop onto another list/group). Linked rows show a ↗ marker, open and tick like the original, and never count twice in overviews, counts or By kind.
- **Shortcuts:** the desktop-wide hotkeys (quick capture, quick to-do) are editable in Settings › Shortcuts, plus a read-only reference of the fixed keys.
- **Icons:** emoji with several parts (👩‍🚀) are no longer split by the icon swapper.
- **Privacy / repo:** campaign-specific names removed from fixtures and comments; made-up demo campaign (`scripts/demo-workspace.js`) and screenshot script (`scripts/screenshots.js`, writes `docs/img/`); the old README became this changelog; new README for game masters.

## Run it

```bash
npm install          # Electron is optional; the UI also runs in a normal browser
npm run build        # bundles renderer/app.js -> renderer/dist/bundle.js
npm run dev -- ./my-workspace 4173   # open http://127.0.0.1:4173/?token=dev
npm start            # desktop app (Electron)
npm test             # editor + atlas e2e tests (needs `npm i -D playwright && npx playwright install chromium`)
```

**No command line (v0.20):** on Windows double-click **`Start Kodex.bat`** – the first start installs the packages (needs [Node.js](https://nodejs.org)), later starts build the UI in about a second and open the app. Drag a workspace folder onto the file (or `"Start Kodex.bat" "D:\Worlds\Astratera"`) to open that one. macOS / Linux: `./start-kodex.sh [workspace-folder]`.

**Workspaces (v0.20):** the button under the brand in the sidebar (and **File › Workspace**) switches between campaigns: **Recent** workspaces (a missing folder can be removed from the list), **New workspace…** (name, then pick the parent folder – a fresh folder is made), **Open another folder…**, **Save workspace as…** (a full copy – pages, assets, backups, settings – into a new folder, then you work in the copy; the original stays unchanged and in Recent), **Rename workspace…** (the display name in `codex.json`; the folder keeps its name). Pending changes are written before the switch. In a plain browser (dev server) only *Rename* exists. Logic: `src/workspaces.js`; the desktop shell only adds the dialogs and restarts the local server on the other folder.

A workspace is just a folder (`codex.json`, `index.json`, `pages/<id>.json`, `assets/`, `backups/`, `trash/`). Back it up, sync it, put it in Git.

## Import from Notion (lossless)

In Notion: *Export → Everything → HTML (include subpages, create folders for subpages)*, unzip, then

```bash
npm run import -- <unzipped export> <new workspace folder> [mapping.json]
node test/fidelity.js <unzipped export> <workspace>   # verifies text, formatting, colours, blocks, links
```

Keeps Notion page ids (so existing Notion links can be migrated), formatting, colours, toggles, columns, images, audio,
embeds, mentions, properties, covers, database rows and tag colours. `src/importer/mapping.default.json` maps Notion tags to Kodex
page types (NPC, Monster, Location …). The report (`import-report.json`) lists everything that could not be mapped.

## Shortcuts (Windows/Linux; Cmd on macOS)

| | |
|---|---|
| Text / H1 / H2 / H3 | `Ctrl+Shift+0` / `1` / `2` / `3` |
| To-do / bullet / numbered / toggle / code block | `Ctrl+Shift+4` / `5` / `6` / `7` / `8` |
| New sub page | `Ctrl+Shift+9` |
| Bold / italic / underline / strike | `Ctrl+B` / `I` / `U` / `Ctrl+Shift+S` |
| Inline code (red, for important notes) | `Ctrl+E` |
| Colour menu / apply last colour | `Ctrl+H` / `Ctrl+Shift+H` |
| Link (with selection) | `Ctrl+Shift+L` |
| Search – opens at this page's type (or everything), press again for the next scope: type → everything → this page | `Ctrl+K` (`Tab` also cycles) |
| Search this page (press `Ctrl+K` to widen from there) | `Ctrl+F` |
| Indent / outdent (any block, like Notion) | `Tab` / `Shift+Tab` |
| Move block up / down, duplicate | `Ctrl+Shift+↑/↓`, `Ctrl+D` |
| Open/close toggle, all toggles | `Ctrl+Enter`, `Ctrl+Alt+T` |
| Tabs: new / close / switch | `Ctrl+T`, `Ctrl+W`, `Ctrl+Tab` |
| Back / forward in a tab | `←` `→` buttons next to the tabs, `Alt+←/→`, `Ctrl+[` / `Ctrl+]`, mouse side buttons |
| Sidebar | `Ctrl+\` |
| **Add a section** (role picker) | `Alt+A` |
| **Resolve selection** (link names / make timeline events; also right-click on a selection) | `Alt+R` |
| **Pick an NPC name** at the cursor | `Alt+N` |
| **Quick idea** – once = Inbox, press again = this page, `Ctrl+Enter` saves, `Esc` cancels | `Alt+I` |
| **Ideas side panel** for the current page | `Alt+Shift+I` |
| Quick idea from *any* app, also while Kurator has focus (desktop app only) | `Ctrl+Alt+I` (global; `captureHotkey` in the app's `config.json`, `""` turns it off) |

Every in-app shortcut lives in `renderer/shortcuts.js` and can be overridden in `codex.json`: `"shortcuts": { "quickIdea": "Alt+J" }` (or use **Settings**: `Ctrl+,` / ⚙ in the sidebar).

Typing shortcuts: `- ` `* ` `. ` bullet, `1. ` numbered, `[] ` to-do, `> ` toggle, `" ` quote, `# ` `## ` `### ` headings, `~text~` strike, `/` block menu, `@` or `[[` link a page.
In the `@` / `[[` menu and the page picker, entities show their **cover as a small thumbnail** when they have one.
`Shift+click` on a page link opens a side peek, `Ctrl+click` a new tab.

Blocks: hover a block for the `+` (new block below) and the `⋮⋮` grip. Drag the grip to reorder; drop on the left or right edge of a block to
put the two side by side in columns. Images and audio files dropped from the desktop work the same way. Click the grip for Delete / Duplicate / Turn into.

## Settings (v0.15 / v0.16)

`Ctrl+,` or ⚙ in the sidebar opens **Settings**:

- **Shortcuts** – every app shortcut *and* the text-editor ones (bold, italic, headings, toggle list, move / duplicate block …), grouped in categories (Navigation, Tabs, Page, Text formatting, Blocks, Block actions) with a search box. *Change* → press the new keys (Ctrl or Alt is needed, or an F key). Keys already in use, and the fixed ones (copy / paste / undo, `Tab`), are refused with the reason. A text-editor key you move stops working on its old keys. *Reset* per shortcut or all. Stored in `codex.json` → `shortcuts`.
- **Sections** – edit the section roles (name, icon, colour, aliases for auto-detection, GM-only), add or delete your own roles, and set which sections a new page of each type starts with (↑ ↓ ✕ + add, reset). Stored as differences to the defaults in `sectionRoles` / `sectionTemplates`.

**Remembered:** window position, size and maximised state (the Electron shell; a monitor that is gone brings the window back on screen), and the view of every category list (table / gallery / list, grouping, sorting, columns). Settings are saved as changes, so a second window (quick capture) with an older copy can never overwrite them.

## Places (Atlas)

Places form their own hierarchy: Universe › System › Planet › Region › City › District › Venue (type + "Part of" on the page).

- **Tree (left):** click shows a place in the centre – it never moves anything. `Ctrl+click` / `Shift+click` select several; drag one or many onto a
  place to move them in, onto **All systems** to put them at the top level, onto **Unsorted** to take them out again. Right-click for bulk actions
  (Move into…, Set type, Open in side panel). The filter box searches the tree.
- **Unsorted:** generic *Location* pages that were never put anywhere. A page leaves the list only when you place it (drag, menu, wizard).
- **Sort by tags…:** looks at the tags (and "Location" links) of the unsorted places and proposes one action per group – move into the place with that
  name, create a place named after the tag, set the type (`Planeten` → Planet), or skip. Nothing happens until Apply.
- **Centre:** one column per sub-place with its own sub-places as cards. Click a card to read it in the **side panel** (`Open page` there goes full
  screen, `Ctrl+click` opens a tab). Drag a card into another column to move it.

Other pages (NPCs, factions, items…) say where they are with a "Location" field and show up under "Here" on the place.

### Map (v0.17)

Every place with sub-places has a **Map** button next to *Board* (also on *All systems*). The idea: **every place has its own canvas**, and the places inside it are put on that canvas – the map of a planet shows its regions and cities, the map of a system its planets, the map of *All systems* the systems.

- **Place things:** places that are not on the map yet wait in the panel – drag them onto the canvas, click one for a free spot, or *Arrange all*. Double-click empty space to create a place right there (its type follows the parent: a planet in a system, a city in a region…). A shape is a **circle / oval**, a **rectangle** or a **pin** (a marker that stays readable when zoomed out). Drag to move, drag the square at the corner to resize (a rectangle also changes its proportions), or use the panel (shape, size). Right-click for the same; `Delete` removes it from the map (Undo offered).
- **Zoom and nesting:** mouse wheel zooms around the pointer, drag the background to pan, `F` fits the view, `+` / `−` zoom. When a place gets big enough on screen it shows **its own sub-places inside itself**, so a parent visibly surrounds its children – zoom from a system into a planet, into a region, down to a city pin. Everything can be edited at any level. **Double-click** a place to dive into it (its own map becomes the canvas); the breadcrumb above takes you back.
- **Scale:** under *This map* say how wide the canvas is (`300 km`, `40 AU`, `2 ly` …). The scale bar shows the scale of the place you are zooming into. Sizes of shapes are schematic – a planet drawn small in its system still has its own canvas in km.
- **Distances and travel time:** select a place and the panel lists its distance to the other places on the canvas, nearest first, with travel times for your **travel speeds** (*Travel speeds › Edit…*, one `name, speed, unit` line each, speed per day; defaults: on foot 24 mi, riding 48 mi, sailing ship 72 mi, starship 1 ly). Places on different canvases (a city on one planet, a city on another) are measured on the canvas of the lowest place that holds both – the system. The **📏 Ruler** (or `R`) measures between any two points (snaps to places; `Shift` turns snapping off) and uses the scale of the canvas the points are on.
- **Pictures:** *Background picture…* puts an image behind the places of a canvas (a fantasy continent, a city plan) and gives the canvas its proportions; drag the sub-places onto it.
- Stored on the pages: `map` `{x, y, s, shape}` (position on the parent's canvas, fractions of its width/height) and `space` `{ar, size, unit, image}` (the place's own canvas). *All systems* keeps its own in `codex.json` (`atlasRoot`), travel speeds in `travelModes`. Moving a place to another parent forgets the old position. Positions are not exported to Kurator yet.

- **Roads / routes (v0.18):** the **🛣 Route** tool (`T`) joins two places: click the first, then the second. They can be on the same map **or on different maps** – two cities of different systems, a planet and a station in another system (a place cannot be joined to something inside it). A route is drawn on the lowest map that holds both ends (two cities of one planet: the planet's map; two planets: the system's; cities of two systems: *All systems*), ending exactly where each place really is, and it is measured on that map. Select a place and *Routes* lists all its routes, also those drawn on another map. A route is a **road, trail, sea lane or air / space lane** (colour and dashes differ; kind and name are in the panel or the right-click menu). Click the line to select it, **drag the dots to bend it**, drag the small dot in the middle of a stretch to add a bend, double-click a bend to remove it, *Straighten* resets. The **length follows the line** (a winding road is longer than the straight one) and is shown with the travel times. Select a place and the distance list gets a second line **🛣 by road …** (shortest way over all roads of that map, with the places it passes through) next to the straight-line distance. Roads end at places – make a small pin “Crossroads” where roads meet. **By road** is the shortest way over all roads *and over several maps* (a road inside one system, a lane to the next system, a road there); parts on other maps count when those maps say how big they are. Stored as `routes: [{id, to, kind, name, via}]` on the first place (bend points are fractions of the canvas the route is drawn on, like `map`); a place that is moved to another parent loses its routes.
- **Collection routes use the roads:** the route of an encounter collection (🧭 Route) shows the distance of every leg between place pages – along the Atlas roads when there is a way, otherwise “straight” – plus the total with travel days. (Stops that are only typed names are skipped.)

## Type pages (Faction, Folk, System…)

Every type page has a **＋ New …** button next to its title (also in the Table / List views); in the sidebar a **+** appears when you hover a type, and the **+** next to the *Types* heading creates a page of any type (also those without pages yet). *Synced blocks* now sits below *NPC names*.

**New pages land in a group (v0.18):** a page created from a type (the **＋ New …** button, the sidebar **+**) goes into an automatically created, collapsed **group page per type** (*NPCs*, *Factions* …) in the Pages tree, so they do not float around loosely. A group is an ordinary page (marked internally with `typeGroup`) – drag the new pages anywhere afterwards, or rename / move / delete the group; deleting it just means the next new page creates a fresh one.

Every type has a list page with a cover, **Gallery / Table / List** views and per-type remembered options: **Sort** (any column, A→Z / Z→A),
**Group** (none / tag / type, group order A→Z, Z→A, largest first), **Properties** (show/hide columns such as *Lebensdauer* or *D&D*),
**Size** (compact / medium / large) and **Colour** (rows tinted by their tag, like Notion). Native pages (e.g. systems created in the Atlas) are listed too.

### Nested locations on type pages (v0.21)
Nesting already exists: a **location card** makes the new place a child of the page it was written on (its *location*, independent of the page tree), and an NPC's **Location** relation puts it in a place. Type pages can show that hierarchy without any tags: **Group by › Location (nested)**.
- Every place is grouped by its chain (Aldoria › Main Location › Sub Location), NPCs and other pages by the chain of their location. Pages without a location go to *No location*.
- **Location levels** (in the same menu): *Top level only* (Main, Sub and the NPC in Sub all sit under *Main*), *Two / Three levels*, or *Every level* (sub groups are indented under their parent). **Ignore universes & systems** (on by default) makes a planet the top level, so *Universe › System* does not swallow everything.
- It is computed live, so moving a place in the Atlas moves its group too – nothing goes stale like copied tags would.
- If you want real tags as well (to filter, to export): Home › Tools › **Tag by location** adds the name of the top place (or of the page's own place / location) as a tag to every place and to every page located in one – preview first, a snapshot per page, pages that already carry the tag are skipped.
- The **Atlas** already nests by the same hierarchy (it never used tags).

## Sections (modular pages)

A **section** is a top-level toggle that carries a **role** (Appearance, Personality, Dialog, History, Secrets, Hooks, Stats, Rumours, Biology …, 24 built in, incl. Age).
It looks like a card with a role icon and a coloured edge; sections hidden from players (Secrets by default) get a red *HIDDEN* tag, ready for the player-safe export.
Because a section *is* a toggle, everything else keeps working: fold it, drag it, put columns or images in it, search it.

- **Section bar** under the page header: one chip per section (click = jump there and open it), `+ template` adds the sections your page type usually has
  (NPC: Appearance, Personality, Dialog, History, Secrets, Hooks · Monster · Location · Faction · Folk · Item …) in that order next to what you already have,
  `＋ Section…` picks any role (type to search; typing a new name creates your own role), `Expand all` / `Collapse all` for use at the table.
- **Detect:** pages that already have toggles named "Visuell", "Historie", "Geheim", "Dialog", "Gerüchte" … offer *Detect n sections from your toggles*.
  Home › Tools › *Detect sections* does it for the whole workspace with a preview (it only adds the role attribute; every page is snapshotted).
- **Headings → sections:** a heading titled like a role ("Geschichte", "Aussehen" …) can become a section together with everything below it (up to the next heading of the same or a higher level; deeper headings stay inside, and the heading level is kept so it still looks like a heading). The section bar offers *Headings → sections (n)* for the whole page (one undo), the block menu of a heading has *Make section…* (any role – the one its title suggests is listed first), and `/section from the heading above…` / `/all headings → sections` do the same from the keyboard.
- **Hidden from players:** every section has a lock in its top right corner (👁 shown / 🔒 hidden), also in the block menu (*Hide from players* / *Show to players*). Without a choice the role decides (Secrets is hidden, everything else shown); a choice is stored on the section (`hidden: true | false`). **Player view** in the section bar previews the page without the hidden sections. For the export: `extractSections(doc, roles)` reports `hidden`, `playerSafe(doc, roles)` returns the document without them.
- **On import:** toggles titled like a section get their role while the Notion export is imported (only the `role` attribute is added; the report lists how many per role). `node src/importer/cli.js <export> <workspace> --headings` also turns matching headings into sections, `--no-sections` switches the detection off. (In the real campaign: 284 toggles on 118 pages.)
- Click the role icon on a section to change its role; `/section` in the editor, or the block menu (*Make section…*), turns a toggle into one.
- **Deep links:** `?section=history` (role id) or `?section=Historie` (role name / title) opens that section – this is what Kurator will use.
- **The UI is English only.** New sections get the English role name ("Appearance", "History"); German titles ("Visuell", "Historie", "Lebensdauer") are only used to *recognise* sections in existing pages and are never renamed.
- `Alt+A` adds a section from anywhere in a page.
- Own roles, aliases and templates live in `codex.json`: `"sectionRoles": [{"id":"clues","name":"Clues","icon":"🔎","aliases":["hinweise"]}]`, `"sectionTemplates": {"npc": ["appearance","dialog","secrets"]}`.
- For export: `src/editor/roles.js` → `extractSections(doc)` returns `[{ role, title, content }]`, `src/places.js` → `presentHere()` gives the chained "present here" list (API: `GET /api/present/<placeId>?deep=1`).

## Ideas inbox

Capture ideas without leaving what you are doing. **Every idea is its own rich-text field** – the same editor as a page (lists, to-dos, toggles, colours, images, `/` blocks, `@` page links), just smaller.

- **`Alt+I`** opens a small box. `Ctrl+Enter` (or *Save*) saves the idea to the global **Inbox**; `Enter` is a new line, as everywhere. **Press `Alt+I` again** while the box is open and the idea goes to the **page you are on** instead; a third press switches back (or click the *Inbox* / *This page* chip). If text is selected in the editor it is pre-filled, formatting included.
- **Source tag:** an idea captured while a page is open remembers that page; if you had text selected it also remembers the passage. The Inbox shows a small `↗ Page` tag next to the text – click it to jump back (the page opens, folded toggles unfold, the passage is selected). Ideal for *Remember for later* reminders to continue working somewhere.
- **Kinds:** *Idea*, *Remember this session*, *Remember for later* – pick one in the box (default: Idea). The Inbox can be filtered by kind, and a note can be re-marked from its `⋯` menu.
- **`Alt+Shift+I`** (or the 💡 button, badge = open ideas of this page) opens the **ideas panel** next to the page: *This page* / *Inbox* tabs, tick to **mark complete**, **Copy** (plain text *and* formatted HTML on the clipboard), **Insert** (puts the rich text into the page at the cursor), edit in place, `⋯` for move / attach / make a page / delete. Completed ideas fold away.
- **Groups:** give an idea a free label (`# group` field in the box, or `⋯` › *Add to a group…*), e.g. *encounter*. The Ideas page can filter by group and switch to a **Grouped** view (one block per group; *Rename* also merges, *Ungroup* keeps the ideas). Names are case-insensitive.
- **Edit an existing idea** from the capture box: *✎ Edit existing…* or `Alt+E` lists your open ideas; pick one, change it, `Ctrl+Enter` saves the change (no duplicate).
- **Ideas** in the sidebar is the full list (Everything / Inbox / On pages, kind filter, group filter, grouped by page or by group, text filter).
- Desktop app: the global hotkey (`Ctrl+Alt+I`) opens the same box as a small always-on-top window, even when another app such as Kurator has focus. The page it targets is the one last shown in Kodex.
- Stored in `ideas.json` (`doc` = rich text, `text` = plain text, `kind`, `group`); other windows pick up changes within a few seconds or when focused.

## Synced blocks

A **synced block** is content that lives **once** and is shown on as many pages as you like. Edit it anywhere – it changes everywhere (open pages update live).

- **Create:** type `/synced` › *Synced block (new)*, or use a block's `⋮⋮` menu › *Make synced block* (the block moves into the shared store and the page keeps a reference). **Reuse:** `/synced` › *Synced block (existing)…* opens a picker.
- Every synced block shows a thin blue bar with its name and *used in N places*; `⋯` › *Where is it used…*, *Rename…*, *Unsync – make this a normal copy*, *Remove from this page*.
- **Safe by design:** removing a block from a page only removes the reference – the content stays (listed under **Synced blocks** in the sidebar as *unused*). A block can only be deleted there when no page uses it – pages in the Trash count, so restoring a page can never leave a hole. Every edit keeps a rolling snapshot in `backups/synced-<id>/`.
- **Handles inside blocks:** the content of a synced block has the same `+` / `⋮⋮` handles (drag, duplicate, turn into …). **Version history…** in `⋯` (or *History* in the list) shows earlier versions and restores one – the current content is kept as a version first. **Unsync everywhere…** gives every page that uses the block its own normal copy (the block stays, unused).
- `@` mentions inside synced content count as backlinks for every page that shows the block.
- Synced content is found by search on every page that shows it. Stored in `synced/<id>.json`; for export see `src/synced.js` (`expandSynced(doc, get)`).

## Stat blocks

The **Stats** section is where a stat block lives: adding it (*Add sections* › Stats, or `/stat block`) creates the section **with** a stat block in the **2024 layout** (default: the *Villager*, named like the page). One concept, not two – the *stats* role stays for export and deep links. `/another stat block` adds a second form (e.g. enraged) to the same section.

- **Card** for reading at the table, **Edit** for the form: name, size/type/tags/alignment, AC (+note), initiative (auto from DEX unless overridden), HP + dice (*avg* sets the average), speed, six abilities with **live modifier and saving throw** (tick *save* for proficiency), skills, resistances / vulnerabilities / immunities, senses, languages, **CR with XP and proficiency bonus**, traits, actions, bonus actions, reactions, legendary actions, notes.
- **+ Attack…** writes a correct attack line from the creature's numbers: *Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage.*
- **Kurator format:** `⋯` › *Copy for Kurator (JSON)* writes exactly the `characterCard.statblock` shape Kurator's NPCs use (size, creatureType, alignment, ac, hp, hpDice, speed, abilities, saveProf, skills, skillOverrides, senses, languages, cr, gear, traits, actions …); *Paste from Kurator…* reads a whole Kurator NPC (or just its statblock). Things Kurator has no field for (resistances, bonus actions, reactions, legendary actions, skills text) are appended as labelled lines to `traits` / `actions`. Also `GET /api/page/<id>/kurator`.
- `⋯` › *Copy from another page…* (only pages that have a stat block; the new one gets this page's name and a "Based on" note), *Copy as text* / *Copy as Markdown*, *Reset to Villager*.
- `/stat block from page properties` turns old Notion columns (AC, HP, CR, Speed, Actions, Feats …) into a draft – the free text of *Actions* / *Feats* is kept as one entry each, so nothing is lost and you tidy it by hand. (14 pages of the sample campaign have such properties.)
- Search finds stat block text; the page index carries `stat: { name, cr, hp, ac }`. Data shape and maths: `src/statblock.js` (`toKurator` / `fromKurator` do the mapping).

**From text – D&D Beyond, PDFs, books (v0.19):**
- **Paste.** Copy a stat block on D&D Beyond (or from a PDF / book) and paste it into a page: when the text reads like a stat block (Armor Class, Hit Points, the six ability scores, Challenge) it becomes a real stat block in the Stats section (made first when missing) – shown as a card, with a message that has *Paste as text* (or Ctrl+Z). Switch it off in *Settings › Editor*.
- **Text that is already on the page:** select it and right-click → **Resolve selection → stat block** (the text is replaced by the block). `/paste a stat block…` and the card's ⋯ › *Paste from D&D Beyond / text…* take pasted text too.
- Reads the 2014 and the 2024 layouts, links / Markdown, the ability table whether the six values come in one row, one per line or as *Score Mod Save*, saving-throw proficiencies (a mismatch with ability + proficiency gives a warning but is kept), damage / condition immunities, traits with or without the *Traits* heading, actions / bonus actions / reactions / legendary actions (with the intro), and Kodex's own *Copy as text / Markdown*. Lair, mythic and regional text is kept in the notes. Code: `src/statText.js`.
- **Old stats → stat blocks, in bulk:** *Home › Tools › Convert old stats to stat blocks* looks at every **Stats section that holds only text**, lists what becomes a stat block and what cannot be read (those stay as text – use Resolve), and converts on *Convert* (a backup snapshot per page is kept first; sections that already have a stat block are never touched). The **Stats section stays** – it is the container the export, templates and player hiding use; only the free text inside it is superseded.
- **Delete:** the card's ⋯ menu has **Delete stat block** (Undo in the message, or Ctrl+Z).

Stat block **presets** (v0.16): `/stat block from a preset…` or the card's ⋯ menu › *Replace with a preset…* – 34 creatures in the 2024 layout (Humanoids: Guard, Bandit, Scout, Mage, Assassin …; Beasts; Monsters; Undead; an original Sci-fi group: Security Drone, Mercenary Trooper, Slicer, Cyborg Operative, Sentry Mech …). Hit points come from the hit dice, attack bonuses from ability + proficiency of the CR, so the numbers stay consistent; every value can be edited afterwards. Data: `src/statPresets.js`.

## DC checks (v0.20 – Kurator's model)

A **DC check** is a workspace-level object (`dcchecks.json`) in exactly the shape of Kurator's `campaign.json › dcChecks`, so it transfers one to one (`src/dcCheck.js`): a name, a check type (the 18 skills and the six abilities), and either a **scale** (`table`: what is revealed at which DC; *tiers stack* = a 16 shows DC 10 **and** DC 15, off = only the highest) or **pass / fail** (one shared DC; outcomes *Success*, *Failure*, *Natural 1*, *Natural 20*, each with an **Nth time** count – "the 2nd failure" replaces the 1st). *Scale and pass / fail together* is possible (rare). Skills default to a scale, the six abilities to pass / fail.

- **Where it shows:** an inline **chip** 🎯 (`/dc check here…`) anywhere in the text, or the page's **DC Checks** section (role `dcchecks`; `/dc check…` makes the section at its place in the template and puts the chip in). The chip stores only the check's id: edit the check once and every page changes. Click a chip: the card with all texts and a **test roll** (type a number: the revealed rows / the outcome with the right occurrence – the same rules as Kurator's Play view; the rolls are never stored). *Edit* opens the editor with a live preview.
- **Library:** sidebar **🎯 DC checks** – search, where each check is used (links), edit, duplicate, delete (chips of a deleted check say "deleted check").
- **Kurator:** the export package gets `dcChecks[]` (only the checks the exported pages show) and chips become `[DC check: Name](kodex-check:<id>)`; the section arrives as `note:dcchecks`. Kurator's own checks come back in `dcChecks[]` of its package; the review screen lists them ("🎯 DC checks": new / changed in Kurator / changed in both) with *Take Kurator* / *Keep Kodex*. `rollLog` and `conditionId` are Kurator's play state and never travel. Details and an example package: `handover/kodex-dccheck-handover-for-kurator.md`, `handover/kodex-dccheck-sample-export.json`.
- **Encounters from Kurator:** a package entity with `kind: "encounter"` becomes an *encounter* page (matched by Kodex id → stored Kurator id → name among encounters) with the usual new / update / conflict rule.

## v0.23 – profile, location trees, sidebar

- **Remembers your exact place:** after a restart the cursor line and scroll position of the open page are restored.
- **NPC profile (Race / Age):** NPC pages get a Race dropdown (all Folk and Monster pages) and an Age field above the text. **Alt+R** (Resolve, remappable) on a selected race word or on "Age: 35" fills them in. If race and age are both known, the age is coloured by the *Lifespan* / *Lebensdauer* property (or Age section) of the Folk/Monster page: green = typical, amber = younger, red = older than the range.
- **Location groups:** groups by location are real, collapsible trees with a colour per location (the colours come from the tag colours). Gallery keeps its grid – nested locations are shown as slightly offset stacked cards; click a stack to unfold level by level. Lists and tables use indented, colour-coded, collapsible groups. Collapsed/unfolded state is remembered per view. Works for NPCs and every other type.
- **Sidebar:** drag pages to reorder them (drop on the top / bottom edge of a row) or nest them (drop on the middle of a row; hover over a closed parent to open it); drop into the empty area to move to the top level. **Ctrl/Cmd-click** toggles a selection, **Shift-click** selects a range, **Esc** clears, **Delete** moves the selection to the Trash (one confirmation). Right-click → **Move to…** (single page or the whole selection). Middle-click opens a page in a new tab (Ctrl-click now selects). Pages made from NPC / location / item cards and the Atlas land in their type folder.

## v0.24 – Resolve everything, delete on type pages, online sync

- **Alt+R resolves raw text in one go** (selection, or the whole page when nothing is selected – one Ctrl+Z takes it all back): page names → mentions · quotes **and quote blocks** (`" ` / Notion "Quote") → the NPC's Dialog section · on an NPC page, `Alter: 130 Jahre` and `Rasse: Stormborn` lines → the Age / Race fields at the top (the lines leave the text; a race that is not in the Folk / Monster library stays as text and is reported) · lines that name a section (`Historie:`, `Geheimnisse`, `Aussehen`, `Lebensdauer: 250 Jahre` …) plus everything below them up to the next section line → a real section · time lines → timeline events (dialog). Lines separated by Shift+Enter inside one paragraph are split first. Select just a race word or a number on an NPC page and Alt+R still only sets that field. Right-click shows the same entry. A quote block on an NPC page now also counts as dialog in the Kurator export.
- **Delete on type pages:** **Select** in the toolbar (click cards / rows to mark, then **Delete n**), **Ctrl-click** / Shift-click, right-click → Delete, the Delete key, Esc to clear. Goes to the Trash with Undo, like the sidebar.
- **Online sync (desktop ↔ your website):** see below.

## v0.27 – History on the timeline, Culture lore, icon

- **Add to timeline (History sections):** select text inside a **History** section and right-click → **🕰 Add to timeline…**. Kodex reads every time span in the text (`vor 300 Jahren`, `200-300 Jahre`, `in 5 Jahren`, `300 years ago`, `10 years later`), and for each one you confirm **Point in time** or **Range**, the title (taken from the sentence) and the timeline. The entries are linked to the page and remember where they came from.
- **Show history entries:** these entries stay out of the way – the timeline view has a new **Show history entries** filter (off by default, remembered). When on, they appear at the bottom in their own lanes, **grouped by the type of the page** they came from (*History · Folk*, *History · Planet* …); the list view groups them the same way.
- **Culture lore:** select text inside a **Culture** section → right-click → **🎎 Mark as Culture Lore…**, give it a title (text can be trimmed) and it becomes its own entry (`lore.json`, synced like the other files). The text stays on the page.
- **📚 Culture lore page** (sidebar, below Timeline): every marked entry **and** every Culture section of every page, searchable, grouped by **Folks / Worlds & places / Other** (or by page), with filters (all · marked lore · whole sections). Each card has **Open in page** (jumps to the text) and, for marked lore, **Edit**.
- **Culture reference:** **Alt+A → Culture reference…** (works anywhere, also in cards) inserts a link that shows only the lore's title; **hover** shows the full text, **click** opens the Lore page at that entry. Renaming the lore renames every link.
- **Resolve fix:** a name that belongs to several pages (two *Iron Faith*) used to be skipped silently – Alt+R now asks which page you mean, and the toast lists names that were not linked. Titles with non-breaking or double spaces match too.
- **App icon:** the Kodex icon is used for the window, the taskbar, the sidebar header and the browser tab.

## v0.38.0 – pinned session note, icon picker, Ctrl+F in To-do

- **Pinned note** – pin one to-do list **or one group** to the top bar: *⋯ on a list › 📌 Pin to the top bar* (the same entry is in the group menu; the Inbox can be pinned too). A small chip shows its name, the number of open items and the newest one. A click on the chip or **Alt+P** unfolds a panel with the whole content (groups as sections), an add box and a place selector for the groups; **Esc** or a click elsewhere folds it again. Tick items, click one to edit it in place (same editor as the list), ▲ / ▼ raise or lower it, "Show done" brings back what you ticked. In the add box **Enter** adds, **Shift+Enter** starts a new line, `!`/`!!`/`!!!` at the end raise the priority, `@` links a page. Only one thing is pinned at a time; the pin is kept in the browser. Unpin from the panel or the menu.
- **Icon picker** for page icons, list icons, template icons and work-kind icons (replaces typing an emoji). *Emoji* tab: search by English words (`dragon`, `ship`), categories, recently used, or paste any emoji (a single pasted emoji is taken at once). *Kodex icons* tab: the line icons of the interface (about 170, e.g. `sword`, `castle`, `planet`, `skull`), stored as `:name:` and drawn in the Kodex style (page icons stay emoji unless you pick one). Kurator's page list ignores `:name:` icons. Emoji data: `emojibase-data` (MIT, Unicode ≤ 13.1, no flags / skin tones) → `renderer/emojiset.json` via `scripts/gen-emoji.js`; icon list `renderer/iconmap.json` `extra` + `scripts/gen-icons.js`.
- **Ctrl+F in the To-do page** searches to-dos: once = the list you are looking at, pressed again = all to-dos; picking a hit opens its list and flashes the item.
- **Quick to-do: Enter always asks "where"** first (the place you used last – or the Inbox – is highlighted, Enter again saves, or type a few letters). Alt+1…5, chip click and Ctrl+Enter work as before. (This replaces the v0.37 behaviour where Enter saved straight away.)

## v0.37.0 – quick to-do, moving groups, "By kind" options

- **Quick to-do** (**Alt+T** in the app; in the desktop app also **Ctrl+Alt+Shift+T** from anywhere, in its own small always-on-top window – change it with `todoHotkey` in `config.json`, `""` turns it off). Type the thought first. The line under the box shows where it goes (Inbox, or "Session 14 prep › Music"). **Enter** saves and keeps the box open for the next one (same place), **Shift+Enter** is a new line, **Ctrl+Enter** saves and closes, **Esc** closes.
- Choosing the place: **Tab** opens a search over every list, group and sub-group – a few letters of each part are enough (`s14 mu`), places you use a lot come first. The last five places are chips: **Alt+1…5** or click. The last place stays selected for 30 minutes, then the Inbox is the default again; opened from the To-do view it starts in the list you look at.
- **`!`, `!!`, `!!!`** at the end of the text raise the priority by that many steps (shown live as ▲ in the box). A trailing `?` is an open decision, a trailing `:` a header, pasting several lines makes one to-do per line. Press **Alt+T again** to link the page that is open in Kodex.
- **Move groups of a list** by dragging the group header: onto the middle of another group = nested inside it, onto its upper / lower edge = before / after it, onto "＋ Group" = back to the top level. The items and sub-groups go along. **Group menu › Colour…** colours a group freely (sub-groups follow their parent unless they have their own); the template editor has the same colour row under the outline, and lists made from a template get the colours.
- **By kind** got a bar of options (kept in the browser): *Group by* **Kind / List / Nothing – by priority** (one list ordered by ★ and priority whatever the kind); *Only* **▲ high priority**, **★ now**, **⚡ quick**, **📅 due within 7 days**; *Include* **Later**, **Inbox** and a picker for which kinds to show. **Reset** clears it.
- Template editor: clicking in the outline no longer scrolls the view back to the top.
- Fix: the capture window keeps its `?mode=` parameter when the server sets the access cookie.

## v0.36.0 – priority steps for to-dos

- Every to-do can be **raised or lowered in steps** (three up, three down, normal in the middle) – no need to compare it with the rest of the list, just "this should be higher". Hover an item and press **▲ / ▼**, or press **Alt+↑ / Alt+↓** while editing it (Alt+Shift+↑/↓ jumps to the top / bottom step). The row shows ▲▲ (orange) or ▼ (blue) and lights up where it lands.
- A group always reads top to bottom as "what to do first": ★ (now) first, then the raised steps, then normal, then lowered; items of equal step keep your own order. Headers stay where they are and split a list into stretches; indented items stay under their parent. **Later** stays folded away, as before – ★ and Later are the two extremes outside the steps.
- Dragging an item next to another one takes over that item's step. **Pick one for me** favours higher steps; **By kind** sorts by ★ / step too.
- Stored as `prio` (−3…3) on the item; normal items store nothing.

## v0.35.0 – multiline, formatted to-dos

- A to-do can have several lines: **Shift+Enter** starts a new line inside it, **Enter** still finishes it and opens the next one (Ctrl+Enter ticks it). While you edit, an item is the same compact editor as ideas and pages: **bold / italic / colours / links, bullet and numbered lists, toggles, `/` blocks, `@` page links**. Inside a list, Enter continues the list (Enter twice leaves it).
- Shift+Enter in an "Add a to-do…" row creates the item and continues on its second line. Arrow up / down at the first / last line move to the neighbouring item. Pasting several lines still turns them into several items.
- Items that are just one plain line stay plain text (`text`); everything else is saved as a small document (`doc`) next to a plain-text version (search, the page panel, "By kind"). Page mentions inside a document link the to-do to that page like before.
- Template editor: double-clicking a group now really renames it (the first click re-drew the tree, so the browser never saw a double-click).
- Icons: NPC names = person, DC checks = d20, encounter Collections = route (the die is only for DC checks; 🎲 elsewhere is now a die), Timeline = an arrow from left to right with ticks (`:time-line:`).

## v0.34.0 – template outline editor

- The groups of a template are now an outline (tree): click to select, Ctrl/Shift-click for several, double-click to rename. **＋ Add** adds a sub-group to the selected group (nothing selected = a top-level group); after naming it the parent stays selected, so pressing Add again makes the next sibling.
- Drag a group onto another to nest it, onto the upper / lower edge of a row to put it before / after. Tab / Shift+Tab indent and outdent.
- Copy / Paste (buttons or Ctrl+C / Ctrl+V) copy several groups with everything inside into another group (or another template), same names, new ids. Delete asks when sub-groups would go.
- Work kind and "leave out by default when creating a list" are set for the selection in the panel below the tree (no more pull-downs per row). New list dialog starts such groups unticked.

## v0.33.0 – icons instead of emoji

- The interface uses an icon set (Tabler Icons, MIT, restyled: thin sharp strokes, cyan gradient from `--icon-1` / `--icon-2`). Sidebar icons follow the text colour; colours that are already set (work kinds, lists, section roles) are kept.
- Emoji written in UI strings are swapped automatically (`renderer/icons.js`, table in `renderer/iconmap.json`); `:name:` shortcodes work too (`:kurator:` = the Kurator app icon, `:d20:` = a custom D20). Text in the editor, inputs and a page's own emoji icon are never touched.
- Big icons (`icoBig`) get a soft light at the lower edge of the lines. Add icons: edit `iconmap.json`, run `node scripts/gen-icons.js <tabler>/icons/outline`.
- `THIRD-PARTY-LICENSES.md` holds the Tabler licence.

## v0.32.0 – nested sub-groups

- Template editor shows the groups as a tree: ＋ adds a sub-group inside any group (up to 5 levels), ↑ ↓ reorder, ✕ removes a group with everything in it. A sub-group without its own work kind takes its parent's.
- New list dialog shows the tree as a nested checklist; unticking a group leaves out everything below it. "＋" on a group inside a list adds a sub-group at any level.
- Deleting a group in a list moves its items and sub-groups one level up (sub-groups no longer lose their items).

## v0.31.1 – template editor fixes

- Template editor: any number of sub-groups per group (one field each, ＋ / ✕); edits are saved while typing.
- Fix: editing several groups of a template in a row lost the earlier edits (the editor worked on a stale copy), so "New list" showed the old default groups.

## v0.31.0 – to-do lists

- New **To-do** view (sidebar) with an Inbox and any number of lists. A list is a goal with a finish line: it follows a **session date** (or its own date) and archives itself only when its last open task is ticked.
- **Templates** (Session prep, Dev, World building, Crafting, Quick) with optional groups and sub-groups; build and edit your own, plus the **work kinds** (lore, music, SFX …) that colour each group.
- Type fast: Enter = next, Tab = indent, `@` = link a page, trailing `?` = open decision, trailing `:` = header. Paste a messy list and it becomes items.
- Focus mode (★ now), Quick wins, later-fold, "show more" — less overwhelm.
- **Calendar** in the top bar: days until the next session, to-do days, session dates (purple). On start, lists past their date ask "Have you done that?".
- To-dos that link a page show up on that page; checkboxes written in pages are collected under "Checkboxes in pages".

## v0.30.0 – block links, remove formatting, exe build

- **Remove formatting:** the `T×` button in the selection toolbar turns the selection back into plain text.
- **Links to a block:** open the ⋮⋮ menu of any paragraph / section / list › *Copy link to this block*, then paste the link anywhere in a text: it becomes a chip "Page › block text". Or type `/` › *Link to a block of this page…*. The link finds the block by a hidden id, so it keeps working when you move the block, turn it into another type, or even move it to another page. Duplicating a block does not copy the id.
- **Windows exe:** `Build EXE.bat` builds a one-file portable `.exe` into `release/`. On GitHub, the *Build Windows exe* workflow does the same on every push; push a tag like `v0.30.0` to get the exe attached to a release.

## v0.29.1 – drag every band, race / age from Kurator

- **Drag by the coloured band:** besides sections, now also embedded **location / NPC cards**, **synced blocks**, **timeline blocks / events** and the **🕰 timeline / 🎎 culture-lore links** (all linked blocks of one link move together). Hover the band – a grab handle appears – and drag; the line shows where it lands.
- **Kurator → Race and Age fields:** `profile.race` / `profile.age` of an imported NPC now fill the real **Race** (a Folk / Monster page with that name) and **Age** fields – before, the age only went into the Age section and the race nowhere. A race Kodex already has is never overwritten; a race without a page is kept as a "Race" property.

## v0.29 – dialog speakers, editing flow, linked history fixes

- **Dialog stays where it is said:** Alt+R on spoken lines makes a **Dialog section right there** – nothing is moved to the NPC's page any more. The section has a **speaker** (the chip at its top right): taken from the `Corvin:` line above the quote (that line is replaced by the chip), else the NPC of the page / card, else you are asked once. Click the chip to open, change or remove the speaker; an empty Dialog section shows **＋ Speaker** on hover. Lines of the same speaker that follow each other share one section.
- **Kurator gets the speaker:** every Dialog section with a speaker is exported as its own dialogue topic with `assignee` (see `handover/kodex-dialog-assignee-for-kurator.md`).
- **History links:** a title-first line (`Isolation: 1050-900 Jahre zuvor`), `200 - Heute`, `900 Jahre - 650 Jahre zuvor` and blocks without any year are now linked and marked like the others. The link bar looks like an event block: **track colour, time, timeline · track, Edit**.
- **Selection toolbar:** ▸ toggle list, • bullets, 1. numbered, ☑ to-do, ❝ quote, H heading, ¶ text.
- **Several lines into a toggle:** select a line and the lines below it → **Ctrl+Shift+7** (or ▸): the first line is the title, the rest goes inside. **Tab** moves the selected lines / list into the toggle above them (list items join the list that is already there); a list under plain text is indented one level. Shift+Tab takes it back.
- **Collapsed toggles are one piece:** with the title of a collapsed toggle selected, copy / cut / Delete take the folded lines too.
- **Moving blocks:** a line shows where the block will land and at which level. Lower half of a section title = first line inside (a closed one opens); on the last line with the pointer left of the text = behind the section. **Ctrl+Shift+↑/↓** steps into and out of open sections.
- **Drag a section by its coloured bar** – with everything in it, nested sections too.
- **Gutter handle:** the + / ⋮⋮ of a line inside a section no longer jump away when the mouse moves to them.
- **Timeline ranges:** the Ranges row stays pinned under the axis, and every range draws a faint column down through all tracks.

## v0.28.2 – Alt+R / Alt+A fixes, Kurator topics, timeline

- **Alt+R fixed:** a page title with a hyphen (e.g. a Folk page) made the name search crash silently – that is why `Rasse: Ironborn`, `Corvin:` lines and selected dialogs did nothing. Fixed; a failure now shows a message, and the Alt+R menu has **Copy debug info (what Resolve sees)**. Dialog lines no longer vanish when you pick the speaker (and Ctrl+Z brings them back).
- **Alt+A with a selection:** the selected text moves **into** the new section and the section is placed at the first selected line.
- **Kurator import:** `topic:k_<id>` arrives as a real **dialogue topic** (toggle in the Dialog section) and `beat:k_<id>` as a **section**, both with the Kurator `title`. The id stays the stable link, so sending again updates the same item.
- **Timeline – track rows** have a very faint tint of the track colour (15 %); events stay 50 % darker.
- **Timeline – "With text"** cards grow with their text (title never cut). Very long text fades out after a limit; the small **▸ arrow next to the track name** opens every event of that track in full (and ▾ folds it again; remembered).
- **Timeline – history is exact:** a range is drawn to scale at every zoom – a bar on the card's top edge is always exactly *years × pixels per year* wide (the card itself is never narrower than readable). The tooltip shows the length in years. Dragging keeps the same rule, and **Ctrl+wheel zooms around the cursor**.
- **Timeline – year readout:** hovering shows the year under the cursor; **click** pins a 📍 marker with the year (× removes it).

## v0.28.1 – fixes

- **History written as toggles:** a toggle whose title is the time line (`980-900 Jahre - Druck`, bullets / quotes folded inside) is one entry: the title gives time range and title, everything inside is the event text. The whole toggle is marked (bar + chip "In timeline · 980 years ago → 900 years ago").
- **Alt+R on a dialog scene:** lines like `Corvin:` followed by a quote are a script – the names become mentions and the quotes stay. Select only the quote(s) and the line moves to the speaker's Dialog (no question when the line above names the NPC). Part of a quote line selects the whole quote. Closing the "Whose lines are these?" menu no longer blocks the next Alt+R.
- **`Rasse: …` that is not in the library:** Alt+R offers to create the Folk page (or pick another one) – works inside nested cards too.
- **Track colours:** events are filled with their track colour, 50 % darker.

## v0.28 – live-linked History / Culture text

- **Multi-line History entries:** select a time line **with the lines below it** (`980-900 Jahre - Druck`, bullets, paragraphs, images …) in a History section → right-click → **Add to timeline…**. It becomes **one event**: time/range read from the first line, the rest of that line is the title, everything below keeps its formatting as the event text. Several time lines in one selection become several events. (A single paragraph with several years in running text still gives one event per span.)
- **Where it goes:** **History lanes** (grouped by page type, shown with *Show history entries*) **or a track** of the timeline. The track named like the page (or pointing to it) is preselected; otherwise pick one or create a track named after the page.
- **Live link:** the marked lines get a coloured bar and a **🕰 In timeline** chip. Editing that text on the page updates the event (time, title, text) – the page is the source. Click the chip to open the event or **Unlink**. Changes made on the event side stay until the text on the page changes again.
- **Culture lore keeps its formatting:** **Mark as Culture Lore…** takes the lines (blocks) you selected as they are – lists, bold, images – shows them in the dialog and in the Lore page, and keeps them linked (**🎎 In culture lore** chip). Whole blocks are marked, not half paragraphs.
- **Race / Age in cards:** `Rasse: Stormborn` / `Alter: 35` typed in an NPC page card are resolved too (the card's NPC gets the race and age).
- **Restart:** the desktop app uses a stable local address per workspace, so open tabs, cursor and scroll position are restored after a restart (they were lost when the address changed every start).
- **Thumbnails:** a page without an emoji shows its **cover image** as the small picture next to its name (mentions, sidebar, cards, lists, pickers); the default page icon only appears when there is neither.

### Online sync

Keeps this campaign and its copy on your Kodex website in step. Manual and local-first: nothing is sent or fetched until you press **Sync now** (sidebar › Online sync). At start-up (and when the computer comes back online) a notice tells you when something is waiting on either side.

1. **Server:** upload the new `kodex` folder (it contains `sync.php`). Put a key into `kodex-config.php` next to `_lib.php`: `'sync_key' => '…'` (copy `kodex-config.sample.php` if you have no config yet).
2. **Desktop:** Settings › **Online sync** › *Generate key* (it shows the line for the config), then enter the address (`https://yoursite.de/kodex/`), **Test connection & save** (it lists the campaigns on the server and takes the only one automatically).
3. **Sync now** shows what will happen (changed here / on the server / on both, pictures and their size) and does it. The first run records the common state; it is safe when both sides are already identical.

How it merges: every file is compared with its state at the last sync. Only one side changed → that version wins. Both sides changed → a three-way merge: changes in different places of a page are both kept (blocks added at the same spot are both kept); if the *same* place was edited on both sides the newer page wins and **both versions stay in the page's version history** (and the dialog lists the page). Settings and lists (ideas, timeline) are merged item by item. A page moved to the Trash on one side is moved on the other; deleted here but edited there – the edited page comes back. Pictures and audio are only ever copied (never deleted). The sync key and server address live in `.sync/` of the workspace and are never uploaded. The website's own edits are covered too: sync bumps the server's revision, so an open browser tab is asked to reload.

## Kodex online (v0.22 – stage 1)
The same Kodex runs in the browser on your own web space (PHP only, no database, no Node.js on the server):
- `node scripts/pack-online.js` builds **`dist-online/kodex/`** and `astratera-kodex-online-v<version>.zip`. Upload the `kodex` folder next to your site's `auth.php` (→ `/kodex/`), then upload your campaign **folder(s)** into `kodex/data/workspace/` (e.g. `workspace/Campaign/codex.json`). Every folder with a `codex.json` is a campaign: one opens directly, several give a chooser (and **Switch campaign…** in the workspace menu). A `codex.json` directly in `workspace/` still works as a single campaign. Details: `online/README-INSTALL.txt`.
- **Login:** it uses the site's own login (session from `auth.php`); only users with `is_admin = 1` (or the names in `kodex-config.php`) get in. The API needs a per-session token, data and pictures are only reachable through `api.php` / `asset.php`.
- **How it works:** the browser loads the workspace once and runs the normal Kodex engine itself (`web/engine.js`, an in-memory file layer `web/shims/fs.js`); `fetch("/api/…")` is answered locally. Every change is sent to `api.php` a moment later (indicator bottom right: Saving… / Saved / retrying). Pictures load from `asset.php`. PHP only stores files, so nothing is ported twice.
- **Safety:** a revision counter stops a stale second tab or device from overwriting newer work ("changed in another tab – reload"); paths are whitelisted (no `..`, no dot files, no `.php`); backups of pages are kept like on the desktop (pictures are not backed up).
- **Not available online:** zip export, sending to Kurator folders, the workspace switcher (the desktop app has them). Two-way sync with the desktop workspace is the next stage – until then treat the online copy as the one you edit online, and do not edit the same data on the desktop at the same time.

## Timelines

**Search (v0.18):** Ctrl+K also finds **timeline events** (title and text, with their date) – *Everything* and a *Timeline events* filter; picking one opens the timeline and the event.

Sidebar › **Timeline**. A new workspace starts with two examples (any timeline can be deleted – right-click its tab or *Tracks…* › *Delete timeline…*); `+` adds more and asks **Years / Milestones / Cancel**.

- **Milestones** (like the campaign) – ordered steps in equal spacing (Milestone 1, 2, 3 …) with a draggable **playhead**: drag *▼ Today* onto the milestone the party has reached. That moves "today" (stored as `current`, the Kurator checkpoint hook).
- **Years** (like the universe history) – drawn **to scale**, counted **from now** (0 = now, `300 years ago`, `-300`, `in 5`). Zoom with `−` / `+` / *Fit* (or Ctrl+mouse wheel), double click an empty spot in a lane to add an event there.
- **Formatting is kept:** history lines turned into events (*Resolve selection → timeline event*) keep bold, bullet / numbered lists and the lines under them, and the lane cards in *Titles + text* mode show the lists as lists.
- **Types:** every event can be *Normal*, *👥 Player related* and/or *🗣 Rumor* (combine them). Player-related cards have their own tinted background, rumors a violet tint with a dashed border and italic title; icons show on the card.
- **Players:** *Players…* (or *Manage players…* in the event dialog) keeps a list of your players, each with a colour and optionally a page. Pick which players an event concerns – each gets a **coloured band on both sides** of the card (and a dot in the title row); no player picked = the whole party.
- **"Today" panel** (milestone timelines, button *Today*): lists the player-related items and rumors that are valid at the playhead, plus **Until today** – the most recent milestones before it – each with a **read** checkbox ("used at the table"; read ones turn darker). It is your checklist for what belongs into the session notes.
- **Colours:** tracks and single events have real colour pickers (palette + any `#rrggbb`); an event colour overrides its track.
- **Titles / With text** switches the lanes between compact cards and cards that show the beginning of each event's text.
- **Ranges…:** named stretches (an act, a war) shown as stacked bands at the top with start / end markers; overlapping ranges get their own row.
- **✎ Edit:** drag a card to move it (a milestone can also be dropped *between* two columns), drag its left / right edge to stretch or shorten it (a milestone becomes a range), drag a card into another lane to change its track; ranges can be dragged and stretched the same way.
- **Tracks** (lanes): the party, a faction, a person … *Tracks…* renames, recolours, reorders, links a track to a page. Removing a track moves its events to the first one.
- An **event** has rich text (`@` / `[[` links), a track, **linked pages**, a type and a colour. Click to edit, right-click for *Move the playhead here* / *Mark as used* / *Colour…* / *Delete* (with Undo). *Lanes* / *List* switch the view.
- **Events inside page text** (for history documents): `/timeline event (write it here)` inserts a block with a **title field and the full text right in the page** – type immediately; the *time chip* and **Edit** open the same dialog as in the timeline. `/timeline event from a timeline…` adds an existing event. Both keep the event in the timeline (the block is a view of it); `⋯` › *Remove this block* leaves the event, *Delete the event…* removes it. **`/sort timeline events by time`** reorders all event blocks of the current section (or page) chronologically; the other content stays in place. Event text is found by search on the page.
- `/timeline: events linked to this page` is the older list block (*show: all timelines / one timeline* only filters what is listed).
- Stored in `timelines.json` (rolling snapshots in `backups/timelines/`); helpers in `src/timeline.js` (`milestonesForExport`, `validNow`, `untilToday`, `eventBlocksOf` are the hooks for Kurator).

## NPC names

Sidebar › **NPC names**: a pool of names grouped by **Folk** (the pages of type *Folk*). Add many at once (one per line or comma separated) under a folk, filter by folk chip, mark a name as *used* (it greys out and remembers where), edit or delete. On any page `Alt+N` (or `/npc name`) opens a small picker: on an NPC page the **folk of the NPC is preselected** and only unused names show; `Enter` inserts the name and marks it used, `Shift+Enter` sets it as the page title, and a typed new name can be added on the spot. Stored in `names.json`.

More on the Names page (v0.12):
- **Collect from pages** – every NPC page title becomes a *used* name of the folk the page is related to (an existing unsorted name of that spelling is moved into the folk, names whose page was deleted are set free again). It shows what it would do before it does it.
- **Suggest names** – new names that sound like the ones the shown folk already has (offline character n-gram model, `src/nameGen.js`, no network). Click a name to add it, *More* for the next batch, *Add all*. Needs at least five names to learn from.
- **Select** (or `Ctrl+click` on a name) – mark several, then *Mark used / unused*, *Move to folk…* (duplicates in the target are merged) or *Delete*.
- **Import / export** – the add box understands `# Folk` headings (and a CSV with `folk,name,note,used` header); *Export ▾* copies the list as text with the same headings or saves `.txt` / `.csv`. A heading without a Folk page goes to *Unsorted*.
- In the picker, **🎲 Random** or `Alt+D` highlights a random unused name (of the shown folk); `Enter` inserts it.

## Page cards (an NPC or a place inside a location page)

`/page card (show a page here)…` puts any page into the current one as a **card**; `/npc card (new NPC in this page)…` asks for a name, creates a real NPC page (with *Location* set to this page when it is a place, so she shows up under *Here* / in the Atlas) and puts its card in, ready to write.

- A card holds only a reference – **the text always lives in the real page**, so what you type in a card is saved into that page (and the other way round: a side peek or tab of the same page follows live). Rename the page in the card's title field; the page keeps everything else.
- **Name · Summary · Full** (buttons in the card, or the arrow): *Name* = header only (icon, name, type, `CR · AC · HP` when the page has a stat block), *Summary* = the short text, read-only (the Summary section, else Description / Appearance, else the first loose paragraphs; hidden sections are never used), *Full* = the whole page, editable right there. The mode is stored on the card.
- `Open page` (or `⋯` › new tab / side peek), `⋯` › *Remove the card (the page is kept)* – with Undo. Removing a card never deletes the page.
- **Cards nest** (v0.14): a card in *Full* mode shows the real page, and that page can hold cards of its own – up to 4 levels. A card never shows a page that contains it (it says so instead), so nothing recurses. The host page counts as a backlink of the card's page and is found by searching the card's name.
- Helpers: `src/pagecard.js` (`summaryOf`, `factsOf`) – the Kurator export can expand cards with them.

### Location cards – write a whole place on one page (v0.14)

`/location card (new place inside this page)…` asks for a name, creates a real place page *inside* the page you are on (the Atlas hierarchy `placeParent`: a city gets a district, a district a venue …; change the type on the card's page) and puts its card in, in Full mode. Inside that card you write the place's text and use `/npc card`, `/page card` and `/location card` again – **the page you are typing in decides where things belong**: an NPC card made inside the *Hospital* card gets *Location = Hospital*, a location card inside it becomes a part of the Hospital, and so on.

```
Liminal Gate            (text)
└─ card Hospital        (a place inside the Gate)
   ├─ card Doctor       (NPC, located in the Hospital)
   └─ card Patient Room (a place inside the Hospital)
      ├─ card Doctor    (the same NPC, also present here)
      └─ card Nurse
```

- `/page card` with an existing place makes it a part of the page it is shown on **when it has no place of its own yet** (with Undo); otherwise only the card is added and a toast says where the place lives in the Atlas.
- The Kurator export reads exactly this structure: a place shown as a card is a sub-place of the page it is on (its Atlas parent wins when it is in the package; when it lives elsewhere the card wins and the export lists a warning), an NPC shown as a card is **present here** in every place that shows its card (`presentHere` per location, `presentIn` per NPC), so Kurator builds its locations with the right *Who is here*.
- Removing a card removes only the reference; the page and its place membership stay.

### Item cards (v0.15)

`/item card` writes an **item** (or artifact, material) straight into a place or NPC page, like a location or NPC card. The item has its own page, but **in Kurator it is not an entity**: it is exported as a *section* of the place (`beat:i_<slug>`) or a *dialogue topic* of the NPC (`topic:i_<slug>`), with the item's title as the label.

- Made on a place page, the item gets that place as its Location; made inside an NPC card it belongs to that NPC (no place relation).
- Items never become residents or sub-places of the package. An item without any text is skipped (with a warning); a hidden item section follows the "include hidden sections" option.
- Back from Kurator: a plain item (text only) can be taken / added / written as note / skipped and the item page's own text is rewritten (a snapshot is kept first). An item with a stat block, images or other special blocks only offers note / skip (default: skip), so nothing is lost.
- The `summary` of a package now comes only from a real **Summary** section.

### Line breaks and the NPC page text (v0.14.2)

- A **line break (Shift+Enter) travels exactly**: in sections and list items as a Markdown break (two spaces + newline), in the `summary` as a plain `\n` (a new paragraph = blank line), and in the one-line card reference of a page text (`**Name** – first line  ⏎ second line`) – before v0.14.2 the summary and the card line were flattened into one line. Coming back, a single newline in Kurator's text becomes a line break again.
- **The page text of an NPC** (`note:body`: everything not in a section, toggle topic, card or stat block; quotes are dialog) is no longer info-only: Kurator's version can be taken (replaces that loose text where it started, sections stay), added under a rule, or kept as a *From Kurator: Page text* note. On locations the page text is part of the combined `description`.
- **The review dialog explains an empty import:** when everything is info only (race, presence …), unchanged, or set to Skip, a note says so, the footer reads *Nothing to apply* and Apply is greyed out (it was only dimmed before). Info-only rows say why.

### Toggle lists → topics / sections (v0.14.1)

A toggle **without a section role** ("Ask about the wreck", "The cellar") is exported on its own instead of disappearing into the page text:

- **NPC page → dialogue topic** `topic:t_<title>` (also toggles written inside the Dialog section; `topic:dialog` keeps the rest of that section).
- **Location page → section (beat)** `beat:t_<title>`.
- The target carries `title` (the toggle's title) and `toggle: true`; the key is stable (`t_ask-about-the-wreck`, doubles `-2`, ASCII). Empty toggles are skipped, other page types are unchanged. Toggles with a role (Secrets, Rumours …) work as before; **Detect sections** turns titled toggles into roles if you prefer that.
- Back from Kurator: an edited `topic:t_…` / `beat:t_…` replaces (or extends) exactly that toggle's body on the page; a new topic made in Kurator (`k_…`) still arrives as a note “From Kurator: <title>”.

### Quotes are dialog (v0.14)

A paragraph that is one quotation – `"Ask the wreck."`, `„Frag das Wrack.“`, `“…”`, `«…»` – counts as **spoken dialog of the NPC whose page it is on**. Because a card holds the real page, a quote typed inside an NPC card belongs to that NPC without any extra marking.

- **Export:** loose quotes on an NPC page are not page text any more; they go into `entity.quotes` and are appended (as bullets, without doubles) to that NPC's dialogue topic `topic:dialog`, together with the Dialog section. `"Hello," she said.` or a quote inside other text stays narration.
- **Resolve selection** (`Alt+R`, right-click) on quotes: *move quotes to Dialog*. On an NPC page (also inside an NPC card) the lines go into its own Dialog section (created when missing); on any other page you are asked whose they are – the NPC card above is offered first, then the other NPC cards on the page, then any NPC. Already-existing lines are not added twice. If only a quotation inside a longer paragraph is selected, just that part moves.

## Resolve selection (right-click)

Select text and right-click (or press `Alt+R`; `Shift` + right-click keeps the browser's own menu):

- **Link names** – every title of a page in the campaign found in the selection becomes a page mention (case-insensitive, whole words, `Zorans` also finds *Zoran*). Titles shorter than 3 letters, the page itself, code and links are skipped; **titles that belong to several pages are skipped and listed** in the toast. One undo (`Ctrl+Z`) takes all links back.
- **History lines → timeline events** – a line that starts with a time (`200-300 Jahre`, `vor 300 Jahren: Der Riss öffnet sich`, `300 years ago – …`, `in 5 Jahren`, `10 years later`) becomes an event on your Years timeline. A **single line opens the event dialog** with time, range, title, details (names already linked) and this page prefilled – saving replaces the line with the event block, *Cancel* changes nothing. **Several lines** ask once, then create all events and replace the lines; lines below a time line become its details. Works inside lists too.
- *Timeline event from selection…* does the same for any text (time = now, set it in the dialog).
- **Quotes → Dialog** – a selected `"…"` line moves into the Dialog section of its NPC (see *Quotes are dialog*). `Alt+R` works in the editor that has the cursor, also inside a card.

## Deleting pages

Right-click a page in the sidebar (or the `⋯` that appears on hover) › *Delete…*. You see what goes with it (sub pages; places inside a deleted place become *unsorted*; ideas on the page move to the Inbox), the page goes to the **Trash** with an *Undo* toast. Sidebar › **Trash** lists deleted pages: *Restore* (sub pages come back with their parent) or *Delete forever* (asks first). Nothing is ever removed without that explicit step.

## Export to Kurator

Open a **location** and click *Export to Kurator…* (next to *Contains*; also in the Atlas header, the sidebar ⋯ menu and Home › Tools). The dialog shows what goes in – the place, the **places inside it** and the **NPCs located there** (plus pages shown as page cards on those places) – and lets you untick single pages, include other page types (monsters, items …) or leave out the sections that are hidden from players. On an NPC page the same button exports that page alone.

- **Send to Kurator** writes the package into your *Kurator inbox* folder (set it once under *Kurator inbox ▸* in the dialog, stored in `codex.json` as `kurator.inbox`; `kurator.mode` is `"folder"` or `"zip"`; optional `kurator.openUrl`, e.g. `astratera-kurator://import?file={file}`, is opened after sending so Kurator can react). **Save package (.zip)** and **Copy JSON** need no setup.
- **Timeline milestones as checkpoints are optional and OFF by default** (the checkbox starts unticked every time; a timeline and "only milestones linked to the exported pages" can be chosen).
- Format `astratera-kodex-export` v2 (additive to v1, see *Package v2* below) – `export.json` plus the pictures under `assets/` (same relative paths as in the workspace). Top level: `format`, `version`, `exportedAt`, `source`, `options`, `root`, `groups` (the places tree: `id`, `name`, `type`, `parentId`), `entities`, `assets`, `warnings`, and `checkpoints` only when switched on. One entity:

```jsonc
{ "id": "…", "kind": "npc",                 // location | npc | creature | item | faction | folk | ship | class | note
  "type": "npc", "name": "Mara Voss", "icon": "🧑", "tags": ["ally"],
  "summary": "Harbour master.",             // plain text, max 500 chars (only from a Summary section – nothing is derived from other text any more, so it never shows up twice)
  "location": { "id": "…", "path": ["Karthy Reach", "Hearthhold-47"], "via": null },   // where it lives ("card" when it was found through a page card)
  "parentId": null,                         // locations: parent place when it is part of the package
  "sections": [ { "role": "summary", "title": "Summary", "hidden": false, "markdown": "…", "text": "…", "link": "astratera-lore://open/…?section=summary&focus=0" } ],
  "body": { "markdown": "…", "text": "…" }, // the page text outside the sections
  "statblock": { /* Kurator characterCard.statblock */ }, "extraStatblocks": [],
  "props": [ { "name": "Age", "type": "number", "value": "41" } ],
  "cover": "assets/….png", "images": [], "mentions": [ { "id": "…", "name": "Joss", "inPackage": true } ],
  "links": { "lore": "astratera-lore://open/<workspace>/<id>?focus=0" } }
```

Markdown links to other pages look like `[Joss](kodex:<id>)` (ids match `entities[].id`), synced blocks are expanded, page cards become `**Name** – summary`, stat blocks are not part of the text (they are in `statblock`). Checkpoints: `{ timeline: { id, name }, current, scope, items: [{ id, title, rank, current, track, text, markdown, pages: [entityIds] }] }`.
Code: `src/export.js` (`planExport`, `buildPackage`, `packageZip`, `renderDoc`), `src/zip.js` (tiny zip writer), API `POST /api/export/plan`, `POST /api/export` (`format: "json" | "zip"`), `POST /api/export/send`.

### Package v2 (v0.13) – what is added

`version: 2`, `schema: 2`. Everything from v1 stays; new per entity: `kuratorId` (when the page was imported from / pushed to Kurator before), `updatedAt`, `profile {race, age}` (race from the *Folk* relation, age from the Age section/prop), `image {file, kind, path}`, `sections[].hash` (sha1 of the section markdown), for locations `location.children`, `presentHere` (NPCs directly in the place) and `presentHereDeep` (including sub-places), and **`targets`** – the page already cut into Kurator's slots:

```jsonc
"targets": {
  "summary":          { "markdown": "…", "hash": "sha1…" },
  "profile.history":  { "markdown": "…", "hash": "…" },
  "note:secrets":     { "markdown": "**Secrets**\n…", "hash": "…" },   // notes start with **Title**
  "topic:dialog":     { "markdown": "…", "hash": "…" },
  "beat:rumours":     { "markdown": "…", "hash": "…" },
  "statblock":        { "value": { /* Kurator characterCard.statblock */ }, "hash": "…" },
  "description":      { "markdown": "…", "hash": "…", "combined": true }, // description + body + atmosphere
  "presence":         { "value": { … }, "hash": "…" }
}
```

Both tools merge against the same base text, because the hash is computed by Kodex. New in v0.14: `entity.quotes` (loose spoken lines of an NPC), `entity.presentIn` (the places an NPC is present in – relations and cards), and sub-places that were written as location cards (see *Location cards*). Stat blocks now carry structured `skills` (`{Perception: 1|2}` when the listed bonus equals ability mod + proficiency / expertise) and `skillOverrides` (`{Name: bonus}` for everything else). Assets are `[{ src, path? }]`. The mapping lives in `src/kuratorMap.js` (role ↔ key) – roles it does not know travel as notes.

### Import from Kurator (review → merge → apply)

Kurator sends a package `astratera-kurator-export` (`{format, app, exportedAt?, source{campaign{id,name}} | context{campaignId,campaignName}, entities:[{kuratorId, kodexId|null, kind, name, summary?, profile?, statblock?, targets:{key:{markdown|value, hash?, base? (a sha1, or the old text), baseHash?, title?}}}]}`; keys Kodex has no section for (`topic:k_…`, `beat:k_…`) come in as a note “From Kurator: <title>”). Nothing is applied silently: the sidebar shows **⇄ From Kurator (N)**, the **review dialog** lists every entity and every slot as a three-way diff (*base* = what was last exchanged, *Kurator*, *Kodex*) with a status:

| status | meaning | default |
|---|---|---|
| new | Kodex has nothing there | take |
| update | only Kurator changed | take |
| conflict | both changed | **keep Kodex** (skip) |
| same / kodex | nothing to do / only Kodex changed | – |
| read only | e.g. the loose page body, race, presence, the combined location description | – |

Choose per row (*Take Kurator*, *Keep Kodex*, for combined rows *Both* / *As note*), then **Apply** – a snapshot is taken first, so every page can be rolled back from its history. New entities become pages (NPC / location) with `external.kurator = {id, campaignId, campaignName, importedAt}`; unknown roles go into a *Notes* section titled *From Kurator: …*. *Decide later* keeps the package in the queue. Code: `src/kuratorImport.js` (`planImport`, `applyImport`), `renderer/views/kuratorReview.js`.

### Live link ("Push to Kurator" / "Push to Kodex")

While running, each app writes a small **endpoint file** `<endpointsDir>/<app>.json` (`%APPDATA%\Astratera\endpoints`, else `~/.config/astratera/endpoints`; override with `ASTRATERA_ENDPOINTS_DIR`) containing `{app, apiVersion: 1, port, token, pid, startedAt, context}`. Kodex reads `kurator.json` the same way; if Kurator is running, the export dialog shows **Push to Kurator** and the pages show **Open in Kurator**.

Kodex' own loopback API (127.0.0.1 only, Host/Origin checked, `Authorization: Bearer <token>`):

- `GET /astratera/v1/ping` – `{app, apiVersion, version}`
- `POST /astratera/v1/import` – body = an `astratera-kurator-export` package (JSON only, otherwise 415) → `202 {importId, status: "pending-review", counts, message, ids: {}}`; it lands in the review dialog and brings the window to the front. `ids` is empty because the user decides first – the final `{kuratorId: kodexId}` map is in `GET …/import/<id>` once it is applied
- `GET /astratera/v1/import/<id>` – `{importId, status: pending-review | applied | cancelled, report, ids}`; once applied `report.entities[{kuratorId, kodexId, …}]` and `ids {kuratorId: kodexId}`
- `POST /astratera/v1/open` – `{kodexId | kuratorId, section?}` focuses a page

A push **never applies anything on its own**. Fallback without a running partner: *Send* writes `<name>.part`, renames it, then creates `<name>.ready` as a sibling marker (the watcher renames handled markers to `.ready.done` / `.ready.error`). Kodex scans its own inbox every 5 s (`kurator.returnInbox`). Code: `src/live.js`, routes `kurator/*` in `src/server.js`.

*Not tested in the sandbox:* the Electron shell (focus on push, `astratera-*:` protocol hand-off, downloads) – the logic is covered by `kuratorLive.test.js` and `kuratorReview.e2e.js`.

## Encounters (v0.16)

The sidebar has an **Encounters** category with **Battle** and **Traveling** (Library, Collections). These pages are left out of the Pages tree and the Types list.

- **Battle** (page type *Battle*): *New battle*, then **＋ Add creature…** from a monster / NPC page that has a stat block **or stat properties (AC, HP, CR … – imported bestiary pages)**, from a preset, or blank. Each creature keeps a snapshot of its stat block (↻ updates it from the page, ↗ opens it); ▸ unfolds the card. The block shows the XP of the fight and a difficulty tier (Low / Moderate / High / Over budget) for the party size and level you set – an approximation of the 2024 XP budget. A battle is an ordinary page otherwise (tactics, terrain …). **Battles are not exported to Kurator.** `/battle card` writes a battle straight into another page – e.g. into a travelling encounter.
- **Run the fight (v0.18):** **▶ Run battle** at the bottom of a battle block rolls initiative for every creature (d20 + the stat block's initiative; several of a kind are numbered) and switches to the run view: creatures sorted by initiative, **▶ marks whose turn it is** (click the marker to jump), **Next turn ▶ / ◀** move on and count the **round**. Per combatant: initiative (editable), AC, **current / max HP** with a bar, **− / + / T** for damage / healing / temporary HP (type a number, Enter = damage; temp HP soak damage first), **condition chips** (2024 conditions or free text) and the stat block (▤) right in the row. Defeated monsters are greyed out and skipped; player characters at 0 HP keep their turn (death saves). **＋ Combatant** adds your party members or late arrivals (name, initiative, optional HP); **🎲 Initiative** re-rolls the monsters; **End battle** returns to the creature list. The fight is saved in the page (it survives a restart) and works in **read mode**, too. Battles still never go to Kurator.
- **Library** (page type *Travel encounter*): every travelling encounter is a normal, **empty** page with chips for **default properties** – *Environment*, *Danger*, *Time of day* (Settings › **Encounters** edits the list: one `Name: option, option` per line, `*` after the name = several choices; *Reset* brings the defaults back). They are saved as page properties, shown as columns, usable in *Group by* in the library and as filter chips in the collection's *Add from library…* picker (no template sections – a template can still be set in Settings › Sections; add NPC / location / item / battle cards, dialog, quotes like anywhere). The list is the usual type browser: group by tag, search, table / gallery / list.
- **Collections** (page type *Encounter collection*): the **builder**. Above the list a **🧭 Route** says where the journey goes: a start, an end, places in between (*＋ Via*, ⇄ swaps) – each a place page or just a typed name – and a note (distance, days). Route places are linked to the collection, so it shows up on those places; the route is a column in the collections table and part of `encounterCollections[].route` in the export. *Add from library…* (search + tag filter, several at once) or *New encounter* – the encounters get an index in order (↑ ↓ ✕). The die at the top follows the count: 4 → d4, 6 → d6 … , 3 → d6 (1–2 / 3–4 / 5–6), 5 → d10 (pairs), 7 → d8 *reroll 8*. **🎲 Roll** highlights the result. `/encounter collection card` puts a collection into a session page.
- **Export:** a travelling encounter exports like any page (*Export to Kurator…* in its Location row) with `kind: "encounter"`: sections as for a location (summary, description, beats, notes), NPC cards → NPCs present in it, place cards → locations tied to it (`encounterId`), items → sections. Exporting a **collection** brings all its encounters and `encounterCollections[]` with the die (`label`, `die`, `count`, `kind`) and each encounter's index and roll range (v0.18.1 adds `die` / `count`). Details for the Kurator side: `handover/kodex-v016-notes-for-kurator.md`. Code: `src/encounters.js`, `src/export.js`.

## Layout

```
electron/main.js        desktop shell (local server, single instance, astratera-lore:// links)
src/server.js           HTTP API + static files (127.0.0.1, token cookie)  – the UI only talks to this
src/store.js            plain-file workspace, atomic writes, rolling snapshots
src/editor/schema.js    document schema (shared by editor, importer, tests, future Kurator export)
src/export.js           Kurator export package v2 (plan / build / render / zip) – pure, works on a workspace adapter
src/kuratorMap.js       Kodex role ↔ Kurator slot mapping, targets + hashes
src/kuratorImport.js    three-way plan / apply for packages coming from Kurator
src/live.js             endpoint files, loopback API, inbox markers
src/zip.js              tiny zip writer
src/nameGen.js          offline name suggestions (n-gram model, seeded)
src/nameList.js         name list text / CSV import–export, "collect from pages" plan
src/synced.js           synced block helpers (references, expand) – shared with the future Kurator export
src/statblock.js        stat block data + maths (2024 layout, attack helper, text/Markdown) – shared with Kurator export
src/dcCheck.js          DC checks (Kurator's model): rules, package form, hashes
src/workspaces.js       recent workspaces, new, save as (copy), names
src/statText.js         stat block from text (D&D Beyond / book / Kodex text) + conversion of old Stats sections
src/timeline.js         timelines: events, ranges, tracks, ordering, layout helpers – shared with Kurator export
src/importer/           Notion HTML+CSV importer
renderer/               UI (TipTap/ProseMirror editor, sidebar, tabs, database views)
test/                   fidelity check + editor e2e
```

## Roadmap

1. ✅ Editor · 2. ✅ Notion import + fidelity report · 3. ✅ pages / sidebar / tabs / Ctrl+K / database views
4. ✅ Location hierarchy + Atlas (unsorted list, multi-select, side panel, tag wizard, residents view)
5. ✅ **Modular pages: sections with roles** (v0.4). heading → section, per-section "hidden from players" + player view and auto-detect on import came in v0.11; still to do: section templates editor in the UI
6. ✅ Ideas inbox (rich text, kinds, `Alt+I` tap = Inbox / double tap = this page, side panel, global hotkey) and ✅ synced blocks with safe deletion, handles, history, unsync everywhere (v0.6/v0.7); page delete + Trash
7. ✅ **Stat blocks** (2024 layout, Villager default, attack helper, copy / import from properties) and **timelines** (v0.8) – v0.9: stat blocks merged into the Stats section + Kurator format, timeline playhead / types / today panel / ranges / edit mode / event blocks in text, idea groups
8. ✅ Kurator export (v0.12, package v2 + import/review/merge + live link v0.13; location + sub-places + NPCs, sections by role, stat blocks, pictures, optional checkpoints) + `astratera-lore://open/<workspace>/<pageId>?section=<role>&focus=0`; the Kurator-side importer is being built in the Kurator project
9. Own-server sync, player-safe subset

Done since: ✅ NPC name list, ✅ player colours / bands on timelines, ✅ resolve selection (v0.10), ✅ heading → section, hidden from players + player view, auto-detect on import, ✅ page cards (v0.11), ✅ name list: collect / suggestions / bulk / import–export / random (v0.12), ✅ Kurator interface: package v2, import with review, live push both ways (v0.13), ✅ location cards (nested), quotes as dialog (v0.14).

Later:
- **Optional AI helper** (asks on first start, off by default): random NPC names by race, spelling check, "give this NPC a stat block for a strong mage", "find all sections on this page and convert them into real sections"

Smaller ideas: Notion zip import, column resizing, saved tab sets, map positions and road distances in the Kurator export, stat block presets (more creatures), weather / random event rolls for travel, map pins on the player view.
