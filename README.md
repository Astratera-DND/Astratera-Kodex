<p align="center">
  <img src="electron/KodexBanner.png" alt="Astratera Kodex">
</p>


<h1 align="center">Astratera Kodex</h1>

<p align="center">


**Your campaign's brain.** Kodex is a quiet, fast notebook for game masters: every NPC, planet, faction and plot thread in one place, linked together, searchable in a blink – and ready when the players do the unexpected.

It runs on your own computer (no account, no cloud, no subscription). Your campaign is just a folder of files that you own. Kodex is the lore companion of **Astratera Kurator**, the session-notes tool.

</p>

*The screenshots below use a made-up demo campaign, "The Cassiopeia Drift".*

![The home screen](docs/img/01-home.png)

---

## Getting started

1. Install [Node.js](https://nodejs.org) once (the usual "next, next, finish" installer).
2. **Windows:** double-click **`Start Kodex.bat`**. **Mac / Linux:** run `./start-kodex.sh`.
   The first start installs what it needs (a minute); after that it opens in a second.
3. Choose **New campaign**, give it a name – done. A campaign is a folder; copy it to back it up.

Already have notes in Notion? Kodex can import a Notion export without losing pages, links or pictures (see *Importing* at the end).

---

## Pages – everything in your world is a page

Make a page for anything: an NPC, a ship, a city, a cult. Give it a **type** (NPC, Monster, Item, Location, Planet, Faction… you can invent your own), an **icon** and **tags**. Link pages while you write by typing **`@`** – the name turns into a link you can click mid-session. Type **`/`** for everything else (headings, lists, quotes, tables, pictures).

### Sections – the way a DM actually reads a page

![An NPC page with sections](docs/img/02-npc-page.png)

A page can be split into coloured **sections**: *Appearance, Personality, Dialog, History, Secrets, Hooks…* Use the ones you like, rename them, add your own with **Alt+A**. At the table you fold away everything except what you need right now. Mark a section **hidden** (the eye) and it stays out of anything you show or export to players.

### Stat blocks

![A stat block](docs/img/03-stat-block.png)

Type **`/preset`** to drop in a ready-made monster or NPC stat block (guards, wolves, ogres, plus a set of original sci-fi creatures: drones, cyborgs, mechs) – or build one from scratch. Hit points, saves, skills and challenge rating calculate themselves.

### Places and the Atlas

![The Atlas](docs/img/05-atlas.png)

Give a page a place type (system, planet, city, location…) and it appears in the **Atlas**: a tree of your world from galaxy down to the back room of the bar. Look at it as **boards** (cards you drag around) or as a **map** you can draw on, with distances and travel times for your own ships and mounts.

![A place page](docs/img/04-place-page.png)

### Timelines

![The timeline](docs/img/06-timeline.png)

Keep a **campaign timeline** (what happened, session by session) and a **universe history** (what happened long before the party arrived – even "years ago" counts). Events can be linked to pages, grouped in lanes, and shown as a strip or a list.

---

## Ideas – catch it before it's gone

![Ideas](docs/img/07-ideas.png)

A sudden plot twist during a session or on the bus? Press **Alt+I** from anywhere and type it. Ideas collect in an inbox, can be attached to the page they belong to, and can be sorted into groups ("encounter ideas", "villain stuff") for later.

## NPC names

![NPC names](docs/img/08-names.png)

Keep lists of names per people or culture. When you need one in a hurry press **Alt+N** and pick – names you've used are marked as used so you don't hand out the same one twice.

## DC checks

![DC checks](docs/img/09-dc-checks.png)

Prepare a check once and reuse it: *"Spot the loose floor plate – DC 10 you notice a hollow sound, DC 15 a wire, DC 20 you see the whole trap."* Drop it into any page with **`/dc check`**; the same checks appear in Kurator.

---

## To-do – prepare sessions without losing your mind

The to-do area is built for the things a DM really has to do: find the music, draw the map, give an NPC a secret.

![A session to-do list](docs/img/10-todo-session.png)

- **Lists and groups.** One list per session or project, with colour groups inside ("Music & sound", "Maps", "NPCs to prepare", "Fights"). **Templates** create a prepared list for every new session in one click.
- **Dates that make sense.** A list can be due on the *next session* – the date follows your calendar.
- **Priority.** Add **`!`**, **`!!`** or **`!!!`** to a to-do to raise it, or the same with the little arrows. ★ marks what you do *now*.
- **Paste a whole list** into any add box and it becomes many to-dos.
- **Decisions** (`?`) are to-dos like *"decide what the Grey Man wants"* – not tasks, but things you must settle.

### By kind – sort by what you feel like doing

![By kind](docs/img/11-todo-by-kind.png)

Feeling creative? Open **By kind** and see *only* the painting, the music or the map-drawing across all your lists. Filter by *Quick* (the 5-minute jobs) or *Due within 7 days* when you only have a few spare minutes.

### Link a to-do into more than one list

Your long-term list "Paint the big miniature" contains *Base-coat the station dragon* – and it is also on this week's prep list. Use **`…` › *Also show in another list…*** (or hold **Ctrl** while dragging it onto another list – the cursor shows a copy sign). It shows up in both places with a small ↗, ticking it off ticks it everywhere, and it **never counts twice** in totals or in *By kind*.

### Quick to-do – from anywhere

![Quick to-do](docs/img/12-quick-todo.png)

Press **Alt+T** wherever you are – even in another program, if you use the desktop app – and type the thought. **Enter** asks *where it goes* (it suggests the Inbox):

![Where does it go?](docs/img/13-quick-todo-where.png)

If you were reading a page, **Alt+T** twice links that page to the to-do.

### Pinned note – your scratch paper for the session

![A pinned note](docs/img/14-pinned-note.png)

Pin any list (typically "Session notes") and it sits in the top bar of every page. **Alt+P** unfolds it; type a note, press Enter, keep playing. It stays open until you click its bar, press Alt+P or Esc.

---

## Little helpers

**Search (Ctrl+K)** finds anything – pages, sections, to-dos, names – as you type.

![Search](docs/img/16-search.png)

**Icons.** Click the icon of any page, list or section. Kodex comes with its own set of clean line icons (planets, anchors, skulls, ships…) – they match the look of the app and are the default choice. If you prefer emoji, switch to the *Emoji* tab: search by word, browse the categories, or paste any emoji.

![The icon picker](docs/img/15-icon-picker.png)

**Encounters.** Under *Encounters* build a **battle** from your stat blocks: set your party size and level and Kodex adds up the XP and tells you if the fight is over budget, then **Run battle** tracks initiative, hit points and conditions.

![A battle](docs/img/17-battle.png)

There is also a **Traveling** library for journey encounters you have written (group them into *collections* for one trip or session) and **Synced blocks** – write a piece of text once (a faction's motto) and have it update everywhere you use it.

---

## Shortcuts you'll actually use

Everything is changeable in **Settings › Shortcuts** (**Ctrl+,**). Mac users: use **Cmd** instead of Ctrl.

| Keys | What it does |
|---|---|
| **Ctrl+K** | Search everything |
| **Ctrl+P** | Jump to a page by name |
| **Alt+I** | Quick idea |
| **Alt+T** | Quick to-do |
| **Alt+P** | Unfold / fold the pinned note |
| **Alt+N** | Pick an NPC name |
| **Alt+A** | Add a section to this page |
| **Alt+←  /  Alt+→** | Back / forward |
| **Ctrl+T / Ctrl+W** | New / close tab |

In the desktop app, the quick-capture hotkeys also work while another program is in front. You can change those in the same Settings screen.

---

## Working with Kurator

On any page, **Export to Kurator…** sends it – with the sections you chose – to Astratera Kurator's session notes. DC checks and NPC dialog are shared the same way. Hidden sections never leave Kodex. (Battles, to-dos and ideas stay in Kodex.)

## Kodex online (optional)

Have your own website with PHP? A small package puts your campaign in a browser so you can use it from a tablet at the table. Upload the folder, log in with your site's admin account, done. The desktop app can **sync** with it with one button. The package and its instructions are in `astratera-kodex-online-vX.zip` (made with `node scripts/pack-online.js`).

## Importing

- **From Notion:** in Notion choose *Export → Everything → HTML, include subpages* and unzip it. In the desktop app, press **Import from Notion** on the Home screen (or *File › Import Notion export*), pick the unzipped folder and an empty folder for your new campaign. Pages, formatting, links, pictures and tags come across; your current campaign is not touched.
- **Your own notes:** paste text anywhere – headings, lists and links come along.

## Safety net

Kodex keeps an automatic **backup** of every page when it changes and a **trash** you can restore from. Your campaign is plain files – put the folder in Dropbox or Git if you like.

---

## For the curious

- Built with Electron and plain JavaScript; the campaign is JSON files in a folder. Nothing leaves your computer unless *you* use the online package.
- Retake the screenshots with `node scripts/screenshots.js` (uses the demo campaign in `scripts/demo-workspace.js`).
- Run the tests with `npm test`. Version history: [CHANGELOG.md](CHANGELOG.md).
- Licence: the code is MIT. Third-party licences: [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

## Licences and credits

- **Stat block presets.** The humanoid, beast, monster and undead presets include material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at <https://www.dndbeyond.com/srd>. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at <https://creativecommons.org/licenses/by/4.0/legalcode>. The sci-fi presets are original.
- Kodex is an independent fan tool, compatible with fifth edition. It is not affiliated with, endorsed or sponsored by Wizards of the Coast. “Dungeons & Dragons” and “D&D” are trademarks of Wizards of the Coast LLC.
- Icons: Tabler Icons (MIT). Emoji data: emojibase (MIT). Details in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
