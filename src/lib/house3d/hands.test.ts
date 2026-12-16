import { describe, expect, it } from "vitest";
import { Hands } from "./hands";

describe("Hands", () => {
  it("turns with the left button, and only that from afar", () => {
    const hands = new Hands();
    expect(hands.down(1, 10, 10, 2, false, false)).toBe(null);
    expect(hands.down(1, 10, 10, 0, true, false)).toBe("turn");
    expect(hands.down(2, 50, 10, 0, false, false)).toBe(null);
    expect(hands.move(1, 20, 10)).toBe(null);
  });

  it("slides a set with the right or middle button, or Shift", () => {
    for (const [button, shift] of [
      [2, false],
      [1, false],
      [0, true],
    ] as const) {
      const hands = new Hands();
      expect(hands.down(1, 10, 10, button, shift, true)).toBe("slide");
      expect(hands.move(1, 25, 4)).toEqual({ dx: 15, dy: -6, zoom: 1, x: 25, y: 4 });
      hands.up(1);
      expect(hands.grip).toBe(null);
    }
  });

  it("pinches a set with two fingers, about their middle", () => {
    const hands = new Hands();
    expect(hands.down(1, 100, 100, 0, false, true)).toBe("turn");
    expect(hands.down(2, 200, 100, 0, false, true)).toBe("pinch");
    const moved = hands.move(2, 300, 100);
    expect(moved?.zoom).toBeCloseTo(2);
    expect(moved?.dx).toBeCloseTo(50);
    expect(moved?.x).toBeCloseTo(200);
  });

  it("slides on with the finger that's left after a pinch", () => {
    const hands = new Hands();
    hands.down(1, 100, 100, 0, false, true);
    hands.down(2, 200, 100, 0, false, true);
    hands.up(2);
    expect(hands.grip).toBe("slide");
    expect(hands.move(1, 110, 100)).toEqual({ dx: 10, dy: 0, zoom: 1, x: 110, y: 100 });
    expect(hands.down(3, 0, 0, 0, false, true)).toBe("pinch");
    expect(hands.down(4, 0, 0, 0, false, true)).toBe(null);
  });
});
