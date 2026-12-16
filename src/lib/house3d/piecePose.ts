// Where a piece of furniture can go as it's moved and turned by hand:
// inside its room, clear of the other pieces, its back flat to a wall when
// it comes close and nearly square to it; and how far its sides are from
// what's round them.

import type { Point } from "../api";
import { inside, outwardNormals } from "../shape";
import { cornersAt, type Pose } from "./pieceBox";
import { METRE } from "./set";

/** Nearer a wall than this (plan units, about 22 cm), a piece goes flat to it. */
const SNAP = 9;
/** How far a piece stands off a wall's line: the gap the set's walls leave. */
const OFF_WALL = 3;
/** Within this of square to a wall (radians, 5°), a piece turns square. */
const SQUARE = (5 * Math.PI) / 180;
/** Pieces keep this far apart (plan units). */
const APART = 0.5;
/** Turning by hand catches every 15°, within about 4° of one. */
const CATCH = Math.PI / 12;
const CATCH_NEAR = 0.07;

/** Two convex outlines overlap, coming closer than `margin`. */
export function overlap(a: Point[], b: Point[], margin = 0): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n = { x: q.y - p.y, y: p.x - q.x };
      const len = Math.hypot(n.x, n.y) || 1;
      const proj = (pts: Point[]) => pts.map((r) => (r.x * n.x + r.y * n.y) / len);
      const [pa, pb] = [proj(a), proj(b)];
      if (Math.max(...pa) + margin <= Math.min(...pb) || Math.max(...pb) + margin <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** How far along a ray from `from` going `dir` it first meets a segment; Infinity if it doesn't. */
export function rayHit(from: Point, dir: Point, a: Point, b: Point): number {
  const e = { x: b.x - a.x, y: b.y - a.y };
  const den = dir.x * e.y - dir.y * e.x;
  if (Math.abs(den) < 1e-9) return Infinity;
  const t = ((a.x - from.x) * e.y - (a.y - from.y) * e.x) / den;
  const u = ((a.x - from.x) * dir.y - (a.y - from.y) * dir.x) / den;
  return t > 0 && u >= 0 && u <= 1 ? t : Infinity;
}

/** A room's walls, each with its normal pointing into the room. */
function wallsOf(corners: Point[]): { a: Point; b: Point; len: number; n: Point }[] {
  const out = outwardNormals(corners);
  return corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length];
    return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y) || 1, n: { x: -out[i].x, y: -out[i].y } };
  });
}

/** How far a box's nearest corner is in from a wall (negative past it), and whether the box is beside the wall at all. */
function offWall(box: Point[], w: ReturnType<typeof wallsOf>[number]): { dist: number; beside: boolean } {
  const dist = Math.min(...box.map((c) => (c.x - w.a.x) * w.n.x + (c.y - w.a.y) * w.n.y));
  const along = box.map((c) => ((c.x - w.a.x) * (w.b.x - w.a.x) + (c.y - w.a.y) * (w.b.y - w.a.y)) / w.len);
  return { dist, beside: Math.max(...along) >= 0 && Math.min(...along) <= w.len };
}

/** What a piece being moved sees of its room: its corners, and the other pieces' outlines where they stand now. */
export interface Room {
  corners: Point[];
  others: Point[][];
}

/**
 * Where a piece `size` metres across can go near `want`, moving from `now`:
 * square to a wall when nearly so, flat to one when close, inside its room
 * and clear of the others. Where `want` can't be had, it slides along, then
 * steps in from the walls; failing that it stays at `now`.
 */
export function tryPose(size: { w: number; d: number }, want: Pose, now: Pose, room: Room): Pose {
  const walls = wallsOf(room.corners);
  let pose = { ...want };
  for (const w of walls) {
    const wall = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x);
    const off = (((pose.angle - wall) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    if (Math.min(off, Math.PI / 2 - off) < SQUARE) pose.angle -= off < Math.PI / 4 ? off : off - Math.PI / 2;
  }
  for (const w of walls) {
    const { dist, beside } = offWall(cornersAt(size, pose), w);
    if (beside && dist > -2 && dist < SNAP) pose = { ...pose, x: pose.x + w.n.x * (OFF_WALL - dist), y: pose.y + w.n.y * (OFF_WALL - dist) };
  }
  const fits = (q: Pose) => {
    const c = cornersAt(size, q);
    return c.every((pt) => inside(room.corners, pt)) && !room.others.some((o) => overlap(c, o, APART));
  };
  if (fits(pose)) return pose;
  const tries = [{ ...pose, y: now.y }, { ...pose, x: now.x }, { ...now, angle: pose.angle }];
  // Turned against a wall, it steps out from it.
  if (pose.angle !== now.angle) tries.push(stepIn(size, { ...now, angle: pose.angle }, walls));
  return tries.find(fits) ?? now;
}

/** `pose` moved in from every wall that a box at it runs past or nearly touches. */
function stepIn(size: { w: number; d: number }, pose: Pose, walls: ReturnType<typeof wallsOf>): Pose {
  let q = { ...pose };
  for (const w of walls) {
    const { dist, beside } = offWall(cornersAt(size, q), w);
    if (beside && dist < OFF_WALL) q = { ...q, x: q.x + w.n.x * (OFF_WALL - dist), y: q.y + w.n.y * (OFF_WALL - dist) };
  }
  return q;
}

/** An angle turned by hand, caught at every 15° when it comes near one. */
export function caught(angle: number): number {
  const near = Math.round(angle / CATCH) * CATCH;
  return Math.abs(near - angle) < CATCH_NEAR ? near : angle;
}

/** A distance from a piece's side to what's next to it: from, to (on the plan), and how far in metres. */
export interface Gap {
  from: Point;
  to: Point;
  metres: number;
}

/** Gaps shown are from 1.5 cm to this far (metres). */
const SHOWN_GAP = 2.4;

/** How far each of a piece's sides is from the wall or piece it faces. */
export function gapsOf(size: { w: number; d: number }, pose: Pose, room: Room): Gap[] {
  const segs: [Point, Point][] = room.corners.map((a, i) => [a, room.corners[(i + 1) % room.corners.length]]);
  for (const o of room.others) o.forEach((a, i) => segs.push([a, o[(i + 1) % o.length]]));
  const [c, s] = [Math.cos(pose.angle), Math.sin(pose.angle)];
  const sides = [
    { u: 1, v: 0, half: (size.w * METRE) / 2 },
    { u: -1, v: 0, half: (size.w * METRE) / 2 },
    { u: 0, v: 1, half: (size.d * METRE) / 2 },
    { u: 0, v: -1, half: (size.d * METRE) / 2 },
  ];
  return sides.flatMap((side) => {
    const dir = { x: side.u * c - side.v * s, y: side.u * s + side.v * c };
    const from = { x: pose.x + dir.x * side.half, y: pose.y + dir.y * side.half };
    const best = Math.min(...segs.map(([a, b]) => rayHit(from, dir, a, b)));
    if (!Number.isFinite(best) || best > SHOWN_GAP * METRE || best < 0.6) return [];
    return [{ from, to: { x: from.x + dir.x * best, y: from.y + dir.y * best }, metres: best / METRE }];
  });
}

/** A gap as it's written: centimetres under a metre, else metres. */
export function gapText(metres: number): string {
  const cm = Math.round(metres * 100);
  return cm >= 100 ? `${(cm / 100).toFixed(2)} m` : `${cm} cm`;
}

/**
 * How far to turn a model that faces the way a piece's front does (its own
 * +Z) so its back is to the wall nearest the piece: 0 or half a turn. A
 * piece stood at `angle` has its back toward (-sin, cos) on the plan.
 */
export function backToWall(pose: Pose, corners: Point[]): number {
  let near: Point | null = null;
  let best = Infinity;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((pose.x - a.x) * dx + (pose.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(q.x - pose.x, q.y - pose.y);
    if (d < best) [best, near] = [d, q];
  });
  if (!near) return 0;
  const to = near as Point;
  const back = (to.x - pose.x) * -Math.sin(pose.angle) + (to.y - pose.y) * Math.cos(pose.angle);
  return back >= 0 ? 0 : Math.PI;
}
