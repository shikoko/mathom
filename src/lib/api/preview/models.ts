// 3D models in the browser preview: files dropped or picked, by name, and
// the ones kept, by piece, room or item. Light copies are kept as blob URLs.

import { isModelFile, MODEL_TYPES } from "../../models/files";
import type { Api, ItemModel, PlaceModel } from "../types";
import type { Library } from "./library";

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
  | "itemModel"
  | "keepItemModel"
  | "removeItemModel"
>;

const tau = Math.PI * 2;
const round = (turn: number) => ((turn % tau) + tau) % tau;

function pick(multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = MODEL_TYPES.map((t) => `.${t}`).join(",");
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

export function modelsIn(lib: Library) {
  /** Files dropped or picked, by name; staged ones, by id. */
  const modelFiles = new Map<string, File>();
  const stagedFiles = new Map<string, File>();
  const models = new Map<string, PlaceModel>();
  const itemModels = new Map<string, ItemModel>();
  const lightUrl = (light: ArrayBuffer, splat: boolean) =>
    URL.createObjectURL(new Blob([light], { type: splat ? "application/octet-stream" : "model/gltf-binary" }));

  const previewModels: ModelCalls = {
    async models() {
      return [...models.values()];
    },

    async pickModelFile() {
      const [file] = await pick(false);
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
      const old = models.get(placeId);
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
      models.set(placeId, model);
      return model;
    },

    async placeModel(placeId, at, turn) {
      const model = models.get(placeId);
      if (!model) throw "That scan doesn't exist any more.";
      if (lib.row(placeId).kind !== "room") throw "Only a room's scan goes on the plan.";
      if (![at.x, at.y, turn].every(Number.isFinite)) throw "That isn't a place on the plan.";
      const placed = { ...model, at: { x: at.x, y: at.y }, turn: round(turn), updatedAt: new Date().toISOString() };
      models.set(placeId, placed);
      return placed;
    },

    async turnModel(placeId, turn) {
      const model = models.get(placeId);
      if (!model) throw "That scan doesn't exist any more.";
      const turned = { ...model, turn: round(turn), updatedAt: new Date().toISOString() };
      models.set(placeId, turned);
      return turned;
    },

    async removeModel(placeId) {
      models.delete(placeId);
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
    for (const place of places) models.delete(place);
  };

  return { previewModels, modelFiles, forgetModels };
}
