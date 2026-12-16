import { describe, expect, it } from "vitest";
import { fitBox, hullOf } from "./fitBox";

/** A 5 by 4 m room round its middle. */
const outline = [
  { x: -2.5, y: -2 },
  { x: 2.5, y: -2 },
  { x: 2.5, y: 2 },
  { x: -2.5, y: 2 },
];

/** Points every 2 cm over a box's top and sides: middle (x, z), turned `a`, `w` by `d`, `h` tall. */
function block(x: number, z: number, a: number, w: number, d: number, h: number): number[] {
  const out: number[] = [];
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const put = (u: number, y: number, v: number) => out.push(x + u * c - v * s, y, z + u * s + v * c);
  for (let u = -w / 2; u <= w / 2; u += 0.02) for (let v = -d / 2; v <= d / 2; v += 0.02) put(u, h, v);
  for (let y = 0; y <= h; y += 0.04) {
    for (let u = -w / 2; u <= w / 2; u += 0.04) (put(u, y, -d / 2), put(u, y, d / 2));
    for (let v = -d / 2; v <= d / 2; v += 0.04) (put(-w / 2, y, v), put(w / 2, y, v));
  }
  return out;
}

/** The room's floor and walls, as a scan has them. */
function shell(): number[] {
  const out: number[] = [];
  for (let x = -2.5; x <= 2.5; x += 0.05) for (let z = -2; z <= 2; z += 0.05) out.push(x, 0, z);
  for (let y = 0; y <= 2.4; y += 0.05) {
    for (let x = -2.5; x <= 2.5; x += 0.05) out.push(x, y, -2, x, y, 2);
    for (let z = -2; z <= 2; z += 0.05) out.push(-2.5, y, z, 2.5, y, z);
  }
  return out;
}

const fit = (points: number[], at: { x: number; z: number }, guess = { w: 1, d: 1 }) => fitBox({ points, outline, ceiling: 2.4, at, guess });
const near = (a: number, b: number, by: number) => expect(Math.abs(a - b)).toBeLessThan(by);

describe("fitBox", () => {
  it("finds a sofa against a wall, its width along it", () => {
    const got = fit([...shell(), ...block(0, -1.5, 0, 2, 0.9, 0.8)], { x: 0.2, z: -1.4 }, { w: 2, d: 0.9 })!;
    near(got.x, 0, 0.06);
    near(got.z, -1.5, 0.06);
    near(got.w, 2, 0.1);
    near(got.d, 0.9, 0.1);
    near(got.h, 0.8, 0.05);
    near(Math.abs(Math.sin(got.angle)), 0, 0.01);
  });

  it("follows a piece standing at a slant", () => {
    const got = fit([...shell(), ...block(0.5, 0.3, 0.5, 1.2, 0.6, 0.75)], { x: 0.5, z: 0.3 })!;
    near(got.w * got.d, 1.2 * 0.6, 0.2);
    const off = Math.abs(Math.sin(2 * (got.angle - 0.5)));
    expect(off).toBeLessThan(0.1);
  });

  it("leaves out what's apart from it, and the walls", () => {
    const points = [...shell(), ...block(-1.2, 0, 0, 0.6, 0.6, 1), ...block(1.2, 0, 0, 0.6, 0.6, 1)];
    const got = fit(points, { x: -1.2, z: 0 })!;
    near(got.x, -1.2, 0.06);
    near(got.w, 0.6, 0.1);
  });

  it("finds nothing on bare floor", () => {
    expect(fit(shell(), { x: 0, z: 0 })).toBeNull();
  });

  it("in a splat's haze, finds the piece in the thick of it", () => {
    // A thin haze of points all through the room, as a splat has.
    const haze: number[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40000; i++) haze.push(rnd() * 5 - 2.5, rnd() * 2.4, rnd() * 4 - 2);
    // A piece is thick with splats, the air between them isn't.
    const bed = block(0.4, -1.3, 0, 1.6, 0.9, 0.6);
    const got = fitBox({ points: [...haze, ...bed, ...bed], outline, ceiling: 2.4, at: { x: 0.4, z: -1.2 }, guess: { w: 1.6, d: 0.9 }, hazy: true })!;
    near(got.x, 0.4, 0.1);
    near(got.z, -1.3, 0.1);
    near(got.w, 1.6, 0.2);
    near(got.d, 0.9, 0.15);
    near(got.h, 0.6, 0.1);
  });

  it("goes no further than a piece like it would", () => {
    // A long run of boxes side by side, picked at one: not the whole run.
    const points = [...shell(), ...block(0, 0, 0, 4.4, 0.6, 0.9)];
    const got = fit(points, { x: -1.8, z: 0 }, { w: 1, d: 0.6 })!;
    expect(got.w).toBeLessThan(2.2);
  });

  it("takes nearly the highest of it, not a stray point", () => {
    const got = fit([...shell(), ...block(0, 0, 0, 1, 1, 0.5), 0, 2.2, 0], { x: 0, z: 0 })!;
    near(got.h, 0.5, 0.05);
  });
});

describe("hullOf", () => {
  it("keeps only the outside", () => {
    const hull = hullOf([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]);
    expect(hull).toHaveLength(4);
  });
});
