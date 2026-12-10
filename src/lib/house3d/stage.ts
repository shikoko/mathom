// Home's house in 3D, drawn with three.js. Seen from afar it's flat, like the
// plan; tap a room and it opens up as a set: its walls go up, the wall on
// your side stays down, every other room sinks away, and the camera comes
// down to watch it like a sitcom from the audience.
//
// Plan x is world X, plan y is world Z, and height is world Y. The camera
// turns `spin` degrees around the house and tips `tilt` from overhead, as the
// SVG house's projector does. It only draws while something moves.

import * as THREE from "three";
import type { Point } from "../api";
import { cornersOf, type Orbit, type RoomShape, type ZoneShape } from "../plan";
import { roomHue } from "../colours";
import { inside, insetPolygon, middleOf, outwardNormals, triangulate } from "../shape";
import {
  backWall,
  facing,
  pieceHeight,
  pieceParts,
  pieceSize,
  placePiece,
  setSides,
  spreadPoint,
  wallsOf,
  type SetSide,
  type SetWall,
  type Taken,
} from "./set";

export interface Pin3D {
  id: string;
  roomId: string;
  x: number;
  y: number;
  name: string;
}

export interface Level3D {
  id: string;
  rooms: RoomShape[];
  zones: ZoneShape[];
  pins: Pin3D[];
}

/** Where a room, zone or piece of furniture is on the canvas. */
export interface Anchor3D {
  id: string;
  x: number;
  y: number;
  /** In front of the camera and on the canvas. */
  seen: boolean;
}

export interface Frame3D {
  anchors: Map<string, Anchor3D>;
  /** Nothing is moving: the camera is where it's headed. */
  settled: boolean;
  /** A room is open as a set, or opening. */
  open: boolean;
}

/** Floor to floor, floor thickness and wall height, in plan units. */
const STOREY = 116;
const SLAB = 8;
const WALL = 104;
/** A wall that's down sits just under the floor. */
const DOWN = -0.3;
/** Rooms are drawn this far in from their edges, and walls are this thick. */
const GAP = 3;
const THICK = 4;
/** The house from afar: a long lens, nearly flat like the plan. */
const HOUSE_FOV = 14;
/** The set: tipped 73° from overhead (17° above level), a wider lens, a little room round it. */
const SET = { tilt: 73, fov: 30, margin: 1.12 };
/** Furniture from afar stands at this share of its height. */
const SMALL = 0.35;
const DEG = Math.PI / 180;

export interface Palette {
  bg: THREE.Vector3;
  tile: THREE.Vector3;
  tileHover: THREE.Vector3;
  tileWall: THREE.Vector3;
  tileWallDark: THREE.Vector3;
  tileDot: THREE.Vector3;
  accent: THREE.Vector3;
  accentFloor: THREE.Vector3;
  accentWall: THREE.Vector3;
  accentWallDark: THREE.Vector3;
  pin: THREE.Vector3;
  text2: THREE.Vector3;
}

export interface Theme {
  palette: Palette;
  /** Any CSS colour, as the page shows it over the background. */
  colour: (css: string) => THREE.Vector3;
}

/** The theme's colours, as the browser works them out (tokens may be color-mix()). */
export function readTheme(host: HTMLElement): Theme {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const resolve = (css: string) => {
    const probe = document.createElement("span");
    probe.style.color = css;
    host.appendChild(probe);
    const out = getComputedStyle(probe).color;
    probe.remove();
    return out;
  };
  const bg = resolve("var(--bg)");
  const colour = (css: string) => {
    // Painted over the background, so see-through colours come out as they look.
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = resolve(css);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return new THREE.Vector3(r / 255, g / 255, b / 255);
  };
  const token = (name: string) => colour(`var(--${name})`);
  return {
    colour,
    palette: {
      bg: token("bg"),
      tile: token("tile"),
      tileHover: token("tile-hover"),
      tileWall: token("tile-wall"),
      tileWallDark: token("tile-wall-dark"),
      tileDot: token("tile-dot"),
      accent: token("accent"),
      accentFloor: token("accent-floor"),
      accentWall: token("accent-wall"),
      accentWallDark: token("accent-wall-dark"),
      pin: token("pin"),
      text2: token("text-2"),
    },
  };
}

// Shaders. Colours are the theme's sRGB values as they are, so the canvas
// matches the CSS around it. Every room carries its index (aRoom) and its own
// colour, if it has one (aTint, with how much in w). One room can be on its
// own (uSolo), with the rest sinking and fading (uOthers 1 to 0).

const COMMON_VERT = /* glsl */ `
  attribute float aRoom;
  attribute vec4 aTint;
  uniform float uSolo, uOthers;
  varying float vRoom;
  varying float vOther;
  varying vec4 vTint;
  varying vec3 vLocal;
  float otherRoom() { return step(-0.5, uSolo) * step(0.5, abs(aRoom - uSolo)); }
  float sink(inout vec3 p) {
    float other = otherRoom();
    p.y -= other * (1.0 - uOthers) * 24.0;
    vRoom = aRoom;
    vOther = other;
    vTint = aTint;
    vLocal = position;
    return other;
  }
`;

const COMMON_FRAG = /* glsl */ `
  uniform vec3 uBg;
  uniform float uLit, uHot, uDim, uFade, uOthers;
  varying float vRoom;
  varying float vOther;
  varying vec4 vTint;
  varying vec3 vLocal;
  float isRoom(float index) { return 1.0 - step(0.5, abs(vRoom - index)); }
  vec4 finish(vec3 c) {
    c = mix(c, uBg, uDim);
    float a = uFade * mix(1.0, uOthers, vOther);
    if (a < 0.01) discard;
    return vec4(c, a);
  }
`;

const FLOOR_VERT = /* glsl */ `
  ${COMMON_VERT}
  attribute float aKind;
  attribute float aZone;
  varying float vKind;
  varying float vZone;
  void main() {
    vec3 p = position;
    sink(p);
    vKind = aKind;
    vZone = aZone;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const FLOOR_FRAG = /* glsl */ `
  ${COMMON_FRAG}
  uniform vec3 uTile, uHover, uDot, uAccent, uAccentFloor;
  uniform float uLitAmt, uHotZone;
  varying float vKind;
  varying float vZone;
  void main() {
    float lit = isRoom(uLit) * uLitAmt;
    float hot = isRoom(uHot) * (1.0 - lit);
    // Kinds: 0 a room's floor, 1 a zone's panel, 2 the line round a zone.
    float edge = step(1.5, vKind);
    float zone = step(0.5, vKind) * (1.0 - edge);
    float hotZone = (1.0 - step(0.5, abs(vZone - uHotZone))) * step(-0.5, vZone);
    // A coloured room: its colour mixed into the tile, a little more on hover.
    vec3 tile = mix(uTile, vTint.rgb, 0.12 * vTint.a);
    vec3 hover = mix(uHover, vTint.rgb, 0.18 * vTint.a);
    vec3 base = mix(tile, hover, hot);
    // Zones are panels a tone darker; in the lit room, an accent tint.
    base = mix(base, mix(base, uBg, 0.45), zone);
    base = mix(base, uAccentFloor, lit * (0.55 + 0.45 * zone));
    // A zone's name pointed at lights its panel.
    base = mix(base, uAccentFloor, hotZone * zone * 0.8);
    // The line round a zone: the dots' colour, the accent in a lit room.
    vec3 line = mix(mix(uTile, uDot, 0.85), uAccent, max(isRoom(uLit) * 0.55, hotZone));
    base = mix(base, line, edge);
    // The plan's dot grid, on the 10-unit snap.
    vec2 g = mod(vLocal.xz + 5.0, 10.0) - 5.0;
    float d = length(g);
    float aa = fwidth(d) * 0.8;
    float dotv = 1.0 - smoothstep(1.9 - aa, 1.9 + aa, d);
    vec3 dotc = mix(uDot, mix(uTile, vTint.rgb, 0.45), vTint.a);
    dotc = mix(dotc, uAccent, lit * 0.55);
    gl_FragColor = finish(mix(base, dotc, dotv * (1.0 - 0.3 * zone) * (1.0 - edge)));
  }
`;

const SIDE_VERT = /* glsl */ `
  ${COMMON_VERT}
  attribute float aKind;
  uniform float uGrow, uGrowRest, uFloorY;
  varying vec3 vN;
  varying float vUp;
  varying float vKind;
  void main() {
    vec3 p = position;
    // Furniture grows up from the floor as its room opens.
    p.y = uFloorY + (p.y - uFloorY) * mix(uGrow, uGrowRest, otherRoom());
    sink(p);
    vN = normalize(normalMatrix * normal);
    vUp = normal.y;
    vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const SIDE_FRAG = /* glsl */ `
  ${COMMON_FRAG}
  uniform vec3 uWall, uWallDark, uCap, uAccentWall, uAccentWallDark, uSelColor;
  uniform float uLitMix, uWallFade, uFloorY, uSel;
  varying vec3 vN;
  varying float vUp;
  varying float vKind;
  void main() {
    // Faces turned to the left of the screen are in shade, as on the SVG house.
    float side = smoothstep(-0.25, 0.25, vN.x);
    vec3 wall = mix(uWallDark, uWall, side);
    wall = mix(wall, vTint.rgb, 0.12 * vTint.a);
    vec3 accent = mix(uAccentWallDark, uAccentWall, side);
    vec3 c = mix(wall, accent, isRoom(uLit) * uLitMix);
    float cap = step(0.5, vUp);
    c = mix(c, uCap, cap);
    // The piece of furniture pointed at.
    float sel = 1.0 - step(0.5, abs(vKind - uSel));
    c = mix(c, mix(uSelColor * 0.75, uSelColor, side), sel * 0.9);
    // Walls fade up into the dark; their top edge stays crisp.
    float up = clamp((vLocal.y - uFloorY) / ${WALL.toFixed(1)}, 0.0, 1.0);
    c = mix(c, uBg, up * uWallFade * (1.0 - cap));
    gl_FragColor = finish(c);
  }
`;

// Geometry.

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  room: number[] = [];
  kind: number[] = [];
  tint: number[] = [];
  zone: number[] = [];
  /** The zone what's added now belongs to (-1 none). */
  inZone = -1;

  private vertex(v: number[], n: number[], room: number, kind: number, tint: number[]) {
    this.pos.push(v[0], v[1], v[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.room.push(room);
    this.kind.push(kind);
    this.tint.push(tint[0], tint[1], tint[2], tint[3]);
    this.zone.push(this.inZone);
  }

  /** A quad, wound to face along n whichever way its corners came. */
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], room: number, kind: number, tint: number[]) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const order = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0 ? [a, b, c, a, c, d] : [a, d, c, a, c, b];
    for (const p of order) this.vertex(p, n, room, kind, tint);
  }

  /** A flat floor over `corners`, facing up. */
  floor(corners: Point[], y: number, room: number, kind: number, tint: number[]) {
    for (const [p, q, r] of triangulate(corners)) {
      const cross = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      for (const v of cross > 0 ? [p, r, q] : [p, q, r]) this.vertex([v.x, y, v.y], [0, 1, 0], room, kind, tint);
    }
  }

  /** The sides of a prism over `corners`, from y0 to y1, facing out. */
  sides(corners: Point[], y0: number, y1: number, room: number, kind: number, tint: number[]) {
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % corners.length];
      const n = outward(corners, i);
      this.quad([p.x, y0, p.y], [q.x, y0, q.y], [q.x, y1, q.y], [p.x, y1, p.y], [n.x, 0, n.y], room, kind, tint);
    });
  }

  /** A box w wide along `angle` (radians, in the plan) and d deep, with its top. */
  block(x: number, z: number, w: number, d: number, angle: number, y0: number, h: number, room: number, kind: number, tint: number[]) {
    const ux = Math.cos(angle);
    const uz = Math.sin(angle);
    const at = (a: number, b: number) => ({ x: x + ux * a - uz * b, y: z + uz * a + ux * b });
    const corners = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
    this.sides(corners, y0, y0 + h, room, kind, tint);
    this.floor(corners, y0 + h, room, kind, tint);
  }

  get count(): number {
    return this.pos.length / 3;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("aRoom", new THREE.Float32BufferAttribute(this.room, 1));
    g.setAttribute("aKind", new THREE.Float32BufferAttribute(this.kind, 1));
    g.setAttribute("aTint", new THREE.Float32BufferAttribute(this.tint, 4));
    g.setAttribute("aZone", new THREE.Float32BufferAttribute(this.zone, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** The outward normal of edge i of a polygon, either winding. */
function outward(corners: Point[], i: number): Point {
  let area = 0;
  corners.forEach((p, k) => {
    const q = corners[(k + 1) % corners.length];
    area += p.x * q.y - q.x * p.y;
  });
  const p = corners[i];
  const q = corners[(i + 1) % corners.length];
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const s = area > 0 ? 1 : -1;
  return { x: (s * (q.y - p.y)) / len, y: (-s * (q.x - p.x)) / len };
}

interface Wall extends SetWall {
  room: number;
  h: number;
  /** Vertex indices of its top corners. */
  tops: number[];
}

interface Eased {
  now: number;
  target: number;
}

interface Level {
  id: string;
  index: number;
  data: Level3D;
  group: THREE.Group;
  roomIndex: Map<string, number>;
  corners: Point[][];
  walls: Wall[];
  wallGeo: THREE.BufferGeometry;
  mats: THREE.ShaderMaterial[];
  pieceMat: THREE.ShaderMaterial;
  wallMat: THREE.ShaderMaterial;
  pick: THREE.Mesh[];
  /** Where each room's, zone's and piece's callout starts, on the floor (pieces: at their foot). */
  marks: Map<string, THREE.Vector3>;
  /** How tall each piece stands. */
  heights: Map<string, number>;
  /** The piece index each piece of furniture is drawn with (from 1). */
  pieces: Map<string, number>;
  /** Each zone's index, as its floor is drawn with, and its area. */
  zoneIndex: Map<string, number>;
  zoneAreas: Map<string, Point[]>;
  lift: Eased;
  fade: Eased;
  dim: Eased;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const NO_TINT = [0, 0, 0, 0];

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
  rails = 0;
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
    this.levels = levels.map((data, index) => this.build(data, index));
    for (const l of this.levels) this.scene.add(l.group);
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
    this.setLevels(this.data, this.current);
  }

  private clear() {
    for (const l of this.levels) {
      this.scene.remove(l.group);
      l.group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      l.mats.forEach((m) => m.dispose());
    }
    this.levels = [];
  }

  private uniforms(extra: Record<string, THREE.Vector3>) {
    const p = this.theme.palette;
    const base: Record<string, THREE.IUniform> = {
      uBg: { value: p.bg },
      uLit: { value: -1 },
      uHot: { value: -1 },
      uHotZone: { value: -1 },
      uDim: { value: 0 },
      uFade: { value: 1 },
      uLitAmt: { value: 1 },
      uLitMix: { value: 0.8 },
      uSolo: { value: -1 },
      uOthers: { value: 1 },
      uGrow: { value: 1 },
      uGrowRest: { value: 1 },
      uFloorY: { value: SLAB },
      uWallFade: { value: 0 },
      uSel: { value: -1 },
      uSelColor: { value: p.accent },
    };
    for (const [k, v] of Object.entries(extra)) base[k] = { value: v };
    return base;
  }

  private material(vertexShader: string, fragmentShader: string, extra: Record<string, THREE.Vector3>) {
    return new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, uniforms: this.uniforms(extra) });
  }

  private tintOf(color: string | null | undefined): number[] {
    const css = roomHue(color);
    if (!css) return NO_TINT;
    const c = this.theme.colour(css);
    return [c.x, c.y, c.z, 1];
  }

  private build(data: Level3D, index: number): Level {
    const p = this.theme.palette;
    const group = new THREE.Group();
    group.position.y = index * STOREY;
    const roomIndex = new Map(data.rooms.map((r, i) => [r.id, i]));
    const corners = data.rooms.map((r) => cornersOf(r));
    const tints = data.rooms.map((r) => this.tintOf(r.color));
    const marks = new Map<string, THREE.Vector3>();
    const pick: THREE.Mesh[] = [];

    // What a tap lands on: each room's floor.
    data.rooms.forEach((room, i) => {
      const b = new Builder();
      b.floor(insetPolygon(corners[i], GAP), SLAB, i, 0, NO_TINT);
      const mesh = new THREE.Mesh(b.geometry(), new THREE.MeshBasicMaterial());
      mesh.userData.room = room.id;
      mesh.visible = false;
      group.add(mesh);
      pick.push(mesh);
      const mid = middleOf(corners[i]);
      marks.set(room.id, new THREE.Vector3(mid.x, SLAB, mid.y));
    });

    // Floors, with zones as panels on them.
    const fb = new Builder();
    data.rooms.forEach((_, i) => fb.floor(insetPolygon(corners[i], GAP), SLAB, i, 0, tints[i]));
    const zoneIndex = new Map<string, number>();
    const zoneAreas = new Map<string, Point[]>();
    data.zones.forEach((zone, z) => {
      const i = roomIndex.get(zone.roomId);
      if (i == null) return;
      const zc = cornersOf(zone);
      const area = insetPolygon(zc, GAP);
      fb.inZone = z;
      fb.floor(area, SLAB + 0.4, i, 1, zone.color ? this.tintOf(zone.color) : tints[i]);
      // A line round it, so it reads as its own place on the floor: flat,
      // and a low strip standing up, as seen from low down in a set.
      const inner = insetPolygon(area, 1.6);
      const normals = outwardNormals(area);
      area.forEach((a, k) => {
        const b = area[(k + 1) % area.length];
        fb.floor([a, b, inner[(k + 1) % area.length], inner[k]], SLAB + 0.8, i, 2, NO_TINT);
        const [y0, y1] = [SLAB + 0.4, SLAB + 2.2];
        for (const n of [normals[k], { x: -normals[k].x, y: -normals[k].y }])
          fb.quad([a.x, y0, a.y], [b.x, y0, b.y], [b.x, y1, b.y], [a.x, y1, a.y], [n.x, 0, n.y], i, 2, NO_TINT);
      });
      fb.inZone = -1;
      zoneIndex.set(zone.id, z);
      zoneAreas.set(zone.id, area);
      const mid = middleOf(zc);
      marks.set(zone.id, new THREE.Vector3(mid.x, SLAB + 0.5, mid.y));
    });
    const floorMat = this.material(FLOOR_VERT, FLOOR_FRAG, {
      uTile: p.tile,
      uHover: p.tileHover,
      uDot: p.tileDot,
      uAccent: p.accent,
      uAccentFloor: p.accentFloor,
    });
    floorMat.polygonOffset = true;
    floorMat.polygonOffsetFactor = -1;
    floorMat.polygonOffsetUnits = -1;
    const floor = new THREE.Mesh(fb.geometry(), floorMat);
    floor.renderOrder = 1;
    group.add(floor);

    // The slab's edges.
    const sb = new Builder();
    data.rooms.forEach((_, i) => sb.sides(insetPolygon(corners[i], GAP), 0, SLAB, i, 0, tints[i]));
    const sideMat = this.material(SIDE_VERT, SIDE_FRAG, {
      uWall: p.tileWall,
      uWallDark: p.tileWallDark,
      uCap: p.tile,
      uAccentWall: p.accentWall,
      uAccentWallDark: p.accentWallDark,
    });
    group.add(new THREE.Mesh(sb.geometry(), sideMat));

    // Furniture as set pieces, back to the nearest wall.
    const pb = new Builder();
    const heights = new Map<string, number>();
    const pieces = new Map<string, number>();
    data.pins.forEach((pin, n) => {
      const i = roomIndex.get(pin.roomId);
      if (i == null) return;
      const [, depth] = pieceSize(pin.name);
      const at = placePiece(pin, corners[i], depth, GAP + THICK);
      const ux = Math.cos(at.angle);
      const uz = Math.sin(at.angle);
      for (const [a, back, w, d, y, h] of pieceParts(pin.name)) {
        const x = at.x + ux * a - uz * back * at.back;
        const z = at.y + uz * a + ux * back * at.back;
        pb.block(x, z, w, d, at.angle, SLAB + y, h, i, n + 1, NO_TINT);
      }
      heights.set(pin.id, pieceHeight(pin.name));
      pieces.set(pin.id, n + 1);
      marks.set(pin.id, new THREE.Vector3(at.x, SLAB, at.y));
    });
    const pieceMat = this.material(SIDE_VERT, SIDE_FRAG, {
      uWall: p.pin,
      uWallDark: p.pin.clone().multiplyScalar(0.62),
      uCap: p.pin.clone().lerp(p.text2, 0.25),
      uAccentWall: p.text2,
      uAccentWallDark: p.text2.clone().multiplyScalar(0.7),
    });
    pieceMat.uniforms.uGrow.value = SMALL;
    pieceMat.uniforms.uGrowRest.value = SMALL;
    const pieceMesh = new THREE.Mesh(pb.geometry(), pieceMat);
    pieceMesh.renderOrder = 2;
    group.add(pieceMesh);

    // Walls: one block per edge, standing up or down. Down, they're tucked
    // under the floor; the plan from afar has none.
    const wb = new Builder();
    const walls: Wall[] = [];
    data.rooms.forEach((_, i) => {
      const outer = insetPolygon(corners[i], GAP);
      const inner = insetPolygon(corners[i], GAP + THICK);
      const others = (pt: Point) => corners.some((c, o) => o !== i && inside(c, pt));
      wallsOf(corners[i], others).forEach((w, j) => {
        const k = (j + 1) % corners[i].length;
        const [oa, ob, ia, ib] = [outer[j], outer[k], inner[j], inner[k]];
        const n = [w.normal.x, 0, w.normal.y];
        const y0 = SLAB;
        const y1 = SLAB + WALL;
        const start = wb.count;
        const t = tints[i];
        wb.quad([oa.x, y0, oa.y], [ob.x, y0, ob.y], [ob.x, y1, ob.y], [oa.x, y1, oa.y], n, i, 0, t);
        wb.quad([ia.x, y0, ia.y], [ib.x, y0, ib.y], [ib.x, y1, ib.y], [ia.x, y1, ia.y], [-n[0], 0, -n[2]], i, 0, t);
        wb.quad([oa.x, y1, oa.y], [ob.x, y1, ob.y], [ib.x, y1, ib.y], [ia.x, y1, ia.y], [0, 1, 0], i, 0, t);
        // Ends, so a wall standing next to one that's down isn't hollow.
        const el = Math.hypot(oa.x - ob.x, oa.y - ob.y) || 1;
        const e = [(oa.x - ob.x) / el, 0, (oa.y - ob.y) / el];
        wb.quad([oa.x, y0, oa.y], [ia.x, y0, ia.y], [ia.x, y1, ia.y], [oa.x, y1, oa.y], e, i, 0, t);
        wb.quad([ob.x, y0, ob.y], [ib.x, y0, ib.y], [ib.x, y1, ib.y], [ob.x, y1, ob.y], [-e[0], 0, -e[2]], i, 0, t);
        const tops: number[] = [];
        for (let v = start; v < wb.count; v++) if (wb.pos[v * 3 + 1] > y0 + 1) tops.push(v);
        walls.push({ ...w, room: i, h: DOWN, tops });
      });
    });
    const wallGeo = wb.geometry();
    const pos = wallGeo.getAttribute("position") as THREE.BufferAttribute;
    for (const w of walls) for (const v of w.tops) pos.setY(v, SLAB + w.h);
    const wallMat = this.material(SIDE_VERT, SIDE_FRAG, {
      // A set's walls: a shade lighter than the floor, so the room reads as a room.
      uWall: p.tileHover.clone().lerp(p.text2, 0.05),
      uWallDark: p.tile.clone().lerp(p.bg, 0.15),
      uCap: p.pin.clone().lerp(p.tileHover, 0.35),
      uAccentWall: p.accentWall,
      uAccentWallDark: p.accentWallDark,
    });
    wallMat.uniforms.uLitMix.value = 0.08;
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.renderOrder = 3;
    group.add(wallMesh);

    return {
      id: data.id,
      index,
      data,
      group,
      roomIndex,
      corners,
      walls,
      wallGeo,
      mats: [floorMat, sideMat, pieceMat, wallMat],
      pieceMat,
      wallMat,
      pick,
      marks,
      heights,
      pieces,
      zoneIndex,
      zoneAreas,
      lift: { now: 0, target: 0 },
      fade: { now: 1, target: 1 },
      dim: { now: 0, target: 0 },
    };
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

  private find(roomId: string | null): { level: Level; index: number } | null {
    if (!roomId) return null;
    for (const level of this.levels) {
      const index = level.roomIndex.get(roomId);
      if (index != null) return { level, index };
    }
    return null;
  }

  private get open(): boolean {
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
      this.invalidate();
    }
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
    if (!this.drag) {
      if (this.open && this.side) moving = this.spring({ spin: this.side.spin, tilt: SET.tilt }, dt) || moving;
      else if (this.returning) {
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

    this.place();
    this.renderer.render(this.scene, this.camera);
    this.onframe?.({ anchors: this.anchors(), settled: !camMoving && !this.drag, open: this.open });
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
    const sel = this.hotPart ? (l.pieces.get(this.hotPart) ?? -1) : -1;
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
    const aw = Math.max(80, this.w - 2 * this.rails - 40) / this.w / SET.margin;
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
    this.renderer.dispose();
  }
}
