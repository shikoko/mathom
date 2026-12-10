// Room names on the house sit in two columns at the sides of the stage,
// each joined to its room by a leader line from a marker on the floor,
// like the callouts on a schematic. Rooms left of the house's middle go to
// the left column and the rest to the right, top to bottom, spread over
// the house's height so the lines fan out without crossing.

/** A room's marker on the stage, in pixels, where the camera is headed. */
export interface Anchor {
  id: string;
  x: number;
  y: number;
}

/** Where a room's name goes: its column, and the height its line runs out at. */
export interface RailSpot {
  side: -1 | 1;
  y: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Seg = [number, number, number, number];

/** How far apart names in a column are kept, at least. */
export const RAIL_PITCH = 26;
/** How far past the house's top and bottom markers the names may spread. */
const SPREAD = 80;
/** Room kept clear at the top and bottom of the stage. */
const MARGIN = 24;

/**
 * The line from a marker at (ax, ay) out to a column at x, for a name at
 * height y: at 45° until it's level with the name, then flat out to it. A
 * marker too far below or above runs straight to the column instead.
 */
export function railLine(ax: number, ay: number, side: -1 | 1, x: number, y: number): number[] {
  let ex = ax + side * Math.abs(y - ay);
  if ((side < 0 && ex < x) || (side > 0 && ex > x)) ex = x;
  return [ax, ay, ex, y, x, y];
}

/**
 * Each room's spot in the columns, which sit `rail` pixels in from each
 * side. Markers off the stage get no spot. With `balance`, markers nearest
 * the middle move over to the other column until neither has more than
 * one name over the other, for markers bunched up in one room.
 */
export function layoutRails(
  anchors: Anchor[],
  stage: { w: number; h: number },
  middle: number,
  rail: number,
  balance = false,
): Map<string, RailSpot> {
  const out = new Map<string, RailSpot>();
  const seen = anchors.filter((a) => a.x >= 0 && a.x <= stage.w && a.y >= 0 && a.y <= stage.h);
  if (seen.length === 0) return out;
  const lo = Math.max(MARGIN, Math.min(...seen.map((a) => a.y)) - SPREAD);
  const hi = Math.min(stage.h - MARGIN, Math.max(...seen.map((a) => a.y)) + SPREAD);
  const sides = new Map(seen.map((a) => [a.id, a.x < middle ? -1 : 1]));
  for (let more = count(seen, sides); balance && Math.abs(more) > 1; more = count(seen, sides)) {
    const heavy = Math.sign(more);
    const nearest = seen
      .filter((a) => sides.get(a.id) === heavy)
      .reduce((a, b) => (Math.abs(b.x - middle) < Math.abs(a.x - middle) ? b : a));
    sides.set(nearest.id, -heavy);
  }
  for (const side of [-1, 1] as const) {
    const column = seen.filter((a) => sides.get(a.id) === side).sort((a, b) => a.y - b.y);
    if (column.length === 0) continue;
    const step = Math.max(RAIL_PITCH, (hi - lo) / column.length);
    const first = (lo + hi) / 2 - (step * (column.length - 1)) / 2;
    const ys = column.map((_, i) => first + i * step);
    const x = side < 0 ? rail : stage.w - rail;
    // Sorted top to bottom, lines can still cross or run over another
    // room's marker: swap neighbours for as long as that untangles them.
    const tangles = () => tangled(column, ys, side, x);
    let best = tangles();
    for (let pass = 0; pass < column.length && best > 0; pass++) {
      let better = false;
      for (let i = 0; i + 1 < column.length; i++) {
        [column[i], column[i + 1]] = [column[i + 1], column[i]];
        const n = tangles();
        if (n < best) {
          best = n;
          better = true;
        } else [column[i], column[i + 1]] = [column[i + 1], column[i]];
      }
      if (!better) break;
    }
    column.forEach((a, i) => out.set(a.id, { side, y: ys[i] }));
  }
  return out;
}

/** How many more markers go right than left (negative: more go left). */
function count(anchors: Anchor[], sides: Map<string, number>) {
  return anchors.reduce((n, a) => n + (sides.get(a.id) ?? 0), 0);
}

/** How many times the lines of a column cross each other or run over another room's marker. */
function tangled(column: Anchor[], ys: number[], side: -1 | 1, x: number): number {
  const lines = column.map((a, i) => segments(railLine(a.x, a.y, side, x, ys[i])));
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      for (const a of lines[i]) for (const b of lines[j]) if (crosses(a, b)) n++;
    }
    column.forEach((other, j) => {
      if (j === i) return;
      const mark = { x: other.x - 7, y: other.y - 7, w: 14, h: 14 };
      if (lines[i].some((s) => runsThrough(s, mark))) n++;
    });
  }
  return n;
}

function segments(points: number[]): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i + 3 < points.length; i += 2) out.push([points[i], points[i + 1], points[i + 2], points[i + 3]]);
  return out;
}

function crosses([a, b, c, d]: Seg, [p, q, r, t]: Seg) {
  const turn = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) =>
    Math.sign((x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1));
  return turn(a, b, c, d, p, q) * turn(a, b, c, d, r, t) < 0 && turn(p, q, r, t, a, b) * turn(p, q, r, t, c, d) < 0;
}

function runsThrough([x1, y1, x2, y2]: Seg, box: Box) {
  const steps = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 3));
  for (let i = 0; i <= steps; i++) {
    const x = x1 + ((x2 - x1) * i) / steps;
    const y = y1 + ((y2 - y1) * i) / steps;
    if (x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h) return true;
  }
  return false;
}
