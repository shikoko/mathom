// A model the house is showing: how it stands, and how it's drawn each frame.

import * as THREE from "three";
import type { Point } from "../api";
import { outwardNormals } from "../shape";
import { facing, METRE } from "./set";
import { SLAB } from "./geometry";
import { ease, type Level, type Spot } from "./level";

/** How a model stands at a spot: turned so its front (+Z) faces away from the wall, in plan units. */
export function standModel(group: THREE.Object3D, spot: Spot) {
  group.position.set(spot.x, SLAB, spot.z);
  group.rotation.set(0, -spot.angle + (spot.back > 0 ? Math.PI : 0), 0);
  group.scale.setScalar(METRE);
}

/** A model the house is showing, or about to: loading, ready, or failed to load. */
export interface Shown {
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
export interface ShownRoom extends Shown {
  at: Point;
  turn: number;
  ceiling: number;
  /** In its own metres: from, to, outward, and how high it stands now. */
  walls: [THREE.Vector2, THREE.Vector2, THREE.Vector2, number][];
}

export function roomWalls(outline: Point[]): ShownRoom["walls"] {
  const normals = outwardNormals(outline);
  return outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return [new THREE.Vector2(a.x, a.y), new THREE.Vector2(b.x, b.y), new THREE.Vector2(normals[i].x, normals[i].y), 0];
  });
}

/** A model's look for this frame; true while it's still being drawn up. */
export function paintModel(s: Shown, l: Level, b: number, picked: boolean, dt: number): boolean {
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

/**
 * A room's model's walls for this frame: up, but down on the audience's
 * side while its room is open; all down otherwise. True while they move.
 */
export function raiseRoomWalls(s: ShownRoom, open: boolean, spin: number, still: boolean, dt: number): boolean {
  let moving = false;
  const [c, sn] = [Math.cos(s.turn), Math.sin(s.turn)];
  for (const w of s.walls) {
    const n = w[2];
    const out = { x: n.x * c - n.y * sn, y: n.x * sn + n.y * c };
    const target = open && !facing(out, spin) ? s.ceiling + 0.2 : 0;
    const d = target - w[3];
    if (Math.abs(d) > 0.002 && !still) {
      w[3] += d * (1 - Math.exp(-dt * 5.5));
      moving = true;
    } else w[3] = target;
  }
  return moving;
}
