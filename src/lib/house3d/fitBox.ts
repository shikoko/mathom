// A box round a piece of furniture in a room's scan that doesn't name its
// pieces: from where its pin is, what stands on the floor there and is
// joined to it, clear of the walls, is taken to be the piece. Its footprint
// gives the box's size and the way it runs (square to the nearest wall when
// that's about as snug), and nearly the highest of it the box's height.

import type { Point } from "../api";
import type { LocalBox } from "./pieceBox";

/** A grid cell, in metres. */
const CELL = 0.05;
/** What's lower than this is the floor (and rugs); metres. */
const LOW = 0.05;
/** What's closer to a wall than this is the wall; a splat's walls are a haze, so further. */
const WALL_CLEAR = 0.1;
const HAZY_WALL_CLEAR = 0.25;
/** In a haze, a cell counts with this much of the way from the haze (most cells) up to the thick of it. */
const HAZY_SHARE = 0.35;
/** The piece starts at most this far from its pin. */
const SEED = 0.6;
/** Fewer cells than this is nothing much: crumbs, not a piece. */
const FEWEST = 8;
/** A box square to the wall is kept if it's at most this much bigger than the snuggest. */
const SQUARE_SLACK = 1.12;

export interface FitIn {
  /** The scan, as points in its own metres: x, y (up from its floor), z. */
  points: ArrayLike<number>;
  /** Its walls, in its own metres. */
  outline: Point[];
  ceiling: number;
  /** Where the piece's pin is, in the scan's own metres. */
  at: { x: number; z: number };
  /** About how big it is, from its name: metres. */
  guess: { w: number; d: number };
  /** There are points all over, as in a splat (a haze in the air, fuzzy walls): only the thick of them counts. */
  hazy?: boolean;
}

/** How far a point is from a segment. */
function toSegment(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

function inside(pts: Point[], p: Point): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** The convex hull of some points, round the outside (monotone chain). */
export function hullOf(pts: Point[]): Point[] {
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (s.length < 3) return s;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(s), ...half([...s].reverse())];
}

/** The box round points at a turn: its middle, along the turn and across it. */
function boxAt(pts: Point[], angle: number): { x: number; z: number; w: number; d: number; angle: number } {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of pts) {
    const u = p.x * c + p.y * s;
    const v = -p.x * s + p.y * c;
    [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }
  const [mu, mv] = [(u0 + u1) / 2, (v0 + v1) / 2];
  return { x: mu * c - mv * s, z: mu * s + mv * c, w: u1 - u0, d: v1 - v0, angle };
}

/** The way the wall nearest a spot runs, in radians. */
function nearestWall(outline: Point[], p: Point): number {
  let best = { dist: Infinity, angle: 0 };
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const dist = toSegment(p, a, b);
    if (dist < best.dist) best = { dist, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  });
  return best.angle;
}

/**
 * In a haze, how many points most cells clear of the walls have (the air),
 * and how many a cell needs to count: some way from that toward the thickest.
 */
function hazeLevel(hits: Uint16Array, isClear: (k: number) => boolean): { air: number; least: number } {
  const counts: number[] = [];
  for (let k = 0; k < hits.length; k++) if (isClear(k)) counts.push(hits[k]);
  counts.sort((a, b) => a - b);
  const at = (q: number) => counts[Math.floor((counts.length - 1) * q)] ?? 0;
  return { air: at(0.5), least: Math.max(2, Math.ceil(at(0.5) + (at(0.95) - at(0.5)) * HAZY_SHARE)) };
}

/** In a haze, its top: the highest slice of it with clearly more in it than the air would put there. */
function hazyTop(ys: number[], cells: number, air: number, top: number): number {
  const n = Math.max(1, Math.ceil((top - LOW) / CELL));
  const counts = new Array<number>(n).fill(0);
  for (const y of ys) counts[Math.min(n - 1, Math.floor((y - LOW) / CELL))]++;
  const fromAir = (air * cells) / n;
  for (let i = n - 1; i >= 0; i--) if (counts[i] > fromAir * 2 + 3) return LOW + (i + 1) * CELL;
  return 0.2;
}

/** Fits a box round the piece at `at`; null when nothing stands there. */
export function fitBox(input: FitIn): LocalBox | null {
  const { points, outline, at } = input;
  const reach = Math.min(2, Math.max(1.2, Math.max(input.guess.w, input.guess.d) * 0.9 + 0.8));
  const n = Math.ceil((reach * 2) / CELL);
  const top = Math.min(2.3, input.ceiling - 0.15);
  const wallClear = input.hazy ? HAZY_WALL_CLEAR : WALL_CLEAR;
  const x0 = at.x - reach;
  const z0 = at.z - reach;
  const hits = new Uint16Array(n * n);
  const cellOf = (x: number, z: number) => {
    const [i, j] = [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)];
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };
  // Cells clear of the walls and inside them, worked out once each.
  const clear = new Int8Array(n * n);
  const isClear = (k: number) => {
    if (clear[k] === 0) {
      const p = { x: x0 + ((k % n) + 0.5) * CELL, y: z0 + (Math.floor(k / n) + 0.5) * CELL };
      const ok = inside(outline, p) && outline.every((a, i) => toSegment(p, a, outline[(i + 1) % outline.length]) > wallClear);
      clear[k] = ok ? 1 : -1;
    }
    return clear[k] > 0;
  };
  for (let i = 0; i + 2 < points.length; i += 3) {
    const y = points[i + 1];
    if (y < LOW || y > top) continue;
    const k = cellOf(points[i], points[i + 2]);
    if (k >= 0 && hits[k] < 65535) hits[k]++;
  }
  const haze = input.hazy ? hazeLevel(hits, isClear) : null;
  const full = (k: number) => hits[k] >= (haze?.least ?? 1) && isClear(k);
  // Starting from the cell nearest the pin.
  const home = { i: (at.x - x0) / CELL, j: (at.z - z0) / CELL };
  let seed = -1;
  let nearest = (SEED / CELL) ** 2;
  for (let k = 0; k < n * n; k++) {
    const d = ((k % n) + 0.5 - home.i) ** 2 + (Math.floor(k / n) + 0.5 - home.j) ** 2;
    if (d < nearest && full(k)) [nearest, seed] = [d, k];
  }
  if (seed < 0) return null;
  // Not much further from where it starts than a piece like it is big.
  const [si, sj] = [seed % n, Math.floor(seed / n)];
  const far = (Math.max(input.guess.w, input.guess.d) * 0.75 + 0.35) / CELL;
  // What's joined to it, over gaps of a cell (legs, a scan's holes).
  const taken = new Uint8Array(n * n);
  const queue = [seed];
  taken[seed] = 1;
  while (queue.length) {
    const k = queue.pop()!;
    const [i, j] = [k % n, Math.floor(k / n)];
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const [a, b] = [i + di, j + dj];
        if (a < 0 || b < 0 || a >= n || b >= n || Math.hypot(a - si, b - sj) > far) continue;
        const q = b * n + a;
        if (!taken[q] && full(q)) {
          taken[q] = 1;
          queue.push(q);
        }
      }
  }
  const cells: Point[] = [];
  for (let k = 0; k < n * n; k++) {
    if (!taken[k]) continue;
    cells.push({ x: x0 + ((k % n) + 0.5) * CELL, y: z0 + (Math.floor(k / n) + 0.5) * CELL });
  }
  if (cells.length < FEWEST) return null;
  // The snuggest box, from the hull's sides; square to the nearest wall if that's about as snug.
  const hull = hullOf(cells);
  let best = boxAt(hull, 0);
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length];
    const box = boxAt(hull, Math.atan2(b.y - a.y, b.x - a.x));
    if (box.w * box.d < best.w * best.d) best = box;
  });
  const wall = nearestWall(outline, { x: best.x, y: best.z });
  const square = boxAt(hull, wall);
  if (square.w * square.d <= best.w * best.d * SQUARE_SLACK) best = square;
  // Its width runs along the wall it's nearest.
  const along = Math.abs(Math.cos(best.angle - wall)) >= Math.abs(Math.sin(best.angle - wall));
  if (!along) best = { ...best, w: best.d, d: best.w, angle: best.angle + Math.PI / 2 };
  // Nearly its highest: a stray point above it doesn't count.
  const ys: number[] = [];
  for (let i = 0; i + 2 < points.length; i += 3) {
    const y = points[i + 1];
    const k = y >= LOW && y <= top ? cellOf(points[i], points[i + 2]) : -1;
    if (k >= 0 && taken[k]) ys.push(y);
  }
  ys.sort((a, b) => a - b);
  const h = haze ? hazyTop(ys, cells.length, haze.air, top) : Math.max(0.2, ys[Math.floor((ys.length - 1) * 0.97)] ?? 0);
  // The cells' middles, out to their edges.
  return { x: best.x, z: best.z, angle: best.angle, w: best.w + CELL, d: best.d + CELL, h };
}
