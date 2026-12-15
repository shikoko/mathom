// Rooms' Gaussian splat scans (their looks) in their sets, drawn by Spark
// (@sparkjsdev/spark) in a scene of their own over the house.
//
// A splat looks real only from where the phone went, inside the room; from
// outside, its walls and ceiling are a soft fog. So in the set the ceiling,
// the wall on the audience's side and the tops of the side walls near it
// are cut away, and the scan develops from the floor up as the set opens.
// "Look around" takes the camera in, at eye height, to look round with a
// drag. The house's own floor stays under a scan, to fill its holes.

import * as THREE from "three";
import { SparkRenderer, SplatEdit, SplatEditRgbaBlendMode, SplatEditSdf, SplatEditSdfType, SplatMesh } from "@sparkjsdev/spark";
import type { Point } from "../api";
import type { Inside } from "./camera";
import { SLAB } from "./geometry";
import { EYE, eyeSpot, halfOf, intoRoom, lookDir, nearestTurn, yawTo, type Footprint } from "./inside";
import { ease, type Level } from "./level";
import { METRE } from "./set";
import type { Theme } from "./theme";

/** What the scans need of the stage. */
export interface SplatHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly theme: Theme;
  readonly setRoom: string | null;
  readonly still: boolean;
  find(roomId: string | null): { level: Level; index: number } | null;
  invalidate(): void;
}

/** A room's splat scan: its light copy's address (kept) or bytes (shown before it's kept), lined up on the plan. */
export interface RoomSplat {
  room: string;
  source: string | ArrayBuffer;
  /** Its middle on the plan, and how it's turned (radians). */
  at: Point;
  turn: number;
  /** In metres over its floor, and its walls round its middle. */
  ceiling: number;
  outline: Point[];
  /** Shown before it's kept, and now kept: the room's own takes over without loading again. */
  kept?: boolean;
  /** Its room shows its shape scan instead: it stays loaded, out of sight. */
  off?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A shape in an edit: a cutting plane, or a box. */
function shape(edit: SplatEdit, type = SplatEditSdfType.PLANE): SplatEditSdf {
  const sdf = new SplatEditSdf({ type, opacity: 0 });
  edit.add(sdf);
  return sdf;
}

/** Puts a cutting plane at `at`, hiding what's on the side `out` points to. */
function place(sdf: SplatEditSdf, at: THREE.Vector3, out: THREE.Vector3) {
  sdf.position.copy(at);
  sdf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out.clone().normalize().negate());
}

interface Shown {
  data: RoomSplat;
  frame: THREE.Group;
  mesh: SplatMesh | null;
  loaded: boolean;
  /** 0 to 1: faded in with the set. */
  fade: number;
  /** How high it's developed, in metres. */
  develop: number;
  /** Half its size across and front to back, in metres. */
  half: [number, number];
  cut: SplatEdit;
  ceil: SplatEditSdf;
  near: SplatEditSdf;
  slope: SplatEditSdf;
  dev: SplatEdit;
  devPlane: SplatEditSdf;
  band: SplatEdit;
  bandBox: SplatEditSdf;
  glow: SplatEdit;
  glowBox: SplatEditSdf;
  glowAmt: number;
  /** Where the eye stands inside, in its own metres, once worked out. */
  spot?: Point;
}

export class SplatRooms {
  readonly scene = new THREE.Scene();
  private spark: SparkRenderer;
  private shown = new Map<string, Shown>();
  private wanted = new Map<string, RoomSplat>();
  /** 0 the set, 1 inside the room on show. */
  private inside = { now: 0, target: 0 };
  /** Where the eye looks inside, degrees: turned (in the world) and tipped. */
  private look = { yaw: 0, pitch: -10 };
  private lookGoal: { yaw: number; pitch: number } | null = null;
  /** A scan couldn't be loaded; its room is drawn as before. */
  onfail: ((room: string) => void) | null = null;

  constructor(private host: SplatHost) {
    this.spark = new SparkRenderer({ renderer: host.renderer, onDirty: () => host.invalidate() });
    this.scene.add(this.spark);
  }

  /** Keeps the scans in step with the rooms that have one. One loaded already stays when only its address changed (kept). */
  sync(wanted: RoomSplat[]) {
    this.wanted = new Map(wanted.map((w) => [w.room, w]));
    for (const [room, s] of this.shown) {
      const want = this.wanted.get(room);
      const same = want && (want.source === s.data.source || (typeof want.source === "string" && !!s.data.kept));
      if (want && same) {
        s.data = { ...want, source: s.data.source, kept: s.data.kept || want.kept };
        s.half = halfOf(want.outline);
        s.spot = undefined;
        continue;
      }
      this.forget(room, s);
    }
  }

  private forget(room: string, s: Shown) {
    s.frame.removeFromParent();
    s.mesh?.dispose();
    this.shown.delete(room);
  }

  /** Loads the scan of the room opening as a set, if it has one. */
  load(room: string | null) {
    const data = room ? this.wanted.get(room) : undefined;
    if (!room || !data || this.shown.has(room)) return;
    const frame = new THREE.Group();
    frame.matrixAutoUpdate = false;
    const cut = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY, softEdge: 0.1 });
    const dev = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY, softEdge: 0.22 });
    const band = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.ADD_RGBA, softEdge: 0.07 });
    const glow = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.ADD_RGBA, softEdge: 0.12 });
    const s: Shown = {
      data,
      frame,
      mesh: null,
      loaded: false,
      fade: 0,
      develop: -0.3,
      half: halfOf(data.outline),
      cut,
      ceil: shape(cut),
      near: shape(cut),
      slope: shape(cut),
      dev,
      devPlane: shape(dev),
      band,
      bandBox: shape(band, SplatEditSdfType.BOX),
      glow,
      glowBox: shape(glow, SplatEditSdfType.BOX),
      glowAmt: 0,
    };
    for (const e of [cut, dev, band, glow]) frame.add(e);
    frame.visible = false;
    this.scene.add(frame);
    this.shown.set(room, s);
    void bytesOf(data.source)
      .then(async (bytes) => {
        if (this.shown.get(room) !== s) return;
        const mesh = new SplatMesh({ fileBytes: bytes, fileName: "light.spz" });
        mesh.opacity = 0;
        s.mesh = mesh;
        frame.add(mesh);
        await mesh.initialized;
        s.loaded = true;
        this.host.invalidate();
      })
      .catch(() => {
        if (this.shown.get(room) !== s) return;
        this.forget(room, s);
        this.wanted.delete(room);
        this.onfail?.(room);
        this.host.invalidate();
      });
  }

  /** How far the room on show's scan stands in for it: 0 (not yet) to 1. */
  covering(room: string | null): number {
    const s = room ? this.shown.get(room) : undefined;
    return s?.loaded && !s.data.off ? Math.min(1, s.fade * 1.3) : 0;
  }

  /** The room on show has a scan, loaded and showing. */
  get ready(): boolean {
    return !!this.current()?.loaded && !this.current()?.data.off;
  }

  private current(): Shown | null {
    return (this.host.setRoom && this.shown.get(this.host.setRoom)) || null;
  }

  // Inside.

  /** Into the room at eye height, looking across it (from its middle, the way the audience was: `spin`, degrees); or back out. */
  setInside(on: boolean, spin = 0) {
    this.inside.target = on && this.ready ? 1 : 0;
    if (on) {
      this.look = { yaw: this.facingIn() ?? -spin, pitch: -10 };
      this.lookGoal = null;
    }
    this.host.invalidate();
  }

  /** Standing off to one side of the room, the turn that looks across to its middle. */
  private facingIn(): number | null {
    const [eye, s] = [this.eye(), this.current()];
    const middle = s?.spot && intoRoom(s.data.outline, s.spot);
    return eye && middle ? yawTo(eye.pos, new THREE.Vector3(middle.x, EYE, middle.y).applyMatrix4(s!.frame.matrixWorld)) : null;
  }

  get isInside(): boolean {
    return this.inside.target > 0.5;
  }

  /** The hand turns the eye: by how far it moved, in pixels. */
  turnBy(dx: number, dy: number) {
    this.look.yaw -= dx * 0.22;
    this.look.pitch = Math.min(35, Math.max(-50, this.look.pitch + dy * 0.18));
    this.lookGoal = null;
    this.host.invalidate();
  }

  /** Turns the eye to a spot on the plan, looking a little down at it. */
  face(spot: { x: number; z: number }) {
    const eye = this.eye();
    if (!eye) return;
    const yaw = yawTo({ x: eye.pos.x, z: eye.pos.z }, spot);
    this.lookGoal = { yaw: nearestTurn(this.look.yaw, yaw), pitch: -24 };
    this.host.invalidate();
  }

  /** Where the eye is and which way it looks, in the world, and how far in; null outside. */
  view(): Inside | null {
    if (this.inside.now < 0.0005) return null;
    const eye = this.eye();
    return eye && { ...eye, amount: ease(this.inside.now) };
  }

  private eye(): { pos: THREE.Vector3; dir: THREE.Vector3 } | null {
    const s = this.current();
    const found = this.host.find(this.host.setRoom);
    if (!s || !found) return null;
    const pieces: Footprint[] = [];
    for (const pin of found.level.data.pins) {
      const spot = found.level.spots.get(pin.id);
      if (!spot || spot.room !== found.index) continue;
      const local = this.toLocal(s, spot.x, spot.z);
      const size = pin.size ?? [40, 40, 40];
      pieces.push({ x: local.x, y: local.z, r: Math.hypot(size[0], size[1]) / 2 / METRE });
    }
    const at = (s.spot ??= eyeSpot(s.data.outline, pieces));
    const pos = new THREE.Vector3(at.x, EYE, at.y).applyMatrix4(s.frame.matrixWorld);
    return { pos, dir: new THREE.Vector3(...lookDir(this.look.yaw, this.look.pitch)) };
  }

  /** A spot on the plan in a scan's own metres. */
  private toLocal(s: Shown, x: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x - s.data.at.x, 0, z - s.data.at.y).divideScalar(METRE).applyAxisAngle(UP, s.data.turn);
  }

  /**
   * Per frame: where each scan stands, how far it's in, its cuts for the side
   * it's seen from (`spin`, degrees), and the piece `picked` lit in it. True
   * while anything moves.
   */
  tick(dt: number, b: number, spin: number, picked: string | null): boolean {
    let moving = false;
    const still = this.host.still;
    const k = still ? 1 : 1 - Math.exp(-dt * 6);
    if (this.inside.target > 0 && !this.ready) this.inside.target = 0;
    const din = this.inside.target - this.inside.now;
    if (Math.abs(din) > 0.002 && !still) {
      this.inside.now += din * (1 - Math.exp(-dt * 3.2));
      moving = true;
    } else this.inside.now = this.inside.target;
    if (this.lookGoal) {
      const g = this.lookGoal;
      const kk = still ? 1 : 1 - Math.exp(-dt * 4);
      this.look.yaw += (g.yaw - this.look.yaw) * kk;
      this.look.pitch += (g.pitch - this.look.pitch) * kk;
      if (Math.abs(g.yaw - this.look.yaw) < 0.2 && Math.abs(g.pitch - this.look.pitch) < 0.2) this.lookGoal = null;
      moving = true;
    }
    for (const [room, s] of this.shown) {
      const found = this.host.find(room);
      const on = room === this.host.setRoom && !!found && b > 0.001 && s.loaded && !s.data.off;
      s.frame.visible = on;
      if (!on || !found || !s.mesh) {
        s.develop = -0.3;
        s.fade = 0;
        continue;
      }
      const { level } = found;
      level.group.updateMatrixWorld(true);
      const local = new THREE.Matrix4()
        .makeTranslation(s.data.at.x, SLAB, s.data.at.y)
        .multiply(new THREE.Matrix4().makeRotationY(-s.data.turn))
        .multiply(new THREE.Matrix4().makeScale(METRE, METRE, METRE));
      s.frame.matrix.multiplyMatrices(level.group.matrixWorld, local);
      s.frame.matrixWorldNeedsUpdate = true;
      s.frame.updateMatrixWorld(true);

      // Fades in with the set, then develops from the floor up.
      const fadeTo = Math.min(1, Math.max(0, b * 1.4 - 0.25));
      if (Math.abs(fadeTo - s.fade) > 0.003 && !still) {
        s.fade += (fadeTo - s.fade) * k;
        moving = true;
      } else s.fade = fadeTo;
      s.mesh.opacity = s.fade;
      const top = s.data.ceiling;
      const devTo = b > 0.6 ? top + 0.6 : -0.3;
      if (still) s.develop = devTo;
      else if (Math.abs(devTo - s.develop) > 0.01) {
        s.develop += Math.sign(devTo - s.develop) * Math.min(Math.abs(devTo - s.develop), dt * 1.9);
        moving = true;
      } else s.develop = devTo;
      place(s.devPlane, new THREE.Vector3(0, s.develop, 0), UP);
      const a = this.host.theme.palette.accent;
      s.bandBox.scale.set(s.half[0] + 0.3, 0.025, s.half[1] + 0.3);
      s.bandBox.position.set(0, s.develop, 0);
      s.bandBox.color.setRGB(a.x * 0.9, a.y * 0.9, a.z * 0.9);
      s.band.visible = s.develop > -0.2 && s.develop < top + 0.4;

      // The cuts, for the side the audience is on (none inside).
      s.cut.visible = this.inside.now < 0.5;
      const sr = (spin * Math.PI) / 180;
      // Towards the camera on the plan, then into the scan's own turn.
      const u = new THREE.Vector3(Math.sin(sr), 0, Math.cos(sr)).applyAxisAngle(UP, s.data.turn).normalize();
      const [hx, hz] = s.half;
      const reach = Math.abs(u.x) * hx + Math.abs(u.z) * hz;
      const ceiling = Math.max(1.9, top - 0.15);
      place(s.ceil, new THREE.Vector3(0, ceiling, 0), UP);
      // Half a metre in from the near wall: a scan's walls are a soft fog from outside.
      place(s.near, u.clone().multiplyScalar(reach - 0.5), u);
      // From the ceiling half a metre behind the middle down to 1.5 m at the near cut.
      const slopeOut = u.clone().multiplyScalar(ceiling - 1.5).addScaledVector(UP, reach);
      place(s.slope, u.clone().multiplyScalar(-0.5).setY(ceiling), slopeOut);

      moving = this.glowOn(s, found, picked, k) || moving;
    }
    return moving;
  }

  /** The piece picked or pointed at lights up in the scan, in a box round where it stands. */
  private glowOn(s: Shown, found: { level: Level; index: number }, picked: string | null, k: number): boolean {
    const { level } = found;
    const spot = picked ? level.spots.get(picked) : undefined;
    const glowTo = spot && spot.room === found.index ? 1 : 0;
    if (spot && glowTo) {
      const h = (level.heights.get(picked!) ?? 40) / METRE;
      const size = level.data.pins.find((p) => p.id === picked)?.size ?? [40, 40, 40];
      const local = this.toLocal(s, spot.x, spot.z);
      s.glowBox.position.set(local.x, h / 2, local.z);
      s.glowBox.rotation.set(0, -spot.angle + s.data.turn, 0);
      s.glowBox.scale.set(size[0] / METRE / 2 + 0.06, h / 2 + 0.06, size[1] / METRE / 2 + 0.06);
    }
    let moving = false;
    if (Math.abs(glowTo - s.glowAmt) > 0.01) {
      s.glowAmt += (glowTo - s.glowAmt) * k;
      moving = true;
    } else s.glowAmt = glowTo;
    s.glow.visible = s.glowAmt > 0.01;
    const a = this.host.theme.palette.accent;
    const g = 0.4 * s.glowAmt;
    s.glowBox.color.setRGB(a.x * g, a.y * g, a.z * g);
    return moving;
  }

  /** Draws the scan on show over the house, then `over` (lines drawn over a scan) on top of it. */
  render(over: THREE.Object3D | null) {
    const s = this.current();
    if (!s?.frame.visible) return;
    const r = this.host.renderer;
    r.autoClear = false;
    r.clearDepth();
    r.render(this.scene, this.host.camera);
    if (over?.visible) r.render(over, this.host.camera);
    r.autoClear = true;
  }

  dispose() {
    for (const [room, s] of this.shown) this.forget(room, s);
    this.spark.dispose?.();
  }
}

/** A light copy's bytes: fetched from its address, or a copy of a preview's (Spark takes the bytes it's given). */
async function bytesOf(source: string | ArrayBuffer): Promise<Uint8Array> {
  if (typeof source !== "string") return new Uint8Array(source.slice(0));
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Couldn't load the scan (${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}
