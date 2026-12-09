// What goes inside what, as the core allows it, for the places list.
import type { PlaceKind } from "./api";

export const KIND_LABEL: Record<PlaceKind, string> = {
  home: "Home",
  level: "Level",
  room: "Room",
  zone: "Zone",
  furniture: "Furniture",
  container: "Box or bag",
};

/** Whether a place of `kind` can go inside one of `parent`. Mirrors PlaceKind::fits_in in the core. */
export function fitsIn(kind: PlaceKind, parent: PlaceKind | null): boolean {
  switch (kind) {
    case "home":
      return parent === null;
    case "level":
      return parent === "home";
    case "room":
      return parent === "home" || parent === "level";
    case "zone":
      return parent === "room";
    case "furniture":
      return parent === "room" || parent === "zone";
    case "container":
      return parent === "room" || parent === "zone" || parent === "furniture" || parent === "container";
  }
}

/**
 * What the list can add inside a place, first the likeliest. Zones are drawn
 * on the plan, so they're added there; a home with levels takes its rooms on
 * a level.
 */
export function kindsInside(kind: PlaceKind, hasLevels: boolean): PlaceKind[] {
  if (kind === "home") return hasLevels ? ["level"] : ["room", "level"];
  if (kind === "level") return ["room"];
  if (kind === "room" || kind === "zone") return ["furniture", "container"];
  return ["container"];
}
