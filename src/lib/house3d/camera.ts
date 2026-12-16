// Where the stage's camera is: between the house from afar (a long lens, far
// off, nearly flat like the plan) and a room open as a set (closer, wider,
// framed clear of the rails and of a panel over the house), either zoomed in
// or out from as framed (zoom.ts); or, with a room's splat scan, inside the
// room at eye height, looking round.

import * as THREE from "three";
import type { Point } from "../api";
import type { Orbit } from "../plan";
import { WALL } from "./geometry";
import type { SetFrame, Zoomed } from "./zoom";

/** The house from afar: a long lens, nearly flat like the plan. */
export const HOUSE_FOV = 14;
/** The set: tipped 73° from overhead (17° above level), a wider lens, a little room round it. */
export const SET = { tilt: 73, fov: 30, margin: 1.12 };
/** Inside a room: a wide lens, like a phone's. */
const INSIDE_FOV = 72;
const DEG = Math.PI / 180;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** What the camera frames: the house's look (middle x y z, and how much to fit), its turn, the canvas, and how far into a set (0 to 1). */
export interface View {
  look: THREE.Vector4;
  /** Half the house's width and depth round that middle, for how far it may slide. */
  reach: { x: number; z: number };
  pose: Orbit;
  w: number;
  h: number;
  /** Kept clear for the names down each side, and for a panel on the right. */
  rails: number;
  aside: number;
  blend: number;
}

/** The room open as a set: its corners on the plan and its floor's height. */
export interface SetRoom {
  corners: Point[];
  base: number;
}

/** Inside a room: where the eye is, which way it looks, and how far in (0 to 1). */
export interface Inside {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  amount: number;
}

/** What the view from afar fits: the level's middle, the radius round it, and how far it reaches each way. */
export function houseLook(rooms: { rect: { x: number; y: number; w: number; h: number } }[], base: number) {
  if (rooms.length === 0) return { look: new THREE.Vector4(0, base, 0, 200), reach: { x: 200, z: 200 } };
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rooms) {
    x0 = Math.min(x0, r.rect.x);
    y0 = Math.min(y0, r.rect.y);
    x1 = Math.max(x1, r.rect.x + r.rect.w);
    y1 = Math.max(y1, r.rect.y + r.rect.h);
  }
  const look = new THREE.Vector4((x0 + x1) / 2, base, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2);
  return { look, reach: { x: (x1 - x0) / 2, z: (y1 - y0) / 2 } };
}

/** Places the camera, and says how the house or the set is framed, for zooming. */
export function placeCamera(camera: THREE.PerspectiveCamera, view: View, set: SetRoom | null, inside: Inside | null, zoom: Zoomed): SetFrame | null {
  const [x, y, z, r] = view.look.toArray();
  const s = view.pose.spin * DEG;
  const t = view.pose.tilt * DEG;
  const dir = new THREE.Vector3(Math.sin(t) * Math.sin(s), Math.cos(t), Math.sin(t) * Math.cos(s));
  const availW = Math.max(80, view.w - 2 * view.rails - 32);
  const availH = Math.max(80, view.h - 48);
  const tanV = Math.tan((HOUSE_FOV * DEG) / 2);
  const tanH = tanV * camera.aspect;
  const halfH = r * Math.cos(t) + Math.sin(t) * 6;
  const far = Math.max(r / (tanH * (availW / view.w)), halfH / (tanV * (availH / view.h))) + r * 0.35;
  let target = new THREE.Vector3(x, y, z);
  let dist = far;
  let fov = HOUSE_FOV;
  const b = view.blend;
  const fit = set ? fitSet(camera, view, set, dir) : null;
  if (fit) {
    target = target.lerp(fit.target, b);
    dist = Math.exp(lerp(Math.log(far), Math.log(fit.dist), b));
    fov = lerp(HOUSE_FOV, SET.fov, b);
  }
  target.add(new THREE.Vector3(zoom.slide.x, zoom.slide.y, zoom.slide.z));
  dist *= zoom.away;
  camera.fov = fov;
  camera.position.copy(target).addScaledVector(dir, dist);
  camera.lookAt(target);
  camera.near = Math.max(1, dist * 0.08);
  camera.far = dist * 4 + 3000;
  if (inside && inside.amount > 0.0005) {
    // In from the audience to the eye, turning to look its way.
    const k = inside.amount;
    camera.position.lerp(inside.pos, k);
    camera.lookAt(target.lerp(inside.pos.clone().addScaledVector(inside.dir, 200), k));
    camera.fov = lerp(fov, INSIDE_FOV, k);
    camera.near = lerp(camera.near, 1.5, k);
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  if (fit && set) return frameOf(fit, set);
  // From afar: up to the house's edges, and as far up or down as it's wide.
  const [rx, rz] = [view.reach.x, view.reach.z];
  return { dist: far, ...axesOf(dir), tanH, tanV, lo: { x: -rx, y: -r, z: -rz }, hi: { x: rx, y: r, z: rz } };
}

/** The ways across and up the canvas, seen along `dir`. */
function axesOf(dir: THREE.Vector3): { right: THREE.Vector3; up: THREE.Vector3 } {
  const fwd = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  return { right, up: new THREE.Vector3().crossVectors(right, fwd) };
}

/** The set as framed, for zoom.ts: how far off, which ways, and the room's box round its middle. */
function frameOf(fit: Fit, set: SetRoom): SetFrame {
  const xs = set.corners.map((c) => c.x);
  const zs = set.corners.map((c) => c.y);
  const t = fit.target;
  const lo = { x: Math.min(...xs) - t.x, y: set.base - t.y, z: Math.min(...zs) - t.z };
  const hi = { x: Math.max(...xs) - t.x, y: set.base + WALL - t.y, z: Math.max(...zs) - t.z };
  return { dist: fit.dist, right: fit.right, up: fit.up, tanH: fit.tanH, tanV: fit.tanV, lo, hi };
}

/** Where the camera stands to fit a set, and the ways across and up the canvas and its lens, seen from there. */
interface Fit {
  target: THREE.Vector3;
  dist: number;
  right: THREE.Vector3;
  up: THREE.Vector3;
  tanH: number;
  tanV: number;
}

/** Where the camera stands to fit the room on show as a set, seen along `dir`. */
function fitSet(camera: THREE.PerspectiveCamera, view: View, set: SetRoom, dir: THREE.Vector3): Fit {
  const pts = set.corners.flatMap((c) => [new THREE.Vector3(c.x, set.base, c.y), new THREE.Vector3(c.x, set.base + WALL, c.y)]);
  const { right, up } = axesOf(dir);
  const tanV = Math.tan((SET.fov * DEG) / 2);
  const tanH = tanV * camera.aspect;
  const aw = Math.max(80, view.w - view.aside - 2 * view.rails - 40) / view.w / SET.margin;
  // Clear of the room's name and things along the bottom of the stage.
  const below = Math.min(150, view.h * 0.2);
  const ah = Math.max(80, view.h - 40 - below) / view.h / SET.margin;
  const cy = ((below - 24) / 2 / (view.h / 2)) * tanV;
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
  target.addScaledVector(right, (view.aside / view.w) * tanH * dist);
  return { target, dist, right, up, tanH, tanV };
}
