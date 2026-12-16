// 3D models in the browser preview: files dropped or picked, by name, and
// the ones kept, by piece or room and kind, or by item. Light copies are kept
// as blob URLs.

import { isModelFile, typesOf } from "../../models/files";
import type { Api, ItemModel, ModelKind, PieceBox, PlaceModel } from "../types";
import type { Library } from "./library";
import { makerIn } from "./maker";

type ModelCalls = Pick<
  Api,
  | "models"
  | "pickModelFile"
  | "pickModelFiles"
  | "stageModel"
  | "discardStagedModel"
  | "keepModel"
  | "placeModel"
  | "turnModel"
  | "removeModel"
  | "piecePoses"
  | "keepPieceBoxes"
  | "turnPiece"
  | "itemModel"
  | "keepItemModel"
  | "removeItemModel"
>;

const tau = Math.PI * 2;
const round = (turn: number) => ((turn % tau) + tau) % tau;

function pick(multiple: boolean, kind?: ModelKind): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = typesOf(kind).map((t) => `.${t}`).join(",");
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

export function modelsIn(lib: Library) {
  /** Files dropped or picked, by name; staged ones, by id. */
  const modelFiles = new Map<string, File>();
  const stagedFiles = new Map<string, File>();
  /** By place and kind: a room has a shape (mesh) and a look (splat). */
  const models = new Map<string, PlaceModel>();
  const key = (placeId: string, kind: ModelKind) => `${placeId} ${kind}`;
  const itemModels = new Map<string, ItemModel>();
  /** Where rooms' scans have pieces, by piece and kind; pieces turned by hand. */
  const boxes = new Map<string, PieceBox>();
  const turns = new Map<string, number>();
  /** A room's scan of a kind kept anew, or taken away, takes the boxes in the old one with it. */
  const dropBoxes = (room: string, kind: ModelKind) => {
    for (const [k, b] of boxes) if (b.roomId === room && b.kind === kind) boxes.delete(k);
  };
  const lightUrl = (light: ArrayBuffer, splat: boolean) =>
    URL.createObjectURL(new Blob([light], { type: splat ? "application/octet-stream" : "model/gltf-binary" }));

  const previewModels: ModelCalls = {
    async models() {
      return [...models.values()];
    },

    async pickModelFile(kind) {
      const [file] = await pick(false, kind);
      if (file) modelFiles.set(file.name, file);
      return file?.name ?? null;
    },

    async pickModelFiles() {
      const files = await pick(true);
      for (const file of files) modelFiles.set(file.name, file);
      return files.map((f) => f.name);
    },

    async stageModel(path) {
      const file = modelFiles.get(path);
      if (!file) throw `Couldn't find ${path}.`;
      if (!isModelFile(file.name)) throw `${file.name} isn't a 3D scan. Export the scan as GLB, glTF, OBJ, USDZ, or a splat as SPZ or PLY.`;
      const id = crypto.randomUUID();
      stagedFiles.set(id, file);
      return { id, fileName: file.name, path: URL.createObjectURL(file), size: file.size };
    },

    async discardStagedModel() {},

    async keepModel(staged, placeId, light, facts) {
      const row = lib.row(placeId);
      if (row.kind !== "furniture" && row.kind !== "room") throw "Scans go on furniture and rooms.";
      const room = row.kind === "room";
      const kind = facts.kind ?? "mesh";
      if (kind === "splat" && !room) throw "A splat scan goes on a room, or on an item's own page.";
      const file = stagedFiles.get(staged);
      const old = models.get(key(placeId, kind));
      if (old) URL.revokeObjectURL(old.light);
      const model: PlaceModel = {
        placeId,
        fileName: file?.name ?? "scan.glb",
        original: "",
        light: lightUrl(light, kind === "splat"),
        size: file?.size ?? light.byteLength,
        lightSize: light.byteLength,
        ...facts,
        kind,
        outline: room ? (facts.outline ?? null) : null,
        ceiling: room ? (facts.ceiling ?? null) : null,
        at: null,
        turn: 0,
        updatedAt: new Date().toISOString(),
      };
      models.set(key(placeId, kind), model);
      dropBoxes(placeId, kind);
      return model;
    },

    async placeModel(placeId, kind, at, turn) {
      const model = models.get(key(placeId, kind));
      if (!model) throw "That scan doesn't exist any more.";
      if (lib.row(placeId).kind !== "room") throw "Only a room's scan goes on the plan.";
      if (![at.x, at.y, turn].every(Number.isFinite)) throw "That isn't a place on the plan.";
      const placed = { ...model, at: { x: at.x, y: at.y }, turn: round(turn), updatedAt: new Date().toISOString() };
      models.set(key(placeId, kind), placed);
      return placed;
    },

    async turnModel(placeId, turn) {
      const model = models.get(key(placeId, "mesh"));
      if (!model) throw "That scan doesn't exist any more.";
      const turned = { ...model, turn: round(turn), updatedAt: new Date().toISOString() };
      models.set(key(placeId, "mesh"), turned);
      return turned;
    },

    async removeModel(placeId, kind) {
      models.delete(key(placeId, kind));
      dropBoxes(placeId, kind);
    },

    async piecePoses() {
      return { boxes: [...boxes.values()], turns: [...turns].map(([placeId, turn]) => ({ placeId, turn })) };
    },

    async keepPieceBoxes(list) {
      for (const b of list) {
        if (lib.row(b.placeId).kind !== "furniture" || lib.row(b.roomId).kind !== "room") throw "Only furniture stands in a room's scan.";
        if (!models.has(key(b.roomId, b.kind))) throw "That scan doesn't exist any more.";
        if (![b.width, b.depth, b.height].every((v) => v > 0 && v < 100)) throw "That piece's size doesn't look right.";
      }
      for (const b of list) boxes.set(key(b.placeId, b.kind), { ...b, angle: round(b.angle) });
    },

    async turnPiece(placeId, turn) {
      if (lib.row(placeId).kind !== "furniture") throw "Only furniture turns where it stands.";
      if (turn == null) turns.delete(placeId);
      else turns.set(placeId, round(turn));
    },

    async itemModel(itemId) {
      return itemModels.get(itemId) ?? null;
    },

    async keepItemModel(staged, itemId, light, facts) {
      if (!lib.items.some((i) => i.id === itemId)) throw "That item doesn't exist any more.";
      const kind = facts.kind ?? "mesh";
      const file = stagedFiles.get(staged);
      const old = itemModels.get(itemId);
      if (old) URL.revokeObjectURL(old.light);
      const model: ItemModel = {
        itemId,
        kind,
        fileName: file?.name ?? "scan.glb",
        original: "",
        light: lightUrl(light, kind === "splat"),
        size: file?.size ?? light.byteLength,
        lightSize: light.byteLength,
        triangles: facts.triangles,
        lightTriangles: facts.lightTriangles,
        width: facts.width,
        depth: facts.depth,
        height: facts.height,
        updatedAt: new Date().toISOString(),
      };
      itemModels.set(itemId, model);
      return model;
    },

    async removeItemModel(itemId) {
      itemModels.delete(itemId);
    },
  };

  /** Places that were deleted lose their models. */
  const forgetModels = (places: Iterable<string>) => {
    for (const place of places) {
      for (const kind of ["mesh", "splat"] as const) {
        models.delete(key(place, kind));
        boxes.delete(key(place, kind));
        dropBoxes(place, kind);
      }
      turns.delete(place);
    }
  };

  // The 3D maker's models come in as files, like ones dropped.
  const maker = makerIn(async (file) => {
    modelFiles.set(file.name, file);
    return previewModels.stageModel(file.name);
  });
  return { previewModels: { ...previewModels, ...maker }, modelFiles, forgetModels };
}
