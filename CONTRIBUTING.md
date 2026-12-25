# Contributing to MATHOM

Thanks for helping. Bug reports, ideas and fixes are all welcome.

- [Reporting a bug](#reporting-a-bug)
- [Suggesting an idea](#suggesting-an-idea)
- [Making a change](#making-a-change)
- [Branches and history](#branches-and-history)
- [Commits](#commits)
- [Checks to run](#checks-to-run)
- [Releases and updates](#releases-and-updates)
- [How the code is laid out](#how-the-code-is-laid-out)
- [Style](#style)

If you've found a security problem, please don't open an issue:
[SECURITY.md](SECURITY.md) says how to report it privately.

## Reporting a bug

[Open an issue](https://github.com/shikoko/mathom/issues/new) and say what you
did, what you expected and what happened instead, with your system (Windows,
macOS or Linux, and its version) and a screenshot if it's something you can
see.

Your library holds your own things and papers, so please don't attach it. If a
bug only happens with your data, describe what's in it instead, and we'll work
out how to reproduce it with the sample home.

## Suggesting an idea

Open an issue and say what you were trying to do, not only the feature you'd
like. That often leads to a better answer than the first idea.

For anything big, please open an issue before writing the code, so we can agree
on the approach first.

## Making a change

1. Fork the repository and make a branch from **`develop`** (see
   [Branches and history](#branches-and-history)).
2. Set up the tools and run the app: the README's
   [Build from source](README.md#build-from-source) has the prerequisites.
   `pnpm dev` runs just the interface in a browser, on in-memory sample data,
   which is the quickest way to work on how things look.
3. Make your change. Keep each pull request to one thing, so it's easy to
   review.
4. Run the [checks](#checks-to-run).
5. Rebase onto the latest `develop` and open a pull request into **`develop`**,
   saying what it changes and why, with a screenshot for anything you can see.
   A maintainer labels it `fix`, `feature` or `breaking`, which decides the
   next version (see [Releases and updates](#releases-and-updates)).

The checks run on every pull request (for a first pull request, once a
maintainer lets them), but please run them yourself before you open one.

## Branches and history

- **`main`** is what's released. It only changes through a pull request from
  `develop`.
- **`develop`** is where work comes together. Every change is a branch made
  from it, merged back with a pull request.
- **`updates`** holds the app's update manifests, written by the release
  workflow. It shares no history with the other branches; please don't open
  pull requests against it.

Name your branch for the kind of work, then what it's about: `feature/…`,
`fix/…` or `docs/…`, like `feature/inventory-list` or `fix/search-accents`.

History is kept clean and readable:

- **Rebase, don't merge.** Bring `develop` into your branch by rebasing onto it,
  never by merging it in. Rebase again before the pull request is merged, and
  push with `git push --force-with-lease`.
- **Merge from the tip.** Right before merging, check that the branch still
  starts from the tip of `develop`. If anything was merged since, rebase again
  and let the checks run first. Merge one pull request at a time, so each one
  sits on `develop` as its own loop beside a straight line.
- **Fold fix-ups in.** Before the pull request is merged, fold fix-up commits
  into the commit they fix (`git commit --fixup <commit>`, then
  `git rebase -i --autosquash develop`), so each commit stands on its own.
- **Merge commits only.** Pull requests are merged with a merge commit, never
  squashed or rebased by GitHub, so the commits you wrote land as they are.

## Commits

- **Subject:** imperative, specific, and under 72 characters, like
  "Show warranty dates on the item page", not "Fixed stuff".
- **Body:** what changed and why, wrapped at 72 columns.
- **No tool credits.** Leave out lines that credit tools, like "Generated
  with…" or co-author trailers for an AI assistant, in commits and in pull
  request descriptions. Co-author lines for people you worked with are fine.

## Checks to run

From the repository's folder, the same checks CI runs:

```sh
pnpm check                                   # Svelte and TypeScript
pnpm test                                    # interface logic (Vitest)
pnpm build && pnpm test:e2e                  # the interface in a browser (Playwright)
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace                       # the core, against real SQLite
cargo deny check                             # crates' licences and advisories
```

`pnpm test:e2e` draws the browser preview in Chromium; the first time, get it
with `pnpm exec playwright install chromium`. Besides the widgets' layout, it
walks through the main journeys (`e2e/journeys.e2e.ts`): adding a thing and
finding it, moving a room with its furniture, adding a room and a zone, the
vault and a theme of your own. A change to one of those screens should keep
them passing, and a new journey that matters gets a test there.

`cargo clippy` needs a built interface (or at least a `dist/` folder), because
the desktop crate embeds it: run `pnpm build` first. The same goes for the
setup's page (`src-tauri/setup/dist/`): run `pnpm setup:build`.

CI (`.github/workflows/ci.yml`) runs them on every pull request and on each
merge into `develop`, with the Rust checks on Linux, macOS and Windows, on
GitHub's standard runners (free for public repositories).

`cargo deny check` (`cargo install cargo-deny`) reads `deny.toml`: every Rust
crate's licence must be one MATHOM can ship under MIT, crates come from
crates.io, and none may have a known security problem or be yanked. A new
licence goes in its allow list only if it's permissive. CI reports advisories
without failing a pull request, since a new one can appear any day; one that
can't be fixed straight away goes in `ignore`, with the reason.

Dependabot (`.github/dependabot.yml`) opens pull requests into `develop` once
a week to update the web interface's packages, the Rust crates and the
workflows' actions, labelled `fix`. A new version waits a week before it's
offered. Review one like any other pull request: read what changed, and let
CI run.

## Releases and updates

The **Build** workflow (`.github/workflows/build.yml`) makes the installers,
on GitHub's standard runners:

- **Windows:** `_x64-setup.exe`, and `_arm64-setup.exe` for Windows on ARM
  (MATHOM's own setup, below)
- **macOS:** `_universal.dmg`, one app for Apple Silicon and Intel Macs, which
  opens on a window saying to drag MATHOM into Applications (its background is
  `src-tauri/dmg/background.png`, drawn from `background.html` beside it)
- **Linux:** `_amd64.AppImage`, and `_aarch64.AppImage` for ARM, built on
  Ubuntu 22.04 so they run on systems at least that new

There are two update lanes:

- **Beta:** every merge into `develop` (except one of only documentation) is
  published as a GitHub pre-release, like `v0.2.0-beta.4`. Copies of MATHOM
  with **Settings → Updates → Get beta versions** on read a beta channel, a
  file on the `updates` branch, which each new beta and each new release points
  at itself (`.github/scripts/beta-channel.sh`). A copy that's a beta gets
  betas until it's turned off.
- **Stable:** every merge of `develop` into `main` is a release, published as
  GitHub's latest release with a `latest.json` that every copy reads
  (`plugins.updater.endpoints` in `src-tauri/tauri.conf.json`).

The Mac build takes the longest, and GitHub is often short of Macs, so a beta
doesn't wait for one:

- **Windows and Linux** get the beta as soon as their files are built (the
  **Beta (Windows and Linux)** job), through `beta/windows-linux.json`.
- **Macs** get it once their app is built (the **Beta (macOS)** job): its files
  are added to the beta that's out, which is then offered through
  `beta/latest.json`. Until then, Macs stay on the beta they had.
- `beta/latest.json` only ever offers a version that's there for every system:
  a Mac offered one without its app would show an error. Copies on Windows and
  Linux from before there were two channels read it too.
- A merge into `develop` cancels the Windows and Linux builds before it, but
  never a Mac build. The newest merge's Mac build goes next.
- When the Mac build got no machine, it's started again until Macs are offered
  the newest beta (`.github/workflows/retry-mac-beta.yml`). When it failed on a
  Mac, it needs a fix, and Macs get the next beta.
- The newest five betas are kept, and any older one a channel still offers.

Adding the Mac's files needs releases that can change after they're published:
if immutable releases are switched on for the repository, a beta has to wait
for every system again, as a release does. `.github/scripts/betas.test.mjs`
runs these jobs' steps against a stand-in for GitHub.

Nobody sets the version by hand: it comes from the labels on the pull requests
merged into `develop` since the last release
(`.github/scripts/next-version.mjs`), and the **Labels** check asks each pull
request into `develop` for one:

| Label      | The next release |
| ---------- | ---------------- |
| `fix`      | 0.2.0 → 0.2.1    |
| `feature`  | 0.2.0 → 0.3.0    |
| `breaking` | 0.2.0 → 1.0.0    |

The biggest change since the last release decides. Betas are named after the
release they lead to and the number of pull requests merged since the last
one, like `0.3.0-beta.3`. Before the first release, the version is the one in
`package.json`. The version in `Cargo.toml` and `tauri.conf.json` is only for
builds on your own computer.

To make a release, open a pull request from `develop` into `main` and merge it
with a merge commit. It comes out once every system's installers are built, the
Mac's too. Notes for it can go in `docs/release-notes/v<version>.md`;
without them, the release lists the pull requests merged. The release is made
as a draft with its installers and `latest.json`, then published, so nobody is
offered it before it can be installed. A failed build publishes nothing:
**Re-run failed jobs** on its run.

To try a branch before it's merged, run **Actions → Build → Run workflow** on
it and download the installers from the run's **Artifacts**. They aren't
signed for updates, so they install by hand but aren't offered as an update.

**The Windows setup.** What people download on Windows, and what the
automatic updates download, is MATHOM's own setup (`src-tauri/setup`): a
small window in the app's style, where the cursor writes MATHOM's name as it
installs. Inside it are two of Tauri's NSIS installers for the app, one just
for you (in your own programs folder, no administrator needed) and one for
everyone on the PC (Custom install; Windows asks for an administrator), and it
runs one of them silently. The same program without the installers is the
uninstall window, installed beside the app as `mathom-uninstall.exe`: the
uninstall entry in Windows' Settings points to it
(`src-tauri/windows/hooks.nsh`), and it runs Tauri's `uninstall.exe` silently.
It keeps the library unless asked to delete it, and then deletes the saved AI
keys and the vault's Windows Hello key too. Started with `/S` (with
`/ALLUSERS` for everyone, from an administrator's prompt), the setup installs
without a window. Without WebView2, it shows the installer's own pages. Its
update window opens in the middle of the display MATHOM's window was on: the
app keeps where its window is (`src-tauri/src/window_place.rs`, on every
system, so each start opens it where it was) and saves it just before an
update installs, and the setup reads that file. Each leg of the Build workflow
builds, in order: the uninstall window, the app with it inside, the two
installers, the setup around them, and the setup's update signature. To work
on the window, `pnpm setup:preview` shows it in a browser, with
`src-tauri/setup/ui/preview.ts` answering for the program; the address says
which step to show (`?as=uninstall`, and more in that file). The way it works
is shikoko/tributary's setup, which it's ported from.

Each installer of a beta or a release is attested as it's built: anyone can
check that this workflow made it, from that commit, with
`gh attestation verify <file> -R shikoko/mathom`.

**Signing.** Updates are installed only if they're signed with the key whose
public half is `plugins.updater.pubkey` in `tauri.conf.json`. The private key
is the `TAURI_SIGNING_PRIVATE_KEY` secret of the `release` environment, which
only `main` and `develop` can use (it has no password, so there's no
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). Without it, builds still work, but
can't be installed as updates. A fork that publishes its own releases needs
its own key (`pnpm tauri signer generate -w ~/.tauri/mathom.key`), its own
endpoints in `tauri.conf.json` and `src-tauri/src/updates.rs`, and the secret.

The installers aren't code-signed for Windows or macOS yet, so Windows
SmartScreen asks before running the setup (**More info → Run anyway**), and
macOS asks before opening the app the first time (**System Settings → Privacy
& Security → Open Anyway**; if it says the app is damaged, run
`xattr -cr /Applications/Mathom.app` once).

## How the code is laid out

```
crates/core/         Rust core: database, migrations, search, files
  migrations/        schema changes, applied in order
  tests/             tests against a real library in a temp folder
crates/mcp/          the MCP server AI apps start as `mathom mcp`; reads, and
                     changes once Changes is on
src-tauri/           Tauri shell: window, commands, permissions, icons
  setup/             the Windows setup and uninstall window (its page in ui/)
  windows/           additions to Tauri's Windows installer
  dmg/               the macOS disk image's background
src/                 Svelte interface
  lib/api/           typed calls into the core, and the browser stand-in
  lib/api/bindings/  the Rust types as TypeScript, written by cargo test
  lib/screens/       Home, Items, Item, Add and edit, Search, Places
  lib/components/    the house, the level stack, the dock and friends
  lib/widgets/       Home's widgets, one component each
  lib/assistant/     the assistant, which scans photos into the Inbox
  lib/activity/      what AI apps changed: toasts with Undo, and Activity
  lib/models/        3D models of furniture and rooms, scanned with a phone
  lib/house3d/       Home's house in 3D: the stage, its levels, shaders, models
  lib/boardGrid.ts   Home's board in pixels, for arranging the widgets
  lib/plan.ts        floor-plan layout and the isometric projection
  lib/planEdits.ts   what a change to the plan carries along with it
  lib/editor/        the plan editor's rules: dragging, reshaping, painting floor
  lib/theming/       themes people make: colour maths, storage, the editor
  lib/controls.ts    how menus and name fields behave on every screen
  themes.css         the colour themes
  app.css            what every screen shares: tokens, labels, buttons
  transitions.css    how one screen changes into the next
seed/sample.json     the sample home, for development builds and the browser
docs/images/         README screenshots, and led.mjs, which draws its LED signs;
                     social-preview.mjs renders the repository's share picture
```

The core has no desktop dependencies, so its tests run without a window. The
browser stand-in (`src/lib/api/mock.ts`, its library in
`src/lib/api/preview/`) mirrors the core's commands, so a change to a command
usually needs a matching change there.

The types a command takes and returns are written in Rust once. `cargo test`
writes each as TypeScript into `src/lib/api/bindings`, with its docs, and fails
when the files checked in there were out of date (it rewrites them, so running
it again passes). A new type the interface uses derives `ts_rs::TS` and goes in
the list in `src-tauri/src/bindings.rs`; `#[ts(...)]` attributes say what serde
can't, like `#[ts(optional_fields = nullable)]` for fields that can be left out.

A change to the plan that carries other places along, like a room moved with
its furniture or a zone that takes in what's under it, is worked out in
`src/lib/planEdits.ts` and saved with one `editPlaces` call, which the core
writes in one transaction: all of it is saved, or none of it.

## Style

- **Words in the app** are plain and friendly: say what happens, in everyday
  terms. Errors say what went wrong and what to do about it.
- **Colours** come from the theme tokens in `src/themes.css`, never a colour
  written into a component, and every theme sets the same tokens. The list at
  the top of that file says what each token is for; pick by role (a card is
  `--surface-2`, a label `--muted`), and for a see-through or darker version
  mix the token, like `color-mix(in srgb, var(--bg) 80%, transparent)`.
  `src/lib/themes.test.ts` fails on a colour written anywhere else, so a
  theme, built in or someone's own, recolours the whole app. Themes people
  make work out every token from six picked colours
  (`src/lib/theming/derive.ts`), so a new token needs a rule there too; its
  test fails until it has one.
- **Small capitals**, like labels, tags and statuses, are spaced with
  `letter-spacing: var(--caps)` (`src/app.css`), so they all match.
- **Shared behaviour** lives in one place: a menu closes on a click outside
  it with `clickOutside`, a name field takes Enter and Escape with
  `nameKeys` (both in `src/lib/controls.ts`), and an error reaches the
  person through `app.fail`.
- **Widgets** show what fits their size, from one cell in the smallest
  window to the whole board, and in the gallery's smaller previews. Each
  works out what fits before it draws it, from its `box`: how many rows,
  which figures, how big a number can be (`src/lib/fit.ts` measures text).
  Text that can still run long, like a thing's name, goes in `.one-line` or
  `.few-lines` (`src/app.css`), which end it in "…" and show the whole of it
  on hover, never cut off at the edge. `src/lib/fit.test.ts` fails on a
  widget that hides text another way, and `e2e/widgets.e2e.ts` draws every
  widget at every size, in three window sizes and in the gallery, and fails
  on text that's cut off or drawn over other text. To check by eye, open the
  browser preview with `?long`, which makes every name and price run long.
- **Files stay small:** at most 400 lines of code in a file, or 500 in a
  Svelte component, which holds its markup and styles too.
  `.github/scripts/file-sizes.test.mjs` fails on a longer one. Split by what
  the code does: a part of a screen becomes its own component, logic that
  isn't drawing goes in a plain `.ts` module beside it with its own tests, and
  styles two components share live in one place. Files that were longer when
  the rule began are listed in `OVER` in `.github/scripts/file-sizes.mjs` with
  their length then. They can't grow, so a change that would make one longer
  splits it first; when one shrinks, lower its entry, and once it's within the
  limit, take it off.
- **Database changes** are a new numbered file in `crates/core/migrations/`.
  Never change one that has already been merged: someone's library has run it.
- **Sample and test data** are made up: no real people, addresses, serial
  numbers or receipts, and no photos you don't have the rights to share.
- **Nothing is sent anywhere** that the user hasn't set up. The app works
  offline, with no account and no telemetry. The one exception is the update
  check, which only asks GitHub for the newest version, and can be turned off
  in Settings → Updates.
- **Code** follows what's already there: Rust is formatted with `cargo fmt` and
  passes `cargo clippy`; the interface passes `pnpm check`. Comments say why,
  not what.

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE), like the rest of the project.
