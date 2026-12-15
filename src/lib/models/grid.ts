// Squares on the floor, marked where a scan has something: grown, shrunk,
// filled and traced round into the outline a room's walls make. Room
// models (room.ts) and room splats (splatShape.ts) both mark their squares
// and come here for the outline.

import type { Point } from "../api";

/** A grid of squares over the floor: `w` by `h` of them, `cell` metres each, with `pad` empty ones round the edge; square (pad, pad) starts at (x0, z0). */
export interface Grid {
  w: number;
  h: number;
  x0: number;
  z0: number;
  cell: number;
  pad: number;
}

/**
 * The outline round the marked squares: small gaps closed, the inside
 * filled, what came through doors cut off, then traced round, in metres,
 * its walls straightened. Empty when there's no room in it.
 */
export function outlineFromGrid(marked: Uint8Array, { w, h, x0, z0, cell, pad }: Grid): Point[] {
  let g = close(marked, w, h, 2);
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
