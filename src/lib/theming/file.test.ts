import { describe, expect, it } from "vitest";
import { STARTS } from "./derive";
import { fromFile, isCustomId, newId, parse, toFile, type CustomTheme } from "./file";

const paper: CustomTheme = {
  id: "custom-paper01",
  name: "Paper",
  base: STARTS.find((s) => s.id === "paper")!.base,
  overrides: { tile: "#e0dccf" },
};

describe("theme files", () => {
  it("reads back what it writes, as a new theme", () => {
    const back = fromFile(toFile(paper));
    expect(back.name).toBe("Paper");
    expect(back.base).toEqual(paper.base);
    expect(back.overrides).toEqual(paper.overrides);
    expect(back.id).not.toBe(paper.id);
    expect(isCustomId(back.id)).toBe(true);
  });

  it("says what it is, without the theme's id", () => {
    const data = JSON.parse(toFile(paper));
    expect(data.format).toBe("mathom-theme");
    expect(data.version).toBe(1);
    expect(data.id).toBeUndefined();
  });

  it("turns down files that aren't themes", () => {
    expect(() => fromFile("not json")).toThrow("That file isn't a MATHOM theme.");
    expect(() => fromFile(JSON.stringify({ name: "x", base: paper.base }))).toThrow();
    expect(() => fromFile(JSON.stringify({ format: "mathom-theme", base: { ...paper.base, bg: "red" } }))).toThrow();
    expect(() => fromFile(JSON.stringify({ format: "mathom-theme" }))).toThrow();
  });

  it("drops what it doesn't know and keeps names short", () => {
    const theme = parse({
      name: "  " + "A".repeat(60) + "  ",
      base: { ...paper.base, bg: "#F2EFE8" },
      overrides: { tile: "#ABCDEF", "not-a-token": "#000000", text: "url(x)", shadow: "#000000" },
    })!;
    expect(theme.name).toHaveLength(40);
    expect(theme.base.bg).toBe("#f2efe8");
    expect(theme.overrides).toEqual({ tile: "#abcdef" });
    expect(parse({ base: paper.base })!.name).toBe("Imported theme");
  });

  it("only takes ids it made", () => {
    expect(isCustomId(newId())).toBe(true);
    expect(isCustomId("ion")).toBe(false);
    expect(isCustomId('custom-x"] { }')).toBe(false);
  });
});
