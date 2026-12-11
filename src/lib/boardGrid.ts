// Home's board in pixels: a fixed grid of cells (see widgets.ts) that
// stretches with the window, and where widgets are drawn on it.

import { COLS, ROWS, WIDGETS, shrinkClear, type Cells, type Corner, type WidgetKind } from "./widgets";

/** Space between cells, in pixels. */
export const GAP = 12;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The board's grid at a size in pixels. */
export class Grid {
  readonly cellW: number;
  readonly cellH: number;

  constructor(width: number, height: number) {
    this.cellW = Math.max((width - GAP * (COLS - 1)) / COLS, 1);
    this.cellH = Math.max((height - GAP * (ROWS - 1)) / ROWS, 1);
  }

  /** Where some cells are, from the board's top left. */
  box(c: Cells): Box {
    return {
      left: c.x * (this.cellW + GAP),
      top: c.y * (this.cellH + GAP),
      width: c.w * this.cellW + (c.w - 1) * GAP,
      height: c.h * this.cellH + (c.h - 1) * GAP,
    };
  }

  /** A distance in pixels as a whole number of cells across and down. */
  steps(dx: number, dy: number): [number, number] {
    return [Math.round(dx / (this.cellW + GAP)), Math.round(dy / (this.cellH + GAP))];
  }

  /**
   * A widget at `from` drawn while one of its corners is dragged (dx, dy):
   * following the pointer, but no smaller or bigger than it can be.
   */
  resizing(kind: WidgetKind, from: Cells, corner: Corner, dx: number, dy: number): Box {
    const at = this.box(from);
    const lo = this.box({ ...from, ...WIDGETS[kind].min });
    const hi = this.box({ ...from, ...WIDGETS[kind].max });
    const west = corner.includes("w");
    const north = corner.includes("n");
    const width = Math.min(Math.max(at.width + (west ? -dx : dx), lo.width), hi.width);
    const height = Math.min(Math.max(at.height + (north ? -dy : dy), lo.height), hi.height);
    return {
      left: west ? at.left + at.width - width : at.left,
      top: north ? at.top + at.height - height : at.top,
      width,
      height,
    };
  }

  /**
   * Where a widget going back to the gallery, as another comes in at
   * `coming`, says so: the middle of the part of it still showing, from its
   * own top left. Null when none of it shows.
   */
  tagIn(widget: Cells, coming: Cells | null): { left: number; top: number } | null {
    const seen = coming ? shrinkClear(widget, coming, { w: 1, h: 1 }) : widget;
    if (!seen) return null;
    const tile = this.box(widget);
    const part = this.box(seen);
    return { left: part.left - tile.left + part.width / 2, top: part.top - tile.top + part.height / 2 };
  }
}
