// When retry-mac-beta.mjs starts the Mac build of the newest beta again, and that it does: run as
// its workflow runs it, against a stand-in for GitHub's API.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { decide, MAC_JOB, MAX_ATTEMPTS, newestVersion } from "./retry-mac-beta.mjs";

const script = fileURLToPath(new URL("retry-mac-beta.mjs", import.meta.url));
const workflow = (name) => parse(readFileSync(new URL(`../workflows/${name}.yml`, import.meta.url), "utf8"));

const job = (name, conclusion, runner_id = 7) => ({ name, conclusion, runner_id });
/** A beta that came out, whose Mac build got no runner. */
const waiting = {
  version: "0.3.0-beta.4",
  offered: "0.3.0-beta.2",
  going: false,
  run: { id: 40, run_attempt: 4 },
  jobs: [job("Linux", "success"), job("Beta (Windows and Linux)", "success"), job(MAC_JOB, "cancelled", 0), job("Beta (macOS)", "skipped", 0)],
};
const withMac = (...jobs) => ({ ...waiting, jobs: [...waiting.jobs.filter(({ name }) => !/macOS/.test(name)), ...jobs] });

describe("the newest beta's Mac build", () => {
  it("is started again when it got no Mac", () => {
    expect(decide(waiting)).toEqual({ rerun: true, why: "Macs are offered 0.3.0-beta.2, not 0.3.0-beta.4 yet: running what's left of its build again (try 5)." });
  });

  it("is started again when Macs were never offered a beta", () => {
    expect(decide({ ...waiting, offered: undefined })).toMatchObject({ rerun: true, why: expect.stringContaining("Macs are offered no beta") });
  });

  it("is started again when it's built but wasn't added to the beta, or offered", () => {
    expect(decide(withMac(job(MAC_JOB, "success"), job("Beta (macOS)", "failure"))).rerun).toBe(true);
  });

  it("isn't, once Macs are offered it, or a newer version", () => {
    for (const offered of ["0.3.0-beta.4", "0.3.0-beta.10", "0.3.0"]) expect(decide({ ...waiting, offered }).rerun, offered).toBe(false);
  });

  it("isn't, when the newest version is a release", () => {
    expect(decide({ ...waiting, version: "0.3.0" }).rerun).toBe(false);
    expect(decide({ ...waiting, version: undefined }).rerun).toBe(false);
  });

  it("isn't, while a build of develop is going", () => {
    expect(decide({ ...waiting, going: true })).toMatchObject({ rerun: false, why: expect.stringContaining("still going") });
  });

  it("isn't, when it failed on a Mac", () => {
    for (const conclusion of ["failure", "timed_out"]) {
      expect(decide(withMac(job(MAC_JOB, conclusion)))).toMatchObject({ rerun: false, why: expect.stringContaining("needs a fix") });
    }
    // GitHub sometimes says failure for one that got no Mac.
    expect(decide(withMac(job(MAC_JOB, "failure", 0))).rerun).toBe(true);
  });

  it("isn't, after the last try, or without its run", () => {
    expect(decide({ ...waiting, run: { id: 40, run_attempt: MAX_ATTEMPTS } })).toMatchObject({ rerun: false, why: expect.stringContaining("after 45 tries") });
    expect(decide({ ...waiting, run: undefined, jobs: [] }).rerun).toBe(false);
    // GitHub's own limit is 50 more runs after the first.
    expect(MAX_ATTEMPTS).toBeLessThan(50);
  });
});

it("the newest version is the newest that's out, by its number", () => {
  const release = (tag_name, draft = false) => ({ tag_name, draft });
  const releases = [release("v0.3.0-beta.9"), release("v0.3.0-beta.11", true), release("beta"), release("v0.3.0-beta.10"), release("v0.2.0")];
  expect(newestVersion(releases).tag_name).toBe("v0.3.0-beta.10");
  expect(newestVersion([...releases, release("v0.3.0")]).tag_name).toBe("v0.3.0");
  expect(newestVersion([])).toBeUndefined();
});

describe("the workflow", () => {
  const { on, permissions, jobs } = workflow("retry-mac-beta");

  it("runs it when a build of develop ends, however it ended, by hand, and by the clock", () => {
    expect(on).toEqual({
      workflow_run: { workflows: [workflow("build").name], types: ["completed"], branches: ["develop"] },
      schedule: [{ cron: expect.any(String) }],
      workflow_dispatch: null,
    });
    expect(jobs.retry.if).toBeUndefined();
    expect(permissions).toEqual({ contents: "read", actions: "write" });
  });

  it("has time for the wait", () => {
    const { env, run } = jobs.retry.steps.at(-1);
    expect(run).toBe('node .github/scripts/retry-mac-beta.mjs --wait "$WAIT"');
    const [, minutes] = /^\$\{\{ github\.event_name == 'workflow_run' && (\d+) \|\| 0 \}\}$/.exec(env.WAIT);
    expect(jobs.retry["timeout-minutes"]).toBeGreaterThan(Number(minutes) + 5);
  });

  it("looks for the Mac's job by the name Build gives it", () => {
    const { name, strategy } = workflow("build").jobs.mac;
    // A name that isn't from the matrix gets the matrix's values after it.
    expect(name).toBe("${{ matrix.name }}");
    expect(strategy.matrix.include.map((entry) => entry.name)).toEqual([MAC_JOB]);
  });
});

describe("the script", () => {
  let server;
  let answers;
  let requests;
  let onRequest;
  const base64 = (value) => ({ content: Buffer.from(JSON.stringify(value)).toString("base64") });

  beforeEach(async () => {
    requests = [];
    onRequest = undefined;
    answers = {
      "GET releases": [{ tag_name: "v0.3.0-beta.4", draft: false, target_commitish: "abc" }, { tag_name: "v0.3.0-beta.2", draft: false, target_commitish: "aaa" }],
      "GET contents/beta/latest.json": base64({ version: "0.3.0-beta.2" }),
      "GET actions/workflows/build.yml/runs": { workflow_runs: [{ id: 41, head_sha: "docs", status: "completed", run_attempt: 1 }, { id: 40, head_sha: "abc", status: "completed", run_attempt: 4 }] },
      "GET actions/runs/40/jobs": { jobs: waiting.jobs },
      "POST actions/runs/40/rerun-failed-jobs": {},
    };
    server = createServer((request, response) => {
      const url = new URL(request.url, "http://github");
      const call = `${request.method} ${url.pathname.replace("/repos/o/r/", "")}`;
      requests.push(call);
      let answer = answers[call];
      const commit = url.searchParams.get("head_sha");
      if (commit) answer = { workflow_runs: answer.workflow_runs.filter((run) => run.head_sha === commit) };
      response.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(answer ?? { message: "Not Found" }));
      onRequest?.(call);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  const run = async (...args) => {
    const env = { ...process.env, GITHUB_REPOSITORY: "o/r", GH_TOKEN: "x", GITHUB_API_URL: `http://127.0.0.1:${server.address().port}` };
    return promisify(execFile)(process.execPath, [script, ...args], { env }).then(
      ({ stdout }) => ({ passed: true, output: stdout }),
      ({ stdout, stderr }) => ({ passed: false, output: stdout + stderr }),
    );
  };
  const started = () => requests.filter((call) => call.startsWith("POST"));

  it("re-runs the failed jobs of the build that made the beta, not of the newest one", async () => {
    expect(await run()).toEqual({ passed: true, output: "::notice::Macs are offered 0.3.0-beta.2, not 0.3.0-beta.4 yet: running what's left of its build again (try 5).\n" });
    expect(started()).toEqual(["POST actions/runs/40/rerun-failed-jobs"]);
  });

  it("starts nothing with --dry-run, once Macs are offered it, or while a build is going", async () => {
    expect((await run("--dry-run")).output).toContain("(try 5)");
    answers["GET actions/workflows/build.yml/runs"].workflow_runs[0].status = "queued";
    expect((await run()).output).toContain("still going");
    answers["GET contents/beta/latest.json"] = base64({ version: "0.3.0-beta.4" });
    expect((await run()).output).toContain("the newest version");
    expect(started()).toEqual([]);
  });

  it("waits before it starts one, when asked to", async () => {
    const began = Date.now();
    const result = await run("--wait", "0.01");
    expect(Date.now() - began).toBeGreaterThanOrEqual(600);
    expect(result.output).toContain("Looking again in 0.01 minutes, before starting the Mac build of 0.3.0-beta.4.");
    expect(started()).toEqual(["POST actions/runs/40/rerun-failed-jobs"]);
  });

  it("starts nothing when a build of develop started while it waited", async () => {
    onRequest = (call) => {
      if (call === "GET actions/runs/40/jobs") answers["GET actions/workflows/build.yml/runs"].workflow_runs[0].status = "in_progress";
    };
    const result = await run("--wait", "0.01");
    expect(result).toMatchObject({ passed: true, output: expect.stringContaining("still going") });
    expect(started()).toEqual([]);
  });

  it("doesn't wait when there's nothing to start", async () => {
    answers["GET contents/beta/latest.json"] = base64({ version: "0.3.0-beta.4" });
    // Longer than the test may take.
    expect(await run("--wait", "15")).toEqual({ passed: true, output: "::notice::Macs are offered 0.3.0-beta.4, the newest version.\n" });
  });

  it("refuses a wait that isn't a number, and an option it doesn't know", async () => {
    for (const args of [["--wait", "soon"], ["--dryrun"]]) {
      const result = await run(...args);
      expect(result.passed, args.join(" ")).toBe(false);
      expect(result.output).toContain("::error::");
    }
    expect(started()).toEqual([]);
  });

  it("takes a channel that isn't there for no beta", async () => {
    delete answers["GET contents/beta/latest.json"];
    expect((await run()).output).toContain("Macs are offered no beta");
    expect(started()).toHaveLength(1);
  });

  it("fails when GitHub refuses to re-run it", async () => {
    delete answers["POST actions/runs/40/rerun-failed-jobs"];
    const result = await run();
    expect(result.passed).toBe(false);
    expect(result.output).toContain("::error::GitHub answered 404 for actions/runs/40/rerun-failed-jobs");
  });
});
