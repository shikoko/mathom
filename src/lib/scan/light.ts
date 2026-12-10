// Drawing a scan's light copy, as scanned. The house loads this only when
// a room with scans opens; the panel's preview uses it too.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Reads a light copy: from a URL (a kept scan), or from its bytes (one just made). */
export async function loadLight(from: string | ArrayBuffer): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  const gltf = typeof from === "string" ? await loader.loadAsync(from) : await loader.parseAsync(from, "");
  const group = new THREE.Group();
  group.add(gltf.scene);
  return group;
}

/** Colours a scan is drawn with that come from the theme. */
export interface ScanColours {
  bg: THREE.Vector3;
  accent: THREE.Vector3;
}

const SCAN_VERT = /* glsl */ `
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

const SCAN_FRAG = /* glsl */ `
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

/** The material a scan is drawn with, as scanned, from the plain one its light copy came with. */
export function scanMaterial(from: THREE.Material, colours: ScanColours, height: number): THREE.ShaderMaterial {
  const basic = from as THREE.MeshBasicMaterial;
  const map = basic.map ?? null;
  // Pictures are shown as the bytes say, like the rest of the house.
  if (map && map.colorSpace !== THREE.NoColorSpace) {
    map.colorSpace = THREE.NoColorSpace;
    map.needsUpdate = true;
  }
  return new THREE.ShaderMaterial({
    vertexShader: SCAN_VERT,
    fragmentShader: SCAN_FRAG,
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

/** Draws every mesh in a light copy with the scan material; returns the materials, to animate. */
export function dress(group: THREE.Object3D, colours: ScanColours, height: number): THREE.ShaderMaterial[] {
  const made: THREE.ShaderMaterial[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.Material;
    const m = scanMaterial(old, colours, height);
    mesh.material = m;
    old.dispose();
    made.push(m);
  });
  return made;
}

/** Lets go of everything a scan holds on the graphics card. */
export function disposeScan(group: THREE.Object3D) {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const m = mesh.material as THREE.ShaderMaterial;
    (m.uniforms?.uMap?.value as THREE.Texture | null)?.dispose();
    m.dispose();
  });
}
