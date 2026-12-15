// Reading a model file that came in, whichever kind it is: a mesh (read.ts,
// with three.js's loaders) or a Gaussian splat (splatRead.ts, with Spark,
// loaded only when a splat comes in). Both end as a light copy to keep and
// the facts that go with it. Loaded with the house.

import { api, type ModelFacts, type StagedModel } from "../api";
import { isSplatFile } from "./files";
import { makeLight, readModel, sizeOf, type FoundPiece, type ReadModel } from "./read";
import type { ReadSplats } from "./splatRead";
import { sizeOfSample } from "./splatShape";

/** A model file read, and the way up it's most likely meant (UPRIGHT). */
export type Read = { kind: "mesh"; model: ReadModel; upright: number } | { kind: "splat"; splats: ReadSplats; upright: number };

/** A light copy, ready to keep, and what it turned out to be. */
export interface Light {
  /** A GLB for a mesh, an SPZ for a splat. */
  light: ArrayBuffer;
  facts: ModelFacts;
  /** A room's mesh: the pieces it names. */
  pieces: FoundPiece[];
}

/** Reads a staged model file, with the files it uses beside it. */
export async function readStaged(staged: StagedModel): Promise<Read> {
  if (isSplatFile(staged.fileName)) {
    const { readSplats } = await import("./splatRead");
    const splats = await readSplats(api.fileUrl(staged.path), staged.fileName);
    return { kind: "splat", splats, upright: splats.upright };
  }
  const folder = staged.path.slice(0, Math.max(staged.path.lastIndexOf("/"), staged.path.lastIndexOf("\\")) + 1);
  const model = await readModel(api.fileUrl(staged.path), staged.fileName, (rel) => api.fileUrl(folder + rel));
  return { kind: "mesh", model, upright: 0 };
}

/** Its size in metres stood up the `upright`th way: enough to tell a room from a piece. */
export function sizeOfRead(read: Read, upright: number): { width: number; depth: number; height: number } {
  return read.kind === "mesh" ? sizeOf(read.model, upright) : sizeOfSample(read.splats.sample, upright);
}

/** Makes its light copy, stood up the `upright`th way; a room's (`room`) with its walls and ceiling. */
export async function lightOf(read: Read, upright: number, room: boolean): Promise<Light> {
  if (read.kind === "splat") {
    const { makeSplatLight } = await import("./splatRead");
    return { ...(await makeSplatLight(read.splats, upright, room)), pieces: [] };
  }
  const made = await makeLight(read.model, upright, room);
  return { light: made.glb, facts: made.facts, pieces: made.pieces };
}
