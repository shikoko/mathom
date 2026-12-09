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

// Every colour on screen comes from a theme token, so that a theme, built in
// or someone's own, recolours all of it. These read the interface's source.

const sources = import.meta.glob(["/src/**/*.svelte", "/src/**/*.css"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Scripts, for the custom properties they set on elements. */
const scripts = import.meta.glob(["/src/**/*.ts", "!/src/**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** The files that hold the tokens' values. */
const TOKEN_HOMES = ["/src/themes.css", "/src/app.css"];

const NAMED = /\b(black|white|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|navy|teal|cyan|magenta|lime|maroon|olive|aqua|fuchsia)\b/i;
const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;

const strip = (text: string, pattern: RegExp) => text.replace(pattern, (m) => m.replace(/[^\n]/g, " "));

/** A file split into its styles and its markup, comments and scripts blanked. */
function parts(path: string, text: string): { styles: string; markup: string } {
  text = strip(text, /\/\*[\s\S]*?\*\//g);
  text = strip(text, /<!--[\s\S]*?--!?>/g);
  if (path.endsWith(".css")) return { styles: text, markup: "" };
  text = strip(text, /<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi);
  const styles = [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi)].map((m) => m[1]).join("\n");
  return { styles, markup: strip(text, /<style\b[^>]*>[\s\S]*?<\/style\b[^>]*>/gi) };
}

/** What's left of a line once the colours it may use are taken out: white or
 * black mixed into a token, to tint or shade it, and black fading to
 * transparent in a mask, where only how solid it is counts. */
function allowed(line: string): string {
  line = line.replace(/,\s*(?:black|white)(?:\s+\d+%)?\s*\)/g, ")");
  if (/gradient\(/.test(line) && /\btransparent\b/.test(line)) line = line.replace(/#000\b|\bblack\b/g, "");
  return line;
}

describe("colours in components", () => {
  it("come from theme tokens, never a colour of their own", () => {
    const found: string[] = [];
    for (const [path, text] of Object.entries(sources)) {
      const { styles, markup } = parts(path, text);
      styles.split("\n").forEach((line) => {
        if (TOKEN_HOMES.includes(path) && /^\s*--[\w-]+\s*:/.test(line)) return;
        const rest = allowed(line).replace(/--[\w-]+/g, "");
        const value = rest.match(/^\s*[a-z-]+\s*:(.*[^{\s])\s*$/)?.[1] ?? "";
        if (LITERAL.test(rest) || NAMED.test(value)) found.push(`${path}: ${line.trim()}`);
      });
      markup.split("\n").forEach((line) => {
        if (LITERAL.test(allowed(line))) found.push(`${path}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });

  it("only use tokens that exist", () => {
    const defined = new Set<string>();
    const used = new Map<string, string>();
    for (const [path, text] of Object.entries(sources)) {
      for (const m of text.matchAll(/(?:^|[\s;{(])--([\w-]+)\s*:|style:--([\w-]+)|setProperty\(\s*["']--([\w-]+)/g))
        defined.add(m[1] ?? m[2] ?? m[3]);
      // Not a name put together in a template, like var(--swatch-${id}).
      for (const m of text.matchAll(/var\(--([\w-]+)(?![\w$-])/g)) used.set(m[1], path);
    }
    for (const text of Object.values(scripts)) {
      for (const m of text.matchAll(/setProperty\(\s*["']--([\w-]+)/g)) defined.add(m[1]);
    }
    const missing = [...used].filter(([name]) => !defined.has(name)).map(([name, path]) => `--${name} in ${path}`);
    expect(missing).toEqual([]);
  });
});

describe("the token list in themes.css", () => {
  it("names every token the themes set, and nothing else", () => {
    const head = css.slice(0, css.indexOf("*/"));
    const listed = [...head.matchAll(/^\s+--([\w-]+)\s/gm)].map((m) => m[1]).sort();
    const derived = css.match(/:root,\s*\[data-theme\]\s*\{([^}]*)\}/)?.[1] ?? "";
    const set = [...new Set([...tokens(THEMES[0].id), ...[...derived.matchAll(/--([\w-]+):/g)].map((m) => m[1])])].sort();
    expect(listed).toEqual(set);
  });
});
