// Furniture in rooms' scans, moved and turned by hand. A room's scan is one
// model, the room and all in it, so a piece that's been moved is lifted out
// of it along its box (pieceBox.ts): out of its shape (a mesh, liftMesh.ts)
// from afar and in its set, and out of its look (a splat, splatPieces.ts) in
// its set. It stands where its pin is now, turned as it was by hand. Where
// it stood, a mesh shows the plan's dotted floor; a splat, the house's own.
//
// A piece whose room's scan didn't name it has its box found in the scan
// (fitBox.ts) the first time it's picked; the box is kept once it moves.

import * as THREE from "three";
import type { SplatMesh } from "@sparkjsdev/spark";
import type * as Light from "../models/light";
import { SLAB } from "./geometry";
import type { Level } from "./level";
import { fitBox } from "./fitBox";
import { liftMesh, meshPoints, type MeshLift } from "./liftMesh";
import { boxFor, boxInScan, boxOnPlan, cornersAt, homeOf, placedAt, samePose, toScan, type Home, type Pose } from "./pieceBox";
import { gapLines, makePatch, makeRing, pickBox, ringRadius } from "./pieceMarks";
import { gapsOf, gapText, tryPose, type Room } from "./piecePose";
import { METRE, pieceSize } from "./set";
import type { ShownRoom } from "./shown";
import type { SplatLift } from "./splatPieces";
import type { Theme } from "./theme";
import type { PieceBox3D, Pin3D, RoomModel3D } from "./types";

/** A room's look as it's showing in its set, and the tools to lift pieces out of it (loaded with Spark). */
export interface Look {
  mesh: SplatMesh;
  frame: THREE.Group;
  fade: number;
  tools: typeof import("./splatPieces");
}

/** What the pieces need of the stage. */
export interface FurnishHost {
  readonly levels: Level[];
  readonly theme: Theme;
  readonly camera: THREE.PerspectiveCamera;
  readonly w: number;
  readonly h: number;
  readonly setRoom: string | null;
  /** A room's shape scan, once loaded. */
  roomMesh(room: string): ShownRoom | null;
  /** A room's look, once loaded and showing in its set. */
  lookOf(room: string): Look | null;
  /** The drawing code for models, once loaded. */
  light(): typeof Light | null;
  invalidate(): void;
}

/** A distance shown while a piece is moved, where it is on the canvas. */
export interface Tag {
  x: number;
  y: number;
  text: string;
}

interface Piece {
  pin: string;
  /** Where its room's scan has it. */
  home: Home;
  /** Its box was found in the scan here, and isn't kept yet. */
  fitted: boolean;
  /** Where the hand has put it, until the house has it there. */
  held: Pose | null;
  shape: MeshLift | null;
  look: { lift: SplatLift; from: SplatMesh } | null;
  patch: THREE.Mesh | null;
  /** A box to pick it by in its look, where its splats can't be. */
  pickBox: THREE.Mesh | null;
}

export class Furnish {
  private pieces = new Map<string, Piece>();
  /** Drawn over everything, a scan's splats too: the ring round the piece picked, and lines to what's round the one in hand. */
  readonly over = new THREE.Group();
  private ring: THREE.Mesh | null = null;
  private lines: THREE.LineSegments | null = null;
  private tagsAt: { at: THREE.Vector3; text: string }[] = [];
  /** The piece in hand, being moved or turned. */
  carrying: string | null = null;
  /** The piece whose ring shows. */
  ringFor: string | null = null;
  /** Pieces looked for in their room's scan and not found there, until the house changes. */
  private misses = new Set<string>();

  constructor(private host: FurnishHost) {
    this.over.matrixAutoUpdate = false;
  }

  /** A piece's pin, its level, and the room it's in now. */
  private where(pin: string): { level: Level; data: Pin3D; room: number } | null {
    for (const level of this.host.levels) {
      const data = level.data.pins.find((p) => p.id === pin);
      const room = data && level.roomIndex.get(data.roomId);
      if (data && room != null) return { level, data, room };
    }
    return null;
  }

  private scanOf(level: Level, room: string, splat: boolean): RoomModel3D | undefined {
    return level.data.roomModels?.find((r) => r.room === room && !!r.splat === splat);
  }

  /** The house has new data: pieces' homes from it, and a pose held by hand goes once the house has it. */
  sync() {
    this.misses.clear();
    const seen = new Set<string>();
    for (const level of this.host.levels)
      for (const pin of level.data.pins) {
        const kept = homeOf(pin.id, level.data);
        const p = this.pieces.get(pin.id);
        if (!kept && !p) continue;
        seen.add(pin.id);
        if (!p) {
          this.pieces.set(pin.id, { pin: pin.id, home: kept!, fitted: false, held: null, shape: null, look: null, patch: null, pickBox: null });
          continue;
        }
        if (kept && !(samePose(kept, p.home) && Math.abs(kept.w - p.home.w) < 0.01 && Math.abs(kept.d - p.home.d) < 0.01)) {
          this.unlift(p);
          p.home = kept;
        }
        if (kept) p.fitted = false;
        if (p.held && samePose(p.held, this.placed(p, pin))) p.held = null;
      }
    for (const [id, p] of this.pieces) if (!seen.has(id)) (this.unlift(p), this.pieces.delete(id));
  }

  /**
   * Gets a piece ready to be moved: where its room's scan has it, or found in
   * the scan if it wasn't named there. Null if its room has no scan, or
   * there's nothing at its pin.
   */
  prepare(pin: string): Home | null {
    const had = this.pieces.get(pin);
    if (had) return had.home;
    const at = this.where(pin);
    if (!at || this.misses.has(pin)) return null;
    const room = at.data.roomId;
    const shape = this.host.roomMesh(room)?.group;
    const look = shape ? null : this.host.lookOf(room);
    const scan = this.scanOf(at.level, room, !shape);
    if ((!shape && !look) || !scan) return null;
    const near = toScan(at.data, scan);
    const points = shape ? meshPoints(shape, near, 2.2) : look!.tools.splatPoints(look!.mesh, near, 2.2);
    const [gw, gd] = pieceSize(at.data.name).map((v) => v / METRE);
    const box = fitBox({ points, outline: scan.outline, ceiling: scan.ceiling, at: near, guess: { w: gw, d: gd }, hazy: !shape });
    if (!box) return (this.misses.add(pin), null);
    const home: Home = { ...boxOnPlan(box, scan), room, splat: !shape };
    this.pieces.set(pin, { pin, home, fitted: true, held: null, shape: null, look: null, patch: null, pickBox: null });
    this.host.invalidate();
    return home;
  }

  /** A box found in a scan here, to keep: null once it's kept, or for a piece that hasn't one. */
  unkept(pin: string): PieceBox3D | null {
    const p = this.pieces.get(pin);
    const at = this.where(pin);
    const scan = p?.fitted && at && this.scanOf(at.level, p.home.room, p.home.splat);
    return scan ? boxFor(pin, p.home, scan) : null;
  }

  homeOf(pin: string): Home | null {
    return this.pieces.get(pin)?.home ?? null;
  }

  /** Where a piece stands now: where the hand has it, or where the house has it. */
  poseOf(pin: string): Pose | null {
    const p = this.pieces.get(pin);
    const at = this.where(pin);
    if (!p || !at) return null;
    return p.held ?? this.placed(p, at.data);
  }

  /** Where the house has a piece: where it was moved to, or where its scan has it. */
  private placed(p: Piece, pin: Pin3D): Pose {
    return placedAt(p.home, pin);
  }

  /** Puts a piece where the hand has it, until the house has it there. */
  hold(pin: string, pose: Pose) {
    const p = this.pieces.get(pin);
    if (!p) return;
    p.held = { ...pose };
    this.host.invalidate();
  }

  /** Lets go of where the hand put a piece (it couldn't be kept there). */
  release(pin: string) {
    const p = this.pieces.get(pin);
    if (p) p.held = null;
    this.host.invalidate();
  }

  /** The piece is out of its place in the scan, or held where the house doesn't have it yet. */
  lifted(pin: string): boolean {
    const p = this.pieces.get(pin);
    return !!(p?.shape || p?.look);
  }

  /** A piece with a box in its scan: a tap finds it by that, not by its blocks. */
  boxed(pin: string): boolean {
    return this.pieces.has(pin);
  }

  /** What a piece in hand sees of its room: its walls, and the other pieces with boxes where they stand. */
  private roomFor(pin: string): Room | null {
    const at = this.where(pin);
    if (!at) return null;
    const others = at.level.data.pins.flatMap((q) => {
      const o = this.pieces.get(q.id);
      const pose = q.id !== pin && q.roomId === at.data.roomId && o ? this.poseOf(q.id) : null;
      return pose && o ? [cornersAt(o.home, pose)] : [];
    });
    return { corners: at.level.corners[at.room], others };
  }

  /** Where a piece can go near `want`, from where it is now. */
  tryPose(pin: string, want: Pose): Pose {
    const p = this.pieces.get(pin);
    const now = this.poseOf(pin);
    const room = this.roomFor(pin);
    return p && now && room ? tryPose(p.home, want, now, room) : want;
  }

  /** Puts a piece's scan back as it was. */
  private unlift(p: Piece) {
    p.shape?.restore();
    p.look?.lift.restore();
    for (const o of [p.patch, p.pickBox]) {
      o?.removeFromParent();
      o?.geometry.dispose();
      (o?.material as THREE.Material | undefined)?.dispose();
    }
    Object.assign(p, { shape: null, look: null, patch: null, pickBox: null });
  }

  /** Lifts a piece out of its room's scans while it's away from where they have it, and puts it back once it's home. */
  private lift(p: Piece, level: Level, away: boolean) {
    const shape = this.host.roomMesh(p.home.room);
    const look = this.host.lookOf(p.home.room);
    if (p.shape && (!away || p.shape.from !== shape?.group)) {
      p.shape.restore();
      p.shape = null;
    }
    if (p.look && (!away || p.look.from !== look?.mesh)) {
      p.look.lift.restore();
      p.look = null;
    }
    const light = this.host.light();
    const meshScan = this.scanOf(level, p.home.room, false);
    if (away && !p.shape && shape?.group && light && meshScan) {
      const { palette } = this.host.theme;
      p.shape = liftMesh(shape.group, boxInScan(p.home, meshScan), light, { bg: palette.bg, accent: palette.accent }, p.pin);
    }
    const splatScan = this.scanOf(level, p.home.room, true);
    if (away && !p.look && look && splatScan) p.look = { lift: look.tools.liftSplats(look.mesh, look.frame, boxInScan(p.home, splatScan)), from: look.mesh };
    if (p.shape && !p.patch) p.patch = makePatch(p.home, this.host.theme.palette);
    if (!p.shape && p.patch) {
      p.patch.removeFromParent();
      p.patch = null;
    }
  }

  /** Stands each piece out of its scan where it is now, with the ring and lines over the set. */
  tick(b: number, picked: string | null) {
    for (const p of this.pieces.values()) {
      const at = this.where(p.pin);
      const pose = this.poseOf(p.pin);
      if (!at || !pose) continue;
      const away = !!p.held || this.carrying === p.pin || !samePose(this.placed(p, at.data), p.home);
      this.lift(p, at.level, away);
      const { group } = at.level;
      const shape = this.host.roomMesh(p.home.room);
      const sel = p.pin === picked || p.pin === this.carrying;
      // In its shape: as the room's scan is drawn this frame, from afar too.
      if (p.shape && shape?.group) {
        const u = shape.mats[0]?.uniforms;
        const chunk = p.shape.chunk;
        if (chunk.parent !== group) group.add(chunk);
        chunk.position.set(pose.x, SLAB, pose.y);
        chunk.rotation.set(0, -pose.angle, 0);
        chunk.scale.setScalar(METRE);
        chunk.visible = shape.group.visible;
        for (const m of p.shape.mats)
          for (const k of ["uFade", "uDim", "uHeight", "uReveal"]) if (u) m.uniforms[k].value = u[k].value;
        for (const m of p.shape.mats) m.uniforms.uSel.value = sel ? 1 : 0;
        if (p.patch) {
          if (p.patch.parent !== group) group.add(p.patch);
          p.patch.position.set(p.home.x, SLAB + 0.15, p.home.y);
          p.patch.rotation.set(0, -p.home.angle, 0);
          p.patch.visible = shape.group.visible;
          (p.patch.material as THREE.ShaderMaterial).uniforms.uFade.value = u?.uFade.value ?? 1;
        }
      }
      // In its look: its own splats, faded with the room's.
      const look = this.host.lookOf(p.home.room);
      const splatScan = this.scanOf(at.level, p.home.room, true);
      if (p.look && look && splatScan) {
        const local = toScan(pose, splatScan);
        look.tools.standSplat(p.look.lift, local.x, local.z, pose.angle - splatScan.turn);
        p.look.lift.mesh.opacity = look.fade;
      }
      // A tap finds it by its box where it stands, in its room's set.
      p.pickBox ??= pickBox(p.home, p.pin);
      if (p.pickBox.parent !== group) group.add(p.pickBox);
      p.pickBox.position.set(pose.x, SLAB, pose.y);
      p.pickBox.rotation.set(0, -pose.angle, 0);
      p.pickBox.visible = this.host.setRoom === at.data.roomId;
      // Its name, and its glow in a look, follow it.
      const spot = at.level.spots.get(p.pin);
      if (spot && away) Object.assign(spot, { x: pose.x, z: pose.y, angle: pose.angle });
      if (away) at.level.marks.get(p.pin)?.set(pose.x, SLAB, pose.y);
    }
    this.tickOver(b);
  }

  /** The ring round the piece picked, and lines to what's round the one in hand, over the set's level. */
  private tickOver(b: number) {
    const found = this.host.setRoom ? this.where(this.ringFor ?? this.carrying ?? "") : null;
    if (found) {
      found.level.group.updateMatrixWorld(true);
      this.over.matrix.copy(found.level.group.matrixWorld);
      this.over.matrixWorldNeedsUpdate = true;
    }
    const pal = this.host.theme.palette;
    const ringed = this.ringFor ? this.pieces.get(this.ringFor) : null;
    const ringPose = ringed && found ? this.poseOf(ringed.pin) : null;
    if (ringed && ringPose && b > 0.5) {
      const r = ringRadius(ringed.home) * METRE;
      if (this.ring?.userData.r !== r) {
        this.ring?.removeFromParent();
        this.ring = makeRing(r, pal);
        this.over.add(this.ring);
      }
      this.ring.position.set(ringPose.x, SLAB + 0.3, ringPose.y);
      this.ring.visible = true;
    } else if (this.ring) this.ring.visible = false;
    const inHand = this.carrying ? this.pieces.get(this.carrying) : null;
    const pose = inHand ? this.poseOf(inHand.pin) : null;
    const room = inHand ? this.roomFor(inHand.pin) : null;
    if (inHand && pose && room) {
      const gaps = gapsOf(inHand.home, pose, room);
      const y = SLAB + 0.6;
      this.lines = gapLines(gaps, y, pal, this.lines);
      if (this.lines.parent !== this.over) this.over.add(this.lines);
      this.lines.visible = true;
      this.tagsAt = gaps.map((g) => ({ at: new THREE.Vector3((g.from.x + g.to.x) / 2, y, (g.from.y + g.to.y) / 2), text: gapText(g.metres) }));
    } else {
      if (this.lines) this.lines.visible = false;
      this.tagsAt = [];
    }
  }

  /** The distances' words, where they are on the canvas. */
  tags(): Tag[] {
    const v = new THREE.Vector3();
    return this.tagsAt.flatMap((t) => {
      v.copy(t.at).applyMatrix4(this.over.matrix).project(this.host.camera);
      return v.z > 1 ? [] : [{ x: ((v.x + 1) / 2) * this.host.w, y: ((1 - v.y) / 2) * this.host.h, text: t.text }];
    });
  }

  /** Where a spot on a piece is on the canvas: its middle on the floor, `up` metres up, `out` metres off its front. */
  screenOf(pin: string, up = 0, out = 0): { x: number; y: number } | null {
    const at = this.where(pin);
    const pose = this.poseOf(pin);
    if (!at || !pose) return null;
    const v = new THREE.Vector3(pose.x - Math.sin(pose.angle) * out * METRE, SLAB + up * METRE, pose.y + Math.cos(pose.angle) * out * METRE);
    v.applyMatrix4(at.level.group.matrixWorld).project(this.host.camera);
    return { x: ((v.x + 1) / 2) * this.host.w, y: ((1 - v.y) / 2) * this.host.h };
  }

  /** Pieces out of their scans that a tap can land on. */
  pickable(): THREE.Object3D[] {
    const all: (THREE.Object3D | null | undefined)[] = [...this.pieces.values()].flatMap((p) => [p.shape?.chunk, p.pickBox]);
    return all.filter((o): o is THREE.Object3D => !!o?.visible && !!o.parent);
  }

  /** Off the levels before they're built again (what's on them is let go of). */
  detach() {
    for (const p of this.pieces.values()) for (const o of [p.shape?.chunk, p.patch, p.pickBox]) o?.removeFromParent();
  }

  /** A new theme: pieces are lifted again in its colours. */
  setTheme() {
    for (const p of this.pieces.values()) this.unlift(p);
    for (const o of [this.ring, this.lines]) o?.removeFromParent();
    [this.ring, this.lines] = [null, null];
  }

  dispose() {
    this.setTheme();
    this.pieces.clear();
  }
}
