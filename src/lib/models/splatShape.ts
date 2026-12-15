// Gaussian splat scans, the sums that need no graphics: which way is up in
// one, how big it really is, and for a room where its floor and ceiling are
// and the outline its walls make. A splat is a soft coloured dot sized
// along three axes; a flat one, on a wall, a floor or a table top, faces
// along its thinnest axis. A scan has a mist of faint ones round it too,
// so sizes are taken from the solid ones, leaving the last few out.

import type { Point } from "../api";
import { lieOf, metresPerUnit, UPRIGHT } from "./files";
import { outlineFromGrid } from "./grid";

/** Splats as read from a file (some of them, for a big one). */
export interface SplatSample {
  /** Centres, x y z each, in the file's own units. */
  centres: Float32Array;
  /** 0 to 1. */
  opacity: Float32Array;
  /** The way each one faces (its thinnest axis), x y z each. */
  normals: Float32Array;
}

/** How a splat scan is brought into the house, and what it turned out to be. */
export interface SplatShape {
  /** File units to metres. */
  scale: number;
  /** Turned this far round upright (radians, as three.js's makeRotationY), its width across. */
  lie: number;
  /** Then moved by minus this, so it stands on its floor at its middle. */
  centre: [number, number, number];
  width: number;
  depth: number;
  height: number;
  /** A room's: its walls round its middle, and its ceiling over its floor (metres). */
  outline?: Point[];
  ceiling?: number;
  /** What's kept of it, where it ends up: the room and a little beyond its walls, or the thing itself. */
  clip: { min: [number, number, number]; max: [number, number, number] };
  /** The share of it that's kept, roughly. */
  kept: number;
}

/** Faint splats are mist; these are solid enough to count. */
const SOLID = 0.25;
/** A splat facing this close to an axis is flat along it. */
const FLAT = 0.9;

/** The turn of the `upright`th way up (UPRIGHT), as a 3×3 matrix, rows first. */
export function turnOf(upright: number): number[] {
  const [a, b, c] = UPRIGHT[upright % UPRIGHT.length].turn;
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  // three.js's XYZ order: Rx · Ry · Rz.
  const m = [
    cb * cc, -cb * sc, sb,
    ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb,
    sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb,
  ];
  return m.map((v) => (Math.abs(v) < 1e-12 ? 0 : v));
}

/** The value `share` of the way up a list of numbers. */
export function quantile(values: ArrayLike<number>, share: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(share * (sorted.length - 1))))];
}

/**
 * The way up a splat scan most likely stands, as an index into UPRIGHT.
 * Phone apps and most splat files keep up along y, pointing down y as often
 * as up (the way cameras count), so y it is unless far more flat splats
 * face along another axis. A floor settles which end is down: a thin layer
 * of flat splats at one end. Without one, down y, as most files have it.
 */
export function upOf(s: SplatSample): number {
  const n = s.opacity.length;
  const along = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) if (Math.abs(s.normals[i * 3 + k]) > FLAT) along[k] += s.opacity[i];
  const best = along.indexOf(Math.max(...along));
  const axis = along[best] > along[1] * 2 ? best : 1;
  const values: number[] = [];
  for (let i = 0; i < n; i++) if (s.opacity[i] > SOLID) values.push(s.centres[i * 3 + axis]);
  const [lo, hi] = [quantile(values, 0.02), quantile(values, 0.98)];
  // Flat splats facing along the axis, in fiftieths of its height.
  const bins = new Float64Array(50);
  let total = 0;
  for (let i = 0; i < n && hi > lo; i++) {
    if (Math.abs(s.normals[i * 3 + axis]) <= FLAT) continue;
    const b = Math.floor(((s.centres[i * 3 + axis] - lo) / (hi - lo)) * 50);
    if (b < -1 || b > 50) continue;
    bins[Math.min(49, Math.max(0, b))] += s.opacity[i];
    total += s.opacity[i];
  }
  const layer = (from: number, to: number) => Math.max(...bins.slice(from, to));
  const middle = quantile(bins, 0.5);
  const floorAt = (mass: number) => mass > total * 0.08 && mass > middle * 4;
  const [low, high] = [layer(0, 4), layer(46, 50)];
  const sign = floorAt(low) || floorAt(high) ? (low >= high ? 1 : -1) : axis === 1 ? -1 : 1;
  return UPRIGHT.findIndex((u) => u.up === (axis + 1) * sign);
}

/** The solid splats' centres stood up the `upright`th way, in metres, with how far each faces up. */
function stood(s: SplatSample, upright: number, room: boolean, rescale = 1) {
  const m = turnOf(upright);
  const n = s.opacity.length;
  const pts = new Float32Array(n * 3);
  const up = new Float32Array(n);
  const solid: number[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [s.centres[i * 3], s.centres[i * 3 + 1], s.centres[i * 3 + 2]];
    for (let r = 0; r < 3; r++) pts[i * 3 + r] = m[r * 3] * x + m[r * 3 + 1] * y + m[r * 3 + 2] * z;
    up[i] = m[3] * s.normals[i * 3] + m[4] * s.normals[i * 3 + 1] + m[5] * s.normals[i * 3 + 2];
    if (s.opacity[i] > SOLID) solid.push(i);
  }
  const span = (k: number) => {
    const v = solid.map((i) => pts[i * 3 + k]);
    return [quantile(v, 0.01), quantile(v, 0.99)];
  };
  const ranges = [span(0), span(1), span(2)];
  const scale = metresPerUnit(Math.max(...ranges.map(([a, b]) => b - a)), room ? 40 : 10) * rescale;
  for (let i = 0; i < pts.length; i++) pts[i] *= scale;
  return { pts, up, solid, ranges: ranges.map(([a, b]) => [a * scale, b * scale]), scale };
}

/** How big a splat scan is stood up the `upright`th way, in metres, by its solid splats: enough to tell a room from a thing. */
export function sizeOfSample(s: SplatSample, upright: number): { width: number; depth: number; height: number } {
  const [[x0, x1], [y0, y1], [z0, z1]] = stood(s, upright, true).ranges;
  return { width: x1 - x0, depth: z1 - z0, height: y1 - y0 };
}

/** About how many of `count` splats a light copy keeps: as solid as `faintest` and inside its clip. */
export function keptCount(s: SplatSample, shape: SplatShape, upright: number, faintest: number, count: number): number {
  const m = turnOf(upright);
  const [c, sn] = [Math.cos(shape.lie), Math.sin(shape.lie)];
  const { min, max } = shape.clip;
  let kept = 0;
  const n = s.opacity.length;
  for (let i = 0; i < n; i++) {
    if (s.opacity[i] < faintest) continue;
    const p = [0, 1, 2].map((r) => (m[r * 3] * s.centres[i * 3] + m[r * 3 + 1] * s.centres[i * 3 + 1] + m[r * 3 + 2] * s.centres[i * 3 + 2]) * shape.scale);
    const q = [c * p[0] + sn * p[2] - shape.centre[0], p[1] - shape.centre[1], -sn * p[0] + c * p[2] - shape.centre[2]];
    if (q.every((v, k) => v >= min[k] && v <= max[k])) kept++;
  }
  return Math.round((kept / Math.max(1, n)) * count);
}

/**
 * A room's floor and ceiling heights: the levels with the most flat splats
 * facing up, and facing down above head height over it. One that caught too
 * little of the ceiling has its top for one.
 */
export function floorAndCeilingOf(heights: ArrayLike<number>, weights: ArrayLike<number>, bottom: number, top: number) {
  const [lo, hi, step] = [bottom - 0.1, top + 0.1, 0.02];
  const bins = Math.max(1, Math.ceil((hi - lo) / step));
  const mass = new Float64Array(bins + 1);
  for (let i = 0; i < heights.length; i++) {
    const b = Math.round((heights[i] - lo) / step);
    if (b >= 0 && b <= bins) mass[b] += weights[i];
  }
  // Each level with its neighbours, so a floor a little uneven is one.
  const near = (b: number) => mass[b] + (mass[b - 1] ?? 0) + (mass[b + 1] ?? 0);
  let floor = 0;
  for (let b = 0; b <= bins * 0.45; b++) if (near(b) > near(floor)) floor = b;
  let ceiling = -1;
  for (let b = floor + Math.ceil(1.6 / step); b <= bins; b++) if (ceiling < 0 || near(b) > near(ceiling)) ceiling = b;
  const found = ceiling >= 0 && near(ceiling) > near(floor) * 0.15;
  return { floor: lo + floor * step, ceiling: found ? lo + ceiling * step : top };
}

/** The outline the solid splats between floor and ceiling make, in metres, after turning by `lie`. */
function wallsOf(pts: Float32Array, s: SplatSample, solid: number[], floor: number, ceiling: number, lie: number): Point[] {
  const [c, sn] = [Math.cos(lie), Math.sin(lie)];
  const xs: number[] = [];
  const zs: number[] = [];
  const ws: number[] = [];
  for (const i of solid) {
    const y = pts[i * 3 + 1];
    if (y < floor - 0.05 || y > ceiling + 0.05) continue;
    const [x, z] = [pts[i * 3], pts[i * 3 + 2]];
    xs.push(c * x + sn * z);
    zs.push(-sn * x + c * z);
    ws.push(s.opacity[i]);
  }
  if (xs.length < 50) return [];
  const [x0, x1, z0, z1] = [quantile(xs, 0.002), quantile(xs, 0.998), quantile(zs, 0.002), quantile(zs, 0.998)];
  if (!(x1 > x0 && z1 > z0)) return [];
  const cell = Math.max(0.05, Math.max(x1 - x0, z1 - z0) / 400);
  const pad = 12;
  const w = Math.ceil((x1 - x0) / cell) + pad * 2;
  const h = Math.ceil((z1 - z0) / cell) + pad * 2;
  const weight = new Float32Array(w * h);
  xs.forEach((x, k) => {
    const [i, j] = [Math.floor((x - x0) / cell) + pad, Math.floor((zs[k] - z0) / cell) + pad];
    if (i >= 0 && j >= 0 && i < w && j < h) weight[j * w + i] += ws[k];
  });
  // Squares with a real share of solid splats; the mist round a scan has few.
  const filled = [...weight].filter((v) => v > 0);
  const least = quantile(filled, 0.5) * 0.12;
  const marked = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) marked[i] = weight[i] > least ? 1 : 0;
  return outlineFromGrid(marked, { w, h, x0, z0, cell, pad });
}

/**
 * How to bring a splat scan in, stood up the `upright`th way: in metres,
 * lying square with its width across, standing on its floor at its middle.
 * A room's (`room`) comes with its walls' outline and its ceiling.
 */
export function shapeOf(s: SplatSample, upright: number, room: boolean, rescale = 1): SplatShape {
  const { pts, up, solid, ranges, scale } = stood(s, upright, room, rescale);
  const [[x0, x1], [y0, y1], [z0, z1]] = ranges;
  if (!room) {
    // A thing: lying square by its solid footprint, on its lowest point.
    const foot: Point[] = [];
    const step = Math.max(1, Math.floor(solid.length / 20000));
    for (let k = 0; k < solid.length; k += step) {
      const i = solid[k];
      const [x, y, z] = [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1) foot.push({ x, y: z });
    }
    const lie = lieOf(foot);
    const [c, sn] = [Math.cos(lie.angle), Math.sin(lie.angle)];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of foot) {
      const [u, v] = [c * p.x + sn * p.y, -sn * p.x + c * p.y];
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const [width, depth, height] = [u1 - u0, v1 - v0, y1 - y0];
    const margin = Math.max(width, depth, height) * 0.06;
    return {
      scale,
      lie: lie.angle,
      centre: [(u0 + u1) / 2, y0, (v0 + v1) / 2],
      width,
      depth,
      height,
      clip: { min: [-width / 2 - margin, -margin, -depth / 2 - margin], max: [width / 2 + margin, height + margin, depth / 2 + margin] },
      kept: solid.length / Math.max(1, s.opacity.length),
    };
  }
  // A room: its floor and ceiling from flat splats facing up and down.
  const hs: number[] = [];
  const ws: number[] = [];
  for (let i = 0; i < s.opacity.length; i++) {
    if (Math.abs(up[i]) <= FLAT * 0.95) continue;
    hs.push(pts[i * 3 + 1]);
    ws.push(s.opacity[i]);
  }
  const { floor, ceiling } = floorAndCeilingOf(hs, ws, y0, y1);
  // Scans made from photos, not a phone's depth sensor, come in sizes of
  // their own: a room that's not a room's height says by how much.
  const tall = y1 - floor;
  if (rescale === 1 && (tall < 1.8 || tall > 4.5)) return shapeOf(s, upright, room, 2.5 / tall);
  // Square to its walls: their rough outline first, then again turned square.
  const rough = wallsOf(pts, s, solid, floor, ceiling, 0);
  if (rough.length < 3) throw new Error("MATHOM couldn't find the room's walls in it. Is it a scan of a room?");
  const lie = lieOf(rough).angle;
  const outline = wallsOf(pts, s, solid, floor, ceiling, lie);
  if (outline.length < 3) throw new Error("MATHOM couldn't find the room's walls in it. Is it a scan of a room?");
  const xs = outline.map((p) => p.x);
  const zs = outline.map((p) => p.y);
  const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const [width, depth] = [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
  const beyond = 0.35;
  return {
    scale,
    lie,
    centre: [cx, floor, cz],
    width,
    depth,
    height: ceiling - floor,
    outline: outline.map((p) => ({ x: p.x - cx, y: p.y - cz })),
    ceiling: ceiling - floor,
    clip: { min: [-width / 2 - beyond, -0.3, -depth / 2 - beyond], max: [width / 2 + beyond, ceiling - floor + 0.3, depth / 2 + beyond] },
    kept: solid.length / Math.max(1, s.opacity.length),
  };
}

/** The opacity under which splats are left out, so that at most `most` of `count` are kept. */
export function faintest(opacity: ArrayLike<number>, count: number, most: number): number {
  if (count <= most) return 0.02;
  return Math.max(0.02, quantile(opacity, 1 - most / count));
}
