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

**Windows – nothing to install.** Download **`Astratera-Kodex-…-portable.exe`** from the [latest release](../../releases/latest) and double-click it. That's all – no installer, no extra programs. (Windows may show a blue "protected your PC" notice because the app isn't code-signed: choose *More info → Run anyway*.)

Then choose **New campaign**, give it a name – done. A campaign is just a folder; copy it to back it up.

*Mac or Linux, or if you like to tinker:* install [Node.js](https://nodejs.org) once, download the source and run `./start-kodex.sh` (on Windows the same works with `Start Kodex.bat`). The first start installs what it needs; after that it opens in a second.

Already have notes in Notion? Kodex can import a Notion export without losing pages, links or pictures (see *Importing* at the end).

---

## Pages – everything in your world is a page

Make a page for anything: an NPC, a ship, a city, a cult. Give it a **type** (NPC, Monster, Item, Location, Planet, Faction… you can invent your own), an **icon** and **tags**. Link pages while you write by typing **`@`** – the name turns into a link you can click mid-session. Type **`/`** for everything else (headings, lists, quotes, tables, pictures). **Tables:** hover one and use the **+** at its right edge / bottom to add a column / row; **⋯** or a right-click in a cell opens the menu (insert before / after, header row, merge / split cells, delete row / column / table).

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

**Deleting an event – one copy or all copies:** an event can show up in several places: on the timeline, as a block on a page, and in the *Events of this page* list of the pages it is linked to. **Delete** only removes the copy you are on. On the timeline the event is taken off the timeline, and the pages that show it keep it (with its text; the block says *Off the timeline*, and its menu has **Put back on the timeline**). In a block's edit dialog Delete means *Remove from this page*. **Delete all copies** removes the event everywhere (the dialog and the right-click menu both have it, and the warning names the pages). Both are undone with **Ctrl+Z** (also the Undo button in the toast): the event comes back with its place, playhead and "after" links. Ctrl+Z inside a text still undoes your typing first.

**Searching events:** **Alt+E** opens the search on *Timeline events* from anywhere (press again: everything). On the Timeline page **Ctrl+K and Ctrl+F start at the events**; pressing the key again shifts to everything.

**Subtracks:** a track (lane) can have several rows of its own – *Tracks…* → **+ Subtrack**. A subtrack is just another row inside the same lane, in the order you give it, named as you like. By default it gets a random brighter or darker shade of the track colour (the ☀ slider changes it; the dot picks an own colour). Pick the row in the event editor ("Subtrack"), or in **Edit** mode drag a card onto the row. Works on the campaign and the history timeline. Removing a subtrack moves its events back to the main row.

**Days on the milestone timeline:** milestones normally only keep their order. In the event editor you can also give a milestone a **start day, a length and/or an end day** (fill in any two, the third follows; a milestone with **only a length starts where the milestones before it end** – day 0 → "14 days" → the next one is at least day 14; "14", "2 weeks" or "36 h" all work). Day 0 is the beginning of the campaign. Nothing is required: milestones without days stay relative, and every track feeds the same calendar, so one timed track is enough. The axis shows the days under the milestone numbers (with the gap to the previous known end, e.g. *+4d*), cards show their days, and the **playhead shows the day it is at** – or the day it is *at least* (*Day 18+*) when the milestone has no time of its own – plus **days since the beginning** and **days since the last major event** (tick **Major event** on a milestone to restart that count). Click anywhere on the axis area to drop a **day sample** (a marker that tells the day there; × removes it). **Ctrl + mouse wheel** zooms around the sample, else around the playhead (history: around *Now*); the − / + buttons do the same. **Position → “After: …”** is a real link: the event starts when that event ends, also across tracks, and keeps doing so when you edit things – it no longer inserts a gap into the other tracks. The **Order | Days** switch in the header shows the milestones either in equal steps or **to scale** (width = days, like the history mode); milestones without days are estimated between the known ones (dashed). **Days view extras:** the playhead snaps to **whole days** (drop it anywhere on the axis; the Today panel follows the milestone running that day), and in **Edit** mode you can drag cards sideways (new start day, same length) or pull their edges (start / length) – they snap to the edges of other timed milestones. **Hold Ctrl** and the cursor becomes a **plus**: click in any track or subtrack row to create an event right there and open its editor. A track can be a **👥 player track** (Tracks… dialog): new events in it are marked as player related by default (change it per event if you like). **Keeping it tidy:** the **Rows** button shows / hides and folds tracks and subtracks (hidden rows also leave the **Today** panel; folded ones become a thin lane with small markers). The Today panel lists what is **running now** (bright) and what lies **behind** it (newest first, fading with age) – switch *By time / By track* and filter (*Now only, Players, Rumors, Unused, Newest per track*, or type). In the event editor you no longer scroll a huge menu: **Pick on the timeline** (click the event it should follow, then *starts when it ends / starts*) or **Choose from a list…**. Tracks and subtracks are ordered by **dragging** them in the Tracks… dialog. Colours: player-related events are orange, rumors magenta – both can be changed in the timeline settings (**Event colours**, applies to all timelines).

---

## Formulas – little calculators in your text

Some numbers you work out again and again: rest days, travel stages, how long a drift lasts. Make the formula once and put it into the text wherever you need it.

Type **`/formula`** and choose **New formula…**. Give it a name and write the formula the way you would on paper:

- `8 + RF + Etappenzahl - 4`
- `max(3 (Etappen - 4))` – a number right before a bracket means "times"
- `DriftDays ÷ 3, maximal 5` – a limit after a comma (`maximal`, `minimal`, `gerundet`, `aufgerundet`, `abgerundet`)

You can use `+ − × ÷ ^ %`, brackets and the functions `max min clamp round floor ceil trunc abs sign sqrt pow log avg sum if` (separate the values with `;`). While you type, a list suggests functions and your variables – **Tab** takes the suggestion, **Ctrl+Space** shows it on request. Words that are not variables yet show up as buttons (**+ RF**) that add them for you; every variable has a default that is used until you type a number. The formula is saved as a **preset**.

In the text the formula is a small element: its name, one number box per variable and the result, calculated while you type (**↑ / ↓** change the number, **Shift** by 10). It keeps working in read mode. Click the name to **edit the formula**, **use another one** or remove the element; right-click does the same. Any number of elements can use the same preset – change the formula once and every element follows.

**A dropdown inside the formula:** in the editor tick *A dropdown in the text picks the formula*. Then you name each choice and give it its own formula (for example *Road* → `Distance ÷ 30`, *Swamp* → `Distance ÷ 10, minimal 2`); optionally add a small label such as *Terrain*. The variables are shared by all choices. Each element shows the dropdown in front of the number boxes and calculates with the formula of the selected choice. Renaming a choice keeps the elements on it; removing the selected one moves them to the first choice.

## Combining blocks – headings, checkboxes, lists, toggles

The block shortcuts (**Ctrl+Shift+0 … 8**, also the `/` menu and the block menu) add up instead of replacing each other:

- **Heading look on anything.** A toggle, a bullet, a numbered item or a to-do can get Heading 1–3 (Ctrl+Shift+1/2/3) and stays what it is. **Ctrl+Shift+0** first takes the heading look away, a second press turns the line into plain text.
- **Checkbox in a toggle title.** Ctrl+Shift+4 on a toggle puts a box in front of its title (or type `[] ` at the start of the title). Click the box to tick it – the title is struck through. It also shows up in the To-do view under *Checkboxes in pages*. Press Ctrl+Shift+4 again to remove the box.
- **Heading + checkbox.** Make a line a heading, then Ctrl+Shift+4: you get a big to-do. The same works with Ctrl+Shift+5 / 6 for a big bullet or numbered item. Turning the list off again gives the heading back.
- **Toggle off, nothing lost.** Ctrl+Shift+7 on a toggle with a heading look or a checkbox leaves a heading or a to-do behind.
- A toggle title cannot be a bullet or a code block (it is a text line): the shortcut then does nothing and tells you so, instead of tearing the toggle apart. Put the list inside the toggle.
- Enter after a big item gives a normal item. The Kurator export writes a checkbox toggle as `☑ Title` and a big list item as `- ## text`.

## Concepts – how things work, quick to read at the table

Money, communication, weapon rules, ship combat, oxygen … the "how does that work?" pages of your world. Each concept is a normal page (type **Concept**), kept together in a **Concepts** folder in the sidebar, and the **Concepts** view makes them quick to read in a session:

- **Three panes.** Main categories on the left, the level you are in next to it (sub-categories, plus the concepts of that level), the content on the right. Click a sub-category that has more below it and the second column simply shows that level, with a **back** button on top – nothing to open and close.
- **Everything of a category together.** Click *Ships & Travel* and the right side shows every concept in it (and in its sub-categories) one after the other, in the category's colour. Fold what you don't need.
- **Your categories.** There are eight to start with (Economy & Trade, Knowledge & Law, Communication & Media, Weapons & Gear, Ships & Travel, Survival & Environment, Energy & Technology, Sayings & Adverts), each with an icon and a colour. Rename, recolour, change the icon, add sub-categories as deep as you like, move or delete them (right-click or **⋯**). Drag a concept onto a category to move it.
- **Search.** The search box looks through the full text of every concept. **Alt+K** does the same from anywhere in Kodex (also a chip in **Ctrl+K**): *Enter* opens the concept in the side panel so your page stays where it is, **Ctrl+Enter** in a new tab. Press **Alt+K again** to search your **Culture lore** the same way (marked lore and whole Culture sections; Enter shows it in the side panel, *Open in Lore* jumps to the Lore page).
- **Pin** the few you need tonight; they sit first in Alt+K and in their own *Pinned* entry. **Edit** switches the texts to editable right in the view (with the **+** and drag grip next to every line). The navigation can be hidden for more room.
- **Bring in an old page.** *Home › Tools › Split an old Concepts page* turns every top-level toggle of a long page (for example from Notion) into its own concept with a suggested category you can change before anything is made. Your original page is not touched.

---

## Culture lore – what your peoples believe, in one place

The **Culture lore** page (sidebar) gathers everything you marked as lore (select text in a Culture section, right-click › *Mark as Culture Lore…*) plus every Culture section of every page. Each page is a tinted panel of its own colour, folded at first – a folded panel shows its name and the titles inside; **Fold all / Unfold all** opens or closes everything and is remembered. **Compact** shows one line per lore and opens a row when you click it. In *All*, a Culture section does not repeat the passages you marked out of it – it shows a small link to them instead. **Alt+K, Alt+K** searches the lore from anywhere and shows the hit in the side panel.

## Ideas – catch it before it's gone

![Ideas](docs/img/07-ideas.png)

A sudden plot twist during a session or on the bus? Press **Alt+I** from anywhere and type it. Ideas collect in an inbox. Pick a page right when you write one (the *→ Inbox* button) and it lands on that page. Give an idea **tags** – several, separated by commas (*encounter, lore, session 16*). Kodex suggests the tags you already use, gives each tag its own colour (right-click a tag to change it), and the tag row filters the list with one click. *Sort by tag* turns the list into one block per tag.

Little helpers keep it quick: a **This session** idea starts with the current session as its tag; write *"a dire wolf shadows the convoy"*, add the tag **Monster**, and Kodex offers to put the idea on your *Dire Wolf* page. The **To-do** button turns an idea into a to-do (and ticks the idea off), and **Park for later** tucks an idea into a folded *Later* section until you want it back. Next to any page, the idea panel shows a small tag cloud of just that page's tags. Ideas and to-dos can also belong to a **whole type** – open *Monster* in the sidebar and jot down what all monsters need (*every monster gets a weakness*); the idea button and **Alt+I / Alt+T** work there just like on a page.

## NPC names

![NPC names](docs/img/08-names.png)

Keep lists of names per people or culture. When you need one in a hurry press **Alt+N** and pick – names you've used are marked as used so you don't hand out the same one twice.

### Names that are easy to mix up

The bigger the world, the easier it is to hand out *Sivren* and *Siren*, *Dagon*, *Dagan* and *Degan*, or *Commander Thorne* and *Commander Vorn* – and your players just look at you. Kodex compares the names of **NPCs, places (every kind), factions, folk, monsters and ships** with each other, offline and instantly:

- **By spelling and by ear.** Titles (*Mr.*, *Commander* …) and place words (*Wake*, *Hold*, *Station* …) are set aside, plural and possessive *s* is ignored (*Mr. Virell* = *Virells Wake*). What is left is compared by spelling and by sound – English first, with a softer second reading for German pronunciation (*w* = *v*, *v* = *f*, *z* = *ts* …). Sounds that are easy to confuse count as nearly the same (*th/v/f*, *s/z*, *b/p*, *d/t*, *g/k*, *m/n*, blurred vowels). Two people of the same rank are more confusable, so that counts too.
- **The hint at the top of the page.** Type a title for an NPC, place, faction, folk, monster or ship and a hint appears at the top of the page – *"Dagen" is easy to mix up with: Dagon (NPC, one letter apart) …*. It stays there while you keep typing and until you click **✕**; it only comes back for a name that was not in it. Click a name to look at that page in the side peek.
- **The Home report.** *Name clashes* on Home lists every group of names that could be mixed up, worst first (same name, then very close). *Include weaker matches* adds names that only share a first name, an ending or a similar sound.
- **Same place first.** Two similar names in the same place are far more confusing than two on different planets, so those groups come first and say where (*same place: Rust Gate*, *same area*, *same region*…). The *Same place first* chip on Home turns that off.
- **This is fine.** Meant to be similar (a city and its twin)? **This is fine** stops the warning for that pair, **All of these are fine** for a whole group and **Mark all as fine** for everything on the report (one Undo button brings them back; the same *All fine* sits next to the hint at the top of a page); *Marked as fine* on Home brings it back. A district that carries the name of its city is never reported.
- **On the NPC names page.** Free names that are close to a page or to another free name get a ⚠ (hover to see which). While you type or paste new names a warning shows *before* you add them – also for names that sound like each other in the same box. *Suggest names* leaves out anything too close to what you have, and **🎲 Random** in the Alt+N picker skips such names. Nothing is ever blocked.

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

### Link a to-do into the group you want

Type **`@`** in an add row (or while editing a to-do) and choose **Link a to-do…**: search all your open to-dos by name, list or kind and the one you pick appears right there, in that group. A linked to-do has a small **↗** handle – drag it to another group or between other to-dos, or use **`…` › *Move this link to…***.

### Pinned note – your scratch paper for the session

![A pinned note](docs/img/14-pinned-note.png)

Pin any list (typically "Session notes") and it sits in the top bar of every page. **Alt+P** unfolds it; type a note, press Enter, keep playing. It stays open until you click its bar, press Alt+P or Esc.

---

## Little helpers

**Tabs and links.** **Middle-click** any link to open it in a new tab. Drag a tab out of the top bar to give it a window of its own (handy for a second screen); drag it onto another tab to reorder. When you quit Kodex with several windows open (**Ctrl+Q** / *File › Quit*), all of them come back next time, each with its own tabs. Type **`/new page`** in any page to create a sub page and drop a link to it right at the cursor.

**Window layouts (desktop app).** Arrange your windows and tabs the way you like – say a Timeline in one window and an NPC in the other – and save it under **File › Window layouts › Save current layout…** (call it *Writing*, *Playing*, *Session 14*…). Make as many as you want. **File › Window layouts › Load layout…** (or **Ctrl+Alt+L**) opens a list you can search by layout name *or by anything that is open in it* (type `harbour` to find the layout that has the harbour page). Pick one and Kodex closes your current windows and opens the saved ones – the same tabs (with their back/forward history), the same sizes and places, maximised windows stay maximised, and a monitor that is no longer plugged in just moves its windows onto the screen you have. In the list you can also **Update** a layout with what is open now, **Rename** it or **Delete** it (only the saved arrangement goes – never a page). Layouts belong to the workspace and are kept on this computer; they are not part of the online package.

**Images and blocks side by side.** Grab any block (or an image) by its grip next to it and drop it at the **left or right edge of another block** – a blue bar shows where it will go – and the two become columns. Beside an **image** the whole free space next to it counts, so you can drop text or another image anywhere to its right. Image files from your desktop work the same way. Drop between two blocks (the horizontal line) to reorder instead.

**Search (Ctrl+K)** finds anything – pages, sections, to-dos, names, the overview page of a type (type *npc* and *NPC pages* comes first), and **every page of the sidebar** (*timeline*, *atlas*, *culture*, *concepts*, *to-do*, *ideas*, *names*, *battle*, *trash*, *settings* …, badge *Go to*) – as you type, so you can get anywhere without the side panel.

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
| **Alt+E** | Search timeline events (press again: everything) |
| **Alt+K** | Search concepts – press again for Culture lore (Enter opens the result in the side panel) |
| **Alt+I** | Quick idea |
| **Alt+T** | Quick to-do |
| **Alt+P** | Unfold / fold the pinned note |
| **Alt+N** | Pick an NPC name |
| **Alt+A** | Add a section to this page – exactly at the cursor (the block is cut there, inside a toggle it goes into the toggle); a Dialog section on an empty line asks who speaks; also in the Concepts viewer |
| **Alt+L** | Copy a link to a block (the line of the cursor is preselected) – paste it anywhere to get the link chip |
| **Alt+←  /  Alt+→** | Back / forward |
| **Ctrl+T / Ctrl+W** | New / close tab |
| **Ctrl+Alt+L** | Load a window layout (desktop app) |

In the desktop app, the quick-capture hotkeys also work while another program is in front. You can change those in the same Settings screen.

---

## Working with Kurator

On any page, **Export to Kurator…** sends it – with the sections you chose – to Astratera Kurator's session notes. DC checks and NPC dialog are shared the same way: a Dialog section on a place is handed over as the lines of its speaker plus a small marker where it sits in the text, and every speaker goes along even if you did not tick NPCs. Hidden sections never leave Kodex. (Battles, to-dos and ideas stay in Kodex.)

**Push to Kodex.** In Kurator, *Push to Kodex* sends text (a scene summary, an NPC line, session notes) into a page of Kodex: pick the page and the block it should go after, and the text lands right there. Nothing that is already on the page is changed. If the page is open in Kodex the text appears at once and Ctrl+Z takes it away again; if Kodex has the page closed, the file is written. Needs both tools running on the same computer.

## Kodex online (optional)

Have your own website with PHP? A small package puts your whole campaign in a browser, so you can **work on it from anywhere** – on a tablet at the table, on the train, at a friend's place. Open your page, log in with your site's admin account, and everything is there: pages, atlas, timelines, ideas, to-dos. Changes are saved to your server as you go, and the desktop app can **sync** with it with one button, so both copies stay in step. The package and its instructions are in `astratera-kodex-online-vX.zip` (made with `node scripts/pack-online.js`).

## Importing

- **From Notion:** in Notion choose *Export → Everything → HTML, include subpages* and unzip it. In the desktop app, press **Import from Notion** on the Home screen (or *File › Import Notion export*), pick the unzipped folder and an empty folder for your new campaign. Pages, formatting, links, pictures and tags come across; your current campaign is not touched.
- **Your own notes:** paste text anywhere – headings, lists and links come along.

## Safety net

Kodex keeps an automatic **backup** of every page when it changes and a **trash** you can restore from. Your campaign is plain files – put the folder in Dropbox or Git if you like.

---

## For the curious

- Built with Electron and plain JavaScript; the campaign is JSON files in a folder. Nothing leaves your computer unless *you* use the online package.
- Pages are written to disk the moment you stop typing; only the search index (`index.json`) is written about half a second later (and when you quit). If you sync the folder with Dropbox or Git, ignoring `index.json` is safe – Kodex rebuilds it.
- Retake the screenshots with `node scripts/screenshots.js` (uses the demo campaign in `scripts/demo-workspace.js`).
- Run the tests with `npm test`. Version history: [CHANGELOG.md](CHANGELOG.md).
- Licence: the code is MIT. Third-party licences: [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

## Licences and credits

- **Stat block presets.** The humanoid, beast, monster and undead presets include material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at <https://www.dndbeyond.com/srd>. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at <https://creativecommons.org/licenses/by/4.0/legalcode>. The sci-fi presets are original.
- Kodex is an independent fan tool, compatible with fifth edition. It is not affiliated with, endorsed or sponsored by Wizards of the Coast. “Dungeons & Dragons” and “D&D” are trademarks of Wizards of the Coast LLC.
- Icons: Tabler Icons (MIT). Emoji data: emojibase (MIT). Details in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
