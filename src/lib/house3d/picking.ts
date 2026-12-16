// Where a point on the canvas lands in the house: on a room, on its floor,
// on a piece of furniture in a set, or on the level's floor as if it went on
// for ever (for carrying a piece up to and past a wall).

import * as THREE from "three";
import type { Point } from "../api";
import { SLAB } from "./geometry";
import type { Level } from "./level";

/** A ray from the camera through (x, y) on a canvas `w` by `h`. */
export function rayAt(camera: THREE.Camera, w: number, h: number, x: number, y: number): THREE.Raycaster {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1), camera);
  return ray;
}

/** The room a ray meets on a level; in a set (`open`), only the room on show (`focus`). */
export function roomAt(level: Level, ray: THREE.Raycaster, open: boolean, focus: string | null): string | null {
  return floorAt(level, ray, open, focus)?.room ?? null;
}

/** Where a ray lands on a room's floor, on the plan; in a set, only on its room's. */
export function floorAt(level: Level, ray: THREE.Raycaster, open: boolean, focus: string | null): { room: string; at: Point } | null {
  level.group.updateMatrixWorld(true);
  for (const hit of ray.intersectObjects(level.pick, false)) {
    const room = hit.object.userData.room as string;
    if (open && room !== focus) continue;
    const local = level.group.worldToLocal(hit.point.clone());
    return { room, at: { x: local.x, y: local.z } };
  }
  return null;
}

/** Where a ray meets a level's floor, on the plan, as if the floor went on for ever. */
export function planeAt(level: Level, ray: THREE.Raycaster): Point | null {
  level.group.updateMatrixWorld(true);
  const local = ray.ray.clone().applyMatrix4(level.group.matrixWorld.clone().invert());
  const at = local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -SLAB), new THREE.Vector3());
  return at ? { x: at.x, y: at.z } : null;
}

/**
 * The piece a ray meets in the set (room `index` on `level`): its blocks, or
 * a model tagged with its pin. `boxed` pieces are found by a box where they
 * stand (one of `models`), not by their blocks.
 */
export function pieceAt(level: Level, index: number, ray: THREE.Raycaster, models: THREE.Object3D[], boxed: (pin: string) => boolean): string | null {
  level.group.updateMatrixWorld(true);
  const ids = new Map([...level.pieces].map(([id, n]) => [n, id]));
  const data = level.hidden.image.data as Uint8Array;
  for (const hit of ray.intersectObjects([level.pieceMesh, ...models], true)) {
    if (hit.object === level.pieceMesh) {
      const kind = (level.pieceMesh.geometry.getAttribute("aKind") as THREE.BufferAttribute).getX(hit.face?.a ?? 0);
      const id = ids.get(kind);
      // Hidden by its own model, it's picked by that; under the room's model, by its blocks.
      if (!id || (data[kind * 4] > 127 && level.covered !== index) || level.spots.get(id)?.room !== index || boxed(id)) continue;
      return id;
    }
    let o: THREE.Object3D | null = hit.object;
    while (o && o.userData.pin === undefined) o = o.parent;
    if (o?.userData.pin) return o.userData.pin as string;
  }
  return null;
}
