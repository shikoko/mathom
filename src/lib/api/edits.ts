// Mirrors of what the UI sends to add and change places, in
// crates/core/src/edits.rs.

import type { PlaceKind, Point, Rect } from "./types";

export interface NewPlace {
  parentId: string | null;
  kind: PlaceKind;
  name: string;
  /**
   * Order among its siblings; the ones from there on move up by one. For
   * levels it is height: higher positions are further up. Defaults to last.
   */
  position?: number;
}

/** Where a place sits on the floor plan. */
export interface PlanInput {
  /** Rooms. */
  rect?: Rect;
  /** Rooms that aren't rectangles: their corners. The rectangle becomes the box around them. */
  outline?: Point[] | null;
  /** Furniture. */
  pin?: Point;
}

export interface PlaceChanges {
  name?: string;
  parentId?: string;
}

/** One change in `editPlaces`: any of a new name, a new parent and a new spot on the plan. */
export interface PlaceEdit {
  id: string;
  name?: string;
  parentId?: string;
  plan?: PlanInput;
}
