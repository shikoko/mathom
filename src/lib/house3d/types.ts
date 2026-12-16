// What Home gives the 3D house to draw, and what it hears back each frame.

import type { Point } from "../api";
import type { RoomShape, ZoneShape } from "../plan";

export interface Pin3D {
  id: string;
  roomId: string;
  x: number;
  y: number;
  name: string;
  /** Its real size, from its model: across, front to back and tall, in plan units. */
  size?: [number, number, number];
  /** Its model's light copy, and how far it's turned from facing into the room (radians). */
  model?: { url: string; turn: number };
  /** Turned by hand: the way its width runs on the plan (radians). */
  turn?: number;
}

/** A model shown before it's kept: on a piece, or on a spot on a room's floor for a new one. */
export interface Preview3D {
  glb: ArrayBuffer;
  /** The piece it's for; null for a new piece. */
  pin: string | null;
  room: string;
  /** For a new piece: where on the plan. */
  at: Point | null;
  turn: number;
  /** In metres: across, front to back and tall. */
  size: [number, number, number];
  /** It's been kept: when it goes, it stays until the piece's own model takes over. */
  kept: boolean;
}

/** A room's model as kept: its light copy, where its middle is on the plan and how it's turned. */
export interface RoomModel3D {
  room: string;
  url: string;
  at: Point;
  /** Radians, as placed() in models/room.ts turns it. */
  turn: number;
  /** In metres over its floor. */
  ceiling: number;
  /** Its walls, in its own metres round its middle. */
  outline: Point[];
  /** A Gaussian splat scan (light.spz), drawn by Spark, rather than a mesh. */
  splat?: boolean;
}

/** A room's model shown before it's kept, lined up with the room. */
export interface RoomPreview3D extends Omit<RoomModel3D, "url"> {
  /** Its light copy: a GLB, or an SPZ for a splat. */
  light: ArrayBuffer;
  /** It's been kept: when it goes, it stays until the room's own model takes over. */
  kept: boolean;
}

/** A box where a room's model found a piece: middle, size and the way its width runs, on the plan. */
export interface Ghost3D {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  angle: number;
}

/** Drawn over a room's model in its set: its walls, the drawn room's (when they differ), and pieces it found. */
export interface Overlay3D {
  room: string;
  outline: Point[];
  at: Point;
  turn: number;
  /** The drawn room's walls too: the model doesn't match them. */
  drawn: boolean;
  ghosts: Ghost3D[];
}

export interface Level3D {
  id: string;
  rooms: RoomShape[];
  zones: ZoneShape[];
  pins: Pin3D[];
  /** Rooms with a model. */
  roomModels?: RoomModel3D[];
  /** Where rooms' models have their pieces. */
  pieceBoxes?: PieceBox3D[];
}

/** Where a room's model has a piece: a box in the model's own metres, round its middle, on its floor. */
export interface PieceBox3D {
  pin: string;
  room: string;
  /** In the room's look (a splat) rather than its shape (a mesh). */
  splat: boolean;
  x: number;
  z: number;
  /** The way its width runs, in radians, as the model's outline turns. */
  angle: number;
  /** In metres: along its width, front to back, and tall. */
  w: number;
  d: number;
  h: number;
}

/** Where a room, zone or piece of furniture is on the canvas. */
export interface Anchor3D {
  id: string;
  x: number;
  y: number;
  /** In front of the camera and on the canvas. */
  seen: boolean;
}

export interface Frame3D {
  anchors: Map<string, Anchor3D>;
  /** Nothing is moving: the camera is where it's headed. */
  settled: boolean;
  /** A room is open as a set, or opening. */
  open: boolean;
  /** The house is being turned by hand from afar, or a set zoomed: names stay put and their lines follow. */
  turning: boolean;
  /** How close the camera is coming to the set on show (zoom.ts): 1 as framed, or with no set. */
  zoom: number;
  /** The room on show has a splat scan, loaded, to look around inside. */
  scan: boolean;
  /** Inside the room on show's scan. */
  inside: boolean;
}
