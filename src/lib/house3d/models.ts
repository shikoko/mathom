// Models (3D scans) of furniture and rooms in the house. A piece with a
// model is drawn as scanned once its room opens as a set; until its model has
// loaded, and from afar, it keeps its blocks. A room's mesh scan stands in
// for its floor, walls and furniture, from afar too (roomMeshes.ts). Models
// shown before they're kept (previews), and lines over a room's model (the
// overlay), are drawn here too. The drawing code (models/light.ts) loads the
// first time one shows. A room's splat scan (roomSplats.ts) stands in for its
// walls and furniture in its set, on the house's own floor.

import * as THREE from "three";
import type { Orbit } from "../plan";
import type * as Light from "../models/light";
import { METRE } from "./set";
import { spotFor, type Level } from "./level";
import { homeOf } from "./pieceBox";
import { paintModel, standModel, type Shown, type ShownRoom } from "./shown";
import { buildOverlay, disposeOverlay, type Overlay } from "./overlay";
import { RoomMeshes } from "./roomMeshes";
import { RoomSplats, type SplatStage } from "./roomSplats";
import type { Look } from "./furnish";
import type { Theme } from "./theme";
import type { Overlay3D, Pin3D, Preview3D, RoomPreview3D } from "./types";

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
  /** Rooms' mesh scans, and one shown before it's kept. */
  private meshes: RoomMeshes;
  /** Lines and boxes over a room's model. */
  private overlay: Overlay | null = null;
  private light: Promise<typeof Light> | null = null;
  /** The model module, once it's loaded. */
  private lit: typeof Light | null = null;
  /** Rooms' splat scans. */
  readonly splats: RoomSplats;
  /** A piece is out of its room's scan, standing on its own (furnish.ts). */
  lifted: (pin: string) => boolean = () => false;

  constructor(private stage: Stage) {
    this.meshes = new RoomMeshes({
      get data() {
        return stage.data;
      },
      get still() {
        return stage.still;
      },
      invalidate: () => stage.invalidate(),
      light: () => this.lightModule(),
      colours: () => this.colours(),
      drop: (s) => this.drop(s),
      failed: (room) => stage.onmodelfail?.(room),
    });
    const rp = () => this.meshes.preview;
    this.splats = new RoomSplats(stage, () => (rp() && !rp()!.kept ? rp()!.room : null));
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

  /** A room's shape scan, once loaded; and its look, once loaded and showing in its set. */
  roomMesh(room: string): ShownRoom | null {
    return this.meshes.shown.get(room) ?? null;
  }

  lookOf(room: string): Look | null {
    const look = this.splats.rooms?.lookOf(room);
    return look && this.splats.pieces ? { ...look, tools: this.splats.pieces } : null;
  }

  /** The drawing code for models, once loaded. */
  get lightNow(): typeof Light | null {
    return this.lit;
  }

  private lightModule(): Promise<typeof Light> {
    this.light ??= import("../models/light").then((m) => (this.lit = m));
    return this.light;
  }

  private allShown(): Shown[] {
    return [...this.shown.values(), ...this.meshes.all(), ...(this.preview ? [this.preview] : [])];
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
    // Rooms' mesh scans show from afar too, so they load straight away.
    this.meshes.sync();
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
    for (const pin of found.level.data.pins) {
      // A piece its room's scan has stands as its model there (furnish.ts).
      if (pin.roomId !== this.stage.setRoom || !pin.model || this.shown.has(pin.id) || homeOf(pin.id, found.level.data)) continue;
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

  /** Shows a room's model before it's kept, lined up with its room; null takes it away. */
  setRoomPreview(preview: RoomPreview3D | null) {
    this.splats.setPreview(preview?.splat ? preview : null);
    this.meshes.setPreview(preview?.splat ? null : preview);
    // A room's kept scan steps aside while a mesh is shown in it.
    this.splats.sync();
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

  /**
   * Stands each model in the set where its piece is, fades it in with the
   * set, and hides its blocks; and each room's mesh scan, from afar or in
   * its set, hiding the room it stands in for.
   */
  tick(dt: number, b: number, picked: string | null): boolean {
    let moving = false;
    const { setRoom, pose, open } = this.stage;
    const found = this.stage.find(setRoom);
    const previewFor = this.preview?.pin ?? null;
    // The set's splat scan (its look), as far as it shows, stands in for its mesh.
    const look = this.splats.covering(setRoom);
    if (this.splats.tick(dt, b, pose.spin, picked)) moving = true;
    const painted = new Set<ShownRoom>();
    if (this.overlay && this.overlay.data.room !== setRoom) this.overlay.group.visible = false;
    for (const l of this.stage.levels) {
      const solo = found && found.level === l ? found.index : -1;
      const data = l.hidden.image.data as Uint8Array;
      let changed = false;
      const put = (texel: number | undefined, channel: number, amount: number) => {
        if (texel == null) return;
        const v = Math.round(255 * Math.min(1, Math.max(0, amount)));
        if (data[texel * 4 + channel] !== v) {
          data[texel * 4 + channel] = v;
          changed = true;
        }
      };
      // Rooms' mesh scans stand in for their floors, walls and furniture; a splat scan for all but the floor.
      const scans = this.meshes.showing(l, setRoom, solo, b, look);
      for (const [i, { s, shows }] of scans) {
        painted.add(s);
        moving = this.meshes.paint(l, s, shows, i === solo, open, b, pose.spin, dt, this.lit) || moving;
      }
      const splat = solo >= 0 && b > 0.001 ? look : 0;
      l.data.rooms.forEach((_, i) => {
        put(i, 1, scans.get(i)?.shows ?? 0);
        put(i, 2, i === solo ? splat : 0);
      });
      const covering = solo >= 0 && b > 0.001 && (scans.has(solo) || splat > 0);
      l.covered = covering ? solo : -1;
      if (covering) this.tickOverlay(l, b);
      for (const pin of l.data.pins) {
        const spot = l.spots.get(pin.id);
        const s = pin.id === previewFor ? this.preview : this.shown.get(pin.id);
        const kept = this.shown.get(pin.id);
        if (kept?.group && kept !== s) kept.group.visible = false;
        const scanned = spot ? (scans.get(spot.room)?.shows ?? 0) : 0;
        if (scanned > 0 || (covering && spot?.room === solo)) {
          // In the set, picked, its blocks show through a mesh faintly, to see which it is; a splat scan lights it.
          const faint = spot?.room === solo && pin.id === picked && !this.lifted(pin.id) ? 0.62 : 1;
          put(l.pieces.get(pin.id), 0, Math.max(spot?.room === solo ? splat : 0, scanned * faint));
          if (s?.group) s.group.visible = false;
          continue;
        }
        const showing = !!(spot && s?.group && spot.room === solo && b > 0.001);
        put(l.pieces.get(pin.id), 0, showing ? Math.min(1, b * 1.6) : 0);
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
    for (const s of this.meshes.all()) if (s.group && !painted.has(s)) s.group.visible = false;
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
