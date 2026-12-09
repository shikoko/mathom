import { describe, expect, it } from "vitest";
import type { PlaceKind } from "./api";
import { fitsIn, kindsInside } from "./placeKinds";

const KINDS: PlaceKind[] = ["home", "level", "room", "zone", "furniture", "container"];

describe("what goes inside what", () => {
  it("puts furniture in rooms and zones only", () => {
    expect(KINDS.filter((k) => fitsIn("furniture", k))).toEqual(["room", "zone"]);
  });

  it("puts boxes anywhere below a room, boxes too", () => {
    expect(KINDS.filter((k) => fitsIn("container", k))).toEqual(["room", "zone", "furniture", "container"]);
  });

  it("never offers to add what can't go there", () => {
    for (const parent of KINDS) {
      for (const hasLevels of [false, true]) {
        for (const kind of kindsInside(parent, hasLevels)) expect(fitsIn(kind, parent)).toBe(true);
      }
    }
  });

  it("adds furniture to a room first, and levels only to a home that has them", () => {
    expect(kindsInside("room", false)[0]).toBe("furniture");
    expect(kindsInside("home", true)).toEqual(["level"]);
  });
});
