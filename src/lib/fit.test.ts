import { describe, expect, it } from "vitest";
import css from "../app.css?raw";
import { figureSize, keepWhole, monoWidth } from "./fit";
import { KINDS } from "./widgets";

describe("fitting text", () => {
  it("knows how wide mono text is", () => {
    expect(monoWidth("16", 20)).toBe(24);
    expect(monoWidth("ITEMS", 10, 0.08)).toBeCloseTo(34);
  });

  it("sizes a figure to the width, between its smallest and biggest", () => {
    expect(figureSize("€8,840", 72, 56)).toBeCloseTo(20);
    expect(figureSize("7", 400, 56)).toBe(56);
    expect(figureSize("€8,813,480", 20, 56, 10)).toBe(10);
  });

  it("keeps a short name on one line, and lets a long one wrap", () => {
    expect(keepWhole("Winter jacket")).toBe("Winter jacket");
    expect(keepWhole("Camera")).toBe("Camera");
    const long = "Cordless drill with two batteries and a case";
    expect(keepWhole(long)).toBe(long);
  });
});

// Text in a widget never stops at an edge mid-word: it ends in "…", by
// sitting in `.one-line` or `.few-lines`. Those work on any box, where
// `text-overflow` of a widget's own does nothing on a flex box, which is how
// a name got cut with no "…". These read the widgets' source.

const widgets = import.meta.glob("/src/lib/widgets/*.svelte", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;
const home = (
  import.meta.glob("/src/lib/screens/Home.svelte", { query: "?raw", import: "default", eager: true }) as Record<string, string>
)["/src/lib/screens/Home.svelte"];

/** A component's style rules, comments taken out. */
function rules(text: string): { selector: string; body: string }[] {
  const styles = [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi)].map((m) => m[1]).join("\n");
  const plain = styles.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
}

describe("text in widgets", () => {
  it("ends in … through the shared classes, not a text-overflow or line clamp of its own", () => {
    const found: string[] = [];
    for (const [path, text] of Object.entries(widgets)) {
      for (const r of rules(text)) {
        if (/(^|[\s;])(text-overflow|(-webkit-)?line-clamp)\s*:/.test(r.body)) found.push(`${path}: ${r.selector}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("is never kept on one line and cut off with nothing to say so", () => {
    const found: string[] = [];
    for (const [path, text] of Object.entries(widgets)) {
      for (const r of rules(text)) {
        if (/white-space\s*:\s*nowrap/.test(r.body) && /overflow(-x)?\s*:\s*(hidden|clip)/.test(r.body))
          found.push(`${path}: ${r.selector}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("is drawn by a widget's own component, where these checks reach it", () => {
    const snippet = home.match(/\{#snippet widgetBody\([\s\S]*?\{\/snippet\}/)?.[0] ?? "";
    expect([...snippet.matchAll(/<([a-zA-Z][\w.-]*)/g)].map((m) => m[1])).toEqual(["WidgetBody"]);
    const body = widgets["/src/lib/widgets/WidgetBody.svelte"]?.split("</script>")[1] ?? "";
    expect(body).not.toBe("");
    const tags = [...body.matchAll(/<([a-zA-Z][\w.-]*)/g)].map((m) => m[1]);
    expect(tags.filter((t) => !/^[A-Z]/.test(t))).toEqual([]);
    for (const kind of KINDS.filter((k) => k !== "house")) expect(body, kind).toContain(`"${kind}"`);
  });

  it("has the shared classes to sit in", () => {
    expect(css).toMatch(/\.one-line\s*\{[^}]*text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.few-lines\s*\{[^}]*-webkit-line-clamp:/);
  });
});
