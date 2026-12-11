// Drawing a model's light copy, as scanned: a piece's, or a room's cut as a
// set. The house loads this only when a room with models opens; the panel's
// preview uses it too.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Reads a light copy: from a URL (a kept model), or from its bytes (one just made). */
export async function loadLight(from: string | ArrayBuffer): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  const gltf = typeof from === "string" ? await loader.loadAsync(from) : await loader.parseAsync(from, "");
  const group = new THREE.Group();
  group.add(gltf.scene);
  return group;
}

/** Colours a model is drawn with that come from the theme. */
export interface ModelColours {
  bg: THREE.Vector3;
  accent: THREE.Vector3;
}

const MODEL_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColour;
  varying float vY;
  void main() {
    vUv = uv;
    #ifdef USE_COLOR
      vColour = color;
    #else
      vColour = vec3(1.0);
    #endif
    vY = position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MODEL_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap, uFade, uDim, uSel, uReveal, uHeight;
  uniform vec3 uBase, uBg, uAccent;
  varying vec2 vUv;
  varying vec3 vColour;
  varying float vY;
  vec3 toScreen(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  void main() {
    // Coming in, it's drawn up from the floor behind a line in the accent.
    float line = uReveal * (uHeight + 0.08);
    if (vY > line) discard;
    // As scanned: its photo, or its colours (stored linear, shown as the screen does).
    vec3 c = toScreen(uBase * vColour);
    if (uHasMap > 0.5) c *= texture2D(uMap, vUv).rgb;
    float band = smoothstep(line - 0.06, line, vY) * (1.0 - step(0.999, uReveal));
    c = mix(c, uAccent, band * 0.85);
    // Picked: a wash of the accent.
    c = mix(c, uAccent, uSel * 0.22);
    c = mix(c, uBg, uDim);
    if (uFade < 0.01) discard;
    gl_FragColor = vec4(c, uFade);
  }
`;

/** The material a model is drawn with, as scanned, from the plain one its light copy came with. */
export function modelMaterial(from: THREE.Material, colours: ModelColours, height: number): THREE.ShaderMaterial {
  const basic = from as THREE.MeshBasicMaterial;
  const map = basic.map ?? null;
  // Pictures are shown as the bytes say, like the rest of the house.
  if (map && map.colorSpace !== THREE.NoColorSpace) {
    map.colorSpace = THREE.NoColorSpace;
    map.needsUpdate = true;
  }
  return new THREE.ShaderMaterial({
    vertexShader: MODEL_VERT,
    fragmentShader: MODEL_FRAG,
    vertexColors: !!basic.vertexColors,
    side: THREE.DoubleSide,
    transparent: true,
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1 : 0 },
      uBase: { value: basic.color ? new THREE.Vector3(basic.color.r, basic.color.g, basic.color.b) : new THREE.Vector3(1, 1, 1) },
      uBg: { value: colours.bg },
      uAccent: { value: colours.accent },
      uFade: { value: 1 },
      uDim: { value: 0 },
      uSel: { value: 0 },
      uReveal: { value: 1 },
      uHeight: { value: height },
    },
  });
}

/** Draws every mesh in a light copy with the model material; returns the materials, to animate. */
export function dress(group: THREE.Object3D, colours: ModelColours, height: number): THREE.ShaderMaterial[] {
  const made: THREE.ShaderMaterial[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.Material;
    const m = modelMaterial(old, colours, height);
    mesh.material = m;
    old.dispose();
    made.push(m);
  });
  return made;
}

// A room's model stands in for the room's own floor and walls in a set. Its
// walls go down on the audience's side as the set's do: each of the room's
// walls (uWalls: from, to; uSides: outward, how high it stands now) cuts
// what's on it or beyond it above its height. The ceiling never shows.

const MOST_WALLS = 32;

const ROOM_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColour;
  varying vec3 vPos;
  void main() {
    vUv = uv;
    #ifdef USE_COLOR
      vColour = color;
    #else
      vColour = vec3(1.0);
    #endif
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ROOM_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap, uFade, uDim, uReveal, uHeight, uCeiling;
  uniform vec3 uBase, uBg, uAccent;
  uniform vec4 uWalls[${MOST_WALLS}];
  uniform vec4 uSides[${MOST_WALLS}];
  uniform int uWallCount;
  varying vec2 vUv;
  varying vec3 vColour;
  varying vec3 vPos;
  vec3 toScreen(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  void main() {
    if (vPos.y > uCeiling - 0.06) discard;
    float line = uReveal * (uHeight + 0.08);
    if (vPos.y > line) discard;
    vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
    for (int k = 0; k < ${MOST_WALLS}; k++) {
      if (k >= uWallCount) break;
      vec2 a = uWalls[k].xy;
      vec2 ab = uWalls[k].zw - a;
      float len = length(ab);
      if (len < 0.0001) continue;
      vec2 along = ab / len;
      vec2 out_ = uSides[k].xy;
      vec2 rel = vPos.xz - a;
      float t = dot(rel, along);
      if (t < -0.1 || t > len + 0.1) continue;
      float d = dot(rel, out_);
      // On the wall (facing along its normal, within a hand of it), in it
      // (a door's or window's frame), or past it.
      // Past it, nothing shows: what the phone caught through a door or window.
      if (d > 0.05) discard;
      // Upright, within a hand of it: the wall, or a door's or window's frame in it.
      if (abs(n.y) < 0.5 && d > -0.16 && vPos.y > max(uSides[k].z, 0.03)) discard;
    }
    vec3 c = toScreen(uBase * vColour);
    if (uHasMap > 0.5) c *= texture2D(uMap, vUv).rgb;
    float band = smoothstep(line - 0.06, line, vPos.y) * (1.0 - step(0.999, uReveal));
    c = mix(c, uAccent, band * 0.85);
    c = mix(c, uBg, uDim);
    if (uFade < 0.01) discard;
    gl_FragColor = vec4(c, uFade);
  }
`;

/** Draws a room's light copy, as scanned, cut as a set; `ceiling` in metres over its floor. */
export function dressRoom(group: THREE.Object3D, colours: ModelColours, ceiling: number): THREE.ShaderMaterial[] {
  const made: THREE.ShaderMaterial[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.MeshBasicMaterial;
    const map = old.map ?? null;
    if (map && map.colorSpace !== THREE.NoColorSpace) {
      map.colorSpace = THREE.NoColorSpace;
      map.needsUpdate = true;
    }
    const m = new THREE.ShaderMaterial({
      vertexShader: ROOM_VERT,
      fragmentShader: ROOM_FRAG,
      vertexColors: !!old.vertexColors,
      side: THREE.DoubleSide,
      transparent: true,
      uniforms: {
        uMap: { value: map },
        uHasMap: { value: map ? 1 : 0 },
        uBase: { value: old.color ? new THREE.Vector3(old.color.r, old.color.g, old.color.b) : new THREE.Vector3(1, 1, 1) },
        uBg: { value: colours.bg },
        uAccent: { value: colours.accent },
        uFade: { value: 1 },
        uDim: { value: 0 },
        uSel: { value: 0 },
        uReveal: { value: 1 },
        uHeight: { value: ceiling },
        uCeiling: { value: ceiling },
        uWalls: { value: Array.from({ length: MOST_WALLS }, () => new THREE.Vector4()) },
        uSides: { value: Array.from({ length: MOST_WALLS }, () => new THREE.Vector4()) },
        uWallCount: { value: 0 },
      },
    });
    mesh.material = m;
    old.dispose();
    made.push(m);
  });
  return made;
}

/**
 * Where a room's walls are, in its model's own metres, and how high each
 * stands now (metres): `walls` as [from, to, outward, height] (outward a
 * unit vector), at most MOST_WALLS.
 */
export function setRoomWalls(mats: THREE.ShaderMaterial[], walls: [THREE.Vector2, THREE.Vector2, THREE.Vector2, number][]) {
  for (const m of mats) {
    const u = m.uniforms;
    const count = Math.min(MOST_WALLS, walls.length);
    for (let k = 0; k < count; k++) {
      const [a, b, n, h] = walls[k];
      (u.uWalls.value as THREE.Vector4[])[k].set(a.x, a.y, b.x, b.y);
      (u.uSides.value as THREE.Vector4[])[k].set(n.x, n.y, h, 0);
    }
    u.uWallCount.value = count;
  }
}

/** Lets go of everything a model holds on the graphics card. */
export function disposeModel(group: THREE.Object3D) {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const m = mesh.material as THREE.ShaderMaterial;
    (m.uniforms?.uMap?.value as THREE.Texture | null)?.dispose();
    m.dispose();
  });
}
