// Room models, the parts that need no graphics: where a scanned room's floor
// and ceiling are, the outline its walls make on the floor, how it lines up
// with a room drawn on the plan, and what its named pieces are. Model sizes
// are in metres here; the plan's units come in only where a drawn room does.

import type { Point } from "../api";
import { METRE } from "../house3d/set";
import { polygonArea, sharedArea } from "../shape";
import { fileNameOf, matchPiece, wordsOf } from "./files";

/** A model this big is a room: wide and deep enough to walk round in, tall enough to stand in. */
export function looksLikeRoom(size: { width: number; depth: number; height: number }): boolean {
  return Math.min(size.width, size.depth) >= 1.8 && size.height >= 1.9;
}

/** A room model's IoU with its drawn room at least this, and it matches what was drawn. */
export const MATCHES = 0.85;

/**
 * The heights of a room model's floor and ceiling, in its own units: the
 * levels with the most surface facing up, and facing down above it. A model
 * that caught too little of the ceiling has its top for one.
 */
export function floorAndCeiling(pos: ArrayLike<number>, index: ArrayLike<number>): { floor: number; ceiling: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < pos.length; i += 3) {
    lo = Math.min(lo, pos[i]);
    hi = Math.max(hi, pos[i]);
  }
  if (!(hi > lo)) return { floor: lo || 0, ceiling: hi || 0 };
  const bins = 200;
  const step = (hi - lo) / bins;
  const up = new Float64Array(bins + 1);
  const down = new Float64Array(bins + 1);
  forEachTriangle(index, (a, b, c) => {
    const n = normalOf(pos, a, b, c);
    if (n.area === 0) return;
    const y = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
    const bin = Math.round((y - lo) / step);
    if (n.y > 0.8) up[bin] += n.area;
    else if (n.y < -0.8) down[bin] += n.area;
  });
  const most = (bins: Float64Array, from: number) => {
    let best = from;
    for (let i = from; i < bins.length; i++) if (bins[i] > bins[best]) best = i;
    return best;
  };
  const floorBin = most(up, 0);
  // The ceiling: above head height over the floor, and a real share of its area.
  const head = floorBin + Math.ceil(1.6 / step);
  const ceilingBin = head < bins ? most(down, head) : -1;
  const floor = lo + floorBin * step;
  const ceiling = ceilingBin >= 0 && down[ceilingBin] > up[floorBin] * 0.15 ? lo + ceilingBin * step : hi;
  return { floor, ceiling };
}

function forEachTriangle(index: ArrayLike<number>, fn: (a: number, b: number, c: number) => void) {
  for (let i = 0; i + 2 < index.length; i += 3) fn(index[i], index[i + 1], index[i + 2]);
}

function normalOf(pos: ArrayLike<number>, a: number, b: number, c: number) {
  const [ax, ay, az] = [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]];
  const [ux, uy, uz] = [pos[b * 3] - ax, pos[b * 3 + 1] - ay, pos[b * 3 + 2] - az];
  const [vx, vy, vz] = [pos[c * 3] - ax, pos[c * 3 + 1] - ay, pos[c * 3 + 2] - az];
  const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const len = Math.hypot(nx, ny, nz);
  return len === 0 ? { y: 0, area: 0 } : { y: ny / len, area: len / 2 };
}

/**
 * The outline a room model makes on the floor, with x and z as the points'
 * x and y: everything between its floor and ceiling seen from above, gaps
 * closed, strips narrower than a door (what was caught through one) taken
 * off, and walls straightened. Empty if there's nothing to go round.
 */
export function outlineOf(pos: ArrayLike<number>, index: ArrayLike<number>, floor: number, ceiling: number): Point[] {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i + 1];
    if (y < floor - 0.1 || y > ceiling + 0.1) continue;
    x0 = Math.min(x0, pos[i]);
    x1 = Math.max(x1, pos[i]);
    z0 = Math.min(z0, pos[i + 2]);
    z1 = Math.max(z1, pos[i + 2]);
  }
  if (!(x1 > x0 && z1 > z0)) return [];
  // Squares of 5 cm, or bigger for a big space; a border of empty ones round it.
  const cell = Math.max(0.05, Math.max(x1 - x0, z1 - z0) / 600);
  const pad = 12;
  const w = Math.ceil((x1 - x0) / cell) + pad * 2;
  const h = Math.ceil((z1 - z0) / cell) + pad * 2;
  const grid = new Uint8Array(w * h);
  const gx = (x: number) => (x - x0) / cell + pad;
  const gz = (z: number) => (z - z0) / cell + pad;
  const mark = (x: number, z: number) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    if (i >= 0 && j >= 0 && i < w && j < h) grid[j * w + i] = 1;
  };
  forEachTriangle(index, (a, b, c) => {
    const ys = [pos[a * 3 + 1], pos[b * 3 + 1], pos[c * 3 + 1]];
    const mid = (ys[0] + ys[1] + ys[2]) / 3;
    if (mid < floor - 0.1 || mid > ceiling + 0.1) return;
    const p = [a, b, c].map((v) => ({ x: gx(pos[v * 3]), y: gz(pos[v * 3 + 2]) }));
    // Its edges, so walls seen edge on still mark the floor...
    for (let k = 0; k < 3; k++) {
      const [s, e] = [p[k], p[(k + 1) % 3]];
      const n = Math.ceil(Math.hypot(e.x - s.x, e.y - s.y) * 2) + 1;
      for (let t = 0; t <= n; t++) mark(s.x + ((e.x - s.x) * t) / n, s.y + ((e.y - s.y) * t) / n);
    }
    // ...and what it covers.
    const [i0, i1] = [Math.floor(Math.min(p[0].x, p[1].x, p[2].x)), Math.ceil(Math.max(p[0].x, p[1].x, p[2].x))];
    const [j0, j1] = [Math.floor(Math.min(p[0].y, p[1].y, p[2].y)), Math.ceil(Math.max(p[0].y, p[1].y, p[2].y))];
    if ((i1 - i0) * (j1 - j0) <= 1) return;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (inTriangle(i + 0.5, j + 0.5, p)) mark(i, j);
  });

  // Small gaps closed, the inside filled, what came through doors cut off.
  let g = close(grid, w, h, 2);
  g = fill(g, w, h);
  g = open(g, w, h, 10);
  g = biggest(g, w, h);
  const loop = trace(g, w, h);
  if (loop.length < 4) return [];
  // A surface marks the square it starts in, so the far sides come out a
  // square long: half a square back evens the two.
  const metres = loop.map((q) => ({ x: x0 + (q.x - pad - 0.5) * cell, y: z0 + (q.y - pad - 0.5) * cell }));
  return straighten(simplify(metres, cell * 1.5), 0.12);
}

function inTriangle(x: number, y: number, p: Point[]): boolean {
  const d = (a: Point, b: Point) => (x - b.x) * (a.y - b.y) - (a.x - b.x) * (y - b.y);
  const [d1, d2, d3] = [d(p[0], p[1]), d(p[1], p[2]), d(p[2], p[0])];
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** Grows (or with `keep` 0, shrinks) the marked squares by r, square by square: a square brush. */
function spread(g: Uint8Array, w: number, h: number, r: number, keep: 0 | 1): Uint8Array {
  // Rows, then columns: a square r each way is the two in turn.
  const pass = (src: Uint8Array, along: "x" | "y") => {
    const out = new Uint8Array(w * h);
    const [n, m] = along === "x" ? [w, h] : [h, w];
    const at = (line: number, k: number) => (along === "x" ? line * w + k : k * w + line);
    for (let line = 0; line < m; line++) {
      // How many of the last 2r+1 are marked, as a window slides along.
      let count = 0;
      for (let k = -r; k < n + r; k++) {
        const add = k + r;
        if (add >= 0 && add < n && src[at(line, add)]) count++;
        const drop = k - r - 1;
        if (drop >= 0 && drop < n && src[at(line, drop)]) count--;
        if (k < 0 || k >= n) continue;
        const span = Math.min(n - 1, k + r) - Math.max(0, k - r) + 1;
        out[at(line, k)] = keep ? (count > 0 ? 1 : 0) : count === span && k - r >= 0 && k + r < n ? 1 : 0;
      }
    }
    return out;
  };
  return pass(pass(g, "x"), "y");
}

const close = (g: Uint8Array, w: number, h: number, r: number) => spread(spread(g, w, h, r, 1), w, h, r, 0);
const open = (g: Uint8Array, w: number, h: number, r: number) => spread(spread(g, w, h, r, 0), w, h, r, 1);

/** Everything not reached from outside, going side to side through empty squares. */
function fill(g: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h).fill(1);
  const queue: number[] = [];
  const reach = (i: number) => {
    if (out[i] && !g[i]) {
      out[i] = 0;
      queue.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    reach(x);
    reach((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    reach(y * w);
    reach(y * w + w - 1);
  }
  while (queue.length) {
    const i = queue.pop()!;
    const [x, y] = [i % w, Math.floor(i / w)];
    if (x > 0) reach(i - 1);
    if (x < w - 1) reach(i + 1);
    if (y > 0) reach(i - w);
    if (y < h - 1) reach(i + w);
  }
  return out;
}

/** Only the biggest piece of marked squares joined side to side. */
function biggest(g: Uint8Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h).fill(-1);
  let best = -1;
  let bestSize = 0;
  for (let s = 0; s < w * h; s++) {
    if (!g[s] || label[s] >= 0) continue;
    const queue = [s];
    label[s] = s;
    let size = 0;
    while (queue.length) {
      const i = queue.pop()!;
      size++;
      const [x, y] = [i % w, Math.floor(i / w)];
      for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (n >= 0 && g[n] && label[n] < 0) {
          label[n] = s;
          queue.push(n);
        }
      }
    }
    if (size > bestSize) {
      best = s;
      bestSize = size;
    }
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (label[i] === best) out[i] = 1;
  return out;
}

/** The outside edge of the marked squares, as their corners, going round. */
function trace(g: Uint8Array, w: number, h: number): Point[] {
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && g[y * w + x] === 1;
  // Each side of a square with nothing beyond, keyed by where it starts (clockwise on screen).
  const next = new Map<number, number>();
  const key = (x: number, y: number) => y * (w + 1) + x;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!has(x, y)) continue;
      if (!has(x, y - 1)) next.set(key(x, y), key(x + 1, y));
      if (!has(x + 1, y)) next.set(key(x + 1, y), key(x + 1, y + 1));
      if (!has(x, y + 1)) next.set(key(x + 1, y + 1), key(x, y + 1));
      if (!has(x - 1, y)) next.set(key(x, y + 1), key(x, y));
    }
  if (next.size === 0) return [];
  // From the top-left corner round; the outside is the loop through it.
  let start = Infinity;
  for (const k of next.keys()) start = Math.min(start, k);
  const loop: Point[] = [];
  let at = start;
  do {
    loop.push({ x: at % (w + 1), y: Math.floor(at / (w + 1)) });
    const to = next.get(at);
    if (to === undefined || loop.length > next.size) break;
    at = to;
  } while (at !== start);
  return loop;
}

const distanceToLine = (p: Point, a: Point, b: Point) => {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
};

/** Fewer corners: only those more than `tolerance` off the straight line between their neighbours (Douglas–Peucker). */
export function simplify(loop: Point[], tolerance: number): Point[] {
  if (loop.length < 4) return loop;
  // Split at the two corners furthest apart, and simplify each half.
  let [ia, ib, far] = [0, 0, -1];
  for (let i = 0; i < loop.length; i++) {
    const d = Math.hypot(loop[i].x - loop[0].x, loop[i].y - loop[0].y);
    if (d > far) [ib, far] = [i, d];
  }
  far = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = Math.hypot(loop[i].x - loop[ib].x, loop[i].y - loop[ib].y);
    if (d > far) [ia, far] = [i, d];
  }
  const [s, e] = [Math.min(ia, ib), Math.max(ia, ib)];
  const half = (pts: Point[]): Point[] => {
    if (pts.length < 3) return pts;
    let [worst, at] = [0, -1];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = distanceToLine(pts[i], pts[0], pts[pts.length - 1]);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst <= tolerance) return [pts[0], pts[pts.length - 1]];
    return [...half(pts.slice(0, at + 1)).slice(0, -1), ...half(pts.slice(at))];
  };
  const one = half(loop.slice(s, e + 1));
  const two = half([...loop.slice(e), ...loop.slice(0, s + 1)]);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

/**
 * Walls straightened: one within a few degrees of square to the room is
 * made square, and walls shorter than `shortest` go, their corners merged.
 */
export function straighten(loop: Point[], shortest: number): Point[] {
  let pts = loop.map((p) => ({ ...p }));
  // Short walls first: their two corners become one, where they met.
  for (let guard = 0; guard < 100 && pts.length > 4; guard++) {
    let k = -1;
    let len = shortest;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      if (l < len) [k, len] = [i, l];
    });
    if (k < 0) break;
    const q = pts[(k + 1) % pts.length];
    pts[k] = { x: (pts[k].x + q.x) / 2, y: (pts[k].y + q.y) / 2 };
    pts.splice((k + 1) % pts.length, 1);
  }
  const tilt = Math.sin((5 * Math.PI) / 180);
  for (let i = 0; i < pts.length; i++) {
    const [p, q] = [pts[i], pts[(i + 1) % pts.length]];
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    if (Math.abs(q.y - p.y) / l < tilt) p.y = q.y = (p.y + q.y) / 2;
    else if (Math.abs(q.x - p.x) / l < tilt) p.x = q.x = (p.x + q.x) / 2;
  }
  // Corners left in a straight line between their neighbours go.
  pts = pts.filter((p, i) => {
    const [a, b] = [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]];
    return distanceToLine(p, a, b) > 1e-6 * (1 + Math.hypot(b.x - a.x, b.y - a.y));
  });
  return pts;
}

/** Where a model's outline sits on the plan: turned by `turn` round its own middle (0, 0), then moved to (x, y). */
export interface Fit {
  x: number;
  y: number;
  turn: number;
  /** How much of the two the model and the drawn room share: their intersection over their union. */
  score: number;
}

/** A point of a model's outline (in plan units, round its own middle) where a fit puts it. */
export function placed(p: Point, fit: { x: number; y: number; turn: number }): Point {
  const [c, s] = [Math.cos(fit.turn), Math.sin(fit.turn)];
  return { x: fit.x + p.x * c - p.y * s, y: fit.y + p.x * s + p.y * c };
}

/** The middle of an outline's area. */
export function centroid(pts: Point[]): Point {
  let [a, cx, cy] = [0, 0, 0];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    const cross = p.x * q.y - q.x * p.y;
    a += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  });
  if (Math.abs(a) < 1e-9) {
    const n = pts.length || 1;
    return { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

function insideOf(pts: Point[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/**
 * The ways a model's outline (plan units, round its middle) can line up with
 * a drawn room, best first: a quarter turn at a time, square to the room's
 * longest wall, each moved to where it overlaps the room most.
 */
export function fitOutline(model: Point[], drawn: Point[]): Fit[] {
  if (model.length < 3 || drawn.length < 3) return [];
  // Square to the drawn room's longest wall (models come in lying square).
  let [longest, along] = [0, 0];
  drawn.forEach((p, i) => {
    const q = drawn[(i + 1) % drawn.length];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l > longest) [longest, along] = [l, Math.atan2(q.y - p.y, q.x - p.x)];
  });
  const base = ((along % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  const bases = Math.abs(base) < 0.03 || Math.abs(base - Math.PI / 2) < 0.03 ? [0] : [0, base];
  const middle = centroid(drawn);
  const radius = Math.max(...model.map((p) => Math.hypot(p.x, p.y)), ...drawn.map((p) => Math.hypot(p.x - middle.x, p.y - middle.y)));
  // A grid over both, about 100 squares across the bigger.
  const cell = Math.max(1, (radius * 2) / 100);
  const reach = Math.ceil((radius * 0.25) / cell);
  const n = Math.ceil((radius * 2) / cell) + 2 * reach + 2;
  const origin = { x: middle.x - (n / 2) * cell, y: middle.y - (n / 2) * cell };
  const mask = (pts: Point[]) => {
    const m = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (insideOf(pts, origin.x + (i + 0.5) * cell, origin.y + (j + 0.5) * cell)) m[j * n + i] = 1;
    return m;
  };
  const room = mask(drawn);
  const roomArea = room.reduce((s, v) => s + v, 0);
  const fits: Fit[] = [];
  const middleOfModel = centroid(model);
  for (const b of bases) {
    for (let q = 0; q < 4; q++) {
      const turn = b + (q * Math.PI) / 2;
      // Its middle on the room's middle, then the best shift near there.
      const turned = placed(middleOfModel, { x: 0, y: 0, turn });
      const at = { x: middle.x - turned.x, y: middle.y - turned.y, turn };
      const shape = mask(model.map((p) => placed(p, at)));
      const area = shape.reduce((s, v) => s + v, 0);
      let best = { shared: -1, dx: 0, dy: 0 };
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          let shared = 0;
          for (let j = Math.max(0, -dy); j < Math.min(n, n - dy); j++) {
            const row = j * n;
            const rowRoom = (j + dy) * n;
            for (let i = Math.max(0, -dx); i < Math.min(n, n - dx); i++) shared += shape[row + i] & room[rowRoom + i + dx];
          }
          // Nearer the middle wins a tie.
          if (shared > best.shared || (shared === best.shared && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy)))
            best = { shared, dx, dy };
        }
      const union = area + roomArea - best.shared;
      fits.push({ x: at.x + best.dx * cell, y: at.y + best.dy * cell, turn: wrap(turn), score: union > 0 ? best.shared / union : 0 });
    }
  }
  return fits.sort((a, b) => b.score - a.score);
}

const wrap = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

/** How much two outlines share: their intersection over their union, 0 to 1. */
export function overlapOf(a: Point[], b: Point[]): number {
  const shared = sharedArea(a, b);
  const union = Math.abs(polygonArea(a)) + Math.abs(polygonArea(b)) - shared;
  return union > 0 ? shared / union : 0;
}

/**
 * The fit a quarter turn on from one turned `turn`: of those square to the
 * same wall, the one turned nearest a quarter more.
 */
export function nextFit(fits: Fit[], turn: number): Fit | null {
  const goal = wrap(turn + Math.PI / 2);
  const off = (f: Fit) => {
    const d = Math.abs(wrap(f.turn - goal));
    return Math.min(d, Math.PI * 2 - d);
  };
  return fits.reduce<Fit | null>((best, f) => (!best || off(f) < off(best) - 1e-9 ? f : best), null);
}

/** A room model's outline (its own metres) as corners on the plan, where a fit puts it, to whole units. */
export function cornersOnPlan(outline: Point[], fit: { x: number; y: number; turn: number }): Point[] {
  return outline.map((q) => {
    const p = placed({ x: q.x * METRE, y: q.y * METRE }, fit);
    return { x: Math.round(p.x), y: Math.round(p.y) };
  });
}

/** A piece of furniture a room model names, where it stands in the room: metres, round the room's middle. */
export interface FoundPiece {
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  /** The way its width runs, in radians, as the room's outline turns. */
  angle: number;
}

/** Where a found piece goes on the plan, where a fit puts its room: its middle, size and turn, in plan units. */
export function foundOnPlan(piece: FoundPiece, fit: { x: number; y: number; turn: number }) {
  const at = placed({ x: piece.x * METRE, y: piece.z * METRE }, fit);
  return { x: at.x, y: at.y, w: piece.width * METRE, d: piece.depth * METRE, h: piece.height * METRE, angle: piece.angle + fit.turn };
}

/** Which of a room's pieces each found piece is, by name; each of the room's at most once, null for a new one. */
export function matchFound(found: FoundPiece[], pieces: { id: string; name: string }[]): (string | null)[] {
  const left = [...pieces];
  return found.map((f) => {
    const id = matchPiece(f.name, left);
    if (id) left.splice(left.findIndex((p) => p.id === id), 1);
    return id;
  });
}

/** Words for pieces a room scanning app names (Apple's RoomPlan, others), and what MATHOM calls them. */
const PIECES: Record<string, string> = {
  sofa: "Sofa",
  couch: "Sofa",
  armchair: "Armchair",
  chair: "Chair",
  table: "Table",
  desk: "Desk",
  bed: "Bed",
  storage: "Storage",
  cabinet: "Cabinet",
  cupboard: "Cupboard",
  wardrobe: "Wardrobe",
  closet: "Wardrobe",
  dresser: "Dresser",
  shelf: "Shelf",
  shelves: "Shelf",
  bookcase: "Bookcase",
  bookshelf: "Bookcase",
  television: "TV",
  tv: "TV",
  refrigerator: "Fridge",
  fridge: "Fridge",
  stove: "Stove",
  oven: "Oven",
  dishwasher: "Dishwasher",
  washer: "Washing machine",
  dryer: "Dryer",
  sink: "Sink",
  toilet: "Toilet",
  bathtub: "Bath",
  fireplace: "Fireplace",
};

/** A piece's name from the name of a part of a room model, like "Sofa0" or "storage_2_grp"; null if it isn't one. */
export function pieceNameOf(node: string): string | null {
  const words = node
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  if (words.some((w) => w === "wall" || w === "door" || w === "window" || w === "opening" || w === "floor" || w === "ceiling"))
    return null;
  // "washer dryer" is one machine.
  if (words.includes("washer")) return PIECES.washer;
  for (const w of words) if (PIECES[w]) return PIECES[w];
  return null;
}

/** A room's name from its model's file name, like "Living room"; null if it says nothing. */
export function roomNameFromFile(fileName: string): string | null {
  const stem = fileNameOf(fileName).replace(/\.[^.]+$/, "");
  // wordsOf drops "room", which a room's name wants back where it was.
  const words = stem
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-zÀ-ɏ]+/)
    .filter((w) => w === "room" || wordsOf(w).length > 0);
  if (words.length === 0 || (words.length === 1 && words[0] === "room")) return null;
  const name = words.join(" ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}
