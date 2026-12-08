import { describe, expect, it } from "vitest";
import { colourName, isCustom, roomHue } from "./colours";

describe("room colours", () => {
  it("turns swatches and custom colours into CSS", () => {
    expect(roomHue("teal")).toBe("var(--swatch-teal)");
    expect(roomHue("#3A7BFF")).toBe("#3a7bff");
    expect(roomHue(null)).toBeNull();
    expect(roomHue("red-ish")).toBeNull();
  });

  it("names them", () => {
    expect(colourName("violet")).toBe("Violet");
    expect(colourName("#3a7bff")).toBe("Custom #3a7bff");
    expect(colourName(null)).toBe("No colour");
    expect(isCustom("#12345")).toBe(false);
  });
});
