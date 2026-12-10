// Room outlines: polygons of corners on the plan, for rooms that aren't
// rectangles. Corners go in order around the room, either way round. A
// room without an outline is its rectangle, and every function here takes
// that rectangle's four corners just the same.

import type { Point, Rect } from "./api";

const EPS = 1e-9;

/** The box around some corners. */
export function boxAround(pts: Point[]): Rect {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** A rectangle's corners, clockwise on screen from the top left. */
export function rectCorners(r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
}

/** Twice the signed area: positive when the corners go clockwise on screen. */
function twiceArea(pts: Point[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

export function polygonArea(pts: Point[]): number {
  return Math.abs(twiceArea(pts)) / 2;
}

const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const same = (a: Point, b: Point, tol = 1e-6) => Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol;

/** The corners without repeats, and without corners in the middle of a straight wall. */
export function tidy(pts: Point[]): Point[] {
  let out = pts.filter((p, i) => !same(p, pts[(i + 1) % pts.length]));
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      if (Math.abs(cross(a, b, c)) / len < 1e-6) {
        out = out.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * The corners without repeats, and without the tip of a wall that doubles
 * straight back on itself: what's left when a drag folds a notch flat. A
 * corner partway along a straight wall stays, to be dragged out later.
 */
export function withoutFolds(pts: Point[]): Point[] {
  let out = pts;
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      const len = Math.hypot(c.x - a.x, c.y - a.y);
      const back = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0;
      if (same(a, b) || (Math.abs(cross(a, b, c)) / (len || 1) < 1e-6 && back)) {
        out = out.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/** Whether the corners make a plain rectangle, square to the plan. */
export function isBox(pts: Point[]): boolean {
  const t = tidy(pts);
  if (t.length !== 4) return false;
  return t.every((p, i) => {
    const q = t[(i + 1) % 4];
    return Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6;
  });
}

/** Whether two walls touch or cross anywhere. */
function wallsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) {
    return true;
  }
  const on = (p: Point, q: Point, r: Point) =>
    r.x >= Math.min(p.x, q.x) - EPS && r.x <= Math.max(p.x, q.x) + EPS && r.y >= Math.min(p.y, q.y) - EPS && r.y <= Math.max(p.y, q.y) + EPS;
  return (
    (Math.abs(d1) <= EPS && on(c, d, a)) ||
    (Math.abs(d2) <= EPS && on(c, d, b)) ||
    (Math.abs(d3) <= EPS && on(a, b, c)) ||
    (Math.abs(d4) <= EPS && on(a, b, d))
  );
}

/** Whether the walls go round without crossing each other, with at least three corners. */
export function isSimple(pts: Point[]): boolean {
  const n = pts.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) if (same(pts[i], pts[(i + 1) % n], EPS)) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (wallsMeet(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return false;
    }
  }
  return polygonArea(pts) > EPS;
}

/** Whether a point is inside the outline. Points right on a wall may go either way. */
export function inside(pts: Point[], p: Point): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** Each wall's unit normal, pointing out of the room. */
export function outwardNormals(pts: Point[]): Point[] {
  const sign = twiceArea(pts) > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: (dy / len) * sign, y: (-dx / len) * sign };
  });
}

/** The outline moved `d` in from every wall (out, when `d` is negative), mitred at the corners. */
export function insetPolygon(pts: Point[], d: number): Point[] {
  const n = outwardNormals(pts);
  return pts.map((p, i) => {
    const a = n[(i - 1 + pts.length) % pts.length];
    const b = n[i];
    // Very sharp corners would shoot far out; cap the mitre.
    const k = -d / Math.max(1 + a.x * b.x + a.y * b.y, 0.25);
    return { x: p.x + (a.x + b.x) * k, y: p.y + (a.y + b.y) * k };
  });
}

export function translate(pts: Point[], dx: number, dy: number): Point[] {
  return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** Where two lines meet, each through a point along a direction; null when they're parallel. */
function meet(p: Point, d: Point, q: Point, e: Point): Point | null {
  const det = d.x * e.y - d.y * e.x;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / det;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
}

/**
 * Wall `i` (from corner i to the next) moved `by` out of the room (into it,
 * when negative), keeping its angle. The walls either side stretch or
 * shrink to meet it, so on a rectangle this is the usual resize from an edge.
 * Where the wall carries straight on past a corner, it steps out there
 * instead, with a square corner: how a room gets a notch or an L.
 */
export function moveWall(pts: Point[], i: number, by: number): Point[] {
  return moveWallAt(pts, i, by).corners;
}

/** moveWall, and where the moved wall starts among the corners it gives. */
export function moveWallAt(pts: Point[], i: number, by: number): { corners: Point[]; wall: number } {
  const n = pts.length;
  if (Math.abs(by) < 1e-9) return { corners: pts, wall: i };
  const out = outwardNormals(pts)[i];
  const a = pts[i];
  const b = pts[(i + 1) % n];
  const prev = pts[(i - 1 + n) % n];
  const next = pts[(i + 2) % n];
  const along = { x: b.x - a.x, y: b.y - a.y };
  const from = { x: a.x + out.x * by, y: a.y + out.y * by };
  const atA = meet(from, along, prev, { x: a.x - prev.x, y: a.y - prev.y });
  const atB = meet(from, along, next, { x: b.x - next.x, y: b.y - next.y });
  const na = atA ?? from;
  const nb = atB ?? { x: b.x + out.x * by, y: b.y + out.y * by };
  const corners: Point[] = [];
  let wall = i;
  pts.forEach((p, j) => {
    if (j === (i + 1) % n && !atB) corners.push(nb);
    if (j === i) {
      // A wall carrying straight on keeps its corner and steps out from it.
      if (!atA) corners.push(p);
      wall = corners.length;
      corners.push(na);
    } else if (j === (i + 1) % n) {
      corners.push(atB ? nb : p);
    } else {
      corners.push(p);
    }
  });
  return { corners, wall };
}

/** Corner `i` moved to `to`, on its own. */
export function moveCorner(pts: Point[], i: number, to: Point): Point[] {
  return pts.map((p, j) => (j === i ? to : p));
}

/**
 * Corner `i` moved by (dx, dy) with the two walls that meet there, each
 * keeping its angle, so square corners stay square: on a rectangle, the
 * usual resize from a corner.
 */
export function moveCornerSquare(pts: Point[], i: number, dx: number, dy: number): Point[] {
  const n = pts.length;
  const normals = outwardNormals(pts);
  const before = (i - 1 + n) % n;
  const a = normals[before];
  const b = normals[i];
  // A corner partway along a straight wall has no square to keep.
  if (Math.abs(a.x * b.y - a.y * b.x) < 1e-9) return moveCorner(pts, i, { x: pts[i].x + dx, y: pts[i].y + dy });
  const first = moveWallAt(pts, before, a.x * dx + a.y * dy);
  return moveWall(first.corners, (first.wall + 1) % first.corners.length, b.x * dx + b.y * dy);
}

/** A new corner on wall `i`, at `at`. */
export function addCorner(pts: Point[], i: number, at: Point): Point[] {
  return [...pts.slice(0, i + 1), at, ...pts.slice(i + 1)];
}

/** Corner `i` taken out, its two walls joined into one. Rooms keep at least three corners. */
export function removeCorner(pts: Point[], i: number): Point[] {
  if (pts.length <= 3) return pts;
  return pts.filter((_, j) => j !== i);
}

/** The point on a wall closest to `p`, and how far `p` is from it. */
export function nearestOnWall(p: Point, a: Point, b: Point): { at: Point; t: number; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0), 1);
  const at = { x: a.x + dx * t, y: a.y + dy * t };
  return { at, t, distance: Math.hypot(p.x - at.x, p.y - at.y) };
}

/** The wall nearest to `p`: its index, the closest point on it, and how far away it is. */
export function nearestWall(pts: Point[], p: Point): { index: number; at: Point; t: number; distance: number } {
  let best = { index: 0, at: pts[0], t: 0, distance: Infinity };
  pts.forEach((a, i) => {
    const hit = nearestOnWall(p, a, pts[(i + 1) % pts.length]);
    if (hit.distance < best.distance) best = { index: i, ...hit };
  });
  return best;
}

/** How far a point is from the nearest wall. */
export function distanceToWalls(pts: Point[], p: Point): number {
  return nearestWall(pts, p).distance;
}

/** A point kept inside the outline, `margin` away from its walls where there's room. */
export function clampInside(pts: Point[], p: Point, margin = 8): Point {
  const inner = insetPolygon(pts, margin);
  const room = isSimple(inner) && twiceArea(inner) * twiceArea(pts) > 0 ? inner : pts;
  if (inside(room, p)) return p;
  return nearestWall(room, p).at;
}

/**
 * A good spot for a room's name: the point inside it furthest from every
 * wall, found on a grid that gets finer around the best guess.
 */
export function middleOf(pts: Point[]): Point {
  const box = boxAround(pts);
  let best = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  let score = inside(pts, best) ? distanceToWalls(pts, best) : -1;
  let span = { w: box.w, h: box.h };
  let centre = best;
  for (let round = 0; round < 4; round++) {
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        const p = { x: centre.x - span.w / 2 + (span.w * i) / steps, y: centre.y - span.h / 2 + (span.h * j) / steps };
        if (!inside(pts, p)) continue;
        const s = distanceToWalls(pts, p);
        if (s > score + 1e-6) {
          score = s;
          best = p;
        }
      }
    }
    centre = best;
    span = { w: span.w / 4, h: span.h / 4 };
  }
  return best;
}

// Overlap: two rooms overlap when their floors share some area. Rooms that
// only share a wall or a corner don't. Outlines are cut into triangles and
// each pair of triangles is clipped against each other.

/** The outline cut into triangles. */
export function triangulate(pts: Point[]): Point[][] {
  const poly = tidy(pts);
  const ccw = twiceArea(poly) > 0;
  const idx = poly.map((_, i) => i);
  const tris: Point[][] = [];
  const convex = (a: Point, b: Point, c: Point) => (ccw ? cross(a, b, c) > EPS : cross(a, b, c) < -EPS);
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k - 1 + idx.length) % idx.length];
      const ib = idx[k];
      const ic = idx[(k + 1) % idx.length];
      const [a, b, c] = [poly[ia], poly[ib], poly[ic]];
      if (!convex(a, b, c)) continue;
      const blocked = idx.some((j) => {
        if (j === ia || j === ib || j === ic) return false;
        const p = poly[j];
        const s1 = cross(a, b, p);
        const s2 = cross(b, c, p);
        const s3 = cross(c, a, p);
        return ccw ? s1 >= -EPS && s2 >= -EPS && s3 >= -EPS : s1 <= EPS && s2 <= EPS && s3 <= EPS;
      });
      if (blocked) continue;
      tris.push([a, b, c]);
      idx.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push(idx.map((i) => poly[i]));
  return tris;
}

/** The part of `subject` inside the convex polygon `clip`. */
function clipConvex(subject: Point[], clip: Point[]): Point[] {
  const sign = twiceArea(clip) > 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const isIn = (p: Point) => cross(a, b, p) * sign >= 0;
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      if (isIn(p)) out.push(p);
      if (isIn(p) !== isIn(q)) {
        const hit = meet(p, { x: q.x - p.x, y: q.y - p.y }, a, { x: b.x - a.x, y: b.y - a.y });
        if (hit) out.push(hit);
      }
    }
  }
  return out;
}

/** How much floor two outlines share; with `enough`, it stops counting once past it. */
export function sharedArea(a: Point[], b: Point[], enough = Infinity): number {
  const ba = boxAround(a);
  const bb = boxAround(b);
  if (ba.x >= bb.x + bb.w || bb.x >= ba.x + ba.w || ba.y >= bb.y + bb.h || bb.y >= ba.y + ba.h) return 0;
  const ta = triangulate(a);
  const tb = triangulate(b);
  let shared = 0;
  for (const s of ta) {
    for (const c of tb) {
      const piece = clipConvex(s, c);
      if (piece.length >= 3) shared += polygonArea(piece);
      if (shared > enough) return shared;
    }
  }
  return shared;
}

/** Whether two outlines cover more than `slack` square units of the same floor. */
export function outlinesOverlap(a: Point[], b: Point[], slack = 1): boolean {
  return sharedArea(a, b, slack) > slack;
}

/** Whether `inner` lies on the floor of `outer`, all but `slack` square units of it. */
export function within(outer: Point[], inner: Point[], slack = 1): boolean {
  return polygonArea(inner) - sharedArea(inner, outer) <= slack;
}

// Shapes to start from: a room's box made into one of a few outlines, with
// its walls on the grid, to then size part by part.

export type ShapeKind = "rect" | "l" | "t" | "u" | "s" | "plus";

/** The shapes on offer, in the order they're shown. */
export const SHAPES: ShapeKind[] = ["rect", "l", "t", "u", "s", "plus"];

/**
 * A room's box as one of the shapes to start from, its inner walls on the
 * grid: an L with its top right cut away, a T, a U open at the top, an S
 * (top half to the right, bottom half to the left) or a plus. Null when
 * the box is too small to fit the shape.
 */
export function shapeIn(kind: ShapeKind, box: Rect, step = 10): Point[] | null {
  const { x, y, w, h } = box;
  const at = (v: number) => Math.round(v / step) * step;
  const x1 = at(x + w / 3);
  const x2 = at(x + (2 * w) / 3);
  const xm = at(x + w / 2);
  const y1 = at(y + h / 3);
  const y2 = at(y + (2 * h) / 3);
  const ym = at(y + h / 2);
  const r = x + w;
  const b = y + h;
  const P = (pts: [number, number][]) => pts.map(([px, py]) => ({ x: px, y: py }));
  let pts: Point[];
  switch (kind) {
    case "rect":
      return rectCorners(box);
    case "l":
      pts = P([[x, y], [xm, y], [xm, ym], [r, ym], [r, b], [x, b]]);
      break;
    case "t":
      pts = P([[x, y], [r, y], [r, ym], [x2, ym], [x2, b], [x1, b], [x1, ym], [x, ym]]);
      break;
    case "u":
      pts = P([[x, y], [x1, y], [x1, ym], [x2, ym], [x2, y], [r, y], [r, b], [x, b]]);
      break;
    case "s":
      pts = P([[x1, y], [r, y], [r, ym], [x2, ym], [x2, b], [x, b], [x, ym], [x1, ym]]);
      break;
    case "plus":
      pts = P([[x1, y], [x2, y], [x2, y1], [r, y1], [r, y2], [x2, y2], [x2, b], [x1, b], [x1, y2], [x, y2], [x, y1], [x1, y1]]);
      break;
  }
  // Every wall at least a step long, or the shape doesn't fit.
  const fits = pts.every((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return Math.hypot(q.x - p.x, q.y - p.y) >= step - EPS;
  });
  return fits ? pts : null;
}

// Painting a floor: a room as the grid squares it covers, squares added or
// taken away, and the outline of what's left.

/** A grid square, by its top-left corner. */
const cellKey = (x: number, y: number) => `${x},${y}`;
const cellAt = (key: string) => key.split(",").map(Number) as [number, number];

/** The grid squares, `size` across, whose middles are inside the corners. */
export function cellsOf(pts: Point[], size = 10): Set<string> {
  const box = boxAround(pts);
  const cells = new Set<string>();
  const x0 = Math.floor(box.x / size) * size;
  const y0 = Math.floor(box.y / size) * size;
  for (let cx = x0; cx < box.x + box.w; cx += size) {
    for (let cy = y0; cy < box.y + box.h; cy += size) {
      if (inside(pts, { x: cx + size / 2, y: cy + size / 2 })) cells.add(cellKey(cx, cy));
    }
  }
  return cells;
}

/** The squares a brush `size` across covers with its top-left corner at (x, y). */
export function brushCells(x: number, y: number, brush = 20, size = 10): string[] {
  const out: string[] = [];
  for (let cx = x; cx < x + brush; cx += size) for (let cy = y; cy < y + brush; cy += size) out.push(cellKey(cx, cy));
  return out;
}

/**
 * The outline of some grid squares, going round the same way as
 * rectCorners: null unless they make one piece with no holes, that never
 * touches itself only at a corner, so it can be a room.
 */
export function outlineOfCells(cells: Set<string>, size = 10): Point[] | null {
  if (cells.size === 0) return null;
  const has = (x: number, y: number) => cells.has(cellKey(x, y));
  const all = [...cells].map(cellAt);
  // One piece: every square reached from the first through its sides.
  const seen = new Set<string>([cellKey(...all[0])]);
  const queue = [all[0]];
  while (queue.length) {
    const [x, y] = queue.pop()!;
    for (const [nx, ny] of [
      [x + size, y],
      [x - size, y],
      [x, y + size],
      [x, y - size],
    ]) {
      const key = cellKey(nx, ny);
      if (cells.has(key) && !seen.has(key)) {
        seen.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  if (seen.size !== cells.size) return null;
  // No two squares meeting only at a corner, with both others empty.
  for (const [x, y] of all) {
    for (const dx of [-size, size]) {
      if (has(x + dx, y + size) && !has(x + dx, y) && !has(x, y + size)) return null;
    }
  }
  // Walls: each side of a square with nothing beyond it, going round
  // clockwise on screen (y grows downwards), keyed by where it starts.
  const next = new Map<string, [number, number]>();
  const edge = (ax: number, ay: number, bx: number, by: number) => next.set(cellKey(ax, ay), [bx, by]);
  for (const [x, y] of all) {
    if (!has(x, y - size)) edge(x, y, x + size, y);
    if (!has(x + size, y)) edge(x + size, y, x + size, y + size);
    if (!has(x, y + size)) edge(x + size, y + size, x, y + size);
    if (!has(x - size, y)) edge(x, y + size, x, y);
  }
  // Follow them round from the top-left corner; one loop must take them all,
  // or the squares have a hole.
  const start = all.reduce((best, c) => (c[1] < best[1] || (c[1] === best[1] && c[0] < best[0]) ? c : best));
  const loop: Point[] = [];
  let at: [number, number] = [start[0], start[1]];
  do {
    loop.push({ x: at[0], y: at[1] });
    const to = next.get(cellKey(...at));
    if (!to || loop.length > next.size) return null;
    at = to;
  } while (at[0] !== start[0] || at[1] !== start[1]);
  if (loop.length !== next.size) return null;
  return tidy(loop);
}

/**
 * The squares without strips one square wide: a square stays only if it's
 * part of a block of four. What a brush two squares wide leaves of a floor
 * it takes from. Squares in `keep` stay whatever.
 */
export function withoutSlivers(cells: Set<string>, size = 10, keep: Set<string> = new Set()): Set<string> {
  const has = (x: number, y: number) => cells.has(cellKey(x, y));
  const out = new Set<string>();
  for (const key of cells) {
    const [x, y] = cellAt(key);
    const inBlock = [
      [0, 0],
      [-size, 0],
      [0, -size],
      [-size, -size],
    ].some(([ox, oy]) => has(x + ox, y + oy) && has(x + ox + size, y + oy) && has(x + ox, y + oy + size) && has(x + ox + size, y + oy + size));
    if (inBlock || keep.has(key)) out.add(key);
  }
  return out;
}

/**
 * The squares split into pieces joined side to side, and the one to keep:
 * the piece holding every square in `must`, or with none, the biggest.
 * Null when the squares in `must` ended up in different pieces.
 */
export function pieceToKeep(cells: Set<string>, size = 10, must: Set<string> = new Set()): Set<string> | null {
  const left = new Set(cells);
  let best: Set<string> | null = null;
  while (left.size > 0) {
    const first = left.values().next().value as string;
    const piece = new Set<string>([first]);
    left.delete(first);
    const queue = [first];
    while (queue.length) {
      const [x, y] = cellAt(queue.pop()!);
      for (const key of [cellKey(x + size, y), cellKey(x - size, y), cellKey(x, y + size), cellKey(x, y - size)]) {
        if (left.has(key)) {
          left.delete(key);
          piece.add(key);
          queue.push(key);
        }
      }
    }
    const holds = [...must].filter((k) => piece.has(k)).length;
    if (holds > 0 && holds < must.size) return null;
    if (holds === must.size && must.size > 0) return piece;
    if (must.size === 0 && (!best || piece.size > best.size)) best = piece;
  }
  return must.size > 0 ? null : best;
}

/**
 * The empty squares the others close in all round, so that nothing can
 * reach them from outside going side to side: the holes a room would have.
 */
export function holesIn(cells: Set<string>, size = 10): string[] {
  if (cells.size === 0) return [];
  const all = [...cells].map(cellAt);
  const xs = all.map((c) => c[0]);
  const ys = all.map((c) => c[1]);
  const [x0, x1] = [Math.min(...xs) - size, Math.max(...xs) + size];
  const [y0, y1] = [Math.min(...ys) - size, Math.max(...ys) + size];
  // Everything empty that can be reached from a corner of the box round them is outside.
  const outside = new Set([cellKey(x0, y0)]);
  const queue: [number, number][] = [[x0, y0]];
  while (queue.length) {
    const [x, y] = queue.pop()!;
    for (const [nx, ny] of [
      [x + size, y],
      [x - size, y],
      [x, y + size],
      [x, y - size],
    ]) {
      const key = cellKey(nx, ny);
      if (nx < x0 || nx > x1 || ny < y0 || ny > y1 || cells.has(key) || outside.has(key)) continue;
      outside.add(key);
      queue.push([nx, ny]);
    }
  }
  const holes: string[] = [];
  for (let x = x0; x <= x1; x += size) {
    for (let y = y0; y <= y1; y += size) {
      const key = cellKey(x, y);
      if (!cells.has(key) && !outside.has(key)) holes.push(key);
    }
  }
  return holes;
}
