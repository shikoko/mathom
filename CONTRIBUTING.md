# Contributing to MATHOM

Thanks for helping. Bug reports, ideas and fixes are all welcome.

- [Reporting a bug](#reporting-a-bug)
- [Suggesting an idea](#suggesting-an-idea)
- [Making a change](#making-a-change)
- [Branches and history](#branches-and-history)
- [Commits](#commits)
- [Checks to run](#checks-to-run)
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
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace                       # the core, against real SQLite
```

`cargo clippy` needs a built interface (or at least a `dist/` folder), because
the desktop crate embeds it: run `pnpm build` first.

## How the code is laid out

```
crates/core/         Rust core: database, migrations, search, files
  migrations/        schema changes, applied in order
  tests/             tests against a real library in a temp folder
src-tauri/           Tauri shell: window, commands, permissions, icons
src/                 Svelte interface
  lib/api/           typed calls into the core, and the browser stand-in
  lib/screens/       Home, Items, Item, Add and edit, Search, Places
  lib/components/    the house, the level stack, the dock and friends
  lib/plan.ts        floor-plan layout and the isometric projection
  themes.css         the colour themes
seed/sample.json     the sample home, for development builds and the browser
docs/images/         README screenshots, and led.mjs, which draws its LED signs
```

The core has no desktop dependencies, so its tests run without a window. The
browser stand-in (`src/lib/api/mock.ts`) mirrors the core's commands, so a
change to a command usually needs a matching change there.

## Style

- **Words in the app** are plain and friendly: say what happens, in everyday
  terms. Errors say what went wrong and what to do about it.
- **Colours** come from the theme tokens in `src/themes.css`, never a colour
  written into a component, and every theme sets the same tokens.
- **Database changes** are a new numbered file in `crates/core/migrations/`.
  Never change one that has already been merged: someone's library has run it.
- **Sample and test data** are made up: no real people, addresses, serial
  numbers or receipts, and no photos you don't have the rights to share.
- **Nothing is sent anywhere** that the user hasn't set up. The app works
  offline, with no account and no telemetry.
- **Code** follows what's already there: Rust is formatted with `cargo fmt` and
  passes `cargo clippy`; the interface passes `pnpm check`. Comments say why,
  not what.

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE), like the rest of the project.
