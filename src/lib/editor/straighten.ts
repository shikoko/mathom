// Straightening a room's walls: what a phone scan leaves a little crooked,
// squared to the plan, its small jogs flattened and its corners on the grid.

import type { Point } from "../api";
import { isSimple, polygonArea, tidy } from "../shape";

export interface Straightening {
  /** Walls within this many degrees of the plan's axes are squared to them. */
  angle: number;
  /** Walls shorter than this, in plan units, are taken out. */
  jog: number;
  /** Square walls land on this grid; 0 leaves them where they average out. */
  grid: number;
}

export const GENTLE: Straightening = { angle: 12, jog: 8, grid: 10 };
export const FIRM: Straightening = { angle: 25, jog: 20, grid: 10 };

type Side =
  | { kind: "h" | "v"; at: number; weight: number; from: Point }
  | { kind: "d"; a: Point; b: Point; weight: number; from: Point };

function sideOf(a: Point, b: Point, angle: number): Side {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const tilt = (Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) * 180) / Math.PI;
  if (tilt <= angle) return { kind: "h", at: (a.y + b.y) / 2, weight: len, from: a };
  if (tilt >= 90 - angle) return { kind: "v", at: (a.x + b.x) / 2, weight: len, from: a };
  return { kind: "d", a, b, weight: len, from: a };
}

const parallel = (s: Side, t: Side) => s.kind !== "d" && s.kind === t.kind;

/** Two square walls along the same axis as one, where they average out. */
function merged(s: Side, t: Side): Side {
  if (s.kind === "d" || t.kind === "d") return s;
  const weight = s.weight + t.weight || 1;
  return { kind: s.kind, at: (s.at * s.weight + t.at * t.weight) / weight, weight, from: s.from };
}

/** Where two walls' lines cross, or null when they run side by side. */
function crossing(s: Side, t: Side): Point | null {
  // Each wall's line as a point on it and the way it runs.
  const line = (w: Side): [Point, Point] => {
    if (w.kind === "d") return [w.a, { x: w.b.x - w.a.x, y: w.b.y - w.a.y }];
    return w.kind === "h" ? [{ x: 0, y: w.at }, { x: 1, y: 0 }] : [{ x: w.at, y: 0 }, { x: 0, y: 1 }];
  };
  const [p, d] = line(s);
  const [q, e] = line(t);
  const det = d.x * e.y - d.y * e.x;
  if (Math.abs(det) < 1e-9 * Math.hypot(d.x, d.y) * Math.hypot(e.x, e.y)) return null;
  const u = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / det;
  return { x: p.x + d.x * u, y: p.y + d.y * u };
}

/** The corners the walls make, each where a wall meets the one before it. */
function cornersOf(sides: Side[]): Point[] {
  return sides.map((s, i) => crossing(sides[(i - 1 + sides.length) % sides.length], s) ?? s.from);
}

/** Runs of walls along the same axis, one after another, as one wall. */
function joinRuns(sides: Side[]): Side[] {
  const out = [...sides];
  for (let i = 0; out.length > 3 && i < out.length; ) {
    const next = (i + 1) % out.length;
    if (parallel(out[i], out[next])) {
      out.splice(i, 1, merged(out[i], out[next]));
      out.splice(next > i ? next : 0, 1);
      if (next < i) i--;
    } else i++;
  }
  return out;
}

/**
 * A room's corners straightened: walls near square to the plan squared, runs
 * of them along one axis made one wall, walls shorter than `jog` taken out
 * (their neighbours meet, or become one wall when they're parallel), and
 * square walls put on the grid. Walls at an angle further off stay as they
 * are, like a bay window. Null when what's left isn't a room any more.
 */
export function straighten(pts: Point[], how: Straightening = GENTLE): Point[] | null {
  const start = tidy(pts);
  let sides = joinRuns(start.map((a, i) => sideOf(a, start[(i + 1) % start.length], how.angle)));
  for (let round = 0; round < 2; round++) {
    // The shortest wall first, as long as there's one shorter than a jog.
    for (;;) {
      if (sides.length <= 4) break;
      const corners = cornersOf(sides);
      const lengths = corners.map((c, i) => Math.hypot(corners[(i + 1) % corners.length].x - c.x, corners[(i + 1) % corners.length].y - c.y));
      const i = lengths.indexOf(Math.min(...lengths));
      if (lengths[i] >= how.jog) break;
      const prev = (i - 1 + sides.length) % sides.length;
      const next = (i + 1) % sides.length;
      sides = sides.filter((_, j) => j !== i);
      if (parallel(sides[prev > i ? prev - 1 : prev], sides[next > i ? next - 1 : next])) sides = joinRuns(sides);
    }
    if (how.grid > 0) {
      sides = sides.map((s) => (s.kind === "d" ? s : { ...s, at: Math.round(s.at / how.grid) * how.grid }));
    }
  }
  const out = tidy(cornersOf(sides).map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })));
  if (out.length < 3 || !isSimple(out)) return null;
  const before = polygonArea(start);
  return Math.abs(polygonArea(out) - before) > before * 0.2 ? null : out;
}
