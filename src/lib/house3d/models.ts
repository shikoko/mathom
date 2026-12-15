// Models (3D scans) of furniture and rooms in the house. A piece with a
// model is drawn as scanned once its room opens as a set; until its model has
// loaded, and from afar, it keeps its blocks. A room's model stands in for
// its floor, walls and furniture. Models shown before they're kept
// (previews), and lines over a room's model (the overlay), are drawn here
// too. The drawing code (models/light.ts) loads the first time one shows. A
// room's splat scan (roomSplats.ts) stands in for its walls and furniture,
// on the house's own floor.

import * as THREE from "three";
import type { Orbit } from "../plan";
import type * as Light from "../models/light";
import { METRE } from "./set";
import { SLAB } from "./geometry";
import { spotFor, type Level } from "./level";
import { paintModel, raiseRoomWalls, roomWalls, standModel, type Shown, type ShownRoom } from "./shown";
import { buildOverlay, disposeOverlay, type Overlay } from "./overlay";
import { RoomSplats, type SplatStage } from "./roomSplats";
import type { Theme } from "./theme";
import type { Overlay3D, Pin3D, Preview3D, RoomModel3D, RoomPreview3D } from "./types";

/** What the models need of the stage they're shown on. */
export interface Stage extends SplatStage {
  readonly theme: Theme;
  readonly levels: Level[];
  /** The room on show as a set (kept while it folds away). */
  readonly setRoom: string | null;
  readonly pose: Orbit;
  /** A model couldn't be loaded; its piece (or room) goes back to its blocks. */
  onmodelfail: ((pin: string) => void) | null;
}

export class Models {
  /** Models shown in a set, by piece; each loaded the first time its room opens. */
  private shown = new Map<string, Shown>();
  /** A model shown before it's kept. */
  private preview: (Preview3D & Shown) | null = null;
  /** Rooms' models shown in their sets, by room, and one shown before it's kept. */
  private roomShown = new Map<string, ShownRoom>();
  private roomPreview: (RoomPreview3D & ShownRoom) | null = null;
  /** Lines and boxes over a room's model. */
  private overlay: Overlay | null = null;
  private light: Promise<typeof Light> | null = null;
  /** The model module, once it's loaded. */
  private lit: typeof Light | null = null;
  /** Rooms' splat scans. */
  readonly splats: RoomSplats;

  constructor(private stage: Stage) {
    this.splats = new RoomSplats(stage, () => (this.roomPreview && !this.roomPreview.kept ? this.roomPreview.room : null));
  }

  /** Takes every model off the house, to be put back once it's built again. */
  detach() {
    for (const s of this.allShown()) s.group?.removeFromParent();
    this.overlay?.group.removeFromParent();
  }

  /** A new theme for the models already drawn. */
  setTheme(theme: Theme) {
    for (const s of this.allShown())
      for (const m of s.mats) {
        m.uniforms.uBg.value = theme.palette.bg;
        m.uniforms.uAccent.value = theme.palette.accent;
      }
  }

  /** The overlay drawn again, over the room as it's drawn now. */
  redrawOverlay() {
    const overlay = this.overlay?.data ?? null;
    this.setOverlay(null);
    this.setOverlay(overlay);
  }

  /** Models in the set a tap can land on. */
  pickable(): THREE.Object3D[] {
    return [...this.shown.values(), this.preview].flatMap((s) => (s?.group?.visible ? [s.group] : []));
  }

  private lightModule(): Promise<typeof Light> {
    this.light ??= import("../models/light").then((m) => (this.lit = m));
    return this.light;
  }

  private allShown(): Shown[] {
    return [...this.shown.values(), ...this.roomShown.values(), ...(this.preview ? [this.preview] : []), ...(this.roomPreview ? [this.roomPreview] : [])];
  }

  private colours() {
    return { bg: this.stage.theme.palette.bg, accent: this.stage.theme.palette.accent };
  }

  /** Keeps the models shown in step with the pieces that have them. */
  sync() {
    const wanted = new Map<string, Pin3D>();
    for (const l of this.stage.data) for (const pin of l.pins) if (pin.model) wanted.set(pin.id, pin);
    for (const [id, s] of this.shown) {
      if (wanted.get(id)?.model?.url === s.url) continue;
      this.shown.delete(id);
      this.drop(s);
    }
    // A preview that's been kept carries on as the piece's model, so it doesn't blink.
    const p = this.preview;
    const pin = p?.pin ? wanted.get(p.pin) : undefined;
    if (p && pin?.model && p.group && !this.shown.has(pin.id)) {
      this.shown.set(pin.id, { url: pin.model.url, group: p.group, mats: p.mats, height: p.height, failed: false, reveal: 1 });
      this.preview = null;
    }
    // Rooms' models the same way.
    const rooms = new Map<string, RoomModel3D>();
    for (const l of this.stage.data) for (const r of l.roomModels ?? []) if (!r.splat) rooms.set(r.room, r);
    for (const [id, s] of this.roomShown) {
      const want = rooms.get(id);
      if (want?.url === s.url) {
        Object.assign(s, { at: want.at, turn: want.turn });
        continue;
      }
      this.roomShown.delete(id);
      this.drop(s);
    }
    const rp = this.roomPreview;
    const room = rp ? rooms.get(rp.room) : undefined;
    if (rp?.kept && room && rp.group && !this.roomShown.has(room.room)) {
      this.roomShown.set(room.room, { ...rp, url: room.url, at: room.at, turn: room.turn, reveal: 1 });
      this.roomPreview = null;
    }
    this.splats.sync();
    if (this.stage.open) this.load();
  }

  private drop(s: Shown) {
    const group = s.group;
    if (!group) return;
    group.removeFromParent();
    void this.lightModule().then((light) => light.disposeModel(group));
  }

  /** Loads the models in the room open as a set. */
  load() {
    const found = this.stage.find(this.stage.setRoom);
    if (!found) return;
    this.splats.sync();
    const room = found.level.data.roomModels?.find((r) => r.room === this.stage.setRoom && !r.splat);
    if (room && !this.roomShown.has(room.room)) {
      const s: ShownRoom = { ...this.roomOf(room), url: room.url, reveal: 1 };
      this.roomShown.set(room.room, s);
      void this.lightModule()
        .then(async (light) => {
          const group = await light.loadLight(room.url);
          if (this.roomShown.get(room.room) !== s) return light.disposeModel(group);
          s.mats = light.dressRoom(group, this.colours(), room.ceiling);
          s.group = group;
          this.stage.invalidate();
        })
        .catch(() => {
          s.failed = true;
          this.stage.onmodelfail?.(room.room);
          this.stage.invalidate();
        });
    }
    for (const pin of found.level.data.pins) {
      if (pin.roomId !== this.stage.setRoom || !pin.model || this.shown.has(pin.id)) continue;
      const url = pin.model.url;
      const height = (pin.size?.[2] ?? 0) / METRE;
      const s: Shown = { url, group: null, mats: [], height, failed: false, reveal: 1 };
      this.shown.set(pin.id, s);
      void this.lightModule()
        .then(async (light) => {
          const group = await light.loadLight(url);
          if (this.shown.get(pin.id) !== s) return light.disposeModel(group);
          s.mats = light.dress(group, this.colours(), height);
          group.userData.pin = pin.id;
          s.group = group;
          this.stage.invalidate();
        })
        .catch(() => {
          s.failed = true;
          this.stage.onmodelfail?.(pin.id);
          this.stage.invalidate();
        });
    }
  }

  /** Shows a model before it's kept, on its piece or on a spot for a new one; null takes it away. */
  setPreview(preview: Preview3D | null) {
    const old = this.preview;
    if (old && preview && old.glb === preview.glb) {
      // The same model, turned or moved to another piece.
      Object.assign(old, { pin: preview.pin, room: preview.room, at: preview.at, turn: preview.turn, size: preview.size, kept: preview.kept });
      this.stage.invalidate();
      return;
    }
    if (!preview && old?.kept && old.pin && old.group) {
      // Kept: it stays until the piece's own model takes over (sync), so it doesn't blink.
      setTimeout(() => {
        if (this.preview !== old) return;
        this.drop(old);
        this.preview = null;
        this.stage.invalidate();
      }, 4000);
      return;
    }
    if (old) this.drop(old);
    this.preview = null;
    if (!preview) return this.stage.invalidate();
    const s: Preview3D & Shown = { ...preview, url: "", group: null, mats: [], height: preview.size[2], failed: false, reveal: this.stage.still ? 1 : 0 };
    this.preview = s;
    void this.lightModule().then(async (light) => {
      const group = await light.loadLight(preview.glb);
      if (this.preview !== s) return light.disposeModel(group);
      s.mats = light.dress(group, this.colours(), s.height);
      group.userData.pin = preview.pin ?? "";
      s.group = group;
      this.stage.invalidate();
    });
  }

  private roomOf(r: Omit<RoomModel3D, "url">): Omit<ShownRoom, "url" | "reveal"> {
    return { group: null, mats: [], height: r.ceiling, failed: false, at: r.at, turn: r.turn, ceiling: r.ceiling, walls: roomWalls(r.outline) };
  }

  /** Shows a room's model before it's kept, lined up with its room; null takes it away. */
  setRoomPreview(preview: RoomPreview3D | null) {
    this.splats.setPreview(preview?.splat ? preview : null);
    this.setMeshPreview(preview?.splat ? null : preview);
    // A room's kept scan steps aside while a mesh is shown in it.
    this.splats.sync();
  }

  private setMeshPreview(preview: RoomPreview3D | null) {
    const old = this.roomPreview;
    if (old && preview && old.light === preview.light) {
      Object.assign(old, { room: preview.room, at: preview.at, turn: preview.turn, kept: preview.kept });
      this.stage.invalidate();
      return;
    }
    if (!preview && old?.kept && old.group) {
      setTimeout(() => {
        if (this.roomPreview !== old) return;
        this.drop(old);
        this.roomPreview = null;
        this.stage.invalidate();
      }, 4000);
      return;
    }
    if (old) this.drop(old);
    this.roomPreview = null;
    if (!preview) return this.stage.invalidate();
    const s: RoomPreview3D & ShownRoom = { ...preview, ...this.roomOf(preview), url: "", reveal: this.stage.still ? 1 : 0 };
    this.roomPreview = s;
    void this.lightModule().then(async (light) => {
      const group = await light.loadLight(preview.light);
      if (this.roomPreview !== s) return light.disposeModel(group);
      s.mats = light.dressRoom(group, this.colours(), preview.ceiling);
      s.group = group;
      this.stage.invalidate();
    });
  }

  /** Lines and boxes over a room's model in its set: its walls, the drawn room's, the pieces it found. */
  setOverlay(overlay: Overlay3D | null) {
    const old = this.overlay;
    if (old && overlay && JSON.stringify(old.data) === JSON.stringify(overlay)) return;
    if (old) disposeOverlay(old);
    this.overlay = null;
    if (overlay) {
      const found = this.stage.find(overlay.room);
      this.overlay = buildOverlay(overlay, this.stage.theme.palette, found?.level.corners[found.index]);
    }
    this.stage.invalidate();
  }

  /** Stands each model in the set where its piece is, fades it in with the set, and hides its blocks. */
  tick(dt: number, b: number, picked: string | null): boolean {
    let moving = false;
    const found = this.stage.find(this.stage.setRoom);
    const previewFor = this.preview?.pin ?? null;
    // Rooms' models: only the one of the room on show, unless its splat scan stands in.
    const splat = this.splats.covering(this.stage.setRoom);
    if (this.splats.tick(dt, b, this.stage.pose.spin, picked)) moving = true;
    const rp = this.roomPreview;
    const mesh = rp?.room === this.stage.setRoom ? rp : (this.roomShown.get(this.stage.setRoom ?? "") ?? null);
    const roomModel = !this.stage.setRoom || splat > 0 ? null : mesh;
    for (const s of [...this.roomShown.values(), ...(rp ? [rp] : [])]) if (s !== roomModel && s.group) s.group.visible = false;
    if (this.overlay && this.overlay.data.room !== this.stage.setRoom) this.overlay.group.visible = false;
    for (const l of this.stage.levels) {
      const solo = found && found.level === l ? found.index : -1;
      const data = l.hidden.image.data as Uint8Array;
      let changed = false;
      const hide = (index: number | undefined, amount: number) => {
        if (index == null) return;
        const v = Math.round(255 * amount);
        if (data[index * 4] !== v) {
          data[index * 4] = v;
          changed = true;
        }
      };
      // A room's model stands in for its floor, walls and furniture; a splat scan for all but the floor.
      const covering = solo >= 0 && (!!roomModel?.group || splat > 0) && b > 0.001;
      const amount = splat > 0 ? splat : Math.min(1, b * 1.6);
      l.covered = covering ? solo : -1;
      if (covering && roomModel) moving = this.tickRoom(l, roomModel, b, dt) || moving;
      if (covering) this.tickOverlay(l, b);
      for (const m of [l.mats[0], l.mats[1], l.wallMat]) {
        const gone = covering && (splat === 0 || m === l.wallMat);
        m.uniforms.uNoRoom.value = gone ? solo : -1;
        m.uniforms.uNoRoomAmt.value = gone ? amount : 0;
      }
      for (const pin of l.data.pins) {
        const spot = l.spots.get(pin.id);
        const s = pin.id === previewFor ? this.preview : this.shown.get(pin.id);
        const kept = this.shown.get(pin.id);
        if (kept?.group && kept !== s) kept.group.visible = false;
        if (covering && spot?.room === solo) {
          // Picked, its blocks show through a model faintly, to see which it is; a splat scan lights it.
          hide(l.pieces.get(pin.id), splat > 0 ? amount : amount * (pin.id === picked ? 0.62 : 1));
          if (s?.group) s.group.visible = false;
          continue;
        }
        const showing = !!(spot && s?.group && spot.room === solo && b > 0.001);
        hide(l.pieces.get(pin.id), showing ? Math.min(1, b * 1.6) : 0);
        if (!s?.group || !spot) continue;
        if (s.group.parent !== l.group) l.group.add(s.group);
        standModel(s.group, spot);
        s.group.visible = showing;
        if (showing) moving = paintModel(s, l, b, pin.id === picked, dt) || moving;
      }
      // A new piece's model, on its spot on the floor.
      const p = this.preview;
      if (p && !p.pin && p.group && p.at && solo >= 0 && l.data.rooms[solo]?.id === p.room) {
        const size: [number, number, number] = [p.size[0] * METRE, p.size[1] * METRE, p.size[2] * METRE];
        if (p.group.parent !== l.group) l.group.add(p.group);
        standModel(p.group, spotFor(p.at, l.corners[solo], size, p.turn, solo));
        p.group.visible = b > 0.001;
        moving = paintModel(p, l, b, false, dt) || moving;
      } else if (p && !p.pin && p.group) p.group.visible = false;
      if (changed) l.hidden.needsUpdate = true;
    }
    return moving;
  }

  /** A room's model in its set: where it stands, how it fades in, and its walls on the audience's side down. */
  private tickRoom(l: Level, s: ShownRoom, b: number, dt: number): boolean {
    const group = s.group!;
    if (group.parent !== l.group) l.group.add(group);
    group.position.set(s.at.x, SLAB, s.at.y);
    group.rotation.set(0, -s.turn, 0);
    group.scale.setScalar(METRE);
    group.visible = true;
    let moving = paintModel(s, l, b, false, dt);
    if (raiseRoomWalls(s, this.stage.open, this.stage.pose.spin, this.stage.still, dt)) moving = true;
    this.lit?.setRoomWalls(s.mats, s.walls);
    return moving;
  }

  /** The lines over the room on show's model or scan. */
  private tickOverlay(l: Level, b: number) {
    const o = this.overlay;
    if (!o || o.data.room !== this.stage.setRoom) return;
    if (o.group.parent !== l.group) l.group.add(o.group);
    o.group.visible = true;
    for (const m of o.mats) m.uniforms.uFade.value = Math.min(1, Math.max(0, b * 1.6 - 0.3));
  }

  /** Draws the room on show's splat scan over the house, with the overlay's lines on top. */
  renderSplats() {
    this.splats.render(this.overlay?.group ?? null);
  }

  /** Where the eye is inside the room on show's scan; null outside. */
  insideView() {
    return this.splats.view();
  }

  dispose() {
    void this.light?.then((light) => {
      for (const s of this.allShown()) if (s.group) light.disposeModel(s.group);
    });
    this.setOverlay(null);
    this.splats.dispose();
  }
}
