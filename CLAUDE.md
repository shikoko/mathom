# Working on MATHOM

MATHOM ("My Assets, Titles, Household & Official Matters") is an open-source
desktop app for personal life admin: an inventory of things you own, important
documents, and renewals and reminders.

- Stack: Tauri 2 desktop app, TypeScript web UI, Rust core.
- Storage: local-first. SQLite for metadata, files on disk. Optional sync and
  backup come later.
- First focus: inventory, then search. Documents and reminders come after.
- The types the interface gets from Rust and sends back are the Rust ones:
  `cargo test` writes them as TypeScript into `src/lib/api/bindings`, and
  fails when what's checked in there is out of date. Change the Rust type,
  never those files.

## Words in the app

- MATHOM runs on Windows, macOS and Linux, and any word that differs between
  them says what's true on the one it's running on. Take them from
  `src/lib/platform.ts`: `os`, the keys (`cap`, `keyName`, `shortcut`,
  `ariaShortcut`, `modHeld`) and `words` (like `words.keyStore`). Add a word
  there rather than writing "keychain", "Ctrl", "⌘", "Finder" or "Touch ID"
  into a screen, or reading `navigator` yourself.
- Rust messages take theirs from `src-tauri/src/platform.rs`, which a test
  keeps in step with `platform.ts`.
- Where the app picks where something goes, like an API key in the system's
  store or a fallback file, the backend reports which and the screen says
  that, not what usually happens.
- The browser preview follows the browser's system. `?os=mac`, `?os=windows`
  or `?os=linux` before the `#` shows another.
- Don't state what another company's service costs, like "≈ 1¢ a photo":
  prices change. Say who bills for it and link to their price list.

## Words in the code

- A *scan* is a photo the assistant reads into the Inbox: `scans.rs`, `Scan`,
  `src/lib/assistant`. A 3D scan of a piece or a room, made with a phone app,
  is a *model*: `models.rs`, `PlaceModel`, `src/lib/models`. The screens say
  "scan" for both, as people do; names and comments in the code keep them
  apart.

## Keeping files small

- A code file has at most 400 lines, and a Svelte component at most 500.
  `.github/scripts/file-sizes.test.mjs` checks it in `pnpm test` and CI.
- Split by what the code does, not at a line count: a part of a screen becomes
  its own component, logic that isn't drawing moves to a plain `.ts` module
  with its own tests, and styles shared by two components live in one place.
- Files that were longer when the rule began are listed in `OVER` in
  `.github/scripts/file-sizes.mjs`. They can't grow: a change that would make
  one longer splits it first. When one shrinks, lower its entry; once it's
  within the limit, take it off.
- Never raise a limit or add a file to `OVER` to get a change through.

## Branches

- `main` is what's released. It only changes through a pull request from
  `develop`.
- `develop` is where work comes together. Make a branch from it for each change
  and open the pull request into `develop`.
- `updates` holds the app's update manifests (like `beta/latest.json` for the
  beta channel), written by the release workflow. It shares no history with the
  other branches. Don't commit to it by hand.
- Name each branch for the kind of work, then what it's about: `feature/…`,
  `fix/…`, `docs/…`, like `feature/inventory-list`. Never with "claude" in it.
- Label every pull request into `develop` with one of `fix`, `feature` or
  `breaking`: it decides the next version, and the Labels check asks for it.
  Every merge into `develop` is a beta and every merge into `main` a release
  (CONTRIBUTING.md, "Releases and updates").

## Keeping history clean

- Before opening a pull request, and again before merging it, rebase its branch
  onto the latest `develop` and push it with `--force-with-lease`. Pull requests
  from `develop` into `main` aren't rebased.
- Merge one pull request at a time, and only from the tip of `develop`. Right
  before merging, fetch and check that the branch sits on the current tip. If
  `develop` has moved, even by a merge a moment ago, rebase again, push, wait
  for the checks and check the tip again. Never merge two pull requests at
  once: the second one's branch would no longer start from the tip.
- A pull request that only changes documentation (Markdown files and what's
  in `docs/`) doesn't wait for the checks: once it sits on the current tip of
  `develop`, merge it. It still gets a label, and it isn't built as a beta.
- Bring `develop` into a branch by rebasing, never by merging it in. Fold
  fix-up commits into the commit they fix before the pull request is merged.
- Merge every pull request with a merge commit, never "Squash and merge" or
  "Rebase and merge".

## Commits and pull requests

- **No attribution lines, anywhere.** No "Co-Authored-By: Claude",
  "Claude-Session:", Claude session links, or "Generated with/by Claude Code" in
  commit messages, pull request titles or descriptions, or comments.
  `.claude/settings.json` turns off the ones Claude Code adds by itself; remove
  any footer a cloud session still adds.
- **Never put "claude" in a commit message**, not even as a file name: call this
  file "the project guide".
- **Commits are the maintainer's.** Author and committer are the repository's
  owner, never Claude, and commits from a cloud session aren't signed with the
  session's key.
- **Subject:** imperative, specific, under 72 characters. **Body:** what changed
  and why, wrapped at 72 columns.
