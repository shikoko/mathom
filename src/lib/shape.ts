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
