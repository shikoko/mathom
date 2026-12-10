import { describe, expect, it } from "vitest";
import {
  addCorner,
  boxAround,
  brushCells,
  cellsOf,
  clampInside,
  holesIn,
  inside,
  insetPolygon,
  isBox,
  isSimple,
  middleOf,
  moveCorner,
  moveCornerSquare,
  moveWall,
  moveWallAt,
  nearestWall,
  outlineOfCells,
  outlinesOverlap,
  pieceToKeep,
  polygonArea,
  rectCorners,
  removeCorner,
  SHAPES,
  shapeIn,
  tidy,
  triangulate,
  withoutFolds,
  withoutSlivers,
} from "./shape";

const pts = (...pairs: [number, number][]) => pairs.map(([x, y]) => ({ x, y }));
const L = pts([0, 0], [280, 0], [280, 140], [200, 140], [200, 220], [0, 220]);
const square = rectCorners({ x: 0, y: 0, w: 100, h: 100 });

describe("outlines", () => {
  it("knows a rectangle when it sees one", () => {
    expect(isBox(square)).toBe(true);
    expect(isBox(pts([0, 0], [50, 0], [100, 0], [100, 100], [0, 100]))).toBe(true);
    expect(isBox(L)).toBe(false);
    expect(isBox(pts([0, 0], [100, 0], [120, 100], [0, 100]))).toBe(false);
  });

  it("drops repeated corners and corners in the middle of a wall", () => {
    expect(tidy(pts([0, 0], [0, 0], [50, 0], [100, 0], [100, 100], [0, 100]))).toEqual(square);
  });

  it("measures and boxes an outline", () => {
    expect(polygonArea(L)).toBe(280 * 220 - 80 * 80);
    expect(boxAround(L)).toEqual({ x: 0, y: 0, w: 280, h: 220 });
  });

  it("refuses walls that cross", () => {
    expect(isSimple(L)).toBe(true);
    expect(isSimple(pts([0, 0], [100, 100], [100, 0], [0, 100]))).toBe(false);
    expect(isSimple(pts([0, 0], [100, 0]))).toBe(false);
  });

  it("tells inside from outside, notch included", () => {
    expect(inside(L, { x: 100, y: 100 })).toBe(true);
    expect(inside(L, { x: 240, y: 180 })).toBe(false);
  });

  it("insets every wall by the same distance, either way round", () => {
    expect(insetPolygon(square, 4)).toEqual(pts([4, 4], [96, 4], [96, 96], [4, 96]));
    expect(insetPolygon([...square].reverse(), 4)).toEqual(pts([4, 96], [96, 96], [96, 4], [4, 4]));
  });

  it("cuts an outline into triangles that cover it", () => {
    const area = triangulate(L).reduce((sum, t) => sum + polygonArea(t), 0);
    expect(area).toBeCloseTo(polygonArea(L));
  });
});

describe("editing corners", () => {
  it("moves a wall out, and the walls beside it follow", () => {
    expect(moveWall(square, 1, 20)).toEqual(pts([0, 0], [120, 0], [120, 100], [0, 100]));
    expect(moveWall(square, 0, -10)).toEqual(pts([0, 10], [100, 10], [100, 100], [0, 100]));
  });

  it("moves a slanted wall along its own angle", () => {
    const slanted = pts([0, 0], [100, 0], [160, 100], [0, 100]);
    const moved = moveWall(slanted, 1, 10);
    expect(moved[1].y).toBeCloseTo(0);
    expect(moved[2].y).toBeCloseTo(100);
    expect(moved[1].x - 100).toBeCloseTo(moved[2].x - 160);
  });

  it("steps a wall out where it carries straight on, for a notch or an L", () => {
    const split = pts([0, 0], [50, 0], [100, 0], [100, 100], [0, 100]);
    expect(moveWallAt(split, 1, -30)).toEqual({
      corners: pts([0, 0], [50, 0], [50, 30], [100, 30], [100, 100], [0, 100]),
      wall: 2,
    });
    // The same, with the step falling across the first corner.
    const round = pts([50, 0], [100, 0], [100, 100], [0, 100], [0, 0]);
    expect(moveWallAt(round, 4, -30)).toEqual({
      corners: pts([50, 30], [50, 0], [100, 0], [100, 100], [0, 100], [0, 30]),
      wall: 5,
    });
    expect(moveWallAt(split, 1, 0).corners).toBe(split);
  });

  it("cuts a square notch from a corner that has corners on both its walls", () => {
    const ready = pts([0, 0], [50, 0], [100, 0], [100, 50], [100, 100], [0, 100]);
    const notched = withoutFolds(moveCornerSquare(ready, 2, -50, 50));
    expect(notched).toEqual(pts([0, 0], [50, 0], [50, 50], [100, 50], [100, 100], [0, 100]));
    expect(isSimple(notched)).toBe(true);
  });

  it("drops repeated corners and folds, but keeps corners on straight walls", () => {
    const folded = pts([0, 0], [100, 0], [100, 0], [100, 50], [100, 30], [100, 100], [0, 100]);
    expect(withoutFolds(folded)).toEqual(pts([0, 0], [100, 0], [100, 30], [100, 100], [0, 100]));
    expect(withoutFolds(pts([0, 0], [50, 0], [100, 0], [100, 100], [0, 100]))).toHaveLength(5);
  });

  it("moves one corner on its own, or with its walls kept square", () => {
    expect(moveCorner(square, 2, { x: 130, y: 120 })).toEqual(pts([0, 0], [100, 0], [130, 120], [0, 100]));
    expect(moveCornerSquare(square, 2, 30, 20)).toEqual(pts([0, 0], [130, 0], [130, 120], [0, 120]));
  });

  it("adds a corner on a wall and takes corners away, down to three", () => {
    const more = addCorner(square, 1, { x: 100, y: 50 });
    expect(more).toEqual(pts([0, 0], [100, 0], [100, 50], [100, 100], [0, 100]));
    expect(removeCorner(more, 2)).toEqual(square);
    const triangle = pts([0, 0], [100, 0], [0, 100]);
    expect(removeCorner(triangle, 0)).toEqual(triangle);
  });

  it("finds the wall nearest a point", () => {
    expect(nearestWall(square, { x: 104, y: 40 })).toMatchObject({ index: 1, at: { x: 100, y: 40 }, distance: 4 });
  });
});

describe("rooms that aren't rectangles", () => {
  it("overlap only when their floors do, not when they share a wall", () => {
    const notch = rectCorners({ x: 200, y: 140, w: 80, h: 80 });
    expect(outlinesOverlap(L, notch)).toBe(false);
    expect(outlinesOverlap(L, rectCorners({ x: 190, y: 140, w: 80, h: 80 }))).toBe(true);
    expect(outlinesOverlap(L, L)).toBe(true);
    // One inside the other.
    expect(outlinesOverlap(L, rectCorners({ x: 20, y: 20, w: 40, h: 40 }))).toBe(true);
    // A slanted wall shared by two rooms.
    const left = pts([0, 0], [100, 0], [60, 100], [0, 100]);
    const right = pts([100, 0], [200, 0], [200, 100], [60, 100]);
    expect(outlinesOverlap(left, right)).toBe(false);
  });

  it("keeps furniture inside, away from the walls", () => {
    expect(clampInside(L, { x: 100, y: 100 })).toEqual({ x: 100, y: 100 });
    const pulled = clampInside(L, { x: 260, y: 200 });
    expect(inside(L, pulled)).toBe(true);
  });

  it("finds the roomiest spot for a name", () => {
    const spot = middleOf(L);
    expect(inside(L, spot)).toBe(true);
    // The wide part of the L, not the notch's corner.
    expect(spot.x).toBeLessThan(200);
  });
});

describe("shapes to start from", () => {
  const box = { x: 0, y: 0, w: 120, h: 90 };
  const walls = (p: { x: number; y: number }[]) =>
    p.every((a, i) => {
      const b = p[(i + 1) % p.length];
      return a.x === b.x || a.y === b.y;
    });

  it("gives the plain box for a rectangle", () => {
    expect(shapeIn("rect", box)).toEqual(rectCorners(box));
  });

  it("makes every shape inside the box, square to the plan, on the grid", () => {
    for (const kind of SHAPES) {
      const p = shapeIn(kind, box)!;
      expect(p, kind).not.toBeNull();
      expect(boxAround(p), kind).toEqual(box);
      expect(isSimple(p), kind).toBe(true);
      expect(walls(p), kind).toBe(true);
      expect(p.every((c) => c.x % 10 === 0 && c.y % 10 === 0), kind).toBe(true);
    }
  });

  it("cuts the top right out of an L", () => {
    const l = shapeIn("l", box)!;
    expect(inside(l, { x: 100, y: 10 })).toBe(false);
    expect(inside(l, { x: 10, y: 80 })).toBe(true);
    expect(l).toHaveLength(6);
  });

  it("gives the shapes their corners", () => {
    expect(shapeIn("t", box)).toHaveLength(8);
    expect(shapeIn("u", box)).toHaveLength(8);
    expect(shapeIn("s", box)).toHaveLength(8);
    expect(shapeIn("plus", box)).toHaveLength(12);
  });

  it("says no when the box is too small for the shape", () => {
    expect(shapeIn("plus", { x: 0, y: 0, w: 20, h: 20 })).toBeNull();
    expect(shapeIn("l", { x: 0, y: 0, w: 20, h: 20 })).not.toBeNull();
  });
});

describe("painting a floor", () => {
  const cells = (...keys: [number, number][]) => new Set(keys.map(([x, y]) => `${x},${y}`));

  it("turns a rectangle into squares and back", () => {
    const room = rectCorners({ x: 0, y: 0, w: 40, h: 30 });
    const c = cellsOf(room);
    expect(c.size).toBe(12);
    expect(outlineOfCells(c)).toEqual(room);
  });

  it("keeps an L an L", () => {
    expect(outlineOfCells(cellsOf(L))).toEqual(L);
  });

  it("adds and takes away squares a brush at a time", () => {
    expect(brushCells(20, 10)).toEqual(["20,10", "20,20", "30,10", "30,20"]);
    const c = cellsOf(rectCorners({ x: 0, y: 0, w: 40, h: 40 }));
    for (const k of brushCells(20, 0)) c.delete(k);
    expect(outlineOfCells(c)).toEqual(pts([0, 0], [20, 0], [20, 20], [40, 20], [40, 40], [0, 40]));
  });

  it("gives a Tetris piece its outline", () => {
    const t = outlineOfCells(cells([0, 0], [10, 0], [20, 0], [10, 10]))!;
    expect(t).toHaveLength(8);
    expect(polygonArea(t)).toBe(400);
    expect(isSimple(t)).toBe(true);
  });

  it("won't make a room in two pieces, with a hole, or pinched at a corner", () => {
    expect(outlineOfCells(cells([0, 0], [20, 0]))).toBeNull();
    const ring = cellsOf(rectCorners({ x: 0, y: 0, w: 30, h: 30 }));
    ring.delete("10,10");
    expect(outlineOfCells(ring)).toBeNull();
    expect(outlineOfCells(cells([0, 0], [10, 10]))).toBeNull();
    expect(outlineOfCells(cells([10, 0], [0, 10]))).toBeNull();
    expect(outlineOfCells(new Set())).toBeNull();
  });
});

describe("taking floor away", () => {
  const cells = (...keys: [number, number][]) => new Set(keys.map(([x, y]) => `${x},${y}`));

  it("leaves no strip one square wide", () => {
    // A 3x2 block with a one-square tail.
    const c = cells([0, 0], [10, 0], [20, 0], [0, 10], [10, 10], [20, 10], [30, 0]);
    expect(withoutSlivers(c)).toEqual(cells([0, 0], [10, 0], [20, 0], [0, 10], [10, 10], [20, 10]));
    expect(withoutSlivers(cells([0, 0], [10, 0], [20, 0]))).toEqual(new Set());
  });

  it("keeps squares it's told to", () => {
    expect(withoutSlivers(cells([0, 0], [10, 0]), 10, cells([0, 0]))).toEqual(cells([0, 0]));
  });

  it("keeps the biggest piece, or the one holding what must stay", () => {
    const two = cells([0, 0], [10, 0], [0, 10], [10, 10], [40, 0], [50, 0]);
    expect(pieceToKeep(two)).toEqual(cells([0, 0], [10, 0], [0, 10], [10, 10]));
    expect(pieceToKeep(two, 10, cells([50, 0]))).toEqual(cells([40, 0], [50, 0]));
    expect(pieceToKeep(two, 10, cells([0, 0], [50, 0]))).toBeNull();
    expect(pieceToKeep(new Set())).toBeNull();
  });
});

describe("closing floor in", () => {
  const cells = (...keys: [number, number][]) => new Set(keys.map(([x, y]) => `${x},${y}`));

  it("finds the squares a ring closes in", () => {
    const ring = cells([0, 0], [10, 0], [20, 0], [0, 10], [20, 10], [0, 20], [10, 20], [20, 20]);
    expect(holesIn(ring)).toEqual(["10,10"]);
  });

  it("finds none where the way out is open, even only side to side", () => {
    // A U shape is open at the top.
    const u = cells([0, 0], [20, 0], [0, 10], [20, 10], [0, 20], [10, 20], [20, 20]);
    expect(holesIn(u)).toEqual([]);
    expect(holesIn(new Set())).toEqual([]);
  });

  it("counts a square closed in through a corner-only gap", () => {
    // The ring's top-right square is missing, but the corner squares still close the middle in.
    const nearly = cells([0, 0], [10, 0], [0, 10], [20, 10], [0, 20], [10, 20], [20, 20]);
    expect(holesIn(nearly)).toEqual(["10,10"]);
  });
});
