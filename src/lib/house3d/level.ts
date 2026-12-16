// A level of the house as three.js draws it: its floors, zones, furniture
// blocks and walls, and what the stage needs to know of them each frame.

import * as THREE from "three";
import type { Point } from "../api";
import { roomHue } from "../colours";
import { cornersOf } from "../plan";
import { inside, insetPolygon, middleOf, outwardNormals } from "../shape";
import { pieceHeight, pieceParts, pieceSize, placePiece, wallsOf, type SetWall } from "./set";
import { homeOf, placedAt } from "./pieceBox";
import { Builder, DOWN, GAP, NO_TINT, SLAB, SMALL, STOREY, THICK, WALL } from "./geometry";
import { FLOOR_FRAG, FLOOR_VERT, SIDE_FRAG, SIDE_VERT } from "./shaders";
import type { Palette, Theme } from "./theme";
import type { Level3D } from "./types";

export interface Wall extends SetWall {
  room: number;
  h: number;
  /** Vertex indices of its top corners. */
  tops: number[];
}

/** Where a piece stands: its middle, the way its width runs and its back (as Placement), and its room. */
export interface Spot {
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
export function spotFor(at: Point, corners: Point[], size: [number, number, number], turn: number, room: number): Spot {
  const [w, d] = size;
  const deep = Math.abs(w * Math.sin(turn)) + Math.abs(d * Math.cos(turn));
  const p = placePiece(at, corners, deep, GAP + THICK);
  return { x: p.x, z: p.y, angle: p.angle + turn, back: p.back, room };
}

/** A number easing towards a target. */
export interface Eased {
  now: number;
  target: number;
}

export interface Level {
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
  /**
   * How far each piece's blocks are hidden by its model, by piece index (red,
   * 0 to 255), and each room by its scan, by room index (green a mesh, blue a
   * splat).
   */
  hidden: THREE.DataTexture;
  /** The room (index) whose scan is showing in its set, standing in for its floor, walls and furniture; -1 none. */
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

export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** No piece hidden. */
const NONE_HIDDEN = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NONE_HIDDEN.needsUpdate = true;

function uniforms(p: Palette, extra: Record<string, THREE.Vector3>) {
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
    uRoomHide: { value: new THREE.Vector2(0, 0) },
  };
  for (const [k, v] of Object.entries(extra)) base[k] = { value: v };
  return base;
}

function material(p: Palette, vertexShader: string, fragmentShader: string, extra: Record<string, THREE.Vector3>) {
  return new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, uniforms: uniforms(p, extra) });
}

function tintOf(theme: Theme, color: string | null | undefined): number[] {
  const css = roomHue(color);
  if (!css) return NO_TINT;
  const c = theme.colour(css);
  return [c.x, c.y, c.z, 1];
}

/** A level's meshes and what's known about them, built in the theme's colours. */
export function buildLevel(data: Level3D, index: number, theme: Theme): Level {
  const p = theme.palette;
  const group = new THREE.Group();
  group.position.y = index * STOREY;
  const roomIndex = new Map(data.rooms.map((r, i) => [r.id, i]));
  const corners = data.rooms.map((r) => cornersOf(r));
  const tints = data.rooms.map((r) => tintOf(theme, r.color));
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
    fb.floor(area, SLAB + 0.4, i, 1, zone.color ? tintOf(theme, zone.color) : tints[i]);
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
  const floorMat = material(p, FLOOR_VERT, FLOOR_FRAG, {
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
  const sideMat = material(p, SIDE_VERT, SIDE_FRAG, {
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
    // One its room's scan has stands as the scan has it, or where it was moved and turned.
    const home = homeOf(pin.id, data);
    const at = home && placedAt(home, pin);
    const spot = at ? { x: at.x, z: at.y, angle: at.angle, back: 1 as const, room: i } : spotFor(pin, corners[i], pin.size ?? guess, pin.model?.turn ?? 0, i);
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
  const texels = Math.max(data.pins.length, data.rooms.length) + 1;
  const hidden = new THREE.DataTexture(new Uint8Array(texels * 4), texels, 1);
  hidden.needsUpdate = true;
  const pieceMat = material(p, SIDE_VERT, SIDE_FRAG, {
    uWall: p.pin,
    uWallDark: p.pin.clone().multiplyScalar(0.62),
    uCap: p.pin.clone().lerp(p.text2, 0.25),
    uAccentWall: p.text2,
    uAccentWallDark: p.text2.clone().multiplyScalar(0.7),
  });
  pieceMat.uniforms.uGrow.value = SMALL;
  pieceMat.uniforms.uGrowRest.value = SMALL;
  pieceMat.uniforms.uHidden.value = hidden;
  pieceMat.uniforms.uHiddenSize.value = texels;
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
  const wallMat = material(p, SIDE_VERT, SIDE_FRAG, {
    // A set's walls: a shade lighter than the floor, so the room reads as a room.
    uWall: p.tileHover.clone().lerp(p.text2, 0.05),
    uWallDark: p.tile.clone().lerp(p.bg, 0.15),
    uCap: p.pin.clone().lerp(p.tileHover, 0.35),
    uAccentWall: p.accentWall,
    uAccentWallDark: p.accentWallDark,
  });
  wallMat.uniforms.uLitMix.value = 0.08;
  // A room's mesh scan hides its floor, sides and walls; a splat scan only its walls.
  for (const [m, hide] of [[floorMat, [1, 0]], [sideMat, [1, 0]], [wallMat, [1, 1]]] as const) {
    m.uniforms.uHidden.value = hidden;
    m.uniforms.uHiddenSize.value = texels;
    m.uniforms.uRoomHide.value.set(...hide);
  }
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
