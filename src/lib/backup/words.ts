// How backup's screens write times, copies and sizes.

import type { Copy } from "../api";
import { plural } from "../format";

/** "14:02" today, else "16 Dec". */
export function clock(iso: string): string {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return hm(d);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** "14:02", as the rest of MATHOM writes times. */
export function hm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "Backed up at 14:02", "Backed up yesterday at 23:48", "Backed up on Mon, Dec 14". */
export function backedUp(iso: string): string {
  const d = new Date(iso);
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === new Date().toDateString()) return `Backed up at ${hm(d)}`;
  if (d.toDateString() === yesterday.toDateString()) return `Backed up yesterday at ${hm(d)}`;
  return `Backed up on ${when(iso)}`;
}

/** "today at 14:02", "yesterday at 09:10", "Mon, Dec 7": for the middle of a sentence. */
export function at(iso: string): string {
  const d = new Date(iso);
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === new Date().toDateString()) return `today at ${hm(d)}`;
  if (d.toDateString() === yesterday.toDateString()) return `yesterday at ${hm(d)}`;
  return when(iso);
}

/** "Today, 14:02", "Yesterday, 09:10", "Mon 7 Dec". */
export function when(iso: string): string {
  const d = new Date(iso);
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === new Date().toDateString()) return `Today, ${hm(d)}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${hm(d)}`;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: sameYear(d) ? undefined : "numeric" });
}

function sameYear(d: Date) {
  return d.getFullYear() === new Date().getFullYear();
}

/** What changed in a copy, in a few words. */
export function changes(c: Copy): string {
  if (c.changes.first) return `The first copy: ${held(c)}`;
  const parts = [];
  if (c.changes.items) parts.push(`${plural(c.changes.items, "item")} added or changed`);
  if (c.changes.filesAdded) parts.push(`${plural(c.changes.filesAdded, "new file")}`);
  if (c.changes.filesRemoved) parts.push(`${plural(c.changes.filesRemoved, "file")} gone`);
  return parts.length ? parts.join(", ") : "Places, renewals or settings changed";
}

/** What a copy holds: "84 items, 212 photos and files". */
export function held(c: Copy): string {
  const files = c.counts.files ? `, ${plural(c.counts.files, "photo and file", "photos and files")}` : "";
  return `${plural(c.counts.items, "item")}${files}`;
}

/** "1.3 GB", "18.4 MB". */
export function size(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** The computers that made copies, each named once: "Studio", "Studio and Laptop", "A, B and C". */
export function madeOn(names: string[]): string {
  const once = [...new Set(names)];
  return once.length > 1 ? `${once.slice(0, -1).join(", ")} and ${once[once.length - 1]}` : (once[0] ?? "");
}
