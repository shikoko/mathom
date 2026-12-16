// Edits on a room's splat scan (its look): the cutting planes and boxes the
// set uses, and pieces of furniture lifted out of it. A piece lifted out
// takes the splats inside its box into a splat of its own, to be moved and
// turned; a box cut on the room's splat leaves a hole where it stood, where
// the house's floor shows, as under any splat.

import * as THREE from "three";
import { PackedSplats, SplatEdit, SplatEditRgbaBlendMode, SplatEditSdf, SplatEditSdfType, SplatMesh } from "@sparkjsdev/spark";
import type { LocalBox } from "./pieceBox";

/** A shape in an edit: a cutting plane, or a box. */
export function shape(edit: SplatEdit, type = SplatEditSdfType.PLANE): SplatEditSdf {
  const sdf = new SplatEditSdf({ type, opacity: 0 });
  edit.add(sdf);
  return sdf;
}

/** Puts a cutting plane at `at`, hiding what's on the side `out` points to. */
export function place(sdf: SplatEditSdf, at: THREE.Vector3, out: THREE.Vector3) {
  sdf.position.copy(at);
  sdf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), out.clone().normalize().negate());
}

/** A piece lifted out of a room's splat: its own splats, in its own metres (middle at 0, width along +X). */
export interface SplatLift {
  mesh: SplatMesh;
  /** Puts the room's splats back as they were. */
  restore(): void;
}

/** What's taken with a piece: a little more than its box, from just off the floor. */
const MARGIN = 0.06;
const FLOOR = 0.03;
const TOP = 0.12;

/** Whether a splat at (x, y, z) is in a box, with the margins. */
function within(b: LocalBox, x: number, y: number, z: number): boolean {
  if (y < FLOOR || y > b.h + TOP) return false;
  const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
  const u = (x - b.x) * c + (z - b.z) * s;
  const w = -(x - b.x) * s + (z - b.z) * c;
  return Math.abs(u) <= b.w / 2 + MARGIN && Math.abs(w) <= b.d / 2 + MARGIN;
}

/** Takes the splats inside `box` (in `room`'s own metres) out of it, into a splat of their own in `frame`. */
export function liftSplats(room: SplatMesh, frame: THREE.Object3D, box: LocalBox): SplatLift {
  const packed = new PackedSplats();
  const [c, s] = [Math.cos(box.angle), Math.sin(box.angle)];
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), box.angle);
  const at = new THREE.Vector3();
  const q = new THREE.Quaternion();
  room.forEachSplat((_i, p, scales, quat, opacity, colour) => {
    if (!within(box, p.x, p.y, p.z)) return;
    at.set((p.x - box.x) * c + (p.z - box.z) * s, p.y, -(p.x - box.x) * s + (p.z - box.z) * c);
    q.copy(turn).multiply(quat);
    packed.pushSplat(at, scales, q, opacity, colour);
  });
  packed.needsUpdate = true;
  const mesh = new SplatMesh({ packedSplats: packed });
  frame.add(mesh);
  // The hole, in the room's splat only: an edit under a splat is that splat's own.
  const edit = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY, softEdge: 0.03 });
  const sdf = new SplatEditSdf({ type: SplatEditSdfType.BOX, opacity: 0 });
  sdf.position.set(box.x, (FLOOR + box.h + TOP) / 2, box.z);
  sdf.rotation.set(0, -box.angle, 0);
  sdf.scale.set(box.w / 2 + MARGIN, (box.h + TOP - FLOOR) / 2, box.d / 2 + MARGIN);
  edit.add(sdf);
  room.add(edit);
  return {
    mesh,
    restore() {
      edit.removeFromParent();
      mesh.removeFromParent();
      mesh.dispose();
    },
  };
}

/** Stands a lifted piece at a spot in its room's own metres, its width running `angle`. */
export function standSplat(lift: SplatLift, x: number, z: number, angle: number) {
  lift.mesh.position.set(x, 0, z);
  lift.mesh.rotation.set(0, -angle, 0);
  lift.mesh.updateMatrix();
}

/** A room's splats near a spot (its own metres), as points for fitting a box: only solid, small ones. */
export function splatPoints(room: SplatMesh, near: { x: number; z: number }, reach: number): Float32Array {
  const out: number[] = [];
  room.forEachSplat((_i, p, scales, _q, opacity) => {
    if (opacity < 0.3 || Math.max(scales.x, scales.y, scales.z) > 0.12) return;
    if (Math.abs(p.x - near.x) > reach || Math.abs(p.z - near.z) > reach) return;
    out.push(p.x, p.y, p.z);
  });
  return new Float32Array(out);
}
