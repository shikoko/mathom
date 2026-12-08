// The isometric house: where rooms and furniture sit on the floor plan, and
// how plan coordinates project onto the screen.

import type { Place, Point, Rect } from "./api";

export interface RoomShape {
  id: string;
  name: string;
  rect: Rect;
}

export interface Pin {
  /** The furniture this pin stands for. */
  id: string;
  roomId: string;
  x: number;
  y: number;
}

/** Tilt of the floor, as in the mockups: rotateX(55deg) rotateZ(-45deg). */
const TILT = (55 * Math.PI) / 180;
const COS = Math.cos(TILT);
const SIN = Math.sin(TILT);
const R2 = Math.SQRT2;

/** Size given to rooms that have no place on the plan yet. */
const NEW_ROOM = { w: 160, h: 140 };

/** Plan point at height z to screen coordinates. */
export function project(x: number, y: number, z = 0): [number, number] {
  return [(x + y) / R2, (COS * (y - x)) / R2 - SIN * z];
}

/** An SVG transform that draws the plan's floor at height z. */
export function floorMatrix(z = 0): string {
  return `matrix(${1 / R2} ${-COS / R2} ${1 / R2} ${COS / R2} 0 ${-SIN * z})`;
}

/**
 * Rooms on the plan. Rooms someone placed keep their spot; the rest are
 * lined up below them until there's a floor-plan editor.
 */
export function layoutRooms(places: Place[]): RoomShape[] {
  const rooms = places.filter((p) => p.kind === "room");
  const placed = rooms.filter((r) => r.rect).map((r) => ({ id: r.id, name: r.name, rect: r.rect! }));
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
    out.push({ id: room.id, name: room.name, rect: { x, y, ...NEW_ROOM } });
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

/** A view box that fits every room, raised or not, with some air around it. */
export function viewBox(rooms: RoomShape[], lift: number, pad = 28): ViewBox {
  if (rooms.length === 0) return { x: 0, y: 0, w: 1, h: 1 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { rect } of rooms) {
    for (const [x, y] of [
      [rect.x, rect.y],
      [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h],
      [rect.x + rect.w, rect.y + rect.h],
    ]) {
      for (const z of [0, lift]) {
        const [sx, sy] = project(x, y, z);
        minX = Math.min(minX, sx);
        maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy);
        maxY = Math.max(maxY, sy);
      }
    }
  }
  return { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad };
}

/** Painting order: rooms further back first. */
export function depth(rect: Rect): number {
  return rect.y + rect.h / 2 - (rect.x + rect.w / 2);
}

/** Points of a polygon, ready for an SVG `points` attribute. */
export function points(corners: [number, number, number][]): string {
  return corners
    .map(([x, y, z]) => project(x, y, z).map((n) => n.toFixed(2)).join(","))
    .join(" ");
}
