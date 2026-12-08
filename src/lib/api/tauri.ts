import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { Api, AttachmentKind, Item } from "./types";

const PICTURES = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff"];

/** The real library, through the Rust core. */
export const tauriApi: Api = {
  preview: false,
  overview: () => invoke("overview"),
  places: () => invoke("places"),
  createPlace: (input) => invoke("create_place", { input }),
  updatePlace: (id, changes) => invoke("update_place", { id, changes }),
  setPlan: (id, plan) => invoke("set_place_plan", { id, plan }),
  deletePlace: (id) => invoke("delete_place", { id }),
  items: (filter = {}) => invoke("items", { filter }),
  item: (id) => invoke("item", { id }),
  createItem: (input) => invoke("create_item", { input }),
  updateItem: (id, input) => invoke("update_item", { id, input }),
  deleteItem: (id) => invoke("delete_item", { id }),
  async pickAndAttach(itemId: string, kind: AttachmentKind): Promise<Item | null> {
    const picked = await open({
      multiple: true,
      directory: false,
      title: kind === "photo" ? "Add photos" : "Add files",
      filters: kind === "photo" ? [{ name: "Pictures", extensions: PICTURES }] : undefined,
    });
    const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
    if (paths.length === 0) return null;
    return invoke("add_attachments", { itemId, kind, paths });
  },
  removeAttachment: (id) => invoke("remove_attachment", { id }),
  openAttachment: (id) => invoke("open_attachment", { id }),
  search: (query) => invoke("search", { query }),
  fileUrl: (path) => convertFileSrc(path),
};
