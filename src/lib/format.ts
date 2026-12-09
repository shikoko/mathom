// How numbers, dates and places read in the UI. Formatting follows the
// system's language unless a locale is passed (tests pass one).

import type { Crumb } from "./api";

const DAY = 86_400_000;

/** Days the "ending soon" lists look ahead. Matches the core. */
export const ENDING_SOON_DAYS = 90;

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "A", "A and B", "A, B and C", or "A, B and 2 more" past `max` names. */
export function nameList(names: string[], max = 3): string {
  const shown = names.length > max ? [...names.slice(0, max - 1), `${names.length - max + 1} more`] : names;
  if (shown.length < 2) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

export function money(cents: number | null, currency: string, locale?: string): string {
  if (cents === null) return "";
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/** Reads "1499", "1,499.50", "1.499,50" or "12,5" as cents. Null when blank, NaN when unreadable. */
export function parseMoney(text: string): number | null {
  const raw = text.replace(/[\s '€$£¥]/g, "").replace(/[A-Za-z]{3}$/, "");
  if (raw === "") return null;
  if (!/^\d[\d.,]*$/.test(raw)) return NaN;
  const lastSep = Math.max(raw.lastIndexOf("."), raw.lastIndexOf(","));
  let units = raw;
  let fraction = "";
  // A final separator followed by one or two digits is the decimal point.
  if (lastSep >= 0 && raw.length - lastSep - 1 <= 2) {
    units = raw.slice(0, lastSep);
    fraction = raw.slice(lastSep + 1);
  }
  units = units.replace(/[.,]/g, "");
  return Number(units || "0") * 100 + Number(fraction.padEnd(2, "0") || "0");
}

/** Cents as the plain number a price field shows, like "1499" or "12.50". */
export function moneyInput(cents: number | null): string {
  if (cents === null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** A 'YYYY-MM-DD' date at local midnight. */
export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function daysUntil(iso: string, today = new Date()): number {
  return Math.round((parseDate(iso).getTime() - startOfDay(today).getTime()) / DAY);
}

/** "12 Feb 2024" in English; follows the system's language. */
export function shortDate(iso: string, locale?: string): string {
  return parseDate(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

export function monthYear(iso: string, locale?: string): string {
  return parseDate(iso).toLocaleDateString(locale, { month: "short", year: "numeric" });
}

/** "Tuesday, 8 December" in English. */
export function longToday(today = new Date(), locale?: string): string {
  return today.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
}

/** When something was added: "Today", "Yesterday", "2 Dec", or "2 Dec 2025" for older years. */
export function addedLabel(timestamp: string, today = new Date(), locale?: string): string {
  const added = new Date(timestamp);
  const days = Math.round((startOfDay(today).getTime() - startOfDay(added).getTime()) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const sameYear = added.getFullYear() === today.getFullYear();
  return added.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  });
}

/** How long ago something happened, from `then` and `now` in milliseconds: "just now",
 *  "5 minutes ago", "2 hours ago". */
export function ago(then: number, now = Date.now()): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${plural(hours, "hour")} ago`;
  return `${plural(Math.floor(hours / 24), "day")} ago`;
}

/** A short countdown: weeks from two weeks out, days before that. */
export function countdown(days: number): { value: string; unit: string } {
  if (days >= 14) return { value: String(Math.round(days / 7)), unit: "wk" };
  if (days === 0) return { value: "0", unit: "days" };
  return { value: String(days), unit: days === 1 ? "day" : "days" };
}

export type WarrantyState = "none" | "expired" | "soon" | "active";

export interface WarrantyStatus {
  state: WarrantyState;
  /** Days left; negative once it has ended. */
  days: number;
  /** For lists: "9 wk left", "Feb 2027", "Expired" or "None". */
  label: string;
}

export function warranty(iso: string | null, today = new Date(), locale?: string): WarrantyStatus {
  if (!iso) return { state: "none", days: 0, label: "None" };
  const days = daysUntil(iso, today);
  if (days < 0) return { state: "expired", days, label: "Expired" };
  if (days <= ENDING_SOON_DAYS) {
    const { value, unit } = countdown(days);
    return { state: "soon", days, label: days === 0 ? "Ends today" : `${value} ${unit} left` };
  }
  return { state: "active", days, label: monthYear(iso, locale) };
}

/** Where something is, without the home: "Office › Bookshelf › Camera bag". */
export function placeLabel(path: Crumb[], empty = "No place yet"): string {
  // Levels are left out unless the place is a level: "Office › Desk", not
  // "Ground floor › Office › Desk".
  const names = path
    .filter((c, i) => c.kind !== "home" && (c.kind !== "level" || i === path.length - 1))
    .map((c) => c.name);
  return names.length ? names.join(" › ") : empty;
}

export function levelName(path: Crumb[]): string | null {
  return path.find((c) => c.kind === "level")?.name ?? null;
}

/** The part of a path below its room: "Bookshelf › Camera bag", or "" when it's the room itself. */
export function withinRoom(path: Crumb[]): string {
  const room = path.findIndex((c) => c.kind === "room");
  return path
    .slice(room + 1)
    .map((c) => c.name)
    .join(" › ");
}

export function roomName(path: Crumb[]): string | null {
  return path.find((c) => c.kind === "room")?.name ?? null;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
