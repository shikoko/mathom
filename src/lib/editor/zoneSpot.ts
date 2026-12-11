// Where a new zone goes in its room: on a free part of the floor.

import type { Rect } from "../api";
import { SNAP, asFootprint, cornersOf, footprintsOverlap, type Footprint, snap, zoneFits } from "../plan";
import { inside, polygonArea } from "../shape";

/** The narrowest a new zone is made: two grid squares. */
export const MIN_ZONE = SNAP * 2;

type Shape = Rect | Footprint;

/**
 * Where a new zone goes in a room, on the grid and clear of the zones
 * already there: half of it, or a quarter, or less. When what's left of the
 * floor is an odd shape, like the hallway between the zones of a scanned
 * house, it's the biggest box that fits there, up to half the room. Null
 * when no free floor is two squares across.
 */
export function zoneSpot(room: Shape, zones: Shape[]): Rect | null {
  return evenSpot(room, zones) ?? biggestFree(room, zones);
}

const isFree = (spot: Rect, room: Shape, zones: Shape[]) =>
  zoneFits(spot, room) && !zones.some((z) => footprintsOverlap(spot, z));

/** Half the room, a quarter of it or less, at the first spot where that fits. */
function evenSpot(room: Shape, zones: Shape[]): Rect | null {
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
        if (isFree(spot, room, zones)) return spot;
      }
    }
  }
  return null;
}

/**
 * The biggest box of free grid squares in the room, at least MIN_ZONE each
 * way, cut down to half the room's floor along its longer side.
 */
function biggestFree(room: Shape, zones: Shape[]): Rect | null {
  const { rect } = asFootprint(room);
  const corners = cornersOf(asFootprint(room));
  const x0 = Math.ceil(rect.x / SNAP) * SNAP;
  const y0 = Math.ceil(rect.y / SNAP) * SNAP;
  const cols = Math.floor((rect.x + rect.w - x0) / SNAP + 1e-6);
  const rows = Math.floor((rect.y + rect.h - y0) / SNAP + 1e-6);
  const least = MIN_ZONE / SNAP;
  // How many free squares stand one above the other, down to each square of the row.
  const tall = new Array<number>(cols).fill(0);
  let best: Rect | null = null;
  for (let r = 0; r < rows; r++) {
    const y = y0 + r * SNAP;
    for (let c = 0; c < cols; c++) {
      const cell = { x: x0 + c * SNAP, y, w: SNAP, h: SNAP };
      const free = inside(corners, { x: cell.x + SNAP / 2, y: y + SNAP / 2 }) && isFree(cell, room, zones);
      tall[c] = free ? tall[c] + 1 : 0;
    }
    // Every run of columns, as tall as its shortest: the biggest box ending on this row.
    for (let from = 0; from < cols; from++) {
      let h = Infinity;
      for (let to = from; to < cols && tall[to] >= least; to++) {
        h = Math.min(h, tall[to]);
        const w = to - from + 1;
        if (w < least || (best && w * h * SNAP * SNAP <= best.w * best.h)) continue;
        best = { x: x0 + from * SNAP, y: y + SNAP - h * SNAP, w: w * SNAP, h: h * SNAP };
      }
    }
  }
  return best && halfAtMost(best, polygonArea(corners) / 2);
}

/** A box cut down along its longer side to `area`, staying at least MIN_ZONE across. */
function halfAtMost(box: Rect, area: number): Rect {
  if (box.w * box.h <= area) return box;
  if (box.w >= box.h) return { ...box, w: Math.max(MIN_ZONE, Math.floor(area / box.h / SNAP) * SNAP) };
  return { ...box, h: Math.max(MIN_ZONE, Math.floor(area / box.w / SNAP) * SNAP) };
}
