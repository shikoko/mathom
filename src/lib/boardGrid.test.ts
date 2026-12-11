import { describe, expect, it } from "vitest";
import { GAP, Grid } from "./boardGrid";

// 12 cells of 88 across and 8 of 60 down, with the gaps between them.
const grid = new Grid(12 * 88 + 11 * GAP, 8 * 60 + 7 * GAP);

describe("the board's grid", () => {
  it("shares the board out between its cells", () => {
    expect(grid.cellW).toBe(88);
    expect(grid.cellH).toBe(60);
  });

  it("never makes a cell smaller than a pixel", () => {
    const tiny = new Grid(0, 0);
    expect(tiny.cellW).toBe(1);
    expect(tiny.cellH).toBe(1);
  });

  it("finds cells from the top left, with the gaps inside them", () => {
    expect(grid.box({ x: 0, y: 0, w: 1, h: 1 })).toEqual({ left: 0, top: 0, width: 88, height: 60 });
    expect(grid.box({ x: 2, y: 1, w: 3, h: 2 })).toEqual({
      left: 200,
      top: 72,
      width: 3 * 88 + 2 * GAP,
      height: 2 * 60 + GAP,
    });
  });

  it("counts a drag in whole cells, to the nearest", () => {
    expect(grid.steps(0, 0)).toEqual([0, 0]);
    expect(grid.steps(49, 35)).toEqual([0, 0]);
    expect(grid.steps(51, 37)).toEqual([1, 1]);
    expect(grid.steps(-210, -150)).toEqual([-2, -2]);
  });
});

describe("resizing a widget", () => {
  const from = { x: 4, y: 2, w: 3, h: 2 };
  const at = grid.box(from);

  it("follows the pointer from the corner held", () => {
    const box = grid.resizing("totals", from, "se", 40, 20);
    expect(box).toEqual({ left: at.left, top: at.top, width: at.width + 40, height: at.height + 20 });
  });

  it("keeps the opposite corner where it was when a top or left corner moves", () => {
    const box = grid.resizing("totals", from, "nw", -30, -10);
    expect(box.left + box.width).toBe(at.left + at.width);
    expect(box.top + box.height).toBe(at.top + at.height);
    expect(box.width).toBe(at.width + 30);
    expect(box.height).toBe(at.height + 10);
  });

  it("gets no smaller than the widget can be", () => {
    // Totals is at least 2 cells across and 1 down.
    const box = grid.resizing("totals", from, "se", -1000, -1000);
    expect(box.width).toBe(grid.box({ x: 0, y: 0, w: 2, h: 1 }).width);
    expect(box.height).toBe(grid.cellH);
  });

  it("gets no bigger than the widget can be", () => {
    // And at most 6 across and 3 down.
    const box = grid.resizing("totals", from, "sw", -1000, 1000);
    const most = grid.box({ x: 0, y: 0, w: 6, h: 3 });
    expect(box.width).toBe(most.width);
    expect(box.height).toBe(most.height);
    expect(box.left + box.width).toBe(at.left + at.width);
  });
});

describe("the tag on a widget going back to the gallery", () => {
  const widget = { x: 0, y: 0, w: 4, h: 2 };

  it("sits in its middle when nothing covers it", () => {
    const box = grid.box(widget);
    expect(grid.tagIn(widget, null)).toEqual({ left: box.width / 2, top: box.height / 2 });
  });

  it("moves to the part still showing when another widget comes over it", () => {
    // The newcomer covers the right half, so the tag moves into the left.
    const tag = grid.tagIn(widget, { x: 2, y: 0, w: 2, h: 2 });
    const left = grid.box({ x: 0, y: 0, w: 2, h: 2 });
    expect(tag).toEqual({ left: left.width / 2, top: left.height / 2 });
  });

  it("is left out when none of the widget shows", () => {
    expect(grid.tagIn(widget, { x: 0, y: 0, w: 6, h: 3 })).toBeNull();
  });
});
