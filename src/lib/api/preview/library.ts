// The library the browser preview keeps in memory: the sample home's places
// and items, and the queries the stand-in for the core runs on them
// (../mock.ts).

import sample from "../../../../seed/sample.json";
import receiptPhoto from "./receipt.jpg";
import { THINGS, WITH_RECEIPTS } from "./things";
import type {
  Attachment,
  AttachmentKind,
  Crumb,
  Item,
  ItemField,
  ItemInput,
  ItemSummary,
  Place,
  PlaceKind,
  Point,
} from "../types";

export interface SamplePlace {
  name: string;
  kind: string;
  pin?: number[];
  places?: SamplePlace[];
}

export interface PlaceRow {
  id: string;
  parentId: string | null;
  kind: PlaceKind;
  name: string;
  position: number;
  plan: (number | null)[];
  outline?: Point[] | null;
  color?: string | null;
}

export interface ItemRow extends ItemInput {
  id: string;
  createdAt: string;
  updatedAt: string;
  photos: Attachment[];
  files: Attachment[];
}

export const ENDING_SOON_DAYS = 90;
let sequence = 0;
export const newId = () => `preview-${Date.now().toString(36)}-${(sequence++).toString(36)}`;
export const now = () => new Date().toISOString();

export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fits(kind: PlaceKind, parent: PlaceKind | null): boolean {
  if (kind === "home") return parent === null;
  if (kind === "level") return parent === "home";
  if (kind === "room") return parent === "home" || parent === "level";
  if (kind === "zone") return parent === "room";
  if (kind === "furniture") return parent === "room" || parent === "zone";
  return parent === "room" || parent === "zone" || parent === "furniture" || parent === "container";
}

/** Kinds drawn on the plan as an area: rooms on their level, zones in their room. */
export const drawn = (kind: PlaceKind) => kind === "room" || kind === "zone";

export class Library {
  places: PlaceRow[] = [];
  items: ItemRow[] = [];
  currency = sample.currency;

  constructor() {
    this.addPlace(null, "home", "Home", [null, null, null, null]);
    // "?empty" in the address starts with nothing, like a fresh install.
    if (!new URLSearchParams(location.search).has("empty")) this.fillSample();
    // "?long" makes every name and price run long, to see that they still fit.
    if (new URLSearchParams(location.search).has("long")) this.stretch();
  }

  stretch() {
    for (const place of this.places) if (place.kind !== "home") place.name = `${place.name} by the back garden`;
    for (const item of this.items) {
      item.name = `${item.name} with a much longer name than most`;
      if (item.priceCents != null) item.priceCents *= 997;
    }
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
