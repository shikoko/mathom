// What a beta and a release of the Build workflow (.github/workflows/build.yml) wait for and
// publish, and what a newer merge replaces. Most of it only runs on develop or main, so it's
// checked here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const { jobs, concurrency } = parse(read("../workflows/build.yml"));

const needs = (id) => [jobs[id].needs ?? []].flat();
/** Every job `id` waits for, directly or through others. */
const upstream = (id) => [...new Set(needs(id).flatMap((other) => [other, ...upstream(other)]))];
/** `text` for each of the job's matrix entries, with ${{ matrix.… }} filled in. */
const expand = (id, text) => jobs[id].strategy.matrix.include.map((entry) => text.replace(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g, (_, key) => entry[key] ?? `<${key}>`));
const using = (id, action) => jobs[id].steps.filter((step) => step.uses?.startsWith(`${action}@`));
const commands = (id) => jobs[id].steps.map((step) => step.run ?? "").join("\n");

const built = (id) => using(id, "actions/upload-artifact").flatMap((step) => expand(id, step.with.name));
const WINDOWS_AND_LINUX = built("build");
const MAC = built("mac");
/** The builds a job publishes: those it downloads, by name or by pattern. */
const published = (id) => {
  const asked = using(id, "actions/download-artifact").map((step) => new RegExp(`^${(step.with.name ?? step.with.pattern).replace(/\*/g, ".*")}$`));
  return [...WINDOWS_AND_LINUX, ...MAC].filter((name) => asked.some((pattern) => pattern.test(name)));
};

describe("what's built", () => {
  it("is Windows and Linux in one job, and the Mac in another", () => {
    expect(expand("build", jobs.build.name)).toEqual(["Windows", "Windows ARM", "Linux", "Linux ARM"]);
    expect(WINDOWS_AND_LINUX).toHaveLength(4);
    expect(MAC).toEqual(["mathom-universal-apple-darwin"]);
  });

  it("has everything the steps the two jobs share read from the matrix", () => {
    const used = [...JSON.stringify(jobs.mac.steps).matchAll(/matrix\.([\w-]+)/g)].map(([, key]) => key);
    for (const key of used) expect(jobs.mac.strategy.matrix.include[0], key).toHaveProperty(key);
  });
});

describe("what's published", () => {
  it("is Windows' and Linux's in a beta, which doesn't wait for the Mac", () => {
    expect(upstream("beta")).toContain("build");
    expect(upstream("beta")).not.toContain("mac");
    // It leaves the Mac's out by name too, as they may be there already.
    expect(published("beta")).toEqual(WINDOWS_AND_LINUX);
  });

  it("is then the Mac's, added to the beta once it's out", () => {
    expect(needs("beta-mac")).toEqual(expect.arrayContaining(["mac", "beta"]));
    expect(published("beta-mac")).toEqual(MAC);
  });

  it("is every system's in a release, which waits for them all", () => {
    expect(needs("release")).toEqual(expect.arrayContaining(["build", "mac"]));
    expect(published("release")).toEqual([...WINDOWS_AND_LINUX, ...MAC]);
  });

  it("only ever comes from develop, for a beta, and main, for a release", () => {
    for (const id of ["beta", "beta-mac"]) expect(jobs[id].if, id).toBe("github.ref == 'refs/heads/develop'");
    expect(jobs.release.if).toBe("github.ref == 'refs/heads/main'");
  });
});

describe("a newer merge into develop", () => {
  it("has a run of its own, which cancels none before it", () => {
    expect(concurrency.group).toBe("${{ github.workflow }}-${{ github.ref }}${{ github.ref == 'refs/heads/develop' && format('-{0}', github.run_id) || '' }}");
  });

  it("replaces the Windows and Linux builds before it, but never a Mac build", () => {
    expect(jobs.build.concurrency["cancel-in-progress"]).toBe("${{ github.ref != 'refs/heads/main' }}");
    // One group for each system, so none replaces another of the same build.
    expect(new Set(expand("build", jobs.build.concurrency.group)).size).toBe(4);
    expect(jobs.mac.concurrency["cancel-in-progress"]).toBe(false);
  });

  it("has no place among the builds when it isn't built", () => {
    for (const id of ["build", "mac"]) {
      expect(jobs[id].if, id).toBe("needs.version.outputs.build == 'true'");
      expect(jobs[id].concurrency.group, id).toContain("-${{ needs.version.outputs.build }}");
    }
  });

  it("leaves alone the jobs that publish what's built", () => {
    for (const id of ["beta", "beta-mac", "release"]) expect(jobs[id].concurrency, id).toBeUndefined();
  });
});

describe("the beta channels", () => {
  const app = read("../../src-tauri/src/updates.rs");
  const channel = (constant) => app.match(new RegExp(`const ${constant}: &str =\\s*"[^"]*/updates/([^"]+)"`))[1];

  it("are the ones the app reads, each pointed once its systems have their files", () => {
    expect(commands("beta")).toContain(`offer-beta.sh "$TAG" ${channel("BETA_WINDOWS_LINUX")}\n`);
    expect(commands("beta")).not.toContain(channel("BETA"));
    expect(commands("beta-mac")).toContain(`offer-beta.sh "$TAG" ${channel("BETA")}`);
  });

  it("are both pointed at a release", () => {
    expect(commands("release")).toContain(`beta-channel.sh latest.json ${channel("BETA_WINDOWS_LINUX")} ${channel("BETA")}`);
  });
});
