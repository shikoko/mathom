// Which rooms have a splat scan (their look), and the one shown before it's
// kept, for the models. A room that also has a shape scan (a mesh) can show
// that instead: its look stays loaded, out of sight. Spark and the drawing
// (./splat) load the first time a room with one opens as a set.

import type * as THREE from "three";
import type { Inside } from "./camera";
import type { RoomSplat, SplatHost, SplatRooms } from "./splat";
import type * as SplatPieces from "./splatPieces";
import type { Level3D, RoomPreview3D } from "./types";

/** What the scans need of the stage they're shown on. */
export interface SplatStage extends SplatHost {
  readonly data: Level3D[];
  /** A room is open as a set, or opening. */
  readonly open: boolean;
  onmodelfail: ((id: string) => void) | null;
}

export class RoomSplats {
  /** Spark's drawing, once loaded, and lifting pieces out of a scan with it. */
  rooms: SplatRooms | null = null;
  pieces: typeof SplatPieces | null = null;
  private loading: Promise<SplatRooms> | null = null;
  /** A room's scan shown before it's kept. */
  private preview: RoomSplat | null = null;
  /** Rooms that show their shape scan rather than their look. */
  private shapes = new Set<string>();

  /** `meshPreview`: the room a mesh is shown in before it's kept, whose kept splat steps aside. */
  constructor(
    private stage: SplatStage,
    private meshPreview: () => string | null,
  ) {}

  /** The rooms' scans to show: kept ones, and the preview in place of its room's own until it's kept. */
  private list(): RoomSplat[] {
    const p = this.preview;
    const list: RoomSplat[] = [];
    for (const l of this.stage.data)
      for (const r of l.roomModels ?? []) {
        if (!r.splat || (p && p.room === r.room && !p.kept) || this.meshPreview() === r.room) continue;
        list.push({ room: r.room, source: r.url, at: r.at, turn: r.turn, ceiling: r.ceiling, outline: r.outline, off: this.shapes.has(r.room) });
      }
    if (p && !list.some((s) => s.room === p.room)) list.push(p);
    return list;
  }

  /** Keeps the scans in step with the rooms, and loads the one of the room open as a set. */
  sync() {
    const list = this.list();
    const room = this.stage.setRoom;
    if (!this.rooms && !list.some((s) => s.room === room && this.stage.open)) return;
    this.loading ??= Promise.all([import("./splat"), import("./splatPieces")]).then(([m, pieces]) => {
      this.pieces = pieces;
      this.rooms = new m.SplatRooms(this.stage);
      this.rooms.onfail = (failed) => this.stage.onmodelfail?.(failed);
      return this.rooms;
    });
    this.loading
      .then((rooms) => {
        rooms.sync(this.list());
        if (this.stage.open) rooms.load(this.stage.setRoom);
        this.stage.invalidate();
      })
      .catch(() => {
        this.loading = null;
        if (room) this.stage.onmodelfail?.(room);
      });
  }

  /** The rooms that show their shape scan rather than their look. */
  setShapes(rooms: string[]) {
    if (rooms.length === this.shapes.size && rooms.every((r) => this.shapes.has(r))) return;
    this.shapes = new Set(rooms);
    this.sync();
    this.stage.invalidate();
  }

  /** Shows a room's scan before it's kept; null takes it away (once kept, after the room's own has taken over). */
  setPreview(preview: RoomPreview3D | null) {
    const old = this.preview;
    if (!preview && !old) return;
    if (!preview && old?.kept) {
      setTimeout(() => {
        if (this.preview !== old) return;
        this.preview = null;
        this.sync();
      }, 4000);
      return;
    }
    if (old && preview && old.source === preview.light) Object.assign(old, { room: preview.room, at: preview.at, turn: preview.turn, kept: preview.kept });
    else this.preview = preview && { ...preview, source: preview.light };
    this.sync();
  }

  /** How far the room's scan stands in for it: 0 (none, or not loaded yet) to 1. */
  covering(room: string | null): number {
    return this.rooms?.covering(room) ?? 0;
  }

  tick(dt: number, b: number, spin: number, picked: string | null): boolean {
    return this.rooms?.tick(dt, b, spin, picked) ?? false;
  }

  /** Draws the scan on show over the house, then `over` on top of it. */
  render(over: THREE.Object3D | null) {
    this.rooms?.render(over);
  }

  /** Where the eye is when inside the room on show; null outside. */
  view(): Inside | null {
    return this.rooms?.view() ?? null;
  }

  dispose() {
    this.rooms?.dispose();
  }
}
