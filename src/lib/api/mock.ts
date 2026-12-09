// A stand-in for the Rust core so the UI can run in a plain browser
// (`pnpm dev`) with the same sample home as the app's dev builds. Changes
// live in memory and are gone on reload. The desktop app never loads it.

import sample from "../../../seed/sample.json";
import { isCustom, isSwatch } from "../colours";
import { boxAround, isSimple, polygonArea } from "../shape";
import { words } from "../search-words";
import { provider as providerInfo } from "../assistant/catalogue";
import * as standIn from "./preview/scans";
import receiptPhoto from "./preview/receipt.jpg";
import { THINGS, WITH_RECEIPTS } from "./preview/things";
import type {
  Api,
  Gap,
  GapKind,
  HomeStats,
  AssistantSettings,
  Attachment,
  AttachmentKind,
  Crumb,
  Item,
  ItemField,
  ItemInput,
  ItemSummary,
  PickedFile,
  Place,
  PlaceKind,
  Point,
  Scan,
  Suggestion,
} from "./types";

interface SamplePlace {
  name: string;
  kind: string;
  pin?: number[];
  places?: SamplePlace[];
}

interface PlaceRow {
  id: string;
  parentId: string | null;
  kind: PlaceKind;
  name: string;
  position: number;
  plan: (number | null)[];
  outline?: Point[] | null;
  color?: string | null;
}

interface ItemRow extends ItemInput {
  id: string;
  createdAt: string;
  updatedAt: string;
  photos: Attachment[];
  files: Attachment[];
}

const ENDING_SOON_DAYS = 90;
let sequence = 0;
const newId = () => `preview-${Date.now().toString(36)}-${(sequence++).toString(36)}`;
const now = () => new Date().toISOString();

function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function fits(kind: PlaceKind, parent: PlaceKind | null): boolean {
  if (kind === "home") return parent === null;
  if (kind === "level") return parent === "home";
  if (kind === "room") return parent === "home" || parent === "level";
  if (kind === "zone") return parent === "room";
  if (kind === "furniture") return parent === "room" || parent === "zone";
  return parent === "room" || parent === "zone" || parent === "furniture" || parent === "container";
}

/** Kinds drawn on the plan as an area: rooms on their level, zones in their room. */
const drawn = (kind: PlaceKind) => kind === "room" || kind === "zone";

class Library {
  places: PlaceRow[] = [];
  items: ItemRow[] = [];
  currency = sample.currency;

  /** The sample was loaded to look around, as a new library can. */
  sample = false;

  constructor() {
    this.addPlace(null, "home", "Home", [null, null, null, null]);
    // "?empty" in the address starts with nothing, like a fresh install.
    if (!new URLSearchParams(location.search).has("empty")) this.fillSample();
  }

  /** Mirrors seed_sample in the core. */
  fillSample() {
    const home = this.places[0].id;
    const ids = new Map<string, string>();
    const addChildren = (parentId: string, parentPath: string, places: SamplePlace[] = []) => {
      for (const place of places) {
        const plan = place.pin ? [place.pin[0], place.pin[1], null, null] : [null, null, null, null];
        const id = this.addPlace(parentId, place.kind as PlaceKind, place.name, plan);
        const path = `${parentPath}/${place.name}`;
        ids.set(path, id);
        addChildren(id, path, place.places);
      }
    };
    for (const room of sample.rooms) {
      const id = this.addPlace(home, "room", room.name, room.rect);
      ids.set(room.name, id);
      addChildren(id, room.name, (room as { places?: SamplePlace[] }).places);
    }
    const today = new Date();
    sample.items.forEach((s, n) => {
      const item = s as typeof s & Partial<Record<"from" | "serial" | "notes", string>> & {
        warrantyInDays?: number;
        fields?: ItemField[];
      };
      const warranty = item.warrantyInDays;
      const created = new Date(Date.now() - item.addedDaysAgo * 86_400_000 - n * 60_000).toISOString();
      this.items.push({
        id: newId(),
        name: item.name,
        placeId: ids.get(item.place) ?? null,
        priceCents: item.price == null ? null : Math.round(item.price * 100),
        currency: null,
        purchasedOn: item.bought ?? null,
        purchasedFrom: item.from ?? null,
        serial: item.serial ?? null,
        warrantyUntil:
          warranty == null
            ? null
            : isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + warranty)),
        notes: item.notes ?? null,
        tags: item.tags ?? [],
        fields: item.fields ?? [],
        createdAt: created,
        updatedAt: created,
        photos: [],
        files: [],
      });
    });
    this.addPreviewThings(ids, today);
  }

  /** A few things with photos, and receipts for some, so every widget has something to show. */
  addPreviewThings(ids: Map<string, string>, today: Date) {
    const day = (n: number) => isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
    const file = (itemId: string, kind: AttachmentKind, path: string, label: string | null): Attachment => ({
      id: newId(),
      itemId,
      kind,
      label,
      fileName: kind === "photo" ? "photo.jpg" : "receipt.jpg",
      path,
      mime: "image/jpeg",
      size: 40_000,
      createdAt: now(),
    });
    for (const item of this.items.filter((i) => WITH_RECEIPTS.includes(i.name))) {
      item.files.push(file(item.id, "file", receiptPhoto, "Receipt"));
    }
    THINGS.forEach((t, n) => {
      const id = newId();
      const created = new Date(Date.now() - t.added * 86_400_000 - n * 60_000).toISOString();
      this.items.push({
        id,
        name: t.name,
        placeId: ids.get(t.place) ?? null,
        priceCents: t.price * 100,
        currency: null,
        purchasedOn: day(-t.bought),
        purchasedFrom: null,
        serial: null,
        warrantyUntil: t.warranty == null ? null : day(t.warranty),
        notes: null,
        tags: t.tags,
        fields: [],
        createdAt: created,
        updatedAt: created,
        photos: [file(id, "photo", t.photo, null)],
        files: t.receipt ? [file(id, "file", receiptPhoto, "Receipt")] : [],
      });
    });
  }

  addPlace(parentId: string | null, kind: PlaceKind, name: string, plan: (number | null)[]): string {
    const id = newId();
    const position = this.places.filter((p) => p.parentId === parentId).length;
    this.places.push({ id, parentId, kind, name, position, plan });
    return id;
  }

  row(id: string): PlaceRow {
    const row = this.places.find((p) => p.id === id);
    if (!row) throw "That place doesn't exist any more.";
    return row;
  }

  path(id: string | null): Crumb[] {
    const out: Crumb[] = [];
    let row = id ? this.places.find((p) => p.id === id) : undefined;
    while (row) {
      out.unshift({ id: row.id, name: row.name, kind: row.kind });
      row = row.parentId ? this.places.find((p) => p.id === row!.parentId) : undefined;
    }
    return out;
  }

  hasLevels(homeId: string): boolean {
    return this.places.some((p) => p.parentId === homeId && p.kind === "level");
  }

  /** Mirrors check_parent in the core. */
  checkParent(kind: PlaceKind, parentId: string | null) {
    const parent = parentId ? this.row(parentId) : null;
    if (!fits(kind, parent?.kind ?? null)) throw `A ${kind} can't go there.`;
    if (kind === "room" && parent?.kind === "home" && this.hasLevels(parent.id)) {
      throw "This home has levels. Put the room on one of them.";
    }
  }

  children(id: string | null): PlaceRow[] {
    return this.places
      .filter((p) => p.parentId === id)
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  }

  subtree(id: string): string[] {
    return [id, ...this.children(id).flatMap((c) => this.subtree(c.id))];
  }

  treeOrder(): string[] {
    return this.children(null).flatMap((root) => this.subtree(root.id));
  }

  place(id: string): Place {
    const row = this.row(id);
    const path = this.path(id);
    const inside = new Set(this.subtree(id));
    const [x, y, w, h] = row.plan;
    return {
      id: row.id,
      parentId: row.parentId,
      kind: row.kind,
      name: row.name,
      position: row.position,
      rect: drawn(row.kind) && x != null && y != null && w != null && h != null ? { x, y, w, h } : null,
      outline: drawn(row.kind) ? (row.outline ?? null) : null,
      pin: row.kind === "furniture" && x != null && y != null ? { x, y } : null,
      color: row.kind === "room" ? (row.color ?? null) : null,
      roomId: path.find((c) => c.kind === "room")?.id ?? null,
      zoneId: path.find((c) => c.kind === "zone")?.id ?? null,
      levelId: path.find((c) => c.kind === "level")?.id ?? null,
      ancestors: path.slice(0, -1),
      itemCount: this.items.filter((i) => i.placeId === id).length,
      totalCount: this.items.filter((i) => i.placeId && inside.has(i.placeId)).length,
    };
  }

  summary(item: ItemRow): ItemSummary {
    const placePath = this.path(item.placeId);
    return {
      id: item.id,
      name: item.name,
      placeId: item.placeId,
      roomId: placePath.find((c) => c.kind === "room")?.id ?? null,
      zoneId: placePath.find((c) => c.kind === "zone")?.id ?? null,
      levelId: placePath.find((c) => c.kind === "level")?.id ?? null,
      placePath,
      priceCents: item.priceCents,
      currency: item.currency,
      purchasedOn: item.purchasedOn,
      warrantyUntil: item.warrantyUntil,
      tags: [...item.tags].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())),
      cover: item.photos[0]?.path ?? null,
      createdAt: item.createdAt,
    };
  }

  detail(id: string): Item {
    const item = this.find(id);
    return {
      ...this.summary(item),
      purchasedFrom: item.purchasedFrom,
      serial: item.serial,
      notes: item.notes,
      updatedAt: item.updatedAt,
      fields: item.fields.map((f) => ({ ...f })),
      photos: [...item.photos],
      files: [...item.files],
    };
  }

  find(id: string): ItemRow {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw "That item doesn't exist any more.";
    return item;
  }

  clean(input: ItemInput): ItemInput {
    const text = (v: string | null) => (v && v.trim() ? v.trim() : null);
    const name = input.name.trim();
    if (!name) throw "Give the item a name.";
    if (input.priceCents != null && input.priceCents < 0) throw "The price can't be negative.";
    const tags: string[] = [];
    for (const tag of input.tags.map((t) => t.trim()).filter(Boolean)) {
      if (!tags.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    }
    return {
      name,
      placeId: input.placeId || null,
      priceCents: input.priceCents,
      currency: text(input.currency)?.toUpperCase() ?? null,
      purchasedOn: text(input.purchasedOn),
      purchasedFrom: text(input.purchasedFrom),
      serial: text(input.serial),
      warrantyUntil: text(input.warrantyUntil),
      notes: text(input.notes),
      tags,
      fields: (input.fields ?? []).flatMap((field) => {
        const label = field.label.trim();
        let value = field.value.trim();
        if (!value) return [];
        if (!label) throw "Give each field a name.";
        if (field.kind === "number") {
          value = value.replace(/\s/g, "");
          value = value.includes(".") ? value.replace(/,/g, "") : value.replace(",", ".");
          if (!Number.isFinite(Number(value))) throw `${label} should be a number.`;
        }
        if (field.kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw `${label} should be a date like 2024-02-12.`;
        if (field.kind === "link") {
          if (!value.includes("://")) value = `https://${value}`;
          if (!/^https?:\/\/\S+$/i.test(value)) throw `${label} should be a web address.`;
        }
        return [{ label, kind: field.kind, value }];
      }),
    };
  }

  byName = (a: { name: string }, b: { name: string }) =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase());
}

const lib = new Library();

/** Files picked in the preview, by the URL handed out for them. */
const picked = new Map<string, File>();

function pickFiles(kind: AttachmentKind): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    if (kind === "photo") input.accept = "image/*";
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

/**
 * The assistant in the preview: Ollama is "running" with a model that can't
 * see pictures, a download takes a few seconds, and a key works if it looks
 * like one of that provider's.
 */
const ai = {
  settings: { on: false, provider: null, model: null, keys: {} } as AssistantSettings,
  models: [{ name: "llama3.1:8b", size: 4.9e9, vision: false }],
  stop: false,
};
const KEY_STARTS: Record<string, string> = { anthropic: "sk-ant-", openai: "sk-", gemini: "AIza" };

/**
 * The inbox in the preview: it starts with one scanned photo, and anything
 * scanned "finds" the same things on the same photo after a few seconds.
 */
const inbox = {
  scans: [] as Scan[],
  listeners: new Set<() => void>(),
  changed() {
    for (const listener of inbox.listeners) listener();
  },
  /** The place a stand-in names, like ["Office", "Desk"]. */
  place(names: string[]): string | null {
    let parent: string | null = lib.places.find((p) => p.kind === "home")?.id ?? null;
    for (const name of names) {
      const next = lib.places.find((p) => p.parentId === parent && p.name === name) ?? lib.places.find((p) => p.name === name);
      if (!next) return null;
      parent = next.id;
    }
    return parent;
  },
  found(found: standIn.StandIn[]): Suggestion[] {
    return found.map((f) => {
      const placeId = inbox.place(f.place);
      return {
        id: newId(),
        name: f.name,
        box: { x: f.box.x / 100, y: f.box.y / 100, w: f.box.w / 100, h: f.box.h / 100 },
        details: f.details.map((d) => ({ ...d })),
        priceCents: f.price === null ? null : Math.round(f.price * 100),
        priceSeen: f.priceSeen ?? false,
        currency: lib.currency,
        tag: f.tag,
        placeId,
        placePath: lib.path(placeId),
        placeWhy: f.placeWhy,
        sure: f.sure,
        ask: f.ask ?? null,
        leaveOut: f.leaveOut ?? false,
      };
    });
  },
  start(fileName: string, minutesAgo = 0): Scan {
    const shown = standIn.standInFor(fileName);
    return {
      id: newId(),
      fileName,
      photo: shown.photo,
      width: shown.width,
      height: shown.height,
      state: "scanning",
      error: null,
      title: null,
      kind: "things",
      shop: null,
      boughtOn: null,
      model: null,
      millis: null,
      createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
      suggestions: [],
    };
  },
  finish(scan: Scan) {
    const shown = standIn.standInFor(scan.fileName);
    Object.assign(scan, {
      state: "done",
      title: shown.title,
      kind: shown.kind,
      shop: shown.shop,
      boughtOn: shown.boughtOn,
      model: ai.settings.model ?? "claude-haiku-5-5",
      millis: 6200,
      suggestions: inbox.found(shown.found),
    });
  },
  /** Looks at a scan for a few seconds, then "finds" the stand-in things. */
  look(scan: Scan) {
    setTimeout(() => {
      if (!inbox.scans.includes(scan)) return;
      inbox.finish(scan);
      inbox.changed();
    }, 4200);
  },
  find(id: string): Scan {
    const scan = inbox.scans.find((s) => s.id === id);
    if (!scan) throw "That scan doesn't exist any more.";
    return scan;
  },
};
{
  const first = inbox.start("IMG_2041.jpg", 12);
  inbox.finish(first);
  inbox.scans.push(first);
}

function pickPhotos(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "image/jpeg,image/png,image/webp";
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const copy = (settings: AssistantSettings): AssistantSettings => structuredClone(settings);

export const mockApi: Api = {
  preview: true,

  async overview() {
    const today = isoDate(new Date());
    const until = new Date();
    until.setDate(until.getDate() + ENDING_SOON_DAYS);
    const soon = lib.items
      .filter((i) => i.warrantyUntil && i.warrantyUntil >= today && i.warrantyUntil <= isoDate(until))
      .sort((a, b) => a.warrantyUntil!.localeCompare(b.warrantyUntil!) || lib.byName(a, b));
    return {
      itemCount: lib.items.length,
      roomCount: lib.places.filter((p) => p.kind === "room").length,
      totalValueCents: lib.items
        .filter((i) => !i.currency || i.currency === lib.currency)
        .reduce((sum, i) => sum + (i.priceCents ?? 0), 0),
      currency: lib.currency,
      endingSoon: soon.slice(0, 5).map((i) => lib.summary(i)),
      recent: [...lib.items]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 5)
        .map((i) => lib.summary(i)),
      sample: lib.sample,
    };
  },

  async homeStats() {
    const today = new Date();
    const day = (n: number) => isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
    const value = (i: ItemRow) => (!i.currency || i.currency === lib.currency ? (i.priceCents ?? 0) : 0);
    const receipt = (i: ItemRow) =>
      i.files.some((f) => /^(receipt|invoice)$/i.test(f.label ?? "") || /receipt|invoice/i.test(f.fileName));
    const roomOf = (i: ItemRow) => lib.path(i.placeId).find((c) => c.kind === "room")?.id ?? null;
    const sum = (items: ItemRow[]) => items.reduce((s, i) => s + value(i), 0);
    const newest = (items: ItemRow[]) =>
      [...items]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 3)
        .map((i) => lib.summary(i));
    const gap = (kind: GapKind, missing: ItemRow[]): Gap => ({ kind, missing: missing.length, some: newest(missing) });
    // The same photos all day, a different few the next.
    const shuffle = (id: string) => {
      let h = 2166136261;
      for (const ch of day(0) + id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
      return h;
    };
    const items = lib.items;
    const stats: HomeStats = {
      currency: lib.currency,
      itemCount: items.length,
      rooms: lib
        .treeOrder()
        .filter((id) => lib.row(id).kind === "room")
        .map((id) => {
          const inside = items.filter((i) => roomOf(i) === id);
          return {
            id,
            count: inside.length,
            valueCents: sum(inside),
            withoutPhoto: inside.filter((i) => i.photos.length === 0).length,
          };
        }),
      warranties: items
        .filter((i) => i.warrantyUntil && i.warrantyUntil >= day(-90) && i.warrantyUntil <= day(365))
        .sort((a, b) => a.warrantyUntil!.localeCompare(b.warrantyUntil!) || lib.byName(a, b))
        .map((i) => lib.summary(i)),
      photos: items
        .filter((i) => i.photos.length > 0)
        .sort((a, b) => shuffle(a.id) - shuffle(b.id))
        .slice(0, 24)
        .map((i) => lib.summary(i)),
      gaps: [
        gap("photo", items.filter((i) => i.photos.length === 0)),
        gap("receipt", items.filter((i) => !receipt(i))),
        gap("price", items.filter((i) => i.priceCents === null)),
        gap("place", items.filter((i) => !i.placeId)),
      ],
      value: {
        totalCents: sum(items),
        withReceiptCents: sum(items.filter(receipt)),
        underWarrantyCents: sum(items.filter((i) => i.warrantyUntil && i.warrantyUntil >= day(0))),
      },
    };
    return stats;
  },

  async places() {
    return lib.treeOrder().map((id) => lib.place(id));
  },

  async createPlace(input) {
    const name = input.name.trim();
    if (!name) throw "Give the place a name.";
    lib.checkParent(input.kind, input.parentId);
    const homeId = input.parentId;
    if (input.kind === "level" && homeId && !lib.hasLevels(homeId)) {
      const rooms = lib.places.filter((p) => p.parentId === homeId && p.kind === "room");
      if (rooms.length) {
        const ground = lib.addPlace(homeId, "level", "Ground floor", [null, null, null, null]);
        lib.row(ground).position = 0;
        for (const room of rooms) room.parentId = ground;
      }
    }
    const siblings = lib.places.filter((p) => p.parentId === input.parentId);
    const position = input.position ?? Math.max(-1, ...siblings.map((p) => p.position)) + 1;
    for (const sibling of siblings) if (sibling.position >= position) sibling.position += 1;
    const id = lib.addPlace(input.parentId, input.kind, name, [null, null, null, null]);
    lib.row(id).position = position;
    return lib.place(id);
  },

  async updatePlace(id, changes) {
    const row = lib.row(id);
    if (changes.name !== undefined) {
      if (!changes.name.trim()) throw "Give the place a name.";
      row.name = changes.name.trim();
    }
    if (changes.parentId && changes.parentId !== row.parentId) {
      if (lib.subtree(id).includes(changes.parentId)) throw "A place can't go inside itself.";
      lib.checkParent(row.kind, changes.parentId);
      row.parentId = changes.parentId;
      row.position = Math.max(-1, ...lib.children(changes.parentId).map((p) => p.position)) + 1;
    }
    return lib.place(id);
  },

  async setPlan(id, plan) {
    const row = lib.row(id);
    if (drawn(row.kind) && plan.outline) {
      const corners = plan.outline;
      if (corners.length < 3) throw `A ${row.kind} needs at least three corners.`;
      if (!corners.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) throw "Those corners aren't on the plan.";
      if (!isSimple(corners)) throw `That ${row.kind}'s walls cross each other.`;
      if (polygonArea(corners) < 100) throw `That ${row.kind} is too small to draw.`;
      const box = boxAround(corners);
      row.plan = [box.x, box.y, box.w, box.h];
      row.outline = corners.map((p) => ({ x: p.x, y: p.y }));
    } else if (drawn(row.kind)) {
      const r = plan.rect;
      if (!r) throw `A ${row.kind} needs a rectangle on the plan.`;
      if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w < 10 || r.h < 10) {
        throw `That ${row.kind} is too small to draw.`;
      }
      row.plan = [r.x, r.y, r.w, r.h];
      row.outline = null;
    } else if (row.kind === "furniture") {
      const p = plan.pin;
      if (!p) throw "Furniture needs a spot on the plan.";
      if (![p.x, p.y].every(Number.isFinite)) throw "That spot isn't on the plan.";
      row.plan = [p.x, p.y, null, null];
    } else {
      throw `A ${row.kind} has no place on the plan.`;
    }
    return lib.place(id);
  },

  async setColor(id, color) {
    const row = lib.row(id);
    if (row.kind !== "room") throw "Only rooms have a colour on the plan.";
    const value = color?.trim().toLowerCase() || null;
    if (value && !isSwatch(value) && !isCustom(value)) throw "That isn't a colour a room can have.";
    row.color = value;
    return lib.place(id);
  },

  async deletePlace(id) {
    const row = lib.row(id);
    if (row.kind === "home") throw "Mathom needs at least one home.";
    // A zone is only a part of its room: what's in it goes back to the room.
    if (row.kind === "zone" && row.parentId) {
      const room = row.parentId;
      let position = Math.max(-1, ...lib.children(room).map((p) => p.position)) + 1;
      for (const child of lib.children(id)) {
        child.parentId = room;
        child.position = position++;
      }
      for (const item of lib.items) if (item.placeId === id) item.placeId = room;
      lib.places = lib.places.filter((p) => p.id !== id);
      return;
    }
    if (lib.children(id).length) throw `${row.name} still has places inside. Move or delete those first.`;
    if (lib.items.some((i) => i.placeId === id)) throw `${row.name} still has items in it. Move them first.`;
    lib.places = lib.places.filter((p) => p.id !== id);
  },

  async items(filter = {}) {
    const inside = filter.placeId ? new Set(lib.subtree(filter.placeId)) : null;
    return lib.items
      .filter((i) => !inside || (i.placeId !== null && inside.has(i.placeId)))
      .sort(lib.byName)
      .map((i) => lib.summary(i));
  },

  async item(id) {
    return lib.detail(id);
  },

  async createItem(input) {
    const created = now();
    const item: ItemRow = { ...lib.clean(input), id: newId(), createdAt: created, updatedAt: created, photos: [], files: [] };
    lib.items.push(item);
    return lib.detail(item.id);
  },

  async updateItem(id, input) {
    const item = lib.find(id);
    Object.assign(item, lib.clean(input), { updatedAt: now() });
    return lib.detail(id);
  },

  async deleteItem(id) {
    lib.find(id);
    lib.items = lib.items.filter((i) => i.id !== id);
  },

  async pickFiles(kind) {
    return (await pickFiles(kind)).map((file): PickedFile => {
      const url = URL.createObjectURL(file);
      picked.set(url, file);
      return { path: url, name: file.name, url };
    });
  },

  async attach(itemId, kind, files) {
    const item = lib.find(itemId);
    for (const { path } of files) {
      const file = picked.get(path);
      if (!file) continue;
      const attachment: Attachment = {
        id: newId(),
        itemId,
        kind,
        label: kind === "file" && /receipt|invoice/i.test(file.name) ? "Receipt" : null,
        fileName: file.name,
        path,
        mime: file.type || null,
        size: file.size,
        createdAt: now(),
      };
      (kind === "photo" ? item.photos : item.files).push(attachment);
    }
    return lib.detail(itemId);
  },

  async openLink(url) {
    window.open(url, "_blank", "noopener");
  },

  async removeAttachment(id) {
    const item = lib.items.find((i) => [...i.photos, ...i.files].some((a) => a.id === id));
    if (!item) throw "That file doesn't exist any more.";
    item.photos = item.photos.filter((a) => a.id !== id);
    item.files = item.files.filter((a) => a.id !== id);
    return lib.detail(item.id);
  },

  async openAttachment(id) {
    const file = lib.items.flatMap((i) => [...i.photos, ...i.files]).find((a) => a.id === id);
    if (file) window.open(file.path, "_blank");
  },

  async loadSample() {
    if (lib.items.length || lib.places.some((p) => p.kind !== "home")) {
      throw "The sample home only goes into an empty library.";
    }
    lib.fillSample();
    lib.sample = true;
  },

  async clearSample() {
    if (!lib.sample) throw "There's no sample home to clear.";
    lib.items = [];
    lib.places = lib.places.filter((p) => p.kind === "home");
    lib.sample = false;
  },

  async search(query) {
    const terms = words(query);
    if (terms.length === 0) return { query, items: [], places: [] };
    const starts = (haystack: string[]) => terms.every((t) => haystack.some((w) => w.startsWith(t)));
    const scored = lib.items
      .map((item) => {
        const path = lib.path(item.placeId).filter((c) => c.kind !== "home");
        const all = words(
          [
            item.name,
            ...item.tags,
            ...path.map((c) => c.name),
            item.notes,
            item.serial,
            item.purchasedFrom,
            item.warrantyUntil ? "warranty" : "",
            ...item.fields.map((f) => `${f.label} ${f.value}`),
          ]
            .filter(Boolean)
            .join(" "),
        );
        if (!starts(all)) return null;
        const nameHits = words(item.name).filter((w) => terms.some((t) => w.startsWith(t))).length;
        return { item, score: nameHits };
      })
      .filter((hit) => hit !== null)
      .sort((a, b) => b.score - a.score || lib.byName(a.item, b.item));
    const places = lib
      .treeOrder()
      .map((id) => lib.row(id))
      .filter((row) => row.kind !== "home")
      .filter((row) => {
        const path = words(lib.path(row.id).filter((c) => c.kind !== "home").map((c) => c.name).join(" "));
        const own = words(row.name);
        return starts(path) && terms.some((t) => own.some((w) => w.startsWith(t)));
      })
      .slice(0, 20)
      .map((row) => lib.place(row.id));
    return { query, items: scored.slice(0, 50).map((hit) => lib.summary(hit.item)), places };
  },

  fileUrl: (path) => path,
  // The browser has no window of its own to colour.
  setWindowLook: async () => {},
  async saveThemeFile(name, text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = `${name}.mathom-theme.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
  },
  openThemeFile() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.onchange = () => {
        const file = input.files?.[0];
        if (file) void file.text().then(resolve);
        else resolve(null);
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  },

  async assistant() {
    return copy(ai.settings);
  },

  async scans() {
    return structuredClone(inbox.scans);
  },

  async pickPhotosToScan() {
    return (await pickPhotos()).map((f) => f.name);
  },

  async scanPhotos(paths) {
    if (!ai.settings.on) throw "Turn the assistant on in Settings first.";
    const scans = paths.map((path) => inbox.start(path.split(/[\\/]/).pop() || "Photo"));
    for (const scan of scans) {
      inbox.scans.push(scan);
      inbox.look(scan);
    }
    return { scans: structuredClone(scans), problems: [] };
  },

  async rescan(id) {
    if (!ai.settings.on) throw "Turn the assistant on in Settings first.";
    const scan = inbox.find(id);
    Object.assign(scan, { state: "scanning", error: null });
    inbox.look(scan);
    return structuredClone(scan);
  },

  async editSuggestion(id, changes) {
    // What the screen sends can be its own live state; keep a plain copy.
    const input: typeof changes = JSON.parse(JSON.stringify(changes));
    const scan = inbox.scans.find((s) => s.suggestions.some((x) => x.id === id));
    if (!scan) throw "That suggestion doesn't exist any more.";
    const suggestion = scan.suggestions.find((x) => x.id === id)!;
    const name = input.name.trim();
    if (!name) throw "Give it a name.";
    if (input.placeId !== suggestion.placeId) suggestion.placeWhy = null;
    if (input.priceCents !== suggestion.priceCents) suggestion.priceSeen = true;
    Object.assign(suggestion, {
      name,
      placeId: input.placeId,
      placePath: lib.path(input.placeId),
      priceCents: input.priceCents,
      details: input.details.filter((d) => d.label.trim() && d.value.trim()),
    });
    return structuredClone(scan);
  },

  async settleScan(id, add) {
    const scan = inbox.find(id);
    const receipt = scan.kind === "receipt";
    const ids: string[] = [];
    for (const suggestion of scan.suggestions.filter((x) => add.includes(x.id))) {
      const serial = suggestion.details.find((d) => /^serial/i.test(d.label));
      const created = now();
      const item: ItemRow = {
        ...lib.clean({
          name: suggestion.name,
          placeId: suggestion.placeId,
          priceCents: suggestion.priceCents,
          currency: suggestion.priceCents === null ? null : suggestion.currency,
          purchasedOn: receipt ? scan.boughtOn : null,
          purchasedFrom: receipt ? scan.shop : null,
          serial: serial?.value ?? null,
          tags: suggestion.tag ? [suggestion.tag] : [],
          fields: suggestion.details.filter((d) => d !== serial).map((d) => ({ label: d.label, kind: "text", value: d.value })),
        } as ItemInput),
        id: newId(),
        createdAt: created,
        updatedAt: created,
        photos: [],
        files: [],
      };
      // A receipt is kept whole on each item; things get their part of the photo.
      const path = receipt ? scan.photo : await standIn.crop(scan.photo, suggestion.box);
      (receipt ? item.files : item.photos).push({
        id: newId(),
        itemId: item.id,
        kind: receipt ? "file" : "photo",
        label: receipt ? "Receipt" : null,
        fileName: scan.fileName.replace(/\.[^.]+$/, "") + ".jpg",
        path,
        mime: "image/jpeg",
        size: receipt ? 73_761 : path.length,
        createdAt: created,
      });
      lib.items.push(item);
      ids.push(item.id);
    }
    inbox.scans = inbox.scans.filter((s) => s !== scan);
    return ids;
  },

  async deleteScan(id) {
    inbox.find(id);
    inbox.scans = inbox.scans.filter((s) => s.id !== id);
  },

  onScansChanged(callback) {
    inbox.listeners.add(callback);
    return () => inbox.listeners.delete(callback);
  },

  onFileDrop(handlers) {
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      if (depth++ === 0) handlers.over(e.dataTransfer?.items.length ?? 1);
    };
    const over = (e: DragEvent) => {
      if (files(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!files(e)) return;
      if (--depth <= 0) {
        depth = 0;
        handlers.leave();
      }
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      handlers.drop([...(e.dataTransfer?.files ?? [])].map((f) => f.name));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  },

  async ollamaStatus() {
    await pause(300);
    return { running: true, version: "0.13.2", models: ai.models.map((m) => ({ ...m })) };
  },

  async ollamaDownload(model, onProgress) {
    const total = model.includes(":4b") ? 3.3e9 : 6.2e9;
    ai.stop = false;
    for (let done = 0; done <= total; done += total / 60) {
      if (ai.stop) throw "Stopped";
      onProgress({ status: "pulling", completed: done, total });
      await pause(70);
    }
    onProgress({ status: "success", completed: total, total });
    ai.models.push({ name: model, size: total, vision: true });
  },

  async ollamaStopDownload() {
    ai.stop = true;
  },

  async checkKey(provider, key) {
    await pause(700);
    const info = providerInfo(provider);
    if (!key.trim().startsWith(KEY_STARTS[provider]) || key.trim().length < 20) {
      throw `That key wasn't accepted. ${info.maker} said: invalid API key`;
    }
    return info.models.map((m) => m.id);
  },

  async turnOnAssistant(provider, model, key) {
    if (key) ai.settings.keys[provider] = { hint: `${key.slice(0, 8)}…${key.slice(-4)}`, kept: "keychain" };
    if (provider !== "ollama" && !ai.settings.keys[provider]) throw `Add a key for ${providerInfo(provider).maker} first.`;
    ai.settings = { ...ai.settings, on: true, provider, model };
    return copy(ai.settings);
  },

  async setAssistant(changes) {
    if (changes.on !== undefined) ai.settings.on = changes.on;
    if (changes.model !== undefined) ai.settings.model = changes.model;
    return copy(ai.settings);
  },

  async forgetKey(provider) {
    delete ai.settings.keys[provider];
    if (ai.settings.provider === provider) ai.settings = { ...ai.settings, on: false, provider: null, model: null };
    return copy(ai.settings);
  },

  async testAssistant() {
    await pause(600);
    if (!ai.settings.model) throw "Pick where the assistant runs first.";
    return { model: ai.settings.model, millis: 640 };
  },
};
