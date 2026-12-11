// A 3D model from a phone app, read with three.js and made light enough for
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
import type { ModelFacts, Point } from "../api";
import { extensionOf, lieOf, metresPerUnit } from "./files";
import { floorAndCeiling, outlineOf, pieceNameOf, type FoundPiece } from "./room";

export type { FoundPiece };

/** A light copy has at most this many triangles, and pictures at most this big; a room's, more. */
export const LIGHT_TRIANGLES = 16000;
const LIGHT_PICTURE = 1024;
const ROOM_TRIANGLES = 40000;
const ROOM_PICTURE = 2048;

/** The ways a model can be stood up, tried in turn when it comes in lying down. */
const UPRIGHT = [
  new THREE.Euler(0, 0, 0),
  new THREE.Euler(-Math.PI / 2, 0, 0),
  new THREE.Euler(Math.PI / 2, 0, 0),
  new THREE.Euler(0, 0, Math.PI / 2),
  new THREE.Euler(0, 0, -Math.PI / 2),
  new THREE.Euler(Math.PI, 0, 0),
];
export const UPRIGHTS = UPRIGHT.length;

/** One piece of a model with one look: its shape, and its picture or colours. */
interface Part {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
  color: THREE.Color;
  /** The names of the parts of the model it's in, nearest first, like ["Sofa0", "Object_grp"]. */
  names: string[];
}

/** A read model, before it's made light. */
export interface ReadModel {
  parts: Part[];
  triangles: number;
}

/** Where files a model uses are looked for: beside it, wherever it was copied. */
const BESIDE = "beside:";

/**
 * Reads a model file. `url` loads it; files it uses beside it (a glTF's
 * buffers, an OBJ's materials) load through `besideUrl`, given their path
 * from the model's folder.
 */
export async function readModel(url: string, fileName: string, besideUrl: (relative: string) => string): Promise<ReadModel> {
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

/** Every mesh in a model as plain parts, placed where they are in the model. */
function partsOf(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const parts: Part[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute("position")) return;
    const g = plain(mesh.geometry);
    g.applyMatrix4(mesh.matrixWorld);
    const names: string[] = [];
    for (let at: THREE.Object3D | null = mesh; at; at = at.parent) if (at.name) names.push(at.name);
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
      parts.push({ geometry: sub, map: sub.getAttribute("uv") ? map : null, color: m?.color?.clone() ?? new THREE.Color(1, 1, 1), names });
    }
  });
  return parts;
}

/** A copy with only what a model needs (place, picture place, colour), as plain floats, with an index. */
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

/** A model's size in metres, stood up the `upright`th way: enough to tell a room from a piece before it's made light. */
export function sizeOf(model: ReadModel, upright = 0): { width: number; depth: number; height: number } {
  const turn = new THREE.Matrix4().makeRotationFromEuler(UPRIGHT[upright % UPRIGHT.length]);
  const box = new THREE.Box3();
  for (const p of model.parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!.clone().applyMatrix4(turn));
  }
  const size = box.getSize(new THREE.Vector3());
  const scale = metresPerUnit(Math.max(size.x, size.y, size.z), 40);
  return { width: size.x * scale, depth: size.z * scale, height: size.y * scale };
}

/** A light copy, ready to keep, and what it turned out to be. */
export interface Light {
  glb: ArrayBuffer;
  facts: ModelFacts;
  /** A room's: the pieces it names. */
  pieces: FoundPiece[];
}

/**
 * Makes a model's light copy: stood up the `upright`th way, in metres, lying
 * square with its width across, standing on the floor at the middle, with
 * at most LIGHT_TRIANGLES triangles. A room's (`room`) stands on its floor,
 * not its lowest point, and comes with its walls' outline, its ceiling and
 * the pieces it names.
 */
export async function makeLight(model: ReadModel, upright = 0, room = false): Promise<Light> {
  const parts = model.parts.map((p) => ({ ...p, geometry: p.geometry.clone() }));
  const all = (fn: (g: THREE.BufferGeometry) => void) => parts.forEach((p) => fn(p.geometry));

  all((g) => g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(UPRIGHT[upright % UPRIGHT.length])));
  const box = boundsOf(parts);
  const size = box.getSize(new THREE.Vector3());
  // A room can be bigger than a piece before it's taken to be in centimetres.
  const scale = metresPerUnit(Math.max(size.x, size.y, size.z), room ? 40 : 10);
  if (scale !== 1) all((g) => g.scale(scale, scale, scale));

  // A room's floor and ceiling: where most of it faces up, and down.
  let levels = room ? floorAndCeiling(...joined(parts)) : null;

  // Lie square: the long side of its footprint across.
  const footprint: { x: number; y: number }[] = [];
  for (const p of parts) {
    const pos = p.geometry.getAttribute("position");
    const step = Math.max(1, Math.floor(pos.count / 20000));
    for (let i = 0; i < pos.count; i += step) {
      if (levels && (pos.getY(i) < levels.floor - 0.1 || pos.getY(i) > levels.ceiling + 0.1)) continue;
      footprint.push({ x: pos.getX(i), y: pos.getZ(i) });
    }
  }
  const lie = lieOf(footprint);
  all((g) => g.applyMatrix4(new THREE.Matrix4().makeRotationY(lie.angle)));

  let real: THREE.Vector3;
  let outline: Point[] | null = null;
  if (levels) {
    // A room: on its floor, with its walls' outline round the middle.
    const found = outlineOf(...joined(parts), levels.floor, levels.ceiling);
    if (found.length < 3) throw new Error("MATHOM couldn't find the room's walls in it. Is it a scan of a room?");
    const xs = found.map((p) => p.x);
    const zs = found.map((p) => p.y);
    const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    all((g) => g.translate(-cx, -levels!.floor, -cz));
    outline = found.map((p) => ({ x: p.x - cx, y: p.y - cz }));
    levels = { floor: 0, ceiling: levels.ceiling - levels.floor };
    real = new THREE.Vector3(Math.max(...xs) - Math.min(...xs), levels.ceiling, Math.max(...zs) - Math.min(...zs));
  } else {
    // On the floor, at the middle.
    const lying = boundsOf(parts);
    const centre = lying.getCenter(new THREE.Vector3());
    all((g) => g.translate(-centre.x, -lying.min.y, -centre.z));
    real = lying.getSize(new THREE.Vector3());
  }
  const pieces = levels ? foundPieces(parts) : [];

  await MeshoptSimplifier.ready;
  const total = parts.reduce((n, p) => n + trianglesOf(p.geometry), 0);
  const share = Math.min(1, (room ? ROOM_TRIANGLES : LIGHT_TRIANGLES) / Math.max(1, total));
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
  const glb = (await new GLTFExporter().parseAsync(scene, {
    binary: true,
    maxTextureSize: room ? ROOM_PICTURE : LIGHT_PICTURE,
  })) as ArrayBuffer;
  return {
    glb,
    facts: {
      triangles: Math.round(model.triangles),
      lightTriangles: Math.round(parts.reduce((n, p) => n + trianglesOf(p.geometry), 0)),
      width: real.x,
      depth: real.z,
      height: real.y,
      ...(levels ? { outline, ceiling: levels.ceiling } : {}),
    },
    pieces,
  };
}

/** Every part's corners and triangles as one: places, and an index into them. */
function joined(parts: Part[]): [Float32Array, Uint32Array] {
  const corners = parts.reduce((n, p) => n + p.geometry.getAttribute("position").count, 0);
  const triangles = parts.reduce((n, p) => n + p.geometry.index!.count, 0);
  const pos = new Float32Array(corners * 3);
  const index = new Uint32Array(triangles);
  let [v, t] = [0, 0];
  for (const p of parts) {
    const from = p.geometry.getAttribute("position");
    for (let i = 0; i < from.count; i++) {
      pos[(v + i) * 3] = from.getX(i);
      pos[(v + i) * 3 + 1] = from.getY(i);
      pos[(v + i) * 3 + 2] = from.getZ(i);
    }
    const idx = p.geometry.index!.array;
    for (let i = 0; i < idx.length; i++) index[t + i] = idx[i] + v;
    v += from.count;
    t += idx.length;
  }
  return [pos, index];
}

/**
 * The pieces of furniture a room model names (RoomPlan's "Sofa0",
 * "Storage1" and so on): each part goes with the nearest name that's a
 * piece, and each such name is one piece, with the box round it.
 */
function foundPieces(parts: Part[]): FoundPiece[] {
  const groups = new Map<string, { name: string; points: Point[]; top: number }>();
  for (const part of parts) {
    const at = part.names.findIndex((n) => pieceNameOf(n));
    if (at < 0) continue;
    const key = part.names.slice(at).join("/");
    const group = groups.get(key) ?? { name: pieceNameOf(part.names[at])!, points: [], top: 0 };
    groups.set(key, group);
    const pos = part.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      group.points.push({ x: pos.getX(i), y: pos.getZ(i) });
      group.top = Math.max(group.top, pos.getY(i));
    }
  }
  const pieces: FoundPiece[] = [];
  for (const { name, points, top } of groups.values()) {
    if (points.length < 3) continue;
    const lie = lieOf(points);
    // The middle of the box round it, lying square, turned back.
    const [c, s] = [Math.cos(lie.angle), Math.sin(lie.angle)];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of points) {
      const [u, v] = [p.x * c + p.y * s, -p.x * s + p.y * c];
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    if (lie.width < 0.1 || top < 0.1) continue;
    pieces.push({ name, x: u * c - v * s, z: u * s + v * c, width: lie.width, depth: lie.depth, height: top, angle: lie.angle });
  }
  return pieces;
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
