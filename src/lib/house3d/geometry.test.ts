import { describe, expect, it } from "vitest";
import { Builder, outward } from "./geometry";

const square = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

/** The face normal of triangle t (from its winding), for checking which way it faces. */
function faceNormal(b: Builder, t: number): number[] {
  const p = (i: number) => b.pos.slice((t * 3 + i) * 3, (t * 3 + i) * 3 + 3);
  const [a, c, d] = [p(0), p(1), p(2)];
  const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe("the house's geometry", () => {
  it("finds each edge's outward normal, whichever way round the corners go", () => {
    // Plain numbers, so -0 and 0 are the same.
    const n = (corners: typeof square, i: number) => Object.values(outward(corners, i)).map((v) => v + 0);
    expect(n(square, 0)).toEqual([0, -1]);
    expect(n(square, 1)).toEqual([1, 0]);
    // The other way round, the first edge is the far side: still pointing out.
    const reversed = [...square].reverse();
    expect(n(reversed, 0)).toEqual([0, 1]);
    expect(n(reversed, 1)).toEqual([1, 0]);
  });

  it("winds a quad to face the way it's asked, whichever order its corners come in", () => {
    for (const n of [
      [0, 0, 1],
      [0, 0, -1],
    ]) {
      const b = new Builder();
      b.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], n, 0, 0, [0, 0, 0, 0]);
      expect(b.count).toBe(6);
      expect(dot(faceNormal(b, 0), n)).toBeGreaterThan(0);
      expect(dot(faceNormal(b, 1), n)).toBeGreaterThan(0);
    }
  });

  it("lays a floor facing up", () => {
    const b = new Builder();
    b.floor(square, 8, 2, 0, [0, 0, 0, 0]);
    expect(b.count).toBe(6);
    for (let t = 0; t < b.count / 3; t++) expect(faceNormal(b, t)[1]).toBeGreaterThan(0);
    // Every vertex at the floor's height, carrying its room.
    for (let v = 0; v < b.count; v++) expect(b.pos[v * 3 + 1]).toBe(8);
    expect(new Set(b.room)).toEqual(new Set([2]));
  });

  it("builds a box from four sides and a top, in the zone it's added in", () => {
    const b = new Builder();
    b.inZone = 3;
    b.block(0, 0, 4, 2, 0, 8, 10, 1, 5, [1, 0, 0, 1]);
    expect(b.count).toBe(4 * 6 + 6);
    expect(Math.max(...b.pos.filter((_, i) => i % 3 === 1))).toBe(18);
    expect(new Set(b.zone)).toEqual(new Set([3]));
    expect(new Set(b.kind)).toEqual(new Set([5]));
    const g = b.geometry();
    expect(g.getAttribute("position").count).toBe(b.count);
    expect(g.getAttribute("aTint").itemSize).toBe(4);
  });
});
