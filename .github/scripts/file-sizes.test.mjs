import { describe, expect, it } from "vitest";
import { LIMIT, SVELTE_LIMIT, lineCount, problems, repoLengths } from "./file-sizes.mjs";

describe("file sizes", () => {
  it("every code file in the repository is within its limit", () => {
    expect(problems(repoLengths())).toEqual([]);
  });

  it("counts lines as wc -l does", () => {
    expect(lineCount("")).toBe(0);
    expect(lineCount("one\n")).toBe(1);
    expect(lineCount("one\ntwo")).toBe(2);
    expect(lineCount("one\ntwo\n\n")).toBe(3);
  });

  it("holds a component to more lines than other code", () => {
    expect(problems({ "a.svelte": SVELTE_LIMIT, "a.ts": LIMIT }, {})).toEqual([]);
    const found = problems({ "b.svelte": SVELTE_LIMIT + 1, "b.rs": LIMIT + 1 }, {});
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(/^b\.svelte has 501 lines; the limit is 500\. Split it/);
    expect(found[1]).toMatch(/^b\.rs has 401 lines; the limit is 400\./);
  });

  it("lets a listed file stay as long as it was, but not grow", () => {
    expect(problems({ "big.ts": 900 }, { "big.ts": 900 })).toEqual([]);
    expect(problems({ "big.ts": 901 }, { "big.ts": 900 })[0]).toMatch(/has grown from 900 to 901 lines/);
  });

  it("asks for the list to follow a listed file down, and off it", () => {
    expect(problems({ "big.ts": 850 }, { "big.ts": 900 })[0]).toMatch(/lower its entry in OVER .* to 850\.$/);
    expect(problems({ "big.ts": 300 }, { "big.ts": 900 })[0]).toMatch(/down to 300 lines, within the limit: take it off OVER/);
    expect(problems({}, { "gone.ts": 900 })[0]).toMatch(/gone\.ts is gone: take it off OVER/);
  });
});
