// A stand-in for the Rust core so the UI can run in a plain browser
// (`pnpm dev`) with the same sample home as the app's dev builds. Changes
// live in memory and are gone on reload. The desktop app never loads it.

import { isCustom, isSwatch } from "../colours";
import { boxAround, isSimple, polygonArea } from "../shape";
import { words } from "../search-words";
import { os } from "../platform";
import { provider as providerInfo } from "../assistant/catalogue";
import { isModelFile, MODEL_TYPES } from "../models/files";
import * as standIn from "./preview/scans";
import { ENDING_SOON_DAYS, Library, drawn, isoDate, newId, now, type ItemRow } from "./preview/library";
import type {
  Api,
  Gap,
  GapKind,
  HomeStats,
  AiApps,
  AssistantSettings,
  Attachment,
  AttachmentKind,
  Item,
  ItemInput,
  KeyStore,
  PickedFile,
  PlaceChanges,
  PlaceModel,
  PlanInput,
  Scan,
  SearchResults,
  Suggestion,
  VaultSettings,
  VaultStatus,
} from "./types";


const lib = new Library();

/** Files picked in the preview, by the URL handed out for them. */
const picked = new Map<string, File>();

/** 3D models in the preview: files dropped or picked, by name, and the ones kept, by piece. */
const modelFiles = new Map<string, File>();
const stagedFiles = new Map<string, File>();
const models = new Map<string, PlaceModel>();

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
/** AI apps in the preview: off, with the path an installed copy would have. */
const aiApps: AiApps = {
  on: false,
  command: {
    mac: "/Applications/Mathom.app/Contents/MacOS/mathom",
    windows: "C:\\Users\\you\\AppData\\Local\\Mathom\\mathom.exe",
    linux: "/home/you/Applications/Mathom.AppImage",
  }[os],
  args: ["mcp"],
  env: {},
  warning: null,
};

const KEY_STARTS: Record<string, string> = { anthropic: "sk-ant-", openai: "sk-", gemini: "AIza" };

/** Where the preview "keeps" keys: the system's store, or with `?keys=file` before the `#`, a file. */
function previewKeyStore(): KeyStore {
  return new URLSearchParams(location.search).get("keys") === "file" ? "file" : "system";
}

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
/** Live search over a store's items and the places, as the core does it. */
function search(store: Library, query: string): SearchResults {
  const terms = words(query);
  if (terms.length === 0) return { query, items: [], places: [] };
  const starts = (haystack: string[]) => terms.every((t) => haystack.some((w) => w.startsWith(t)));
  const scored = store.items
    .map((item) => {
      const path = store.path(item.placeId).filter((c) => c.kind !== "home");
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
    .sort((a, b) => b.score - a.score || store.byName(a.item, b.item));
  const places = store
    .treeOrder()
    .map((id) => store.row(id))
    .filter((row) => row.kind !== "home")
    .filter((row) => {
      const path = words(store.path(row.id).filter((c) => c.kind !== "home").map((c) => c.name).join(" "));
      const own = words(row.name);
      return starts(path) && terms.some((t) => own.some((w) => w.startsWith(t)));
    })
    .slice(0, 20)
    .map((row) => store.place(row.id));
  return { query, items: scored.slice(0, 50).map((hit) => store.summary(hit.item)), places };
}

/** Attaches picked files to an item in a store. */
function attachTo(store: Library, itemId: string, kind: AttachmentKind, files: PickedFile[]): Item {
  const item = store.find(itemId);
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
  item.updatedAt = now();
  return store.detail(itemId);
}

function removeFrom(store: Library, id: string): Item {
  const item = store.items.find((i) => [...i.photos, ...i.files].some((a) => a.id === id));
  if (!item) throw "That file doesn't exist any more.";
  item.photos = item.photos.filter((a) => a.id !== id);
  item.files = item.files.filter((a) => a.id !== id);
  return store.detail(item.id);
}

/**
 * The vault in the preview. Nothing is encrypted here: it's only kept apart.
 * It starts with no vault. With ?vault in the address it starts set up and
 * locked, with a few things in it, and any passphrase of 8 characters or more
 * opens it. With ?hello it offers Windows Hello.
 */
const previewParams = new URLSearchParams(location.search);
// The vault's items, in a store that shares the library's places.
const box = Object.create(lib) as Library;
box.items = [];
const vault = {
  setUp: false,
  open: false,
  /** Null for the seeded vault, which takes any passphrase. */
  passphrase: null as string | null,
  recovery: "",
  device: false,
  settings: { lockAfter: 5, protectScreen: true } as VaultSettings,
  listeners: new Set<() => void>(),
  changed() {
    for (const listener of vault.listeners) listener();
  },
  status(): VaultStatus {
    return {
      setUp: vault.setUp,
      open: vault.open,
      slots: vault.setUp ? ["passphrase", "recovery", ...(vault.device ? (["device"] as const) : [])] : [],
      device: previewParams.has("hello") ? "windowsHello" : null,
      settings: { ...vault.settings },
      count: vault.open ? box.items.length : null,
      damaged: 0,
    };
  },
  check() {
    if (!vault.open) throw "The vault is locked.";
  },
  newRecoveryKey() {
    const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const chars = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => alphabet[n % 32]);
    vault.recovery = Array.from({ length: 8 }, (_, g) => chars.slice(g * 4, g * 4 + 4).join("")).join("-");
    return vault.recovery;
  },
  checkPassphrase(passphrase: string) {
    if ([...passphrase].length < 8) throw "Use at least 8 characters. A few words work well.";
  },
  seed() {
    vault.setUp = true;
    vault.device = previewParams.has("hello");
    vault.newRecoveryKey();
    const added = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const things: [string, string, number | null, string[], string | null][] = [
      ["Passports", "Bedroom/Wardrobe", null, ["Documents"], "Both renewed in 2024. Valid until 2034."],
      ["Grandfather's watch", "Bedroom/Wardrobe", 2400, ["Heirloom"], "Serviced in Geneva, 2023."],
      ["Emergency cash", "Office/Bookshelf/Cables box", 500, [], null],
      ["Spare house keys", "Garage/Shelf unit/Tools box", null, ["Keys"], "Front door and the shed."],
    ];
    for (const [name, where, price, tags, notes] of things) {
      box.items.push({
        id: newId(),
        name,
        placeId: inbox.place(where.split("/")),
        priceCents: price === null ? null : price * 100,
        currency: null,
        purchasedOn: null,
        purchasedFrom: null,
        serial: null,
        warrantyUntil: null,
        notes,
        tags,
        fields: [],
        createdAt: added,
        updatedAt: added,
        photos: [],
        files: [],
      });
    }
  },
};
if (previewParams.has("vault")) vault.seed();

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const copy = (settings: AssistantSettings): AssistantSettings => structuredClone(settings);

/** Renames a place or moves it under another parent, as `updatePlace` does. */
function changePlace(id: string, changes: PlaceChanges) {
  const row = lib.row(id);
  if (changes.name != null) {
    if (!changes.name.trim()) throw "Give the place a name.";
    row.name = changes.name.trim();
  }
  if (changes.parentId && changes.parentId !== row.parentId) {
    if (lib.subtree(id).includes(changes.parentId)) throw "A place can't go inside itself.";
    lib.checkParent(row.kind, changes.parentId);
    // Furniture's spot is on its old room's floor; in another room it takes one of its own.
    const roomOf = (id: string) => lib.path(id).find((p) => p.kind === "room")?.id;
    if (row.kind === "furniture" && roomOf(id) !== roomOf(changes.parentId)) row.plan = [null, null, null, null];
    row.parentId = changes.parentId;
    row.position = Math.max(-1, ...lib.children(changes.parentId).map((p) => p.position)) + 1;
  }
}

/** Puts a place on the plan, as `setPlan` does. */
function writePlan(id: string, plan: PlanInput) {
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
}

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
    const parentId = input.parentId ?? null;
    lib.checkParent(input.kind, parentId);
    if (input.kind === "level" && parentId && !lib.hasLevels(parentId)) {
      const rooms = lib.places.filter((p) => p.parentId === parentId && p.kind === "room");
      if (rooms.length) {
        const ground = lib.addPlace(parentId, "level", "Ground floor", [null, null, null, null]);
        lib.row(ground).position = 0;
        for (const room of rooms) room.parentId = ground;
      }
    }
    const siblings = lib.places.filter((p) => p.parentId === parentId);
    const position = input.position ?? Math.max(-1, ...siblings.map((p) => p.position)) + 1;
    for (const sibling of siblings) if (sibling.position >= position) sibling.position += 1;
    const id = lib.addPlace(parentId, input.kind, name, [null, null, null, null]);
    lib.row(id).position = position;
    return lib.place(id);
  },

  async updatePlace(id, changes) {
    changePlace(id, changes);
    return lib.place(id);
  },

  async setPlan(id, plan) {
    writePlan(id, plan);
    return lib.place(id);
  },

  async editPlaces(edits) {
    // All of them or none, as the core does.
    const before = structuredClone(lib.places);
    try {
      for (const edit of edits) {
        changePlace(edit.id, edit);
        if (edit.plan) writePlan(edit.id, edit.plan);
      }
    } catch (error) {
      lib.places.splice(0, lib.places.length, ...before);
      throw error;
    }
  },

  async nameGroundFloor(homeId, name) {
    if (!name.trim()) throw "Give the place a name.";
    lib.checkParent("level", homeId);
    if (lib.hasLevels(homeId)) throw "This home's floors already have names.";
    const id = lib.addPlace(homeId, "level", name.trim(), [null, null, null, null]);
    lib.row(id).position = 0;
    for (const room of lib.places.filter((p) => p.parentId === homeId && p.kind === "room")) room.parentId = id;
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

  async models() {
    return [...models.values()];
  },

  pickModelFile() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = MODEL_TYPES.map((t) => `.${t}`).join(",");
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        if (file) modelFiles.set(file.name, file);
        resolve(file?.name ?? null);
      });
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
  },

  pickModelFiles() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = MODEL_TYPES.map((t) => `.${t}`).join(",");
      input.addEventListener("change", () => {
        const files = [...(input.files ?? [])];
        for (const file of files) modelFiles.set(file.name, file);
        resolve(files.map((f) => f.name));
      });
      input.addEventListener("cancel", () => resolve([]));
      input.click();
    });
  },

  async stageModel(path) {
    const file = modelFiles.get(path);
    if (!file) throw `Couldn't find ${path}.`;
    if (!isModelFile(file.name)) throw `${file.name} isn't a 3D scan. Export the scan as GLB, glTF, OBJ or USDZ.`;
    const id = crypto.randomUUID();
    stagedFiles.set(id, file);
    return { id, fileName: file.name, path: URL.createObjectURL(file), size: file.size };
  },

  async discardStagedModel() {},

  async keepModel(staged, placeId, light, facts) {
    const row = lib.row(placeId);
    if (row.kind !== "furniture" && row.kind !== "room") throw "Scans go on furniture and rooms.";
    const room = row.kind === "room";
    const file = stagedFiles.get(staged);
    const old = models.get(placeId);
    if (old) URL.revokeObjectURL(old.light);
    const model: PlaceModel = {
      placeId,
      fileName: file?.name ?? "scan.glb",
      original: "",
      light: URL.createObjectURL(new Blob([light], { type: "model/gltf-binary" })),
      size: file?.size ?? light.byteLength,
      lightSize: light.byteLength,
      ...facts,
      outline: room ? (facts.outline ?? null) : null,
      ceiling: room ? (facts.ceiling ?? null) : null,
      at: null,
      turn: 0,
      updatedAt: new Date().toISOString(),
    };
    models.set(placeId, model);
    return model;
  },

  async placeModel(placeId, at, turn) {
    const model = models.get(placeId);
    if (!model) throw "That scan doesn't exist any more.";
    if (lib.row(placeId).kind !== "room") throw "Only a room's scan goes on the plan.";
    if (![at.x, at.y, turn].every(Number.isFinite)) throw "That isn't a place on the plan.";
    const tau = Math.PI * 2;
    const placed = { ...model, at: { x: at.x, y: at.y }, turn: ((turn % tau) + tau) % tau, updatedAt: new Date().toISOString() };
    models.set(placeId, placed);
    return placed;
  },

  async turnModel(placeId, turn) {
    const model = models.get(placeId);
    if (!model) throw "That scan doesn't exist any more.";
    const tau = Math.PI * 2;
    const turned = { ...model, turn: ((turn % tau) + tau) % tau, updatedAt: new Date().toISOString() };
    models.set(placeId, turned);
    return turned;
  },

  async removeModel(placeId) {
    models.delete(placeId);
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
    models.delete(id);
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
    return attachTo(lib, itemId, kind, files);
  },

  async openLink(url) {
    window.open(url, "_blank", "noopener");
  },

  async removeAttachment(id) {
    return removeFrom(lib, id);
  },

  async openAttachment(id) {
    const file = lib.items.flatMap((i) => [...i.photos, ...i.files]).find((a) => a.id === id);
    if (file) window.open(file.path, "_blank");
  },

  async search(query) {
    return search(lib, query);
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
    const at = (e: DragEvent) => ({ x: e.clientX, y: e.clientY });
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      if (depth++ === 0) handlers.over([], at(e));
    };
    const over = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      handlers.move?.(at(e));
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
      const dropped = [...(e.dataTransfer?.files ?? [])];
      for (const f of dropped) if (isModelFile(f.name)) modelFiles.set(f.name, f);
      handlers.drop(
        dropped.map((f) => f.name),
        at(e),
      );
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

  async keyStore() {
    return previewKeyStore();
  },

  async turnOnAssistant(provider, model, key) {
    if (key) ai.settings.keys[provider] = { hint: `${key.slice(0, 8)}…${key.slice(-4)}`, kept: previewKeyStore() };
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

  async vaultStatus() {
    return vault.status();
  },

  async createVault(passphrase) {
    if (vault.setUp) throw "This library already has a vault.";
    vault.checkPassphrase(passphrase);
    await pause(600);
    Object.assign(vault, { setUp: true, open: true, passphrase });
    vault.changed();
    return vault.newRecoveryKey();
  },

  async unlockVault(how) {
    if (!vault.setUp) throw "There's no vault yet.";
    await pause(500);
    if ("passphrase" in how) {
      const fits = vault.passphrase === null ? [...how.passphrase].length >= 8 : how.passphrase === vault.passphrase;
      if (!fits) throw "That passphrase doesn't open the vault.";
    } else if (how.recoveryKey.replace(/[\s-]/g, "").toUpperCase() !== vault.recovery.replace(/-/g, "")) {
      throw "That recovery key doesn't open the vault.";
    }
    vault.open = true;
    vault.changed();
    return vault.status();
  },

  async unlockVaultWithDevice() {
    if (!vault.device) throw "This computer isn't set up to open the vault.";
    await pause(1400);
    vault.open = true;
    vault.changed();
    return vault.status();
  },

  async lockVault() {
    if (!vault.open) return;
    vault.open = false;
    vault.changed();
  },

  async touchVault() {},

  async vaultItems(filter = {}) {
    vault.check();
    const inside = filter.placeId ? new Set(box.subtree(filter.placeId)) : null;
    return box.items
      .filter((i) => !inside || (i.placeId !== null && inside.has(i.placeId)))
      .sort(box.byName)
      .map((i) => box.summary(i));
  },

  async vaultItem(id) {
    vault.check();
    return box.detail(id);
  },

  async vaultSearch(query) {
    vault.check();
    return search(box, query).items;
  },

  async vaultPlaces() {
    vault.check();
    return box.treeOrder().map((id) => box.place(id));
  },

  async createVaultItem(input) {
    vault.check();
    const created = now();
    const item: ItemRow = { ...box.clean(input), id: newId(), createdAt: created, updatedAt: created, photos: [], files: [] };
    box.items.push(item);
    return box.detail(item.id);
  },

  async updateVaultItem(id, input) {
    vault.check();
    Object.assign(box.find(id), box.clean(input), { updatedAt: now() });
    return box.detail(id);
  },

  async deleteVaultItem(id) {
    vault.check();
    box.find(id);
    box.items = box.items.filter((i) => i.id !== id);
  },

  async attachToVault(itemId, kind, files) {
    vault.check();
    return attachTo(box, itemId, kind, files);
  },

  async removeVaultAttachment(id) {
    vault.check();
    return removeFrom(box, id);
  },

  async openVaultAttachment(id) {
    vault.check();
    const file = box.items.flatMap((i) => [...i.photos, ...i.files]).find((a) => a.id === id);
    if (file) window.open(file.path, "_blank");
  },

  async moveIntoVault(itemId) {
    vault.check();
    const item = lib.find(itemId);
    lib.items = lib.items.filter((i) => i.id !== itemId);
    const moved = { ...item, id: newId(), updatedAt: now() };
    box.items.push(moved);
    return moved.id;
  },

  async moveOutOfVault(id) {
    vault.check();
    const item = box.find(id);
    box.items = box.items.filter((i) => i.id !== id);
    const moved = { ...item, id: newId(), updatedAt: now() };
    lib.items.push(moved);
    return moved.id;
  },

  async setVaultPassphrase(passphrase) {
    vault.check();
    vault.checkPassphrase(passphrase);
    await pause(400);
    vault.passphrase = passphrase;
  },

  async renewVaultRecoveryKey() {
    vault.check();
    await pause(400);
    return vault.newRecoveryKey();
  },

  async setVaultDevice(on) {
    vault.check();
    if (on) await pause(1200);
    vault.device = on;
    return vault.status();
  },

  async setVaultSettings(settings) {
    if (settings.lockAfter < 1 || settings.lockAfter > 60) throw "The vault locks itself after 1 to 60 minutes.";
    vault.settings = { ...settings };
    return vault.status();
  },

  async deleteVault() {
    Object.assign(vault, { setUp: false, open: false, passphrase: null, recovery: "", device: false });
    box.items = [];
    vault.changed();
  },

  onVaultChanged(callback) {
    vault.listeners.add(callback);
    return () => vault.listeners.delete(callback);
  },

  async aiApps() {
    return structuredClone(aiApps);
  },

  async setAiApps(on) {
    aiApps.on = on;
    return structuredClone(aiApps);
  },
};
