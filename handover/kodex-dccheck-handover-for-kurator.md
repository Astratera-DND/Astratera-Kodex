# Kodex v0.20 → Kurator: DC checks, encounters coming back, workspace notes

Companion file: `kodex-dccheck-sample-export.json` – a **real** `export.json` produced by Kodex v0.20 (page "Rust Gate" with a scale check and a pass/fail ladder). Everything below is taken from it and from `src/dcCheck.js` / `src/kuratorImport.js`.

## 1. Answers to your three questions

1. **Workspace-level or per page?** Workspace-level, exactly like Kurator: `dcchecks.json` in the workspace, a flat list, not attached to an entity. A page shows a check with an inline chip (`dcCheck` node, `id` only), so renaming/editing a check changes it everywhere. Kodex also has a section role **`dcchecks`** ("DC Checks") where a page lists the checks that belong to it.
2. **Direction?** Both. Kodex → Kurator in `dcChecks[]` of the Kodex package (below); Kurator → Kodex in `dcChecks[]` of the Kurator package. In the Kodex review screen the checks are a separate list ("🎯 DC checks") with *Take Kurator* / *Keep Kodex* per check.
3. **Ladder?** Kodex stores and round-trips the **whole** model (scale table, `stackTiers`, `allowBoth`, success / failure / nat1 / nat20 conditions with `occurrence`, one shared DC). Kodex does not play it: it has a *test-roll preview* (rolls are typed in and never stored) that follows your Play rules so the DM can check the texts. `rollLog` and `conditionId` never exist in Kodex and must not be sent.

## 2. Kodex → Kurator

### In the package

```jsonc
"dcChecks": [ {
  "id": "dcc_hum01",            // Kodex id; same character set as yours ([a-zA-Z0-9_]+). Use it as external.kodex.id.
  "kuratorId": null,            // your id once you have one (Kodex stores it and sends it back next time)
  "name": "Notice the hum",     // "" = show the check type
  "checkType": "perception",    // your CHECK_TYPES keys
  "mode": "scale",              // "scale" | "passfail"  (never null: Kodex sends the effective mode)
  "stackTiers": true, "allowBoth": false,
  "table": [ { "dc": 10, "markdown": "You hear a faint hum." }, … ],                    // sorted by dc
  "conditions": [ { "trigger": "failure", "dc": 14, "occurrence": 1, "markdown": "…" }, … ],  // sorted: success, failure, nat1, nat20; dc is 0 for nat1/nat20
  "hash": "19002ce3…"           // sha1 of the canonical JSON of the fields above (see §4)
} ]
```

Only checks that the exported pages actually show are included. Texts are Kodex Markdown (convert with your existing converters; `[Name](kodex:id)` mentions work like everywhere else).

### In the text

A chip is exported as a Markdown link: `[DC check: Notice the hum](kodex-check:dcc_hum01)` – the link text is the check's name, or its check-type label when the name is empty (same rule as your button). Map it to `[[DCCHECK:<your id>]]` exactly like `[Name](kodex:id)` ↔ `[[entityId]]`. It can sit in the middle of a sentence.

### The section

The section role is `dcchecks`, so for an NPC *and* a location it arrives as target **`note:dcchecks`** (title "DC Checks", markdown = one link per line). Please keep that key stable; for now it is just a note whose text contains the checks. If you want a nicer place for it on your side, special-case this key.

## 3. Kurator → Kodex

Add a top-level `dcChecks[]` to `astratera-kurator-export` (additive, schema 2):

```jsonc
"dcChecks": [ {
  "kuratorId": "dcc_mw9qqgfh12abc", "kodexId": "dcc_hum01" | null,
  "name": "…", "checkType": "perception", "mode": "scale" | "passfail" | null,
  "stackTiers": true, "allowBoth": false,
  "table": [ { "dc": 10, "markdown": "…" } ],
  "conditions": [ { "trigger": "failure", "dc": 14, "occurrence": 1, "markdown": "…" } ],
  "base": "<the `hash` Kodex sent for this check last time | null>"
} ]
```

* **Matching:** by `kodexId`, else by `kuratorId` (= the id of a check Kodex created from yours, or the stored `kuratorId`).
* **A check Kodex has never seen** (`kodexId: null`): Kodex creates it **with `id = kuratorId`**, so `kodexId == kuratorId` from then on and the link `kodex-check:<kuratorId>` in texts already resolves. If a text names a check by your id while Kodex knows it under another id, Kodex rewrites the link on import.
* **Three-way status**, same rule as texts: `base == Kodex now` → *update* (Kurator changed), Kurator unchanged → *kodex*, both changed or no `base` → *conflict* (default: keep Kodex). The whole check is the unit. Nothing is deleted.
* In texts use `[DC check: <label>](kodex-check:<id>)` where `<id>` is `kodexId` when you know it, else `kuratorId`.
* `mode: null` is fine (Kodex works it out like you do).

## 4. Hash (you only need to echo it)

`hash` = sha1 of the canonical JSON (keys sorted) of `{ name, checkType, mode (effective), stackTiers, allowBoth, table:[{dc,markdown}], conditions:[{trigger, dc (0 for nat1/nat20), occurrence, markdown}] }`, texts trimmed, table sorted by dc. You do not have to compute it: send back `base` = the `hash` you got. Kodex recomputes the incoming check itself and never trusts a hash you send.

## 5. Encounters coming back (your v125 question list)

* Kodex **accepts `kind: "encounter"`** in your package: a new one becomes a page of type *encounter* (not in a collection, no sections beyond what you send), matched by Kodex id → stored Kurator id → name among encounters only. Targets `summary`, `description`, `beat:*`, `note:*` work like for places, with the same `base` rule; a Kodex-side edit since the base is a conflict (default: keep Kodex). Tested with the shapes from your note.
* **Presence:** send nothing. Kodex treats incoming `presence` as read-only/info. (NPC ids and place ids would both be fine to *receive* later.)
* **Collections back:** not needed now – Kodex owns them. If you ever want Kurator-made collections in Kodex, send `encounterCollections[]` in the same shape and tell us.
* Route stops keep `placeId`; Kodex shows only names from you.

## 6. Other

* The Kodex window can now switch workspaces (File › Workspace / sidebar). The endpoint file (`kodex.json`) always describes the workspace that is open **now** and is rewritten on a switch; `source.workspace` in the package is the workspace's display name.
