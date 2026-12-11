// What deleting a place takes with it, said before it goes.

import type { Place, PlaceKind } from "./api";
import { nameList, plural } from "./format";

/** The kinds of place that can be inside another, in the order they're named. */
const INSIDE: [PlaceKind, string, string][] = [
  ["level", "level", "levels"],
  ["room", "room", "rooms"],
  ["zone", "zone", "zones"],
  ["furniture", "piece of furniture", "pieces of furniture"],
  ["container", "box or bag", "boxes or bags"],
];

/**
 * What goes when `place` is deleted, in a sentence or two, or null when
 * nothing does and it can simply go. The places inside it go with it, and
 * the items in any of them stay, with no place. A zone's things go back to
 * its room, so nothing is lost with it.
 */
export function whatGoes(place: Place, places: Place[]): string | null {
  if (place.kind === "zone") return null;
  const inside = places.filter((p) => p.ancestors.some((c) => c.id === place.id));
  const counts = INSIDE.map(([kind, one, many]) => [inside.filter((p) => p.kind === kind).length, one, many] as const)
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => plural(n, one, many));
  const items = place.totalCount;
  if (!counts.length && !items) return null;
  const says: string[] = [];
  if (counts.length) says.push(`Its ${nameList(counts, counts.length)} go${counts.length === 1 && inside.length === 1 ? "es" : ""} with it.`);
  if (items) says.push(`${items === 1 ? "The item" : `The ${items} items`} in it stay${items === 1 ? "s" : ""} in Items, with no place.`);
  return says.join(" ");
}
