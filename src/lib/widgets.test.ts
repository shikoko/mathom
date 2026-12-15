import { describe, expect, it } from "vitest";
import {
  COLS,
  DEFAULT_BOARD,
  ROWS,
  WIDGETS,
  bestWay,
  checkBoard,
  firstFree,
  fits,
  makeWay,
  moveCells,
  overlaps,
  resizeCells,
  shrinkClear,
  spotFor,
  type Widget,
} from "./widgets";

describe("the widget grid", () => {
  it("starts with a board where nothing overlaps", () => {
    for (const [i, a] of DEFAULT_BOARD.entries()) {
      expect(fits(a, DEFAULT_BOARD.filter((_, j) => j !== i))).toBe(true);
    }
    expect(DEFAULT_BOARD[0].kind).toBe("house");
  });

  it("lets widgets touch but not overlap", () => {
    const a = { x: 0, y: 0, w: 2, h: 2 };
    expect(overlaps(a, { x: 2, y: 0, w: 1, h: 1 })).toBe(false);
    expect(overlaps(a, { x: 1, y: 1, w: 2, h: 2 })).toBe(true);
  });

  it("keeps widgets on the board", () => {
    expect(fits({ x: COLS - 2, y: 0, w: 3, h: 1 }, [])).toBe(false);
    expect(fits({ x: 0, y: ROWS - 1, w: 1, h: 2 }, [])).toBe(false);
    expect(moveCells({ x: 10, y: 6, w: 2, h: 2 }, 5, 5)).toEqual({ x: 10, y: 6, w: 2, h: 2 });
    expect(moveCells({ x: 1, y: 1, w: 2, h: 2 }, -4, 1)).toEqual({ x: 0, y: 2, w: 2, h: 2 });
  });

  it("finds the first free spot, reading like a page", () => {
    const house = { x: 0, y: 0, w: 9, h: 8 };
    expect(firstFree(3, 2, [house])).toEqual({ x: 9, y: 0, w: 3, h: 2 });
    expect(firstFree(4, 1, [house])).toBeNull();
  });

  it("adds a widget at its smallest when its usual size won't fit", () => {
    const board = [{ x: 0, y: 0, w: 10, h: 8 }];
    expect(spotFor("ending", board)).toEqual({ x: 10, y: 0, w: 2, h: 2 });
    expect(spotFor("value", [{ x: 0, y: 0, w: 11, h: 8 }])).toBeNull();
  });

  it("resizes from a corner, keeping the opposite corner and the limits", () => {
    const totals = WIDGETS.totals;
    const at = { x: 4, y: 2, w: 3, h: 2 };
    expect(resizeCells(at, "se", 1, 1, totals)).toEqual({ x: 4, y: 2, w: 4, h: 3 });
    expect(resizeCells(at, "nw", -1, 0, totals)).toEqual({ x: 3, y: 2, w: 4, h: 2 });
    expect(resizeCells(at, "nw", -5, -5, totals)).toEqual({ x: 1, y: 1, w: 6, h: 3 });
    expect(resizeCells(at, "nw", 5, 5, totals)).toEqual({ x: 5, y: 3, w: 2, h: 1 });
    expect(resizeCells(at, "se", 9, 9, totals)).toEqual({ x: 4, y: 2, w: 6, h: 3 });
    expect(resizeCells({ x: 10, y: 0, w: 2, h: 1 }, "ne", 4, 0, totals)).toEqual({ x: 10, y: 0, w: 2, h: 1 });
  });

  it("checks a saved board", () => {
    expect(checkBoard(null)).toEqual(DEFAULT_BOARD);
    expect(checkBoard([{ kind: "totals", x: 0, y: 0, w: 3, h: 2 }])).toEqual(DEFAULT_BOARD);
    const saved = [
      { kind: "house", x: 0, y: 0, w: 8, h: 8 },
      { kind: "house", x: 8, y: 0, w: 4, h: 4 },
      { kind: "clock", x: 8, y: 0, w: 2, h: 2 },
      { kind: "items", x: 8, y: 0, w: 9, h: 1 },
      { kind: "rooms", x: 7, y: 0, w: 2, h: 1 },
    ];
    expect(checkBoard(saved)).toEqual([
      { kind: "house", x: 0, y: 0, w: 8, h: 8 },
      { kind: "items", x: 8, y: 0, w: 3, h: 1 },
    ]);
  });
});

describe("making room on a full board", () => {
  const board = (): Widget[] => DEFAULT_BOARD.map((w) => ({ ...w }));

  it("shrinks a widget to the biggest part left clear, if it's still big enough", () => {
    const house = { x: 0, y: 0, w: 9, h: 8 };
    expect(shrinkClear(house, { x: 6, y: 0, w: 3, h: 3 }, WIDGETS.house.min)).toEqual({ x: 0, y: 0, w: 6, h: 8 });
    expect(shrinkClear(house, { x: 0, y: 6, w: 9, h: 2 }, WIDGETS.house.min)).toEqual({ x: 0, y: 0, w: 9, h: 6 });
    // Renewals is 3 wide and at least 2 tall: a 3 × 2 block in its middle leaves nothing big enough.
    expect(shrinkClear({ x: 9, y: 2, w: 3, h: 3 }, { x: 9, y: 3, w: 3, h: 2 }, WIDGETS.renewals.min)).toBeNull();
  });

  it("sends back what can't shrink, and never the house", () => {
    const way = makeWay("gaps", { x: 9, y: 2, w: 3, h: 3 }, board())!;
    expect(way.removed).toEqual(["renewals"]);
    expect(way.shrunk).toEqual([]);
    expect(way.widgets.find((w) => w.kind === "gaps")).toEqual({ kind: "gaps", x: 9, y: 2, w: 3, h: 3 });
    // Over the middle of the house, nothing big enough is left of it.
    const tiny = [{ kind: "house" as const, x: 0, y: 0, w: 4, h: 3 }];
    expect(makeWay("gaps", { x: 1, y: 0, w: 3, h: 3 }, tiny)).toBeNull();
    expect(makeWay("gaps", { x: 10, y: 0, w: 3, h: 3 }, board())).toBeNull();
  });

  it("leaves a board where nothing overlaps", () => {
    for (const kind of ["gaps", "warranties", "heatmap", "items"] as const) {
      const way = bestWay(kind, board())!;
      for (const [i, a] of way.widgets.entries()) {
        expect(fits(a, way.widgets.filter((_, j) => j !== i))).toBe(true);
        expect(a.w).toBeGreaterThanOrEqual(WIDGETS[a.kind].min.w);
        expect(a.h).toBeGreaterThanOrEqual(WIDGETS[a.kind].min.h);
      }
    }
  });

  it("first offers the spot that sends nothing back and leaves no holes", () => {
    const way = bestWay("gaps", board())!;
    expect(way.removed).toEqual([]);
    expect(way.at).toEqual({ x: 9, y: 1, w: 3, h: 2 });
    expect(way.widgets.find((w) => w.kind === "house")).toEqual({ kind: "house", x: 0, y: 0, w: 9, h: 8 });
    expect(way.shrunk.sort()).toEqual(["renewals", "totals"]);
  });

  it("makes the house smaller when nothing else can give way", () => {
    const way = bestWay("warranties", board())!;
    expect(way.removed).toEqual([]);
    expect(way.shrunk).toEqual(["house"]);
    expect(way.at.w * way.at.h).toBeGreaterThanOrEqual(12);
  });
});
