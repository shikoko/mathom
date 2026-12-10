// Furniture's 3D scans as Home sees them: the ones kept, and the panel that
// brings a new one in. A scan can come from tapping "+ Scan" on a piece in a
// room, from a file dropped on a piece, on the floor (a new piece there) or
// on a room from afar (which piece is it?).

import { api, errorMessage, type ModelFacts, type PlaceModel, type Point, type StagedModel } from "../api";
import { app } from "../app.svelte";
import { fileNameOf, isModelFile, nameFromFile } from "./files";
import type { ReadScan } from "./model";

/** What a scan is for. */
export type ScanTarget =
  /** A piece of furniture: its first scan, or a new one. */
  | { kind: "piece"; id: string }
  /** A new piece standing on this spot. */
  | { kind: "floor"; room: string; at: Point }
  /** Dropped on a room from afar: one of its pieces, or a new one. */
  | { kind: "room"; room: string };

/** A scan read and made light, waiting to be kept. */
export interface Incoming {
  staged: StagedModel;
  glb: ArrayBuffer;
  facts: ModelFacts;
}

export interface Panel {
  target: ScanTarget;
  /** For a scan dropped on a room: the piece it's for, or null for a new one. */
  piece: string | null;
  /** A new piece's name. */
  name: string;
  /** Where a new piece stands, when it's not where the file was dropped. */
  spot: Point | null;
  /** The piece made for the scan, once it's kept. */
  made: string | null;
  /** Nothing yet, reading the file, ready to keep, keeping it, kept (the panel's gone; the house catches up). */
  step: "empty" | "reading" | "ready" | "saving" | "kept";
  incoming: Incoming | null;
  /** Which way up it's been stood (see scan/model.ts). */
  upright: number;
  /** Turned from facing into the room, in radians. */
  turn: number;
  error: string | null;
}

const QUARTER = Math.PI / 2;

class Scans {
  /** Every piece's scan, by piece. */
  models = $state.raw<Record<string, PlaceModel>>({});
  panel = $state<Panel | null>(null);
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
    if (!p) return null;
    return p.target.kind === "piece" ? p.target.id : p.target.kind === "room" ? p.piece : null;
  }

  /**
   * Opens the panel for a piece, a spot or a room; with a file, starts
   * reading it. For a room, `piece` is the one it seems to be (null for a new
   * one) and `spot` where a new one would stand.
   */
  open(target: ScanTarget, more: { path?: string; piece?: string | null; spot?: Point | null } = {}) {
    this.discard();
    const kept = target.kind === "piece" ? this.models[target.id] : undefined;
    this.panel = {
      target,
      piece: more.piece ?? null,
      name: "",
      spot: more.spot ?? null,
      made: null,
      step: "empty",
      incoming: null,
      upright: 0,
      turn: kept?.turn ?? 0,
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
    Object.assign(p, { step: "reading", incoming: null, upright: 0, error: null });
    if (p.target.kind !== "piece") p.name ||= nameFromFile(path) ?? "";
    try {
      const staged = await api.stageModel(path);
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      const folder = staged.path.slice(0, Math.max(staged.path.lastIndexOf("/"), staged.path.lastIndexOf("\\")) + 1);
      const model = await import("./model");
      const read = await model.readScan(api.fileUrl(staged.path), staged.fileName, (rel) => api.fileUrl(folder + rel));
      const light = await model.makeLight(read, 0);
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      this.read = read;
      Object.assign(p, { step: "ready", incoming: { staged, glb: light.glb, facts: light.facts } });
    } catch (error) {
      if (ticket !== this.ticket) return;
      Object.assign(p, { step: "empty", incoming: null, error: `Couldn't read ${fileNameOf(path)}. ${errorMessage(error)}` });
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
    const light = await model.makeLight(read, upright);
    if (ticket !== this.ticket || this.panel !== p || !p.incoming) return;
    p.upright = upright;
    p.incoming = { ...p.incoming, glb: light.glb, facts: light.facts };
  }

  /** A quarter turn; a kept scan stays turned. */
  async turn() {
    const p = this.panel;
    if (!p) return;
    p.turn = (p.turn + QUARTER) % (Math.PI * 2);
    const kept = this.piece ? this.models[this.piece] : undefined;
    if (p.step === "empty" && kept) {
      try {
        const turned = await api.turnModel(kept.placeId, p.turn);
        this.models = { ...this.models, [turned.placeId]: turned };
      } catch (error) {
        app.fail(error);
      }
    }
  }

  /**
   * Keeps the scan: on its piece, or on a new piece made for it where it was
   * dropped. `zoneAt` says which zone of the room a spot is in, if any.
   */
  async keep(spotOf: (room: string) => Point, zoneAt: (room: string, at: Point) => string | null) {
    const p = this.panel;
    if (!p?.incoming || p.step !== "ready") return;
    const { staged, glb, facts } = p.incoming;
    p.step = "saving";
    try {
      let piece = this.piece;
      if (!piece) {
        const room = p.target.kind === "floor" || p.target.kind === "room" ? p.target.room : null;
        if (!room) return;
        const at = p.target.kind === "floor" ? p.target.at : (p.spot ?? spotOf(room));
        const name = p.name.trim() || nameFromFile(staged.fileName) || "New piece";
        const made = await api.createPlace({ parentId: zoneAt(room, at) ?? room, kind: "furniture", name });
        await api.setPlan(made.id, { pin: { x: Math.round(at.x), y: Math.round(at.y) } });
        piece = made.id;
        p.made = piece;
      }
      let kept = await api.keepModel(staged.id, piece, glb, facts);
      if (p.turn) kept = await api.turnModel(piece, p.turn);
      this.models = { ...this.models, [piece]: kept };
      this.read = null;
      p.step = "kept";
      app.changed();
      // The house shows the kept scan in place of the preview once it has it.
      setTimeout(() => {
        if (this.panel === p) this.panel = null;
      }, 2500);
    } catch (error) {
      p.step = "ready";
      p.error = errorMessage(error);
    }
  }

  /** Takes a piece's scan away. */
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
