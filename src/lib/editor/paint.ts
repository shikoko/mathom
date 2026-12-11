// Painting floor on and off a room or zone, a brush of grid squares at a time.

import type { Point } from "../api";
import { nameList } from "../format";
import { SNAP, cornersOf } from "../plan";
import { brushCells, holesIn, inside, outlineOfCells, pieceToKeep, withoutSlivers } from "../shape";
import { type Canvas, type Floor, type RoomDrag, areaOf, check, peers, zonesOf } from "./drag";

/** The grid squares a room is made of, and the brush, two of them across. */
export const CELL = SNAP;
export const BRUSH = SNAP * 2;

/** Why floor can't be taken from the middle of a room. */
export const HOLE = "Rooms can't have holes: start at a wall";

/** The brush's top-left corner for a point: on the grid, the brush as near centred on it as it goes. */
export const brushAt = (p: Point): Point => ({
  x: Math.round((p.x - BRUSH / 2) / CELL) * CELL,
  y: Math.round((p.y - BRUSH / 2) / CELL) * CELL,
});

const middleOfCell = (key: string): Point => {
  const [x, y] = key.split(",").map(Number);
  return { x: x + CELL / 2, y: y + CELL / 2 };
};

/** Whether a square may be painted on: not in another room (or zone), and a zone's inside its room. */
function paintable(floor: Floor, c: Canvas, key: string) {
  const m = middleOfCell(key);
  if (c.parent && !inside(cornersOf(c.parent), m)) return false;
  return !peers(floor, c).some((r) => inside(cornersOf(r), m));
}

/** Whether a square must stay: under one of a room's zones. */
const kept = (floor: Floor, c: Canvas, key: string) =>
  !c.parent && zonesOf(floor, c.id).some((z) => inside(cornersOf(z), middleOfCell(key)));

/**
 * What a brush does: the squares after it and their outline (null when
 * nothing changed), the squares it couldn't change yet, and why not.
 */
export type Painted = { cells: Set<string>; outline: Point[] | null; left: string[]; why: string | null };

/**
 * Some squares added to a room or zone, or taken away: all at once, or
 * failing that, one at a time while any will go. Adding floor round
 * empty floor fills it in too. Taking floor away also takes the strips
 * one square wide it leaves along a wall, and any piece it cuts off: the
 * piece with the zones stays, or the biggest.
 */
export function painted(floor: Floor, c: Canvas, cells: Set<string>, keys: string[], erase: boolean): Painted {
  const area = areaOf(floor, c.id);
  const nothing = (why: string | null): Painted => ({ cells, outline: null, left: [], why });
  if (!area) return nothing(null);
  const others = peers(floor, c);
  let want: string[];
  if (erase) {
    const mine = keys.filter((k) => cells.has(k));
    want = mine.filter((k) => !kept(floor, c, k));
    if (want.length === 0) {
      const under = zonesOf(floor, c.id).filter((z) => mine.some((k) => inside(cornersOf(z), middleOfCell(k))));
      if (under.length === 0) return nothing(null);
      return nothing(`Under ${nameList(under.map((z) => z.name))}: move ${under.length > 1 ? "them" : "it"} first`);
    }
  } else {
    const fresh = keys.filter((k) => !cells.has(k));
    want = fresh.filter((k) => paintable(floor, c, k));
    if (want.length === 0) {
      const there = others.filter((r) => fresh.some((k) => inside(cornersOf(r), middleOfCell(k))));
      if (there.length > 0) return nothing(`${nameList(there.map((r) => r.name))} ${there.length > 1 ? "are" : "is"} in the way`);
      return nothing(fresh.length > 0 && c.parent ? `Keep it inside ${c.parent.name}` : null);
    }
  }
  // Floor under zones stays, and so do strips that were thin already.
  const zoneCells = new Set(erase ? [...cells].filter((k) => kept(floor, c, k)) : []);
  const solid = withoutSlivers(cells, CELL);
  const stays = new Set([...zoneCells, ...[...cells].filter((k) => !solid.has(k))]);
  const attempt = (from: Set<string>, some: string[]): { cells: Set<string>; outline: Point[] } | { why: string } => {
    let next = new Set(from);
    for (const k of some) {
      if (erase) next.delete(k);
      else next.add(k);
    }
    if (!erase) {
      const closed = holesIn(next, CELL);
      const there = others.filter((r) => closed.some((k) => inside(cornersOf(r), middleOfCell(k))));
      if (there.length > 0) return { why: `Would close in ${nameList(there.map((r) => r.name))}` };
      if (closed.some((k) => !paintable(floor, c, k))) return { why: `Keep it inside ${c.parent?.name ?? "its room"}` };
      for (const k of closed) next.add(k);
    }
    if (erase) {
      const piece = pieceToKeep(withoutSlivers(next, CELL, stays), CELL, zoneCells);
      if (!piece) {
        const zoneNames = nameList(zonesOf(floor, c.id).map((z) => z.name));
        return { why: zoneCells.size > 0 ? `Would cut ${zoneNames} apart` : `Can't take all of ${area.name}` };
      }
      next = piece;
    }
    const outline = outlineOfCells(next, CELL);
    if (!outline) {
      if (!erase && (pieceToKeep(next, CELL)?.size ?? 0) < next.size) return { why: `Not touching ${area.name}` };
      return { why: erase ? HOLE : "Would only touch at a corner" };
    }
    const found = check(floor, area, outline);
    if (found.blocked.length > 0) return { why: `Overlaps ${nameList(found.blocked.map((r) => r.name))}` };
    if (found.outside) return { why: `Keep it inside ${c.parent?.name ?? "its room"}` };
    if (found.strays.length > 0) return { why: `${nameList(found.strays.map((z) => z.name))} wouldn't fit` };
    if (found.crossed) return { why: "Walls would cross" };
    return { cells: next, outline };
  };
  const whole = attempt(cells, want);
  if ("cells" in whole) return { ...whole, left: [], why: null };
  let now = cells;
  let outline: Point[] | null = null;
  let left = want;
  let progress = true;
  while (progress && left.length > 0) {
    progress = false;
    for (const k of left) {
      if (now.has(k) !== erase) continue;
      const one = attempt(now, [k]);
      if ("cells" in one) [now, outline, progress] = [one.cells, one.outline, true];
    }
    left = left.filter((k) => now.has(k) === erase);
  }
  return { cells: now, outline, left, why: outline ? null : whole.why };
}

/** Why the brush, put down at its corner `at`, couldn't paint on the area as it is. */
export const brushWhy = (floor: Floor, c: Canvas, cells: Set<string>, at: Point, erase: boolean) =>
  painted(floor, c, cells, brushCells(at.x, at.y, BRUSH, CELL), erase).why;

/**
 * The brush put down at a point. Squares it went over earlier that
 * couldn't change then are tried again once something has: so a stroke
 * from the middle of a room out to a wall takes all it went over.
 */
export function stamp(floor: Floor, d: RoomDrag, p: Point) {
  const paint = d.paint;
  if (!paint) return;
  const corner = brushAt(p);
  const done = painted(floor, d, paint.cells, brushCells(corner.x, corner.y, BRUSH, CELL), paint.erase);
  paint.why = done.why;
  for (const k of done.left) paint.pending.add(k);
  if (!done.outline) return;
  let { cells, outline } = done;
  if (paint.pending.size > 0) {
    const again = painted(floor, d, cells, [...paint.pending], paint.erase);
    paint.pending = new Set(again.left);
    if (again.outline) [cells, outline] = [again.cells, again.outline];
  }
  paint.cells = cells;
  d.corners = outline;
}

/** The brush dragged from where it was to `to`, put down every half square on the way. */
export function paintTo(floor: Floor, d: RoomDrag, to: Point) {
  const paint = d.paint!;
  const from = paint.last;
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (CELL / 2)));
  for (let i = 1; i <= steps; i++) stamp(floor, d, { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
  paint.last = to;
}
