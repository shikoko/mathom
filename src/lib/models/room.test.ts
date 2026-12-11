import { describe, expect, it } from "vitest";
import type { Point } from "../api";
import { METRE } from "../house3d/set";
import {
  centroid,
  cornersOnPlan,
  fitOutline,
  floorAndCeiling,
  foundOnPlan,
  looksLikeRoom,
  matchFound,
  nextFit,
  outlineOf,
  overlapOf,
  pieceNameOf,
  placed,
  roomNameFromFile,
} from "./room";

/** A made-up room model: a floor of these corners, walls round it, and a ceiling. */
function room(corners: Point[], height = 2.5, extra: (b: Mesh) => void = () => {}) {
  const b = new Mesh();
  b.flat(corners, 0, true);
  b.flat(corners, height, false);
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % corners.length];
    b.quad([p.x, 0, p.y], [q.x, 0, q.y], [q.x, height, q.y], [p.x, height, p.y]);
  });
  extra(b);
  return { pos: Float32Array.from(b.pos), index: Uint32Array.from(b.index) };
}

class Mesh {
  pos: number[] = [];
  index: number[] = [];
  point(x: number, y: number, z: number) {
    this.pos.push(x, y, z);
    return this.pos.length / 3 - 1;
  }
  quad(a: number[], b: number[], c: number[], d: number[]) {
    const [i, j, k, l] = [a, b, c, d].map((p) => this.point(p[0], p[1], p[2]));
    this.index.push(i, j, k, i, k, l);
  }
  /** A flat surface over corners: a fan, facing up or down. */
  flat(corners: Point[], y: number, up: boolean) {
    // Split into squares of 10 cm so it isn't one big triangle.
    const xs = corners.map((p) => p.x);
    const zs = corners.map((p) => p.y);
    for (let x = Math.min(...xs); x < Math.max(...xs) - 1e-9; x += 0.1)
      for (let z = Math.min(...zs); z < Math.max(...zs) - 1e-9; z += 0.1) {
        if (!inside(corners, x + 0.05, z + 0.05)) continue;
        const [x1, z1] = [Math.min(x + 0.1, Math.max(...xs)), Math.min(z + 0.1, Math.max(...zs))];
        if (up) this.quad([x, y, z], [x, y, z1], [x1, y, z1], [x1, y, z]);
        else this.quad([x, y, z], [x1, y, z], [x1, y, z1], [x, y, z1]);
      }
  }
}

function inside(pts: Point[], x: number, y: number) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

const box = (pts: Point[]) => ({
  x0: Math.min(...pts.map((p) => p.x)),
  x1: Math.max(...pts.map((p) => p.x)),
  y0: Math.min(...pts.map((p) => p.y)),
  y1: Math.max(...pts.map((p) => p.y)),
});

describe("room models", () => {
  it("tells a room from a piece of furniture by its size", () => {
    expect(looksLikeRoom({ width: 4.2, depth: 3.1, height: 2.5 })).toBe(true);
    expect(looksLikeRoom({ width: 2.2, depth: 0.9, height: 0.8 })).toBe(false);
    expect(looksLikeRoom({ width: 1.2, depth: 0.6, height: 2.1 })).toBe(false);
  });

  it("finds the floor and the ceiling", () => {
    const r = room(rect(0, 0, 4, 3), 2.4, (b) => b.flat(rect(1, 1, 1.2, 0.6), 0.75, true));
    for (let i = 1; i < r.pos.length; i += 3) r.pos[i] += 0.3;
    const { floor, ceiling } = floorAndCeiling(r.pos, r.index);
    expect(floor).toBeCloseTo(0.3, 1);
    expect(ceiling).toBeCloseTo(2.7, 1);
  });

  it("takes the top for the ceiling when the scan missed it", () => {
    const b = new Mesh();
    b.flat(rect(0, 0, 4, 3), 0, true);
    b.quad([0, 0, 0], [4, 0, 0], [4, 2.3, 0], [0, 2.3, 0]);
    const { ceiling } = floorAndCeiling(b.pos, b.index);
    expect(ceiling).toBeCloseTo(2.3, 1);
  });

  it("goes round a plain room", () => {
    const r = room(rect(-2, -1.5, 4, 3));
    const outline = outlineOf(r.pos, r.index, 0, 2.5);
    expect(outline).toHaveLength(4);
    const b = box(outline);
    expect(b.x0).toBeCloseTo(-2, 1);
    expect(b.x1).toBeCloseTo(2, 1);
    expect(b.y0).toBeCloseTo(-1.5, 1);
    expect(b.y1).toBeCloseTo(1.5, 1);
  });

  it("goes round an L-shaped room", () => {
    const l = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 2 },
      { x: 2.5, y: 2 },
      { x: 2.5, y: 4 },
      { x: 0, y: 4 },
    ];
    const r = room(l);
    const outline = outlineOf(r.pos, r.index, 0, 2.5);
    expect(outline).toHaveLength(6);
    for (const p of l) expect(Math.min(...outline.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(0.12);
  });

  it("leaves out what was caught through a door", () => {
    const r = room(rect(0, 0, 4, 3), 2.5, (b) => b.flat(rect(1.5, 3, 0.85, 1.5), 0, true));
    const outline = outlineOf(r.pos, r.index, 0, 2.5);
    expect(outline).toHaveLength(4);
    expect(box(outline).y1).toBeCloseTo(3, 1);
  });

  it("keeps a wall that isn't square to the rest", () => {
    const slanted = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
      { x: 2.5, y: 3.5 },
      { x: 0, y: 3.5 },
    ];
    const r = room(slanted);
    const outline = outlineOf(r.pos, r.index, 0, 2.5);
    expect(outline).toHaveLength(5);
  });

  it("lines a model up with the room drawn for it", () => {
    // The model is 4 by 3 m round its middle; the room is drawn 3 by 4, turned a quarter.
    const model = rect(-200, -150, 400, 300);
    const drawn = rect(1000, 500, 300, 400);
    const [best] = fitOutline(model, drawn);
    expect(best.score).toBeGreaterThan(0.95);
    expect(Math.abs(Math.sin(best.turn))).toBeCloseTo(1, 5);
    const c = centroid(model.map((p) => placed(p, best)));
    expect(c.x).toBeCloseTo(1150, -1);
    expect(c.y).toBeCloseTo(700, -1);
  });

  it("says how far a model is from the room drawn for it", () => {
    const model = rect(-200, -150, 400, 300);
    const [best] = fitOutline(model, rect(0, 0, 300, 300));
    expect(best.score).toBeGreaterThan(0.7);
    expect(best.score).toBeLessThan(0.8);
  });

  it("lines a model up with a room drawn at a slant", () => {
    const turn = 0.3;
    const drawn = rect(-150, -100, 300, 200).map((p) => placed(p, { x: 400, y: 400, turn }));
    const [best] = fitOutline(rect(-150, -100, 300, 200), drawn);
    expect(best.score).toBeGreaterThan(0.9);
    expect(Math.abs(Math.sin(best.turn - turn))).toBeLessThan(0.02);
  });

  it("knows the pieces a room scanning app names", () => {
    expect(pieceNameOf("Sofa0")).toBe("Sofa");
    expect(pieceNameOf("storage_2_grp")).toBe("Storage");
    expect(pieceNameOf("washerDryer1")).toBe("Washing machine");
    expect(pieceNameOf("Television")).toBe("TV");
    expect(pieceNameOf("Wall3")).toBeNull();
    expect(pieceNameOf("Door_0")).toBeNull();
    expect(pieceNameOf("Mesh_12")).toBeNull();
  });

  it("names a room from its model's file", () => {
    expect(roomNameFromFile("Living room.glb")).toBe("Living room");
    expect(roomNameFromFile("bedroom_scan_2.usdz")).toBe("Bedroom");
    expect(roomNameFromFile("Room 3.glb")).toBeNull();
    expect(roomNameFromFile("Polycam export 2026-12-10.glb")).toBeNull();
  });

  it("turns a model a quarter at a time, square to the same wall", () => {
    const fits = fitOutline(rect(-150, -100, 300, 200), rect(-150, -100, 300, 200).map((p) => placed(p, { x: 0, y: 0, turn: 0.3 })));
    expect(fits).toHaveLength(8);
    let turn = fits[0].turn;
    for (let i = 0; i < 4; i++) {
      const next = nextFit(fits, turn)!;
      const d = (((next.turn - turn) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      expect(d).toBeCloseTo(Math.PI / 2, 5);
      turn = next.turn;
    }
    expect(Math.abs(Math.sin(turn - fits[0].turn))).toBeLessThan(1e-9);
  });

  it("puts a model's walls and its pieces on the plan where it's lined up", () => {
    const fit = { x: 500, y: 300, turn: Math.PI / 2 };
    const corners = cornersOnPlan(rect(-2, -1.5, 4, 3), fit);
    // 4 by 3 m turned a quarter: 3 m across, 4 m down, round (500, 300).
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(Math.round(3 * METRE), -1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(Math.round(4 * METRE), -1);
    expect(corners.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y))).toBe(true);
    const sofa = foundOnPlan({ name: "Sofa", x: 1, z: 0, width: 2, depth: 0.9, height: 0.8, angle: 0 }, fit);
    expect(sofa.x).toBeCloseTo(500, 5);
    expect(sofa.y).toBeCloseTo(300 + METRE, 5);
    expect(sofa.w).toBeCloseTo(2 * METRE, 5);
    expect(sofa.angle).toBeCloseTo(Math.PI / 2, 5);
  });

  it("says how much of a room a model covers", () => {
    expect(overlapOf(rect(0, 0, 100, 100), rect(0, 0, 100, 100))).toBeCloseTo(1, 5);
    expect(overlapOf(rect(0, 0, 100, 100), rect(50, 0, 100, 100))).toBeCloseTo(1 / 3, 5);
    expect(overlapOf(rect(0, 0, 100, 100), rect(200, 0, 100, 100))).toBe(0);
  });

  it("knows which of a room's pieces a model found, each once", () => {
    const at = { x: 0, z: 0, width: 1, depth: 1, height: 1, angle: 0 };
    const found = [
      { name: "TV", ...at },
      { name: "Chair", ...at },
      { name: "Chair", ...at },
      { name: "Sofa", ...at },
    ];
    const pieces = [
      { id: "tv", name: "TV cabinet" },
      { id: "chair", name: "Desk chair" },
    ];
    expect(matchFound(found, pieces)).toEqual(["tv", "chair", null, null]);
  });
});
