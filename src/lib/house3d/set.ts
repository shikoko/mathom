// The sums behind a room opened up as a set: which side the audience sits
// on, and how each piece of furniture stands in it. No drawing here, so it
// can be tested without a graphics card.

import type { Point } from "../api";
import { inside, outwardNormals } from "../shape";

/** One straight wall of a room: where it runs, which way is out, and whether another room is behind it. */
export interface SetWall {
  a: Point;
  b: Point;
  normal: Point;
  interior: boolean;
}

/** A side of a room to watch it from: the camera's turn (degrees) and the wall taken away. */
export interface SetSide {
  spin: number;
  wall: number;
}

/** An angle in degrees, brought into [-180, 180). */
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The turn that puts the camera outside a wall, looking straight at it. */
export const spinFacing = (normal: Point) => (Math.atan2(normal.x, normal.y) * 180) / Math.PI;

/**
 * The sides a room can be watched from, best first for a camera turned
 * `from` degrees: the nearest way round, but with a long wall at the back, like
 * a real set. Small jogs in a shaped room don't make a side. Spins come back
 * near `from`, so turning to one goes the short way round.
 */
export function setSides(walls: SetWall[], from: number): SetSide[] {
  const lengths = walls.map((w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y));
  const longest = Math.max(0, ...lengths);
  const sides = walls.flatMap((w, wall) => {
    if (lengths[wall] < longest * 0.4) return [];
    const spin = from + wrap(spinFacing(w.normal) - from);
    // Penalty, in degrees of turning, for a short back wall.
    const short = 40 * (1 - lengths[wall] / longest);
    return [{ spin, wall, score: Math.abs(spin - from) + short }];
  });
  return sides.sort((p, q) => p.score - q.score).map(({ spin, wall }) => ({ spin, wall }));
}

/** A room's walls, from its corners; `inside` says whether a point is in another room on its floor. */
export function wallsOf(corners: Point[], inside: (p: Point) => boolean): SetWall[] {
  const normals = outwardNormals(corners);
  return corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const n = normals[i];
    const behind = { x: (a.x + b.x) / 2 + n.x * 8, y: (a.y + b.y) / 2 + n.y * 8 };
    return { a, b, normal: n, interior: inside(behind) };
  });
}

/** Whether a wall faces a camera turned `spin` degrees: those are the ones taken away. */
export function facing(normal: Point, spin: number): boolean {
  const s = (spin * Math.PI) / 180;
  return normal.x * Math.sin(s) + normal.y * Math.cos(s) > 0.3;
}

/** Plan units in a metre: a set's wall (104) is 2.5 m, about a room's height. */
export const METRE = 104 / 2.5;

// Furniture as set pieces. All the plan knows is a name and a spot, so the
// shape is a guess from the name: width along the wall, depth, height (plan
// units; a wall is 104). A model gives the real size.
const PIECES: [RegExp, [number, number, number]][] = [
  [/wardrobe|closet|pantry|cupboard|fridge/, [38, 22, 86]],
  [/bookcase|bookshelf/, [42, 14, 80]],
  [/mirror/, [26, 8, 30]],
  [/shelf|rack/, [46, 12, 66]],
  [/counter|worktop/, [74, 22, 36]],
  [/bedside|nightstand/, [18, 16, 22]],
  [/desk|table/, [54, 28, 30]],
  [/chest|dresser|drawers/, [40, 20, 36]],
  [/\btv\b|television|cabinet|sideboard/, [58, 18, 24]],
  [/armchair/, [30, 28, 26]],
  [/sofa|couch/, [72, 30, 26]],
  [/\bbed\b/, [60, 80, 20]],
  [/box|bin|bag|basket/, [26, 18, 16]],
];

/** How big a piece of furniture is: [width, depth, height]. */
export function pieceSize(name = ""): [number, number, number] {
  const n = name.toLowerCase();
  return PIECES.find(([re]) => re.test(n))?.[1] ?? [20, 20, 24];
}

/** A block of a piece: [along the wall, toward the wall, width, depth, from the floor, height]. */
export type Part = [number, number, number, number, number, number];

/** A piece of furniture as a few blocks: a shelf gets boards, a desk legs, a bed a headboard. */
export function pieceParts(name = ""): Part[] {
  const n = name.toLowerCase();
  const [w, d, h] = pieceSize(name);
  if (/bookcase|bookshelf|shelf|rack/.test(n)) {
    const parts: Part[] = [
      [0, d / 2 - 1, w, 2, 0, h],
      [-(w / 2 - 1.5), 0, 3, d, 0, h],
      [w / 2 - 1.5, 0, 3, d, 0, h],
    ];
    const boards = Math.max(3, Math.round(h / 20));
    for (let k = 0; k <= boards; k++) parts.push([0, 0, w, d, Math.min(h - 2.5, (k * h) / boards), 2.5]);
    return parts;
  }
  if (/desk/.test(n))
    return [
      [0, 0, w, d, h - 3, 3],
      [-(w / 2 - 2), 0, 4, d, 0, h - 3],
      [w / 2 - 6, 0, 12, d, 0, h - 3],
    ];
  if (/table/.test(n))
    return [
      [0, 0, w, d, h - 3, 3],
      ...[-1, 1].flatMap((sa) => [-1, 1].map((sb): Part => [sa * (w / 2 - 3), sb * (d / 2 - 3), 3, 3, 0, h - 3])),
    ];
  if (/sofa|couch|armchair/.test(n))
    return [
      [0, -d * 0.1, w, d * 0.8, 0, h * 0.5],
      [0, d / 2 - d * 0.15, w, d * 0.3, 0, h],
      [-(w / 2 - 3), 0, 6, d, 0, h * 0.72],
      [w / 2 - 3, 0, 6, d, 0, h * 0.72],
    ];
  if (/\bbed\b/.test(n))
    return [
      [0, 0, w, d, 0, h],
      [0, d / 2 - 2, w, 4, 0, h * 2.4],
    ];
  if (/\btv\b|television/.test(n))
    return [
      [0, 0, w, d, 0, h],
      [0, d / 2 - 4, w * 0.78, 2.5, h + 2, 30],
      [0, d / 2 - 4, 8, 6, h, 2],
    ];
  if (/counter|worktop/.test(n))
    return [
      [0, 1, w, d - 2, 0, h - 3],
      [0, 0, w, d, h - 3, 3],
    ];
  return [[0, 0, w, d, 0, h]];
}

/** How tall a piece stands, for its callout. */
export const pieceHeight = (name = "") => Math.max(...pieceParts(name).map((p) => p[4] + p[5]));

/** Where a piece stands: its middle, the way its width runs (radians), and which way is its back. */
export interface Placement {
  x: number;
  y: number;
  angle: number;
  /** +1 when its back is on the left of `angle`'s direction turned a quarter, -1 on the right. */
  back: 1 | -1;
}

/**
 * Stands a piece at its spot with its back to the nearest wall of its room,
 * pulled out from that wall far enough not to stand in it (`clear` is the
 * wall's own depth, from the room's edge).
 */
export function placePiece(spot: Point, corners: Point[], depth: number, clear: number): Placement {
  const normals = outwardNormals(corners);
  let best = { dist: Infinity, angle: 0, n: { x: 0, y: 1 } };
  corners.forEach((a, j) => {
    const b = corners[(j + 1) % corners.length];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((spot.x - a.x) * (b.x - a.x) + (spot.y - a.y) * (b.y - a.y)) / len2));
    const dist = Math.hypot(a.x + (b.x - a.x) * t - spot.x, a.y + (b.y - a.y) * t - spot.y);
    if (dist < best.dist) best = { dist, angle: Math.atan2(b.y - a.y, b.x - a.x), n: normals[j] };
  });
  const push = Math.max(0, clear + depth / 2 + 1 - best.dist);
  const back = -Math.sin(best.angle) * best.n.x + Math.cos(best.angle) * best.n.y > 0 ? 1 : -1;
  return { x: spot.x - best.n.x * push, y: spot.y - best.n.y * push, angle: best.angle, back };
}

// Callouts in a set. Seen from low down, spots far apart on the floor can
// still meet on screen, so where things are is weighed as the audience sees
// them: across the stage in full, front to back squashed, height in full.

/** A spot already pointed at: where on the plan, and how high. */
export interface Taken {
  x: number;
  y: number;
  h: number;
}

/** Roughly where a spot lands on screen, for a camera turned `spin` and looking down `elevation` degrees. */
export function onStage(p: Taken, spin: number, elevation: number): Point {
  const s = (spin * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  const across = p.x * Math.cos(s) - p.y * Math.sin(s);
  const toward = p.x * Math.sin(s) + p.y * Math.cos(s);
  return { x: across, y: toward * Math.sin(e) - p.h * Math.cos(e) };
}

/**
 * The wall at the back of the set, for the room's own callout: the longest
 * of those facing the audience. -1 if none does.
 */
export function backWall(walls: SetWall[], spin: number): number {
  const s = (spin * Math.PI) / 180;
  let best = -1;
  let longest = 0;
  walls.forEach((w, i) => {
    if (w.normal.x * Math.sin(s) + w.normal.y * Math.cos(s) > -0.5) return;
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (len > longest) [best, longest] = [i, len];
  });
  return best;
}

/**
 * Where a zone's callout starts: on its floor, as far on screen as it can
 * get from the spots already taken (its furniture, the room's own callout,
 * other zones), and at its middle when nothing is near.
 */
export function spreadPoint(area: Point[], middle: Point, taken: Taken[], spin: number, elevation: number): Point {
  const xs = area.map((p) => p.x);
  const ys = area.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(4, Math.max(x1 - x0, y1 - y0) / 14);
  const room = 6;
  const seen = taken.map((t) => onStage(t, spin, elevation));
  const score = (p: Point) => {
    const at = onStage({ ...p, h: 0 }, spin, elevation);
    const near = Math.min(70, ...seen.map((q) => Math.hypot(q.x - at.x, q.y - at.y)));
    return near - 0.3 * Math.hypot(p.x - middle.x, p.y - middle.y);
  };
  let best = middle;
  let bestScore = score(middle);
  for (let x = x0 + room; x <= x1 - room; x += step)
    for (let y = y0 + room; y <= y1 - room; y += step) {
      const p = { x, y };
      if (!insideArea(area, p, room)) continue;
      const s = score(p);
      if (s > bestScore) [best, bestScore] = [p, s];
    }
  return best;
}

/** Whether a point is inside an outline, at least `margin` from its edges. */
function insideArea(pts: Point[], p: Point, margin: number): boolean {
  if (!inside(pts, p)) return false;
  return pts.every((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
    return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y) >= margin;
  });
}

/**
 * A spot for a new piece of furniture in a room: inside it, as far as it can
 * be from the pieces already there and, after that, from its walls.
 */
export function newPieceSpot(corners: Point[], taken: Point[]): Point {
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(4, Math.max(x1 - x0, y1 - y0) / 20);
  const wallGap = (p: Point) =>
    Math.min(
      ...corners.map((a, i) => {
        const b = corners[(i + 1) % corners.length];
        const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
        return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
      }),
    );
  let best: Point = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  let bestScore = -Infinity;
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      const p = { x, y };
      if (!inside(corners, p)) continue;
      const wall = wallGap(p);
      if (wall < 12) continue;
      const near = Math.min(120, ...taken.map((q) => Math.hypot(q.x - x, q.y - y)));
      const score = near + Math.min(wall, 40) * 0.25;
      if (score > bestScore) [best, bestScore] = [p, score];
    }
  return best;
}
