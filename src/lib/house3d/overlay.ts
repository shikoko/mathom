// Lines and boxes over a room's model in its set: its walls, the drawn
// room's where they don't match, and the pieces it found.

import * as THREE from "three";
import type { Point } from "../api";
import { insetPolygon } from "../shape";
import { METRE } from "./set";
import { Builder, GAP, NO_TINT, SLAB } from "./geometry";
import { OVERLAY_FRAG, OVERLAY_VERT } from "./shaders";
import type { Palette } from "./theme";
import type { Overlay3D } from "./types";

export interface Overlay {
  data: Overlay3D;
  group: THREE.Group;
  mats: THREE.ShaderMaterial[];
}

/** A point of a room model (its own metres, round its middle) on the plan, where it's put. */
function placedOnPlan(q: Point, where: { at: Point; turn: number }): Point {
  const [c, s] = [Math.cos(where.turn), Math.sin(where.turn)];
  return { x: where.at.x + (q.x * c - q.y * s) * METRE, y: where.at.y + (q.x * s + q.y * c) * METRE };
}

/** The overlay's meshes in the theme's colours; `drawn` is its room's corners as drawn. */
export function buildOverlay(data: Overlay3D, p: Palette, drawn: Point[] | undefined): Overlay {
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
  if (data.drawn && drawn) {
    mesh(line(insetPolygon(drawn, GAP), 1.6), p.text2, 0.9, true);
  }
  mesh(line(model, data.drawn ? 2.2 : 1.4), p.accent, data.drawn ? 1 : 0.55, true);
  if (data.ghosts.length) {
    const b = new Builder();
    for (const g of data.ghosts) b.block(g.x, g.y, g.w, g.d, g.angle, SLAB, g.h, 0, 0, NO_TINT);
    mesh(b, p.accent, 0.2, false);
  }
  return { data, group, mats };
}

/** Takes an overlay off the house and lets go of what it holds on the graphics card. */
export function disposeOverlay(o: Overlay) {
  o.group.removeFromParent();
  o.group.traverse((x) => x instanceof THREE.Mesh && x.geometry.dispose());
  o.mats.forEach((m) => m.dispose());
}
