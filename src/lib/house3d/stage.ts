// Home's house in 3D, drawn with three.js. Seen from afar it's flat, like the
// plan; tap a room and it opens up as a set: its walls go up, the wall on
// your side stays down, every other room sinks away, and the camera comes
// down to watch it like a sitcom from the audience.
//
// Plan x is world X, plan y is world Z, and height is world Y. The camera
// turns `spin` degrees around the house and tips `tilt` from overhead, as the
// SVG house's projector does. It only draws while something moves.
//
// Each level is built in level.ts (with geometry.ts and shaders.ts), and the
// models of furniture and rooms are shown by models.ts.

import * as THREE from "three";
import type { Point } from "../api";
import type { Orbit } from "../plan";
import { backWall, facing, setSides, spreadPoint, type SetSide, type Taken } from "./set";
import { DOWN, GAP, SLAB, SMALL, STOREY, THICK, WALL } from "./geometry";
import { buildLevel, ease, type Level } from "./level";
import { Models } from "./models";
import type { Theme } from "./theme";
import type { Anchor3D, Frame3D, Level3D, Overlay3D, Preview3D, RoomPreview3D } from "./types";

// House3D loads the stage on its own, with three.js, and reads the theme with
// it. It takes the types from here too.
export { readTheme, type Theme } from "./theme";
export type * from "./types";

/** The house from afar: a long lens, nearly flat like the plan. */
const HOUSE_FOV = 14;
/** The set: tipped 73° from overhead (17° above level), a wider lens, a little room round it. */
const SET = { tilt: 73, fov: 30, margin: 1.12 };
const DEG = Math.PI / 180;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

export class HouseStage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(HOUSE_FOV, 1, 1, 20000);
  theme: Theme;
  data: Level3D[] = [];
  levels: Level[] = [];
  current: string | null = null;
  focus: string | null = null;
  hot: string | null = null;
  /** A zone or piece of furniture pointed at, by its name. */
  hotPart: string | null = null;
  /** The piece of furniture picked in the set. */
  selected: string | null = null;
  /** A model couldn't be loaded; its piece goes back to its blocks. */
  onmodelfail: ((pin: string) => void) | null = null;
  rails = 0;
  /** Room kept clear on the right, for a panel over the house. */
  aside = 0;
  w = 1;
  h = 1;
  /** Turns and tips on the house come straight away, without easing. */
  still: boolean;
  onframe: ((frame: Frame3D) => void) | null = null;

  /** How the house is turned from afar (the app's), and where the camera is now. */
  orbit: Orbit = { spin: -45, tilt: 55 };
  pose: Orbit = { spin: -45, tilt: 55 };
  private vs = 0;
  private vt = 0;
  /** Coming back from a set to the house's own turn. */
  private returning = false;
  /** The set's side, while a room is open. */
  side: SetSide | null = null;
  /** The room on show (kept while it folds away). */
  setRoom: string | null = null;
  /** In a set, where its zones' callouts start, kept apart from the rest. */
  private setMarks = new Map<string, THREE.Vector3>();
  /** In a set, the wall (index in the level's walls) the room's own callout starts on. */
  private setWall = -1;
  private drag: { x: number; y: number; spin: number; tilt: number; moved: boolean; samples: [number, number][] } | null = null;
  /** 0 the house, 1 the room as a set. */
  private blend = { from: 0, to: 0, t0: 0, dur: 0, now: 0 };
  /** What the house view looks at and how much it fits, eased between levels. */
  private look = { from: new THREE.Vector4(), to: new THREE.Vector4(), t0: 0, dur: 0 };
  private lookNow = new THREE.Vector4();
  private lastPose = { spin: NaN, tilt: NaN };
  private raf = 0;
  private last = 0;
  /** Models of furniture and rooms, previews, and the overlay over a room's. */
  private models = new Models(this);

  constructor(canvas: HTMLCanvasElement, theme: Theme, still: boolean) {
    this.theme = theme;
    this.still = still;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
  }

  private clock = () => performance.now();

  // Building.

  setLevels(levels: Level3D[], current: string | null) {
    this.data = levels;
    this.clear();
    this.models.sync();
    this.levels = levels.map((data, index) => buildLevel(data, index, this.theme));
    for (const l of this.levels) this.scene.add(l.group);
    // The overlay draws the room as it's drawn now.
    this.models.redrawOverlay();
    this.current = current ?? this.levels[0]?.id ?? null;
    if (this.setRoom && !this.find(this.setRoom)) this.setFocus(null);
    else this.spread();
    this.applyLevels(true);
    this.reframe(true);
    this.invalidate();
  }

  /** A new theme: everything is drawn again in its colours. */
  setTheme(theme: Theme) {
    this.theme = theme;
    this.models.setTheme(theme);
    this.setLevels(this.data, this.current);
  }

  private clear() {
    // Models are kept from one build to the next.
    this.models.detach();
    for (const l of this.levels) {
      l.hidden.dispose();
      this.scene.remove(l.group);
      l.group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      l.mats.forEach((m) => m.dispose());
    }
    this.levels = [];
  }

  /** Shows a model before it's kept, on its piece or on a spot for a new one; null takes it away. */
  setPreview(preview: Preview3D | null) {
    this.models.setPreview(preview);
  }

  /** Shows a room's model before it's kept, lined up with its room; null takes it away. */
  setRoomPreview(preview: RoomPreview3D | null) {
    this.models.setRoomPreview(preview);
  }

  /** Lines and boxes over a room's model in its set: its walls, the drawn room's, the pieces it found. */
  setOverlay(overlay: Overlay3D | null) {
    this.models.setOverlay(overlay);
  }

  setSelected(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    this.invalidate();
  }

  /** The piece under a point in the set: its blocks, or its model. */
  pickPiece(x: number, y: number): string | null {
    const found = this.open ? this.find(this.setRoom) : null;
    if (!found) return null;
    const { level, index } = found;
    const ray = this.ray(x, y);
    level.group.updateMatrixWorld(true);
    const models = this.models.pickable();
    const ids = new Map([...level.pieces].map(([id, n]) => [n, id]));
    const data = level.hidden.image.data as Uint8Array;
    for (const hit of ray.intersectObjects([level.pieceMesh, ...models], true)) {
      if (hit.object === level.pieceMesh) {
        const kind = (level.pieceMesh.geometry.getAttribute("aKind") as THREE.BufferAttribute).getX(hit.face?.a ?? 0);
        const id = ids.get(kind);
        // Hidden by its own model, it's picked by that; under the room's model, by its blocks.
        if (!id || (data[kind * 4] > 127 && level.covered !== index) || level.spots.get(id)?.room !== index) continue;
        return id;
      }
      let o: THREE.Object3D | null = hit.object;
      while (o && o.userData.pin === undefined) o = o.parent;
      if (o?.userData.pin) return o.userData.pin as string;
    }
    return null;
  }

  /** Where a point on the canvas lands on a room's floor, on the plan. In a set, only its room's. */
  floorAt(x: number, y: number): { room: string; at: Point } | null {
    const cur = this.currentLevel();
    if (!cur) return null;
    cur.group.updateMatrixWorld(true);
    for (const hit of this.ray(x, y).intersectObjects(cur.pick, false)) {
      const room = hit.object.userData.room as string;
      if (this.open && room !== this.focus) continue;
      const local = cur.group.worldToLocal(hit.point.clone());
      return { room, at: { x: local.x, y: local.z } };
    }
    return null;
  }

  private ray(x: number, y: number): THREE.Raycaster {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1), this.camera);
    return ray;
  }

  // Levels.

  setCurrent(id: string | null) {
    if (id === this.current) return;
    this.current = id;
    this.applyLevels(false);
    this.reframe(false);
    this.invalidate();
  }

  private currentLevel(): Level | undefined {
    return this.levels.find((l) => l.id === this.current) ?? this.levels[0];
  }

  find(roomId: string | null): { level: Level; index: number } | null {
    if (!roomId) return null;
    for (const level of this.levels) {
      const index = level.roomIndex.get(roomId);
      if (index != null) return { level, index };
    }
    return null;
  }

  /** A room is open as a set, or opening. */
  get open(): boolean {
    return this.blend.to > 0.5;
  }

  private applyLevels(now: boolean) {
    const cur = this.currentLevel();
    if (!cur) return;
    for (const l of this.levels) {
      const above = l.index > cur.index;
      const below = l.index < cur.index;
      if (this.open && l !== cur) {
        // Only the set: every other floor goes.
        l.lift.target = above ? STOREY * 0.6 : -STOREY * 0.3;
        l.fade.target = 0;
        l.dim.target = 0;
      } else {
        // From afar, floors above lift away and floors below stay, dimmed.
        l.lift.target = above ? STOREY * 0.8 : 0;
        l.fade.target = above ? 0 : 1;
        l.dim.target = below ? 0.62 : 0;
      }
      if (now || this.still) {
        l.lift.now = l.lift.target;
        l.fade.now = l.fade.target;
        l.dim.now = l.dim.target;
      }
    }
  }

  // The house from afar, and the set.

  /** The app's turn on the house, for the view from afar. */
  setOrbit(orbit: Orbit) {
    if (orbit.spin === this.orbit.spin && orbit.tilt === this.orbit.tilt) return;
    this.orbit = { ...orbit };
    this.invalidate();
  }

  setFocus(id: string | null) {
    if (id === this.focus) return;
    this.focus = id;
    const found = this.find(id);
    if (id && found) {
      // Face the room from the side nearest where the camera is, a long wall at the back.
      const sides = setSides(found.level.walls.filter((w) => w.room === found.index), this.pose.spin);
      this.side = sides[0] ?? { spin: this.pose.spin, wall: -1 };
      this.setRoom = id;
      this.spread();
      this.blendTo(1);
      this.models.load();
    } else {
      this.returning = true;
      this.blendTo(0);
    }
    this.applyLevels(false);
    this.invalidate();
  }

  /**
   * Keeps a set's callouts apart, for the side it's seen from: the room's
   * on top of its back wall, each zone's on a bit of its floor clear of its
   * furniture and the rest (furniture's start on the pieces themselves).
   */
  private spread() {
    this.setMarks.clear();
    this.setWall = -1;
    const found = this.find(this.setRoom);
    if (!found || !this.side) return;
    const { level, index } = found;
    const spin = this.side.spin;
    const elevation = 90 - SET.tilt;
    const own = level.walls.flatMap((w, k) => (w.room === index ? [k] : []));
    const back = backWall(
      own.map((k) => level.walls[k]),
      spin,
    );
    const taken: Taken[] = [];
    if (back >= 0) {
      this.setWall = own[back];
      const w = level.walls[this.setWall];
      taken.push({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2, h: WALL });
    }
    for (const pin of level.data.pins) {
      const m = pin.roomId === this.setRoom ? level.marks.get(pin.id) : undefined;
      // The whole piece, foot to top, as it stands on screen.
      const h = (level.heights.get(pin.id) ?? 0) + 2;
      if (m) taken.push({ x: m.x, y: m.z, h }, { x: m.x, y: m.z, h: h / 2 }, { x: m.x, y: m.z, h: 0 });
    }
    for (const zone of level.data.zones) {
      const area = zone.roomId === this.setRoom ? level.zoneAreas.get(zone.id) : undefined;
      const mid = level.marks.get(zone.id);
      if (!area || !mid) continue;
      const at = spreadPoint(area, { x: mid.x, y: mid.z }, taken, spin, elevation);
      this.setMarks.set(zone.id, new THREE.Vector3(at.x, mid.y, at.y));
      taken.push({ ...at, h: 0 });
    }
  }

  setHot(id: string | null) {
    if (id === this.hot) return;
    this.hot = id;
    this.invalidate();
  }

  setHotPart(id: string | null) {
    if (id === this.hotPart) return;
    this.hotPart = id;
    this.invalidate();
  }

  setAside(px: number) {
    if (Math.abs(px - this.aside) < 1) return;
    this.aside = px;
    this.invalidate();
  }

  setRails(px: number) {
    if (Math.abs(px - this.rails) < 1) return;
    this.rails = px;
    this.invalidate();
  }

  resize(w: number, h: number, dpr: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.renderer.setPixelRatio(Math.min(dpr, 2));
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.reframe(true);
    this.invalidate();
  }

  private blendTo(to: number) {
    if (this.blend.to === to) return;
    const dur = this.still ? 0 : to ? 1100 : 900;
    this.blend = { from: this.blend.now, to, t0: this.clock(), dur, now: dur ? this.blend.now : to };
  }

  /** What the view from afar fits: the level's middle, and the radius round it. */
  private framing(): THREE.Vector4 {
    const cur = this.currentLevel();
    const base = (cur?.index ?? 0) * STOREY + SLAB;
    const rooms = cur?.data.rooms ?? [];
    if (rooms.length === 0) return new THREE.Vector4(0, base, 0, 200);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of rooms) {
      x0 = Math.min(x0, r.rect.x);
      y0 = Math.min(y0, r.rect.y);
      x1 = Math.max(x1, r.rect.x + r.rect.w);
      y1 = Math.max(y1, r.rect.y + r.rect.h);
    }
    return new THREE.Vector4((x0 + x1) / 2, base, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2);
  }

  private reframe(now: boolean) {
    const to = this.framing();
    if (now || this.still || this.lookNow.w === 0) {
      this.lookNow.copy(to);
      this.look = { from: to.clone(), to: to.clone(), t0: 0, dur: 0 };
    } else this.look = { from: this.lookNow.clone(), to, t0: this.clock(), dur: 750 };
  }

  // Turning by hand. From afar it turns the house (the caller passes the new
  // turn on to the app); in a set it walks round the room and, let go, comes
  // to rest facing the nearest side.

  down(x: number, y: number) {
    this.drag = { x, y, spin: this.pose.spin, tilt: this.pose.tilt, moved: false, samples: [[this.clock(), this.pose.spin]] };
    this.vs = this.vt = 0;
    if (!this.open) this.drag = { ...this.drag, spin: this.orbit.spin, tilt: this.orbit.tilt };
  }

  /** The pointer moved: the new turn from afar (for the app), or null if it only moved the set. */
  move(x: number, y: number, range: [number, number]): { turned: boolean; orbit: Orbit | null } {
    const d = this.drag;
    if (!d) return { turned: false, orbit: null };
    const dx = x - d.x;
    const dy = y - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return { turned: false, orbit: null };
    d.moved = true;
    const spin = d.spin - dx * 0.4;
    if (!this.open) {
      const tilt = Math.min(Math.max(d.tilt - dy * 0.3, range[0]), range[1]);
      return { turned: true, orbit: { spin, tilt } };
    }
    this.pose = { spin, tilt: Math.min(Math.max(d.tilt - dy * 0.3, SET.tilt - 20), Math.min(86, SET.tilt + 10)) };
    const now = this.clock();
    d.samples.push([now, spin]);
    while (d.samples.length > 2 && now - d.samples[0][0] > 90) d.samples.shift();
    this.invalidate();
    return { turned: true, orbit: null };
  }

  /** Let go; true if it was a drag rather than a tap. */
  up(): boolean {
    const d = this.drag;
    this.drag = null;
    if (!d?.moved) return false;
    if (this.open) {
      const [t0, s0] = d.samples[0];
      const [t1, s1] = d.samples[d.samples.length - 1];
      const v = t1 > t0 ? ((s1 - s0) / (t1 - t0)) * 1000 : 0;
      const found = this.find(this.setRoom);
      if (found) {
        const sides = setSides(found.level.walls.filter((w) => w.room === found.index), this.pose.spin + v * 0.22);
        if (sides[0]) this.side = sides[0];
        this.spread();
      }
      this.vs = v * 0.5;
    }
    // A frame to say the hand has let go.
    this.invalidate();
    return true;
  }

  /** The room under a point on the canvas; in a set, only the room on show. */
  pick(x: number, y: number): string | null {
    const cur = this.currentLevel();
    if (!cur) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1), this.camera);
    cur.group.updateMatrixWorld(true);
    for (const hit of ray.intersectObjects(cur.pick, false)) {
      const id = hit.object.userData.room as string;
      if (!this.open || id === this.focus) return id;
    }
    return null;
  }

  // The frame loop: it only runs while something moves.

  invalidate() {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  private tick(now: number) {
    this.raf = 0;
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 1 / 60);
    this.last = now;
    let moving = false;

    // The pose: into the set, round it, back out to the house's turn, or with the house.
    if (this.open) {
      // In a set the hand moves the camera itself (move()); let go, it settles on a side.
      if (this.side && !this.drag) moving = this.spring({ spin: this.side.spin, tilt: SET.tilt }, dt) || moving;
    } else if (this.drag) {
      // Turning the house by hand: the camera goes with the hand, straight away.
      this.returning = false;
      this.pose = { ...this.orbit };
    } else {
      if (this.returning) {
        const goal = { spin: this.pose.spin + wrap(this.orbit.spin - this.pose.spin), tilt: this.orbit.tilt };
        moving = this.spring(goal, dt) || moving;
        if (!moving) {
          this.returning = false;
          this.pose = { ...this.orbit };
        }
      } else this.pose = { ...this.orbit };
    }

    const bl = this.blend;
    if (bl.dur) {
      const t = Math.min(1, (this.clock() - bl.t0) / bl.dur);
      bl.now = lerp(bl.from, bl.to, ease(t));
      if (t < 1) moving = true;
      else bl.dur = 0;
    } else bl.now = bl.to;
    if (bl.now === 0 && !this.focus) {
      this.setRoom = null;
      this.side = null;
    }

    if (this.look.dur > 0) {
      const t = Math.min(1, (this.clock() - this.look.t0) / this.look.dur);
      const e = ease(t);
      const { from, to } = this.look;
      this.lookNow.set(lerp(from.x, to.x, e), lerp(from.y, to.y, e), lerp(from.z, to.z, e), lerp(from.w, to.w, e));
      if (t < 1) moving = true;
      else this.look.dur = 0;
    }

    // Callouts wait for the camera only, not for walls.
    let camMoving = moving || this.pose.spin !== this.lastPose.spin || this.pose.tilt !== this.lastPose.tilt;
    this.lastPose = { ...this.pose };

    const k = this.still ? 1 : 1 - Math.exp(-dt * 7);
    const cur = this.currentLevel();
    for (const l of this.levels) {
      for (const e of [l.lift, l.fade, l.dim]) {
        const d = e.target - e.now;
        // Lifts are in plan units, the rest 0 to 1.
        if (Math.abs(d) > (e === l.lift ? 0.05 : 0.002)) {
          e.now += d * k;
          moving = true;
          // Only the level on show moving holds the names back.
          if (e === l.lift && l === cur) camMoving = true;
        } else e.now = e.target;
      }
      l.group.position.y = l.index * STOREY + l.lift.now;
      l.group.visible = l.fade.now > 0.01;
      this.paint(l, l === cur);
      if (this.raiseWalls(l, l === cur, dt)) moving = true;
    }
    if (this.models.tick(dt, this.blend.now, this.hotPart ?? this.selected)) moving = true;

    this.place();
    this.renderer.render(this.scene, this.camera);
    this.onframe?.({
      anchors: this.anchors(),
      settled: !camMoving && !this.drag,
      open: this.open,
      turning: !this.open && !!this.drag?.moved,
    });
    // One more frame after the camera stops, to say it has.
    if (moving || camMoving) this.invalidate();
    else this.last = 0;
  }

  /** A critically damped spring towards a pose; true while it's still moving. */
  private spring(goal: Orbit, dt: number): boolean {
    if (this.still) {
      this.pose = { ...goal };
      return false;
    }
    const w = 6.5;
    const ds = wrap(goal.spin - this.pose.spin);
    const dtl = goal.tilt - this.pose.tilt;
    this.vs += (w * w * ds - 2 * w * this.vs) * dt;
    this.vt += (w * w * dtl - 2 * w * this.vt) * dt;
    this.pose = { spin: this.pose.spin + this.vs * dt, tilt: this.pose.tilt + this.vt * dt };
    // Close enough not to see the last step.
    const still = Math.abs(ds) < 0.2 && Math.abs(dtl) < 0.2 && Math.abs(this.vs) < 1 && Math.abs(this.vt) < 1;
    if (still) {
      this.pose = { spin: this.pose.spin + ds, tilt: goal.tilt };
      this.vs = this.vt = 0;
    }
    return !still;
  }

  /** The level's uniforms for this frame. */
  private paint(l: Level, isCur: boolean) {
    const b = this.blend.now;
    // The rest of the house is gone well before the set is up.
    const quick = Math.min(1, b * 2.2);
    const solo = isCur && this.setRoom ? (l.roomIndex.get(this.setRoom) ?? -1) : -1;
    const lit = isCur && this.focus ? (l.roomIndex.get(this.focus) ?? -1) : -1;
    const hot = isCur && this.hot ? (l.roomIndex.get(this.hot) ?? -1) : -1;
    const picked = this.hotPart ?? this.selected;
    const sel = picked ? (l.pieces.get(picked) ?? -1) : -1;
    const hotZone = isCur && this.hotPart ? (l.zoneIndex.get(this.hotPart) ?? -1) : -1;
    for (const m of l.mats) {
      const u = m.uniforms;
      u.uDim.value = l.dim.now;
      u.uFade.value = l.fade.now;
      u.uLit.value = lit;
      u.uHot.value = hot;
      u.uHotZone.value = hotZone;
      // On other floors every room is one of the rest (999 matches none).
      u.uSolo.value = b > 0.001 && this.setRoom ? (isCur ? solo : 999) : -1;
      u.uOthers.value = 1 - quick;
      u.uLitAmt.value = lerp(1, 0.3, b);
      u.uWallFade.value = b * 0.5;
    }
    l.pieceMat.uniforms.uGrow.value = lerp(SMALL, 1, b);
    l.pieceMat.uniforms.uLitMix.value = lerp(0.8, 0.4, b);
    l.pieceMat.uniforms.uSel.value = sel;
  }

  /** The set's walls go up, but not the one(s) on the audience's side; the rest stay down. */
  private raiseWalls(l: Level, isCur: boolean, dt: number): boolean {
    const solo = isCur && this.open && this.setRoom ? (l.roomIndex.get(this.setRoom) ?? -1) : -1;
    const pos = l.wallGeo.getAttribute("position") as THREE.BufferAttribute;
    let moving = false;
    let changed = false;
    for (const w of l.walls) {
      const target = w.room === solo && !facing(w.normal, this.pose.spin) ? WALL : DOWN;
      const d = target - w.h;
      if (d === 0) continue;
      if (Math.abs(d) > 0.05 && !this.still) {
        w.h += d * (1 - Math.exp(-dt * 5.5));
        moving = true;
      } else w.h = target;
      for (const v of w.tops) pos.setY(v, SLAB + w.h);
      changed = true;
    }
    if (changed) pos.needsUpdate = true;
    return moving;
  }

  /** The camera, between the house from afar (long lens, far off) and the set (closer, wider). */
  private place() {
    const [x, y, z, r] = this.lookNow.toArray();
    const s = this.pose.spin * DEG;
    const t = this.pose.tilt * DEG;
    const dir = new THREE.Vector3(Math.sin(t) * Math.sin(s), Math.cos(t), Math.sin(t) * Math.cos(s));
    const availW = Math.max(80, this.w - 2 * this.rails - 32);
    const availH = Math.max(80, this.h - 48);
    const tanV = Math.tan((HOUSE_FOV * DEG) / 2);
    const tanH = tanV * this.camera.aspect;
    const halfH = r * Math.cos(t) + Math.sin(t) * 6;
    const far = Math.max(r / (tanH * (availW / this.w)), halfH / (tanV * (availH / this.h))) + r * 0.35;
    let target = new THREE.Vector3(x, y, z);
    let dist = far;
    let fov = HOUSE_FOV;
    const b = this.blend.now;
    const set = b > 0.0005 ? this.fitSet(dir) : null;
    if (set) {
      target = target.lerp(set.target, b);
      dist = Math.exp(lerp(Math.log(far), Math.log(set.dist), b));
      fov = lerp(HOUSE_FOV, SET.fov, b);
    }
    this.camera.fov = fov;
    this.camera.position.copy(target).addScaledVector(dir, dist);
    this.camera.lookAt(target);
    this.camera.near = Math.max(1, dist * 0.08);
    this.camera.far = dist * 4 + 3000;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Where the camera stands to fit the room on show as a set, seen along `dir`. */
  private fitSet(dir: THREE.Vector3): { target: THREE.Vector3; dist: number } | null {
    const found = this.find(this.setRoom);
    if (!found) return null;
    const base = found.level.index * STOREY + SLAB;
    const pts = found.level.corners[found.index].flatMap((c) => [new THREE.Vector3(c.x, base, c.y), new THREE.Vector3(c.x, base + WALL, c.y)]);
    const fwd = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const tanV = Math.tan((SET.fov * DEG) / 2);
    const tanH = tanV * this.camera.aspect;
    const aw = Math.max(80, this.w - this.aside - 2 * this.rails - 40) / this.w / SET.margin;
    // Clear of the room's name and things along the bottom of the stage.
    const below = Math.min(150, this.h * 0.2);
    const ah = Math.max(80, this.h - 40 - below) / this.h / SET.margin;
    const cy = ((below - 24) / 2 / (this.h / 2)) * tanV;
    const target = new THREE.Vector3();
    for (const p of pts) target.add(p);
    target.divideScalar(pts.length);
    const q = new THREE.Vector3();
    let dist = 0;
    for (let pass = 0; pass < 3; pass++) {
      dist = 0;
      for (const p of pts) {
        q.subVectors(p, target);
        const depth = q.dot(dir);
        dist = Math.max(dist, depth + Math.abs(q.dot(right)) / (tanH * aw), depth + Math.abs(q.dot(up)) / (tanV * ah));
      }
      // Centre what's seen.
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const p of pts) {
        q.subVectors(p, target);
        const depth = dist - q.dot(dir);
        x0 = Math.min(x0, q.dot(right) / depth);
        x1 = Math.max(x1, q.dot(right) / depth);
        y0 = Math.min(y0, q.dot(up) / depth);
        y1 = Math.max(y1, q.dot(up) / depth);
      }
      target.addScaledVector(right, ((x0 + x1) / 2) * dist).addScaledVector(up, ((y0 + y1) / 2 - cy) * dist);
    }
    // Centred in what's left of a panel over the house.
    target.addScaledVector(right, (this.aside / this.w) * tanH * dist);
    return { target, dist };
  }

  /** Where each room, zone and piece of the level in view is on the canvas. */
  private anchors(): Map<string, Anchor3D> {
    const out = new Map<string, Anchor3D>();
    const cur = this.currentLevel();
    if (!cur) return out;
    cur.group.updateMatrixWorld(true);
    const grow = lerp(SMALL, 1, this.blend.now);
    const v = new THREE.Vector3();
    const inSet = !!this.side && this.blend.to > 0;
    const wall = inSet && this.setWall >= 0 ? cur.walls[this.setWall] : undefined;
    for (const [id, local] of cur.marks) {
      v.copy((inSet && this.setMarks.get(id)) || local);
      // A piece's callout starts on its top.
      const h = cur.heights.get(id);
      if (h != null) v.y += h * grow + 2;
      // The room's own, in a set, on the middle of its back wall's top.
      if (wall && id === this.setRoom) {
        const n = wall.normal;
        const inward = GAP + THICK / 2;
        v.set((wall.a.x + wall.b.x) / 2 - n.x * inward, SLAB + Math.max(0, wall.h), (wall.a.y + wall.b.y) / 2 - n.y * inward);
      }
      v.applyMatrix4(cur.group.matrixWorld).project(this.camera);
      const x = ((v.x + 1) / 2) * this.w;
      const y = ((1 - v.y) / 2) * this.h;
      out.set(id, { id, x, y, seen: v.z < 1 && x >= 0 && x <= this.w && y >= 0 && y <= this.h });
    }
    return out;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.clear();
    this.models.dispose();
    this.renderer.dispose();
  }
}
