// The types the screens and the library share. The ones the Rust side sends
// or takes come from it: `cargo test` writes them into ./bindings
// (src-tauri/src/bindings.rs), so change them in Rust, never there.

import type {
  AiApps,
  AiChange,
  AssistantSettings,
  AssistantTest,
  AttachmentKind,
  BackupEvery,
  BackupPlace,
  BackupProgress,
  BackupSetUp,
  BackupStatus,
  BatchUndone,
  Copy,
  FoundBackup,
  DownloadProgress,
  HomeStats,
  Item,
  ItemFilter,
  ItemInput,
  ItemModel,
  ItemSummary,
  KeyStore,
  MadeModel,
  MakeFrom,
  MakeProgress,
  MakerCheck,
  MakerSettings,
  MaximiseArea,
  ModelFacts,
  ModelKind,
  NewPlace,
  OllamaStatus,
  Overview,
  PagePicture,
  Paper,
  PaperAnswer,
  PaperFound,
  PaperInput,
  PaperReadout,
  Place,
  PieceBox,
  PiecePoses,
  PlaceChanges,
  PlaceEdit,
  PlaceModel,
  PlanInput,
  Point,
  ProviderId,
  ReminderSettings,
  Renewal,
  RenewalInput,
  Scan,
  ScansStarted,
  SearchResults,
  ShopPage,
  StagedModel,
  SuggestionInput,
  UpdateInfo,
  UpdateProgress,
  VaultSettings,
  VaultStatus,
} from "./bindings";

export type * from "./bindings";

/** A file picked on this computer that isn't in the library yet. */
export interface PickedFile {
  path: string;
  name: string;
  /** Where the web view can show it from, for photos. */
  url: string;
}

/** Files dragged over the window. Points are in CSS pixels from its top left. */
export interface FileDrop {
  /** Files came over the window: their paths, or in a browser none until they're dropped. */
  over(paths: string[], at: Point): void;
  move?(at: Point): void;
  leave(): void;
  drop(paths: string[], at: Point): void;
}

/** Everything the screens need from the library. */
export interface Api {
  /** True when running in a browser with sample data instead of the app. */
  readonly preview: boolean;
  overview(): Promise<Overview>;
  /** The figures the Home widgets show. */
  homeStats(): Promise<HomeStats>;
  places(): Promise<Place[]>;
  createPlace(input: NewPlace): Promise<Place>;
  updatePlace(id: string, changes: PlaceChanges): Promise<Place>;
  /** Moves a room or a piece of furniture on the floor plan. */
  setPlan(id: string, plan: PlanInput): Promise<Place>;
  /** Changes several places at once: all of them, or if one can't be changed, none. */
  editPlaces(edits: PlaceEdit[]): Promise<void>;
  /** Names the floor a home's rooms are on, making it the home's first level. */
  nameGroundFloor(homeId: string, name: string): Promise<Place>;
  /** Colours a room on the plan; null takes the colour off. */
  setColor(id: string, color: string | null): Promise<Place>;
  deletePlace(id: string): Promise<void>;
  /** Every piece's 3D model. */
  models(): Promise<PlaceModel[]>;
  /** Asks for a model file, of one kind if it says. Null when the user cancels. */
  pickModelFile(kind?: ModelKind): Promise<string | null>;
  /** Asks for model files, as many as wanted. Empty when the user cancels. */
  pickModelFiles(): Promise<string[]>;
  /** Copies a model file in, with the files it uses, to look at before it's kept. */
  stageModel(path: string): Promise<StagedModel>;
  discardStagedModel(id: string): Promise<void>;
  /** Keeps a staged model as a piece's or a room's, with the light copy the house draws; one of its kind it had goes. */
  keepModel(staged: string, placeId: string, light: ArrayBuffer, facts: ModelFacts): Promise<PlaceModel>;
  turnModel(placeId: string, turn: number): Promise<PlaceModel>;
  /** Puts a room's model of a kind (its shape or its look) on the plan: its middle at `at`, turned `turn`. */
  placeModel(placeId: string, kind: ModelKind, at: Point, turn: number): Promise<PlaceModel>;
  removeModel(placeId: string, kind: ModelKind): Promise<void>;
  /** Where rooms' scans have their pieces, and how pieces turned by hand face. */
  piecePoses(): Promise<PiecePoses>;
  /** Keeps where rooms' scans have pieces, each in place of the box it had in the same scan. */
  keepPieceBoxes(boxes: PieceBox[]): Promise<void>;
  /** Turns a piece where it stands: the way its width runs on the plan. Null faces it as its room's scan has it. */
  turnPiece(placeId: string, turn: number | null): Promise<void>;
  /** An item's own 3D model, if it has one. */
  itemModel(itemId: string): Promise<ItemModel | null>;
  /** Keeps a staged model as an item's, with the light copy its page shows; one it had goes. */
  keepItemModel(staged: string, itemId: string, light: ArrayBuffer, facts: ModelFacts): Promise<ItemModel>;
  removeItemModel(itemId: string): Promise<void>;
  items(filter?: ItemFilter): Promise<ItemSummary[]>;
  item(id: string): Promise<Item>;
  createItem(input: ItemInput): Promise<Item>;
  updateItem(id: string, input: ItemInput): Promise<Item>;
  deleteItem(id: string): Promise<void>;
  /** Asks for photos or files. Empty when the user cancels. */
  pickFiles(kind: AttachmentKind): Promise<PickedFile[]>;
  /** Copies picked files into the library as an item's photos or files. */
  attach(itemId: string, kind: AttachmentKind, files: PickedFile[]): Promise<Item>;
  removeAttachment(id: string): Promise<Item>;
  openAttachment(id: string): Promise<void>;
  /** Opens a link field's web address in the browser. */
  openLink(url: string): Promise<void>;
  search(query: string): Promise<SearchResults>;
  /** A URL the web view can load a stored photo from. */
  fileUrl(path: string): string;

  /** Colours the window behind the page like the theme, now and from the next start. */
  setWindowLook(background: string, light: boolean): Promise<void>;
  /** Asks where to save a theme file and saves it. False when the user cancels. */
  saveThemeFile(name: string, text: string): Promise<boolean>;
  /** Asks for a theme file and reads it. Null when the user cancels. */
  openThemeFile(): Promise<string | null>;

  /** The version running, and whether this copy can update itself: not a
   *  development build, or a Linux copy that isn't an AppImage. */
  appVersion(): Promise<{ version: string; canUpdate: boolean }>;
  /** Asks GitHub for a newer version, and for betas too with `beta`. */
  checkForUpdate(beta: boolean): Promise<UpdateInfo | null>;
  /** Downloads the version found and checks its signature. */
  downloadUpdate(onProgress: (progress: UpdateProgress) => void): Promise<void>;
  /** Installs the downloaded version and starts it. Only comes back if that failed. */
  restartToUpdate(): Promise<void>;

  /** The window's own buttons, where MATHOM draws them (frame.ts). */
  minimiseWindow(): Promise<void>;
  toggleMaximised(): Promise<void>;
  closeWindow(): Promise<void>;
  /** Whether the window is maximised, now and each time it's resized. Hands back a function that stops. */
  watchMaximised(callback: (maximised: boolean) => void): () => void;
  /** Puts the system's stand-in for the maximise button over the drawn one, or takes it away with null. */
  placeMaximise(area: MaximiseArea | null): Promise<void>;
  /** The pointer over that stand-in, and clicks on it. Hands back a function that stops. */
  onMaximise(hover: (over: boolean) => void, click: () => void): () => void;

  /** What the assistant is set to. */
  assistant(): Promise<AssistantSettings>;
  /** Whether Ollama is running here, and which models it has. */
  ollamaStatus(): Promise<OllamaStatus>;
  /** Downloads a model into Ollama. Rejects with "Stopped" when stopped. */
  ollamaDownload(model: string, onProgress: (progress: DownloadProgress) => void): Promise<void>;
  ollamaStopDownload(): Promise<void>;
  /** Checks a key for free without saving it; resolves with the models it can use. */
  checkKey(provider: ProviderId, key: string): Promise<string[]>;
  /** Where a key saved now would be kept. */
  keyStore(): Promise<KeyStore>;
  /** Turns the assistant on, saving the key in the system's store when one is given. */
  turnOnAssistant(provider: ProviderId, model: string, key?: string | null): Promise<AssistantSettings>;
  setAssistant(changes: { on?: boolean; model?: string }): Promise<AssistantSettings>;
  /** Takes a provider's key out of where it's kept; the assistant turns off if it used it. */
  forgetKey(provider: ProviderId): Promise<AssistantSettings>;
  /** Checks, for free, that the assistant can reach its model. */
  testAssistant(): Promise<AssistantTest>;

  /** The 3D maker (Tripo) that makes a model of a piece from a photo. */
  maker(): Promise<MakerSettings>;
  /** Checks a Tripo key by asking for its credits (free), then keeps it in the system's store. */
  saveMakerKey(key: string): Promise<MakerCheck>;
  /** The credits left on the Tripo account (asking is free). */
  makerCredits(): Promise<number>;
  forgetMakerKey(): Promise<MakerSettings>;
  /** Reads a shop's page about a piece: its name, photos (fetched, to show) and size. */
  readShop(url: string): Promise<ShopPage>;
  /** Asks for a photo of a piece to make it in 3D. Null when the user cancels. */
  pickPiecePhoto(): Promise<string | null>;
  /** Makes a 3D model from a photo with Tripo, billed to the person's account, and stages it. */
  makeModel(from: MakeFrom, onProgress: (progress: MakeProgress) => void): Promise<MadeModel>;
  /** Fetches a shop's own 3D model of a piece (a GLB), and stages it. */
  stageShopModel(url: string, name: string): Promise<StagedModel>;

  /** Whether AI apps like Claude may read the library, and change it, and how to connect one. */
  aiApps(): Promise<AiApps>;
  setAiApps(on: boolean): Promise<AiApps>;
  /** Lets AI apps add things, move them, fix their details and add renewals, or stops them. */
  setAiChanges(on: boolean): Promise<AiApps>;
  /** Calls back when another program, like an AI app, has changed the library. Returns a function that stops it. */
  onLibraryChanged(callback: () => void): () => void;
  /** What AI apps changed in the last 30 days, newest first. */
  aiChanges(): Promise<AiChange[]>;
  /** Takes back a change an AI app made. Refused once what it changed has been changed since. */
  undoAiChange(id: string): Promise<AiChange>;
  /** Takes back what's left of a batch, newest first, and says why any couldn't be. */
  undoAiBatch(batch: string): Promise<BatchUndone>;

  /** What waits in the inbox, oldest first. */
  scans(): Promise<Scan[]>;
  /** Asks for photos to scan. Empty when the user cancels. */
  pickPhotosToScan(): Promise<string[]>;
  /** Puts photos in the inbox and starts the assistant on each. */
  scanPhotos(paths: string[]): Promise<ScansStarted>;
  /** Tries a failed scan again. */
  rescan(id: string): Promise<Scan>;
  editSuggestion(id: string, input: SuggestionInput): Promise<Scan>;
  /** Adds the ticked suggestions as items and takes the scan out of the inbox. Resolves with the new items' ids. */
  settleScan(id: string, add: string[]): Promise<string[]>;
  deleteScan(id: string): Promise<void>;
  /** Calls back whenever a scan finishes or fails. Returns a function that stops it. */
  onScansChanged(callback: () => void): () => void;
  /** Calls back as files are dragged over and dropped on the window. Returns a function that stops it. */
  onFileDrop(handlers: FileDrop): () => void;

  vaultStatus(): Promise<VaultStatus>;
  /** Sets up the vault and opens it. Resolves with the recovery key, to show once. */
  createVault(passphrase: string): Promise<string>;
  unlockVault(how: { passphrase: string } | { recoveryKey: string }): Promise<VaultStatus>;
  /** Opens the vault with Windows Hello. */
  unlockVaultWithDevice(): Promise<VaultStatus>;
  lockVault(): Promise<void>;
  /** Keeps the vault open while it's being used. */
  touchVault(): Promise<void>;
  vaultItems(filter?: ItemFilter): Promise<ItemSummary[]>;
  vaultItem(id: string): Promise<Item>;
  vaultSearch(query: string): Promise<ItemSummary[]>;
  /** Every place, counting only what's in the vault. */
  vaultPlaces(): Promise<Place[]>;
  createVaultItem(input: ItemInput): Promise<Item>;
  updateVaultItem(id: string, input: ItemInput): Promise<Item>;
  deleteVaultItem(id: string): Promise<void>;
  /** Encrypts picked files into the vault as an item's photos or files. */
  attachToVault(itemId: string, kind: AttachmentKind, files: PickedFile[]): Promise<Item>;
  removeVaultAttachment(id: string): Promise<Item>;
  /** Opens a decrypted copy, removed when the vault locks. */
  openVaultAttachment(id: string): Promise<void>;
  /** Moves an item from the library into the vault. Resolves with its id there. */
  moveIntoVault(itemId: string): Promise<string>;
  /** Moves an item back into the library. Resolves with its id there. */
  moveOutOfVault(id: string): Promise<string>;
  setVaultPassphrase(passphrase: string): Promise<void>;
  /** Makes a new recovery key; the old one stops working. */
  renewVaultRecoveryKey(): Promise<string>;
  /** Turns opening with Windows Hello on or off. */
  setVaultDevice(on: boolean): Promise<VaultStatus>;
  setVaultSettings(settings: VaultSettings): Promise<VaultStatus>;
  /** Deletes the vault and everything in it. */
  deleteVault(): Promise<void>;
  /** Calls back when the vault opens or locks, including by itself. Returns a function that stops it. */
  onVaultChanged(callback: () => void): () => void;

  /** Every paper, by title. */
  papers(): Promise<Paper[]>;
  /** Keeps a new paper with copies of its files. Nothing is kept when a file can't be copied. */
  createPaper(input: PaperInput, files: PickedFile[]): Promise<Paper>;
  updatePaper(id: string, input: PaperInput): Promise<Paper>;
  deletePaper(id: string): Promise<void>;
  addPaperFiles(id: string, files: PickedFile[]): Promise<Paper>;
  removePaperFile(id: string, fileId: string): Promise<Paper>;
  /** Keeps the words read off each page of one of its PDFs, so they can be found. */
  setPaperPages(id: string, fileId: string, pages: string[]): Promise<Paper>;
  /** Papers with every word of `query` in them, best first, with where they are on their pages. */
  findInPapers(query: string): Promise<PaperFound[]>;
  /** Makes a renewal of its end date, so it reminds before then. */
  remindPaper(id: string): Promise<Paper>;
  /** Opens one of its files with the app the system uses for it. */
  openPaperFile(id: string, fileId: string): Promise<void>;
  /** Shows one of its files in its folder, in the system's file manager. */
  showPaperFile(id: string, fileId: string): Promise<void>;
  /**
   * Has the assistant read a paper, with the scanned PDF pages the screen drew: fills in what it doesn't say yet,
   * keeps the facts and a summary, and the words on its photos. `retitle` when its name was only guessed.
   */
  readPaper(id: string, pictures: PagePicture[], retitle: boolean): Promise<PaperReadout>;
  /** Asks the assistant a question, answered from the papers' details and the pages with its words. */
  askPapers(question: string): Promise<PaperAnswer>;

  /** Every renewal, with warranties from items, soonest first. */
  renewals(): Promise<Renewal[]>;
  createRenewal(input: RenewalInput): Promise<Renewal>;
  updateRenewal(id: string, input: RenewalInput): Promise<Renewal>;
  deleteRenewal(id: string): Promise<void>;
  /** Says it was dealt with: a repeating one moves on, a one-off needs its new date. */
  renew(id: string, date: string | null): Promise<Renewal>;
  /** Puts its reminders off until a day. */
  snoozeRenewal(id: string, until: string): Promise<Renewal>;
  /** Copies files into the library with a renewal (a warranty's go on its item). */
  addRenewalFiles(id: string, files: PickedFile[]): Promise<Renewal>;
  removeRenewalFile(id: string, fileId: string): Promise<Renewal>;
  /** Opens one of a renewal's files with the app the system uses for it. */
  openRenewalFile(id: string, fileId: string): Promise<void>;
  reminderSettings(): Promise<ReminderSettings>;
  setReminderSettings(settings: ReminderSettings): Promise<ReminderSettings>;
  /** Shows a notification to check they get through. */
  testReminder(): Promise<void>;
  /** Asks where to save a calendar file of every renewal; its file name, or null when cancelled. */
  saveCalendar(): Promise<string | null>;
  /** Whether MATHOM starts when you sign in to the computer. */
  startAtSignIn(): Promise<boolean>;
  /** Starts MATHOM when you sign in, or stops it; says whether it now does. */
  setStartAtSignIn(on: boolean): Promise<boolean>;
  /** Calls back when Renewals is picked in the tray icon's menu. Returns a function that stops it. */
  onOpenRenewals(callback: () => void): () => void;

  backupStatus(): Promise<BackupStatus>;
  /** Cloud drives' folders and disks found on this computer. */
  backupPlaces(): Promise<BackupPlace[]>;
  /** Asks for a folder; its path, or null when cancelled. */
  pickFolder(title: string): Promise<string | null>;
  /** Makes the backup in a folder, locked with a passphrase. Copies start with `startBackup`. */
  setUpBackup(folder: string, passphrase: string): Promise<BackupSetUp>;
  startBackup(every: BackupEvery, models: boolean): Promise<BackupStatus>;
  setBackup(changes: { every?: BackupEvery; models?: boolean }): Promise<BackupStatus>;
  setBackupPassphrase(passphrase: string): Promise<void>;
  /** This computer backs the library up instead of the other one. */
  backUpHereInstead(): Promise<BackupStatus>;
  /** Stops backing up from this computer. The copies stay. */
  turnOffBackup(): Promise<BackupStatus>;
  forgetRestored(): Promise<void>;
  /** Makes a copy now; null when nothing had changed. */
  backUpNow(): Promise<Copy | null>;
  stopBackup(): Promise<void>;
  backupCopies(): Promise<Copy[]>;
  /** Puts the library back as a copy held it. MATHOM restarts. */
  putBackCopy(id: string): Promise<void>;
  /** The backups in a folder, as they show before they're unlocked. */
  findBackups(folder: string): Promise<FoundBackup[]>;
  openBackup(dir: string, how: { passphrase: string } | { recoveryKey: string }): Promise<Copy[]>;
  /** Brings a copy of the opened backup back on this computer. MATHOM restarts. */
  restoreBackup(id: string): Promise<void>;
  /** Calls back with the status as a backup goes on. Returns a function that stops it. */
  onBackupChanged(callback: (status: BackupStatus) => void): () => void;
  /** Calls back as a copy comes back. Returns a function that stops it. */
  onRestoring(callback: (progress: BackupProgress) => void): () => void;
}
