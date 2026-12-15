// Home is a board of widgets on a fixed grid, like a phone's home screen:
// 12 columns by 8 rows that stretch with the window, so a layout fits any
// window the same way. Widgets take whole cells and never overlap. The
// house is one of them, the biggest by default, and can't be taken away.

export const COLS = 12;
export const ROWS = 8;

export type WidgetKind =
  | "house"
  | "totals"
  | "items"
  | "value"
  | "rooms"
  | "ending"
  | "recent"
  | "warranties"
  | "rediscover"
  | "byroom"
  | "heatmap"
  | "gaps"
  | "insurance"
  | "renewals"
  | "yearahead"
  | "dueathome"
  | "nextup";

/** The gallery's sections, in the order it shows them. */
export const GROUPS = ["Home", "Things", "Dates", "Money", "To do"] as const;
export type WidgetGroup = (typeof GROUPS)[number];

/** A spot on the grid, in cells. */
export interface Cells {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Widget extends Cells {
  kind: WidgetKind;
}

export interface WidgetSpec {
  name: string;
  about: string;
  group: WidgetGroup;
  /** The size it's added at. */
  size: { w: number; h: number };
  min: { w: number; h: number };
  max: { w: number; h: number };
}

/** In the order the gallery shows them, section by section. */
export const WIDGETS: Record<WidgetKind, WidgetSpec> = {
  house: {
    name: "House",
    about: "Your home's plan, a level at a time.",
    group: "Home",
    size: { w: 9, h: 8 },
    min: { w: 4, h: 3 },
    max: { w: COLS, h: ROWS },
  },
  totals: {
    name: "Totals",
    about: "How many things you own, what they're worth, and how many rooms hold them.",
    group: "Things",
    size: { w: 3, h: 2 },
    min: { w: 2, h: 1 },
    max: { w: 6, h: 3 },
  },
  ending: {
    name: "Ending soon",
    about: "Warranties that run out in the next 90 days.",
    group: "Dates",
    size: { w: 3, h: 3 },
    min: { w: 2, h: 2 },
    max: { w: 6, h: ROWS },
  },
  recent: {
    name: "Recently added",
    about: "The last things you added.",
    group: "Things",
    size: { w: 3, h: 3 },
    min: { w: 2, h: 2 },
    max: { w: 6, h: ROWS },
  },
  items: {
    name: "Items",
    about: "How many things you own.",
    group: "Things",
    size: { w: 2, h: 1 },
    min: { w: 1, h: 1 },
    max: { w: 3, h: 2 },
  },
  value: {
    name: "Total value",
    about: "What everything you own cost, all together.",
    group: "Money",
    size: { w: 2, h: 1 },
    min: { w: 2, h: 1 },
    max: { w: 3, h: 2 },
  },
  rooms: {
    name: "Rooms",
    about: "How many rooms your home has.",
    group: "Home",
    size: { w: 2, h: 1 },
    min: { w: 1, h: 1 },
    max: { w: 3, h: 2 },
  },
  warranties: {
    name: "Warranties ahead",
    about: "Every warranty that ends in the year ahead, on a line from today.",
    group: "Dates",
    size: { w: 6, h: 2 },
    min: { w: 4, h: 2 },
    max: { w: COLS, h: 4 },
  },
  rediscover: {
    name: "Rediscover",
    about: "Your things with a photo, one at a time, and a new handful every day.",
    group: "Things",
    size: { w: 3, h: 3 },
    min: { w: 2, h: 2 },
    max: { w: 6, h: 6 },
  },
  byroom: {
    name: "Value by room",
    about: "What the things in each room cost. Point at a room to find it on the house.",
    group: "Home",
    size: { w: 3, h: 3 },
    min: { w: 3, h: 2 },
    max: { w: 6, h: ROWS },
  },
  heatmap: {
    name: "Room heatmap",
    about: "The plan of a level, each room lit by how many things it holds, what they cost, or how many lack a photo.",
    group: "Home",
    size: { w: 4, h: 3 },
    min: { w: 3, h: 2 },
    max: { w: 8, h: 6 },
  },
  gaps: {
    name: "Fill the gaps",
    about: "How many things have a photo, a receipt, a price and a place, and what to add next.",
    group: "To do",
    size: { w: 3, h: 3 },
    min: { w: 3, h: 2 },
    max: { w: 6, h: 4 },
  },
  renewals: {
    name: "Renewals",
    about: "The next passports, policies and services to renew, off the departures board.",
    group: "Dates",
    size: { w: 3, h: 3 },
    min: { w: 3, h: 2 },
    max: { w: 6, h: ROWS },
  },
  yearahead: {
    name: "Year ahead",
    about: "Every renewal in the year ahead, on a line from today, the ones that need you lit.",
    group: "Dates",
    size: { w: 6, h: 2 },
    min: { w: 4, h: 2 },
    max: { w: COLS, h: 4 },
  },
  dueathome: {
    name: "Due at home",
    about: "The rooms that keep the papers for what needs renewing, lit on the plan.",
    group: "Dates",
    size: { w: 4, h: 3 },
    min: { w: 3, h: 2 },
    max: { w: 8, h: 6 },
  },
  nextup: {
    name: "Next up",
    about: "The next renewal that needs you, and a button to say it's done.",
    group: "Dates",
    size: { w: 3, h: 3 },
    min: { w: 2, h: 2 },
    max: { w: 4, h: 4 },
  },
  insurance: {
    name: "For insurance",
    about: "What it would cost to replace everything, and how much of it receipts could prove.",
    group: "Money",
    size: { w: 3, h: 2 },
    min: { w: 3, h: 2 },
    max: { w: 6, h: 3 },
  },
};

export const KINDS = Object.keys(WIDGETS) as WidgetKind[];

/** A first look that keeps today's balance: the house, and the rest down the right. */
export const DEFAULT_BOARD: Widget[] = [
  { kind: "house", x: 0, y: 0, w: 9, h: 8 },
  { kind: "totals", x: 9, y: 0, w: 3, h: 2 },
  { kind: "renewals", x: 9, y: 2, w: 3, h: 3 },
  { kind: "recent", x: 9, y: 5, w: 3, h: 3 },
];

export function overlaps(a: Cells, b: Cells): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function onBoard(c: Cells): boolean {
  return c.x >= 0 && c.y >= 0 && c.w >= 1 && c.h >= 1 && c.x + c.w <= COLS && c.y + c.h <= ROWS;
}

/** Whether `c` can go on the board beside `others` (leave out the widget being moved). */
export function fits(c: Cells, others: Cells[]): boolean {
  return onBoard(c) && !others.some((o) => overlaps(c, o));
}

/** The first free spot for a widget of this size, reading the board like a page. */
export function firstFree(w: number, h: number, others: Cells[]): Cells | null {
  for (let y = 0; y + h <= ROWS; y++) {
    for (let x = 0; x + w <= COLS; x++) {
      if (fits({ x, y, w, h }, others)) return { x, y, w, h };
    }
  }
  return null;
}

/**
 * Where a new widget goes: the first spot that takes it at its usual size,
 * or failing that at its smallest. Null when the board is too full.
 */
export function spotFor(kind: WidgetKind, others: Cells[]): Cells | null {
  const { size, min } = WIDGETS[kind];
  return firstFree(size.w, size.h, others) ?? firstFree(min.w, min.h, others);
}

/** Moving by whole cells, kept on the board. */
export function moveCells(c: Cells, dx: number, dy: number): Cells {
  return {
    ...c,
    x: Math.min(Math.max(c.x + dx, 0), COLS - c.w),
    y: Math.min(Math.max(c.y + dy, 0), ROWS - c.h),
  };
}

export type Corner = "nw" | "ne" | "sw" | "se";

/**
 * Resizing by whole cells from a corner: the opposite corner stays put, and
 * the size stays within what the widget allows and on the board.
 */
export function resizeCells(c: Cells, corner: Corner, dw: number, dh: number, spec: WidgetSpec): Cells {
  const west = corner.includes("w");
  const north = corner.includes("n");
  const right = c.x + c.w;
  const bottom = c.y + c.h;
  const roomW = west ? right : COLS - c.x;
  const roomH = north ? bottom : ROWS - c.y;
  const w = Math.min(Math.max(c.w + (west ? -dw : dw), spec.min.w), spec.max.w, roomW);
  const h = Math.min(Math.max(c.h + (north ? -dh : dh), spec.min.h), spec.max.h, roomH);
  return { x: west ? right - w : c.x, y: north ? bottom - h : c.y, w, h };
}

/**
 * A saved board, checked: unknown or repeated widgets are dropped, sizes
 * kept within their limits, and anything that no longer fits is left out.
 * The house is always there; without room for it, the board starts over.
 */
export function checkBoard(saved: unknown): Widget[] {
  if (!Array.isArray(saved)) return DEFAULT_BOARD.map((w) => ({ ...w }));
  const board: Widget[] = [];
  for (const raw of saved) {
    const w = raw as Partial<Widget>;
    if (!w || typeof w.kind !== "string" || !(w.kind in WIDGETS)) continue;
    if (board.some((b) => b.kind === w.kind)) continue;
    const spec = WIDGETS[w.kind];
    const cells = {
      x: Math.round(Number(w.x)),
      y: Math.round(Number(w.y)),
      w: Math.min(Math.max(Math.round(Number(w.w)), spec.min.w), spec.max.w),
      h: Math.min(Math.max(Math.round(Number(w.h)), spec.min.h), spec.max.h),
    };
    if (Object.values(cells).some((n) => !Number.isFinite(n))) continue;
    if (fits(cells, board)) board.push({ kind: w.kind, ...cells });
  }
  if (!board.some((w) => w.kind === "house")) return DEFAULT_BOARD.map((w) => ({ ...w }));
  return board;
}

// Making room. When there's no free spot for a new widget, it can still go
// where others are: each widget it lands on makes way, shrinking to the
// biggest part of itself left clear if that's still a size it allows, and
// otherwise going back to the gallery. The house can only shrink.

/** A board with room made for one more widget, and what that cost the others. */
export interface Way {
  kind: WidgetKind;
  at: Cells;
  /** The whole board with the new widget on it. */
  widgets: Widget[];
  /** Widgets that get smaller to make room. */
  shrunk: WidgetKind[];
  /** Widgets that go back to the gallery. */
  removed: WidgetKind[];
  /** Cells the other widgets give up. */
  lost: number;
}

function overlapArea(a: Cells, b: Cells): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The biggest part of `c` that stays clear of `block` and is still at least `min`. */
export function shrinkClear(c: Cells, block: Cells, min: { w: number; h: number }): Cells | null {
  const parts: Cells[] = [
    { x: c.x, y: c.y, w: block.x - c.x, h: c.h },
    { x: block.x + block.w, y: c.y, w: c.x + c.w - (block.x + block.w), h: c.h },
    { x: c.x, y: c.y, w: c.w, h: block.y - c.y },
    { x: c.x, y: block.y + block.h, w: c.w, h: c.y + c.h - (block.y + block.h) },
  ].filter((p) => p.w >= min.w && p.h >= min.h);
  parts.sort((a, b) => b.w * b.h - a.w * a.h);
  return parts[0] ?? null;
}

/** Puts `kind` at `at` and has whatever it lands on make way. Null where the house can't. */
export function makeWay(kind: WidgetKind, at: Cells, widgets: Widget[]): Way | null {
  if (!onBoard(at)) return null;
  const out: Widget[] = [];
  const shrunk: WidgetKind[] = [];
  const removed: WidgetKind[] = [];
  let lost = 0;
  for (const w of widgets) {
    if (w.kind === kind) continue;
    if (!overlaps(w, at)) {
      out.push({ ...w });
      continue;
    }
    const part = shrinkClear(w, at, WIDGETS[w.kind].min);
    if (part) {
      out.push({ kind: w.kind, ...part });
      shrunk.push(w.kind);
      lost += w.w * w.h - part.w * part.h;
    } else if (w.kind === "house") {
      return null;
    } else {
      removed.push(w.kind);
      lost += w.w * w.h;
    }
  }
  out.push({ kind, ...at });
  return { kind, at, widgets: out, shrunk, removed, lost };
}

/**
 * What a way costs, so the cheapest can be offered first. Sending a widget
 * back costs most, then leaving holes nothing fills, then making the house
 * smaller, then the new widget being smaller than usual, then every cell
 * and every widget the others give up.
 */
export function cost(way: Way, widgets: Widget[]): number {
  const { size } = WIDGETS[way.kind];
  const area = way.at.w * way.at.h;
  const taken = widgets.reduce((n, w) => n + (w.kind === way.kind ? 0 : overlapArea(w, way.at)), 0);
  const holes = Math.max(0, way.lost - taken);
  const before = widgets.find((w) => w.kind === "house");
  const after = way.widgets.find((w) => w.kind === "house");
  const house = before && after ? before.w * before.h - after.w * after.h : 0;
  const usual = size.w * size.h;
  return (
    way.removed.length * 10000 +
    holes * 3 +
    house * 2 +
    Math.max(0, usual - area) * 4 +
    Math.abs(usual - area) * 0.5 +
    way.lost +
    way.shrunk.length * 2
  );
}

/** The cheapest way to put `kind` on the board, at any size it allows. Null when there's none. */
export function bestWay(kind: WidgetKind, widgets: Widget[]): Way | null {
  const { min, max } = WIDGETS[kind];
  let best: Way | null = null;
  let bestCost = Infinity;
  for (let w = max.w; w >= min.w; w--) {
    for (let h = max.h; h >= min.h; h--) {
      for (let y = 0; y + h <= ROWS; y++) {
        for (let x = 0; x + w <= COLS; x++) {
          const way = makeWay(kind, { x, y, w, h }, widgets);
          if (!way) continue;
          const c = cost(way, widgets);
          if (c < bestCost) [best, bestCost] = [way, c];
        }
      }
    }
  }
  return best;
}
