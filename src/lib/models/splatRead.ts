// A Gaussian splat scan from a phone app (an SPZ, or a splat PLY), read with
// Spark and made light enough to show: stood up, in metres, turned to lie
// square, cut to the room (or the thing) and its faintest splats left out,
// written out as one SPZ. Loaded with Spark, only when a splat comes in.

import * as THREE from "three";
import { PackedSplats, transcodeSpz } from "@sparkjsdev/spark";
import type { ModelFacts } from "../api";
import { UPRIGHT } from "./files";
import { faintest, keptCount, shapeOf, upOf, type SplatSample } from "./splatShape";

/** A splat scan read, before it's made light. */
export interface ReadSplats {
  bytes: Uint8Array;
  fileName: string;
  /** How many splats it has. */
  count: number;
  /** Some of them, to work out its shape from. */
  sample: SplatSample;
  /** The way up it most likely stands (UPRIGHT). */
  upright: number;
}

/** At most this many splats are looked at to work out a scan's shape. */
const MOST_SAMPLE = 400_000;
/** A light copy has at most this many splats; a room's, more. */
const LIGHT_SPLATS = 600_000;
const ROOM_SPLATS = 1_500_000;
/** Up to this many, a light copy keeps the first band of colour that changes as you move. */
const SHINY = 1_000_000;

export async function readSplats(url: string, fileName: string): Promise<ReadSplats> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const packed = new PackedSplats({ fileBytes: bytes, fileName });
  await packed.initialized;
  const count = packed.numSplats;
  if (!count) throw new Error(`There are no splats in ${fileName} to show.`);
  const step = Math.max(1, Math.ceil(count / MOST_SAMPLE));
  const n = Math.ceil(count / step);
  const sample: SplatSample = {
    centres: new Float32Array(n * 3),
    opacity: new Float32Array(n),
    normals: new Float32Array(n * 3),
  };
  const facing = new THREE.Vector3();
  let k = 0;
  packed.forEachSplat((i, centre, scales, quaternion, opacity) => {
    if (i % step || k >= n) return;
    sample.centres.set([centre.x, centre.y, centre.z], k * 3);
    sample.opacity[k] = opacity;
    // It faces along its thinnest axis.
    const thin = scales.x <= scales.y && scales.x <= scales.z ? 0 : scales.y <= scales.z ? 1 : 2;
    facing.set(thin === 0 ? 1 : 0, thin === 1 ? 1 : 0, thin === 2 ? 1 : 0).applyQuaternion(quaternion);
    sample.normals.set([facing.x, facing.y, facing.z], k * 3);
    k++;
  });
  packed.dispose();
  return { bytes, fileName, count, sample, upright: upOf(sample) };
}

/**
 * Makes a splat scan's light copy, stood up the `upright`th way: in metres,
 * lying square with its width across, standing on its floor at its middle.
 * A room's (`room`) is cut a little beyond its walls, and comes with their
 * outline and its ceiling.
 */
export async function makeSplatLight(read: ReadSplats, upright: number, room: boolean): Promise<{ light: ArrayBuffer; facts: ModelFacts }> {
  const shape = shapeOf(read.sample, upright, room);
  const stand = new THREE.Quaternion().setFromEuler(new THREE.Euler(...UPRIGHT[upright % UPRIGHT.length].turn));
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), shape.lie).multiply(stand);
  const least = faintest(read.sample.opacity, read.count, room ? ROOM_SPLATS : LIGHT_SPLATS);
  const kept = keptCount(read.sample, shape, upright, least, read.count);
  const { fileBytes } = await transcodeSpz({
    inputs: [
      {
        fileBytes: read.bytes,
        pathOrUrl: read.fileName,
        transform: { translate: shape.centre.map((v) => -v), quaternion: [turn.x, turn.y, turn.z, turn.w], scale: shape.scale },
      },
    ],
    clipXyz: shape.clip,
    maxSh: kept <= SHINY ? 1 : 0,
    opacityThreshold: least,
  });
  const out = fileBytes as Uint8Array;
  return {
    light: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer,
    facts: {
      kind: "splat",
      triangles: read.count,
      lightTriangles: kept,
      width: shape.width,
      depth: shape.depth,
      height: shape.height,
      ...(room ? { outline: shape.outline, ceiling: shape.ceiling } : {}),
    },
  };
}
