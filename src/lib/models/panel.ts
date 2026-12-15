// What the panel a 3D model comes in through is about, and what models need
// from Home's plan.

import type { ModelFacts, ModelKind, Point, StagedModel } from "../api";
import type { FoundPiece } from "./read";
import type { Fit } from "./room";

/** What a model is for. */
export type ModelTarget =
  /** A piece of furniture: its first model, or a new one. */
  | { kind: "piece"; id: string }
  /** A new piece standing on this spot. */
  | { kind: "floor"; room: string; at: Point }
  /** Dropped on a room from afar: the room itself, one of its pieces, or a new one. */
  | { kind: "room"; room: string }
  /** Dropped off the rooms: a new room, made from its model, on a level ("" for a home without levels). */
  | { kind: "new-room"; level: string };

/** A model read and made light, waiting to be kept. */
export interface Incoming {
  staged: StagedModel;
  /** Its light copy: a GLB, or a splat's SPZ (facts.kind). */
  light: ArrayBuffer;
  facts: ModelFacts;
  /** A room's: the pieces it names. */
  pieces: FoundPiece[];
}

/** A piece a room's model found: the room's piece it is (null for a new one), and whether to take it. */
export interface Found {
  piece: FoundPiece;
  pin: string | null;
  take: boolean;
}

/** What models need from Home's plan. */
export interface ModelHouse {
  /** A room's corners on the plan. */
  corners(room: string): Point[];
  /** The furniture standing in a room. */
  pieces(room: string): { id: string; name: string }[];
  roomOf(piece: string): string | null;
  /** Where a new piece goes in a room when it has no spot of its own. */
  spotOf(room: string): Point;
  /** The zone of a room a spot is in, if any. */
  zoneAt(room: string, at: Point): string | null;
  /** Why a room can't have these corners, or null when it can. */
  whyNot(room: string, corners: Point[]): string | null;
  reshape(room: string, corners: Point[]): void;
  /**
   * Makes a room on a level, a spare spot found for it: `corners` are round
   * its model's middle. Its id, and where on the plan that middle went.
   */
  addRoom(name: string | null, level: string, corners: Point[]): Promise<{ id: string; at: Point }>;
}

export interface Panel {
  target: ModelTarget;
  /** For a model dropped on a room: the piece it's for, or null for a new one. */
  piece: string | null;
  /** The model is of the whole room (the room's own, or a new room). */
  whole: boolean;
  /** A new piece's or room's name. */
  name: string;
  /** Where a new piece stands, when it's not where the file was dropped. */
  spot: Point | null;
  /** The piece or room made for the model, once it's kept. */
  made: string | null;
  /** Nothing yet, reading the file, ready to keep, keeping it, kept (the panel's gone; the house catches up). */
  step: "empty" | "reading" | "ready" | "saving" | "kept";
  incoming: Incoming | null;
  /** Which way up it's been stood (see models/read.ts). */
  upright: number;
  /** A piece's: turned from facing into the room; a new room's: turned on the plan. Radians. */
  turn: number;
  /** A room's model: the ways it lines up with the drawn room, best first, and the one it's shown at. */
  fits: Fit[];
  fit: Fit | null;
  /** The model doesn't match the drawn room: give the room the model's shape. */
  reshape: boolean;
  /** A room's look, lined up with the room's shape scan rather than its drawing. */
  toShape: boolean;
  /** A room's model: the pieces it found. */
  found: Found[];
  error: string | null;
}

/** Which of a room's two scans shows (its shape or its look), and the rooms that show their shape. */
export interface ScanShows {
  shows(room: string): ModelKind;
  show(room: string, kind: ModelKind): void;
  readonly shapesShown: string[];
}
