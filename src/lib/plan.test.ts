import { describe, expect, it } from "vitest";
import { furnitureOf, layoutPins, layoutRooms, pinPoint, project, viewBox } from "./plan";
import type { Place } from "./api/types";

function place(over: Partial<Place> & Pick<Place, "id" | "kind" | "name">): Place {
  return {
    parentId: null,
    position: 0,
    rect: null,
    pin: null,
    roomId: null,
    ancestors: [],
    itemCount: 0,
    totalCount: 0,
    ...over,
  };
}

describe("projection", () => {
  it("turns the plan 45° and tilts it", () => {
    const [x0, y0] = project(0, 0);
    const [x1, y1] = project(100, 0);
    const [x2, y2] = project(0, 100);
    expect(x0).toBe(0);
    expect(y0).toBe(0);
    // Along the plan's x axis the screen goes right and up; along y, right and down.
    expect(x1).toBeGreaterThan(0);
    expect(y1).toBeLessThan(0);
    expect(x2).toBeGreaterThan(0);
    expect(y2).toBeGreaterThan(0);
    // Raising a point moves it up the screen.
    expect(project(0, 0, 20)[1]).toBeLessThan(0);
  });

  it("fits every room in the view box", () => {
    const rooms = layoutRooms([
      place({ id: "a", kind: "room", name: "A", rect: { x: 0, y: 0, w: 200, h: 100 } }),
      place({ id: "b", kind: "room", name: "B", rect: { x: 200, y: 0, w: 100, h: 100 } }),
    ]);
    const box = viewBox(rooms, 20, 0);
    for (const [x, y] of [project(0, 0), project(300, 100), project(300, 0, 20), project(0, 100)]) {
      expect(x).toBeGreaterThanOrEqual(box.x - 1e-9);
      expect(x).toBeLessThanOrEqual(box.x + box.w + 1e-9);
      expect(y).toBeGreaterThanOrEqual(box.y - 1e-9);
      expect(y).toBeLessThanOrEqual(box.y + box.h + 1e-9);
    }
  });
});

describe("layout", () => {
  it("keeps placed rooms and lines up new ones below", () => {
    const rooms = layoutRooms([
      place({ id: "a", kind: "room", name: "A", rect: { x: 0, y: 0, w: 620, h: 400 } }),
      place({ id: "b", kind: "room", name: "B" }),
      place({ id: "c", kind: "room", name: "C" }),
      place({ id: "d", kind: "furniture", name: "Desk" }),
    ]);
    expect(rooms.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(rooms[1].rect).toEqual({ x: 0, y: 400, w: 160, h: 140 });
    expect(rooms[2].rect).toEqual({ x: 160, y: 400, w: 160, h: 140 });
  });

  it("gives furniture without a spot a steady one inside its room", () => {
    const room = { x: 100, y: 100, w: 200, h: 150 };
    const a = pinPoint("desk", null, room);
    expect(pinPoint("desk", null, room)).toEqual(a);
    expect(a.x).toBeGreaterThanOrEqual(124);
    expect(a.x).toBeLessThanOrEqual(276);
    expect(a.y).toBeGreaterThanOrEqual(124);
    expect(a.y).toBeLessThanOrEqual(226);
    expect(pinPoint("desk", { x: 1, y: 2 }, room)).toEqual({ x: 1, y: 2 });
  });

  it("pins furniture in laid-out rooms only", () => {
    const places = [
      place({ id: "r", kind: "room", name: "R", rect: { x: 0, y: 0, w: 100, h: 100 }, roomId: "r" }),
      place({ id: "f", kind: "furniture", name: "F", roomId: "r", pin: { x: 50, y: 50 } }),
      place({ id: "g", kind: "furniture", name: "G", roomId: "gone" }),
    ];
    expect(layoutPins(places, layoutRooms(places))).toEqual([{ id: "f", roomId: "r", x: 50, y: 50 }]);
  });

  it("finds the furniture a box is in", () => {
    const box = place({
      id: "c",
      kind: "container",
      name: "Box",
      ancestors: [
        { id: "h", name: "Home", kind: "home" },
        { id: "r", name: "Garage", kind: "room" },
        { id: "s", name: "Shelf", kind: "furniture" },
      ],
    });
    expect(furnitureOf(box)).toBe("s");
    expect(furnitureOf({ ...box, ancestors: box.ancestors.slice(0, 2) })).toBeNull();
  });
});
