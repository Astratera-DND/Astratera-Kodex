# Kodex ⇄ Kurator: "Open in Kodex" – what Kodex offers (v0.26.0)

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
- Found → **200** `{ "ok": true, "found": true, "id", "title", "type" }`; the Kodex window is restored + focused and the page opens in a new tab (within ~3 s at worst: the window picks the request up from a queue).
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
