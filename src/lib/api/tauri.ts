import { Channel, convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import type { Api, AttachmentKind, DownloadProgress, PickedFile } from "./types";

const PICTURES = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff"];
/** What the assistant can scan: what the core can turn upright and shrink. */
const SCANNABLE = ["jpg", "jpeg", "png", "webp"];

/** Starts listening and hands back a function that stops, even before listening has begun. */
function stopper(started: Promise<() => void>): () => void {
  let stopped = false;
  let stop: (() => void) | null = null;
  started.then((fn) => (stopped ? fn() : (stop = fn)));
  return () => {
    stopped = true;
    stop?.();
  };
}

/** The real library, through the Rust core. */
export const tauriApi: Api = {
  preview: false,
  overview: () => invoke("overview"),
  homeStats: () => invoke("home_stats"),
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
  loadSample: () => invoke("load_sample"),
  clearSample: () => invoke("clear_sample"),
  fileUrl: (path) => convertFileSrc(path),
  setWindowLook: (background, light) => invoke("set_window_look", { background, light }),
  saveThemeFile: (name, text) => invoke("save_theme_file", { name, text }),
  openThemeFile: () => invoke("open_theme_file"),

  assistant: () => invoke("assistant"),
  ollamaStatus: () => invoke("ollama_status"),
  ollamaDownload(model, onProgress) {
    const progress = new Channel<DownloadProgress>();
    progress.onmessage = onProgress;
    return invoke("ollama_download", { model, progress });
  },
  ollamaStopDownload: () => invoke("ollama_stop_download"),
  checkKey: (provider, key) => invoke("check_key", { provider, key }),
  turnOnAssistant: (provider, model, key = null) => invoke("turn_on_assistant", { provider, model, key }),
  setAssistant: (changes) => invoke("set_assistant", { changes }),
  forgetKey: (provider) => invoke("forget_key", { provider }),
  testAssistant: () => invoke("test_assistant"),

  scans: () => invoke("scans"),
  async pickPhotosToScan() {
    const picked = await open({
      multiple: true,
      directory: false,
      title: "Scan photos",
      filters: [{ name: "Photos", extensions: SCANNABLE }],
    });
    return picked === null ? [] : Array.isArray(picked) ? picked : [picked];
  },
  scanPhotos: (paths) => invoke("scan_photos", { paths }),
  rescan: (id) => invoke("rescan", { id }),
  editSuggestion: (id, input) => invoke("edit_suggestion", { id, input }),
  settleScan: (id, add) => invoke("settle_scan", { id, add }),
  deleteScan: (id) => invoke("delete_scan", { id }),
  onScansChanged: (callback) => stopper(listen("scans-changed", () => callback())),
  onFileDrop: (handlers) =>
    stopper(
      getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (payload.type === "enter") handlers.over(payload.paths.length);
        else if (payload.type === "drop") handlers.drop(payload.paths);
        else if (payload.type === "leave") handlers.leave();
      }),
    ),
};
