// The house's sizes, and the builder its meshes are made with: floors,
// prisms and boxes, each vertex carrying its room, kind, tint and zone for
// the shaders (shaders.ts).

import * as THREE from "three";
import type { Point } from "../api";
import { triangulate } from "../shape";

/** Floor to floor, floor thickness and wall height, in plan units. */
export const STOREY = 116;
export const SLAB = 8;
export const WALL = 104;
/** A wall that's down sits just under the floor. */
export const DOWN = -0.3;
/** Rooms are drawn this far in from their edges, and walls are this thick. */
export const GAP = 3;
export const THICK = 4;
/** Furniture from afar stands at this share of its height. */
export const SMALL = 0.35;
/** No room colour. */
export const NO_TINT = [0, 0, 0, 0];

export class Builder {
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
export function outward(corners: Point[], i: number): Point {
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
