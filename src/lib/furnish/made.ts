// A model made of a piece from a photo, readied to stand where the piece
// is: turned to face the way the house's pieces face (their own +Z), and
// sized like the piece, from the size the shop gives or the box the old one
// had in the room's scan.

import * as THREE from "three";
import type { ReadModel } from "../models/read";

/** Which way a maker's models face: Tripo's face +X; a glTF from a shop faces +Z, as glTF does. */
export type Front = "x" | "z";

/** A size to fit, in metres: across its front, front to back, tall; whichever are known. */
export interface Want {
  width?: number | null;
  depth?: number | null;
  height?: number | null;
}

function bounds(model: ReadModel): THREE.Vector3 {
  const box = new THREE.Box3();
  for (const p of model.parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  return box.getSize(new THREE.Vector3());
}

/**
 * Turns a model to face +Z and scales it, the same every way, to the size
 * wanted: by its height when that's known (a photo gets a piece's shape
 * right more than its size), else by its width and depth. Changes its parts.
 */
export function fitMade(model: ReadModel, front: Front, want: Want): { width: number; depth: number; height: number } {
  if (front === "x") for (const p of model.parts) p.geometry.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
  const size = bounds(model);
  const ratios = want.height && size.y > 0 ? [want.height / size.y] : [];
  if (!ratios.length) {
    if (want.width && size.x > 0) ratios.push(want.width / size.x);
    if (want.depth && size.z > 0) ratios.push(want.depth / size.z);
  }
  const scale = ratios.length ? ratios.reduce((a, b) => a + b) / ratios.length : 1;
  if (scale !== 1) for (const p of model.parts) p.geometry.scale(scale, scale, scale);
  return { width: size.x * scale, depth: size.z * scale, height: size.y * scale };
}
