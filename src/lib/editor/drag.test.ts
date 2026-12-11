import { describe, expect, it } from "vitest";
import { type RoomShape, type ZoneShape, footprint } from "../plan";
import { rectCorners } from "../shape";
import {
  type Floor,
  areaOf,
  check,
  cornerLanding,
  drawnCorners,
  freeOrSquare,
  landing,
  landingCorners,
  reshaped,
  roomDrag,
  same,
  unchanged,
  warning,
} from "./drag";

// A kitchen with a pantry in its corner, and a hall beside it, wall to wall.
const kitchen: RoomShape = { id: "kitchen", name: "Kitchen", rect: { x: 0, y: 0, w: 100, h: 100 } };
const hall: RoomShape = { id: "hall", name: "Hall", rect: { x: 100, y: 0, w: 100, h: 100 } };
const pantry: ZoneShape = { id: "pantry", name: "Pantry", roomId: "kitchen", rect: { x: 0, y: 0, w: 40, h: 40 } };
const floor: Floor = { rooms: [kitchen, hall], zones: [pantry] };
const start = { x: 50, y: 50 };

describe("checking where a room or zone can go", () => {
  it("finds rooms and zones by id", () => {
    expect(areaOf(floor, "hall")).toBe(hall);
    expect(areaOf(floor, "pantry")).toBe(pantry);
    expect(areaOf(floor, null)).toBeUndefined();
  });

  it("stops a room from overlapping another", () => {
    const found = check(floor, kitchen, rectCorners({ x: 50, y: 0, w: 100, h: 100 }));
    expect(found.blocked).toEqual([hall]);
    expect(warning({ ...roomDrag(floor, kitchen, null, null, false, start), ...found })).toBe("Overlaps Hall");
  });

  it("keeps a zone inside its room", () => {
    const found = check(floor, pantry, rectCorners({ x: 80, y: 0, w: 40, h: 40 }));
    expect(found.outside).toBe(true);
    expect(found.blocked).toEqual([]);
    expect(warning({ ...roomDrag(floor, pantry, null, null, false, start), ...found })).toBe("Keep it in Kitchen");
  });

  it("won't shrink a room off its zones", () => {
    const found = check(floor, kitchen, rectCorners({ x: 50, y: 0, w: 50, h: 100 }));
    expect(found.strays).toEqual([pantry]);
    expect(warning({ ...roomDrag(floor, kitchen, null, null, false, start), ...found })).toBe("Pantry wouldn't fit");
  });

  it("won't have walls that cross", () => {
    const bowtie = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
    ];
    const found = check(floor, kitchen, bowtie);
    expect(found).toMatchObject({ crossed: true, blocked: [], strays: [] });
    expect(warning({ ...roomDrag(floor, kitchen, null, null, false, start), ...found })).toBe("Walls cross");
  });
});

describe("dragging a room", () => {
  it("lands on the grid, or where the magnet pulls it", () => {
    const d = { ...roomDrag(floor, kitchen, null, null, false, start), dx: 13, dy: 4 };
    expect(landing(d)).toEqual({ x: 10, y: 0, w: 100, h: 100 });
    d.pull = { dx: 2, dy: null };
    expect(landing(d)).toEqual({ x: 15, y: 0, w: 100, h: 100 });
  });

  it("is drawn right under the pointer while it moves", () => {
    const d = { ...roomDrag(floor, kitchen, null, null, false, start), rect: { x: 7, y: 3, w: 100, h: 100 } };
    expect(drawnCorners(d)).toEqual(rectCorners({ x: 7, y: 3, w: 100, h: 100 }));
  });

  it("moves a corner with its walls kept square, or on its own", () => {
    const square = roomDrag(floor, kitchen, null, { corner: 2 }, true, start);
    expect(footprint(reshaped(square, 10, 20, same).corners).rect).toEqual({ x: 0, y: 0, w: 110, h: 120 });
    const free = roomDrag(floor, kitchen, null, { corner: 2 }, false, start);
    expect(reshaped(free, 10, 20, same).corners).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 110, y: 120 },
      { x: 0, y: 100 },
    ]);
  });

  it("moves a wall onto the grid when it's let go", () => {
    const d = { ...roomDrag(floor, kitchen, null, { wall: 2 }, false, start), dx: 0, dy: 23 };
    expect(reshaped(d, 0, 23, same).corners[2].y).toBe(123);
    const lands = landingCorners(floor, d, 5);
    expect(footprint(lands).rect).toEqual({ x: 0, y: 0, w: 100, h: 120 });
    expect(check(floor, kitchen, lands).blocked).toEqual([]);
  });

  it("puts a corner let go near another room's corner or wall on it, and otherwise on the grid", () => {
    const slanted: RoomShape = {
      id: "nook",
      name: "Nook",
      rect: { x: 120, y: 120, w: 60, h: 60 },
      outline: [
        { x: 120, y: 120 },
        { x: 180, y: 120 },
        { x: 153, y: 147 },
      ],
    };
    const near: Floor = { rooms: [kitchen, slanted], zones: [] };
    const d = roomDrag(near, kitchen, null, { corner: 2 }, false, start);
    expect(cornerLanding(near, d, { x: 151, y: 145 }, 5)).toEqual({ x: 153, y: 147 });
    // Near the slanted wall but no corner: on the wall, off the grid.
    const onWall = cornerLanding(near, d, { x: 137, y: 133 }, 5);
    expect(onWall).not.toEqual({ x: 140, y: 130 });
    expect(Math.abs((onWall.x - 120) * 27 - (onWall.y - 120) * 33)).toBeLessThan(1e-6);
    expect(cornerLanding(near, d, { x: 302, y: 297 }, 5)).toEqual({ x: 300, y: 300 });
  });

  it("switches a rectangle's corner between resizing it and reshaping it", () => {
    const d = roomDrag(floor, kitchen, "se", null, false, start);
    freeOrSquare(d, true, false);
    expect(d).toMatchObject({ handle: null, grip: { corner: 2 }, square: false });
    freeOrSquare(d, false, false);
    expect(d).toMatchObject({ handle: "se", grip: null });
  });

  it("keeps a shaped room's corner grip, square or not", () => {
    const d = roomDrag(floor, kitchen, null, { corner: 1 }, true, start);
    freeOrSquare(d, true, true);
    expect(d).toMatchObject({ grip: { corner: 1 }, square: false });
  });

  it("tells when corners haven't moved", () => {
    expect(unchanged(rectCorners(kitchen.rect), rectCorners({ ...kitchen.rect }))).toBe(true);
    expect(unchanged(rectCorners(kitchen.rect), rectCorners(hall.rect))).toBe(false);
  });
});
