import { describe, expect, it } from "vitest";
import { COLUMNS, wordmark } from "./led";

/** The lit cells of the name, and where the cursor's cells are, from the markup. */
function read(svg: string) {
  const cell = /<rect x="(\d+)" y="(\d+)"[^>]*?(class="on")?\/>/g;
  const [name, cursor] = svg.split('<g class="cursor');
  const lit = [...name.matchAll(cell)].filter((m) => m[3]).length;
  const cursorAt = [...cursor.matchAll(cell)].map((m) => Number(m[1]));
  return { lit, cursorAt: Math.min(...cursorAt) };
}

describe("the setup's wordmark", () => {
  // Lit cells in M, A, T, H, O, M.
  const ALL = 18 + 18 + 11 + 17 + 16 + 18;

  it("is the whole name, with the cursor after it", () => {
    const { lit, cursorAt } = read(wordmark({ pitch: 9 }));
    expect(lit).toBe(ALL);
    expect(cursorAt).toBe(COLUMNS * 9);
  });

  it("is written column by column, the cursor at the front", () => {
    const { lit, cursorAt } = read(wordmark({ written: 6, pitch: 9 }));
    // Just the M (its blank column is under the cursor).
    expect(lit).toBe(18);
    expect(cursorAt).toBe(6 * 9);
  });

  it("is only the cursor when nothing's written", () => {
    const { lit, cursorAt } = read(wordmark({ written: 0, pitch: 9 }));
    expect(lit).toBe(0);
    expect(cursorAt).toBe(0);
  });

  it("blinks only when nothing's happening", () => {
    expect(wordmark()).toContain('class="cursor blink"');
    expect(wordmark({ blink: false })).toContain('class="cursor"');
    expect(wordmark({ error: true })).toContain(" error");
  });
});
