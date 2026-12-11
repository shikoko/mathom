import { describe, expect, it } from "vitest";
import type { Point } from "../api";
import { isSimple, polygonArea } from "../shape";
import { FIRM, GENTLE, straighten } from "./straighten";

const pts = (list: [number, number][]): Point[] => list.map(([x, y]) => ({ x, y }));
const square = (p: Point[]) =>
  p.every((a, i) => {
    const b = p[(i + 1) % p.length];
    return a.x === b.x || a.y === b.y;
  });
const onGrid = (p: Point[]) => p.every((a) => a.x % 10 === 0 && a.y % 10 === 0);

describe("straightening a room's walls", () => {
  it("squares a scanned room's slightly crooked walls onto the grid", () => {
    // A room about 300 by 200, each wall a degree or two off and its corners between grid points.
    const crooked = pts([
      [3, -2],
      [151, 1],
      [302, 4],
      [299, 101],
      [297, 203],
      [-1, 198],
    ]);
    const out = straighten(crooked, GENTLE);
    expect(out).toEqual(
      pts([
        [0, 0],
        [300, 0],
        [300, 200],
        [0, 200],
      ]),
    );
  });

  it("takes out a small jog, and keeps a wall that's long enough", () => {
    // A 6-unit step in the top wall (gone) and a 40-unit notch at the bottom right (kept).
    const room = pts([
      [0, 0],
      [120, 0],
      [120, 6],
      [240, 6],
      [240, 160],
      [200, 160],
      [200, 200],
      [0, 200],
    ]);
    const out = straighten(room, GENTLE)!;
    expect(out).toHaveLength(6);
    expect(square(out) && onGrid(out)).toBe(true);
    expect(out).toContainEqual({ x: 200, y: 200 });
  });

  it("goes further when firm: jogs a gentle pass keeps go too", () => {
    const room = pts([
      [0, 0],
      [100, 0],
      [100, 14],
      [240, 14],
      [240, 200],
      [0, 200],
    ]);
    expect(straighten(room, GENTLE)).toHaveLength(6);
    const firm = straighten(room, FIRM)!;
    expect(firm).toHaveLength(4);
    expect(square(firm)).toBe(true);
  });

  it("leaves a wall at a real angle as it is, like a bay window", () => {
    const bay = pts([
      [0, 0],
      [200, 0],
      [200, 100],
      [150, 150],
      [0, 150],
    ]);
    const out = straighten(bay, GENTLE)!;
    expect(out).toHaveLength(5);
    expect(out).toContainEqual({ x: 200, y: 100 });
    expect(out).toContainEqual({ x: 150, y: 150 });
  });

  it("changes nothing in a room that's already straight", () => {
    const L = pts([
      [0, 0],
      [200, 0],
      [200, 80],
      [280, 80],
      [280, 220],
      [0, 220],
    ]);
    expect(straighten(L, GENTLE)).toEqual(L);
    expect(straighten(L, FIRM)).toEqual(L);
  });

  it("keeps the floor about the same, and the outline one that doesn't cross itself", () => {
    const wobbly = pts([
      [2, 1],
      [80, -3],
      [84, 40],
      [178, 44],
      [181, 3],
      [262, -1],
      [259, 118],
      [182, 121],
      [176, 162],
      [91, 158],
      [86, 117],
      [-2, 122],
    ]);
    for (const how of [GENTLE, FIRM]) {
      const out = straighten(wobbly, how)!;
      expect(isSimple(out)).toBe(true);
      expect(Math.abs(polygonArea(out) - polygonArea(wobbly)) / polygonArea(wobbly)).toBeLessThan(0.2);
    }
  });
});
