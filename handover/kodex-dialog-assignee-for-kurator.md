# Kodex → Kurator: Dialog sections with a speaker (assignee)

Kodex 0.29.0. For the Kurator chat – what Kodex now sends and what Kurator should do with it.

## What changed in Kodex

A **Dialog section** can carry a **speaker**: the NPC who says the lines. It can sit on any page (a location, a scene, an encounter, another NPC), also nested inside other sections.
Alt+R on quoted lines creates such a section right where the lines are – nothing is moved to the NPC's own page any more. So an NPC's dialog is now spread over the pages where it happens.

## What arrives in the export

Each Dialog section **with** a speaker is its own target on the entity it is written on – on locations and encounters too (always `topic:`, never `beat:`):

```json
"targets": {
  "topic:d_k3x9q2ab": {
    "markdown": "> Setzt euch dazu! Die Getränke schmecken nach Öl.",
    "hash": "…sha1 of markdown…",
    "title": "Dialog",
    "toggle": true,
    "dialog": true,
    "assignee": { "id": "<Kodex page id of the NPC>", "name": "Corvin", "kuratorId": "<Kurator id of that NPC or null>" }
  }
}
```

The same data is in `entity.toggles[]`: `{ key: "d_…", title, container: "assigned", dialog: true, assignee: { id, name, kuratorId }, markdown, text }`.

- **Key** `d_<id>` is stable for the life of the section (like `k_<id>` for topics made in Kurator). A later export sends the same key.
- **title** is the section's title line. It is "Dialog" unless the DM renamed it (e.g. "Verhör").
- **assignee.id** is the Kodex page id of the NPC = the `id` of that NPC's entity when it is part of the same export. `kuratorId` is set when that NPC was linked to a Kurator entity before. `name` is the fallback.
- The lines are **not** repeated in the page's other targets (`description`, `note:*`, `note:body`).
- A Dialog section **without** a speaker is unchanged: `topic:dialog` on an NPC, `note:dialog` on a location.

## What Kurator should do

1. Import `topic:d_*` as a dialogue topic and **assign it to the NPC** in `assignee` (match by `kuratorId`, then by Kodex `id`, then by `name`). The entity the target sits on is *where* the dialog happens (location / scene), the assignee is *who* speaks.
2. Keep the key. When Kurator sends the topic back as `topic:d_<id>` with `baseHash`, Kodex updates the body of that same section (speaker and position stay).
3. If the assignee NPC is not in the package and not known in Kurator: keep the topic on the location and show `assignee.name` as text.

Nothing else in the interface changed.
