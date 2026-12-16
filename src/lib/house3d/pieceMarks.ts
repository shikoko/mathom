// What's drawn round a piece of furniture being moved: where it stood in its
// room's mesh scan (the floor the phone never saw, as the plan's dotted
// floor), the ring to turn it by, and lines to what's round it.

import * as THREE from "three";
import type { Point } from "../api";
import type { Home } from "./pieceBox";
import { METRE } from "./set";
import type { Palette } from "./theme";

const PATCH_VERT = /* glsl */ `
  varying vec2 vPlan;
  void main() {
    // A level only rises and sinks, so the world's x and z are the plan's.
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPlan = w.xz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const PATCH_FRAG = /* glsl */ `
  uniform vec3 uTile, uDot;
  uniform float uFade;
  varying vec2 vPlan;
  void main() {
    // The plan's dot grid, on the 10-unit snap, as the house's floor has it.
    vec2 g = mod(vPlan + 5.0, 10.0) - 5.0;
    float d = length(g);
    float aa = fwidth(d) * 0.8;
    float dotv = 1.0 - smoothstep(1.9 - aa, 1.9 + aa, d);
    if (uFade < 0.01) discard;
    gl_FragColor = vec4(mix(uTile, uDot, dotv), uFade);
  }
`;

/** The floor where a piece stood, a little bigger than it, to stand in a level's group. */
export function makePatch(home: Home, p: Palette): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(home.w * METRE + 6, home.d * METRE + 6).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: PATCH_VERT,
    fragmentShader: PATCH_FRAG,
    transparent: true,
    uniforms: { uTile: { value: p.tile }, uDot: { value: p.tileDot }, uFade: { value: 1 } },
  });
  const patch = new THREE.Mesh(geo, mat);
  patch.renderOrder = -1;
  return patch;
}

/** A thin ring on the floor round a piece, `r` plan units out, to turn it by. */
export function makeRing(r: number, p: Palette): THREE.Mesh {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(r - 0.9, r + 0.9, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(p.accent.x, p.accent.y, p.accent.z, THREE.NoColorSpace), transparent: true, opacity: 0.7, depthWrite: false }),
  );
  ring.userData.r = r;
  return ring;
}

/** How far out a piece's ring is, in metres: round its corners, and a hand more. */
export function ringRadius(size: { w: number; d: number }): number {
  return Math.hypot(size.w, size.d) / 2 + 0.18;
}

/** Lines from a piece's sides to what's next to them, `y` up, with little marks across each end. */
export function gapLines(gaps: { from: Point; to: Point }[], y: number, p: Palette, lines: THREE.LineSegments | null): THREE.LineSegments {
  const pts: number[] = [];
  for (const { from, to } of gaps) {
    pts.push(from.x, y, from.y, to.x, y, to.y);
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const n = { x: (-(to.y - from.y) / len) * 2.2, y: ((to.x - from.x) / len) * 2.2 };
    for (const e of [from, to]) pts.push(e.x - n.x, y, e.y - n.y, e.x + n.x, y, e.y + n.y);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  if (lines) {
    lines.geometry.dispose();
    lines.geometry = geo;
    return lines;
  }
  const mat = new THREE.LineBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  mat.color.setRGB(p.accent.x, p.accent.y, p.accent.z, THREE.NoColorSpace);
  const made = new THREE.LineSegments(geo, mat);
  made.frustumCulled = false;
  return made;
}

/** An unseen box round a piece (`size` in metres), to pick it by where it can't be picked itself. */
export function pickBox(size: { w: number; d: number; h: number }, pin: string): THREE.Mesh {
  const geo = new THREE.BoxGeometry(size.w, size.h, size.d).translate(0, size.h / 2, 0);
  const box = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
  box.scale.setScalar(METRE);
  box.userData.pin = pin;
  return box;
}
