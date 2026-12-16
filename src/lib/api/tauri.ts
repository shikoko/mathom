import { getVersion } from "@tauri-apps/api/app";
import { Channel, convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { MODEL_TYPES, typesOf } from "../models/files";
import type { Api, AttachmentKind, BackupProgress, BackupStatus, DownloadProgress, MakeProgress, PickedFile, UpdateProgress } from "./types";

const PICTURES = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff"];
/** What the assistant can scan: what the core can turn upright and shrink. */
const SCANNABLE = ["jpg", "jpeg", "png", "webp"];

/** What a photo's path starts with when it's in the vault (VAULT_PATH in the core). */
const VAULT_PATH = "vault:";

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
  editPlaces: (edits) => invoke("edit_places", { edits }),
  nameGroundFloor: (homeId, name) => invoke("name_ground_floor", { homeId, name }),
  setColor: (id, color) => invoke("set_place_color", { id, color }),
  deletePlace: (id) => invoke("delete_place", { id }),
  models: () => invoke("models"),
  async pickModelFile(kind) {
    const picked = await open({
      multiple: false,
      directory: false,
      title: kind === "splat" ? "Choose a splat scan" : "Choose a 3D scan",
      filters: [{ name: kind === "splat" ? "Splat scans" : "3D scans", extensions: [...typesOf(kind)] }],
    });
    return typeof picked === "string" ? picked : null;
  },
  async pickModelFiles() {
    const picked = await open({
      multiple: true,
      directory: false,
      title: "Choose room scans",
      filters: [{ name: "3D scans", extensions: [...MODEL_TYPES] }],
    });
    return Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
  },
  stageModel: (path) => invoke("stage_model", { path }),
  discardStagedModel: (id) => invoke("discard_staged_model", { id }),
  // The light copy goes as the request's body rather than as JSON.
  keepModel: (staged, placeId, light, facts) =>
    invoke("keep_model", light, { headers: { "x-staged": staged, "x-place": placeId, "x-facts": JSON.stringify(facts) } }),
  turnModel: (placeId, turn) => invoke("turn_model", { placeId, turn }),
  placeModel: (placeId, kind, at, turn) => invoke("place_model", { placeId, kind, at, turn }),
  removeModel: (placeId, kind) => invoke("remove_model", { placeId, kind }),
  piecePoses: () => invoke("piece_poses"),
  keepPieceBoxes: (boxes) => invoke("keep_piece_boxes", { boxes }),
  turnPiece: (placeId, turn) => invoke("turn_piece", { placeId, turn }),
  itemModel: (itemId) => invoke("item_model", { itemId }),
  keepItemModel: (staged, itemId, light, facts) =>
    invoke("keep_item_model", light, { headers: { "x-staged": staged, "x-item": itemId, "x-facts": JSON.stringify(facts) } }),
  removeItemModel: (itemId) => invoke("remove_item_model", { itemId }),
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
  // Photos in the vault are served decrypted, by id, while it's open.
  fileUrl: (path) => (path.startsWith(VAULT_PATH) ? convertFileSrc(path.slice(VAULT_PATH.length), "vault") : convertFileSrc(path)),
  setWindowLook: (background, light) => invoke("set_window_look", { background, light }),
  saveThemeFile: (name, text) => invoke("save_theme_file", { name, text }),
  openThemeFile: () => invoke("open_theme_file"),

  async appVersion() {
    const [version, canUpdate] = await Promise.all([getVersion(), invoke<boolean>("can_update_app")]);
    return { version, canUpdate };
  },
  checkForUpdate: (beta) => invoke("check_for_update", { beta }),
  async downloadUpdate(onProgress) {
    // Without progress it still downloads.
    const listening = listen<UpdateProgress>("update-progress", ({ payload }) => onProgress(payload));
    const stop = stopper(listening.catch(() => () => {}));
    try {
      await invoke("download_update");
    } finally {
      stop();
    }
  },
  restartToUpdate: () => invoke("restart_to_update"),

  minimiseWindow: () => getCurrentWindow().minimize(),
  toggleMaximised: () => getCurrentWindow().toggleMaximize(),
  closeWindow: () => getCurrentWindow().close(),
  watchMaximised(callback) {
    const win = getCurrentWindow();
    const sync = () => void win.isMaximized().then(callback);
    sync();
    return stopper(win.onResized(sync));
  },
  placeMaximise: (area) => invoke("place_maximise", { area }),
  onMaximise(hover, click) {
    const stops = [
      stopper(listen<boolean>("maximise-hover", ({ payload }) => hover(payload))),
      stopper(listen("maximise-click", () => click())),
    ];
    return () => stops.forEach((stop) => stop());
  },

  assistant: () => invoke("assistant"),
  ollamaStatus: () => invoke("ollama_status"),
  ollamaDownload(model, onProgress) {
    const progress = new Channel<DownloadProgress>();
    progress.onmessage = onProgress;
    return invoke("ollama_download", { model, progress });
  },
  ollamaStopDownload: () => invoke("ollama_stop_download"),
  maker: () => invoke("maker"),
  saveMakerKey: (key) => invoke("save_maker_key", { key }),
  makerCredits: () => invoke("maker_credits"),
  forgetMakerKey: () => invoke("forget_maker_key"),
  readShop: (url) => invoke("read_shop", { url }),
  async pickPiecePhoto() {
    const picked = await open({ multiple: false, directory: false, title: "A photo of it", filters: [{ name: "Photos", extensions: ["jpg", "jpeg", "png"] }] });
    return typeof picked === "string" ? picked : null;
  },
  makeModel(from, onProgress) {
    const progress = new Channel<MakeProgress>();
    progress.onmessage = onProgress;
    return invoke("make_model", { from, progress });
  },
  stageShopModel: (url, name) => invoke("stage_shop_model", { url, name }),
  checkKey: (provider, key) => invoke("check_key", { provider, key }),
  keyStore: () => invoke("key_store"),
  turnOnAssistant: (provider, model, key = null) => invoke("turn_on_assistant", { provider, model, key }),
  setAssistant: (changes) => invoke("set_assistant", { changes }),
  forgetKey: (provider) => invoke("forget_key", { provider }),
  testAssistant: () => invoke("test_assistant"),

  aiApps: () => invoke("ai_apps"),
  setAiApps: (on) => invoke("set_ai_apps", { on }),
  setAiChanges: (on) => invoke("set_ai_changes", { on }),
  onLibraryChanged: (callback) => stopper(listen("library-changed", () => callback())),
  aiChanges: () => invoke("ai_changes"),
  undoAiChange: (id) => invoke("undo_ai_change", { id }),
  undoAiBatch: (batch) => invoke("undo_ai_batch", { batch }),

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
        // Positions come in the screen's own pixels.
        const at = (p: { x: number; y: number }) => ({ x: p.x / devicePixelRatio, y: p.y / devicePixelRatio });
        if (payload.type === "enter") handlers.over(payload.paths, at(payload.position));
        else if (payload.type === "over") handlers.move?.(at(payload.position));
        else if (payload.type === "drop") handlers.drop(payload.paths, at(payload.position));
        else if (payload.type === "leave") handlers.leave();
      }),
    ),

  vaultStatus: () => invoke("vault_status"),
  createVault: (passphrase) => invoke("create_vault", { passphrase }),
  unlockVault: (how) =>
    invoke("unlock_vault", "passphrase" in how ? { passphrase: how.passphrase } : { recoveryKey: how.recoveryKey }),
  unlockVaultWithDevice: () => invoke("unlock_vault_with_device"),
  lockVault: () => invoke("lock_vault"),
  touchVault: () => invoke("touch_vault"),
  vaultItems: (filter = {}) => invoke("vault_items", { filter }),
  vaultItem: (id) => invoke("vault_item", { id }),
  vaultSearch: (query) => invoke("vault_search", { query }),
  vaultPlaces: () => invoke("vault_places"),
  createVaultItem: (input) => invoke("create_vault_item", { input }),
  updateVaultItem: (id, input) => invoke("update_vault_item", { id, input }),
  deleteVaultItem: (id) => invoke("delete_vault_item", { id }),
  attachToVault: (itemId, kind, files) =>
    invoke("add_vault_attachments", { itemId, kind, paths: files.map((f) => f.path) }),
  removeVaultAttachment: (id) => invoke("remove_vault_attachment", { id }),
  openVaultAttachment: (id) => invoke("open_vault_attachment", { id }),
  moveIntoVault: (itemId) => invoke("move_into_vault", { id: itemId }),
  moveOutOfVault: (id) => invoke("move_out_of_vault", { id }),
  setVaultPassphrase: (passphrase) => invoke("set_vault_passphrase", { passphrase }),
  renewVaultRecoveryKey: () => invoke("renew_vault_recovery_key"),
  setVaultDevice: (on) => invoke("set_vault_device", { on }),
  setVaultSettings: (settings) => invoke("set_vault_settings", { settings }),
  deleteVault: () => invoke("delete_vault"),
  onVaultChanged: (callback) => stopper(listen("vault-changed", () => callback())),

  papers: () => invoke("papers"),
  createPaper: (input, files) => invoke("create_paper", { input, paths: files.map((f) => f.path) }),
  updatePaper: (id, input) => invoke("update_paper", { id, input }),
  deletePaper: (id) => invoke("delete_paper", { id }),
  addPaperFiles: (id, files) => invoke("add_paper_files", { id, paths: files.map((f) => f.path) }),
  removePaperFile: (id, fileId) => invoke("remove_paper_file", { id, fileId }),
  setPaperPages: (id, fileId, pages) => invoke("set_paper_pages", { id, fileId, pages }),
  findInPapers: (query) => invoke("find_in_papers", { query }),
  remindPaper: (id) => invoke("remind_paper", { id }),
  openPaperFile: (id, fileId) => invoke("open_paper_file", { id, fileId }),
  showPaperFile: (id, fileId) => invoke("show_paper_file", { id, fileId }),
  readPaper: (id, pictures, retitle) => invoke("read_paper", { id, pictures, retitle }),
  askPapers: (question) => invoke("ask_papers", { question }),

  renewals: () => invoke("renewals"),
  createRenewal: (input) => invoke("create_renewal", { input }),
  updateRenewal: (id, input) => invoke("update_renewal", { id, input }),
  deleteRenewal: (id) => invoke("delete_renewal", { id }),
  renew: (id, date) => invoke("renew", { id, date }),
  snoozeRenewal: (id, until) => invoke("snooze_renewal", { id, until }),
  addRenewalFiles: (id, files) => invoke("add_renewal_files", { id, paths: files.map((f) => f.path) }),
  removeRenewalFile: (id, fileId) => invoke("remove_renewal_file", { id, fileId }),
  openRenewalFile: (id, fileId) => invoke("open_renewal_file", { id, fileId }),
  reminderSettings: () => invoke("reminder_settings"),
  setReminderSettings: (settings) => invoke("set_reminder_settings", { settings }),
  testReminder: () => invoke("test_reminder"),
  saveCalendar: () => invoke("save_calendar"),
  startAtSignIn: () => invoke("start_at_sign_in"),
  setStartAtSignIn: (on) => invoke("set_start_at_sign_in", { on }),
  onOpenRenewals: (callback) => stopper(listen("open-renewals", () => callback())),

  backupStatus: () => invoke("backup_status"),
  backupPlaces: () => invoke("backup_places"),
  async pickFolder(title) {
    const picked = await open({ directory: true, multiple: false, title });
    return typeof picked === "string" ? picked : null;
  },
  setUpBackup: (folder, passphrase) => invoke("set_up_backup", { folder, passphrase }),
  startBackup: (every, models) => invoke("start_backup", { every, models }),
  setBackup: (changes) => invoke("set_backup", changes),
  setBackupPassphrase: (passphrase) => invoke("set_backup_passphrase", { passphrase }),
  backUpHereInstead: () => invoke("back_up_here_instead"),
  turnOffBackup: () => invoke("turn_off_backup"),
  forgetRestored: () => invoke("forget_restored"),
  backUpNow: () => invoke("back_up_now"),
  stopBackup: () => invoke("stop_backup"),
  backupCopies: () => invoke("backup_copies"),
  putBackCopy: (id) => invoke("put_back_copy", { id }),
  findBackups: (folder) => invoke("find_backups", { folder }),
  openBackup: (dir, how) =>
    invoke("open_backup", "passphrase" in how ? { dir, passphrase: how.passphrase } : { dir, recoveryKey: how.recoveryKey }),
  restoreBackup: (id) => invoke("restore_backup", { id }),
  onBackupChanged: (callback) => stopper(listen<BackupStatus>("backup-changed", (e) => callback(e.payload))),
  onRestoring: (callback) => stopper(listen<BackupProgress>("backup-restoring", (e) => callback(e.payload))),
};
