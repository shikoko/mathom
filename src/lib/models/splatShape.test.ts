import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { UPRIGHT } from "./files";
import { faintest, keptCount, quantile, shapeOf, sizeOfSample, turnOf, upOf, type SplatSample } from "./splatShape";

/** A made-up random that's the same every run. */
function random(seed = 7) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

interface Dot {
  at: [number, number, number];
  facing: [number, number, number];
  opacity: number;
}

function sampleOf(dots: Dot[], turn: (p: [number, number, number]) => [number, number, number] = (p) => p): SplatSample {
  const n = dots.length;
  const s: SplatSample = { centres: new Float32Array(n * 3), opacity: new Float32Array(n), normals: new Float32Array(n * 3) };
  dots.forEach((d, i) => {
    s.centres.set(turn(d.at), i * 3);
    s.normals.set(turn(d.facing), i * 3);
    s.opacity[i] = d.opacity;
  });
  return s;
}

/** A room as a phone would scan it, in metres, up along y: a floor, walls, a ceiling, a bed, and mist round it. */
function room(w = 4, d = 3, h = 2.5, metres = 1): Dot[] {
  const r = random();
  const dots: Dot[] = [];
  const add = (count: number, at: () => [number, number, number], facing: [number, number, number], opacity = 0.8) => {
    for (let i = 0; i < count; i++) dots.push({ at: at().map((v) => v * metres) as [number, number, number], facing, opacity });
  };
  const u = (a: number, b: number) => a + (b - a) * r();
  add(9000, () => [u(-w / 2, w / 2), u(-0.01, 0.01), u(-d / 2, d / 2)], [0, 1, 0]);
  add(3000, () => [u(-w / 2, w / 2), h + u(-0.01, 0.01), u(-d / 2, d / 2)], [0, -1, 0]);
  add(3000, () => [-w / 2, u(0, h), u(-d / 2, d / 2)], [1, 0, 0]);
  add(3000, () => [w / 2, u(0, h), u(-d / 2, d / 2)], [-1, 0, 0]);
  add(2500, () => [u(-w / 2, w / 2), u(0, h), -d / 2], [0, 0, 1]);
  add(2500, () => [u(-w / 2, w / 2), u(0, h), d / 2], [0, 0, -1]);
  // A bed against a wall.
  add(1500, () => [u(-1.9, -0.5), 0.5, u(-1, 1)], [0, 1, 0]);
  // The mist round a scan: faint, and further out.
  add(1500, () => [u(-w, w), u(-0.5, h + 1), u(-d, d)], [0, 1, 0], 0.04);
  return dots;
}

/** A thing with no floor under it, its long side along z, flat faces sideways. */
function bike(): Dot[] {
  const r = random(3);
  const dots: Dot[] = [];
  for (let i = 0; i < 2100; i++) dots.push({ at: [(r() - 0.5) * 0.1, r() * 1.1, (r() - 0.5) * 1.5], facing: [1, 0, 0], opacity: 0.8 });
  for (let i = 0; i < 1500; i++) dots.push({ at: [(r() - 0.5) * 0.3, r() * 1.1, (r() - 0.5) * 1.5], facing: [0, 1, 0], opacity: 0.8 });
  return dots;
}

const yDown = (p: [number, number, number]): [number, number, number] => [p[0], -p[1], -p[2]];
const zUp = (p: [number, number, number]): [number, number, number] => [p[0], -p[2], p[1]];

describe("turnOf", () => {
  it("is three.js's turn for each way up, and stands the file's up axis up", () => {
    UPRIGHT.forEach((u, i) => {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...u.turn)).elements;
      // three.js keeps columns first.
      const rows = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
      turnOf(i).forEach((v, k) => expect(v).toBeCloseTo(rows[k], 9));
      const axis = [0, 0, 0];
      axis[Math.abs(u.up) - 1] = Math.sign(u.up);
      const t = turnOf(i);
      expect(t[3] * axis[0] + t[4] * axis[1] + t[5] * axis[2]).toBeCloseTo(1, 9);
    });
  });
});

describe("upOf", () => {
  const way = (up: number) => UPRIGHT.findIndex((u) => u.up === up);

  it("finds a room's floor whichever way the file has it", () => {
    expect(upOf(sampleOf(room()))).toBe(way(2));
    expect(upOf(sampleOf(room(), yDown))).toBe(way(-2));
    expect(upOf(sampleOf(room(), zUp))).toBe(way(3));
  });

  it("keeps up along y, down y, for a thing with no floor", () => {
    expect(upOf(sampleOf(bike(), yDown))).toBe(way(-2));
  });
});

describe("shapeOf", () => {
  it("finds a room's walls, floor and ceiling, its long side across", () => {
    const s = sampleOf(room(), yDown);
    const shape = shapeOf(s, upOf(s), true);
    expect(shape.scale).toBe(1);
    expect(shape.ceiling).toBeCloseTo(2.5, 1);
    expect(shape.width).toBeGreaterThan(shape.depth);
    expect(shape.width).toBeCloseTo(4, 0);
    expect(shape.depth).toBeCloseTo(3, 0);
    const xs = shape.outline!.map((p) => p.x);
    const ys = shape.outline!.map((p) => p.y);
    expect(Math.max(...xs) + Math.min(...xs)).toBeCloseTo(0, 5);
    expect(Math.max(...ys) + Math.min(...ys)).toBeCloseTo(0, 5);
    expect(shape.clip.max[1]).toBeGreaterThan(2.5);
  });

  it("brings a room scanned in other units to a ceiling's height", () => {
    const s = sampleOf(room(4, 3, 2.5, 0.4), yDown);
    const shape = shapeOf(s, upOf(s), true);
    // Near enough: its own ceiling sets the scale.
    expect(shape.scale).toBeCloseTo(2.5, 0);
    expect(Math.abs(shape.ceiling! - 2.5)).toBeLessThan(0.15);
    expect(shape.width).toBeCloseTo(4, 0);
  });

  it("stands a thing on its lowest point, lying square, mist left out", () => {
    const s = sampleOf(bike(), yDown);
    const shape = shapeOf(s, upOf(s), false);
    expect(shape.height).toBeCloseTo(1.1, 1);
    expect(shape.width).toBeCloseTo(1.5, 1);
    expect(shape.depth).toBeLessThan(0.35);
    expect(shape.outline).toBeUndefined();
  });

  it("says when a room has no walls to find", () => {
    const r = random(5);
    const dust = Array.from({ length: 50 }, (): Dot => ({ at: [r(), r() * 3, r()], facing: [0, 1, 0], opacity: 0.1 }));
    expect(() => shapeOf(sampleOf(dust), 0, true)).toThrow(/walls/);
  });
});

describe("sizes and what's kept", () => {
  it("sizes a scan by its solid splats", () => {
    const size = sizeOfSample(sampleOf(room(), yDown), 5);
    expect(size.height).toBeCloseTo(2.5, 0);
    expect(size.width).toBeCloseTo(4, 0);
  });

  it("leaves the faintest out to keep a light copy small", () => {
    const opacity = Float32Array.from({ length: 1000 }, (_, i) => i / 1000);
    expect(faintest(opacity, 1000, 2000)).toBe(0.02);
    expect(faintest(opacity, 1000, 250)).toBeCloseTo(0.75, 2);
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
  });

  it("counts what a light copy keeps", () => {
    const s = sampleOf(room(), yDown);
    const shape = shapeOf(s, 5, true);
    const all = keptCount(s, shape, 5, 0.02, 30000);
    expect(all).toBeGreaterThan(30000 * 0.9);
    expect(keptCount(s, shape, 5, 0.5, 30000)).toBeLessThan(all);
  });
});
