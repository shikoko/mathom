import { describe, expect, it } from "vitest";
import { PROVIDERS, provider, startingModel, usable } from "./catalogue";

describe("prices", () => {
  it("points every provider that bills at its own price list, and names no prices", () => {
    for (const p of PROVIDERS.filter((p) => p.runs === "cloud")) {
      expect(p.pricesUrl).toMatch(/^https:\/\//);
      for (const m of p.models) expect(m.note).not.toMatch(/[¢$€]|\bcents?\b/);
    }
  });
});

describe("models a key can use", () => {
  const claude = provider("anthropic");

  it("offers the known models the key can use, and starts on the recommended one", () => {
    const available = ["claude-opus-5-5", "claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-4-8"];
    expect(usable(claude, available).map((m) => m.id)).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
    expect(startingModel(claude, available)).toBe("claude-sonnet-5-5");
  });

  it("starts on another when the recommended one isn't there", () => {
    expect(startingModel(claude, ["claude-haiku-5-5"])).toBe("claude-haiku-5-5");
  });

  it("offers the provider's own models when it has moved on from these", () => {
    const models = usable(claude, ["claude-sonnet-6", "claude-haiku-6", "something-else"]);
    expect(models.map((m) => m.id)).toEqual(["claude-sonnet-6", "claude-haiku-6"]);
    expect(models[0].note).toBe("");
  });

  it("offers them all when the key's list is empty", () => {
    expect(usable(claude, [])).toHaveLength(3);
  });
});
