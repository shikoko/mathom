// Mirrors of the Rust types in crates/core/src/model.rs.

/** A zone is a part of a room, like the kitchen of an open-plan room. */
export type PlaceKind = "home" | "level" | "room" | "zone" | "furniture" | "container";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Crumb {
  id: string;
  name: string;
  kind: PlaceKind;
}

export interface Place {
  id: string;
  parentId: string | null;
  kind: PlaceKind;
  name: string;
  position: number;
  /** Rooms and zones: where they sit on the floor plan; for one that isn't a rectangle, the box around it. */
  rect: Rect | null;
  /** Rooms and zones that aren't rectangles: their corners, in order around. */
  outline: Point[] | null;
  /** Furniture: where it stands on the floor plan. */
  pin: Point | null;
  /** Rooms: a swatch name like "teal", or a custom "#rrggbb". Null is the theme's own colour. */
  color: string | null;
  /** The room this place is in, or its own id for a room. */
  roomId: string | null;
  /** The zone this place is in, or its own id for a zone. */
  zoneId: string | null;
  /** The level this place is on, or its own id for a level. */
  levelId: string | null;
  /** From the home down to the parent. */
  ancestors: Crumb[];
  /** Items stored directly here. */
  itemCount: number;
  /** Items stored here or anywhere inside. */
  totalCount: number;
}

export interface NewPlace {
  parentId: string | null;
  kind: PlaceKind;
  name: string;
  /**
   * Order among its siblings; the ones from there on move up by one. For
   * levels it is height: higher positions are further up. Defaults to last.
   */
  position?: number;
}

/** Where a place sits on the floor plan. */
export interface PlanInput {
  /** Rooms. */
  rect?: Rect;
  /** Rooms that aren't rectangles: their corners. The rectangle becomes the box around them. */
  outline?: Point[] | null;
  /** Furniture. */
  pin?: Point;
}

export interface PlaceChanges {
  name?: string;
  parentId?: string;
}

export interface ItemSummary {
  id: string;
  name: string;
  placeId: string | null;
  roomId: string | null;
  /** The zone of its room the item is in, if any. */
  zoneId: string | null;
  levelId: string | null;
  /** From the home down to the item's place. */
  placePath: Crumb[];
  priceCents: number | null;
  currency: string | null;
  purchasedOn: string | null;
  warrantyUntil: string | null;
  tags: string[];
  /** Absolute path of the first photo. */
  cover: string | null;
  createdAt: string;
}

export type AttachmentKind = "photo" | "file";

export interface Attachment {
  id: string;
  itemId: string;
  kind: AttachmentKind;
  label: string | null;
  fileName: string;
  /** Absolute path on this computer. */
  path: string;
  mime: string | null;
  size: number;
  createdAt: string;
}

export type FieldKind = "text" | "number" | "date" | "link";

/** A field added to an item by hand, like "Model: XPS 13". */
export interface ItemField {
  label: string;
  kind: FieldKind;
  value: string;
}

export interface Item extends ItemSummary {
  purchasedFrom: string | null;
  serial: string | null;
  notes: string | null;
  updatedAt: string;
  /** Fields added by hand, in their order. */
  fields: ItemField[];
  photos: Attachment[];
  files: Attachment[];
}

/** A file picked on this computer that isn't in the library yet. */
export interface PickedFile {
  path: string;
  name: string;
  /** Where the web view can show it from, for photos. */
  url: string;
}

export interface ItemInput {
  name: string;
  placeId: string | null;
  priceCents: number | null;
  currency: string | null;
  purchasedOn: string | null;
  purchasedFrom: string | null;
  serial: string | null;
  warrantyUntil: string | null;
  notes: string | null;
  tags: string[];
  /** Fields added by hand. Ones left empty are dropped. */
  fields: ItemField[];
}

export interface ItemFilter {
  /** Only items in this place or anywhere inside it. */
  placeId?: string | null;
}

export interface Overview {
  itemCount: number;
  roomCount: number;
  totalValueCents: number;
  currency: string;
  /** Warranties ending within 90 days, soonest first. */
  endingSoon: ItemSummary[];
  recent: ItemSummary[];
}

export interface SearchResults {
  query: string;
  items: ItemSummary[];
  places: Place[];
}

/** What the Home widgets show, worked out from the whole library at once. */
export interface HomeStats {
  currency: string;
  itemCount: number;
  /** Every room in plan order, with what's in it at any depth. */
  rooms: RoomStats[];
  /** Warranties that ended in the last 90 days or end in the next year, soonest first. */
  warranties: ItemSummary[];
  /** Up to 24 things with a photo, the same ones all day. */
  photos: ItemSummary[];
  /** What's missing from things: how many lack each detail, and the newest few. */
  gaps: Gap[];
  /** Prices in the library's currency, added up. */
  value: { totalCents: number; withReceiptCents: number; underWarrantyCents: number };
}

export interface RoomStats {
  id: string;
  count: number;
  valueCents: number;
  withoutPhoto: number;
}

export type GapKind = "photo" | "receipt" | "price" | "place";

export interface Gap {
  kind: GapKind;
  missing: number;
  /** The newest few things missing it. */
  some: ItemSummary[];
}

/** Where the assistant runs: on this computer through Ollama, or with a provider. */
export type ProviderId = "ollama" | "anthropic" | "openai" | "gemini";

/**
 * Where a key is kept: the system's own store for secrets (Keychain,
 * Credential Manager or the Secret Service), or a file in the data folder
 * that only the person can read, on a computer without one.
 */
export type KeyStore = "system" | "file";

/** A saved key: enough of it to tell it apart, and where it's kept. */
export interface KeyInfo {
  hint: string;
  kept: KeyStore;
}

export interface AssistantSettings {
  on: boolean;
  provider: ProviderId | null;
  model: string | null;
  keys: Partial<Record<ProviderId, KeyInfo>>;
}

/**
 * AI apps on this computer, like Claude or Cursor, that read the library
 * through MATHOM's MCP server: whether they may, and what starts the server.
 */
export interface AiApps {
  on: boolean;
  /** The program an AI app starts, and what it passes it. */
  command: string;
  args: string[];
  /** Set only when the library isn't in the usual folder. */
  env: Record<string, string>;
  /** Why the command may stop working, when it might. */
  warning: string | null;
}

export interface OllamaModel {
  name: string;
  /** Bytes on disk. */
  size: number;
  /** Whether it can look at pictures. */
  vision: boolean;
}

export interface OllamaStatus {
  running: boolean;
  version: string | null;
  models: OllamaModel[];
}

/** How far a model download has got, in bytes across all its parts. */
export interface DownloadProgress {
  status: string;
  completed: number;
  total: number;
}

export interface AssistantTest {
  model: string;
  millis: number;
}

export type ScanState = "scanning" | "done" | "failed";

/** Where something is on a photo, as fractions of its width and height. */
export interface PhotoBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Something the assistant knows about a thing, like "Brand: Marshall". */
export interface Detail {
  label: string;
  value: string;
  /** Read off the photo, not guessed. */
  seen: boolean;
}

/** Something the assistant found on a photo that could become an item. */
export interface Suggestion {
  id: string;
  name: string;
  box: PhotoBox | null;
  details: Detail[];
  priceCents: number | null;
  /** The price was printed on the photo, or typed in; not guessed. */
  priceSeen: boolean;
  currency: string;
  tag: string | null;
  placeId: string | null;
  /** From the home down to the place. */
  placePath: Crumb[];
  /** Why the assistant picked that place. */
  placeWhy: string | null;
  /** How sure it is of what the thing is: 1 not sure, 3 sure. */
  sure: 1 | 2 | 3;
  /** A question for the owner. */
  ask: string | null;
  /** Small, cheap or throwaway: it starts unticked. */
  leaveOut: boolean;
}

/** A photo the assistant looked at, waiting in the inbox. */
export type ScanKind = "things" | "receipt";

export interface Scan {
  id: string;
  fileName: string;
  /** Path of the copy that was scanned, for `fileUrl`. */
  photo: string;
  width: number;
  height: number;
  state: ScanState;
  error: string | null;
  /** What the assistant says the photo shows. */
  title: string | null;
  /** A photo of things, or of a receipt whose lines are the things bought. */
  kind: ScanKind;
  /** The shop on a receipt. */
  shop: string | null;
  /** The day on a receipt, `YYYY-MM-DD`. */
  boughtOn: string | null;
  model: string | null;
  millis: number | null;
  createdAt: string;
  suggestions: Suggestion[];
}

export interface SuggestionInput {
  name: string;
  placeId: string | null;
  priceCents: number | null;
  details: Detail[];
}

export interface ScansStarted {
  scans: Scan[];
  /** Files that couldn't be scanned, and why. */
  problems: string[];
}

/** What happens while files are dragged over the window. */
/** Files dragged over the window. Points are in CSS pixels from its top left. */
export interface FileDrop {
  /** Files came over the window: their paths, or in a browser none until they're dropped. */
  over(paths: string[], at: Point): void;
  move?(at: Point): void;
  leave(): void;
  drop(paths: string[], at: Point): void;
}

/** A piece of furniture's 3D scan, made with a phone app. */
export interface PlaceModel {
  placeId: string;
  /** The name of the file as it came, like "couch.glb". */
  fileName: string;
  /** Paths: the file as it came, and the light copy (GLB) the house draws. */
  original: string;
  light: string;
  /** In bytes. */
  size: number;
  lightSize: number;
  triangles: number;
  lightTriangles: number;
  /** In metres: across its front, front to back, and tall. */
  width: number;
  depth: number;
  height: number;
  /**
   * A piece: how far it's turned from standing with its back to the nearest
   * wall. A room: how far its scan is turned on the plan. In radians.
   */
  turn: number;
  /** A room's scan: the outline its walls make on the floor, in metres round its middle. */
  outline: Point[] | null;
  /** A room's scan: how high its ceiling is over the floor, in metres. */
  ceiling: number | null;
  /** A room's scan: where its middle is on the plan. */
  at: Point | null;
  updatedAt: string;
}

/** A scan file copied in to look at before it's kept. */
export interface StagedModel {
  id: string;
  fileName: string;
  /** The copy, with the files it uses beside it. */
  path: string;
  size: number;
}

/** What a scan turned out to be, worked out while making its light copy. */
export interface ModelFacts {
  triangles: number;
  lightTriangles: number;
  width: number;
  depth: number;
  height: number;
  /** A room's scan: the outline its walls make on the floor, in metres round its middle. */
  outline?: Point[] | null;
  /** A room's scan: its ceiling's height over the floor, in metres. */
  ceiling?: number | null;
}

/** Everything the screens need from the library. */
/** A way to open the vault. */
export type VaultSlot = "passphrase" | "recovery" | "device";

export interface VaultSettings {
  /** Minutes without using the vault before it locks itself. */
  lockAfter: number;
  /** Keep the window out of screenshots and screen sharing while the vault is open. */
  protectScreen: boolean;
}

export interface VaultStatus {
  setUp: boolean;
  open: boolean;
  /** How it can be opened. */
  slots: VaultSlot[];
  /** What this computer offers besides typing. */
  device: "windowsHello" | null;
  settings: VaultSettings;
  /** While it's open: how many items it holds. */
  count: number | null;
  /** While it's open: records that couldn't be decrypted. */
  damaged: number;
}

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
  /** Colours a room on the plan; null takes the colour off. */
  setColor(id: string, color: string | null): Promise<Place>;
  deletePlace(id: string): Promise<void>;
  /** Every piece's 3D scan. */
  models(): Promise<PlaceModel[]>;
  /** Asks for a scan file. Null when the user cancels. */
  pickModelFile(): Promise<string | null>;
  /** Asks for scan files, as many as wanted. Empty when the user cancels. */
  pickModelFiles(): Promise<string[]>;
  /** Copies a scan file in, with the files it uses, to look at before it's kept. */
  stageModel(path: string): Promise<StagedModel>;
  discardStagedModel(id: string): Promise<void>;
  /** Keeps a staged scan as a piece's or a room's, with the light copy the house draws; one it had goes. */
  keepModel(staged: string, placeId: string, light: ArrayBuffer, facts: ModelFacts): Promise<PlaceModel>;
  turnModel(placeId: string, turn: number): Promise<PlaceModel>;
  /** Puts a room's scan on the plan: its middle at `at`, turned `turn`. */
  placeModel(placeId: string, at: Point, turn: number): Promise<PlaceModel>;
  removeModel(placeId: string): Promise<void>;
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

  /** Whether AI apps like Claude may read the library, and how to connect one. */
  aiApps(): Promise<AiApps>;
  setAiApps(on: boolean): Promise<AiApps>;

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
}
