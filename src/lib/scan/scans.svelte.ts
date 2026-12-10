// 3D scans as Home sees them: the ones kept, and the panel that brings a new
// one in. A piece's scan can come from tapping "+ Scan" on it in a room, or
// from a file dropped on it, on the floor (a new piece there) or on a room
// from afar (which piece is it?). A room's scan, dropped on the room or in
// it, lines up with the room as it's drawn and brings the pieces it found;
// dropped off the rooms, or on an empty Home, it makes its room.

import { api, errorMessage, type ModelFacts, type PlaceModel, type Point, type StagedModel } from "../api";
import { app } from "../app.svelte";
import { METRE } from "../house3d/set";
import { clampInside } from "../shape";
import { fileNameOf, isModelFile, nameFromFile } from "./files";
import type { FoundPiece, ReadScan } from "./model";
import {
  cornersOnPlan,
  fitOutline,
  foundOnPlan,
  looksLikeRoom,
  MATCHES,
  matchFound,
  nextFit,
  overlapOf,
  roomNameFromFile,
  type Fit,
} from "./room";

/** What a scan is for. */
export type ScanTarget =
  /** A piece of furniture: its first scan, or a new one. */
  | { kind: "piece"; id: string }
  /** A new piece standing on this spot. */
  | { kind: "floor"; room: string; at: Point }
  /** Dropped on a room from afar: the room itself, one of its pieces, or a new one. */
  | { kind: "room"; room: string }
  /** Dropped off the rooms: a new room, made from its scan, on a level ("" for a home without levels). */
  | { kind: "new-room"; level: string };

/** A scan read and made light, waiting to be kept. */
export interface Incoming {
  staged: StagedModel;
  glb: ArrayBuffer;
  facts: ModelFacts;
  /** A room's: the pieces it names. */
  pieces: FoundPiece[];
}

/** A piece a room's scan found: the room's piece it is (null for a new one), and whether to take it. */
export interface Found {
  piece: FoundPiece;
  pin: string | null;
  take: boolean;
}

/** What scans need from Home's plan. */
export interface ScanHouse {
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
   * its scan's middle. Its id, and where on the plan that middle went.
   */
  addRoom(name: string | null, level: string, corners: Point[]): Promise<{ id: string; at: Point }>;
}

export interface Panel {
  target: ScanTarget;
  /** For a scan dropped on a room: the piece it's for, or null for a new one. */
  piece: string | null;
  /** The scan is of the whole room (the room's own, or a new room). */
  whole: boolean;
  /** A new piece's or room's name. */
  name: string;
  /** Where a new piece stands, when it's not where the file was dropped. */
  spot: Point | null;
  /** The piece or room made for the scan, once it's kept. */
  made: string | null;
  /** Nothing yet, reading the file, ready to keep, keeping it, kept (the panel's gone; the house catches up). */
  step: "empty" | "reading" | "ready" | "saving" | "kept";
  incoming: Incoming | null;
  /** Which way up it's been stood (see scan/model.ts). */
  upright: number;
  /** A piece's: turned from facing into the room; a new room's: turned on the plan. Radians. */
  turn: number;
  /** A room's scan: the ways it lines up with the drawn room, best first, and the one it's shown at. */
  fits: Fit[];
  fit: Fit | null;
  /** The scan doesn't match the drawn room: give the room the scan's shape. */
  reshape: boolean;
  /** A room's scan: the pieces it found. */
  found: Found[];
  error: string | null;
}

const QUARTER = Math.PI / 2;
const TURN = Math.PI * 2;
const inPlan = (outline: Point[]) => outline.map((q) => ({ x: q.x * METRE, y: q.y * METRE }));

class Scans {
  /** Every piece's and room's scan, by place. */
  models = $state.raw<Record<string, PlaceModel>>({});
  panel = $state<Panel | null>(null);
  /** Room scans being made into rooms, one after another. */
  making = $state<{ done: number; of: number; file: string } | null>(null);
  /** Home's plan, set while Home shows. */
  house: ScanHouse | null = null;
  private read: ReadScan | null = null;
  private ticket = 0;

  async load() {
    try {
      this.models = Object.fromEntries((await api.models()).map((m) => [m.placeId, m]));
    } catch (error) {
      app.fail(error);
    }
  }

  /** The piece the panel is about, if it's one that exists. */
  get piece(): string | null {
    const p = this.panel;
    if (!p || p.whole) return null;
    return p.target.kind === "piece" ? p.target.id : p.target.kind === "room" ? p.piece : null;
  }

  /** The room whose own scan the panel is about, if it's one that exists. */
  get room(): string | null {
    const p = this.panel;
    return p?.whole && p.target.kind === "room" ? p.target.room : null;
  }

  /**
   * Opens the panel for a piece, a spot, a room or a new room; with a file,
   * starts reading it. For a room, `piece` is the one it seems to be (null
   * for a new one), `spot` where a new one would stand, and `whole` says
   * it's for the room itself.
   */
  open(target: ScanTarget, more: { path?: string; piece?: string | null; spot?: Point | null; whole?: boolean } = {}) {
    this.discard();
    const whole = target.kind === "new-room" || (target.kind === "room" && !!more.whole);
    const id = target.kind === "piece" ? target.id : whole && target.kind === "room" ? target.room : null;
    const kept = id ? this.models[id] : undefined;
    this.panel = {
      target,
      piece: more.piece ?? null,
      whole,
      name: "",
      spot: more.spot ?? null,
      made: null,
      step: "empty",
      incoming: null,
      upright: 0,
      turn: kept && !whole ? kept.turn : 0,
      fits: [],
      fit: null,
      reshape: false,
      found: [],
      error: null,
    };
    if (more.path) void this.use(more.path);
  }

  close() {
    this.discard();
    this.panel = null;
  }

  /** Lets go of a scan that was read but not kept. */
  private discard() {
    this.ticket++;
    this.read = null;
    const staged = this.panel?.incoming?.staged;
    if (staged && this.panel?.step !== "saving" && this.panel?.step !== "kept") void api.discardStagedModel(staged.id).catch(() => {});
  }

  async choose() {
    const path = await api.pickModelFile();
    if (path) await this.use(path);
  }

  /** Reads a scan file and makes its light copy. */
  async use(path: string) {
    const p = this.panel;
    if (!p) return;
    if (!isModelFile(path)) {
      p.error = `${fileNameOf(path)} isn't a 3D scan. Export the scan as GLB, glTF, OBJ or USDZ.`;
      return;
    }
    this.discard();
    const ticket = this.ticket;
    Object.assign(p, { step: "reading", incoming: null, upright: 0, fits: [], fit: null, found: [], reshape: false, error: null });
    try {
      const staged = await api.stageModel(path);
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      const folder = staged.path.slice(0, Math.max(staged.path.lastIndexOf("/"), staged.path.lastIndexOf("\\")) + 1);
      const model = await import("./model");
      const read = await model.readScan(api.fileUrl(staged.path), staged.fileName, (rel) => api.fileUrl(folder + rel));
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      // A room's scan dropped on its room, or anywhere in it, is the room's.
      if (p.target.kind !== "new-room" && looksLikeRoom(model.sizeOf(read))) this.toRoom(p);
      if (p.whole) p.name ||= roomNameFromFile(path) ?? "";
      else if (p.target.kind !== "piece") p.name ||= nameFromFile(path) ?? "";
      this.read = read;
      await this.make(p, staged, ticket);
    } catch (error) {
      if (ticket !== this.ticket) return;
      Object.assign(p, { step: "empty", incoming: null, error: `Couldn't read ${fileNameOf(path)}. ${errorMessage(error)}` });
    }
  }

  /** Takes the panel's scan as its room's own. */
  private toRoom(p: Panel) {
    const t = p.target;
    const room = t.kind === "piece" ? this.house?.roomOf(t.id) : t.kind === "new-room" ? null : t.room;
    if (!room) return;
    if (t.kind === "piece") p.piece = t.id;
    p.target = { kind: "room", room };
    p.whole = true;
  }

  /** Makes the light copy, as a room's or a piece's, and lines a room's up with its room. */
  private async make(p: Panel, staged: StagedModel, ticket: number) {
    const model = await import("./model");
    const light = await model.makeLight(this.read!, p.upright, p.whole);
    if (ticket !== this.ticket || this.panel !== p) return;
    p.incoming = { staged, glb: light.glb, facts: light.facts, pieces: light.pieces };
    this.lineUp(p);
    p.step = "ready";
  }

  /** A room's scan: how it lines up with the room drawn for it, and which of its pieces the scan found. */
  private lineUp(p: Panel) {
    const outline = p.incoming?.facts.outline;
    const room = p.whole && p.target.kind === "room" ? p.target.room : null;
    p.reshape = false;
    if (!p.whole || !outline || !p.incoming) {
      Object.assign(p, { fits: [], fit: null, found: [] });
      return;
    }
    const pieces = p.incoming.pieces;
    const pins = room && this.house ? matchFound(pieces, this.house.pieces(room)) : pieces.map(() => null);
    p.found = pieces.map((piece, i) => ({ piece, pin: pins[i], take: true }));
    p.fits = room && this.house ? fitOutline(inPlan(outline), this.house.corners(room)) : [];
    p.fit = p.fits[0] ?? null;
  }

  /** For a scan dropped on a room: the room itself ("room"), one of its pieces, or a new piece (null). */
  async takeAs(which: "room" | string | null) {
    const p = this.panel;
    if (!p || p.target.kind !== "room" || p.step === "reading" || p.step === "saving") return;
    const whole = which === "room";
    if (!whole) p.piece = which;
    if (whole === p.whole) return;
    p.whole = whole;
    const staged = p.incoming?.staged;
    if (!staged || !this.read) return;
    if (!whole) p.name ||= nameFromFile(staged.fileName) ?? "";
    p.step = "reading";
    try {
      await this.make(p, staged, this.ticket);
    } catch (error) {
      if (this.panel !== p) return;
      Object.assign(p, { step: "ready", error: errorMessage(error) });
    }
  }

  /** Stands a scan that came in lying down the next way up. */
  async standUp() {
    const p = this.panel;
    const read = this.read;
    if (!p?.incoming || !read || p.step !== "ready") return;
    const ticket = this.ticket;
    const model = await import("./model");
    const upright = (p.upright + 1) % model.UPRIGHTS;
    try {
      const light = await model.makeLight(read, upright, p.whole);
      if (ticket !== this.ticket || this.panel !== p || !p.incoming) return;
      p.upright = upright;
      p.incoming = { ...p.incoming, glb: light.glb, facts: light.facts, pieces: light.pieces };
      p.error = null;
      this.lineUp(p);
    } catch (error) {
      if (this.panel === p) p.error = errorMessage(error);
    }
  }

  /** A quarter turn; a kept scan stays turned. A room's scan turns to where it next lines up with its room. */
  async turn() {
    const p = this.panel;
    if (!p) return;
    const room = this.room;
    if (room && p.fit) {
      p.fit = nextFit(p.fits, p.fit.turn) ?? p.fit;
      return;
    }
    const kept = room ? this.models[room] : this.piece ? this.models[this.piece] : undefined;
    if (room && kept?.outline && p.step === "empty") {
      if (!this.house) return;
      const fit = nextFit(fitOutline(inPlan(kept.outline), this.house.corners(room)), kept.turn);
      if (!fit) return;
      return this.save(() => api.placeModel(room, { x: fit.x, y: fit.y }, fit.turn));
    }
    p.turn = (p.turn + QUARTER) % TURN;
    if (p.step === "empty" && kept) await this.save(() => api.turnModel(kept.placeId, p.turn));
  }

  private async save(work: () => Promise<PlaceModel>) {
    try {
      const saved = await work();
      this.models = { ...this.models, [saved.placeId]: saved };
    } catch (error) {
      app.fail(error);
    }
  }

  /** How much a room's kept scan covers of the room as it's drawn, 0 to 1. */
  keptMatch(room: string): number {
    const kept = this.models[room];
    if (!kept?.outline || !kept.at || !this.house) return 1;
    return overlapOf(cornersOnPlan(kept.outline, { ...kept.at, turn: kept.turn }), this.house.corners(room));
  }

  /** Gives a room the shape of its kept scan. */
  useScanShape(room: string) {
    const kept = this.models[room];
    if (!kept?.outline || !kept.at || !this.house) return;
    const corners = cornersOnPlan(kept.outline, { ...kept.at, turn: kept.turn });
    const why = this.house.whyNot(room, corners);
    if (why) return app.fail(`Can't give it the scan's shape. ${why}.`);
    this.house.reshape(room, corners);
  }

  /** The corners a room's scan would give its room, where it's lined up now. */
  get scanCorners(): Point[] | null {
    const p = this.panel;
    const outline = p?.incoming?.facts.outline;
    return outline && p?.fit ? cornersOnPlan(outline, p.fit) : null;
  }

  /** The scan in the panel doesn't match its room as it's drawn. */
  get mismatch(): boolean {
    const fit = this.panel?.fit;
    return !!fit && fit.score < MATCHES;
  }

  /**
   * Keeps the scan: on its piece, or on a new piece made for it where it was
   * dropped; a room's on its room, or on a new room made for it.
   */
  async keep() {
    const p = this.panel;
    const house = this.house;
    if (!p?.incoming || p.step !== "ready" || !house) return;
    if (p.whole) return this.keepRoom(p, house);
    const { staged, glb, facts } = p.incoming;
    p.step = "saving";
    try {
      let piece = this.piece;
      if (!piece) {
        const room = p.target.kind === "floor" || p.target.kind === "room" ? p.target.room : null;
        if (!room) return;
        const at = p.target.kind === "floor" ? p.target.at : (p.spot ?? house.spotOf(room));
        const name = p.name.trim() || nameFromFile(staged.fileName) || "New piece";
        const made = await api.createPlace({ parentId: house.zoneAt(room, at) ?? room, kind: "furniture", name });
        await api.setPlan(made.id, { pin: { x: Math.round(at.x), y: Math.round(at.y) } });
        piece = made.id;
        p.made = piece;
      }
      let kept = await api.keepModel(staged.id, piece, glb, facts);
      if (p.turn) kept = await api.turnModel(piece, p.turn);
      this.kept(p, kept);
    } catch (error) {
      p.step = "ready";
      p.error = errorMessage(error);
    }
  }

  private kept(p: Panel, kept: PlaceModel) {
    this.models = { ...this.models, [kept.placeId]: kept };
    this.read = null;
    p.step = "kept";
    app.changed();
    // The house shows the kept scan in place of the preview once it has it.
    setTimeout(() => {
      if (this.panel === p) this.panel = null;
    }, 2500);
  }

  private async keepRoom(p: Panel, house: ScanHouse) {
    const { staged, glb, facts } = p.incoming!;
    const outline = facts.outline;
    if (!outline) return;
    const why = p.reshape && this.room ? house.whyNot(this.room, cornersOnPlan(outline, p.fit!)) : null;
    if (why) return void (p.error = `Can't give it the scan's shape. ${why}.`);
    p.step = "saving";
    try {
      let room: string;
      let fit: { x: number; y: number; turn: number };
      let corners: Point[];
      if (p.target.kind === "new-room") {
        const made = await house.addRoom(p.name.trim() || null, p.target.level, cornersOnPlan(outline, { x: 0, y: 0, turn: p.turn }));
        room = made.id;
        p.made = room;
        fit = { ...made.at, turn: p.turn };
        corners = cornersOnPlan(outline, fit);
      } else if (p.target.kind === "room" && p.fit) {
        room = p.target.room;
        fit = p.fit;
        corners = p.reshape ? cornersOnPlan(outline, fit) : house.corners(room);
        if (p.reshape) house.reshape(room, corners);
      } else return;
      await api.keepModel(staged.id, room, glb, facts);
      const kept = await api.placeModel(room, { x: fit.x, y: fit.y }, fit.turn);
      await this.placeFound(p.found, room, fit, corners, house);
      this.kept(p, kept);
    } catch (error) {
      p.step = "ready";
      p.error = errorMessage(error);
    }
  }

  /** The pieces a room's scan found and that were kept: new ones made, the room's own moved to where they stand. */
  private async placeFound(found: Found[], room: string, fit: Fit | { x: number; y: number; turn: number }, corners: Point[], house: ScanHouse) {
    for (const f of found) {
      if (!f.take) continue;
      const spot = clampInside(corners, foundOnPlan(f.piece, fit), 8);
      const pin = { x: Math.round(spot.x), y: Math.round(spot.y) };
      const parentId = house.zoneAt(room, pin) ?? room;
      if (f.pin) {
        await api.setPlan(f.pin, { pin });
        await api.updatePlace(f.pin, { parentId });
      } else {
        const made = await api.createPlace({ parentId, kind: "furniture", name: f.piece.name });
        await api.setPlan(made.id, { pin });
      }
    }
  }

  /**
   * Room scans dropped on an empty Home, or several off the rooms: each makes
   * its room on the level, with the pieces it found. Those that aren't rooms
   * are said.
   */
  async addRooms(paths: string[], level: string) {
    const house = this.house;
    if (!house || this.making) return;
    const files = paths.filter(isModelFile);
    const failed: string[] = [];
    let made = 0;
    const progress = { done: 0, of: files.length, file: "" };
    this.making = { ...progress };
    const model = await import("./model");
    for (const path of files) {
      progress.file = fileNameOf(path);
      this.making = { ...progress };
      let staged: StagedModel | null = null;
      try {
        staged = await api.stageModel(path);
        const folder = staged.path.slice(0, Math.max(staged.path.lastIndexOf("/"), staged.path.lastIndexOf("\\")) + 1);
        const read = await model.readScan(api.fileUrl(staged.path), staged.fileName, (rel) => api.fileUrl(folder + rel));
        if (!looksLikeRoom(model.sizeOf(read))) throw new Error("It's too small for a room. Drop a piece's scan on its room.");
        const light = await model.makeLight(read, 0, true);
        const outline = light.facts.outline!;
        const fit = { x: 0, y: 0, turn: 0 };
        const room = await house.addRoom(roomNameFromFile(staged.fileName), level, cornersOnPlan(outline, fit));
        Object.assign(fit, room.at);
        await api.keepModel(staged.id, room.id, light.glb, light.facts);
        staged = null;
        const kept = await api.placeModel(room.id, room.at, 0);
        this.models = { ...this.models, [room.id]: kept };
        const found = light.pieces.map((piece) => ({ piece, pin: null, take: true }));
        await this.placeFound(found, room.id, fit, cornersOnPlan(outline, fit), house);
        made++;
      } catch (error) {
        if (staged) void api.discardStagedModel(staged.id).catch(() => {});
        failed.push(`${fileNameOf(path)}: ${errorMessage(error)}`);
      }
      progress.done++;
      this.making = { ...progress };
    }
    this.making = null;
    if (made) app.changed();
    if (made) app.toast(made === 1 ? "Added a room from its scan." : `Added ${made} rooms from their scans.`);
    if (failed.length) app.fail(`Couldn't make ${failed.length === 1 ? "a room" : `${failed.length} rooms`} from ${failed.length === 1 ? "its scan" : "their scans"}. ${failed.join(" ")}`);
  }

  /** Takes a piece's or room's scan away. */
  async remove(id: string) {
    try {
      await api.removeModel(id);
      const { [id]: _, ...rest } = this.models;
      this.models = rest;
      this.close();
    } catch (error) {
      app.fail(error);
    }
  }
}

export const scans = new Scans();
