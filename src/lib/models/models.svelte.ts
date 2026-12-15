// 3D models as Home sees them: the ones kept, and the panel that brings a new
// one in. A piece's model can come from tapping "+ Scan" on it in a room, or
// from a file dropped on it, on the floor (a new piece there) or on a room
// from afar (which piece is it?). A room keeps two: a mesh for its shape,
// which lines up with the room as it's drawn and brings the pieces it found,
// and a splat (an SPZ or PLY, always a whole room's) for its look, which lines
// up with the shape. Dropped off the rooms, or on an empty Home, a room's
// model makes its room.

import { api, errorMessage, type ModelKind, type PlaceModel, type Point, type StagedModel } from "../api";
import { app } from "../app.svelte";
import { METRE } from "../house3d/set";
import { fileNameOf, isModelFile, nameFromFile, UPRIGHT } from "./files";
import type { ModelHouse, ModelTarget, Panel } from "./panel";
import type { Read } from "./reading";
import { placeFound, roomsFromScans } from "./roomsFromScans";
import { cornersOnPlan, fitOutline, looksLikeRoom, MATCHES, matchFound, nextFit, overlapOf, roomNameFromFile } from "./room";

export type * from "./panel";

const QUARTER = Math.PI / 2;
const SPLAT_ROOMS = "A splat scan is of a whole room here. For a piece, export a mesh (GLB, OBJ or USDZ); a thing's goes on its own page.";
const TURN = Math.PI * 2;
const inPlan = (outline: Point[]) => outline.map((q) => ({ x: q.x * METRE, y: q.y * METRE }));

class Models {
  /** Each piece's model, and each room's shape: meshes, by place. */
  meshes = $state.raw<Record<string, PlaceModel>>({});
  /** Each room's look: splats, by room. */
  splats = $state.raw<Record<string, PlaceModel>>({});
  /** Which of a room's scans its set and the panel show, when it's been picked. */
  private showing = $state<Record<string, ModelKind>>({});
  panel = $state<Panel | null>(null);
  /** Room models being made into rooms, one after another. */
  making = $state<{ done: number; of: number; file: string } | null>(null);
  /** Home's plan, set while Home shows. */
  house: ModelHouse | null = null;
  private read: Read | null = null;
  private ticket = 0;

  async load() {
    try {
      const all = await api.models();
      const of = (kind: ModelKind) => Object.fromEntries(all.filter((m) => m.kind === kind).map((m) => [m.placeId, m]));
      [this.meshes, this.splats] = [of("mesh"), of("splat")];
    } catch (error) {
      app.fail(error);
    }
  }

  /** A place's kept model of a kind. */
  keptOf(place: string, kind: ModelKind): PlaceModel | undefined {
    return kind === "splat" ? this.splats[place] : this.meshes[place];
  }

  private put(m: PlaceModel) {
    if (m.kind === "splat") this.splats = { ...this.splats, [m.placeId]: m };
    else this.meshes = { ...this.meshes, [m.placeId]: m };
  }

  /** Which of a room's scans shows: the one picked, or its look when it has one. */
  shows(room: string): ModelKind {
    return this.showing[room] ?? (this.splats[room] ? "splat" : "mesh");
  }

  show(room: string, kind: ModelKind) {
    this.showing[room] = kind;
  }

  /** Rooms with both scans that show their shape. */
  get shapesShown(): string[] {
    return Object.keys(this.splats).filter((room) => this.meshes[room] && this.shows(room) === "mesh");
  }

  /** The kept model the panel is about: its piece's, or its room's that shows. */
  get kept(): PlaceModel | undefined {
    const room = this.room;
    return room ? this.keptOf(room, this.shows(room)) : this.piece ? this.meshes[this.piece] : undefined;
  }

  /** The piece the panel is about, if it's one that exists. */
  get piece(): string | null {
    const p = this.panel;
    if (!p || p.whole) return null;
    return p.target.kind === "piece" ? p.target.id : p.target.kind === "room" ? p.piece : null;
  }

  /** The room whose own model the panel is about, if it's one that exists. */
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
  open(target: ModelTarget, more: { path?: string; piece?: string | null; spot?: Point | null; whole?: boolean } = {}) {
    this.discard();
    const whole = target.kind === "new-room" || (target.kind === "room" && !!more.whole);
    const id = target.kind === "piece" ? target.id : whole && target.kind === "room" ? target.room : null;
    const kept = id ? this.meshes[id] : undefined;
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
      toShape: false,
      found: [],
      error: null,
    };
    if (more.path) void this.use(more.path);
  }

  close() {
    this.discard();
    this.panel = null;
  }

  /** Lets go of a model that was read but not kept. */
  private discard() {
    this.ticket++;
    this.read = null;
    const staged = this.panel?.incoming?.staged;
    if (staged && this.panel?.step !== "saving" && this.panel?.step !== "kept") void api.discardStagedModel(staged.id).catch(() => {});
  }

  /** Asks for a file: for a room, of the kind it shows. */
  async choose() {
    const path = await api.pickModelFile(this.room ? this.shows(this.room) : undefined);
    if (path) await this.use(path);
  }

  /** Reads a model file and makes its light copy. */
  async use(path: string) {
    const p = this.panel;
    if (!p) return;
    if (!isModelFile(path)) {
      p.error = `${fileNameOf(path)} isn't a 3D scan. Export the scan as GLB, glTF, OBJ, USDZ, or a splat as SPZ or PLY.`;
      return;
    }
    this.discard();
    const ticket = this.ticket;
    Object.assign(p, { step: "reading", incoming: null, upright: 0, fits: [], fit: null, found: [], reshape: false, toShape: false, error: null });
    try {
      const staged = await api.stageModel(path);
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      const reader = await import("./reading");
      const read = await reader.readStaged(staged);
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      p.upright = read.upright;
      // A room's model dropped on its room, or anywhere in it, is the room's; a splat always is.
      if (p.target.kind !== "new-room" && (read.kind === "splat" || looksLikeRoom(reader.sizeOfRead(read, read.upright)))) this.toRoom(p);
      if (p.whole) p.name ||= roomNameFromFile(path) ?? "";
      else if (p.target.kind !== "piece") p.name ||= nameFromFile(path) ?? "";
      this.read = read;
      await this.make(p, staged, ticket);
    } catch (error) {
      if (ticket !== this.ticket) return;
      Object.assign(p, { step: "empty", incoming: null, error: `Couldn't read ${fileNameOf(path)}. ${errorMessage(error)}` });
    }
  }

  /** Takes the panel's model as its room's own. */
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
    const reader = await import("./reading");
    const light = await reader.lightOf(this.read!, p.upright, p.whole);
    if (ticket !== this.ticket || this.panel !== p) return;
    p.incoming = { staged, ...light };
    this.lineUp(p);
    p.step = "ready";
  }

  /**
   * A room's model: how it lines up with the room drawn for it (a look with
   * the room's shape scan, when it has one on the plan), and which of its
   * pieces the model found.
   */
  private lineUp(p: Panel) {
    const outline = p.incoming?.facts.outline;
    const room = p.whole && p.target.kind === "room" ? p.target.room : null;
    p.reshape = false;
    if (!p.whole || !outline || !p.incoming) {
      Object.assign(p, { fits: [], fit: null, found: [], toShape: false });
      return;
    }
    const pieces = p.incoming.pieces;
    const pins = room && this.house ? matchFound(pieces, this.house.pieces(room)) : pieces.map(() => null);
    p.found = pieces.map((piece, i) => ({ piece, pin: pins[i], take: true }));
    const target = room ? this.lineUpWith(room, p.incoming.facts.kind ?? "mesh") : null;
    p.toShape = !!target?.toShape;
    p.fits = target ? fitOutline(inPlan(outline), target.corners) : [];
    p.fit = p.fits[0] ?? null;
  }

  /** What a room's scan of a kind lines up with: a look with the room's shape scan once that's on the plan, else the room as drawn. */
  private lineUpWith(room: string, kind: ModelKind): { corners: Point[]; toShape: boolean } | null {
    const shape = kind === "splat" ? this.meshes[room] : undefined;
    if (shape?.outline && shape.at) return { corners: cornersOnPlan(shape.outline, { ...shape.at, turn: shape.turn }), toShape: true };
    return this.house ? { corners: this.house.corners(room), toShape: false } : null;
  }

  /** For a model dropped on a room: the room itself ("room"), one of its pieces, or a new piece (null). */
  async takeAs(which: "room" | string | null) {
    const p = this.panel;
    if (!p || p.target.kind !== "room" || p.step === "reading" || p.step === "saving") return;
    const whole = which === "room";
    if (!whole && this.read?.kind === "splat") return void (p.error = SPLAT_ROOMS);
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

  /** Stands a model that came in lying down the next way up. */
  async standUp() {
    const p = this.panel;
    const read = this.read;
    if (!p?.incoming || !read || p.step !== "ready") return;
    const ticket = this.ticket;
    const reader = await import("./reading");
    const upright = (p.upright + 1) % UPRIGHT.length;
    try {
      const light = await reader.lightOf(read, upright, p.whole);
      if (ticket !== this.ticket || this.panel !== p || !p.incoming) return;
      p.upright = upright;
      p.incoming = { ...p.incoming, ...light };
      p.error = null;
      this.lineUp(p);
    } catch (error) {
      if (this.panel === p) p.error = errorMessage(error);
    }
  }

  /** A quarter turn; a kept model stays turned. A room's model turns to where it next lines up with its room. */
  async turn() {
    const p = this.panel;
    if (!p) return;
    const room = this.room;
    if (room && p.fit) {
      p.fit = nextFit(p.fits, p.fit.turn) ?? p.fit;
      return;
    }
    const kept = this.kept;
    if (room && kept?.outline && p.step === "empty") {
      const target = this.lineUpWith(room, kept.kind);
      const fit = target && nextFit(fitOutline(inPlan(kept.outline), target.corners), kept.turn);
      if (!fit) return;
      return this.save(() => api.placeModel(room, kept.kind, { x: fit.x, y: fit.y }, fit.turn));
    }
    p.turn = (p.turn + QUARTER) % TURN;
    if (p.step === "empty" && kept) await this.save(() => api.turnModel(kept.placeId, p.turn));
  }

  private async save(work: () => Promise<PlaceModel>) {
    try {
      this.put(await work());
    } catch (error) {
      app.fail(error);
    }
  }

  /** How much a room's kept model that shows covers of the room as it's drawn, 0 to 1. */
  keptMatch(room: string): number {
    const kept = this.keptOf(room, this.shows(room));
    if (!kept?.outline || !kept.at || !this.house) return 1;
    return overlapOf(cornersOnPlan(kept.outline, { ...kept.at, turn: kept.turn }), this.house.corners(room));
  }

  /** Gives a room the shape of its kept model that shows. */
  useModelShape(room: string) {
    const kept = this.keptOf(room, this.shows(room));
    if (!kept?.outline || !kept.at || !this.house) return;
    const corners = cornersOnPlan(kept.outline, { ...kept.at, turn: kept.turn });
    const why = this.house.whyNot(room, corners);
    if (why) return app.fail(`Can't give it the scan's shape. ${why}.`);
    this.house.reshape(room, corners);
  }

  /** The corners a room's model would give its room, where it's lined up now. */
  get modelCorners(): Point[] | null {
    const p = this.panel;
    const outline = p?.incoming?.facts.outline;
    return outline && p?.fit ? cornersOnPlan(outline, p.fit) : null;
  }

  /** The model in the panel doesn't match its room as it's drawn. */
  get mismatch(): boolean {
    const fit = this.panel?.fit;
    return !!fit && fit.score < MATCHES;
  }

  /**
   * Keeps the model: on its piece, or on a new piece made for it where it was
   * dropped; a room's on its room, or on a new room made for it.
   */
  async keep() {
    const p = this.panel;
    const house = this.house;
    if (!p?.incoming || p.step !== "ready" || !house) return;
    if (p.whole) return this.keepRoom(p, house);
    const { staged, light, facts } = p.incoming;
    if (facts.kind === "splat") return void (p.error = SPLAT_ROOMS);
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
      let kept = await api.keepModel(staged.id, piece, light, facts);
      if (p.turn) kept = await api.turnModel(piece, p.turn);
      this.afterKeep(p, kept);
    } catch (error) {
      p.step = "ready";
      p.error = errorMessage(error);
    }
  }

  private afterKeep(p: Panel, kept: PlaceModel) {
    this.put(kept);
    this.read = null;
    p.step = "kept";
    app.changed();
    // The house shows the kept model in place of the preview once it has it.
    setTimeout(() => {
      if (this.panel === p) this.panel = null;
    }, 2500);
  }

  private async keepRoom(p: Panel, house: ModelHouse) {
    const { staged, light, facts } = p.incoming!;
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
      await api.keepModel(staged.id, room, light, facts);
      const kept = await api.placeModel(room, facts.kind ?? "mesh", { x: fit.x, y: fit.y }, fit.turn);
      await placeFound(p.found, room, fit, corners, house);
      // The set shows the scan just kept.
      this.show(room, kept.kind);
      this.afterKeep(p, kept);
    } catch (error) {
      p.step = "ready";
      p.error = errorMessage(error);
    }
  }

  /**
   * Room models dropped on an empty Home, or several off the rooms: each makes
   * its room on the level, with the pieces it found.
   */
  async addRooms(paths: string[], level: string) {
    const house = this.house;
    if (!house || this.making) return;
    await roomsFromScans(paths, level, house, (making) => (this.making = making), (m) => this.put(m));
  }

  /** Takes a piece's model, or one of a room's, away; a room's panel stays, with the scan it has left. */
  async remove(m: PlaceModel) {
    try {
      await api.removeModel(m.placeId, m.kind);
      const { [m.placeId]: _, ...rest } = m.kind === "splat" ? this.splats : this.meshes;
      if (m.kind === "splat") this.splats = rest;
      else this.meshes = rest;
      if (!this.room) this.close();
    } catch (error) {
      app.fail(error);
    }
  }
}

export const models = new Models();
