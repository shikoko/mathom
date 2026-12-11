import { describe, expect, it } from "vitest";
import type { Place, PlaceEdit } from "./api";
import { adoptEdits, mergeEdits, pinEdit, reshapeEdits, showEdits, toLevelEdits } from "./planEdits";

function place(p: Partial<Place> & Pick<Place, "id" | "kind">): Place {
  return {
    parentId: null,
    name: p.id,
    position: 0,
    rect: null,
    outline: null,
    pin: null,
    color: null,
    roomId: null,
    zoneId: null,
    levelId: null,
    ancestors: [],
    itemCount: 0,
    totalCount: 0,
    ...p,
  };
}

// Two levels. Downstairs: a den at 0,0 with a reading zone and two chairs, one
// in the zone. Upstairs: a study where the den stands.
const den = place({ id: "den", kind: "room", parentId: "down", levelId: "down", roomId: "den", rect: { x: 0, y: 0, w: 200, h: 100 } });
const nook = place({ id: "nook", kind: "zone", parentId: "den", levelId: "down", roomId: "den", zoneId: "nook", rect: { x: 0, y: 0, w: 100, h: 100 } });
const chair = place({ id: "chair", kind: "furniture", parentId: "nook", roomId: "den", zoneId: "nook", pin: { x: 50, y: 50 } });
const sofa = place({ id: "sofa", kind: "furniture", parentId: "den", roomId: "den", pin: { x: 150, y: 50 } });
const study = place({ id: "study", kind: "room", parentId: "up", levelId: "up", roomId: "study", rect: { x: 0, y: 0, w: 120, h: 120 } });
const all = () => structuredClone([den, nook, chair, sofa, study]);

const byId = (edits: PlaceEdit[]) => Object.fromEntries(edits.map((e) => [e.id, e]));

describe("moving and reshaping a room", () => {
  it("takes its zones and furniture along when it moves", () => {
    const edits = byId(reshapeEdits(all(), "den", { rect: den.rect! }, { rect: { x: 300, y: 20, w: 200, h: 100 } }));
    expect(edits.den.plan).toEqual({ rect: { x: 300, y: 20, w: 200, h: 100 }, outline: null });
    expect(edits.nook.plan).toEqual({ rect: { x: 300, y: 20, w: 100, h: 100 }, outline: null });
    expect(edits.chair.plan).toEqual({ pin: { x: 350, y: 70 } });
    expect(edits.sofa.plan).toEqual({ pin: { x: 450, y: 70 } });
    expect(edits.study).toBeUndefined();
  });

  it("keeps furniture inside when it's made smaller, and leaves its zones be", () => {
    const edits = byId(reshapeEdits(all(), "den", { rect: den.rect! }, { rect: { x: 0, y: 0, w: 120, h: 100 } }));
    expect(edits.nook).toBeUndefined();
    expect(edits.chair).toBeUndefined();
    expect(edits.sofa.plan!.pin!.x).toBeLessThanOrEqual(120);
  });

  it("moves only the furniture in a zone that moves", () => {
    const edits = byId(reshapeEdits(all(), "nook", { rect: nook.rect! }, { rect: { x: 10, y: 0, w: 100, h: 100 } }));
    expect(edits.chair.plan).toEqual({ pin: { x: 60, y: 50 } });
    expect(edits.sofa).toBeUndefined();
  });
});

describe("putting furniture down", () => {
  const zones = [{ id: "nook", name: "nook", roomId: "den", rect: nook.rect! }];

  it("goes into the zone it lands in", () => {
    expect(pinEdit(sofa, { x: 40, y: 40 }, zones)).toEqual({ id: "sofa", parentId: "nook", plan: { pin: { x: 40, y: 40 } } });
  });

  it("goes back to the room outside its zones", () => {
    expect(pinEdit(chair, { x: 150, y: 40 }, zones)).toEqual({ id: "chair", parentId: "den", plan: { pin: { x: 150, y: 40 } } });
  });

  it("only moves where it stands when it stays put", () => {
    expect(pinEdit(sofa, { x: 160, y: 40 }, zones)).toEqual({ id: "sofa", plan: { pin: { x: 160, y: 40 } } });
  });
});

it("a new zone takes the room's furniture standing on it", () => {
  const edits = adoptEdits(all(), { id: "bay", roomId: "den", rect: { x: 100, y: 0, w: 100, h: 100 } });
  expect(edits).toEqual([{ id: "sofa", parentId: "bay" }]);
});

describe("taking a room to another level", () => {
  it("keeps its spot when it's free", () => {
    const places = all().filter((p) => p.id !== "study");
    expect(toLevelEdits(places, den, "up")).toEqual([{ id: "den", parentId: "up" }]);
  });

  it("goes beside the rooms there, with its zones and furniture, when its spot is taken", () => {
    const edits = toLevelEdits(all(), den, "up");
    const [room, ...rest] = edits;
    expect(room.parentId).toBe("up");
    const dx = room.plan!.rect!.x - den.rect!.x;
    const dy = room.plan!.rect!.y - den.rect!.y;
    expect(room.plan!.rect!.x).toBeGreaterThanOrEqual(120);
    expect(byId(rest).nook.plan!.rect).toEqual({ ...nook.rect!, x: nook.rect!.x + dx, y: nook.rect!.y + dy });
    expect(byId(rest).chair.plan!.pin).toEqual({ x: 50 + dx, y: 50 + dy });
    expect(byId(rest).sofa.plan!.pin).toEqual({ x: 150 + dx, y: 50 + dy });
  });
});

it("shows edits on the screen's places before they're saved", () => {
  const places = all();
  showEdits(places, [
    { id: "den", plan: { rect: { x: 5, y: 5, w: 200, h: 100 }, outline: null } },
    { id: "sofa", parentId: "nook", plan: { pin: { x: 1, y: 2 } } },
  ]);
  expect(places[0].rect).toEqual({ x: 5, y: 5, w: 200, h: 100 });
  expect(places[3].pin).toEqual({ x: 1, y: 2 });
  // Moving to another parent waits for the save, which says where it ends up.
  expect(places[3].parentId).toBe("den");
});

it("puts later edits to a place over earlier ones", () => {
  const pending = new Map<string, PlaceEdit>();
  mergeEdits(pending, [{ id: "sofa", plan: { pin: { x: 1, y: 1 } } }, { id: "den", plan: { rect: den.rect! } }]);
  mergeEdits(pending, [{ id: "sofa", parentId: "nook" }, { id: "sofa", plan: { pin: { x: 2, y: 2 } } }]);
  expect(pending.get("sofa")).toEqual({ id: "sofa", parentId: "nook", plan: { pin: { x: 2, y: 2 } } });
  expect(pending.get("den")).toEqual({ id: "den", plan: { rect: den.rect } });
  mergeEdits(pending, [{ id: "chair", parentId: "den" }]);
  expect(pending.get("chair")).toEqual({ id: "chair", parentId: "den" });
});
