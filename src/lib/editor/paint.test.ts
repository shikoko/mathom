import { describe, expect, it } from "vitest";
import { type RoomShape, type ZoneShape, cornersOf, footprint } from "../plan";
import { cellsOf } from "../shape";
import { type Floor, canvasOf, roomDrag } from "./drag";
import { CELL, HOLE, brushAt, brushWhy, painted, paintTo, stamp } from "./paint";

// A kitchen with a pantry in its corner, and a hall beside it, wall to wall.
const kitchen: RoomShape = { id: "kitchen", name: "Kitchen", rect: { x: 0, y: 0, w: 100, h: 100 } };
const hall: RoomShape = { id: "hall", name: "Hall", rect: { x: 100, y: 0, w: 100, h: 100 } };
const pantry: ZoneShape = { id: "pantry", name: "Pantry", roomId: "kitchen", rect: { x: 0, y: 0, w: 40, h: 40 } };
const floor: Floor = { rooms: [kitchen, hall], zones: [pantry] };
const cells = (area: RoomShape) => cellsOf(cornersOf(area), CELL);
const why = (area: RoomShape, at: { x: number; y: number }, erase = false) =>
  brushWhy(floor, canvasOf(floor, area), cells(area), at, erase);

describe("painting floor", () => {
  it("puts the brush on the grid, centred on the pointer", () => {
    expect(brushAt({ x: 52, y: 47 })).toEqual({ x: 40, y: 40 });
  });

  it("adds floor beside a room", () => {
    const done = painted(floor, canvasOf(floor, kitchen), cells(kitchen), ["0,100", "0,110", "10,100", "10,110"], false);
    expect(done.why).toBeNull();
    expect(footprint(done.outline!).rect).toEqual({ x: 0, y: 0, w: 100, h: 120 });
  });

  it("won't paint over another room", () => {
    expect(why(kitchen, { x: 100, y: 40 })).toBe("Hall is in the way");
  });

  it("keeps a zone inside its room", () => {
    expect(why(pantry, { x: 0, y: 100 })).toBe("Keep it inside Kitchen");
  });

  it("won't take floor from under a zone", () => {
    expect(why(kitchen, { x: 0, y: 0 }, true)).toBe("Under Pantry: move it first");
  });

  it("won't make a hole in the middle of a room", () => {
    expect(why(kitchen, { x: 60, y: 60 }, true)).toBe(HOLE);
  });

  it("takes all a stroke went over once it reaches a wall", () => {
    const d = roomDrag(floor, kitchen, null, null, false, { x: 70, y: 70 });
    d.paint = { cells: cells(kitchen), erase: true, last: { x: 70, y: 70 }, pending: new Set(), why: null, other: null, travel: 0 };
    stamp(floor, d, { x: 70, y: 70 });
    expect(d.paint.why).toBe(HOLE);
    paintTo(floor, d, { x: 70, y: 100 });
    expect(d.paint.why).toBeNull();
    expect(d.paint.cells.has("60,60")).toBe(false);
    expect(d.paint.cells.has("60,90")).toBe(false);
    expect(d.corners.length).toBeGreaterThan(4);
  });
});
