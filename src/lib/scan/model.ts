// A 3D scan from a phone app, read with three.js and made light enough for
// the house: stood up, brought to metres, turned to lie square, simplified,
// its pictures made smaller, and written out as one GLB. Loaded with the
// house (three.js comes in its chunk).

import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import type { ModelFacts } from "../api";
import { extensionOf, lieOf, metresPerUnit } from "./files";

/** A light copy has at most this many triangles, and pictures at most this big. */
export const LIGHT_TRIANGLES = 16000;
const LIGHT_PICTURE = 1024;

/** The ways a scan can be stood up, tried in turn when it comes in lying down. */
const UPRIGHT = [
  new THREE.Euler(0, 0, 0),
  new THREE.Euler(-Math.PI / 2, 0, 0),
  new THREE.Euler(Math.PI / 2, 0, 0),
  new THREE.Euler(0, 0, Math.PI / 2),
  new THREE.Euler(0, 0, -Math.PI / 2),
  new THREE.Euler(Math.PI, 0, 0),
];
export const UPRIGHTS = UPRIGHT.length;

/** One piece of a scan with one look: its shape, and its picture or colours. */
interface Part {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
  color: THREE.Color;
}

/** A read scan, before it's made light. */
export interface ReadScan {
  parts: Part[];
  triangles: number;
}

/** Where files a scan uses are looked for: beside it, wherever it was copied. */
const BESIDE = "beside:";

/**
 * Reads a scan file. `url` loads it; files it uses beside it (a glTF's
 * buffers, an OBJ's materials) load through `besideUrl`, given their path
 * from the scan's folder.
 */
export async function readScan(url: string, fileName: string, besideUrl: (relative: string) => string): Promise<ReadScan> {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((u) => (u.startsWith(BESIDE) ? besideUrl(decodeURIComponent(u.slice(BESIDE.length)).replace(/\\/g, "/")) : u));
  const kind = extensionOf(fileName);
  let root: THREE.Object3D;
  if (kind === "glb" || kind === "gltf") {
    const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).setResourcePath(BESIDE);
    root = (
      await loader.loadAsync(url).catch((error: unknown) => {
        // Draco and KTX2 need decoders MATHOM doesn't ship.
        if (/DRACOLoader|KTX2Loader/.test(String(error)))
          throw new Error("It's compressed in a way MATHOM can't read yet. Export it again without compression.");
        throw error;
      })
    ).scene;
  } else if (kind === "obj") {
    const text = await (await fetch(url)).text();
    const loader = new OBJLoader(manager);
    const library = /^mtllib[ \t]+(.+?)[ \t]*$/m.exec(text)?.[1];
    if (library) {
      try {
        const materials = await new MTLLoader(manager).setPath(BESIDE).loadAsync(library);
        materials.preload();
        loader.setMaterials(materials);
      } catch {
        // Without its materials it's still the shape, only plain.
      }
    }
    root = loader.parse(text);
  } else {
    root = await new USDLoader(manager).loadAsync(url);
  }
  const parts = partsOf(root);
  if (parts.length === 0) throw new Error(`There's no shape in ${fileName} to show.`);
  return { parts, triangles: parts.reduce((n, p) => n + trianglesOf(p.geometry), 0) };
}

const trianglesOf = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute("position").count) / 3;

/** Every mesh in a scan as plain parts, placed where they are in the scan. */
function partsOf(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const parts: Part[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute("position")) return;
    const g = plain(mesh.geometry);
    g.applyMatrix4(mesh.matrixWorld);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const group of groups) {
      const m = materials[group.materialIndex ?? 0] as THREE.MeshBasicMaterial | undefined;
      const index = g.index!.array as Uint32Array;
      const end = Math.min(index.length, group.start + group.count);
      const sub = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) sub.setAttribute(name, attr);
      sub.setIndex(new THREE.BufferAttribute(index.slice(group.start, end), 1));
      if (sub.index!.count < 3) continue;
      const map = m?.map ?? null;
      if (!map || !sub.getAttribute("uv")) sub.deleteAttribute("uv");
      parts.push({ geometry: sub, map: sub.getAttribute("uv") ? map : null, color: m?.color?.clone() ?? new THREE.Color(1, 1, 1) });
    }
  });
  return parts;
}

/** A copy with only what a scan needs (place, picture place, colour), as plain floats, with an index. */
function plain(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const copy = (name: string, size: number) => {
    const attr = source.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!attr) return;
    const out = new Float32Array(attr.count * size);
    for (let i = 0; i < attr.count; i++)
      for (let k = 0; k < size; k++) out[i * size + k] = k < attr.itemSize ? attr.getComponent(i, k) : 1;
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  copy("position", 3);
  copy("uv", 2);
  copy("color", 3);
  const count = source.getAttribute("position").count;
  const index = source.index ? Uint32Array.from(source.index.array as ArrayLike<number>) : Uint32Array.from({ length: count }, (_, i) => i);
  g.setIndex(new THREE.BufferAttribute(index.subarray(0, index.length - (index.length % 3)), 1));
  g.groups = source.groups.map((gr) => ({ ...gr }));
  return g;
}

/** A light copy, ready to keep, and what it turned out to be. */
export interface Light {
  glb: ArrayBuffer;
  facts: ModelFacts;
}

/**
 * Makes a scan's light copy: stood up the `upright`th way, in metres, lying
 * square with its width across, standing on the floor at the middle, with
 * at most LIGHT_TRIANGLES triangles.
 */
export async function makeLight(scan: ReadScan, upright = 0): Promise<Light> {
  const parts = scan.parts.map((p) => ({ ...p, geometry: p.geometry.clone() }));
  const all = (fn: (g: THREE.BufferGeometry) => void) => parts.forEach((p) => fn(p.geometry));

  all((g) => g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(UPRIGHT[upright % UPRIGHT.length])));
  const box = boundsOf(parts);
  const size = box.getSize(new THREE.Vector3());
  const scale = metresPerUnit(Math.max(size.x, size.y, size.z));
  if (scale !== 1) all((g) => g.scale(scale, scale, scale));

  // Lie square: the long side of its footprint across.
  const footprint: { x: number; y: number }[] = [];
  for (const p of parts) {
    const pos = p.geometry.getAttribute("position");
    const step = Math.max(1, Math.floor(pos.count / 20000));
    for (let i = 0; i < pos.count; i += step) footprint.push({ x: pos.getX(i), y: pos.getZ(i) });
  }
  const lie = lieOf(footprint);
  all((g) => g.applyMatrix4(new THREE.Matrix4().makeRotationY(lie.angle)));

  // On the floor, at the middle.
  const lying = boundsOf(parts);
  const centre = lying.getCenter(new THREE.Vector3());
  all((g) => g.translate(-centre.x, -lying.min.y, -centre.z));
  const real = lying.getSize(new THREE.Vector3());

  await MeshoptSimplifier.ready;
  const total = parts.reduce((n, p) => n + trianglesOf(p.geometry), 0);
  const share = Math.min(1, LIGHT_TRIANGLES / Math.max(1, total));
  for (const p of parts) p.geometry = lighter(p.geometry, share);

  const scene = new THREE.Scene();
  const pictures = new Map<THREE.Texture, THREE.Texture>();
  for (const p of parts) {
    let map = p.map;
    if (map) {
      // Written out as JPEG, which keeps photos small.
      if (!pictures.has(map)) {
        const copy = map.clone();
        copy.userData = { ...copy.userData, mimeType: "image/jpeg" };
        pictures.set(map, copy);
      }
      map = pictures.get(map)!;
    }
    const colours = !!p.geometry.getAttribute("color");
    scene.add(new THREE.Mesh(p.geometry, new THREE.MeshBasicMaterial({ map, color: p.color, vertexColors: colours })));
  }
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true, maxTextureSize: LIGHT_PICTURE })) as ArrayBuffer;
  return {
    glb,
    facts: {
      triangles: Math.round(scan.triangles),
      lightTriangles: Math.round(parts.reduce((n, p) => n + trianglesOf(p.geometry), 0)),
      width: real.x,
      depth: real.z,
      height: real.y,
    },
  };
}

function boundsOf(parts: Part[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  return box;
}

/** A part with `share` of its triangles, roughly; nothing it doesn't use is kept. */
function lighter(source: THREE.BufferGeometry, share: number): THREE.BufferGeometry {
  let g = source;
  let index = g.index!.array as Uint32Array;
  if (share < 1) {
    // Corners shared by triangles become one, so it can be simplified;
    // where a picture's seam runs they stay apart. Most apps write them
    // shared already.
    if (g.getAttribute("position").count > index.length * 0.5) g = mergeCorners(g);
    index = g.index!.array as Uint32Array;
    const target = Math.max(3, Math.floor((index.length / 3) * share) * 3);
    const positions = g.getAttribute("position").array as Float32Array;
    let [simpler] = MeshoptSimplifier.simplify(index, positions, 3, target, 0.08);
    // Triangles that don't share corners can't be simplified that way; then
    // it's done roughly, which still reads as the thing.
    if (simpler.length > target * 2) [simpler] = MeshoptSimplifier.simplifySloppy(index, positions, 3, null, target, 0.08);
    index = simpler;
  }
  // Keep only the corners still used, in the order they're used.
  const remap = new Int32Array(g.getAttribute("position").count).fill(-1);
  let used = 0;
  const out = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i++) {
    const v = index[i];
    if (remap[v] < 0) remap[v] = used++;
    out[i] = remap[v];
  }
  const result = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const size = attr.itemSize;
    const from = attr.array as Float32Array;
    const to = new Float32Array(used * size);
    for (let v = 0; v < remap.length; v++) {
      const at = remap[v];
      if (at >= 0) for (let k = 0; k < size; k++) to[at * size + k] = from[v * size + k];
    }
    if (name === "color") {
      // Colours as bytes: a quarter of the size, and no one can tell.
      const bytes = new Uint8Array(to.length);
      for (let i = 0; i < to.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, to[i])) * 255);
      result.setAttribute(name, new THREE.BufferAttribute(bytes, size, true));
    } else result.setAttribute(name, new THREE.BufferAttribute(to, size));
  }
  result.setIndex(new THREE.BufferAttribute(out, 1));
  return result;
}

/** Corners at the same place with the same picture place and colour, made one. */
function mergeCorners(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const names = Object.keys(g.attributes);
  const arrays = names.map((n) => g.getAttribute(n).array as Float32Array);
  const sizes = names.map((n) => g.getAttribute(n).itemSize);
  const stride = sizes.reduce((a, b) => a + b, 0);
  const count = g.getAttribute("position").count;
  // Each corner as whole numbers, close enough to tell corners apart.
  const keys = new Int32Array(count * stride);
  for (let v = 0, o = 0; v < count; v++)
    arrays.forEach((a, k) => {
      for (let c = 0; c < sizes[k]; c++) keys[o++] = Math.round(a[v * sizes[k] + c] * 1e4);
    });
  // An open hash table of the first corner seen with each key.
  let bits = 1;
  while (1 << bits < count * 2) bits++;
  const mask = (1 << bits) - 1;
  const table = new Int32Array(mask + 1).fill(-1);
  const same = (a: number, b: number) => {
    for (let c = 0; c < stride; c++) if (keys[a * stride + c] !== keys[b * stride + c]) return false;
    return true;
  };
  const remap = new Uint32Array(count);
  const first: number[] = [];
  for (let v = 0; v < count; v++) {
    let h = 2166136261;
    for (let c = 0; c < stride; c++) h = Math.imul(h ^ keys[v * stride + c], 16777619);
    let at = h & mask;
    while (table[at] >= 0 && !same(table[at], v)) at = (at + 1) & mask;
    if (table[at] < 0) {
      table[at] = v;
      remap[v] = first.length;
      first.push(v);
    } else remap[v] = remap[table[at]];
  }
  const merged = new THREE.BufferGeometry();
  names.forEach((n, k) => {
    const size = sizes[k];
    const out = new Float32Array(first.length * size);
    first.forEach((v, i) => {
      for (let c = 0; c < size; c++) out[i * size + c] = arrays[k][v * size + c];
    });
    merged.setAttribute(n, new THREE.BufferAttribute(out, size));
  });
  const index = g.index!.array as Uint32Array;
  merged.setIndex(new THREE.BufferAttribute(index.map((v) => remap[v]), 1));
  return merged;
}
