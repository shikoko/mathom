// Sums for 3D models that need no graphics: which files are models, what a
// file's name says it is, how big it really is and which way it lies. The
// drawing is in models/read.ts, loaded with the house.

import type { ModelKind, Point } from "../api";

/** The model files MATHOM reads, by extension (MODEL_TYPES in the core): meshes, then splats. */
export const MODEL_TYPES = ["glb", "gltf", "obj", "usdz", "usd", "usda", "usdc", "spz", "ply"] as const;
/** Gaussian splats (Scaniverse, Polycam and the like): soft coloured dots, not triangles. */
export const SPLAT_TYPES = ["spz", "ply"] as const;
/** The files of a kind of model: a mesh's or a splat's, or either. */
export const typesOf = (kind?: ModelKind): readonly string[] =>
  kind === "splat" ? SPLAT_TYPES : kind === "mesh" ? MODEL_TYPES.filter((t) => !(SPLAT_TYPES as readonly string[]).includes(t)) : MODEL_TYPES;

export const extensionOf = (path: string) => (path.split(/[\\/]/).pop() ?? "").split(".").pop()?.toLowerCase() ?? "";

/** Whether a file is a model, by its name. */
export const isModelFile = (path: string) => (MODEL_TYPES as readonly string[]).includes(extensionOf(path));

/**
 * The ways a model can be stood up, tried in turn when it comes in lying
 * down: turns about x, y and z (radians, in that order), and the axis of the
 * file that's up then, with its sign (1 for +y, 2 for +z, -1 for -x...).
 */
export const UPRIGHT: { turn: [number, number, number]; up: number }[] = [
  { turn: [0, 0, 0], up: 2 },
  { turn: [-Math.PI / 2, 0, 0], up: 3 },
  { turn: [Math.PI / 2, 0, 0], up: -3 },
  { turn: [0, 0, Math.PI / 2], up: 1 },
  { turn: [0, 0, -Math.PI / 2], up: -1 },
  { turn: [Math.PI, 0, 0], up: -2 },
];

/** Whether a model file is a Gaussian splat, by its name. */
export const isSplatFile = (path: string) => (SPLAT_TYPES as readonly string[]).includes(extensionOf(path));

export const fileNameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Words scanning apps put in file names that don't say what was scanned. */
const NOISE = new Set([
  "scan",
  "scans",
  "scanned",
  "lidar",
  "mesh",
  "model",
  "textured",
  "texture",
  "output",
  "export",
  "exported",
  "final",
  "copy",
  "untitled",
  "object",
  "capture",
  "polycam",
  "scaniverse",
  "room",
  "new",
  "obj",
  "glb",
  "gltf",
  "usdz",
  "am",
  "pm",
]);

/** Short words that are written in capitals. */
const CAPITALS = new Set(["tv", "pc", "hifi", "dvd"]);

/** What a file's name says it is, as words: "TV-cabinet_02.glb" is ["tv", "cabinet"]. */
export function wordsOf(fileName: string): string[] {
  const stem = fileNameOf(fileName).replace(/\.[^.]+$/, "");
  return stem
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-zÀ-ɏ]+/)
    .filter((w) => w.length > 1 && !NOISE.has(w));
}

/** A name for a piece from its model's file name, like "TV cabinet"; null if it says nothing. */
export function nameFromFile(fileName: string): string | null {
  const words = wordsOf(fileName).map((w) => (CAPITALS.has(w) ? w.toUpperCase() : w));
  if (words.length === 0) return null;
  const name = words.join(" ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Words that mean the same piece. */
const SAME: string[][] = [
  ["couch", "sofa", "settee"],
  ["armchair", "chair"],
  ["table", "desk"],
  ["wardrobe", "closet"],
  ["bookcase", "bookshelf", "shelf", "shelves"],
  ["cabinet", "sideboard", "dresser", "cupboard"],
  ["tv", "television"],
  ["box", "crate", "bin"],
];

const kin = (word: string) => SAME.find((group) => group.includes(word)) ?? [word];

/** The piece a model's file name points to, out of a room's, or null if none matches. */
export function matchPiece(fileName: string, pieces: { id: string; name: string }[]): string | null {
  const words = wordsOf(fileName);
  let best: { id: string; score: number } | null = null;
  for (const piece of pieces) {
    const own = piece.name.toLowerCase().split(/[^a-zÀ-ɏ]+/).filter(Boolean);
    let score = 0;
    for (const w of words) {
      if (own.includes(w)) score += 2;
      else if (kin(w).some((k) => own.includes(k))) score += 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { id: piece.id, score };
  }
  return best?.id ?? null;
}

/**
 * How much to scale a model by to have it in metres. Models should come in
 * metres, but some apps write centimetres or millimetres. A piece of
 * furniture is never `most` metres long, so one that big is taken to be in
 * smaller units.
 */
export function metresPerUnit(longest: number, most = 10): number {
  if (!(longest > most)) return 1;
  if (longest / 100 <= most) return 0.01;
  return 0.001;
}

/** The points round the outside of a set of points, in order. */
export function hull(points: Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Which way a model lies on the floor: the angle (radians) of the long side
 * of the smallest box round its footprint. Turning the model by minus this
 * lines it up with its width across and its depth front to back.
 */
export function lieOf(points: Point[]): { angle: number; width: number; depth: number } {
  const ring = hull(points);
  let best = { area: Infinity, angle: 0, width: 0, depth: 0 };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of ring) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area - 1e-9) {
      const along = u1 - u0 >= v1 - v0;
      best = {
        area,
        angle: Math.atan2(uy, ux) + (along ? 0 : Math.PI / 2),
        width: Math.max(u1 - u0, v1 - v0),
        depth: Math.min(u1 - u0, v1 - v0),
      };
    }
  }
  // Between -90° and 90°, so a model already lined up isn't turned round.
  let angle = best.angle;
  while (angle > Math.PI / 2) angle -= Math.PI;
  while (angle <= -Math.PI / 2) angle += Math.PI;
  return { angle, width: best.width, depth: best.depth };
}

/** A size in bytes for people: "21.4 MB". */
export function bytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1e6) return `${Math.round(n / 1e3)} KB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  return `${(n / 1e9).toFixed(1)} GB`;
}

/** What a model is made of, counted: "184k triangles", or a splat's "995k splats". */
export const parts = (n: number, kind: "mesh" | "splat" = "mesh") => `${triangles(n)} ${kind === "splat" ? "splats" : "triangles"}`;

/** A count of triangles: "184k". */
export function triangles(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${Math.round(n / 1e3)}k`;
  return `${(n / 1e6).toFixed(1)} M`;
}

/** A length in metres: "2.12 m"; under a metre, "84 cm". */
export function metres(m: number): string {
  return m < 1 ? `${Math.round(m * 100)} cm` : `${m.toFixed(2)} m`;
}
