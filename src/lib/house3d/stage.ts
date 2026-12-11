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
import type * as Light from "../models/light";
import {
  backWall,
  facing,
  METRE,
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
  /** Its real size, from its model: across, front to back and tall, in plan units. */
  size?: [number, number, number];
  /** Its model's light copy, and how far it's turned from facing into the room (radians). */
  model?: { url: string; turn: number };
}

/** A model shown before it's kept: on a piece, or on a spot on a room's floor for a new one. */
export interface Preview3D {
  glb: ArrayBuffer;
  /** The piece it's for; null for a new piece. */
  pin: string | null;
  room: string;
  /** For a new piece: where on the plan. */
  at: Point | null;
  turn: number;
  /** In metres: across, front to back and tall. */
  size: [number, number, number];
  /** It's been kept: when it goes, it stays until the piece's own model takes over. */
  kept: boolean;
}

/** A room's model as kept: its light copy, where its middle is on the plan and how it's turned. */
export interface RoomModel3D {
  room: string;
  url: string;
  at: Point;
  /** Radians, as placed() in models/room.ts turns it. */
  turn: number;
  /** In metres over its floor. */
  ceiling: number;
  /** Its walls, in its own metres round its middle. */
  outline: Point[];
}

/** A room's model shown before it's kept, lined up with the room. */
export interface RoomPreview3D extends Omit<RoomModel3D, "url"> {
  glb: ArrayBuffer;
  /** It's been kept: when it goes, it stays until the room's own model takes over. */
  kept: boolean;
}

/** A box where a room's model found a piece: middle, size and the way its width runs, on the plan. */
export interface Ghost3D {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  angle: number;
}

/** Drawn over a room's model in its set: its walls, the drawn room's (when they differ), and pieces it found. */
export interface Overlay3D {
  room: string;
  outline: Point[];
  at: Point;
  turn: number;
  /** The drawn room's walls too: the model doesn't match them. */
  drawn: boolean;
  ghosts: Ghost3D[];
}

export interface Level3D {
  id: string;
  rooms: RoomShape[];
  zones: ZoneShape[];
  pins: Pin3D[];
  /** Rooms with a model. */
  roomModels?: RoomModel3D[];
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
  /** The house is being turned by hand, from afar: names stay put and their lines follow. */
  turning: boolean;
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
  uniform float uLit, uHot, uDim, uFade, uOthers, uNoRoom, uNoRoomAmt;
  varying float vRoom;
  varying float vOther;
  varying vec4 vTint;
  varying vec3 vLocal;
  float isRoom(float index) { return 1.0 - step(0.5, abs(vRoom - index)); }
  // A room whose model stands in for its floor and walls.
  float modelled() { return isRoom(uNoRoom) * uNoRoomAmt; }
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
    vec4 o = finish(mix(base, dotc, dotv * (1.0 - 0.3 * zone) * (1.0 - edge)));
    // Under a room's model only the lines round its zones stay.
    o.a *= 1.0 - modelled() * (1.0 - edge);
    if (o.a < 0.01) discard;
    gl_FragColor = o;
  }
`;

const SIDE_VERT = /* glsl */ `
  ${COMMON_VERT}
  attribute float aKind;
  uniform float uGrow, uGrowRest, uFloorY;
  // Pieces drawn as their models instead: one texel each, by piece index.
  uniform sampler2D uHidden;
  uniform float uHiddenSize;
  varying vec3 vN;
  varying float vUp;
  varying float vKind;
  varying float vHide;
  void main() {
    vHide = texture2D(uHidden, vec2((aKind + 0.5) / uHiddenSize, 0.5)).r;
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
  varying float vHide;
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
    vec4 o = finish(c);
    o.a *= (1.0 - vHide) * (1.0 - modelled());
    if (o.a < 0.01) discard;
    gl_FragColor = o;
  }
`;

// Lines and boxes over a room's model, in one colour.

const OVERLAY_VERT = /* glsl */ `
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const OVERLAY_FRAG = /* glsl */ `
  uniform vec3 uColour;
  uniform float uAlpha, uFade;
  void main() {
    if (uFade < 0.01) discard;
    gl_FragColor = vec4(uColour, uAlpha * uFade);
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

/** Where a piece stands: its middle, the way its width runs and its back (as Placement), and its room. */
interface Spot {
  x: number;
  z: number;
  angle: number;
  back: 1 | -1;
  room: number;
}

/**
 * Where a piece stands, turned `turn` from facing into the room. It's
 * pulled out from the wall by as much of its size as is then front to back.
 */
function spotFor(at: Point, corners: Point[], size: [number, number, number], turn: number, room: number): Spot {
  const [w, d] = size;
  const deep = Math.abs(w * Math.sin(turn)) + Math.abs(d * Math.cos(turn));
  const p = placePiece(at, corners, deep, GAP + THICK);
  return { x: p.x, z: p.y, angle: p.angle + turn, back: p.back, room };
}

/** A point of a room model (its own metres, round its middle) on the plan, where it's put. */
function placedOnPlan(q: Point, where: { at: Point; turn: number }): Point {
  const [c, s] = [Math.cos(where.turn), Math.sin(where.turn)];
  return { x: where.at.x + (q.x * c - q.y * s) * METRE, y: where.at.y + (q.x * s + q.y * c) * METRE };
}

/** How a model stands at a spot: turned so its front (+Z) faces away from the wall, in plan units. */
function standModel(group: THREE.Object3D, spot: Spot) {
  group.position.set(spot.x, SLAB, spot.z);
  group.rotation.set(0, -spot.angle + (spot.back > 0 ? Math.PI : 0), 0);
  group.scale.setScalar(METRE);
}

/** A model the house is showing, or about to: loading, ready, or failed to load. */
interface Shown {
  url: string;
  group: THREE.Group | null;
  mats: THREE.ShaderMaterial[];
  /** Tall, in metres. */
  height: number;
  failed: boolean;
  /** 0 to 1, as it's drawn up from the floor the first time it shows. */
  reveal: number;
}

/** A room's model the house is showing: where it stands, and its walls as they go up and down. */
interface ShownRoom extends Shown {
  at: Point;
  turn: number;
  ceiling: number;
  /** In its own metres: from, to, outward, and how high it stands now. */
  walls: [THREE.Vector2, THREE.Vector2, THREE.Vector2, number][];
}

function roomWalls(outline: Point[]): ShownRoom["walls"] {
  const normals = outwardNormals(outline);
  return outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return [new THREE.Vector2(a.x, a.y), new THREE.Vector2(b.x, b.y), new THREE.Vector2(normals[i].x, normals[i].y), 0];
  });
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
  pieceMesh: THREE.Mesh;
  /** How far each piece's blocks are hidden by its model, by piece index (red, 0 to 255). */
  hidden: THREE.DataTexture;
  /** The room (index) whose model is showing in its set, standing in for its floor, walls and furniture; -1 none. */
  covered: number;
  wallMat: THREE.ShaderMaterial;
  pick: THREE.Mesh[];
  /** Where each room's, zone's and piece's callout starts, on the floor (pieces: at their foot). */
  marks: Map<string, THREE.Vector3>;
  /** How tall each piece stands. */
  heights: Map<string, number>;
  /** The piece index each piece of furniture is drawn with (from 1). */
  pieces: Map<string, number>;
  /** Where each piece stands, and its model with it. */
  spots: Map<string, Spot>;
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
/** No piece hidden. */
const NONE_HIDDEN = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NONE_HIDDEN.needsUpdate = true;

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
  /** Models shown in a set, by piece; each loaded the first time its room opens. */
  private shown = new Map<string, Shown>();
  /** A model shown before it's kept. */
  private preview: (Preview3D & Shown) | null = null;
  /** Rooms' models shown in their sets, by room, and one shown before it's kept. */
  private roomShown = new Map<string, ShownRoom>();
  private roomPreview: (RoomPreview3D & ShownRoom) | null = null;
  /** Lines and boxes over a room's model. */
  private overlay: { data: Overlay3D; group: THREE.Group; mats: THREE.ShaderMaterial[] } | null = null;
  private light: Promise<typeof Light> | null = null;
  /** The model module, once it's loaded. */
  private lit: typeof Light | null = null;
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
    this.syncModels();
    this.levels = levels.map((data, index) => this.build(data, index));
    for (const l of this.levels) this.scene.add(l.group);
    // The overlay draws the room as it's drawn now.
    const overlay = this.overlay?.data ?? null;
    this.setOverlay(null);
    this.setOverlay(overlay);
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
    for (const m of this.modelMats()) {
      m.uniforms.uBg.value = theme.palette.bg;
      m.uniforms.uAccent.value = theme.palette.accent;
    }
    this.setLevels(this.data, this.current);
  }

  private clear() {
    // Models are kept from one build to the next.
    for (const s of this.allShown()) s.group?.removeFromParent();
    this.overlay?.group.removeFromParent();
    for (const l of this.levels) {
      l.hidden.dispose();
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
      uHidden: { value: NONE_HIDDEN },
      uHiddenSize: { value: 1 },
      uNoRoom: { value: -1 },
      uNoRoomAmt: { value: 0 },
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

    // Furniture as set pieces, back to the nearest wall. A scanned piece's
    // blocks are its real size, and its model stands where they do.
    const pb = new Builder();
    const heights = new Map<string, number>();
    const pieces = new Map<string, number>();
    const spots = new Map<string, Spot>();
    data.pins.forEach((pin, n) => {
      const i = roomIndex.get(pin.roomId);
      if (i == null) return;
      const guess = pieceSize(pin.name);
      const [sw, sd, sh] = pin.size ? pin.size.map((v, k) => v / guess[k]) : [1, 1, 1];
      const spot = spotFor(pin, corners[i], pin.size ?? guess, pin.model?.turn ?? 0, i);
      const ux = Math.cos(spot.angle);
      const uz = Math.sin(spot.angle);
      for (const [a, back, w, d, y, h] of pieceParts(pin.name)) {
        const x = spot.x + ux * a * sw - uz * back * sd * spot.back;
        const z = spot.z + uz * a * sw + ux * back * sd * spot.back;
        pb.block(x, z, w * sw, d * sd, spot.angle, SLAB + y * sh, h * sh, i, n + 1, NO_TINT);
      }
      heights.set(pin.id, pin.size ? pin.size[2] : pieceHeight(pin.name));
      pieces.set(pin.id, n + 1);
      spots.set(pin.id, spot);
      marks.set(pin.id, new THREE.Vector3(spot.x, SLAB, spot.z));
    });
    const hidden = new THREE.DataTexture(new Uint8Array((data.pins.length + 1) * 4), data.pins.length + 1, 1);
    hidden.needsUpdate = true;
    const pieceMat = this.material(SIDE_VERT, SIDE_FRAG, {
      uWall: p.pin,
      uWallDark: p.pin.clone().multiplyScalar(0.62),
      uCap: p.pin.clone().lerp(p.text2, 0.25),
      uAccentWall: p.text2,
      uAccentWallDark: p.text2.clone().multiplyScalar(0.7),
    });
    pieceMat.uniforms.uGrow.value = SMALL;
    pieceMat.uniforms.uGrowRest.value = SMALL;
    pieceMat.uniforms.uHidden.value = hidden;
    pieceMat.uniforms.uHiddenSize.value = data.pins.length + 1;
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
      pieceMesh,
      hidden,
      covered: -1,
      wallMat,
      pick,
      marks,
      heights,
      pieces,
      spots,
      zoneIndex,
      zoneAreas,
      lift: { now: 0, target: 0 },
      fade: { now: 1, target: 1 },
      dim: { now: 0, target: 0 },
    };
  }

  // Models. A piece with a model is drawn as scanned once its room opens as a
  // set; until its model has loaded, and from afar, it keeps its blocks.

  private lightModule(): Promise<typeof Light> {
    this.light ??= import("../models/light").then((m) => (this.lit = m));
    return this.light;
  }

  private allShown(): Shown[] {
    return [...this.shown.values(), ...this.roomShown.values(), ...(this.preview ? [this.preview] : []), ...(this.roomPreview ? [this.roomPreview] : [])];
  }

  private colours() {
    return { bg: this.theme.palette.bg, accent: this.theme.palette.accent };
  }

  private *modelMats(): Generator<THREE.ShaderMaterial> {
    for (const s of this.allShown()) yield* s.mats;
  }

  /** Keeps the models shown in step with the pieces that have them. */
  private syncModels() {
    const wanted = new Map<string, Pin3D>();
    for (const l of this.data) for (const pin of l.pins) if (pin.model) wanted.set(pin.id, pin);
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
    for (const l of this.data) for (const r of l.roomModels ?? []) rooms.set(r.room, r);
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
    if (this.open) this.loadModels();
  }

  private drop(s: Shown) {
    const group = s.group;
    if (!group) return;
    group.removeFromParent();
    void this.lightModule().then((light) => light.disposeModel(group));
  }

  /** Loads the models in the room open as a set. */
  private loadModels() {
    const found = this.find(this.setRoom);
    if (!found) return;
    const room = found.level.data.roomModels?.find((r) => r.room === this.setRoom);
    if (room && !this.roomShown.has(room.room)) {
      const s: ShownRoom = { ...this.roomOf(room), url: room.url, reveal: 1 };
      this.roomShown.set(room.room, s);
      void this.lightModule()
        .then(async (light) => {
          const group = await light.loadLight(room.url);
          if (this.roomShown.get(room.room) !== s) return light.disposeModel(group);
          s.mats = light.dressRoom(group, this.colours(), room.ceiling);
          s.group = group;
          this.invalidate();
        })
        .catch(() => {
          s.failed = true;
          this.onmodelfail?.(room.room);
          this.invalidate();
        });
    }
    for (const pin of found.level.data.pins) {
      if (pin.roomId !== this.setRoom || !pin.model || this.shown.has(pin.id)) continue;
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
          this.invalidate();
        })
        .catch(() => {
          s.failed = true;
          this.onmodelfail?.(pin.id);
          this.invalidate();
        });
    }
  }

  /** Shows a model before it's kept, on its piece or on a spot for a new one; null takes it away. */
  setPreview(preview: Preview3D | null) {
    const old = this.preview;
    if (old && preview && old.glb === preview.glb) {
      // The same model, turned or moved to another piece.
      Object.assign(old, { pin: preview.pin, room: preview.room, at: preview.at, turn: preview.turn, size: preview.size, kept: preview.kept });
      this.invalidate();
      return;
    }
    if (!preview && old?.kept && old.pin && old.group) {
      // Kept: it stays until the piece's own model takes over (syncModels), so it doesn't blink.
      setTimeout(() => {
        if (this.preview !== old) return;
        this.drop(old);
        this.preview = null;
        this.invalidate();
      }, 4000);
      return;
    }
    if (old) this.drop(old);
    this.preview = null;
    if (!preview) return this.invalidate();
    const s: Preview3D & Shown = { ...preview, url: "", group: null, mats: [], height: preview.size[2], failed: false, reveal: this.still ? 1 : 0 };
    this.preview = s;
    void this.lightModule().then(async (light) => {
      const group = await light.loadLight(preview.glb);
      if (this.preview !== s) return light.disposeModel(group);
      s.mats = light.dress(group, this.colours(), s.height);
      group.userData.pin = preview.pin ?? "";
      s.group = group;
      this.invalidate();
    });
  }

  private roomOf(r: Omit<RoomModel3D, "url">): Omit<ShownRoom, "url" | "reveal"> {
    return { group: null, mats: [], height: r.ceiling, failed: false, at: r.at, turn: r.turn, ceiling: r.ceiling, walls: roomWalls(r.outline) };
  }

  /** Shows a room's model before it's kept, lined up with its room; null takes it away. */
  setRoomPreview(preview: RoomPreview3D | null) {
    const old = this.roomPreview;
    if (old && preview && old.glb === preview.glb) {
      Object.assign(old, { room: preview.room, at: preview.at, turn: preview.turn, kept: preview.kept });
      this.invalidate();
      return;
    }
    if (!preview && old?.kept && old.group) {
      setTimeout(() => {
        if (this.roomPreview !== old) return;
        this.drop(old);
        this.roomPreview = null;
        this.invalidate();
      }, 4000);
      return;
    }
    if (old) this.drop(old);
    this.roomPreview = null;
    if (!preview) return this.invalidate();
    const s: RoomPreview3D & ShownRoom = { ...preview, ...this.roomOf(preview), url: "", reveal: this.still ? 1 : 0 };
    this.roomPreview = s;
    void this.lightModule().then(async (light) => {
      const group = await light.loadLight(preview.glb);
      if (this.roomPreview !== s) return light.disposeModel(group);
      s.mats = light.dressRoom(group, this.colours(), preview.ceiling);
      s.group = group;
      this.invalidate();
    });
  }

  /** Lines and boxes over a room's model in its set: its walls, the drawn room's, the pieces it found. */
  setOverlay(overlay: Overlay3D | null) {
    const old = this.overlay;
    if (old && overlay && JSON.stringify(old.data) === JSON.stringify(overlay)) return;
    if (old) {
      old.group.removeFromParent();
      old.group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      old.mats.forEach((m) => m.dispose());
    }
    this.overlay = null;
    if (overlay) this.overlay = this.buildOverlay(overlay);
    this.invalidate();
  }

  private buildOverlay(data: Overlay3D): { data: Overlay3D; group: THREE.Group; mats: THREE.ShaderMaterial[] } {
    const p = this.theme.palette;
    const group = new THREE.Group();
    const mats: THREE.ShaderMaterial[] = [];
    const mesh = (b: Builder, colour: THREE.Vector3, alpha: number, onTop: boolean) => {
      const m = new THREE.ShaderMaterial({
        vertexShader: OVERLAY_VERT,
        fragmentShader: OVERLAY_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: !onTop,
        side: THREE.DoubleSide,
        uniforms: { uColour: { value: colour }, uAlpha: { value: alpha }, uFade: { value: 1 } },
      });
      mats.push(m);
      const o = new THREE.Mesh(b.geometry(), m);
      o.renderOrder = onTop ? 12 : 11;
      group.add(o);
    };
    // A line round an outline, on the floor.
    const line = (corners: Point[], width: number) => {
      const b = new Builder();
      const inner = insetPolygon(corners, width);
      corners.forEach((a, k) => {
        const n = (k + 1) % corners.length;
        b.floor([a, corners[n], inner[n], inner[k]], SLAB + 1.2, 0, 0, NO_TINT);
      });
      return b;
    };
    const model = data.outline.map((q) => placedOnPlan(q, data));
    if (data.drawn) {
      const found = this.find(data.room);
      const drawn = found?.level.corners[found.index];
      if (drawn) mesh(line(insetPolygon(drawn, GAP), 1.6), p.text2, 0.9, true);
    }
    mesh(line(model, data.drawn ? 2.2 : 1.4), p.accent, data.drawn ? 1 : 0.55, true);
    if (data.ghosts.length) {
      const b = new Builder();
      for (const g of data.ghosts) b.block(g.x, g.y, g.w, g.d, g.angle, SLAB, g.h, 0, 0, NO_TINT);
      mesh(b, p.accent, 0.2, false);
    }
    return { data, group, mats };
  }

  setSelected(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    this.invalidate();
  }

  /** Stands each model in the set where its piece is, fades it in with the set, and hides its blocks. */
  private tickModels(dt: number): boolean {
    let moving = false;
    const b = this.blend.now;
    const found = this.find(this.setRoom);
    const picked = this.hotPart ?? this.selected;
    const previewFor = this.preview?.pin ?? null;
    // Rooms' models: only the one of the room on show.
    const rp = this.roomPreview;
    const roomModel = !this.setRoom ? null : rp?.room === this.setRoom ? rp : (this.roomShown.get(this.setRoom) ?? null);
    for (const s of [...this.roomShown.values(), ...(rp ? [rp] : [])]) if (s !== roomModel && s.group) s.group.visible = false;
    if (this.overlay && this.overlay.data.room !== this.setRoom) this.overlay.group.visible = false;
    for (const l of this.levels) {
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
      // A room's model stands in for its floor, walls and furniture.
      const covering = solo >= 0 && !!roomModel?.group && b > 0.001;
      l.covered = covering ? solo : -1;
      if (covering) moving = this.tickRoom(l, roomModel!, b, dt) || moving;
      for (const m of [l.mats[0], l.mats[1], l.wallMat]) {
        m.uniforms.uNoRoom.value = covering ? solo : -1;
        m.uniforms.uNoRoomAmt.value = covering ? Math.min(1, b * 1.6) : 0;
      }
      for (const pin of l.data.pins) {
        const spot = l.spots.get(pin.id);
        const s = pin.id === previewFor ? this.preview : this.shown.get(pin.id);
        const kept = this.shown.get(pin.id);
        if (kept?.group && kept !== s) kept.group.visible = false;
        if (covering && spot?.room === solo) {
          // Picked, its blocks show through faintly, to see which it is.
          hide(l.pieces.get(pin.id), Math.min(1, b * 1.6) * (pin.id === picked ? 0.62 : 1));
          if (s?.group) s.group.visible = false;
          continue;
        }
        const showing = !!(spot && s?.group && spot.room === solo && b > 0.001);
        hide(l.pieces.get(pin.id), showing ? Math.min(1, b * 1.6) : 0);
        if (!s?.group || !spot) continue;
        if (s.group.parent !== l.group) l.group.add(s.group);
        standModel(s.group, spot);
        s.group.visible = showing;
        if (showing) moving = this.paintModel(s, l, b, pin.id === picked, dt) || moving;
      }
      // A new piece's model, on its spot on the floor.
      const p = this.preview;
      if (p && !p.pin && p.group && p.at && solo >= 0 && l.data.rooms[solo]?.id === p.room) {
        const size: [number, number, number] = [p.size[0] * METRE, p.size[1] * METRE, p.size[2] * METRE];
        if (p.group.parent !== l.group) l.group.add(p.group);
        standModel(p.group, spotFor(p.at, l.corners[solo], size, p.turn, solo));
        p.group.visible = b > 0.001;
        moving = this.paintModel(p, l, b, false, dt) || moving;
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
    let moving = this.paintModel(s, l, b, false, dt);
    const [c, sn] = [Math.cos(s.turn), Math.sin(s.turn)];
    for (const w of s.walls) {
      const n = w[2];
      const out = { x: n.x * c - n.y * sn, y: n.x * sn + n.y * c };
      const target = this.open && !facing(out, this.pose.spin) ? s.ceiling + 0.2 : 0;
      const d = target - w[3];
      if (Math.abs(d) > 0.002 && !this.still) {
        w[3] += d * (1 - Math.exp(-dt * 5.5));
        moving = true;
      } else w[3] = target;
    }
    this.lit?.setRoomWalls(s.mats, s.walls);
    const o = this.overlay;
    if (o && o.data.room === this.setRoom) {
      if (o.group.parent !== l.group) l.group.add(o.group);
      o.group.visible = true;
      for (const m of o.mats) m.uniforms.uFade.value = Math.min(1, Math.max(0, b * 1.6 - 0.3));
    }
    return moving;
  }

  /** A model's look for this frame; true while it's still being drawn up. */
  private paintModel(s: Shown, l: Level, b: number, picked: boolean, dt: number): boolean {
    if (s.reveal < 1) s.reveal = Math.min(1, s.reveal + dt / 1.3);
    for (const m of s.mats) {
      const u = m.uniforms;
      u.uFade.value = Math.min(1, Math.max(0, b * 1.6 - 0.3));
      u.uDim.value = l.dim.now;
      u.uSel.value = picked ? 1 : 0;
      u.uReveal.value = ease(s.reveal);
    }
    return s.reveal < 1;
  }

  /** The piece under a point in the set: its blocks, or its model. */
  pickPiece(x: number, y: number): string | null {
    const found = this.open ? this.find(this.setRoom) : null;
    if (!found) return null;
    const { level, index } = found;
    const ray = this.ray(x, y);
    level.group.updateMatrixWorld(true);
    const models = [...this.shown.values(), this.preview].flatMap((s) => (s?.group?.visible ? [s.group] : []));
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
      this.loadModels();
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
    if (this.tickModels(dt)) moving = true;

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
    void this.light?.then((light) => {
      for (const s of this.allShown()) if (s.group) light.disposeModel(s.group);
    });
    this.setOverlay(null);
    this.renderer.dispose();
  }
}
