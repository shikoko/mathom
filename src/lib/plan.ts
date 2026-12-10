// The house: where rooms and furniture sit on the floor plan, how plan
// coordinates project onto the screen, and the geometry the plan editor uses.

import type { Place, Point, Rect } from "./api";
import {
  boxAround,
  clampInside,
  inside as insideOutline,
  isBox,
  middleOf,
  outlinesOverlap,
  outwardNormals,
  rectCorners,
  within,
} from "./shape";

export interface RoomShape {
  id: string;
  name: string;
  /** The room, or the box around it when it isn't a rectangle. */
  rect: Rect;
  /** Its corners, when it isn't a rectangle. */
  outline?: Point[] | null;
  /** A swatch name or "#rrggbb"; none for the theme's own colour. */
  color?: string | null;
}

/** A part of a room, like the kitchen of an open-plan room, drawn on its floor. */
export interface ZoneShape extends RoomShape {
  roomId: string;
}

/** Where a room's floor is: a rectangle, or an outline of corners and the box around them. */
export interface Footprint {
  rect: Rect;
  outline?: Point[] | null;
}

/** A room's corners: its outline, or its rectangle's four corners. */
export function cornersOf(room: Footprint): Point[] {
  return room.outline ?? rectCorners(room.rect);
}

/** The footprint some corners make: a plain rectangle when they make one. */
export function footprint(corners: Point[]): Footprint & { outline: Point[] | null } {
  const rect = boxAround(corners);
  return { rect, outline: corners.length === 4 && isBox(corners) ? null : corners.map((p) => ({ x: p.x, y: p.y })) };
}

const asFootprint = (shape: Rect | Footprint): Footprint => ("rect" in shape ? shape : { rect: shape });

export interface Pin {
  /** The furniture this pin stands for. */
  id: string;
  roomId: string;
  /** The zone of the room it stands in, if any. */
  zoneId?: string | null;
  /** It stands where it was put; false for a made-up spot, until it's put somewhere on the plan. */
  placed?: boolean;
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

/** Which way the house is turned (around its middle) and tipped towards you, in degrees. */
export interface Orbit {
  spin: number;
  tilt: number;
}

/** The view from the mockups: turned 45° and tipped 55°. */
export const DEFAULT_ORBIT: Orbit = { spin: -45, tilt: 55 };
/** How far the house can be tipped: from nearly overhead to nearly side-on. */
export const TILT_RANGE: [number, number] = [12, 78];

/** An angle in degrees, brought into (-180, 180]. */
export function wrapAngle(degrees: number): number {
  const a = (((degrees + 180) % 360) + 360) % 360 - 180;
  return a === -180 ? 180 : a;
}

export interface Projector {
  /** 0 is the isometric house, 1 the flat plan seen from above. */
  flat: number;
  /** The turn and tip in use, in radians, already eased towards the flat plan. */
  spin: number;
  tilt: number;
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
 * The camera's angle. By default the house is turned 45° and tilted 55°, as
 * in the mockups (rotateZ(-45deg) rotateX(55deg)), and it can be orbited to
 * other angles; as `flat` goes to 1 it turns and lies down into a plan seen
 * straight from above.
 */
export function projector(flat = 0, orbit: Orbit = DEFAULT_ORBIT): Projector {
  const spin = wrapAngle(orbit.spin) * (1 - flat) * DEG;
  const tilt = orbit.tilt * (1 - flat) * DEG;
  const cs = Math.cos(spin);
  const ss = Math.sin(spin);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  return {
    flat,
    spin,
    tilt,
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
 * Which of a home's levels (lowest first) is the ground floor: the one named
 * for it, or else the lowest one that isn't below ground.
 */
export function groundIndex(levels: Pick<Place, "name">[]): number {
  const named = levels.findIndex((l) => /ground/i.test(l.name));
  if (named >= 0) return named;
  const above = levels.findIndex((l) => !/basement|cellar|underground/i.test(l.name));
  return Math.max(above, 0);
}

/** A level's number from the ground floor, the way a lift shows it: "00", "+01", "−01". */
export function levelCode(index: number, ground: number): string {
  const n = index - ground;
  return n === 0 ? "00" : `${n < 0 ? "\u2212" : "+"}${String(Math.abs(n)).padStart(2, "0")}`;
}

/**
 * A level's rooms drawn into a square of `size` around the origin, every
 * level at the same size. A floor much longer than it is deep (or the other
 * way round) is squeezed to at most `maxRatio` to 1, so it can't stretch the
 * drawing.
 */
export function fitLevel(rooms: RoomShape[], size: number, maxRatio = 2.5): RoomShape[] {
  const all = bounds(rooms);
  if (!all) return [];
  const ratio = Math.min(Math.max(all.w / all.h, 1 / maxRatio), maxRatio);
  const w = ratio >= 1 ? size : size * ratio;
  const h = ratio >= 1 ? size / ratio : size;
  const fit = (p: Point): Point => ({ x: -w / 2 + ((p.x - all.x) / all.w) * w, y: -h / 2 + ((p.y - all.y) / all.h) * h });
  return rooms.map((r) => ({
    ...r,
    rect: {
      ...fit(r.rect),
      w: (r.rect.w / all.w) * w,
      h: (r.rect.h / all.h) * h,
    },
    outline: r.outline?.map(fit) ?? null,
  }));
}

/**
 * Rooms on the plan. Rooms someone placed keep their spot; the rest are
 * lined up below them. With `levelId`, only the rooms on that level (null:
 * rooms of a home without levels).
 */
export function layoutRooms(places: Place[], levelId?: string | null): RoomShape[] {
  const rooms = places.filter((p) => p.kind === "room" && (levelId === undefined || p.levelId === levelId));
  const placed = rooms
    .filter((r) => r.rect)
    .map((r) => ({ id: r.id, name: r.name, rect: r.rect!, outline: r.outline ?? null, color: r.color }));
  const loose = rooms.filter((r) => !r.rect);
  if (loose.length === 0) return placed;

  const right = Math.max(620, ...placed.map((r) => r.rect.x + r.rect.w));
  let x = 0;
  let y = placed.length ? Math.max(...placed.map((r) => r.rect.y + r.rect.h)) : 0;
  const out: RoomShape[] = [...placed];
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

/** How far a made-up spot keeps from the walls, and from the zones it isn't in. */
const STAND_IN_MARGIN = 24;
const STAND_IN_GAP = 12;
const STAND_IN_TRIES = 24;

/**
 * Where a piece of furniture stands: its own spot, or a steady one inside its
 * room. A made-up spot stays off `clear` (the zones of a room it stands in
 * outside of them), so it never looks as if it were in one of them.
 */
export function pinPoint(id: string, pin: Point | null, room: Rect | Footprint, clear: (Rect | Footprint)[] = []): Point {
  if (pin) return pin;
  const { rect, outline } = asFootprint(room);
  const margin = STAND_IN_MARGIN;
  const at = (x: number, y: number) => {
    const spot = { x: rect.x + margin + x * Math.max(0, rect.w - 2 * margin), y: rect.y + margin + y * Math.max(0, rect.h - 2 * margin) };
    return outline ? clampInside(outline, spot, margin) : spot;
  };
  const free = (p: Point) => !clear.some((zone) => pointInRect(p, grow(asFootprint(zone).rect, STAND_IN_GAP)));
  // The first try is the spot it has always had, so furniture clear of the zones stays put.
  for (let n = 0; n < STAND_IN_TRIES; n++) {
    const seed = n === 0 ? id : `${id}:${n}`;
    const spot = at(hash(seed), hash(`${seed}:y`));
    if (free(spot)) return spot;
  }
  // Zones cover most of the floor: a steady pick of the free points on the grid.
  const open: Point[] = [];
  for (let gx = 0; gx <= rect.w; gx += SNAP) {
    for (let gy = 0; gy <= rect.h; gy += SNAP) {
      const p = { x: rect.x + gx, y: rect.y + gy };
      if (free(p) && (!outline || insideOutline(outline, p))) open.push(p);
    }
  }
  return open.length ? open[Math.floor(hash(id) * open.length)] : at(hash(id), hash(`${id}:y`));
}

/**
 * Pins for every piece of furniture in a laid-out room. One without a spot of
 * its own gets one in its zone, or one in its room clear of the room's zones.
 */
export function layoutPins(places: Place[], rooms: RoomShape[], zones: ZoneShape[] = []): Pin[] {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  return places
    .filter((p) => p.kind === "furniture" && p.roomId && byId.has(p.roomId))
    .map((p) => {
      const room = byId.get(p.roomId!)!;
      const zone = p.zoneId ? zoneById.get(p.zoneId) : undefined;
      const clear = zone ? [] : zones.filter((z) => z.roomId === room.id);
      return {
        id: p.id,
        roomId: room.id,
        zoneId: zone?.id ?? null,
        placed: !!p.pin,
        ...pinPoint(p.id, p.pin, zone ?? room, clear),
      };
    });
}

/** The zones drawn on the floors of `rooms`. A zone not yet drawn has no shape, so it's left out. */
export function layoutZones(places: Place[], rooms: RoomShape[]): ZoneShape[] {
  const ids = new Set(rooms.map((r) => r.id));
  return places
    .filter((p) => p.kind === "zone" && p.parentId && ids.has(p.parentId) && p.rect)
    .map((p) => ({ id: p.id, name: p.name, roomId: p.parentId!, rect: p.rect!, outline: p.outline ?? null }));
}

/** Whether a zone's floor lies on its room's. */
export function zoneFits(zone: Rect | Footprint, room: Rect | Footprint): boolean {
  return within(cornersOf(asFootprint(room)), cornersOf(asFootprint(zone)));
}

/** The zone a point is in, of `zones`, if any. */
export function zoneAt(point: Point, zones: ZoneShape[]): ZoneShape | null {
  return zones.find((z) => (z.outline ? insideOutline(z.outline, point) : pointInRect(point, z.rect))) ?? null;
}

const pointInRect = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/**
 * Where a new zone goes in a room: half of it, or a quarter, or less, on the
 * grid and clear of the zones already there. Null when there's no room left.
 */
export function zoneSpot(room: Rect | Footprint, zones: (Rect | Footprint)[]): Rect | null {
  const { rect } = asFootprint(room);
  const sizes: [number, number][] = [
    [rect.w / 2, rect.h],
    [rect.w, rect.h / 2],
    [rect.w / 2, rect.h / 2],
    [rect.w / 3, rect.h / 2],
    [rect.w / 3, rect.h / 3],
    [rect.w / 4, rect.h / 4],
  ];
  for (const [fw, fh] of sizes) {
    const w = Math.max(snap(fw), 40);
    const h = Math.max(snap(fh), 40);
    if (w > rect.w || h > rect.h) continue;
    for (let y = rect.y; y + h <= rect.y + rect.h + 1e-6; y += SNAP) {
      for (let x = rect.x; x + w <= rect.x + rect.w + 1e-6; x += SNAP) {
        const spot = { x, y, w, h };
        if (zoneFits(spot, room) && !zones.some((z) => footprintsOverlap(spot, z))) return spot;
      }
    }
  }
  return null;
}

/** The furniture a place belongs to: itself, or the nearest one above it. */
export function furnitureOf(place: Pick<Place, "id" | "kind" | "ancestors">): string | null {
  if (place.kind === "furniture") return place.id;
  return [...place.ancestors].reverse().find((c) => c.kind === "furniture")?.id ?? null;
}

/** What the map on an item's page looks at. */
export interface ItemMap {
  /** The room or zone the camera moves in on. */
  focus: string | null;
  /** A spot in that room the camera moves in on as closely as on a zone. */
  near: Point | null;
  /** The spot to point out; `placed` is false for furniture standing at a made-up spot. */
  spot: (Point & { roomId: string; placed: boolean }) | null;
}

/**
 * Where the map on an item's page looks: at its furniture (`pins`, the one
 * it's in or on lit), or else the middle of its zone or room. Furniture in a
 * room, outside its zones, is moved in on as closely as a zone, so a big room
 * doesn't keep the camera far out.
 */
export function itemMap(
  item: { roomId: string | null; zoneId: string | null },
  pins: (Pin & { on?: boolean })[],
  rooms: RoomShape[],
  zones: ZoneShape[],
): ItemMap {
  const roomId = item.roomId;
  if (!roomId) return { focus: null, near: null, spot: null };
  const focus = item.zoneId ?? roomId;
  const pin = pins.find((p) => p.on && p.roomId === roomId);
  if (pin) {
    const at = { x: pin.x, y: pin.y };
    return { focus, near: item.zoneId ? null : at, spot: { ...at, roomId, placed: pin.placed !== false } };
  }
  const area = zones.find((z) => z.id === item.zoneId) ?? rooms.find((r) => r.id === roomId);
  if (!area) return { focus, near: null, spot: null };
  const { x, y, w, h } = area.rect;
  const middle = area.outline ? middleOf(area.outline) : { x: x + w / 2, y: y + h / 2 };
  return { focus, near: null, spot: { ...middle, roomId, placed: true } };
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

/** The plan around a spot the camera moves in on: a small zone's worth. */
const NEAR = { w: 160, h: 120 };

/** The area the camera looks at to move in on a spot, as closely as on a small zone. */
export function focusNear(spot: Point, whole: Rect, maxZoom: number): Rect {
  return focusArea({ x: spot.x - NEAR.w / 2, y: spot.y - NEAR.h / 2, ...NEAR }, whole, maxZoom);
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

/**
 * The screen box the camera keeps in view for an area. In the house view it
 * fits the circle around the area rather than its corners, so the house
 * stays the same size while it's orbited, like a model on a turntable; the
 * flat plan fits the area itself.
 */
export function cameraBox(area: Rect, view: Projector, lift = 0, below = 0): ViewBox {
  const fit = screenBox(area, view, lift, below);
  if (view.flat >= 1) return fit;
  const [cx, cy] = view.project(area.x + area.w / 2, area.y + area.h / 2, 0);
  const r = Math.hypot(area.w, area.h) / 2;
  const ct = Math.cos(view.tilt);
  const st = Math.sin(view.tilt);
  const turn = { x: cx - r, y: cy - r * ct - st * lift, w: 2 * r, h: 2 * r * ct + st * (lift + below) };
  const mix = (a: number, b: number) => a + (b - a) * view.flat;
  return { x: mix(turn.x, fit.x), y: mix(turn.y, fit.y), w: mix(turn.w, fit.w), h: mix(turn.h, fit.h) };
}

/**
 * The walls of a floor slab the camera can see, by index (wall i runs from
 * corner i to the next), with the ones facing left of screen in shadow. On a
 * rectangle at the default angle, those are the south (lit) and west
 * (shaded) sides.
 */
export function facingWalls(floor: Point[], view: Projector): { wall: number; shaded: boolean }[] {
  const cs = Math.cos(view.spin);
  const ss = Math.sin(view.spin);
  // A wall shows when stepping out through it comes towards the camera; its
  // normal's sideways direction on screen decides the light.
  return outwardNormals(floor).flatMap((n, wall) =>
    n.x * ss + n.y * cs > 1e-3 ? [{ wall, shaded: n.x * cs - n.y * ss < 0 }] : [],
  );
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

/** The same for rooms of any shape. */
export function footprintsOverlap(a: Rect | Footprint, b: Rect | Footprint): boolean {
  const fa = asFootprint(a);
  const fb = asFootprint(b);
  if (!overlaps(fa.rect, fb.rect)) return false;
  if (!fa.outline && !fb.outline) return true;
  return outlinesOverlap(cornersOf(fa), cornersOf(fb));
}

/** Whether a room would overlap any of `rooms` other than the one with id `except`. */
export function collides(shape: Rect | Footprint, rooms: RoomShape[], except?: string): boolean {
  return rooms.some((room) => room.id !== except && footprintsOverlap(shape, room));
}

/** The rooms a room would overlap, other than the one with id `except`. */
export function overlapping(shape: Rect | Footprint, rooms: RoomShape[], except?: string): RoomShape[] {
  return rooms.filter((room) => room.id !== except && footprintsOverlap(shape, room));
}

/** A point kept inside a room of any shape, `margin` away from its walls. */
export function clampToRoom(point: Point, room: Footprint, margin = 8): Point {
  return room.outline ? clampInside(room.outline, point, margin) : clampPoint(point, room.rect, margin);
}

/** A point kept inside a room, `margin` away from its walls. */
export function clampPoint(point: Point, rect: Rect, margin = 8): Point {
  const inside = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
  return {
    x: inside(point.x, rect.x + margin, rect.x + rect.w - margin),
    y: inside(point.y, rect.y + margin, rect.y + rect.h - margin),
  };
}

/** A width and height on screen, in pixels. */
export interface Size {
  w: number;
  h: number;
}

/** Where a room's name sits in the editor, from the top-left corner of its tile, in pixels. */
export interface NameSpot {
  x: number;
  y: number;
  /** Turned to run up the room. */
  turned: boolean;
  /** Outside the room, above it, where nothing else had room. */
  above: boolean;
}

/**
 * Where a room's name goes in the plan editor so it never covers the resize
 * handles, which sit `grip` pixels either side of the tile's corners and the
 * middles of its edges: the middle of the room when there's space between
 * them; turned along a tall room; off to one side of a long one; and above
 * the room when it's too small for its name.
 */
export function nameSpot(tile: Size, name: Size, grip = 14, pad = 2): NameSpot {
  const { w, h } = tile;
  const handles = [0, w / 2, w].flatMap((x) => [0, h / 2, h].map((y) => ({ x, y }))).filter((p) => p.x !== w / 2 || p.y !== h / 2);
  const fits = (x: number, y: number, turned: boolean) => {
    const half = turned ? { w: name.h / 2, h: name.w / 2 } : { w: name.w / 2, h: name.h / 2 };
    if (x - half.w < pad || x + half.w > w - pad || y - half.h < pad || y + half.h > h - pad) return false;
    return handles.every((p) => Math.abs(p.x - x) >= half.w + grip || Math.abs(p.y - y) >= half.h + grip);
  };
  const tall = h > w;
  const tries: [number, number, boolean][] = [
    [w / 2, h / 2, false],
    ...(tall ? ([[w / 2, h / 2, true]] as [number, number, boolean][]) : []),
    [w / 4, h / 2, false],
    [w / 2, h / 4, false],
  ];
  for (const [x, y, turned] of tries) if (fits(x, y, turned)) return { x, y, turned, above: false };
  return { x: w / 2, y: -grip - pad - name.h / 2, turned: false, above: true };
}

/** A name drawn on the house, as a box on screen, in pixels. */
export interface Label {
  id: string;
  /** Its middle; for a name beside a pin, the middle of its left edge. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Beside a pin, to its right, rather than centred on its spot. */
  side?: boolean;
  /** Lower ranks are placed first and keep their spot. */
  rank: number;
  /** Can be left out when there's nowhere clear to put it. */
  optional?: boolean;
}

/** How far a name moves off its own spot, and whether it's left out. */
export interface LabelSpot {
  dx: number;
  dy: number;
  hidden: boolean;
}

/**
 * Keeps names on the house from covering each other, or the pins in
 * `blocked`. The most important go first and keep their spot; each one
 * after tries its own spot, then above or below it (a name beside a pin
 * also tries the pin's other side), and takes the first that's clear. One
 * with nowhere clear stays put, or is left out if it's optional.
 */
export function declutter(labels: Label[], blocked: Rect[] = [], gap = 3): Map<string, LabelSpot> {
  const placed: Rect[] = [...blocked];
  const out = new Map<string, LabelSpot>();
  const boxAt = (l: Label, dx: number, dy: number): Rect => ({
    x: (l.side ? l.x : l.x - l.w / 2) + dx,
    y: l.y - l.h / 2 + dy,
    w: l.w,
    h: l.h,
  });
  const clear = (box: Rect) =>
    placed.every(
      (p) =>
        box.x + box.w + gap <= p.x || p.x + p.w + gap <= box.x || box.y + box.h + gap <= p.y || p.y + p.h + gap <= box.y,
    );
  const order = labels.map((l, i) => ({ l, i })).sort((a, b) => a.l.rank - b.l.rank || a.i - b.i);
  for (const { l } of order) {
    const step = l.h + gap;
    const tries: [number, number][] = l.side
      ? [
          [0, 0],
          [-(l.w + 20), 0],
          [0, -step],
          [0, step],
          [-(l.w + 20), -step],
          [-(l.w + 20), step],
        ]
      : [
          [0, 0],
          [0, -step],
          [0, step],
          [0, -2 * step],
          [0, 2 * step],
        ];
    const spot = tries.find(([dx, dy]) => clear(boxAt(l, dx, dy)));
    if (spot) {
      placed.push(boxAt(l, ...spot));
      out.set(l.id, { dx: spot[0], dy: spot[1], hidden: false });
    } else if (l.optional) {
      out.set(l.id, { dx: 0, dy: 0, hidden: true });
    } else {
      placed.push(boxAt(l, 0, 0));
      out.set(l.id, { dx: 0, dy: 0, hidden: false });
    }
  }
  return out;
}

/** Where a new room goes: to the right of the others, lined up with the top. */
export function freeSpot(rooms: RoomShape[], size = NEW_ROOM): Rect {
  const area = bounds(rooms);
  if (!area) return { x: 0, y: 0, ...size };
  return { x: snap(area.x + area.w), y: snap(area.y), ...size };
}

// Snapping: a dropped room goes on the grid, and a gentle magnet lines it up
// with a wall or edge it lands just short of. Dotted guide lines show what it
// will line up with before it is let go.

/** Which edges of a room a drag moves: all four for a move, one or two for a resize. */
export interface Edges {
  left: boolean;
  right: boolean;
  top: boolean;
  bottom: boolean;
}

export function movingEdges(handle: Handle | null): Edges {
  if (!handle) return { left: true, right: true, top: true, bottom: true };
  return { left: handle.includes("w"), right: handle.includes("e"), top: handle.includes("n"), bottom: handle.includes("s") };
}

type Axis = "x" | "y";

/** Span of a rectangle on one axis. */
const span = (r: Rect, axis: Axis): [number, number] => (axis === "x" ? [r.x, r.x + r.w] : [r.y, r.y + r.h]);
const across = (axis: Axis): Axis => (axis === "x" ? "y" : "x");
const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** The moving edges on one axis: the low one (left or top) and the high one, or false where it stays. */
function moving(rect: Rect, axis: Axis, edges: Edges): [number | false, number | false] {
  const [lo, hi] = span(rect, axis);
  return axis === "x" ? [edges.left && lo, edges.right && hi] : [edges.top && lo, edges.bottom && hi];
}

/** Whether a moving edge of `rect` already lines up with an edge of another room on this axis. */
export function linedUp(rect: Rect, rooms: RoomShape[], except: string, axis: Axis, edges = movingEdges(null)): boolean {
  const [lo, hi] = moving(rect, axis, edges);
  return rooms.some((room) => {
    if (room.id === except) return false;
    const [olo, ohi] = span(room.rect, axis);
    return [lo, hi].some((edge) => edge !== false && (same(edge, olo) || same(edge, ohi)));
  });
}

/**
 * How far to shift the moving edges on each axis so the nearest one lands on
 * another room's edge, if one is within `reach`; null on an axis where none is.
 * A wall the two rooms would share wins a tie.
 */
export function pullToEdges(rect: Rect, rooms: RoomShape[], except: string, reach: number, edges = movingEdges(null)) {
  const best = (axis: Axis) => {
    const [edgeLo, edgeHi] = moving(rect, axis, edges);
    const [plo, phi] = span(rect, across(axis));
    let pick: { delta: number; wall: boolean } | null = null;
    for (const room of rooms) {
      if (room.id === except) continue;
      const [olo, ohi] = span(room.rect, axis);
      const [oplo, ophi] = span(room.rect, across(axis));
      const facing = Math.min(phi, ophi) > Math.max(plo, oplo);
      const tries: [number | false, number, boolean][] = [
        [edgeLo, ohi, facing],
        [edgeHi, olo, facing],
        [edgeLo, olo, false],
        [edgeHi, ohi, false],
      ];
      for (const [edge, target, wall] of tries) {
        if (edge === false) continue;
        const delta = target - edge;
        if (Math.abs(delta) > reach) continue;
        const closer = !pick || Math.abs(delta) < Math.abs(pick.delta) - 1e-6;
        const tie = pick && Math.abs(Math.abs(delta) - Math.abs(pick.delta)) <= 1e-6 && wall && !pick.wall;
        if (closer || tie) pick = { delta, wall };
      }
    }
    return pick ? pick.delta : null;
  };
  return { dx: best("x"), dy: best("y") };
}

/**
 * The gentle magnet: on each axis where the grid alone doesn't line the room
 * up with anything, how far to shift it from where it was let go so it does,
 * if an edge is within `reach`. Where the grid already lines it up, the
 * person put it there, so the magnet leaves that axis alone (null).
 */
export function magnet(raw: Rect, grid: Rect, rooms: RoomShape[], except: string, reach: number, edges = movingEdges(null)) {
  const pull = pullToEdges(raw, rooms, except, reach, edges);
  return {
    dx: linedUp(grid, rooms, except, "x", edges) ? null : pull.dx,
    dy: linedUp(grid, rooms, except, "y", edges) ? null : pull.dy,
  };
}

/** A dotted line to draw while dragging: a wall the room will share, or an edge it will line up with. */
export interface Guide {
  /** "x" is a vertical line at x = at; "y" a horizontal one at y = at. */
  axis: Axis;
  at: number;
  from: number;
  to: number;
  kind: "wall" | "edge";
  /** For an edge: whether the rooms line up on their low sides (left or top), high sides, or one's low with the other's high. */
  side: "low" | "high" | "mixed";
}

/**
 * The walls `rect` shares with other rooms, and the edges it lines up with,
 * each reaching `margin` past both rooms. Only the edges a drag moves count.
 */
export function guidesFor(rect: Rect, rooms: RoomShape[], except: string, edges = movingEdges(null), margin = 16): Guide[] {
  const guides: Guide[] = [];
  for (const room of rooms) {
    if (room.id === except) continue;
    for (const axis of ["x", "y"] as const) {
      const [lo, hi] = moving(rect, axis, edges);
      const [olo, ohi] = span(room.rect, axis);
      const [plo, phi] = span(rect, across(axis));
      const [oplo, ophi] = span(room.rect, across(axis));
      const facing = Math.min(phi, ophi) > Math.max(plo, oplo);
      const pairs: [number | false, number, Guide["side"], boolean][] = [
        [lo, ohi, "mixed", true],
        [hi, olo, "mixed", true],
        [lo, olo, "low", false],
        [hi, ohi, "high", false],
      ];
      for (const [edge, target, side, meets] of pairs) {
        if (edge === false || !same(edge, target)) continue;
        if (meets && facing) {
          guides.push({ axis, at: target, from: Math.max(plo, oplo), to: Math.min(phi, ophi), kind: "wall", side });
        } else {
          guides.push({ axis, at: target, from: Math.min(plo, oplo) - margin, to: Math.max(phi, ophi) + margin, kind: "edge", side });
        }
      }
    }
  }
  // An edge on the same line as a shared wall runs through the wall's gap,
  // so the two read as one line rather than two side by side.
  const walls = guides.filter((g) => g.kind === "wall");
  for (const g of guides) {
    if (g.kind === "edge" && walls.some((w) => w.axis === g.axis && same(w.at, g.at))) g.side = "mixed";
  }
  return mergeGuides(guides);
}

/**
 * Joins guides of the same kind that run along the same line into one, so
 * overlapping guides draw as one line instead of several out of step.
 */
export function mergeGuides(guides: Guide[]): Guide[] {
  const merged: Guide[] = [];
  for (const g of [...guides].sort((a, b) => a.from - b.from)) {
    const into = merged.find(
      (m) => m.kind === g.kind && m.axis === g.axis && m.side === g.side && same(m.at, g.at) && g.from <= m.to + 0.01,
    );
    if (into) into.to = Math.max(into.to, g.to);
    else merged.push({ ...g });
  }
  return merged;
}
