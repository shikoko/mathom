import { describe, expect, it } from "vitest";
import type { Place } from "./api";
import { whatGoes } from "./placeDeletes";

function place(p: Partial<Place> & Pick<Place, "id" | "kind">): Place {
  return {
    parentId: null,
    name: p.id,
    position: 0,
    rect: null,
    outline: null,
    pin: null,
    color: null,
    roomId: null,
    zoneId: null,
    levelId: null,
    ancestors: [],
    itemCount: 0,
    totalCount: 0,
    ...p,
  };
}

const crumb = (p: Place) => ({ id: p.id, name: p.name, kind: p.kind });
const ground = place({ id: "ground", kind: "level", totalCount: 5 });
const office = place({ id: "office", kind: "room", ancestors: [crumb(ground)], totalCount: 4 });
const desk = place({ id: "desk", kind: "furniture", ancestors: [crumb(ground), crumb(office)], totalCount: 2 });
const drawer = place({ id: "drawer", kind: "container", ancestors: [crumb(ground), crumb(office), crumb(desk)] });
const corner = place({ id: "corner", kind: "zone", ancestors: [crumb(ground), crumb(office)], totalCount: 1 });
const bathroom = place({ id: "bathroom", kind: "room", ancestors: [crumb(ground)], totalCount: 1 });
const hallway = place({ id: "hallway", kind: "room", ancestors: [crumb(ground)] });
const places = [ground, office, desk, drawer, corner, bathroom, hallway];

describe("what goes with a place", () => {
  it("names the places inside and says the items stay", () => {
    expect(whatGoes(office, places)).toBe(
      "Its 1 zone, 1 piece of furniture and 1 box or bag go with it. The 4 items in it stay in Items, with no place.",
    );
    expect(whatGoes(ground, places)).toBe(
      "Its 3 rooms, 1 zone, 1 piece of furniture and 1 box or bag go with it. The 5 items in it stay in Items, with no place.",
    );
    expect(whatGoes(desk, places)).toBe("Its 1 box or bag goes with it. The 2 items in it stay in Items, with no place.");
  });

  it("says when only items are in it", () => {
    expect(whatGoes(bathroom, places)).toBe("The item in it stays in Items, with no place.");
  });

  it("lets an empty place, or a zone, go without asking", () => {
    expect(whatGoes(hallway, places)).toBeNull();
    expect(whatGoes(drawer, places)).toBeNull();
    expect(whatGoes(corner, places)).toBeNull();
  });
});
