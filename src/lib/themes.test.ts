import { describe, expect, it } from "vitest";
import css from "../themes.css?raw";
import { DEFAULT_THEME, THEMES, isTheme } from "./themes";

/** The custom properties one theme's block in themes.css sets. */
function tokens(id: string): string[] {
  const block = css.match(new RegExp(`\\[data-theme="${id}"\\]\\s*\\{([^}]*)\\}`));
  if (!block) return [];
  return [...block[1].matchAll(/--([\w-]+):/g)].map((m) => m[1]).sort();
}

describe("themes", () => {
  it("has a block in themes.css for every theme", () => {
    for (const t of THEMES) expect(tokens(t.id).length, t.id).toBeGreaterThan(0);
  });

  it("sets the same tokens in every theme", () => {
    const first = tokens(THEMES[0].id);
    for (const t of THEMES) expect(tokens(t.id), t.id).toEqual(first);
  });

  it("makes the default theme the page's own colours", () => {
    expect(css).toMatch(new RegExp(`:root,\\s*\\[data-theme="${DEFAULT_THEME}"\\]`));
  });

  it("only accepts themes it knows", () => {
    expect(isTheme("ion")).toBe(true);
    expect(isTheme("ember")).toBe(true);
    expect(isTheme("neon")).toBe(false);
    expect(isTheme(null)).toBe(false);
  });
});
