// Renewals in the browser preview: a few kept in memory, with dates counted
// from today so every countdown reads the same any day, and the warranties
// on the sample items, as the core lists them (crates/core/src/renewals).

import type {
  Api,
  Every,
  PickedFile,
  ReminderSettings,
  Renewal,
  RenewalFile,
  RenewalInput,
  RenewalKind,
  RenewalVerb,
} from "../types";
import { nextDate } from "../../renewals/model";
import { isoDate, newId, type Library } from "./library";

type RenewalCalls = Pick<
  Api,
  | "renewals"
  | "createRenewal"
  | "updateRenewal"
  | "deleteRenewal"
  | "renew"
  | "snoozeRenewal"
  | "addRenewalFiles"
  | "removeRenewalFile"
  | "openRenewalFile"
  | "reminderSettings"
  | "setReminderSettings"
  | "testReminder"
  | "saveCalendar"
  | "startAtSignIn"
  | "setStartAtSignIn"
  | "onOpenRenewals"
>;

/** What the core keeps: everything but what it works out when listing. */
interface Row extends RenewalInput {
  id: string;
  renewedOn: string | null;
  snoozedUntil: string | null;
  files: RenewalFile[];
}

/** An id for a warranty kept on an item (FROM_ITEM in the core). */
const FROM_ITEM = "item:";
/** Warranties that ended up to this many days ago still show. */
const WARRANTY_SHOWN_DAYS = 30;

const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return isoDate(d);
};

type Seed = [
  name: string,
  kind: RenewalKind,
  inDays: number,
  verb: RenewalVerb,
  every: string | null,
  remind: number,
  kept: string | null,
  extra?: { item?: string; note?: string; renewedDaysAgo?: number; files?: string[] },
];

const yearly = "1 year";
const SEEDS: Seed[] = [
  ["Smoke alarm batteries", "home", -4, "due", yearly, 14, "Hallway", {
    note: "Three alarms: hallway, kitchen, bedroom. 9V batteries.",
  }],
  ["Home insurance", "insurance", 9, "renews", yearly, 30, "Office/Bookshelf", {
    note: "Renews by itself unless you tell them by the day before.",
    files: ["Policy schedule 2026.pdf", "Contents list.xlsx"],
  }],
  ["Cloud storage", "subscriptions", 12, "renews", "1 month", 3, null],
  ["Car inspection", "car", 23, "due", "2 year", 30, "Hallway/Closet"],
  ["Music streaming", "subscriptions", 27, "renews", "1 month", 3, null, { renewedDaysAgo: 3 }],
  ["Descale the espresso machine", "home", 31, "due", "3 month", 7, "Kitchen/Counter", {
    item: "Espresso machine",
  }],
  ["Passport", "documents", 64, "ends", "10 year", 90, "Office/Desk", {
    note: "New ones can take a few weeks. Some countries want 6 months left to let you in.",
    files: ["Passport scan.pdf"],
  }],
  ["Boiler service", "home", 78, "due", yearly, 30, "Kitchen"],
  ["Fridge water filter", "home", 104, "due", "6 month", 7, "Kitchen/Pantry"],
  ["Car insurance", "insurance", 141, "renews", yearly, 30, "Hallway/Closet"],
  ["Bike service", "home", 170, "due", yearly, 14, "Garage/Wall rack", { item: "Road bike" }],
  ["Domain name", "subscriptions", 212, "renews", yearly, 30, null],
  ["ID card", "documents", 820, "ends", "10 year", 60, "Bedroom/Wardrobe"],
  ["Driving licence", "documents", 1460, "ends", "10 year", 60, null, { note: "In your wallet." }],
];

function seed(lib: Library): Row[] {
  // A fresh library, like `?empty`, has no renewals yet.
  if (!lib.items.length) return [];
  const placeAt = (path: string) => {
    let parent: string | null = lib.places[0]?.id ?? null;
    for (const name of path.split("/")) {
      parent = lib.children(parent).find((p) => p.name === name)?.id ?? null;
      if (!parent) return null;
    }
    return parent;
  };
  return SEEDS.map(([name, kind, inDays, verb, every, remind, kept, extra = {}]) => {
    const [n, unit] = every?.split(" ") ?? [];
    return {
      id: newId(),
      name,
      kind,
      date: day(inDays),
      verb,
      every: every ? { n: Number(n), unit: unit as Every["unit"] } : null,
      remindDays: remind,
      placeId: kept ? placeAt(kept) : null,
      itemId: extra.item ? (lib.items.find((i) => i.name === extra.item)?.id ?? null) : null,
      note: extra.note ?? null,
      renewedOn: extra.renewedDaysAgo == null ? null : day(-extra.renewedDaysAgo),
      snoozedUntil: null,
      files: (extra.files ?? []).map((fileName) => stored(fileName, "", 182_000)),
    };
  });
}

/** A file as the core keeps it with a renewal; `path` is where the preview opens it from. */
function stored(fileName: string, path: string, size: number, mime: string | null = null): RenewalFile {
  const label = /receipt|invoice/i.test(fileName) ? "Receipt" : null;
  return { id: newId(), label, fileName, path, mime, size, onItem: false };
}

/**
 * Renewals kept in `lib`. `picked` finds a file picked in the preview by its
 * path; `attach` puts files on an item, for a warranty kept on its item.
 */
export function renewalsIn(
  lib: Library,
  picked: (path: string) => File | undefined = () => undefined,
  attach: (itemId: string, files: PickedFile[]) => void = () => {},
): RenewalCalls {
  let rows: Row[] | null = null;
  const own = () => (rows ??= seed(lib));
  let settings: ReminderSettings = { notify: true, at: "09:00", again: [7, 0], keepRunning: false };
  let signIn = false;

  const shown = (row: Row, today: string): Renewal => {
    let date = row.date;
    // One that renews by itself has done so: it shows its next date.
    if (row.verb === "renews" && row.every) while (date < today) date = nextDate(date, row.every);
    const item = row.itemId ? lib.items.find((i) => i.id === row.itemId) : undefined;
    return {
      ...row,
      date,
      placePath: lib.path(row.placeId),
      itemName: item?.name ?? null,
      fromItem: false,
    };
  };

  const list = (): Renewal[] => {
    const today = day(0);
    const since = day(-WARRANTY_SHOWN_DAYS);
    const warranties = lib.items
      .filter((i) => i.warrantyUntil && i.warrantyUntil >= since)
      .map(
        (i): Renewal => ({
          id: `${FROM_ITEM}${i.id}`,
          name: `${i.name} warranty`,
          kind: "warranties",
          date: i.warrantyUntil!,
          verb: "ends",
          every: null,
          remindDays: 30,
          placeId: i.placeId,
          placePath: lib.path(i.placeId),
          itemId: i.id,
          itemName: i.name,
          note: null,
          renewedOn: null,
          snoozedUntil: null,
          fromItem: true,
          files: i.files.map((a) => ({ ...stored(a.fileName, a.path, a.size, a.mime), id: a.id, onItem: true })),
        }),
      );
    return [...own().map((r) => shown(r, today)), ...warranties].sort(
      (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name),
    );
  };

  const find = (id: string) => {
    const found = list().find((r) => r.id === id);
    if (!found) throw "That renewal doesn't exist any more.";
    return found;
  };

  const checked = (input: RenewalInput): RenewalInput => {
    const name = input.name.trim();
    if (!name) throw "Give it a name, like Passport.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date.trim())) throw "The date should look like 2027-02-12.";
    if (input.every && input.every.n < 1) throw "It can't come round every 0 months.";
    if (input.placeId) lib.row(input.placeId);
    return { ...input, name, date: input.date.trim(), note: input.note?.trim() || null };
  };

  const ownRow = (id: string) => {
    if (id.startsWith(FROM_ITEM)) throw "A warranty is changed on its item's page.";
    const row = own().find((r) => r.id === id);
    if (!row) throw "That renewal doesn't exist any more.";
    return row;
  };

  return {
    async renewals() {
      return list();
    },

    async createRenewal(input) {
      const row: Row = { ...checked(input), id: newId(), renewedOn: null, snoozedUntil: null, files: [] };
      own().push(row);
      return find(row.id);
    },

    async updateRenewal(id, input) {
      Object.assign(ownRow(id), checked(input));
      return find(id);
    },

    async deleteRenewal(id) {
      ownRow(id);
      rows = own().filter((r) => r.id !== id);
    },

    async renew(id, date) {
      const current = find(id);
      const next = date?.trim() || (current.every ? nextDate(current.date, current.every) : null);
      if (!next) throw "Say when the new one ends.";
      if (id.startsWith(FROM_ITEM)) {
        const item = lib.items.find((i) => `${FROM_ITEM}${i.id}` === id);
        if (item) item.warrantyUntil = next;
      } else {
        Object.assign(ownRow(id), { date: next, renewedOn: day(0), snoozedUntil: null });
      }
      return find(id);
    },

    async snoozeRenewal(id, until) {
      ownRow(id).snoozedUntil = until;
      return find(id);
    },

    async addRenewalFiles(id, files) {
      if (id.startsWith(FROM_ITEM)) {
        attach(id.slice(FROM_ITEM.length), files);
        return find(id);
      }
      const row = ownRow(id);
      for (const { path, name } of files) {
        const file = picked(path);
        row.files.push(stored(name, path, file?.size ?? 0, file?.type || null));
      }
      return find(id);
    },

    async removeRenewalFile(id, fileId) {
      if (id.startsWith(FROM_ITEM)) throw "A warranty's files are removed on its item's page.";
      const row = ownRow(id);
      row.files = row.files.filter((f) => f.id !== fileId);
      return find(id);
    },

    async openRenewalFile(id, fileId) {
      const file = find(id).files.find((f) => f.id === fileId);
      if (file?.path) window.open(file.path, "_blank");
    },

    async reminderSettings() {
      return { ...settings };
    },

    async setReminderSettings(next) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.at)) throw "The time should look like 09:00.";
      const again = [...new Set(next.again)].sort((a, b) => b - a);
      settings = { ...next, again };
      return { ...settings };
    },

    async testReminder() {},

    async saveCalendar() {
      return "MATHOM renewals.ics";
    },

    async startAtSignIn() {
      return signIn;
    },

    async setStartAtSignIn(on) {
      signIn = on;
      return signIn;
    },

    onOpenRenewals: () => () => {},
  };
}
