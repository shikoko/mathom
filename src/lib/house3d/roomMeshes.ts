// Rooms' mesh scans (their shape) on the house. Every room that has one
// shows it, from afar too: there it's cut low, like the plan is, so the
// house still reads as a plan with each scanned room as it really is; as its
// room opens as a set, the cut rises to the ceiling and the walls on the
// audience's side go down, as the set's own do. The rest of the house's
// scans go with the rest of it. One shown before it's kept (a preview) is
// only in its set. Each loads as soon as the house has it.

import type * as THREE from "three";
import type * as Light from "../models/light";
import { facing, METRE } from "./set";
import { SLAB } from "./geometry";
import { ease, type Level } from "./level";
import { roomWalls, type ShownRoom } from "./shown";
import type { Level3D, RoomModel3D, RoomPreview3D } from "./types";

/** From afar, a scan is cut this high (metres), as a plan is cut through a house. */
export const AFAR_CUT = 1.1;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** What the meshes need of the models. */
export interface MeshHost {
  readonly data: Level3D[];
  readonly still: boolean;
  invalidate(): void;
  light(): Promise<typeof Light>;
  colours(): { bg: THREE.Vector3; accent: THREE.Vector3 };
  drop(s: ShownRoom): void;
  failed(room: string): void;
}

/** How a level's scanned rooms show this frame: each room's mesh, by room index, and how far it shows (0 to 1). */
export type Showing = Map<number, { s: ShownRoom; shows: number }>;

export class RoomMeshes {
  /** Kept scans, by room. */
  shown = new Map<string, ShownRoom>();
  /** One shown before it's kept. */
  preview: (RoomPreview3D & ShownRoom) | null = null;

  constructor(private host: MeshHost) {}

  all(): ShownRoom[] {
    return [...this.shown.values(), ...(this.preview ? [this.preview] : [])];
  }

  private standing(r: Omit<RoomModel3D, "url">): Omit<ShownRoom, "url" | "reveal"> {
    return { group: null, mats: [], height: r.ceiling, failed: false, at: r.at, turn: r.turn, ceiling: r.ceiling, walls: roomWalls(r.outline, AFAR_CUT) };
  }

  /** Keeps the scans shown in step with the rooms that have them, and loads any not loaded yet. */
  sync() {
    const rooms = new Map<string, RoomModel3D>();
    for (const l of this.host.data) for (const r of l.roomModels ?? []) if (!r.splat) rooms.set(r.room, r);
    for (const [id, s] of this.shown) {
      const want = rooms.get(id);
      if (want?.url === s.url) {
        Object.assign(s, { at: want.at, turn: want.turn });
        continue;
      }
      this.shown.delete(id);
      this.host.drop(s);
    }
    // A preview that's been kept carries on as the room's scan, so it doesn't blink.
    const rp = this.preview;
    const room = rp ? rooms.get(rp.room) : undefined;
    if (rp?.kept && room && rp.group && !this.shown.has(room.room)) {
      this.shown.set(room.room, { ...rp, url: room.url, at: room.at, turn: room.turn, reveal: 1 });
      this.preview = null;
    }
    for (const r of rooms.values()) if (!this.shown.has(r.room)) this.load(r);
  }

  private load(room: RoomModel3D) {
    const s: ShownRoom = { ...this.standing(room), url: room.url, reveal: 1 };
    this.shown.set(room.room, s);
    void this.host
      .light()
      .then(async (light) => {
        const group = await light.loadLight(room.url);
        if (this.shown.get(room.room) !== s) return light.disposeModel(group);
        s.mats = light.dressRoom(group, this.host.colours(), room.ceiling);
        s.group = group;
        this.host.invalidate();
      })
      .catch(() => {
        s.failed = true;
        this.host.failed(room.room);
        this.host.invalidate();
      });
  }

  /** Shows a room's mesh before it's kept, lined up with its room; null takes it away. */
  setPreview(preview: RoomPreview3D | null) {
    const old = this.preview;
    if (old && preview && old.light === preview.light) {
      Object.assign(old, { room: preview.room, at: preview.at, turn: preview.turn, kept: preview.kept });
      this.host.invalidate();
      return;
    }
    if (!preview && old?.kept && old.group) {
      setTimeout(() => {
        if (this.preview !== old) return;
        this.host.drop(old);
        this.preview = null;
        this.host.invalidate();
      }, 4000);
      return;
    }
    if (old) this.host.drop(old);
    this.preview = null;
    if (!preview) return this.host.invalidate();
    const s: RoomPreview3D & ShownRoom = { ...preview, ...this.standing(preview), url: "", reveal: this.host.still ? 1 : 0 };
    this.preview = s;
    void this.host.light().then(async (light) => {
      const group = await light.loadLight(preview.light);
      if (this.preview !== s) return light.disposeModel(group);
      s.mats = light.dressRoom(group, this.host.colours(), preview.ceiling);
      s.group = group;
      this.host.invalidate();
    });
  }

  /**
   * Which of a level's rooms show their scan this frame, and how far:
   * `set` is the room open as a set (its index on this level, or -1), `b`
   * how far open it is, and `look` how far its splat scan stands in instead.
   */
  showing(l: Level, setRoom: string | null, set: number, b: number, look: number): Showing {
    const out: Showing = new Map();
    // The rest of the house is gone well before the set is up.
    const rest = setRoom ? 1 - Math.min(1, b * 2.2) : 1;
    l.data.rooms.forEach((room, i) => {
      const p = this.preview;
      const s = i === set && p?.room === room.id ? p : this.shown.get(room.id);
      if (!s?.group) return;
      const shows = i === set ? 1 - look : rest;
      if (shows > 0.001) out.set(i, { s, shows });
    });
    return out;
  }

  /** Stands a room's scan on its level, cut and faded for this frame; true while it moves. */
  paint(l: Level, s: ShownRoom, shows: number, inSet: boolean, open: boolean, b: number, spin: number, dt: number, lit: typeof Light | null): boolean {
    const group = s.group!;
    if (group.parent !== l.group) l.group.add(group);
    group.position.set(s.at.x, SLAB, s.at.y);
    group.rotation.set(0, -s.turn, 0);
    group.scale.setScalar(METRE);
    const fade = shows * l.fade.now;
    group.visible = fade > 0.01;
    if (s.reveal < 1) s.reveal = Math.min(1, s.reveal + dt / 1.3);
    for (const m of s.mats) {
      const u = m.uniforms;
      u.uFade.value = fade;
      u.uDim.value = l.dim.now;
      u.uReveal.value = ease(s.reveal);
      // From afar it's cut low; in its set, up to the ceiling.
      u.uHeight.value = inSet ? lerp(AFAR_CUT, s.ceiling, b) : AFAR_CUT;
    }
    const moving = raiseWalls(s, inSet && open, spin, this.host.still, dt) || s.reveal < 1;
    lit?.setRoomWalls(s.mats, s.walls);
    return moving;
  }
}

/**
 * A room's scan's walls for this frame: in its set, up but down on the
 * audience's side; from afar, as low as the cut. True while they move.
 */
export function raiseWalls(s: ShownRoom, open: boolean, spin: number, still: boolean, dt: number): boolean {
  let moving = false;
  const [c, sn] = [Math.cos(s.turn), Math.sin(s.turn)];
  for (const w of s.walls) {
    const n = w[2];
    const out = { x: n.x * c - n.y * sn, y: n.x * sn + n.y * c };
    const target = !open ? AFAR_CUT : facing(out, spin) ? 0 : s.ceiling + 0.2;
    const d = target - w[3];
    if (Math.abs(d) > 0.002 && !still) {
      w[3] += d * (1 - Math.exp(-dt * 5.5));
      moving = true;
    } else w[3] = target;
  }
  return moving;
}
