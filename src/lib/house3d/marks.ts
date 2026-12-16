// Where the callouts start: each room's, zone's and piece's mark on the
// level, and where that is on the canvas. In a set, the room's starts on
// top of its back wall and each zone's on a bit of its floor kept apart from
// the rest, for the side it's seen from.

import * as THREE from "three";
import { backWall, spreadPoint, type Taken } from "./set";
import { GAP, SLAB, THICK, WALL } from "./geometry";
import { SET } from "./camera";
import type { Level } from "./level";
import type { Anchor3D } from "./types";

/** A set's marks: where its zones' callouts start, and the wall (index in the level's walls) the room's own does. */
export interface SetMarks {
  marks: Map<string, THREE.Vector3>;
  wall: number;
}

/**
 * Keeps a set's callouts apart, seen from `spin`: the room's on top of its
 * back wall, each zone's on a bit of its floor clear of its furniture and
 * the rest (furniture's start on the pieces themselves).
 */
export function spreadMarks(level: Level, index: number, room: string, spin: number): SetMarks {
  const marks = new Map<string, THREE.Vector3>();
  let wall = -1;
  const elevation = 90 - SET.tilt;
  const own = level.walls.flatMap((w, k) => (w.room === index ? [k] : []));
  const back = backWall(
    own.map((k) => level.walls[k]),
    spin,
  );
  const taken: Taken[] = [];
  if (back >= 0) {
    wall = own[back];
    const w = level.walls[wall];
    taken.push({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2, h: WALL });
  }
  for (const pin of level.data.pins) {
    const m = pin.roomId === room ? level.marks.get(pin.id) : undefined;
    // The whole piece, foot to top, as it stands on screen.
    const h = (level.heights.get(pin.id) ?? 0) + 2;
    if (m) taken.push({ x: m.x, y: m.z, h }, { x: m.x, y: m.z, h: h / 2 }, { x: m.x, y: m.z, h: 0 });
  }
  for (const zone of level.data.zones) {
    const area = zone.roomId === room ? level.zoneAreas.get(zone.id) : undefined;
    const mid = level.marks.get(zone.id);
    if (!area || !mid) continue;
    const at = spreadPoint(area, { x: mid.x, y: mid.z }, taken, spin, elevation);
    marks.set(zone.id, new THREE.Vector3(at.x, mid.y, at.y));
    taken.push({ ...at, h: 0 });
  }
  return { marks, wall };
}

/**
 * Where each room, zone and piece of a level is on a canvas `w` by `h`.
 * Pieces stand `grow` of their height; `set` is the room open as a set and
 * its marks, while it's open.
 */
export function anchorsOf(
  level: Level,
  camera: THREE.Camera,
  w: number,
  h: number,
  grow: number,
  set: (SetMarks & { room: string | null }) | null,
): Map<string, Anchor3D> {
  const out = new Map<string, Anchor3D>();
  level.group.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const wall = set && set.wall >= 0 ? level.walls[set.wall] : undefined;
  for (const [id, local] of level.marks) {
    v.copy(set?.marks.get(id) ?? local);
    // A piece's callout starts on its top.
    const tall = level.heights.get(id);
    if (tall != null) v.y += tall * grow + 2;
    // The room's own, in a set, on the middle of its back wall's top.
    if (wall && id === set?.room) {
      const n = wall.normal;
      const inward = GAP + THICK / 2;
      v.set((wall.a.x + wall.b.x) / 2 - n.x * inward, SLAB + Math.max(0, wall.h), (wall.a.y + wall.b.y) / 2 - n.y * inward);
    }
    v.applyMatrix4(level.group.matrixWorld).project(camera);
    const x = ((v.x + 1) / 2) * w;
    const y = ((1 - v.y) / 2) * h;
    out.set(id, { id, x, y, seen: v.z < 1 && x >= 0 && x <= w && y >= 0 && y <= h });
  }
  return out;
}
