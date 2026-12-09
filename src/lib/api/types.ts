// Mirrors of the Rust types in crates/core/src/model.rs.

export type PlaceKind = "home" | "level" | "room" | "furniture" | "container";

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
  /** Rooms: where the room sits on the floor plan; for one that isn't a rectangle, the box around it. */
  rect: Rect | null;
  /** Rooms that aren't rectangles: their corners, in order around the room. */
  outline: Point[] | null;
  /** Furniture: where it stands on the floor plan. */
  pin: Point | null;
  /** Rooms: a swatch name like "teal", or a custom "#rrggbb". Null is the theme's own colour. */
  color: string | null;
  /** The room this place is in, or its own id for a room. */
  roomId: string | null;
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

/** Where the assistant runs: on this computer through Ollama, or with a provider. */
export type ProviderId = "ollama" | "anthropic" | "openai" | "gemini";

/** A saved key: enough of it to tell it apart, and where it's kept. */
export interface KeyInfo {
  hint: string;
  kept: "keychain" | "file";
}

export interface AssistantSettings {
  on: boolean;
  provider: ProviderId | null;
  model: string | null;
  keys: Partial<Record<ProviderId, KeyInfo>>;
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

/** Everything the screens need from the library. */
export interface Api {
  /** True when running in a browser with sample data instead of the app. */
  readonly preview: boolean;
  overview(): Promise<Overview>;
  places(): Promise<Place[]>;
  createPlace(input: NewPlace): Promise<Place>;
  updatePlace(id: string, changes: PlaceChanges): Promise<Place>;
  /** Moves a room or a piece of furniture on the floor plan. */
  setPlan(id: string, plan: PlanInput): Promise<Place>;
  /** Colours a room on the plan; null takes the colour off. */
  setColor(id: string, color: string | null): Promise<Place>;
  deletePlace(id: string): Promise<void>;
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

  /** What the assistant is set to. */
  assistant(): Promise<AssistantSettings>;
  /** Whether Ollama is running here, and which models it has. */
  ollamaStatus(): Promise<OllamaStatus>;
  /** Downloads a model into Ollama. Rejects with "Stopped" when stopped. */
  ollamaDownload(model: string, onProgress: (progress: DownloadProgress) => void): Promise<void>;
  ollamaStopDownload(): Promise<void>;
  /** Checks a key for free without saving it; resolves with the models it can use. */
  checkKey(provider: ProviderId, key: string): Promise<string[]>;
  /** Turns the assistant on, saving the key in the system's keychain when one is given. */
  turnOnAssistant(provider: ProviderId, model: string, key?: string | null): Promise<AssistantSettings>;
  setAssistant(changes: { on?: boolean; model?: string }): Promise<AssistantSettings>;
  /** Takes a provider's key out of the keychain; the assistant turns off if it used it. */
  forgetKey(provider: ProviderId): Promise<AssistantSettings>;
  /** Checks, for free, that the assistant can reach its model. */
  testAssistant(): Promise<AssistantTest>;
}
