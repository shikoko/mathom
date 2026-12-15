import { describe, expect, it } from "vitest";
import { eyeSpot, halfOf, intoRoom, lookDir, middleOf, nearestTurn, yawTo } from "./inside";

const box = (w: number, d: number) => [
  { x: -w / 2, y: -d / 2 },
  { x: w / 2, y: -d / 2 },
  { x: w / 2, y: d / 2 },
  { x: -w / 2, y: d / 2 },
];

describe("eyeSpot", () => {
  it("stands in the middle of an empty room", () => {
    const at = eyeSpot(box(4, 3), []);
    expect(Math.abs(at.x)).toBeLessThan(0.15);
    expect(Math.abs(at.y)).toBeLessThan(0.15);
  });

  it("steps clear of a piece in the middle", () => {
    const at = eyeSpot(box(5, 4), [{ x: 0, y: 0, r: 0.8 }]);
    expect(Math.hypot(at.x, at.y)).toBeGreaterThan(0.8);
  });

  it("stays on the floor of an L-shaped room", () => {
    // An L whose box's middle is outside it.
    const walls = [
      { x: -2, y: -2 },
      { x: 2, y: -2 },
      { x: 2, y: -1 },
      { x: -1, y: -1 },
      { x: -1, y: 2 },
      { x: -2, y: 2 },
    ];
    const at = eyeSpot(walls, []);
    expect(at.y < -1 || at.x < -1).toBe(true);
  });

  it("stands at the middle with no walls to go by", () => {
    expect(eyeSpot([], [])).toEqual({ x: 0, y: 0 });
  });
});

describe("looking", () => {
  it("faces where yawTo turns it", () => {
    const from = { x: 1, z: 2 };
    for (const to of [
      { x: 4, z: 2 },
      { x: 1, z: -3 },
      { x: -2, z: 5 },
    ]) {
      const [x, , z] = lookDir(yawTo(from, to), 0);
      const len = Math.hypot(to.x - from.x, to.z - from.z);
      expect(x).toBeCloseTo((to.x - from.x) / len);
      expect(z).toBeCloseTo((to.z - from.z) / len);
    }
  });

  it("tips up and down with the pitch", () => {
    expect(lookDir(0, 90)[1]).toBeCloseTo(1);
    expect(lookDir(0, -30)[1]).toBeCloseTo(-0.5);
    expect(lookDir(0, 0)).toEqual([0, 0, -1]);
  });

  it("turns the short way round", () => {
    expect(nearestTurn(170, -170)).toBe(190);
    expect(nearestTurn(-170, 170)).toBe(-190);
    expect(nearestTurn(720, 10)).toBe(730);
    expect(nearestTurn(0, 90)).toBe(90);
  });
});

describe("intoRoom", () => {
  it("looks across to the middle from a spot off to one side", () => {
    const walls = box(4, 3).map((p) => ({ x: p.x + 1, y: p.y }));
    expect(middleOf(walls)).toEqual({ x: 1, y: 0 });
    expect(intoRoom(walls, { x: 2.2, y: -0.9 })).toEqual({ x: 1, y: 0 });
  });

  it("leaves the way to look alone at the middle", () => {
    expect(intoRoom(box(4, 3), { x: 0.2, y: -0.1 })).toBeNull();
    expect(intoRoom([], { x: 2, y: 2 })).toBeNull();
  });
});

describe("halfOf", () => {
  it("measures half the size round the middle", () => {
    expect(halfOf(box(4, 3))).toEqual([2, 1.5]);
  });
});
