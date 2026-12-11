// Keeps code files small enough to read in one go: no more than LIMIT lines,
// or SVELTE_LIMIT for a Svelte component, which holds its markup and styles
// too. Files that were longer when the rule began are listed in OVER with
// the length they had. They can't grow past it; when one shrinks, its entry
// is lowered to match, and once it's split under the limit it comes off.
//
//     node .github/scripts/file-sizes.mjs
//
// says what's over. file-sizes.test.mjs runs the same check with `pnpm test`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LIMIT = 400;
export const SVELTE_LIMIT = 500;

/** What counts as code. Data (JSON, the lockfiles), workflows and docs don't. */
const CODE = /\.(ts|svelte|rs|css|mjs|js|py|sh|sql|html)$/;

/** Too long when the rule began: each one's length then, or since it shrank. */
export const OVER = {
  "crates/core/src/items.rs": 618,
  "crates/core/src/model.rs": 614,
  "crates/core/src/models.rs": 525,
  "crates/core/src/places.rs": 474,
  "crates/core/src/scans.rs": 517,
  "crates/core/src/vault/mod.rs": 937,
  "crates/core/src/vault/tests.rs": 470,
  "crates/core/tests/library.rs": 488,
  "src-tauri/setup/src/main.rs": 1141,
  "src-tauri/setup/ui/setup.css": 459,
  "src-tauri/setup/ui/setup.ts": 481,
  "src-tauri/src/assistant/ollama.rs": 453,
  "src-tauri/src/assistant/reading.rs": 450,
  "src-tauri/src/vault/mod.rs": 470,
  "src/app.css": 482,
  "src/lib/api/mock.ts": 1416,
  "src/lib/api/types.ts": 571,
  "src/lib/components/House.svelte": 2971,
  "src/lib/components/House3D.svelte": 854,
  "src/lib/components/LevelStack.svelte": 501,
  "src/lib/house3d/stage.ts": 1849,
  "src/lib/plan.test.ts": 624,
  "src/lib/plan.ts": 861,
  "src/lib/scan/ScanPanel.svelte": 504,
  "src/lib/scan/model.ts": 427,
  "src/lib/scan/room.ts": 548,
  "src/lib/scan/scans.svelte.ts": 508,
  "src/lib/screens/Home.svelte": 2358,
  "src/lib/screens/Inbox.svelte": 1004,
  "src/lib/screens/ItemDetail.svelte": 1043,
  "src/lib/screens/ItemForm.svelte": 1058,
  "src/lib/screens/Places.svelte": 1102,
  "src/lib/screens/Settings.svelte": 897,
  "src/lib/shape.ts": 643,
  "src/lib/vault/Vault.svelte": 621,
};

export function limitFor(path) {
  return path.endsWith(".svelte") ? SVELTE_LIMIT : LIMIT;
}

/** Lines as `wc -l` counts them. */
export function lineCount(text) {
  if (text === "") return 0;
  const breaks = text.split("\n").length - 1;
  return text.endsWith("\n") ? breaks : breaks + 1;
}

/**
 * What's wrong with these files' lengths, one sentence each: `lengths` maps
 * every code file's path to its line count.
 */
export function problems(lengths, over = OVER) {
  const found = [];
  const split = "Split it into smaller files (CONTRIBUTING.md, \"Style\").";
  for (const [path, lines] of Object.entries(lengths)) {
    const limit = limitFor(path);
    const was = over[path];
    if (was === undefined) {
      if (lines > limit) found.push(`${path} has ${lines} lines; the limit is ${limit}. ${split}`);
    } else if (lines <= limit) {
      found.push(`${path} is down to ${lines} lines, within the limit: take it off OVER in .github/scripts/file-sizes.mjs.`);
    } else if (lines > was) {
      found.push(`${path} has grown from ${was} to ${lines} lines, over the limit of ${limit}. ${split}`);
    } else if (lines < was) {
      found.push(`${path} is down from ${was} to ${lines} lines: lower its entry in OVER in .github/scripts/file-sizes.mjs to ${lines}.`);
    }
  }
  for (const path of Object.keys(over)) {
    if (!(path in lengths)) found.push(`${path} is gone: take it off OVER in .github/scripts/file-sizes.mjs.`);
  }
  return found;
}

/** Every code file in the repository, new ones not yet added too, with its line count. */
export function repoLengths() {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  const lengths = {};
  for (const path of listed.split("\0")) {
    const file = new URL(`../../${path}`, import.meta.url);
    if (CODE.test(path) && existsSync(file)) lengths[path] = lineCount(readFileSync(file, "utf8"));
  }
  return lengths;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems(repoLengths());
  for (const problem of found) console.log(problem);
  if (found.length) process.exit(1);
  console.log("Every code file is within its limit.");
}
