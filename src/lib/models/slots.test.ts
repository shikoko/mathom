import { describe, expect, it } from "vitest";
import { fillsNote, howTo } from "./slots";

describe("a room's shape and look", () => {
  it("says what a first scan becomes", () => {
    expect(fillsNote("mesh", {})).toBe("It becomes the room's shape: its walls, its size and the furniture in it.");
    expect(fillsNote("splat", {})).toBe("It becomes the room's look: how it really looks, to look around in.");
  });

  it("says which scan it replaces", () => {
    expect(fillsNote("splat", { splat: "old.spz" })).toBe("It replaces the room's look, old.spz.");
    expect(fillsNote("mesh", { mesh: "old.glb" })).toBe("It replaces the room's shape, old.glb.");
  });

  it("says the other one stays, and a look lines up with the shape", () => {
    expect(fillsNote("mesh", { splat: "room.spz" })).toBe(
      "It becomes the room's shape: its walls, its size and the furniture in it. Its look, room.spz, stays.",
    );
    expect(fillsNote("splat", { mesh: "room.glb", splat: "old.spz" })).toBe(
      "It replaces the room's look, old.spz. Its shape, room.glb, stays and the look lines up with it.",
    );
  });

  it("says how to make each", () => {
    expect(howTo("splat")).toContain("SPZ or PLY");
    expect(howTo("mesh")).toContain("walls");
    expect(howTo(null)).not.toContain("room");
  });
});
