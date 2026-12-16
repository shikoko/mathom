import { describe, expect, it } from "vitest";
import { boxInScan, boxOnPlan, cornersAt, homeOf, samePose, toPlan, toScan } from "./pieceBox";
import { backToWall, caught, gapsOf, gapText, overlap, tryPose } from "./piecePose";
import { METRE } from "./set";
import type { Level3D } from "./types";

/** A 4 by 3 m room, corner at (0, 0) on the plan. */
const W = 4 * METRE;
const D = 3 * METRE;
const room = (others: { x: number; y: number }[][] = []) => ({
  corners: [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: D },
    { x: 0, y: D },
  ],
  others,
});
const chair = { w: 0.6, d: 0.6 };
const near = (a: number, b: number, by = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(by);

describe("boxes in a scan and on the plan", () => {
  const scan = { at: { x: 100, y: 50 }, turn: 0.7 };

  it("go there and back", () => {
    const p = toPlan(1.2, -0.4, scan);
    const back = toScan(p, scan);
    near(back.x, 1.2);
    near(back.z, -0.4);
    const box = { x: 0.3, z: 1.1, angle: 0.2, w: 2, d: 0.9, h: 0.8 };
    const there = boxInScan(boxOnPlan(box, scan), scan);
    for (const k of ["x", "z", "angle", "w", "d", "h"] as const) near(there[k], box[k]);
  });

  it("turn with their scan", () => {
    const on = boxOnPlan({ x: 1, z: 0, angle: 0, w: 1, d: 1, h: 1 }, { at: { x: 0, y: 0 }, turn: Math.PI / 2 });
    near(on.x, 0);
    near(on.y, METRE);
    near(on.angle, Math.PI / 2);
  });

  it("come from the room's shape before its look", () => {
    const outline = [{ x: 0, y: 0 }];
    const data: Level3D = {
      id: "l",
      rooms: [],
      zones: [],
      pins: [],
      roomModels: [
        { room: "r", url: "", at: { x: 10, y: 0 }, turn: 0, ceiling: 2.4, outline, splat: true },
        { room: "r", url: "", at: { x: 0, y: 0 }, turn: 0, ceiling: 2.4, outline },
      ],
      pieceBoxes: [
        { pin: "p", room: "r", splat: true, x: 0, z: 0, angle: 0, w: 1, d: 1, h: 1 },
        { pin: "p", room: "r", splat: false, x: 0, z: 0, angle: 0, w: 1, d: 1, h: 1 },
      ],
    };
    expect(homeOf("p", data)).toMatchObject({ x: 0, splat: false });
    expect(homeOf("p", { ...data, pieceBoxes: data.pieceBoxes!.slice(0, 1) })).toMatchObject({ x: 10, splat: true });
    expect(homeOf("q", data)).toBeNull();
  });

  it("are the same pose give or take a rounded pin", () => {
    expect(samePose({ x: 1, y: 1, angle: 0 }, { x: 1.4, y: 0.8, angle: 2 * Math.PI })).toBe(true);
    expect(samePose({ x: 1, y: 1, angle: 0 }, { x: 2, y: 1, angle: 0 })).toBe(false);
    expect(samePose({ x: 1, y: 1, angle: 0 }, { x: 1, y: 1, angle: 0.1 })).toBe(false);
  });
});

describe("tryPose", () => {
  it("goes where it's wanted in the open", () => {
    const want = { x: W / 2, y: D / 2, angle: 0.3 };
    expect(tryPose(chair, want, want, room())).toEqual(want);
  });

  it("squares up to a wall when nearly square", () => {
    const want = { x: W / 2, y: D / 2, angle: 0.05 };
    near(tryPose(chair, want, want, room()).angle, 0);
  });

  it("goes flat to a wall when it comes close", () => {
    const half = (0.6 * METRE) / 2;
    const want = { x: W / 2, y: half + 6, angle: 0 };
    const got = tryPose(chair, want, want, room());
    near(got.y, half + 3);
  });

  it("stays inside its room", () => {
    const now = { x: W / 2, y: D / 2, angle: 0 };
    const got = tryPose(chair, { x: W + 40, y: D / 2, angle: 0 }, now, room());
    expect(cornersAt(chair, got).every((c) => c.x <= W && c.x >= 0)).toBe(true);
  });

  it("slides along what's in its way", () => {
    const sofa = cornersAt({ w: 2, d: 0.9 }, { x: W / 2, y: D / 2, angle: 0 });
    const now = { x: W / 2, y: 30, angle: 0 };
    // Down into the sofa and across: it goes across only.
    const got = tryPose(chair, { x: W / 2 + 20, y: D / 2, angle: 0 }, now, room([sofa]));
    near(got.x, W / 2 + 20);
    near(got.y, 30);
    expect(overlap(cornersAt(chair, got), sofa)).toBe(false);
  });

  it("steps out from a wall it's turned against", () => {
    const long = { w: 2, d: 0.5 };
    const half = (0.5 * METRE) / 2;
    const now = { x: W / 2, y: half + 3, angle: 0 };
    const got = tryPose(long, { ...now, angle: Math.PI / 2 }, now, room());
    near(got.angle, Math.PI / 2);
    expect(cornersAt(long, got).every((c) => c.y >= 0)).toBe(true);
  });
});

describe("gaps and turns", () => {
  it("measures from each side to the walls it faces", () => {
    const gaps = gapsOf(chair, { x: 1 * METRE, y: D / 2, angle: 0 }, room());
    const left = gaps.find((g) => g.to.x === 0)!;
    near(left.metres, 0.7, 1e-9);
    expect(gaps.every((g) => g.metres <= 2.4)).toBe(true);
    expect(gapText(0.7)).toBe("70 cm");
    expect(gapText(1.234)).toBe("1.23 m");
  });

  it("catches every 15° when turned near one", () => {
    near(caught(Math.PI / 4 + 0.03), Math.PI / 4);
    near(caught(0.13), 0.13);
  });
});

describe("backToWall", () => {
  const room = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 160 },
    { x: 0, y: 160 },
  ];
  it("keeps a piece's back to the wall it's at", () => {
    // Against the far wall (y = 160): its back, (-sin 0, cos 0) = +y, is already toward it.
    expect(backToWall({ x: 100, y: 150, angle: 0 }, room)).toBe(0);
    // Against the near wall (y = 0): half a turn.
    expect(backToWall({ x: 100, y: 10, angle: 0 }, room)).toBe(Math.PI);
    // Against the left wall (x = 0), its width running along it.
    expect(backToWall({ x: 12, y: 80, angle: Math.PI / 2 }, room)).toBe(0);
    expect(backToWall({ x: 12, y: 80, angle: -Math.PI / 2 }, room)).toBe(Math.PI);
  });
});
