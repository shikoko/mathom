// What a renewal is to the screens: how close it is, what to call that, and
// what the board says beside it. The renewals themselves come from the core
// (crates/core/src/renewals).

import type { Every, Renewal, RenewalKind } from "../api";
import { daysUntil, isoDate, parseDate } from "../format";

export const KINDS: { id: RenewalKind; name: string; one: string }[] = [
  { id: "documents", name: "Documents", one: "Document" },
  { id: "insurance", name: "Insurance", one: "Insurance" },
  { id: "subscriptions", name: "Subscriptions", one: "Subscription" },
  { id: "car", name: "Car", one: "Car" },
  { id: "home", name: "Home care", one: "Home care" },
  { id: "warranties", name: "Warranties", one: "Warranty" },
];

export const kindName = (kind: RenewalKind) => KINDS.find((k) => k.id === kind)?.one ?? kind;

/**
 * Where a renewal stands today. Overdue: its day has gone and it still needs
 * doing. Now: inside its reminder window. Soon: within 90 days. Snoozed: put
 * off for a while. Renewed: dealt with in the last two weeks. Ended: a
 * warranty that has run out, which there's nothing to do about.
 */
export type State = "overdue" | "now" | "snoozed" | "soon" | "later" | "renewed" | "ended";

/** How long one shows as just renewed. */
export const FRESH_DAYS = 14;
/** How far ahead counts as soon. */
export const SOON_DAYS = 90;

export function stateOf(r: Renewal, today = new Date()): State {
  if (r.renewedOn && -daysUntil(r.renewedOn, today) <= FRESH_DAYS) return "renewed";
  const days = daysUntil(r.date, today);
  if (days < 0 && r.fromItem) return "ended";
  const due = days <= r.remindDays;
  if (due && r.snoozedUntil && daysUntil(r.snoozedUntil, today) > 0) return "snoozed";
  if (days < 0) return "overdue";
  if (due) return "now";
  return days <= SOON_DAYS ? "soon" : "later";
}

/** Whether it needs you: overdue, or inside its reminder window. */
export function needsYou(r: Renewal, today = new Date()): boolean {
  const state = stateOf(r, today);
  return state === "overdue" || state === "now";
}

/** Soonest first. Ones just renewed or ended go after the rest. */
export function byDate(list: Renewal[], today = new Date()): Renewal[] {
  const last = (r: Renewal) => ["renewed", "ended"].includes(stateOf(r, today));
  return [...list].sort(
    (a, b) => Number(last(a)) - Number(last(b)) || a.date.localeCompare(b.date) || a.name.localeCompare(b.name),
  );
}

/** A count of days in the unit that reads best: 9 days, 9 weeks, 5 months, 4 years. Like `when` in the app's Rust. */
export function span(days: number): { value: number; unit: "day" | "week" | "month" | "year" } {
  const n = Math.abs(days);
  if (n < 14) return { value: n, unit: "day" };
  if (n < 120) return { value: Math.floor((n + 3) / 7), unit: "week" };
  if (n < 730) return { value: Math.floor((n * 10 + 152) / 304), unit: "month" };
  return { value: Math.floor((n + 182) / 365), unit: "year" };
}

const SHORT = { day: "DAY", week: "WK", month: "MO", year: "YR" } as const;

/** For the board's In column: "9 DAYS", "6 WK", "-4 DAYS". */
export function shortSpan(days: number): string {
  const { value, unit } = span(days);
  const word = unit === "day" ? (value === 1 ? "DAY" : "DAYS") : SHORT[unit];
  return `${days < 0 ? "-" : ""}${value} ${word}`;
}

/** For a small space: "9d", "6w", "5mo", "4y", "-4d". */
export function tinySpan(days: number): string {
  const { value, unit } = span(days);
  return `${days < 0 ? "-" : ""}${value}${{ day: "d", week: "w", month: "mo", year: "y" }[unit]}`;
}

/** "in 9 days", "tomorrow", "4 days ago". */
export function when(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const { value, unit } = span(days);
  const words = `${value} ${unit}${value === 1 ? "" : "s"}`;
  return days < 0 ? `${words} ago` : `in ${words}`;
}

/** "Ends in 9 days", "Renews tomorrow", "Was due 4 days ago". */
export function sentence(r: Renewal, today = new Date()): string {
  const days = daysUntil(r.date, today);
  const gone = days < 0;
  const verb = {
    ends: gone ? "Ended" : "Ends",
    renews: gone ? "Renewed" : "Renews",
    due: gone ? "Was due" : "Due",
  }[r.verb];
  return `${verb} ${when(days)}`;
}

/** What it does on the day, for the form and the panel. */
export const VERBS: { id: Renewal["verb"]; name: string; hint: string }[] = [
  { id: "ends", name: "Ends", hint: "Stops being valid unless you renew it, like a passport." },
  { id: "renews", name: "Renews by itself", hint: "Carries on unless you stop it, like a policy." },
  { id: "due", name: "Is due", hint: "Something to do, like a service." },
];

export function everyText(every: Every | null): string {
  if (!every) return "Once";
  if (every.n === 1) return every.unit === "year" ? "Every year" : "Every month";
  return `Every ${every.n} ${every.unit}s`;
}

/** The date after `date`, when it comes round `every`: the same day, or the month's last. Like next_date in the core. */
export function nextDate(date: string, every: Every): string {
  const [y, m, d] = date.split("-").map(Number);
  const months = every.unit === "year" ? every.n * 12 : every.n;
  const next = new Date(y, m - 1 + months, 1);
  const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(d, last));
  return isoDate(next);
}

/** The days it comes round on, from its next date until `days` from today. */
export function datesAhead(r: Renewal, days: number, today = new Date()): string[] {
  const out = [r.date];
  if (!r.every) return out;
  for (let i = 0; i < 400; i++) {
    const next = nextDate(out[out.length - 1], r.every);
    if (daysUntil(next, today) > days) break;
    out.push(next);
  }
  return out;
}

/** The day reminders start. */
export function remindFrom(r: Renewal): string {
  const d = parseDate(r.date);
  d.setDate(d.getDate() - r.remindDays);
  return isoDate(d);
}

/** The word on the button that says it's dealt with. */
export function doneWord(r: Renewal): string {
  if (r.fromItem) return "Extended";
  return { ends: "Renewed", renews: "Checked", due: "Done" }[r.verb];
}

/** Whether saying it's dealt with needs a new date: a one-off, or a warranty. */
export const needsNewDate = (r: Renewal) => r.fromItem || !r.every;

/** What a departures board says beside it: what to do, in capitals. */
export function remark(r: Renewal, today = new Date()): string {
  switch (stateOf(r, today)) {
    case "overdue":
      return "OVERDUE";
    case "renewed":
      return { ends: "RENEWED", renews: "CHECKED", due: "DONE" }[r.verb];
    case "now":
      return { ends: "RENEW NOW", renews: "CHECK NOW", due: "DUE NOW" }[r.verb];
    case "snoozed":
      return "SNOOZED";
    case "ended":
      return "ENDED";
    default:
      return "ON TIME";
  }
}

/** "12 FEB": a date for a column. */
export function dayMonth(iso: string, locale?: string): string {
  return parseDate(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

/** Where its paper is kept on the plan: the room, and the furniture in it. */
export function whereKept(r: Renewal): { roomId: string | null; furnitureId: string | null } {
  return {
    roomId: r.placePath.find((c) => c.kind === "room")?.id ?? null,
    furnitureId: r.placePath.find((c) => c.kind === "furniture")?.id ?? null,
  };
}

/** A day so many days from today, 'YYYY-MM-DD'. */
export function dayFrom(days: number, today = new Date()): string {
  return isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
}
