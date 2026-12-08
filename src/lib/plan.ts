// The house: where rooms and furniture sit on the floor plan, how plan
// coordinates project onto the screen, and the geometry the plan editor uses.

import type { Place, Point, Rect } from "./api";

export interface RoomShape {
  id: string;
  name: string;
  rect: Rect;
  /** A swatch name or "#rrggbb"; none for the theme's own colour. */
  color?: string | null;
}

export interface Pin {
  /** The furniture this pin stands for. */
  id: string;
  roomId: string;
  x: number;
  y: number;
}

/** Plan units the editor snaps to. */
export const SNAP = 10;
/** The smallest room the editor draws. */
export const MIN_ROOM = 40;
/** Size given to rooms that have no place on the plan yet. */
export const NEW_ROOM = { w: 160, h: 140 };

const DEG = Math.PI / 180;

export interface Projector {
  /** 0 is the isometric house, 1 the flat plan seen from above. */
  flat: number;
  /** Plan point at height z to screen coordinates. */
  project(x: number, y: number, z?: number): [number, number];
  /** Screen coordinates back to the plan, at height z. */
  unproject(sx: number, sy: number, z?: number): Point;
  /** An SVG transform that draws the plan's floor at height z. */
  matrix(z?: number): string;
  /** Painting order: things further back come first. */
  depth(rect: Rect): number;
}

/**
 * The camera's angle. The house is turned 45° and tilted 55°, as in the
 * mockups (rotateZ(-45deg) rotateX(55deg)); as `flat` goes to 1 it turns and
 * lies down into a plan seen straight from above.
 */
export function projector(flat = 0): Projector {
  const spin = -45 * (1 - flat) * DEG;
  const tilt = 55 * (1 - flat) * DEG;
  const cs = Math.cos(spin);
  const ss = Math.sin(spin);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  return {
    flat,
    project: (x, y, z = 0) => [x * cs - y * ss, ct * (x * ss + y * cs) - st * z],
    unproject(sx, sy, z = 0) {
      const v = (sy + st * z) / ct;
      return { x: sx * cs + v * ss, y: -sx * ss + v * cs };
    },
    matrix: (z = 0) => `matrix(${cs} ${ct * ss} ${-ss} ${ct * cs} 0 ${-st * z})`,
    depth: (rect) => ct * ((rect.x + rect.w / 2) * ss + (rect.y + rect.h / 2) * cs),
  };
}

const iso = projector(0);

/** Plan point at height z to screen coordinates, in the isometric view. */
export const project = iso.project;
/** The floor transform in the isometric view. */
export const floorMatrix = iso.matrix;
/** Painting order in the isometric view. */
export const depth = iso.depth;

/** Points of a polygon, ready for an SVG `points` attribute. */
export function points(corners: [number, number, number][], view: Projector = iso): string {
  return corners
    .map(([x, y, z]) => view.project(x, y, z).map((n) => n.toFixed(2)).join(","))
    .join(" ");
}

/** A home's levels, lowest first. */
export function levelsOf(places: Place[]): Place[] {
  return places.filter((p) => p.kind === "level").sort((a, b) => a.position - b.position);
}

/**
 * Rooms on the plan. Rooms someone placed keep their spot; the rest are
 * lined up below them. With `levelId`, only the rooms on that level (null:
 * rooms of a home without levels).
 */
export function layoutRooms(places: Place[], levelId?: string | null): RoomShape[] {
  const rooms = places.filter((p) => p.kind === "room" && (levelId === undefined || p.levelId === levelId));
  const placed = rooms.filter((r) => r.rect).map((r) => ({ id: r.id, name: r.name, rect: r.rect!, color: r.color }));
  const loose = rooms.filter((r) => !r.rect);
  if (loose.length === 0) return placed;

  const right = Math.max(620, ...placed.map((r) => r.rect.x + r.rect.w));
  let x = 0;
  let y = placed.length ? Math.max(...placed.map((r) => r.rect.y + r.rect.h)) : 0;
  const out = [...placed];
  for (const room of loose) {
    if (x > 0 && x + NEW_ROOM.w > right) {
      x = 0;
      y += NEW_ROOM.h;
    }
    out.push({ id: room.id, name: room.name, rect: { x, y, ...NEW_ROOM }, color: room.color });
    x += NEW_ROOM.w;
  }
  return out;
}

/** A stable number in [0, 1) from a string, for placing things that have no spot yet. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** Where a piece of furniture stands: its own spot, or a steady one inside its room. */
export function pinPoint(id: string, pin: Point | null, room: Rect): Point {
  if (pin) return pin;
  const margin = 24;
  return {
    x: room.x + margin + hash(id) * Math.max(0, room.w - 2 * margin),
    y: room.y + margin + hash(`${id}:y`) * Math.max(0, room.h - 2 * margin),
  };
}

/** Pins for every piece of furniture in a laid-out room. */
export function layoutPins(places: Place[], rooms: RoomShape[]): Pin[] {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  return places
    .filter((p) => p.kind === "furniture" && p.roomId && byId.has(p.roomId))
    .map((p) => {
      const room = byId.get(p.roomId!)!;
      return { id: p.id, roomId: room.id, ...pinPoint(p.id, p.pin, room.rect) };
    });
}

/** The furniture a place belongs to: itself, or the nearest one above it. */
export function furnitureOf(place: Pick<Place, "id" | "kind" | "ancestors">): string | null {
  if (place.kind === "furniture") return place.id;
  return [...place.ancestors].reverse().find((c) => c.kind === "furniture")?.id ?? null;
}

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The plan area that holds every room. */
export function bounds(rooms: RoomShape[]): Rect | null {
  if (rooms.length === 0) return null;
  const left = Math.min(...rooms.map((r) => r.rect.x));
  const top = Math.min(...rooms.map((r) => r.rect.y));
  const right = Math.max(...rooms.map((r) => r.rect.x + r.rect.w));
  const bottom = Math.max(...rooms.map((r) => r.rect.y + r.rect.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** A rectangle grown around its centre to at least `w` by `h`. */
export function atLeast(rect: Rect, w: number, h: number): Rect {
  const width = Math.max(rect.w, w);
  const height = Math.max(rect.h, h);
  return { x: rect.x + rect.w / 2 - width / 2, y: rect.y + rect.h / 2 - height / 2, w: width, h: height };
}

/** The smallest rectangle that holds both. */
export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Whether `inner` lies wholly inside `outer`. */
export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

/** Grows a rectangle by `by` on every side. */
export function grow(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by };
}

/** What the camera looks at when it focuses on a room: the room with some of its neighbours, never closer than `maxZoom`. */
export function focusArea(room: Rect, whole: Rect, maxZoom = 2.2): Rect {
  const w = Math.max(room.w * 1.5, whole.w / maxZoom);
  const h = Math.max(room.h * 1.5, whole.h / maxZoom);
  return { x: room.x + room.w / 2 - w / 2, y: room.y + room.h / 2 - h / 2, w, h };
}

/** The screen box an area of the plan covers, from floor level to `lift`. */
export function screenBox(area: Rect, view: Projector, lift = 0, below = 0): ViewBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of [
    [area.x, area.y],
    [area.x + area.w, area.y],
    [area.x, area.y + area.h],
    [area.x + area.w, area.y + area.h],
  ]) {
    for (const z of [-below, lift]) {
      const [sx, sy] = view.project(x, y, z);
      minX = Math.min(minX, sx);
      maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy);
      maxY = Math.max(maxY, sy);
    }
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** A view box with the stage's proportions that shows `box` with `pad` pixels around it. */
export function frame(box: ViewBox, stage: { w: number; h: number }, pad = 24): ViewBox {
  const w = Math.max(stage.w, 1);
  const h = Math.max(stage.h, 1);
  const scale = Math.min(Math.max(w - 2 * pad, 1) / Math.max(box.w, 1e-6), Math.max(h - 2 * pad, 1) / Math.max(box.h, 1e-6));
  const vw = w / scale;
  const vh = h / scale;
  return { x: box.x + box.w / 2 - vw / 2, y: box.y + box.h / 2 - vh / 2, w: vw, h: vh };
}

/** A view box that fits every room, raised or not, with some air around it. */
export function viewBox(rooms: RoomShape[], lift: number, pad = 28): ViewBox {
  const area = bounds(rooms);
  if (!area) return { x: 0, y: 0, w: 1, h: 1 };
  const box = screenBox(area, iso, lift);
  return { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
}

/** A value on the grid; a step of 0 leaves it where it is. */
export const snap = (value: number, step = SNAP) => (step > 0 ? Math.round(value / step) * step : value);

/** Which edges a resize handle moves. */
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** A room dragged by (dx, dy), snapped to the grid; with a step of 0, not snapped. */
export function moveRect(rect: Rect, dx: number, dy: number, step = SNAP): Rect {
  return { ...rect, x: snap(rect.x + dx, step), y: snap(rect.y + dy, step) };
}

/** A room resized from one handle, snapped, and never smaller than MIN_ROOM. */
export function resizeRect(rect: Rect, handle: Handle, dx: number, dy: number, step = SNAP): Rect {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.w;
  let bottom = rect.y + rect.h;
  if (handle.includes("w")) left = Math.min(snap(left + dx, step), right - MIN_ROOM);
  if (handle.includes("e")) right = Math.max(snap(right + dx, step), left + MIN_ROOM);
  if (handle.includes("n")) top = Math.min(snap(top + dy, step), bottom - MIN_ROOM);
  if (handle.includes("s")) bottom = Math.max(snap(bottom + dy, step), top + MIN_ROOM);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Whether two rooms cover some of the same floor. Rooms that only share a wall don't. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Whether `rect` would overlap any of `rooms` other than the one with id `except`. */
export function collides(rect: Rect, rooms: RoomShape[], except?: string): boolean {
  return rooms.some((room) => room.id !== except && overlaps(rect, room.rect));
}

/** The rooms `rect` would overlap, other than the one with id `except`. */
export function overlapping(rect: Rect, rooms: RoomShape[], except?: string): RoomShape[] {
  return rooms.filter((room) => room.id !== except && overlaps(rect, room.rect));
}

/** A step of the way from one rectangle to another, for easing a room into place. */
export function lerpRect(from: Rect, to: Rect, t: number): Rect {
  const mix = (a: number, b: number) => a + (b - a) * t;
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h) };
}

/** A point kept inside a room, `margin` away from its walls. */
export function clampPoint(point: Point, rect: Rect, margin = 8): Point {
  const inside = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
  return {
    x: inside(point.x, rect.x + margin, rect.x + rect.w - margin),
    y: inside(point.y, rect.y + margin, rect.y + rect.h - margin),
  };
}

/** Where a new room goes: to the right of the others, lined up with the top. */
export function freeSpot(rooms: RoomShape[], size = NEW_ROOM): Rect {
  const area = bounds(rooms);
  if (!area) return { x: 0, y: 0, ...size };
  return { x: snap(area.x + area.w), y: snap(area.y), ...size };
}
