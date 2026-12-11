// Adding a zone to a room from the plan editor.

import { api, type Place } from "../api";
import { app } from "../app.svelte";
import type { RoomShape, ZoneShape } from "../plan";
import { adoptEdits } from "../planEdits";
import { zoneSpot } from "./zoneSpot";

/** A zone being added: until it's saved and the plan has it, another would land on the same spot. */
let adding = false;

/**
 * A new zone in `room`, on a free part of its floor and named for you to
 * rename, with the furniture standing there in it. Null, saying why in a
 * toast, when there's no floor left or saving failed, or while another
 * one is still being added.
 */
export async function newZone(room: Place, shape: RoomShape, zones: ZoneShape[], places: Place[]): Promise<Place | null> {
  if (adding) return null;
  const taken = zones.filter((z) => z.roomId === room.id);
  const rect = zoneSpot(shape, taken);
  if (!rect) {
    app.fail(`${room.name} has no floor left for another zone. Make its zones smaller first.`);
    return null;
  }
  adding = true;
  try {
    const zone = await api.createPlace({ parentId: room.id, kind: "zone", name: `Zone ${taken.length + 1}` });
    await api.editPlaces([{ id: zone.id, plan: { rect } }, ...adoptEdits(places, { id: zone.id, roomId: room.id, rect })]);
    return zone;
  } catch (error) {
    app.fail(error);
    return null;
  } finally {
    adding = false;
  }
}
