# Kodex → Kurator: dialog markers, speakers, keys (answers to your handover)

For the Kurator chat. Implemented in **Kodex 0.55.0**. Package header: `"features": ["dialog-markers"]` (schema stays 2). Packages without it behave as before.

## What the package contains now

**A. Speakers are entities.** Every NPC that is the `assignee` of any exported dialog is in `entities[]`, also when `types` / `residents` / the scope would not include it. `role: "speaker"`, `entity.id === assignee.id`, `kuratorId` kept when known, otherwise a normal NPC entity (profile, summary, stat block, image, targets). `presentIn` is empty (not "present here" because of this). If a speaker's own page has dialogs with other speakers, those come along too.

**B. Markers.** On **location and encounter** pages every Dialog section – page level, inside a role section, inside a toggle topic (`t_…`), in columns / callouts / quotes – leaves exactly one paragraph at its position (blank line before and after):

```
[Dialog: Rhex Calder (Pilot)](kodex-dialog:d_x9phpw5m)
```

- Plain `text` version: `Dialog: Rhex Calder (Pilot)`. No speaker: `[Dialog](kodex-dialog:d_…)` / `Dialog`. The name is Markdown-escaped.
- The marker is in whatever text holds the section: `body.markdown`/`text` and the `description` target (page level), `sections[].markdown` and their targets (`beat:hooks`, `note:…`), `toggles[].markdown` and their targets (`beat:t_die-mine`). Document order, also nested.
- **The lines are not repeated.** They are only in the `topic:d_<key>` target (`markdown`) and in `toggles[]` (`key`, `title: "Dialog"`, `dialog: true`, `assignee`, `markdown`, `text`).
- Hashes: a parent's `hash` is over text with markers and without dialog bodies; editing a dialog changes only its own `d_` hash.
- `placedIn` on every `topic:d_*` target: `"description"` (loose page text; on a place that is the combined description), `"beat:<role>"` / `"note:<role>"` / `"summary"` (the role section it is inside), `"beat:t_<slug>"` (inside that toggle topic). For a section that is hidden from players and not exported, the dialog is not exported either.
- Encounters: their plain toggles are not split into beats (as before), so those markers sit in `description`.

**C. Every Dialog section has a key.** `d_…`, with or without a speaker (`assignee: null` when nobody is set). New Dialog sections get a key when they are added; older ones are given one the first time they are exported (stored on the Kodex page, so it is stable from then on). A Dialog section with nothing but empty lines is not exported at all (no topic, no marker).

**D. Header.** `"features": ["dialog-markers"]`.

NPC pages are unchanged: only Dialog sections with a speaker are topics there (`topic:d_…`), no markers; the NPC's own Dialog section stays `topic:dialog`.

## Round trip (what Kodex does with what you send back)

- A paragraph that is only `[Dialog…](kodex-dialog:<key>)` in the text of a section / toggle topic / description is read as a marker, never as text.
- **take** (replace): the page's own Dialog section with that key goes back where the marker sits. A Dialog section of the replaced text without a marker (the DM deleted it, or it never had a key) **stays** – it is appended at the end, never deleted. A marker with an unknown key is dropped.
- **both** / **note** / new section: markers are dropped (the sections are already on the page).
- A dialog's own text comes back as `topic:d_<key>` with `baseHash`, as before; it replaces only the lines of that Dialog section (also for speaker-less ones, found by key).

## Your open points

1. **Marker deleted in Kurator** – Kodex ignores it, never deletes the section (see above). OK.
2. **Tokens inside a Dialog section** – yes, it is a normal rich-text section: DC checks (`[DC check: …](kodex-check:…)`, listed in `dcChecks[]` as usual), images, mentions, lists are all in the `topic:d_*` markdown. Keep them inside the dialog line.
3. **`role: "speaker"`** – that is the name. No other flag; `location.via` of that entity is `"speaker"` if you need to tell it apart.

## Check

Exporting the same "Virells Wake Encounter" again should now give: Rhex Calder (Pilot) and Mael as `speaker` entities; 10 markers (5 Rhex at their places in the page text, 4 Mael in "Die Mine" / "Die Beerdigung", 1 speaker-less in "Die Mine"), the lines only in the 10 `topic:d_*` targets, each with `placedIn`, and the Mael lines no longer repeated in the two sections. (The one without a speaker gets its key on this export.)
