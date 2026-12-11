// Changes to the plan that carry other places along: a room moved with its
// zones and furniture, furniture dropped into a zone, a room taken to another
// level. Each works out every place's new spot as a list of edits, which the
// screen shows straight away and saves in one go (`api.editPlaces`), so
// either all of a change is saved or none of it is.

import type { Place, PlaceEdit, Point, Rect } from "./api";
import { clampToRoom, collides, cornersOf, freeSpot, layoutRooms, zoneAt, type Footprint, type ZoneShape } from "./plan";
import { translate } from "./shape";

/**
 * A room or zone given a new shape. Moved as it is, its zones (for a room)
 * and its furniture move with it; reshaped, its furniture stays inside it.
 */
export function reshapeEdits(places: Place[], id: string, before: Footprint, after: Footprint): PlaceEdit[] {
  const place = places.find((p) => p.id === id);
  if (!place) return [];
  const edits: PlaceEdit[] = [{ id, plan: { rect: after.rect, outline: after.outline ?? null } }];
  const [from, to] = [cornersOf(before), cornersOf(after)];
  const [dx, dy] = [to[0].x - from[0].x, to[0].y - from[0].y];
  const moved =
    from.length === to.length && from.every((p, i) => Math.abs(to[i].x - p.x - dx) < 1e-9 && Math.abs(to[i].y - p.y - dy) < 1e-9);
  if (moved && place.kind === "room") {
    for (const zone of places.filter((p) => p.kind === "zone" && p.parentId === id && p.rect)) {
      edits.push({ id: zone.id, plan: shifted(zone, dx, dy) });
    }
  }
  const inside = place.kind === "zone" ? (p: Place) => p.zoneId === id : (p: Place) => p.roomId === id;
  for (const piece of places.filter((p) => p.kind === "furniture" && inside(p) && p.pin)) {
    const pin = moved ? { x: piece.pin!.x + dx, y: piece.pin!.y + dy } : clampToRoom(piece.pin!, after);
    if (pin.x !== piece.pin!.x || pin.y !== piece.pin!.y) edits.push({ id: piece.id, plan: { pin } });
  }
  return edits;
}

/** Furniture put down at `pin`: in the zone of its room there, if any, otherwise in the room. */
export function pinEdit(place: Place, pin: Point, zones: ZoneShape[]): PlaceEdit {
  const parentId = zoneAt(pin, zones.filter((z) => z.roomId === place.roomId))?.id ?? place.roomId;
  return parentId && parentId !== place.parentId ? { id: place.id, parentId, plan: { pin } } : { id: place.id, plan: { pin } };
}

/** A new zone takes the furniture of its room that stands on it. */
export function adoptEdits(places: Place[], zone: { id: string; roomId: string; rect: Rect }): PlaceEdit[] {
  const shape: ZoneShape = { ...zone, name: "" };
  return places
    .filter((p) => p.kind === "furniture" && p.parentId === zone.roomId && p.pin && zoneAt(p.pin, [shape]))
    .map((p) => ({ id: p.id, parentId: zone.id }));
}

/**
 * A room taken to another level. If its spot there is taken, it goes beside
 * the rooms there, keeping its size, and its zones and furniture go with it.
 */
export function toLevelEdits(places: Place[], room: Place, levelId: string): PlaceEdit[] {
  const edit: PlaceEdit = { id: room.id, parentId: levelId };
  const from = room.rect;
  const there = layoutRooms(places, levelId).filter((r) => r.id !== room.id);
  if (!from || !collides({ rect: from, outline: room.outline }, there)) return [edit];
  const rect = freeSpot(there, { w: from.w, h: from.h });
  const [dx, dy] = [rect.x - from.x, rect.y - from.y];
  edit.plan = { rect, outline: room.outline ? translate(room.outline, dx, dy) : null };
  const zones = places.filter((p) => p.kind === "zone" && p.parentId === room.id && p.rect);
  const furniture = places.filter((p) => p.kind === "furniture" && p.roomId === room.id && p.pin);
  return [
    edit,
    ...zones.map((z) => ({ id: z.id, plan: shifted(z, dx, dy) })),
    ...furniture.map((f) => ({ id: f.id, plan: { pin: { x: f.pin!.x + dx, y: f.pin!.y + dy } } })),
  ];
}

/** Shows edits on the places the screen has, before they're saved. Moves to another parent wait for the save. */
export function showEdits(places: Place[], edits: PlaceEdit[]) {
  for (const { id, plan } of edits) {
    const place = places.find((p) => p.id === id);
    if (!place || !plan) continue;
    if (plan.rect) place.rect = plan.rect;
    if (plan.outline !== undefined) place.outline = plan.outline;
    if (plan.pin) place.pin = plan.pin;
  }
}

/** Puts later edits to the same places over earlier ones. */
export function mergeEdits(earlier: Map<string, PlaceEdit>, edits: PlaceEdit[]) {
  for (const edit of edits) {
    const was = earlier.get(edit.id);
    const plan = was?.plan || edit.plan ? { ...was?.plan, ...edit.plan } : undefined;
    earlier.set(edit.id, { ...was, ...edit, ...(plan && { plan }) });
  }
}

function shifted(area: { rect?: Rect | null; outline?: Point[] | null }, dx: number, dy: number) {
  const r = area.rect!;
  return { rect: { ...r, x: r.x + dx, y: r.y + dy }, outline: area.outline ? translate(area.outline, dx, dy) : null };
}
