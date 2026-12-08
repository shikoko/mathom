import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { Api, AttachmentKind, PickedFile } from "./types";

const PICTURES = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff"];

/** The real library, through the Rust core. */
export const tauriApi: Api = {
  preview: false,
  overview: () => invoke("overview"),
  places: () => invoke("places"),
  createPlace: (input) => invoke("create_place", { input }),
  updatePlace: (id, changes) => invoke("update_place", { id, changes }),
  setPlan: (id, plan) => invoke("set_place_plan", { id, plan }),
  setColor: (id, color) => invoke("set_place_color", { id, color }),
  deletePlace: (id) => invoke("delete_place", { id }),
  items: (filter = {}) => invoke("items", { filter }),
  item: (id) => invoke("item", { id }),
  createItem: (input) => invoke("create_item", { input }),
  updateItem: (id, input) => invoke("update_item", { id, input }),
  deleteItem: (id) => invoke("delete_item", { id }),
  async pickFiles(kind: AttachmentKind): Promise<PickedFile[]> {
    // The dialog lets the web view read what was picked, so photos can be
    // shown before they're copied into the library.
    const picked = await open({
      multiple: true,
      directory: false,
      title: kind === "photo" ? "Add photos" : "Add files",
      filters: kind === "photo" ? [{ name: "Pictures", extensions: PICTURES }] : undefined,
    });
    const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
    return paths.map((path) => ({ path, name: path.split(/[\\/]/).pop() ?? path, url: convertFileSrc(path) }));
  },
  attach: (itemId, kind, files) => invoke("add_attachments", { itemId, kind, paths: files.map((f) => f.path) }),
  removeAttachment: (id) => invoke("remove_attachment", { id }),
  openAttachment: (id) => invoke("open_attachment", { id }),
  openLink: (url) => invoke("open_link", { url }),
  search: (query) => invoke("search", { query }),
  fileUrl: (path) => convertFileSrc(path),
};
