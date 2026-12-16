// AI apps in the preview: off, with the path an installed copy would have.
// With ?aichanges before the #, AI apps and Changes start on and "Claude"
// makes four changes a moment after the app opens, as it would through
// `mathom mcp`; ?aichanges=done starts with them made, and with an older
// batch from Cursor. Undo works as in the app (crates/core/src/ai_changes).

import { os } from "../../platform";
import type { AiApps, AiChange, Api, ChangeKind, FieldChange, Item, ItemInput, Renewal, RenewalInput } from "../types";
import { isoDate, newId, now, type Library } from "./library";

type AiAppCalls = Pick<
  Api,
  "aiApps" | "setAiApps" | "setAiChanges" | "onLibraryChanged" | "aiChanges" | "undoAiChange" | "undoAiBatch"
>;

type Ask =
  | { add: ItemInput }
  | { change: string; to: (item: Item) => Partial<ItemInput> }
  | { renewal: (lib: Library) => RenewalInput };

/** A change as kept: what undo needs, besides what's shown. */
interface Kept extends AiChange {
  before: ItemInput | null;
  stamp: string;
  wasStamp: string | null;
}

const played = new URLSearchParams(location.search).get("aichanges");

export function aiAppsIn(lib: Library, api: () => Api): AiAppCalls {
  const aiApps: AiApps = {
    on: played !== null,
    changes: played !== null,
    command: {
      mac: "/Applications/Mathom.app/Contents/MacOS/mathom",
      windows: "C:\\Users\\you\\AppData\\Local\\Mathom\\mathom.exe",
      linux: "/home/you/Applications/Mathom.AppImage",
    }[os],
    args: ["mcp"],
    env: {},
    warning: null,
  };
  const kept: Kept[] = [];
  const listeners = new Set<() => void>();
  const place = (path: string) => {
    const names = path.split("/");
    return lib.places.find((p) => p.name === names.at(-1) && lib.path(p.id).some((c) => c.name === names[0]))!.id;
  };
  const itemNamed = (name: string) => lib.items.find((i) => i.name === name)!;

  async function make(app: string, why: string, ask: Ask, madeAt = now()) {
    const calls = api();
    let change: Omit<Kept, "id" | "app" | "batch" | "why" | "undone" | "madeAt" | "undoneAt">;
    if ("add" in ask) {
      const item = await calls.createItem(ask.add);
      change = { ...fromItem("add_item", item), fields: added(item, lib), before: null, wasStamp: null };
    } else if ("change" in ask) {
      const was = await calls.item(ask.change);
      const before = inputOf(was);
      const after = await calls.updateItem(ask.change, { ...before, ...ask.to(was) });
      const fields = changed(was, after, lib);
      const kind = fields.every((f) => f.label === "Place") ? "move_item" : "edit_item";
      change = { ...fromItem(kind, after), fields, wasPlaceId: was.placeId, before, wasStamp: was.updatedAt };
    } else {
      const renewal = await calls.createRenewal(ask.renewal(lib));
      const placeId = renewal.placeId ?? lib.items.find((i) => i.id === renewal.itemId)?.placeId ?? null;
      change = {
        kind: "add_renewal",
        targetId: renewal.id,
        name: renewal.name,
        fields: renewalWords(renewal),
        placeId,
        wasPlaceId: null,
        before: null,
        stamp: "",
        wasStamp: null,
      };
    }
    const last = kept.find((k) => k.app === app);
    const batch = last && Date.parse(madeAt) - Date.parse(last.madeAt) < 10 * 60_000 ? last.batch : newId();
    kept.unshift({ ...change, id: newId(), app, batch, why, undone: false, madeAt, undoneAt: null });
  }

  async function undo(id: string): Promise<AiChange> {
    const change = kept.find((k) => k.id === id);
    if (!change) throw "That change doesn't exist any more.";
    if (change.undone) throw "That's undone already.";
    const calls = api();
    if (change.kind === "add_renewal") {
      if (!(await calls.renewals()).some((r) => r.id === change.targetId)) throw `${change.name} isn't there any more.`;
      await calls.deleteRenewal(change.targetId);
    } else {
      const item = lib.items.find((i) => i.id === change.targetId);
      if (!item) throw `${change.name} isn't there any more.`;
      if (item.updatedAt !== change.stamp) {
        const again = kept.some((k) => k.targetId === change.targetId && !k.undone && k.madeAt > change.madeAt);
        throw again
          ? `${change.name} was changed again after this. Undo that first.`
          : `${change.name} has been changed since, so undoing this would lose that. Change it back by hand.`;
      }
      if (change.kind === "add_item") await calls.deleteItem(change.targetId);
      else {
        await calls.updateItem(change.targetId, change.before!);
        item.updatedAt = change.wasStamp!;
      }
    }
    Object.assign(change, { undone: true, undoneAt: now() });
    return shown(change);
  }

  // Claude's four changes, and an older batch from Cursor.
  async function play(done: boolean) {
    const today = new Date();
    if (done) {
      const before = new Date(today.getTime() - 3 * 86_400_000).toISOString();
      await make("Cursor", "It's on your desk and you use it for work.", tagWork("Over-ear headphones"), before);
      await make("Cursor", "You use it for calls.", tagWork("Smartphone"), before);
      await undo(kept[0].id);
    }
    const asks = claude(today);
    for (const [why, ask] of asks) {
      if (!done) await new Promise((r) => setTimeout(r, asks[0][1] === ask ? 2500 : 1400));
      await make("Claude", why, ask);
      if (!done) for (const listener of listeners) listener();
    }
  }

  const tagWork = (name: string): Ask => ({
    change: itemNamed(name).id,
    to: (item) => ({ tags: [...item.tags, "Work"] }),
  });

  function claude(today: Date): [string, Ask][] {
    const march = new Date(today.getFullYear() + (today.getMonth() >= 2 ? 1 : 0), 2, 3);
    return [
      [
        "You moved it to the bedroom wardrobe.",
        { change: itemNamed("Projector").id, to: () => ({ placeId: place("Bedroom/Wardrobe") }) },
      ],
      [
        "You bought it today and put it in the tools box.",
        {
          add: {
            ...blank("Laser measure"),
            placeId: place("Garage/Tools box"),
            priceCents: 8900,
            purchasedOn: isoDate(today),
            purchasedFrom: "Hardware shop",
            tags: ["Tools"],
          },
        },
      ],
      [
        "You registered it, so the warranty runs two more years.",
        { change: itemNamed("Cordless drill").id, to: (item) => ({ warrantyUntil: yearsOn(item.warrantyUntil, 2) }) },
      ],
      [
        "It renews every 3 March.",
        {
          renewal: () => ({
            name: "Bike insurance",
            kind: "insurance",
            date: isoDate(march),
            verb: "renews",
            every: { n: 1, unit: "year" },
            remindDays: 30,
            placeId: null,
            itemId: itemNamed("Road bike").id,
            note: null,
          }),
        },
      ],
    ];
  }

  let started: Promise<void> | null = null;
  const start = () => (started ??= played === null ? Promise.resolve() : play(played === "done"));

  return {
    async aiApps() {
      return structuredClone(aiApps);
    },
    async setAiApps(on) {
      aiApps.on = on;
      return structuredClone(aiApps);
    },
    async setAiChanges(on) {
      aiApps.changes = on;
      return structuredClone(aiApps);
    },
    onLibraryChanged(callback) {
      listeners.add(callback);
      void start();
      return () => listeners.delete(callback);
    },
    async aiChanges() {
      if (played === "done") await start();
      return kept.map(shown);
    },
    undoAiChange: undo,
    async undoAiBatch(batch) {
      const left = kept.filter((k) => k.batch === batch && !k.undone);
      if (!left.length) throw "There's nothing left to undo there.";
      const done = { undone: 0, refused: [] as string[] };
      for (const change of left) {
        try {
          await undo(change.id);
          done.undone++;
        } catch (reason) {
          done.refused.push(String(reason));
        }
      }
      return done;
    },
  };
}

function shown({ before: _b, stamp: _s, wasStamp: _w, ...change }: Kept): AiChange {
  return structuredClone(change);
}

function fromItem(kind: ChangeKind, item: Item) {
  return { kind, targetId: item.id, name: item.name, placeId: item.placeId, wasPlaceId: null, stamp: item.updatedAt };
}

function blank(name: string): ItemInput {
  return {
    name,
    placeId: null,
    priceCents: null,
    currency: null,
    purchasedOn: null,
    purchasedFrom: null,
    serial: null,
    warrantyUntil: null,
    notes: null,
    tags: [],
    fields: [],
  };
}

function inputOf(item: Item): ItemInput {
  const { name, placeId, priceCents, currency, purchasedOn, purchasedFrom, serial, warrantyUntil, notes, tags, fields } =
    item;
  return { name, placeId, priceCents, currency, purchasedOn, purchasedFrom, serial, warrantyUntil, notes, tags, fields };
}

function yearsOn(iso: string | null, years: number): string {
  const date = iso ? new Date(`${iso}T12:00:00`) : new Date();
  date.setFullYear(date.getFullYear() + years);
  return isoDate(date);
}

// What a change did, in the core's words (crates/core/src/ai_changes/fields.rs).
function words(item: Item, lib: Library): [string, string | null][] {
  const path = lib.path(item.placeId);
  const names = path.filter((c, i) => c.kind !== "home" && (c.kind !== "level" || i === path.length - 1));
  const money = item.priceCents === null ? null : `${(item.priceCents / 100).toFixed(2)} ${item.currency ?? lib.currency}`;
  return [
    ["Place", names.length ? names.map((c) => c.name).join(" › ") : null],
    ["Price", money],
    ["Bought", item.purchasedOn],
    ["From", item.purchasedFrom],
    ["Serial", item.serial],
    ["Warranty until", item.warrantyUntil],
    ["Tags", item.tags.length ? item.tags.join(", ") : null],
    ["Notes", item.notes],
  ];
}

function added(item: Item, lib: Library): FieldChange[] {
  return words(item, lib).flatMap(([label, after]) => (after ? [{ label, before: null, after }] : []));
}

function changed(was: Item, now: Item, lib: Library): FieldChange[] {
  const before = new Map(words(was, lib));
  const name = was.name === now.name ? [] : [{ label: "Name", before: was.name, after: now.name }];
  const fields = words(now, lib).flatMap(([label, after]) =>
    before.get(label) === after ? [] : [{ label, before: before.get(label) ?? null, after }],
  );
  return [...name, ...fields];
}

function renewalWords(r: Renewal): FieldChange[] {
  const every = r.every && (r.every.n === 1 ? `Every ${r.every.unit}` : `Every ${r.every.n} ${r.every.unit}s`);
  const verb = { ends: "Ends", renews: "Renews", due: "Due" }[r.verb];
  const remind = r.remindDays === 0 ? "On the day" : r.remindDays === 1 ? "1 day before" : `${r.remindDays} days before`;
  const pairs: [string, string | null][] = [
    [verb, r.date],
    ["Comes round", every],
    ["Reminds", remind],
    ["For", r.itemName],
  ];
  return pairs.flatMap(([label, after]) => (after ? [{ label, before: null, after }] : []));
}
