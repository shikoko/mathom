// Standing inside a room that has a splat scan: where to stand, and which
// way to look. A scan carries no record of where the phone went, so the eye
// goes where the phone most likely did: on the open floor, clear of the
// walls and the furniture, near the middle. Sizes are in metres, in the
// scan's own frame (round its middle, its floor at 0).

import type { Point } from "../api";

/** Eye height over the floor, in metres. */
export const EYE = 1.5;

/** A piece of furniture on the floor: its middle and how far it reaches. */
export interface Footprint {
  x: number;
  y: number;
  r: number;
}

function inside(pts: Point[], p: Point): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function toWalls(pts: Point[], p: Point): number {
  let best = Infinity;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
    best = Math.min(best, Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)));
  });
  return best;
}

/** The middle of the box round these walls. */
export function middleOf(walls: Point[]): Point {
  const xs = walls.map((p) => p.x);
  const ys = walls.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/** Half a scan's size across and front to back, from its walls round its middle. */
export function halfOf(walls: Point[]): [number, number] {
  const half = (v: number[]) => (Math.max(...v, 0) - Math.min(...v, 0)) / 2;
  return [half(walls.map((p) => p.x)), half(walls.map((p) => p.y))];
}

/** Where to look on going in from `spot`: across to the room's middle, or null when standing at it already. */
export function intoRoom(walls: Point[], spot: Point): Point | null {
  if (walls.length < 3) return null;
  const middle = middleOf(walls);
  return Math.hypot(middle.x - spot.x, middle.y - spot.y) < 0.5 ? null : middle;
}

/** Where to stand in a room with these walls and pieces: the open floor furthest from both, leaning to the middle. */
export function eyeSpot(walls: Point[], pieces: Footprint[]): Point {
  if (walls.length < 3) return { x: 0, y: 0 };
  const xs = walls.map((p) => p.x);
  const ys = walls.map((p) => p.y);
  const middle = middleOf(walls);
  const clear = (p: Point) => Math.min(toWalls(walls, p), ...pieces.map((f) => Math.hypot(p.x - f.x, p.y - f.y) - f.r));
  // Clear enough to stand is all that's needed; past a metre, nearer the middle is better.
  const score = (p: Point) => Math.min(1, clear(p)) - 0.25 * Math.hypot(p.x - middle.x, p.y - middle.y);
  let best = middle;
  let bestScore = inside(walls, middle) ? score(middle) : -Infinity;
  const step = Math.max(0.1, (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) / 60);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) {
      const p = { x, y };
      if (!inside(walls, p)) continue;
      const s = score(p);
      if (s > bestScore) [best, bestScore] = [p, s];
    }
  return best;
}

/** The turn (degrees, as `lookDir` takes it) that faces from `from` to `to`, on the floor in the world. */
export function yawTo(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return (Math.atan2(to.x - from.x, -(to.z - from.z)) * 180) / Math.PI;
}

/** Which way the eye looks, turned `yaw` and tipped `pitch` (degrees): x, y, z in the world. */
export function lookDir(yaw: number, pitch: number): [number, number, number] {
  const [y, p] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
  return [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
}

/** The nearest way round to a turn: `to` moved by whole turns to within half a turn of `from`. */
export function nearestTurn(from: number, to: number): number {
  return from + ((((to - from + 180) % 360) + 360) % 360) - 180;
}
