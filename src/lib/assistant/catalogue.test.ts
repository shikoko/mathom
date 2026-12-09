import { describe, expect, it } from "vitest";
import { costLabel, photoCents, provider, startingModel, usable } from "./catalogue";

describe("photo costs", () => {
  it("adds up a photo's tokens at the provider's price", () => {
    // 2,600 tokens in at $2 a million and 800 out at $10 a million.
    expect(photoCents(2, 10)).toBeCloseTo(1.32);
  });

  it("rounds roughly, since photos differ", () => {
    expect(costLabel(photoCents(0.1, 0.5))).toBe("≈ 0.1¢");
    expect(costLabel(photoCents(1, 5))).toBe("≈ 0.7¢");
    expect(costLabel(photoCents(2, 10))).toBe("≈ 1¢");
    expect(costLabel(photoCents(4, 20))).toBe("≈ 3¢");
    expect(costLabel(null)).toBe("See their prices");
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
    expect(models[0].cents).toBeNull();
  });

  it("offers them all when the key's list is empty", () => {
    expect(usable(claude, [])).toHaveLength(3);
  });
});
