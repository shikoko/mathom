// What AI apps changed, in words for Activity and its toasts: changes put
// into batches, a line for each, dates as people read them.

import type { AiChange, ChangeKind } from "../api";
import { addedLabel, shortDate } from "../format";

/** Changes an app made close together, which undo together. */
export interface Batch {
  id: string;
  app: string;
  /** As they were made, first to last. */
  changes: AiChange[];
  /** When the first and last were made. */
  first: string;
  last: string;
  /** How many aren't undone. */
  left: number;
}

/** The tag a change wears. */
export const KIND: Record<ChangeKind, string> = {
  add_item: "ADDED",
  move_item: "MOVED",
  edit_item: "CHANGED",
  add_renewal: "RENEWAL",
};

const VERB: Record<ChangeKind, string> = {
  add_item: "Added",
  move_item: "Moved",
  edit_item: "Changed",
  add_renewal: "Added",
};

/** Batches, the latest first. `changes` comes newest first, as the app lists them. */
export function batches(changes: AiChange[]): Batch[] {
  const out = new Map<string, Batch>();
  for (const change of changes) {
    let batch = out.get(change.batch);
    if (!batch) {
      batch = { id: change.batch, app: change.app, changes: [], first: change.madeAt, last: change.madeAt, left: 0 };
      out.set(change.batch, batch);
    }
    batch.changes.unshift(change);
    batch.first = change.madeAt;
    if (!change.undone) batch.left++;
  }
  return [...out.values()];
}

/** "Moved Projector". */
export function headline(change: AiChange): string {
  return `${VERB[change.kind]} ${change.name}`;
}

/** A field's value as shown: dates read like "3 Mar 2027". */
export function shownValue(text: string | null, locale?: string): string | null {
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? shortDate(text, locale) : text;
}

/** The line under a change's headline: where it went, or what changed. */
export function detail(change: AiChange, locale?: string): string {
  const place = change.fields.find((f) => f.label === "Place");
  if (change.kind === "move_item" || (change.kind === "add_item" && place)) return `to ${place?.after ?? "no place"}`;
  const first = change.fields[0];
  if (!first) return "";
  const after = shownValue(first.after, locale);
  const more = change.fields.length > 1 ? ` and ${change.fields.length - 1} more` : "";
  if (change.kind === "add_renewal") {
    const every = change.fields.find((f) => f.label === "Comes round")?.after;
    return `${first.label.toLowerCase()} ${after}${every ? `, ${every.toLowerCase()}` : ""}`;
  }
  return after ? `${first.label.toLowerCase()} ${after}${more}` : `${first.label.toLowerCase()} cleared${more}`;
}

/** When something happened: "Today 14:05", "Yesterday 09:12", "12 Dec 18:41". */
export function when(timestamp: string, today = new Date(), locale?: string): string {
  const time = new Date(timestamp).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return `${addedLabel(timestamp, today, locale)} ${time}`;
}

/** Just the time of day, "14:05". */
export function clock(timestamp: string, locale?: string): string {
  return new Date(timestamp).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

/** Changes made after `since` that still stand, first to last: the ones to tell you about. */
export function fresh(changes: AiChange[], since: string | null): AiChange[] {
  return changes.filter((c) => !c.undone && (since === null || c.madeAt > since)).reverse();
}

/** Whether what a change is about can still be opened: an undone add took it away. */
export function opens(change: AiChange): boolean {
  return !(change.undone && (change.kind === "add_item" || change.kind === "add_renewal"));
}

/** What undoing a batch did, for a toast. */
export function undidText(undone: number, refused: string[]): string {
  const did = undone === 0 ? "Nothing was undone." : `Undid ${undone} change${undone === 1 ? "" : "s"}.`;
  return refused.length ? `${did} ${refused.join(" ")}` : did;
}
