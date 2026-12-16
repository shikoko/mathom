// Furniture moved and turned by hand in rooms' scans, as the library keeps
// it: where each room's scan has its pieces (their boxes), and the way each
// piece moved by hand faces. A piece's pin says where it stands.

import { api, type PieceBox, type PiecePoses, type Point } from "../api";
import { app } from "../app.svelte";
import type { Pose } from "../house3d/pieceBox";
import type { PieceBox3D } from "../house3d/types";
import { zoneAt, type ZoneShape } from "../plan";

/** A box as the house has it, as the library keeps it. */
export const toKept = (b: PieceBox3D): PieceBox => ({
  placeId: b.pin,
  roomId: b.room,
  kind: b.splat ? "splat" : "mesh",
  x: b.x,
  z: b.z,
  width: b.w,
  depth: b.d,
  height: b.h,
  angle: b.angle,
});

/** A box as the library keeps it, as the house has it. */
export const fromKept = (b: PieceBox): PieceBox3D => ({ pin: b.placeId, room: b.roomId, splat: b.kind === "splat", x: b.x, z: b.z, angle: b.angle, w: b.width, d: b.depth, h: b.height });

/** Where a piece goes on the plan: a whole unit, and in the zone it stands in (or its room). */
function spotIn(room: string, at: Point, zones: ZoneShape[]): { parentId: string; pin: Point } {
  const pin = { x: Math.round(at.x), y: Math.round(at.y) };
  return { parentId: zoneAt(pin, zones.filter((z) => z.roomId === room))?.id ?? room, pin };
}

class Pieces {
  poses = $state.raw<PiecePoses>({ boxes: [], turns: [] });

  async load() {
    try {
      this.poses = await api.piecePoses();
    } catch (error) {
      app.fail(error);
    }
  }

  /** Each piece's turn by hand, by piece. */
  get turns(): Map<string, number> {
    return new Map(this.poses.turns.map((t) => [t.placeId, t.turn]));
  }

  /**
   * Keeps a piece where the hand put it in `room`: its pin, in the zone it
   * now stands in, the way it faces, and its box if it was found in its
   * room's scan here. False if it couldn't be kept.
   */
  async keep(piece: string, room: string, pose: Pose, box: PieceBox3D | null, zones: ZoneShape[]): Promise<boolean> {
    try {
      if (box) await api.keepPieceBoxes([toKept(box)]);
      const { parentId, pin } = spotIn(room, pose, zones);
      await api.editPlaces([{ id: piece, parentId, plan: { pin } }]);
      await api.turnPiece(piece, pose.angle);
      return true;
    } catch (error) {
      app.fail(error);
      return false;
    } finally {
      // Home reads the places and these again.
      app.changed();
    }
  }

  /** Puts a piece back where its room's scan has it. */
  async putBack(piece: string, room: string, home: Point, zones: ZoneShape[]): Promise<boolean> {
    try {
      const { parentId, pin } = spotIn(room, home, zones);
      await api.editPlaces([{ id: piece, parentId, plan: { pin } }]);
      await api.turnPiece(piece, null);
      return true;
    } catch (error) {
      app.fail(error);
      return false;
    } finally {
      // Home reads the places and these again.
      app.changed();
    }
  }
}

export const pieces = new Pieces();
