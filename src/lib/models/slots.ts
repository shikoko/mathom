// A room keeps two scans: a mesh for its shape (its walls, its size and the
// furniture it finds) and a splat for its look, to look around in. The words
// for each, and for which one a scan coming in fills.

import type { ModelKind } from "../api";

export const KINDS: ModelKind[] = ["mesh", "splat"];

export const SLOTS: Record<ModelKind, { name: string; what: string }> = {
  mesh: { name: "Shape", what: "its walls, its size and the furniture in it" },
  splat: { name: "Look", what: "how it really looks, to look around in" },
};

const otherOf = (kind: ModelKind): ModelKind => (kind === "mesh" ? "splat" : "mesh");

/** What keeping a room's new scan of `kind` does, when it has the scans in `has` (their file names). */
export function fillsNote(kind: ModelKind, has: Partial<Record<ModelKind, string>>): string {
  const slot = SLOTS[kind].name.toLowerCase();
  const old = has[kind];
  const first = old ? `It replaces the room's ${slot}, ${old}.` : `It becomes the room's ${slot}: ${SLOTS[kind].what}.`;
  const other = otherOf(kind);
  if (!has[other]) return first;
  const lined = kind === "splat" ? " and the look lines up with it" : "";
  return `${first} Its ${SLOTS[other].name.toLowerCase()}, ${has[other]}, stays${lined}.`;
}

/** How to make a scan: of a piece (null), or of a room's shape or look. */
export function howTo(kind: ModelKind | null): string {
  if (kind === "splat")
    return "Scan the room as a splat with a phone app such as Scaniverse or Polycam, and export it as SPZ or PLY. It shows the room as it really looks, to look around in.";
  const it = kind ? "the room" : "it";
  const gives = kind ? " It gives the room its walls, its size and the furniture in it." : "";
  return `Scan ${it} with a phone app such as Polycam or 3D Scanner App, and export it as GLB, glTF, OBJ or USDZ.${gives} MATHOM keeps the file and draws a lighter copy.`;
}
