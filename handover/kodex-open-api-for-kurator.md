# Kodex ⇄ Kurator: "Open in Kodex" – what Kodex offers (v0.26.0; Push to Kodex v0.59.0)

Answers the four questions of the Kurator chat. Everything below is built and tested (`test/kuratorLive.test.js`).

## Discovery (unchanged, one addition)
`%APPDATA%/Astratera/endpoints/kodex.json` (macOS/Linux `~/.config/astratera/endpoints/kodex.json`) exists **only while Kodex runs** (removed on quit):
```json
{ "app": "kodex", "apiVersion": 1, "port": 51234, "token": "…", "pid": 4242, "startedAt": "ISO",
  "context": { "workspace": "Astratera", "workspaceDir": "C:\\Users\\me\\Documents\\Astratera Kodex" } }
```
**New: `context.workspaceDir`** = the workspace folder (absolute). `GET /astratera/v1/ping` returns the same `context`. Kurator should remember the last `workspaceDir` it saw – the file is gone when Kodex is closed.

## 1. `POST /astratera/v1/open`  (Bearer token)
Body `{ "kodexId": "<page id>" }` or `{ "kuratorId": "npc_…" }` (Kodex finds the page whose `external.kurator.id` matches). Optional: `"newTab": false` (default **true** = opens in a **new tab**), `"section": "history"` (scrolls to that section role).
- Found → **200** `{ "ok": true, "found": true, "id", "title", "type" }`; the Kodex window is restored + focused and the page opens in a new tab (within ~3 s at worst: the window picks the request up from a queue). **Since v0.55.2:** when that page is already open in a tab of the window that picks the request up, Kodex only switches to that tab instead of opening a second one (inside Kodex a page can still be opened several times; this is only for Kurator's open). `newTab: false` still opens it in the current tab.
- Not found → **404** `{ "ok": false, "found": false, "error": "no such page" }`.
- No token → 401. Bad JSON → 400 (`found:false`).

## 2. `GET /astratera/v1/pages?q=<text>&type=<npc|location|encounter>&limit=<n>`  (Bearer token, read-only)
```json
{ "workspace": "Astratera", "total": 2, "truncated": false,
  "pages": [ { "id": "…", "name": "Doctor", "type": "npc", "kind": "npc", "icon": "🩺", "kuratorId": "npc_77" | null,
               "path": [ { "id": "…", "name": "Rust Gate" } ], "pathText": "Rust Gate › Lower Ring" } ] }
```
- `type`: `npc` (npc, villain, player, monster), `location` (every place type: city, district, venue, region, planet, system, …), `encounter`, or any raw Kodex type (`city`, `monster`, `faction` …). Empty = all pages.
- `q`: case/accent-insensitive; every word must occur in the **name, the place path or the type**. Order: exact name, name starts with, name contains, rest; then A–Z. Empty `q` = everything A–Z.
- `limit` default 500, max 5000; `truncated` tells whether more matched.
- `path` = for a location its parents (outermost first, without itself); for an NPC the place chain of its (first) Location. `type` is the raw Kodex type, `kind` the Kurator-side category (`npc`, `location`, `creature`, `encounter`, `item`, `note` …).
- Picker line "Doctor · NPC · Rust Gate": `name · type · path[-1].name` (or `pathText`).

## 2b. `POST /astratera/v1/link`  (Bearer token) – set the `kuratorId` at pick time
Body `{ "kodexId": "<page id>", "kuratorId": "npc_…", "campaignId"?, "campaignName"? }`. Kodex stores `external.kurator = { id, campaignId, campaignName, linkedAt }` on that page, so "Open in Kurator" works from the Kodex page and the next export/import matches it.
- **200** `{ "ok": true, "id", "kuratorId", "changed": true|false }` (`changed:false` = it was already linked to exactly this entity).
- **404** `{ "found": false }` no such page · **400** missing ids · **409** the page is already linked to a *different* Kurator entity (`{ error, kuratorId }`) or that Kurator entity is already linked to another page (`{ error, kodexId, title }`) – nothing is overwritten.

## 3. Closed Kodex: read the workspace folder
`<workspaceDir>/index.json` is a JSON **array**, one entry per page (no documents), kept up to date on every save. Fields you need:
`id`, `title`, `type`, `icon` (emoji|null), `parentId` (page tree), `placeParent` (location tree: id of the parent place, or null), `places` (ids of the places the page is *located in*; the first one is "its Location"), `kuratorId` (only present when the page is linked to a Kurator entity; **new in index version 12**), `updatedAt`. Other fields exist (`tags`, `props`, `cover`, `map`, …) – ignore them. Place path: follow `placeParent` upwards from `places[0]` (NPC) or from the page itself (location); stop at a missing id or a loop.
`<workspaceDir>/index.version` holds the format number (currently `12`). Both files are derived: if `index.json` is missing or older than 12, read `pages/<id>.json` (`id`, `title`, `type`, `relations[{name:"Location",id}]`, `external.kurator.id`) – or just show "start Kodex" instead.
`codex.json` in the same folder holds the workspace name (`name`).

## 4. Does `astratera-lore://` start Kodex?
**Yes**, once the OS knows the protocol: Kodex registers `astratera-lore` as its protocol handler **every time it starts** (so it works after Kodex has been run once from the current install folder; if the folder is moved, start Kodex once more). When Kodex is closed the OS launches it, it opens its last workspace, then handles the link. When it is already running the link goes to the running window (no second instance).
Link: `astratera-lore://open/<workspace>/<pageId>?section=<role>&focus=0&tab=new`
- `tab=new` → new tab (default: the current tab); `focus=0` → do not steal focus; `section` optional.
- The `<workspace>` segment is currently **not used** to pick a workspace – the page must exist in whichever workspace Kodex has open; if it does not, Kodex shows a small notice and opens nothing.
- A link cannot tell you whether it worked. Use the live API (`/open`) when Kodex runs (you get found / not found), the link only as the "Kodex is closed" fallback (launch + open).

Suggested Kurator flow: `ping` → running? → `GET /pages` for the picker → `POST /open`. Not running → read `index.json` from the remembered `workspaceDir` for the picker → fire the `astratera-lore://` link.

## 5. "Push to Kodex": outline + insert  (v0.59.0, Bearer token)
Announced by `"features": ["page-outline", "page-insert"]` in `GET /ping` and in the endpoint file (older Kodex: no `features` → hide the button).

### 5a. `GET /astratera/v1/page/<pageId>/outline`
```json
{ "found": true, "pageId": "…", "title": "Gantry Market",
  "blocks": [ { "id": "b_1a2b3c4d5e", "type": "paragraph", "depth": 0, "text": "A market built into…" },
              { "id": "b_…", "type": "bullet",  "depth": 1, "text": "frying oil" },
              { "id": "b_…", "type": "dialog",  "depth": 0, "text": "Dialog: Rhex Calder" },
              { "id": "b_…", "type": "paragraph", "depth": 1, "text": "“Hello”", "section": "dialog" } ],
  "truncated": false }
```
- Reading order, at most **300** blocks (`truncated: true` beyond). `text` ≤ 600 characters, mentions as their label.
- `type`: `paragraph, heading, bullet (every bullet / numbered / to-do item), quote, code, table, image, callout, toggle, dialog, embed, audio, file, bookmark, page, database, synced, statblock, timeline, event, other`. `depth` = nesting (list level, inside a toggle / section +1). `section` = role of the section the block is in (`dialog`, `history`, `secrets` …), absent outside sections. Columns are looked through; rules and a toggle's title line are not listed.
- **Ids are persistent** (answer to question 1): every block carries a `bid` that is stored in the page file the first time it is listed (a plain outline writes the page without touching `updatedAt`). It travels with the block when it is moved, edited or turned into another type; a block split with Enter keeps it in the first half. An open editor gets the new ids at once, so an id you were given stays valid after the person keeps typing.
- Unknown page → **404** `{ "found": false }`. No token → 401.

### 5b. `POST /astratera/v1/page/<pageId>/insert`
Body `{ "after": "<blockId>" | "start" | "end", "markdown": "…", "source": "kurator", "requestId": "…" }` → **200** `{ "ok": true, "inserted": 3, "firstBlockId": "b_…", "lastBlockId": "b_…" }` (`inserted` = blocks added, nested bullets count; the two ids are in the next outline).
- **Insert only.** Nothing existing is edited, moved or removed. `updatedAt` is set.
- **409** `{ "ok": false, "error": "that block is not on the page any more" }` when the anchor id does not exist (deleted, or the page was rebuilt) – Kodex **never** falls back to the end; nothing is changed. Refresh the outline and ask again. **400**: empty markdown, `after` missing / not a string / over 80 characters, not JSON. **404** `{ "found": false }`: no such page.
- **`requestId`:** the same id for the same page within 10 minutes returns the first answer and inserts nothing again (safe to retry after a timeout).
- Markdown: the same reading as the Kurator import (`#` headings, `-` / `1.` / `- [ ]` lists with nesting, `>` quotes, tables, code fences, **bold** / *italic* / `code` / links). `[Name](kodex:<page id>)` becomes a real page mention; `[…](kodex-check:<id>)` a DC check.
- **Where the blocks go** (answers to questions 2 and 3):
  - after a **normal block** → directly after it, at its level;
  - after a **bullet** → if you send one list of the same kind (`- …` after a bullet, `1. …` after a numbered item) the items join that list right after that item (and its sub items); anything else (a paragraph, a heading, another kind of list) cuts the list after that item, the new blocks stand between the two halves (a numbered list goes on counting);
  - after a **nested bullet** → the same, cutting the outermost list;
  - after a **section / toggle / Dialog** (`dialog`, `toggle`) → after the whole section, outside it;
  - after a **block inside a section** (`section: "dialog"` …) → inside that section, right after the block. So yes: you can aim at a role section, either at its last block or at a block in it. There is no "insert as first block of the section": to put text at the top of a section use the first block inside it (the one listed right after the section with `depth` + 1) and the text goes after that block; an empty section has no block to aim at;
  - `"start"` / `"end"` = top of the page / bottom of the page (outside every section).
- **Page open in Kodex:** the blocks appear in the editor within about a second, whatever the person has typed and not yet saved stays, and **one Ctrl+Z removes the insertion** (the window shows a short notice). **Page closed:** the file is written directly. Both end in the same file.
- Typical flow: `ping` (features) → `GET …/outline` → person picks a block → `POST …/insert` with a fresh `requestId` → on 409 reload the outline.
