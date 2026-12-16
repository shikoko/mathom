// Rooms made from their scans, several at a time (room scans dropped on an
// empty Home, or off the rooms), and the pieces a room's scan found put in
// it. Each scan makes its room on the level; those that aren't rooms are said.

import { api, errorMessage, type ModelKind, type PieceBox, type PlaceModel, type Point, type StagedModel } from "../api";
import { app } from "../app.svelte";
import { clampInside } from "../shape";
import { fileNameOf, isModelFile } from "./files";
import type { Found, ModelHouse } from "./panel";
import { cornersOnPlan, foundOnPlan, looksLikeRoom, roomNameFromFile, type Fit } from "./room";

/**
 * The pieces a room's model found and that were kept: new ones made, the
 * room's own moved to where they stand, and where the model has each kept,
 * so they can be moved in it.
 */
export async function placeFound(found: Found[], room: string, fit: Fit | { x: number; y: number; turn: number }, corners: Point[], house: ModelHouse, kind: ModelKind = "mesh") {
  const boxes: PieceBox[] = [];
  for (const f of found) {
    if (!f.take) continue;
    const spot = clampInside(corners, foundOnPlan(f.piece, fit), 8);
    const pin = { x: Math.round(spot.x), y: Math.round(spot.y) };
    const parentId = house.zoneAt(room, pin) ?? room;
    let id = f.pin;
    if (id) {
      // Where the new scan has it, as it has it: not where it was moved by hand before.
      await api.editPlaces([{ id, parentId, plan: { pin } }]);
      await api.turnPiece(id, null);
    } else {
      id = (await api.createPlace({ parentId, kind: "furniture", name: f.piece.name })).id;
      await api.setPlan(id, { pin });
    }
    const { x, z, width, depth, height, angle } = f.piece;
    boxes.push({ placeId: id, roomId: room, kind, x, z, width, depth, height, angle });
  }
  if (boxes.length) await api.keepPieceBoxes(boxes);
}

/** Progress, as Home shows it: how many are done, of how many, and the one being read. */
type Making = { done: number; of: number; file: string } | null;

/** Makes a room for each scan on the level, with the pieces it found; `kept` hears each room's model. */
export async function roomsFromScans(paths: string[], level: string, house: ModelHouse, making: (m: Making) => void, kept: (m: PlaceModel) => void) {
  const files = paths.filter(isModelFile);
  const failed: string[] = [];
  let made = 0;
  const progress = { done: 0, of: files.length, file: "" };
  making({ ...progress });
  const reader = await import("./reading");
  for (const path of files) {
    progress.file = fileNameOf(path);
    making({ ...progress });
    let staged: StagedModel | null = null;
    try {
      staged = await api.stageModel(path);
      const read = await reader.readStaged(staged);
      // A splat is always a room's; a mesh has to be big enough for one.
      const small = read.kind === "mesh" && !looksLikeRoom(reader.sizeOfRead(read, read.upright));
      if (small) throw new Error("It's too small for a room. Drop a piece's scan on its room.");
      const light = await reader.lightOf(read, read.upright, true);
      const outline = light.facts.outline!;
      const fit = { x: 0, y: 0, turn: 0 };
      const room = await house.addRoom(roomNameFromFile(staged.fileName), level, cornersOnPlan(outline, fit));
      Object.assign(fit, room.at);
      await api.keepModel(staged.id, room.id, light.light, light.facts);
      staged = null;
      kept(await api.placeModel(room.id, read.kind, room.at, 0));
      const found = light.pieces.map((piece) => ({ piece, pin: null, take: true }));
      await placeFound(found, room.id, fit, cornersOnPlan(outline, fit), house, read.kind);
      made++;
    } catch (error) {
      if (staged) void api.discardStagedModel(staged.id).catch(() => {});
      failed.push(`${fileNameOf(path)}: ${errorMessage(error)}`);
    }
    progress.done++;
    making({ ...progress });
  }
  making(null);
  if (made) app.changed();
  if (made) app.toast(made === 1 ? "Added a room from its scan." : `Added ${made} rooms from their scans.`);
  if (failed.length) app.fail(`Couldn't make ${failed.length === 1 ? "a room" : `${failed.length} rooms`} from ${failed.length === 1 ? "its scan" : "their scans"}. ${failed.join(" ")}`);
}
