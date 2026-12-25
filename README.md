<p align="center">
  <img src="docs/images/work-in-progress.svg" width="720" alt="An LED sign reading WORK IN PROGRESS between two bands of amber roadworks stripes.">
</p>

<p align="center">
  <img src="docs/images/home.png" alt="MATHOM's home screen with the living room open as its scan: a bright room with a sofa, a round coffee table and two armchairs by the window, names like Sofa, Coffee table and Lounge chair pointing into it, the things kept there listed under the room's name, widgets down the right with totals, warranties ending soon and recently added items, and a dock at the bottom.">
</p>

<p align="center"><sub>The room is <a href="https://superspl.at/scene/c37cb759">"Studio 11"</a>
by milanoski, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>,
the same scan as further down.</sub></p>

<p align="center">
  <b>Never wonder where things are.</b><br>
  MATHOM (My Assets, Titles, Household &amp; Official Matters) is a desktop app<br>
  for the admin side of life: what you own and where it is,<br>
  with the receipts, warranties and papers that go with it.
</p>

<p align="center">
  <a href="#work-in-progress"><b>Work in progress</b></a> ·
  <a href="#what-it-does"><b>What it does</b></a> ·
  <a href="#see-it"><b>Screenshots</b></a> ·
  <a href="#install"><b>Install</b></a> ·
  <a href="#build-from-source"><b>Build from source</b></a> ·
  <a href="#roadmap"><b>Roadmap</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

## Work in progress

MATHOM is very much still being built. It's made in the open, a piece at a
time, and it changes most days.

- **What's there works,** but expect rough edges, missing pieces and the odd
  bug.
- **Things will move.** Screens, names and how things work can change from one
  week to the next.
- **There are betas, not releases yet.** Every change becomes a beta you can
  [install](#install), and it updates itself to the next one.
- **Don't keep the only copy of anything important in it yet.** Your library
  is upgraded as the app changes, but keep a backup of its folder (see
  [Where your data lives](#where-your-data-lives)).

<p align="center">
  <img src="docs/images/progress.svg" width="548" alt="A departures board of where things stand. Inventory, search and the house plan: works. 3D house, renewals, papers, AI assistant, AI apps, vault and installers: beta. Sync: designing.">
</p>

### Where it's heading

Scan a room with your phone and it shows in MATHOM as it really is. The
house opens the room as a set, with the scan in place of the drawn room and
its furniture lighting up by name; **Look around** steps inside, where you
drag to look and tap a name to turn to it. Things you scan turn round on their
own page. It's in the betas now: export the scan from the phone app as a
splat (SPZ or PLY). A room can keep a mesh scan beside it (GLB, OBJ or USDZ)
for its shape: its walls, its size and the furniture in it; the set shows
either. The GIF is the app's own browser preview: its sample living room
laid out like the scan credited below, and the scan dropped on it.

<p align="center">
  <img src="docs/images/splat-room.gif" width="800" alt="MATHOM's home screen. Tapping the Living room on the house opens it as a scanned room, bright and real down to the painting over the sofa, with names like Sofa, Coffee table and Armchair pointing into it. Look around goes inside at eye height, facing the sofa under the painting, turns to the window and two armchairs, and a tap on Armchair turns to it and lights it up; then Back to the set steps out again. The room's name and its things sit on a backing, clear of the edges.">
</p>

<p align="center"><sub>The room is a Gaussian splat scan:
<a href="https://superspl.at/scene/c37cb759">"Studio 11"</a> by milanoski,
<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, cropped
to the living room and thinned to 1.2 million splats.</sub></p>

## What MATHOM is

A mathom is something you have no immediate use for but don't want to throw
away. Most homes are full of them, along with the things you use every day,
and the paperwork for all of it: receipts, manuals, warranties, insurance,
passports, contracts.

MATHOM keeps track of that in one place. You draw your home as a simple floor
plan, put your things in its rooms, furniture and boxes, and find them again
by searching or by looking at the house.

It's **local-first**. Your library is a database and a folder of files on your
own computer, and it works with no account and no internet connection.
Backup and sync to places like Google Drive are on the roadmap, and will be
something you choose to turn on.

## What it does

- **Your home, drawn.** Levels, rooms, the furniture in them, and the boxes
  and bags that hold things, shown as an isometric house. A room with a mesh
  scan shows it there, cut low like a plan. Drag the house to turn it round,
  and tap a room to fly in on it. Scroll or pinch to come closer to what's
  under the pointer or stand back, on the whole house or in a room, and once
  close, drag with the right button (or with <kbd>Shift</kbd>) to slide
  along. A home with more than one level shows them as a small stack beside
  the house, to pick from.
- **A plan you can edit.** Draw the plan flat: drag and resize rooms, with
  dotted guides that line them up with their neighbours' walls, give them
  colours, place furniture, and add levels above or below. Rooms needn't be
  rectangles: drag any corner anywhere, double-click a wall to add a corner,
  and drag part of a wall out or in for an L or a notch. An open-plan room
  can be split into zones, like its kitchen and living area, which hold
  furniture and things of their own and light up when search finds them.
- **Items.** A name, photos and a place, picked by tapping the house. Every
  other field is added only when you want it: price, purchase date and shop,
  serial number, warranty end, tags, notes, files like receipts and manuals,
  and fields of your own (text, number, date or link). Photos and files are
  copied into the library, so moving the originals breaks nothing.
- **Search.** Live search across names, tags, places, notes, serial numbers,
  shops, your own fields and the words in your papers. The house moves aside
  to sit next to the results, and the rooms with matches light up on it.
- **Papers.** Passports, leases, policies, certificates, manuals and receipts,
  kept as a PDF or a photo of each page, on one list with their numbers and
  end dates. MATHOM reads the words on a PDF's pages so you can find them:
  type a few and it shows the papers that have them, with the words lit on
  the page. Each says where the paper original is kept, the item it's for,
  and can turn its end date into a renewal that reminds you. With the AI
  assistant set up, it can read a paper for you: photos and scanned pages
  become words you can find, empty fields fill in, and the facts that
  matter are listed, each boxed where it sits on the page. Type a question
  in the find box, like "what's the excess on my home insurance?", and the
  answer comes back with the line it's from and the page, opened at it.
  Papers go to the AI provider you set up only when you ask it to read or
  answer, and with Ollama they never leave your computer.
- **Renewals.** Passports and ID cards that end, policies and subscriptions
  that renew by themselves, and services that fall due, on one departures
  board, soonest first, with the warranties on your things beside them. Each
  says where its paper is kept, keeps files like the policy or a scan of the
  passport, and reminds you as early as you like before its day, as a
  notification while MATHOM runs (any that came while it wasn't running show
  when it next starts). It can keep running in the system tray or menu bar
  when you close it, and start when you sign in. Save a calendar file to see
  every date in your calendar app too. Say it's renewed and a repeating one
  moves on to its next date.
- **Home.** A board of widgets around the house: what you have and what it's
  worth, the renewals coming up, and what you added lately.
  Arrange them to suit you: drag to move them, resize them from their corners,
  and add or take them away.
- **Your AI app, asking MATHOM.** Turn on AI apps in Settings, and Claude,
  Cursor, Claude Code and other apps that speak MCP can look things up in your
  library: "where's the drill?", "which warranties end this year?". Turn on
  Changes too and they can add things, move them, fix their details and add
  renewals when you ask, each with Undo for 30 days in Activity. They never
  delete anything. See [Ask your AI app](#ask-your-ai-app).
- **Themes.** Four dark colour themes (Ion, Ember, Sodium and Phosphor), or
  make your own, light or dark: pick a few colours and the rest follow, or set
  every colour yourself. Themes save as small files to share.

Keyboard: <kbd>/</kbd> or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> searches,
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>N</kbd> adds an item, <kbd>Esc</kbd> clears
or closes. On Home, <kbd>E</kbd> edits the plan and <kbd>Page Up</kbd> and
<kbd>Page Down</kbd> (<kbd>fn</kbd>+<kbd>↑</kbd> and <kbd>fn</kbd>+<kbd>↓</kbd>
on a Mac laptop) change level. <kbd>+</kbd> and <kbd>-</kbd> zoom in and
out, and <kbd>0</kbd> or <kbd>Esc</kbd> shows the whole house or room again. In
the plan editor, <kbd>N</kbd> adds a room,
<kbd>Z</kbd> adds a zone to the selected room, the arrow keys move the
selected room or zone (with <kbd>Shift</kbd>, resize it), <kbd>Enter</kbd>
renames it, <kbd>Delete</kbd> deletes it and
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd> is done. With a corner picked,
the arrow keys move the corner with its walls kept square (with
<kbd>Alt</kbd>/<kbd>Option</kbd>, on its own) and <kbd>Delete</kbd> takes it
away. <kbd>F</kbd> adds floor to the selected room as you drag over the plan,
<kbd>X</kbd> switches to taking it away and back, and holding
<kbd>Alt</kbd>/<kbd>Option</kbd> does the other one while you drag. The app
shows each key the way your system labels it.

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/images/search.png" alt="Searching for 'camera': a camera bag and a mirrorless camera are found, and the office lights up on a small house beside the results."></td>
    <td width="50%"><img src="docs/images/item.png" alt="An item page for a mirrorless camera: its tags, purchase date, price, shop, serial number and a custom shutter count field, with where it is in the house and when its warranty ended."></td>
  </tr>
  <tr>
    <td>Search finds things and the places that hold them, and shows which room they're in.</td>
    <td>An item shows only the fields you added, where it is, and its warranty.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/turn.png" alt="The home screen with the house dragged round, so its rooms are seen from another side."></td>
    <td width="50%"><img src="docs/images/plan.png" alt="The floor plan editor: seven rooms drawn flat on a dotted grid, the living room an L, a faint spare tile beside them to add the next room, the home's levels listed on the left, and Done and the editor's keyboard shortcuts below."></td>
  </tr>
  <tr>
    <td>Drag the house to turn it round and see it from another side.</td>
    <td>The plan editor: drag rooms, their walls and their corners, and add rooms and levels.</td>
  </tr>
</table>

The screenshots show the sample home that development builds start with, with
an upper floor added.

## Where your data lives

One folder holds `mathom.db` and a `files/` folder with every photo and file:

| System  | Folder                                                   |
| ------- | -------------------------------------------------------- |
| Windows | `%APPDATA%\io.github.shikoko.mathom`                     |
| macOS   | `~/Library/Application Support/io.github.shikoko.mathom` |
| Linux   | `~/.local/share/io.github.shikoko.mathom`                |

Before MATHOM updates a library made by an older version, it saves a copy of
`mathom.db` in a `backups/` folder beside it, and keeps the newest three. To
undo an update, close MATHOM and put a copy back as `mathom.db`. Moving an item
into the vault deletes these copies, since they'd still hold it unencrypted.

To back it up today, copy that folder while MATHOM is closed. The library isn't
encrypted yet, so keep it somewhere only you can read; encryption comes with
backup and sync.

## Ask your AI app

MATHOM has an [MCP](https://modelcontextprotocol.io) server built in, so an AI
app on your computer can look things up in your library while you chat with
it. It's off until you turn on **AI apps** in Settings › AI assistant, which
then shows what to paste into Claude, Cursor or Claude Code.

- The app starts MATHOM as `mathom mcp` (on macOS, the `mathom` program inside
  `Mathom.app/Contents/MacOS`) and talks to it over standard input and output.
  Nothing listens on the network.
- It can search, list places and what's in them, show an item, list
  warranties ending between two days, and sum up the library. It reads the
  library read-only, and turning AI apps off stops it at once. Things in the
  vault are sealed, so it never sees them, even while the vault is open.
- With **Changes** on as well, under AI apps, it can add things, move them,
  fix their details and add renewals when you ask, like "I moved the
  projector to the bedroom". It can't delete anything, or change rooms,
  furniture or the plan. Each change lands at once with the app's name and its
  reason, and MATHOM shows it with **Undo**. **Activity**, in the top bar,
  keeps every change for 30 days, to undo one or a whole batch. A change isn't
  undone once you've changed that thing since, so undo never loses your edit.
- What it reads goes to the AI app, which sends it to its own AI provider, as
  with anything you tell that app.
- Apps that only connect to servers on the internet, like ChatGPT, can't reach
  it.

## Install

Download MATHOM for your system from the newest release on the
[releases page](https://github.com/shikoko/mathom/releases). For now they're
all betas, marked **Pre-release**. The macOS file is added to a beta a little
after the others: if the newest one doesn't have it yet, take the one before.

| System  | File                                                                   |
| ------- | ---------------------------------------------------------------------- |
| Windows | `_x64-setup.exe`, or `_arm64-setup.exe` for Windows on ARM             |
| macOS   | `_universal.dmg`, for Apple Silicon and Intel Macs                     |
| Linux   | `_amd64.AppImage`, or `_aarch64.AppImage` for ARM; make it executable |

On Windows, the setup installs MATHOM just for you, with no administrator
needed; **Custom install** installs it for everyone on the PC, or in another
folder. Uninstalling it (from **Settings → Apps**) keeps your library, unless
you tick **Also delete your library**.

MATHOM looks for new versions shortly after it starts and every six hours, and
downloads one as soon as it's found; restarting installs it. It only asks
GitHub for the newest version: nothing about your library is sent.
**Settings → Updates** can turn that off, and choose between betas (a new
version with each change) and releases. A beta gets betas until you turn that
off.

The installers aren't code-signed yet, so the first time:

- **Windows:** if SmartScreen warns you, choose **More info → Run anyway**.
- **macOS, "Mathom Not Opened":** click **Done**, then open **System Settings →
  Privacy & Security**, scroll down to **Security** and click **Open Anyway**
  next to Mathom. On macOS 14 and earlier, you can instead Control-click the app
  in Applications and choose **Open**.
- **macOS, "is damaged":** move it to Applications and run
  `xattr -cr /Applications/Mathom.app` once in Terminal.

Each installer is attested by the workflow that built it, so you can check it
came from this repository: `gh attestation verify <file> -R shikoko/mathom`.

## Build from source

You need:

- [Rust](https://rustup.rs) (stable)
- [Node.js](https://nodejs.org) 22 and [pnpm](https://pnpm.io/installation) 10
- Tauri's system dependencies for your system:

<details>
<summary><b>Windows</b></summary>

- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/),
  with **Desktop development with C++** checked in the installer.
- WebView2, which Windows 10 (1803 and later) and Windows 11 already have.

In PowerShell, if running `pnpm` is blocked by the execution policy, use
`pnpm.cmd` instead, like `pnpm.cmd tauri dev`.

</details>

<details>
<summary><b>macOS</b></summary>

The Xcode Command Line Tools:

```sh
xcode-select --install
```

</details>

<details>
<summary><b>Linux</b></summary>

On Debian and Ubuntu:

```sh
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Fedora, Arch and others are covered in
[Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/#linux).

</details>

Then, from the repository's folder:

```sh
pnpm install
pnpm tauri dev
```

That runs the app with a sample home. Development builds keep their library in
a `dev` folder inside the data folder above, so they never touch your real
one. To see the first run, the way a fresh install starts, point
`MATHOM_DATA_DIR` at an empty folder and set `MATHOM_SAMPLE_DATA=0`.

To make an installer for the system you're on:

```sh
pnpm tauri build
```

It ends up in `target/release/bundle/`.

To work on the interface without building the app, `pnpm dev` serves it at
http://localhost:1420 in a browser, on in-memory sample data
(http://localhost:1420/?empty starts it empty instead).
[CONTRIBUTING.md](CONTRIBUTING.md) has the checks to run and how the code is
laid out.

## How it's built

- **Shell:** [Tauri 2](https://v2.tauri.app/) (`src-tauri/`), a thin layer of
  commands between the interface and the core.
- **Core:** Rust (`crates/core/`), with no desktop dependencies so it can be
  tested on its own. It owns the database, the files and search.
- **MCP server:** Rust (`crates/mcp/`), on the official
  [Rust SDK](https://github.com/modelcontextprotocol/rust-sdk). The desktop
  app runs it when it's started as `mathom mcp`.
- **Interface:** [Svelte 5](https://svelte.dev/) and TypeScript (`src/`),
  built with Vite. The house is SVG, drawn from the floor plan.
- **Storage:** SQLite (bundled, WAL mode) with an FTS5 index for search.
  Records have time-ordered UUIDs so they can be synced between devices later.

## Roadmap

- **Backup and sync:** encrypted, to a folder you choose or a service like
  Google Drive, so the library can be on more than one computer.
- **Releases:** the first stable release, and installers signed for Windows
  and macOS, so they open without a warning.

Ideas and bug reports are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE).

**No warranty.** MATHOM is provided as is, without any warranty, as the
licence says. It's early software, so keep a backup of your library folder
(see [Where your data lives](#where-your-data-lives)), especially before
updating.

The interface uses [Google Sans](https://fonts.google.com/specimen/Google+Sans)
and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), both under the
[SIL Open Font License 1.1](https://openfontlicense.org).

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
