// What Home gives the 3D house to draw: each level's rooms, zones and
// furniture, the models kept of them, and where rooms' scans have their
// pieces and how pieces moved by hand face.

import { api, type PiecePoses, type Place, type PlaceModel } from "../api";
import { homeOf } from "../house3d/pieceBox";
import { METRE } from "../house3d/set";
import type { Level3D, Pin3D, RoomModel3D } from "../house3d/types";
import { layoutPins, layoutRooms, layoutZones } from "../plan";
import { fromKept } from "./pieces.svelte";

export interface Kept {
  /** Each piece's model and each room's shape, by place; each room's look, by room. */
  meshes: Record<string, PlaceModel>;
  splats: Record<string, PlaceModel>;
  /** Pieces and rooms whose models wouldn't load: they're drawn as blocks. */
  broken: Set<string>;
  poses: PiecePoses;
}

/** Every level of the house (one, unnamed, if it has none), as the 3D house draws it. */
export function houseLevels(places: Place[], levels: (string | null)[], kept: Kept): Level3D[] {
  const turns = new Map(kept.poses.turns.map((t) => [t.placeId, t.turn]));
  return (levels.length ? levels : [null]).map((id) => {
    const rooms = layoutRooms(places, id);
    const zones = layoutZones(places, rooms);
    const pins = layoutPins(places, rooms, zones).flatMap((pin): Pin3D[] => {
      const place = places.find((p) => p.id === pin.id);
      if (!place || pin.placed === false) return [];
      const model = kept.broken.has(pin.id) ? undefined : kept.meshes[pin.id];
      const withModel = model
        ? {
            size: [model.width * METRE, model.depth * METRE, model.height * METRE] as [number, number, number],
            model: { url: api.fileUrl(model.light), turn: model.turn },
          }
        : {};
      const turn = turns.get(pin.id);
      return [{ id: pin.id, roomId: pin.roomId, x: pin.x, y: pin.y, name: place.name, ...withModel, ...(turn != null ? { turn } : {}) }];
    });
    // Rooms' models (a shape and a look), where they've been lined up on the plan.
    const roomModels = rooms.flatMap((r) =>
      (kept.broken.has(r.id) ? [] : [kept.meshes[r.id], kept.splats[r.id]]).flatMap((model): RoomModel3D[] => {
        if (!model?.outline || !model.at || model.ceiling == null) return [];
        const { at, turn, ceiling, outline } = model;
        return [{ room: r.id, url: api.fileUrl(model.light), at, turn, ceiling, outline, splat: model.kind === "splat" }];
      }),
    );
    const here = new Set(rooms.map((r) => r.id));
    const pieceBoxes = kept.poses.boxes.filter((b) => here.has(b.roomId)).map(fromKept);
    const level = { id: id ?? "", rooms, zones, pins, roomModels, pieceBoxes };
    // A piece its room's scan has is the size of its box there.
    for (const pin of pins) {
      const home = homeOf(pin.id, level);
      if (home) pin.size = [home.w * METRE, home.d * METRE, home.h * METRE];
    }
    return level;
  });
}
