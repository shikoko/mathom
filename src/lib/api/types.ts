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
  /** Rooms: where the room sits on the floor plan. */
  rect: Rect | null;
  /** Furniture: where it stands on the floor plan. */
  pin: Point | null;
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

export interface Item extends ItemSummary {
  purchasedFrom: string | null;
  serial: string | null;
  notes: string | null;
  updatedAt: string;
  photos: Attachment[];
  files: Attachment[];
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
  deletePlace(id: string): Promise<void>;
  items(filter?: ItemFilter): Promise<ItemSummary[]>;
  item(id: string): Promise<Item>;
  createItem(input: ItemInput): Promise<Item>;
  updateItem(id: string, input: ItemInput): Promise<Item>;
  deleteItem(id: string): Promise<void>;
  /** Asks for photos or files and attaches them. Null when the user cancels. */
  pickAndAttach(itemId: string, kind: AttachmentKind): Promise<Item | null>;
  removeAttachment(id: string): Promise<Item>;
  openAttachment(id: string): Promise<void>;
  search(query: string): Promise<SearchResults>;
  /** A URL the web view can load a stored photo from. */
  fileUrl(path: string): string;
}
