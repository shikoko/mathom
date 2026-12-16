// A piece of furniture lifted out of a room's mesh scan (its shape). The
// scan is one mesh, the room and all in it: the triangles with their middle
// inside the piece's box go with the piece, into a mesh of its own in the
// piece's own metres; the rest stay as the room. Putting it back puts the
// room's own mesh back as it was.

import * as THREE from "three";
import type * as Light from "../models/light";
import type { LocalBox } from "./pieceBox";

/** A piece lifted out of a room's mesh. */
export interface MeshLift {
  /** The piece as scanned: middle at 0, width along +X, on its floor; tagged with its pin. */
  chunk: THREE.Group;
  mats: THREE.ShaderMaterial[];
  /** The room's group it came out of. */
  from: THREE.Group;
  /** Puts the room's mesh back as it was, and lets go of the piece's. */
  restore(): void;
}

/** What's taken with a piece: a little more than its box, from just off the floor. */
const MARGIN = 0.05;
const FLOOR = 0.02;
const TOP = 0.15;

/** A frame for a box: where a point in the scan's own metres is along its width (u) and depth (w). */
function framer(b: LocalBox) {
  const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
  return (x: number, z: number) => ({ u: (x - b.x) * c + (z - b.z) * s, w: -(x - b.x) * s + (z - b.z) * c });
}

/** Each mesh in a room's group, and where its points are in the group's own space (the scan's metres). */
function meshesOf(room: THREE.Group): { mesh: THREE.Mesh; rel: THREE.Matrix4 }[] {
  room.updateMatrixWorld(true);
  const inv = room.matrixWorld.clone().invert();
  const out: { mesh: THREE.Mesh; rel: THREE.Matrix4 }[] = [];
  room.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) out.push({ mesh, rel: new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld) });
  });
  return out;
}

/** A geometry of some of another's triangles; with `place`, its points moved by it. */
function pick(g: THREE.BufferGeometry, tris: number[], place?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const index = g.getIndex();
  const vi = (k: number) => (index ? index.getX(k) : k);
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(tris.length * 3 * src.itemSize);
    let n = 0;
    for (const t of tris) for (let k = 0; k < 3; k++) for (let c = 0; c < src.itemSize; c++) arr[n++] = src.getComponent(vi(t * 3 + k), c);
    out.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize, src.normalized));
  }
  if (place) {
    const pos = out.getAttribute("position") as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      place(v.fromBufferAttribute(pos, i));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return out;
}

/** Lifts the piece in `box` (the scan's own metres) out of a room's mesh; null if nothing of it's there. */
export function liftMesh(room: THREE.Group, box: LocalBox, light: typeof Light, colours: Light.ModelColours, pin: string): MeshLift | null {
  const at = framer(box);
  const chunk = new THREE.Group();
  chunk.userData.pin = pin;
  const undo: (() => void)[] = [];
  const mats: THREE.ShaderMaterial[] = [];
  const v = new THREE.Vector3();
  for (const { mesh, rel } of meshesOf(room)) {
    const g = mesh.geometry;
    const pos = g.getAttribute("position");
    const index = g.getIndex();
    const vi = (k: number) => (index ? index.getX(k) : k);
    const keep: number[] = [];
    const take: number[] = [];
    for (let t = 0; t < (index ? index.count : pos.count) / 3; t++) {
      let [x, y, z] = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(pos, vi(t * 3 + k)).applyMatrix4(rel);
        [x, y, z] = [x + v.x / 3, y + v.y / 3, z + v.z / 3];
      }
      const { u, w } = at(x, z);
      const inBox = Math.abs(u) < box.w / 2 + MARGIN && Math.abs(w) < box.d / 2 + MARGIN && y > FLOOR && y < box.h + TOP;
      (inBox ? take : keep).push(t);
    }
    if (!take.length) continue;
    const was = mesh.geometry;
    mesh.geometry = pick(g, keep);
    undo.push(() => {
      mesh.geometry.dispose();
      mesh.geometry = was;
    });
    // As the piece's own model is drawn, from the room's material's picture and colour.
    const roomMat = mesh.material as THREE.ShaderMaterial;
    const base = roomMat.uniforms.uBase.value as THREE.Vector3;
    const plain = new THREE.MeshBasicMaterial({ map: roomMat.uniforms.uMap.value, color: new THREE.Color(base.x, base.y, base.z), vertexColors: roomMat.vertexColors });
    const m = light.modelMaterial(plain, colours, box.h);
    plain.dispose();
    mats.push(m);
    const piece = new THREE.Mesh(
      pick(g, take, (p) => {
        p.applyMatrix4(rel);
        const { u, w } = at(p.x, p.z);
        p.set(u, p.y, w);
      }),
      m,
    );
    chunk.add(piece);
  }
  if (!undo.length) return null;
  return {
    chunk,
    mats,
    from: room,
    restore() {
      undo.forEach((f) => f());
      chunk.removeFromParent();
      chunk.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

/** A grid's step for points on a mesh's triangles, in metres. */
const STEP = 0.04;

/** Points over a room's mesh near a spot (its own metres), a few per triangle, for fitting a box. */
export function meshPoints(room: THREE.Group, near: { x: number; z: number }, reach: number): Float32Array {
  const out: number[] = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { mesh, rel } of meshesOf(room)) {
    const g = mesh.geometry;
    const pos = g.getAttribute("position");
    const index = g.getIndex();
    const vi = (k: number) => (index ? index.getX(k) : k);
    for (let t = 0; t < (index ? index.count : pos.count) / 3; t++) {
      a.fromBufferAttribute(pos, vi(t * 3)).applyMatrix4(rel);
      b.fromBufferAttribute(pos, vi(t * 3 + 1)).applyMatrix4(rel);
      c.fromBufferAttribute(pos, vi(t * 3 + 2)).applyMatrix4(rel);
      const off = (p: THREE.Vector3) => Math.abs(p.x - near.x) > reach || Math.abs(p.z - near.z) > reach;
      if (off(a) && off(b) && off(c)) continue;
      // Across it at about the grid's step, so a big flat triangle (a bed's top) fills its cells.
      const n = Math.min(24, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / STEP)));
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n - i; j++) {
          const [p, q] = [i / n, j / n];
          const r = 1 - p - q;
          out.push(a.x * p + b.x * q + c.x * r, a.y * p + b.y * q + c.y * r, a.z * p + b.z * q + c.z * r);
        }
    }
  }
  return new Float32Array(out);
}
