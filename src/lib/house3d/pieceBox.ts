// Where a piece of furniture is in its room's scan (its box), and where it
// stands now (its pose). A scan's boxes are in its own metres, so they go
// with the scan when it's lined up again; on the plan they're in plan units.

import type { Point } from "../api";
import { METRE } from "./set";
import type { Level3D, PieceBox3D } from "./types";

/** Where a piece stands: its middle on the plan, and the way its width runs (radians). */
export interface Pose {
  x: number;
  y: number;
  angle: number;
}

/** A piece's size in metres: along the way its width runs, front to back, and tall. */
export interface Size {
  w: number;
  d: number;
  h: number;
}

/** A piece where its room's scan has it, on the plan: a pose, a size, and the room whose scan it's in. */
export interface Home extends Pose, Size {
  room: string;
  /** In the room's look (a splat) rather than its shape. */
  splat: boolean;
}

/** A box in a scan's own metres: its middle, the way its width runs, its size. */
export interface LocalBox extends Size {
  x: number;
  z: number;
  angle: number;
}

/** Where a room's scan stands on the plan: its middle, and how far it's turned. */
export interface Placed {
  at: Point;
  turn: number;
}

/** A spot in a scan's own metres, on the plan. */
export function toPlan(x: number, z: number, scan: Placed): Point {
  const [c, s] = [Math.cos(scan.turn), Math.sin(scan.turn)];
  return { x: scan.at.x + (x * c - z * s) * METRE, y: scan.at.y + (x * s + z * c) * METRE };
}

/** A spot on the plan, in a scan's own metres. */
export function toScan(p: Point, scan: Placed): { x: number; z: number } {
  const [c, s] = [Math.cos(scan.turn), Math.sin(scan.turn)];
  const dx = (p.x - scan.at.x) / METRE;
  const dz = (p.y - scan.at.y) / METRE;
  return { x: dx * c + dz * s, z: -dx * s + dz * c };
}

/** A scan's box on the plan. */
export function boxOnPlan(b: LocalBox, scan: Placed): Pose & Size {
  const at = toPlan(b.x, b.z, scan);
  return { x: at.x, y: at.y, angle: b.angle + scan.turn, w: b.w, d: b.d, h: b.h };
}

/** A box on the plan, in a scan's own metres. */
export function boxInScan(b: Pose & Size, scan: Placed): LocalBox {
  const at = toScan(b, scan);
  return { x: at.x, z: at.z, angle: b.angle - scan.turn, w: b.w, d: b.d, h: b.h };
}

/** Where its room's scan has a piece, on the plan: by its shape's box, or its look's. */
export function homeOf(pin: string, data: Level3D): Home | null {
  const boxes = (data.pieceBoxes ?? []).filter((b) => b.pin === pin);
  for (const splat of [false, true]) {
    const b = boxes.find((q) => q.splat === splat);
    const scan = b && data.roomModels?.find((r) => r.room === b.room && !!r.splat === splat);
    if (b && scan) return { ...boxOnPlan(b, scan), room: b.room, splat };
  }
  return null;
}

/**
 * Where the house has a piece its room's scan has: where it was moved to by
 * hand (it has a turn), else where the scan has it. Its pin is only near
 * that: it's kept inside the room as it's drawn.
 */
export function placedAt(home: Pose, pin: { x: number; y: number; turn?: number }): Pose {
  return pin.turn != null ? { x: pin.x, y: pin.y, angle: pin.turn } : { x: home.x, y: home.y, angle: home.angle };
}

/** A box kept for a piece, from where it's found on the plan, in the scan it was found in. */
export function boxFor(pin: string, home: Home, scan: Placed): PieceBox3D {
  return { pin, room: home.room, splat: home.splat, ...boxInScan(home, scan) };
}

/** A box's corners on the plan, standing at a pose; `w` and `d` in metres. */
export function cornersAt(size: { w: number; d: number }, pose: Pose): Point[] {
  const hw = (size.w * METRE) / 2;
  const hd = (size.d * METRE) / 2;
  const [c, s] = [Math.cos(pose.angle), Math.sin(pose.angle)];
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([u, v]) => ({ x: pose.x + u * c - v * s, y: pose.y + u * s + v * c }));
}

/** Two poses are the same, give or take what a pin rounds to. */
export function samePose(a: Pose, b: Pose): boolean {
  const turn = Math.abs(Math.atan2(Math.sin(a.angle - b.angle), Math.cos(a.angle - b.angle)));
  return Math.hypot(a.x - b.x, a.y - b.y) < 0.75 && turn < 0.005;
}
