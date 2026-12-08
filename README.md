# Mathom

**My Assets, Titles, Household & Official Matters.** A desktop app for the
admin side of life: what you own and where it is, with the photos, receipts
and warranty dates that go with it. Documents and renewals come next.

Mathom is local-first. Your library is an SQLite database and a folder of
files on your computer; backup and sync to places like Google Drive come
later.

> Early days: this is the first version, covering the inventory and search.

## What it does

- **Places.** Your home, its levels and rooms, the furniture in them and the
  boxes and bags that hold things. Rooms are drawn as an isometric house:
  tap one to fly in on it, or switch to the flat plan to drag, resize, add
  and rename rooms, place furniture and add levels above or below.
- **Items.** A name, photos and a place, picked by tapping the house. Every
  other field is added only when you want it: price, purchase date and shop,
  serial number, warranty end, tags, notes, files like receipts and manuals,
  and fields of your own (text, number, date or link). The item page shows
  only what you added. Photos and files are copied into the library, so
  moving the originals breaks nothing.
- **Search.** Live search across names, tags, places, notes, serial numbers
  and shops. The rooms with matches light up on the house.
- **Home.** What you have and what it's worth, warranties ending in the next
  90 days, and what you added lately.

Keyboard: <kbd>/</kbd> or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> searches,
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>N</kbd> adds an item, <kbd>Esc</kbd> clears
or closes.

## How it's built

- **Shell:** [Tauri 2](https://v2.tauri.app/) (`src-tauri/`), a thin layer of
  commands between the UI and the core.
- **Core:** Rust (`crates/core/`), with no desktop dependencies so it can be
  tested on its own. It owns the database, the files and search.
- **UI:** [Svelte 5](https://svelte.dev/) with TypeScript (`src/`), built by
  Vite. Svelte compiles to plain DOM updates with no runtime framework, which
  keeps the app small (about 40 kB of script, gzipped) and makes live search
  and the animated house cheap. With no component library to lean on, its
  low-boilerplate components suit a hand-made design like this one.
- **Storage:** SQLite (bundled, WAL mode) with an FTS5 index for search.
  Records have UUIDv7 ids so they can be synced between devices later.

### Where your data lives

One folder holds `mathom.db` and a `files/` folder with every photo and file:

| System  | Folder                                                    |
| ------- | --------------------------------------------------------- |
| Linux   | `~/.local/share/io.github.shikoko.mathom`                 |
| macOS   | `~/Library/Application Support/io.github.shikoko.mathom`  |
| Windows | `%APPDATA%\io.github.shikoko.mathom`                      |

Debug builds use a `dev` folder inside it and fill an empty library with a
sample home, so development never touches real data. `MATHOM_DATA_DIR`
points the app at another folder, and `MATHOM_SAMPLE_DATA=1` fills an empty
library with the sample home in a release build too.

## Development

You need Rust (stable), Node.js 22, pnpm 10 and
[Tauri's system dependencies](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm tauri dev       # the desktop app, with the sample home
pnpm dev             # just the UI in a browser, on in-memory sample data
```

The browser preview (`pnpm dev`, then open http://localhost:1420) runs on a
stand-in for the core in `src/lib/api/mock.ts`, which is handy for working on
the design. Changes there are gone on reload. Both read the sample home from
`seed/sample.json`.

Checks, as CI runs them:

```sh
pnpm check                                   # Svelte and TypeScript
pnpm test                                    # UI logic (Vitest)
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace                       # the core, against real SQLite
```

`pnpm tauri build` makes installers for the system you're on.

### Layout

```
crates/core/         Rust core: database, migrations, search, files
  migrations/        schema changes, applied in order
  tests/             tests against a real library in a temp folder
src-tauri/           Tauri shell: window, commands, permissions, icons
src/                 Svelte UI
  lib/api/           typed calls into the core, and the browser stand-in
  lib/screens/       Home, Items, Item, Search, Places, Renewals
  lib/components/    the house, the dock, the item editor and friends
  lib/plan.ts        floor-plan layout and the isometric projection
seed/sample.json     the sample home
```

## Next

- Documents, then renewals and reminders.
- Encrypted backup and sync.

Branch and commit conventions are in [the project guide](CLAUDE.md).
