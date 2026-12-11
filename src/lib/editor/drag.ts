// The floor-plan editor's rules for dragging a room or a zone: where it lands,
// what it lines up with and is pulled onto, and whether it can go there. The
// house draws what these say; nothing here touches the screen.

import type { Point, Rect } from "../api";
import { nameList } from "../format";
import {
  type Footprint,
  type Handle,
  type RoomShape,
  type ZoneShape,
  cornersOf,
  footprint,
  moveRect,
  overlapping,
  resizeRect,
  snap,
  zoneFits,
} from "../plan";
import {
  distanceToWalls,
  isSimple,
  moveCorner,
  moveCornerSquare,
  moveWallAt,
  nearestWall,
  outwardNormals,
  rectCorners,
  translate,
  withoutFolds,
} from "../shape";

/** The rooms and zones on the plan: what a room or zone is checked against. */
export interface Floor {
  rooms: RoomShape[];
  zones: ZoneShape[];
}

/** A corner, or a wall (from corner `wall` to the next), grabbed to reshape a room. */
export type Grip = { corner: number } | { wall: number };

export interface RoomDrag {
  kind: "room";
  id: string;
  /**
   * Moving the whole room (null), or resizing a rectangle the usual way:
   * both go through the grid, the magnet and the guides.
   */
  handle: Handle | null;
  /** Otherwise a corner or wall being dragged, which reshapes the room. */
  grip: Grip | null;
  /** A corner dragged with its walls kept square. */
  square: boolean;
  from: Rect;
  /** Where the room is drawn: right under the pointer, off the grid. */
  rect: Rect;
  fromCorners: Point[];
  /** Its corners as drawn, for a reshape, and where the wall being dragged is among them. */
  corners: Point[];
  wall: number | null;
  start: Point;
  dx: number;
  dy: number;
  moved: boolean;
  /** For a zone, its room. */
  parent: RoomShape | null;
  /** The rooms, or zones of the same room, it would overlap if dropped now. */
  blocked: RoomShape[];
  /** Its walls would cross each other if dropped now. */
  crossed: boolean;
  /** A zone that would stick out of its room if dropped now. */
  outside: boolean;
  /** A room's zones that wouldn't fit in it if dropped now. */
  strays: ZoneShape[];
  /** How far the magnet would shift it on each axis, if at all, when let go. */
  pull: { dx: number | null; dy: number | null };
  /**
   * Floor being added or taken away: its squares, where the brush was
   * last, squares it went over that couldn't change yet, and why not.
   */
  paint: {
    cells: Set<string>;
    erase: boolean;
    last: Point;
    pending: Set<string>;
    why: string | null;
    /** Another room or zone the press was on, picked if this turns out to be a click that changed nothing. */
    other: string | null;
    /** How far the pointer has gone from where it was pressed, in pixels. */
    travel: number;
  } | null;
}

export interface PinDrag {
  kind: "pin";
  id: string;
  room: Footprint;
  from: Point;
  point: Point;
  start: Point;
  moved: boolean;
}

export type Drag = RoomDrag | PinDrag;

/** A room or zone, and a zone's own room: what to check it against. */
export type Canvas = Pick<RoomDrag, "id" | "parent">;

/** On a rectangle, the walls and corners in the order rectCorners gives them. */
export const RECT_WALLS: Handle[] = ["n", "e", "s", "w"];
export const RECT_CORNERS: Handle[] = ["nw", "ne", "se", "sw"];

/** A room or a zone, by id. */
export const areaOf = (floor: Floor, id: string | null): RoomShape | ZoneShape | undefined =>
  id ? (floor.rooms.find((r) => r.id === id) ?? floor.zones.find((z) => z.id === id)) : undefined;
export const zonesOf = (floor: Floor, roomId: string) => floor.zones.filter((z) => z.roomId === roomId);
/** A zone's room; null for a room. */
const parentOf = (floor: Floor, area: RoomShape): RoomShape | null =>
  "roomId" in area ? (floor.rooms.find((r) => r.id === (area as ZoneShape).roomId) ?? null) : null;

export function roomDrag(floor: Floor, room: RoomShape, handle: Handle | null, grip: Grip | null, square: boolean, start: Point): RoomDrag {
  const corners = cornersOf(room);
  return {
    kind: "room",
    id: room.id,
    handle,
    grip,
    square,
    from: room.rect,
    rect: room.rect,
    fromCorners: corners,
    corners,
    wall: grip && "wall" in grip ? grip.wall : null,
    start,
    dx: 0,
    dy: 0,
    moved: false,
    parent: parentOf(floor, room),
    blocked: [],
    crossed: false,
    outside: false,
    strays: [],
    pull: { dx: null, dy: null },
    paint: null,
  };
}

export const canvasOf = (floor: Floor, area: RoomShape): Canvas => ({ id: area.id, parent: parentOf(floor, area) });
/** What a dragged room or zone can't overlap: the other rooms, or its room's other zones. */
export const peers = (floor: Floor, d: Canvas): RoomShape[] =>
  (d.parent ? zonesOf(floor, d.parent.id) : floor.rooms).filter((r) => r.id !== d.id);
/** What it lines up with and is pulled onto: those, and a zone's own room. */
export const neighbours = (floor: Floor, d: Canvas): RoomShape[] => (d.parent ? [...peers(floor, d), d.parent] : peers(floor, d));
/** Whether it can't be dropped where it is. */
export const stuck = (d: RoomDrag) => d.blocked.length > 0 || d.crossed || d.outside || d.strays.length > 0;

/** Why a room or zone can't go where it's dragged, for its name tag. */
export function warning(d: RoomDrag): string {
  if (d.crossed) return "Walls cross";
  if (d.outside) return `Keep it in ${d.parent?.name}`;
  if (d.blocked.length > 0) return `Overlaps ${nameList(d.blocked.map((r) => r.name))}`;
  return `${nameList(d.strays.map((z) => z.name))} wouldn't fit`;
}

/** Whether some corners are a fine spot for a room or zone: walls not crossing, nothing overlapped, zones in their room. */
export function check(floor: Floor, area: RoomShape, corners: Point[]) {
  const crossed = !isSimple(corners);
  const fp = footprint(corners);
  const parent = parentOf(floor, area);
  const others = (parent ? zonesOf(floor, parent.id) : floor.rooms).filter((r) => r.id !== area.id);
  return {
    crossed,
    blocked: crossed ? [] : overlapping(fp, others, area.id),
    outside: !crossed && !!parent && !zoneFits(fp, parent),
    strays: crossed || parent ? [] : zonesOf(floor, area.id).filter((z) => !zoneFits(z, fp)),
  };
}

/** The room dragged by (dx, dy), on the grid, or off it with a step of 0. */
export const dragged = (d: RoomDrag, dx: number, dy: number, step?: number) =>
  d.handle ? resizeRect(d.from, d.handle, dx, dy, step) : moveRect(d.from, dx, dy, step);

/** Where a dragged room lands: on the grid, or on the edge the magnet pulls it to. */
export function landing(d: RoomDrag): Rect {
  const grid = dragged(d, d.dx, d.dy);
  if (d.pull.dx === null && d.pull.dy === null) return grid;
  const pulled = dragged(d, d.dx + (d.pull.dx ?? 0), d.dy + (d.pull.dy ?? 0), 0);
  const x = d.pull.dx !== null ? pulled : grid;
  const y = d.pull.dy !== null ? pulled : grid;
  return { x: x.x, w: x.w, y: y.y, h: y.h };
}

/** Leaves a point where it is: a reshape right under the pointer. */
export const same = (p: Point) => p;

/**
 * A reshape: the corners with the grip moved by (dx, dy), with `fit`
 * putting the moved part in place, and where the dragged wall ends up.
 */
export function reshaped(d: RoomDrag, dx: number, dy: number, fit: (p: Point) => Point): { corners: Point[]; wall: number | null } {
  const from = d.fromCorners;
  const grip = d.grip!;
  if ("corner" in grip) {
    const at = from[grip.corner];
    const to = fit({ x: at.x + dx, y: at.y + dy });
    const corners = d.square ? moveCornerSquare(from, grip.corner, to.x - at.x, to.y - at.y) : moveCorner(from, grip.corner, to);
    return { corners, wall: null };
  }
  const n = outwardNormals(from)[grip.wall];
  const by = dx * n.x + dy * n.y;
  const a = from[grip.wall];
  // A wall square to the plan lands on the grid; a slanted one moves in grid steps.
  if (Math.abs(n.x) < 1e-9) return moveWallAt(from, grip.wall, fit({ x: 0, y: a.y + by * n.y }).y * n.y - a.y * n.y);
  if (Math.abs(n.y) < 1e-9) return moveWallAt(from, grip.wall, fit({ x: a.x + by * n.x, y: 0 }).x * n.x - a.x * n.x);
  return moveWallAt(from, grip.wall, fit === same ? by : snap(by));
}

/**
 * Where a dragged corner lands: on another room's corner or wall when it's
 * let go within `reach` of one, so slanted walls can meet; otherwise on the grid.
 */
export function cornerLanding(floor: Floor, d: RoomDrag, p: Point, reach: number): Point {
  let best: { at: Point; distance: number } | null = null;
  for (const room of neighbours(floor, d)) {
    for (const c of cornersOf(room)) {
      const distance = Math.hypot(c.x - p.x, c.y - p.y);
      if (distance <= reach && (!best || distance < best.distance)) best = { at: c, distance };
    }
  }
  if (best) return best.at;
  // Onto a wall, at the grid's point on it if there is one, so a corner
  // slid along a wall square to the plan still lands on the grid.
  const grid = { x: snap(p.x), y: snap(p.y) };
  let wallOf: Point[] | null = null;
  for (const room of neighbours(floor, d)) {
    const wall = nearestWall(cornersOf(room), p);
    if (wall.distance <= reach && (!best || wall.distance < best.distance)) [best, wallOf] = [wall, cornersOf(room)];
  }
  if (!best || !wallOf) return grid;
  return distanceToWalls(wallOf, grid) < 1e-6 ? grid : best.at;
}

/** Where a dragged room's corners are drawn: right under the pointer. */
export function drawnCorners(d: RoomDrag): Point[] {
  if (d.grip || d.paint) return d.corners;
  if (d.handle) return rectCorners(d.rect);
  return translate(d.fromCorners, d.rect.x - d.from.x, d.rect.y - d.from.y);
}

/** Where they land when let go, with the magnet reaching `reach`. */
export function landingCorners(floor: Floor, d: RoomDrag, reach: number): Point[] {
  if (d.paint) return d.corners;
  if (d.grip) return withoutFolds(reshaped(d, d.dx, d.dy, (p) => cornerLanding(floor, d, p, reach)).corners);
  const r = landing(d);
  return d.handle ? rectCorners(r) : translate(d.fromCorners, r.x - d.from.x, r.y - d.from.y);
}

/**
 * A dragged corner let free (`free`) or kept square. A room with an outline
 * keeps its corner grip; a rectangle's corner switches between resizing it
 * and reshaping it.
 */
export function freeOrSquare(d: RoomDrag, free: boolean, shaped: boolean) {
  const corner = d.grip && "corner" in d.grip ? d.grip.corner : d.handle ? RECT_CORNERS.indexOf(d.handle) : -1;
  if (corner < 0) return;
  if (shaped) d.square = !free;
  else if (free && d.handle) Object.assign(d, { handle: null, grip: { corner }, square: false, corners: d.fromCorners });
  else if (!free && d.grip) Object.assign(d, { handle: RECT_CORNERS[corner], grip: null, rect: d.from });
}

/** Whether two lists of corners are the same. */
export const unchanged = (a: Point[], b: Point[]) =>
  a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i].x) < 1e-9 && Math.abs(p.y - b[i].y) < 1e-9);
