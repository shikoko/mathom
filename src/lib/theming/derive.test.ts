import { describe, expect, it } from "vitest";
import css from "../../themes.css?raw";
import { THEMES } from "../themes";
import { contrast, distance } from "./colour";
import { PICKED, STARTS, TOKENS, checks, css as themeCss, derive, fix, type Base, type Tokens } from "./derive";

/** A built-in theme's tokens, as written in themes.css. */
function written(id: string): Tokens {
  const block = css.match(new RegExp(`\\[data-theme="${id}"\\]\\s*\\{([^}]*)\\}`))![1];
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]])) as Tokens;
}

const picks = (t: Tokens): Base => Object.fromEntries(PICKED.map((key) => [key, t[key]])) as unknown as Base;

const PAPER = STARTS.find((s) => s.id === "paper")!.base;

describe("making a theme from six colours", () => {
  it("writes every token a built-in theme sets", () => {
    for (const t of THEMES) expect([...TOKENS].sort(), t.id).toEqual(Object.keys(written(t.id)).sort());
  });

  it("comes close to the built-in themes from their picks", () => {
    for (const t of THEMES) {
      const hand = written(t.id);
      const made = derive(picks(hand));
      const average = TOKENS.reduce((sum, token) => sum + distance(made[token], hand[token]), 0) / TOKENS.length;
      expect(average, t.id).toBeLessThan(2);
    }
  });

  it("starts from the built-in themes' own picks", () => {
    for (const t of THEMES) expect(STARTS.find((s) => s.id === t.id)?.base, t.id).toEqual(picks(written(t.id)));
  });

  it("keeps the picks and anything set by hand", () => {
    const made = derive(PAPER, { tile: "#abcdef" });
    for (const key of PICKED) if (key !== "danger") expect(made[key]).toBe(PAPER[key]);
    expect(made.tile).toBe("#abcdef");
  });

  it("makes a light theme that reads well", () => {
    const made = derive(PAPER);
    for (const c of checks(made)) expect(c.ratio, c.name).toBeGreaterThanOrEqual(c.need);
    // Cards step down from the page, and a room's walls are darker than its floor.
    expect(contrast(made["surface-2"], "#000000")).toBeLessThan(contrast(made.bg, "#000000"));
    expect(contrast(made["tile-wall"], "#000000")).toBeLessThan(contrast(made.tile, "#000000"));
  });

  it("gives a light theme light controls and softer shadows", () => {
    const light = themeCss('[data-theme="x"]', derive(PAPER));
    expect(light).toContain("color-scheme: light;");
    expect(light).toMatch(/--shadow: color-mix\(in srgb, #[0-9a-f]{6} 40%, transparent\);/);
    expect(themeCss('[data-theme="x"]', derive(STARTS[0].base))).not.toContain("color-scheme");
  });

  it("fixes what's hard to read", () => {
    const hard: Base = { bg: "#202020", text: "#4a4a4a", accent: "#2a2a2a", danger: "#3a0000", ok: "#00aa00", notice: "#aa8800" };
    expect(checks(derive(hard)).some((c) => c.ratio < c.need)).toBe(true);
    const fixed = fix(hard, {});
    for (const c of checks(derive(fixed.base, fixed.overrides))) expect(c.ratio, c.name).toBeGreaterThanOrEqual(c.need);
    expect(fixed.base.bg).toBe(hard.bg);
  });

  it("leaves colours set by hand alone when fixing", () => {
    const fixed = fix({ ...PAPER, text: "#c0c0c0" }, { "accent-ink": "#c2410c" });
    expect(fixed.overrides["accent-ink"]).toBe("#c2410c");
  });
});
