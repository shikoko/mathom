import { describe, expect, it } from "vitest";
import {
  DEFAULT_ORBIT,
  bounds,
  cameraBox,
  clampPoint,
  collides,
  contains,
  declutter,
  facingWalls,
  fitLevel,
  focusArea,
  focusNear,
  frame,
  freeSpot,
  furnitureOf,
  groundIndex,
  itemMap,
  guidesFor,
  layoutPins,
  layoutRooms,
  layoutZones,
  linedUp,
  magnet,
  mergeGuides,
  levelCode,
  levelsOf,
  moveRect,
  nameSpot,
  movingEdges,
  overlapping,
  overlaps,
  pinPoint,
  project,
  projector,
  pullToEdges,
  resizeRect,
  union,
  viewBox,
  wrapAngle,
  zoneAt,
  zoneFits,
  zoneSpot,
} from "./plan";
import type { Place } from "./api/types";
import { rectCorners } from "./shape";

function place(over: Partial<Place> & Pick<Place, "id" | "kind" | "name">): Place {
  return {
    parentId: null,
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
    ...over,
  };
}

describe("projection", () => {
  it("turns the plan 45° and tilts it", () => {
    const [x0, y0] = project(0, 0);
    const [x1, y1] = project(100, 0);
    const [x2, y2] = project(0, 100);
    expect(x0).toBe(0);
    expect(y0).toBe(0);
    // Along the plan's x axis the screen goes right and up; along y, right and down.
    expect(x1).toBeGreaterThan(0);
    expect(y1).toBeLessThan(0);
    expect(x2).toBeGreaterThan(0);
    expect(y2).toBeGreaterThan(0);
    // Raising a point moves it up the screen.
    expect(project(0, 0, 20)[1]).toBeLessThan(0);
  });

  it("fits every room in the view box", () => {
    const rooms = layoutRooms([
      place({ id: "a", kind: "room", name: "A", rect: { x: 0, y: 0, w: 200, h: 100 } }),
      place({ id: "b", kind: "room", name: "B", rect: { x: 200, y: 0, w: 100, h: 100 } }),
    ]);
    const box = viewBox(rooms, 20, 0);
    for (const [x, y] of [project(0, 0), project(300, 100), project(300, 0, 20), project(0, 100)]) {
      expect(x).toBeGreaterThanOrEqual(box.x - 1e-9);
      expect(x).toBeLessThanOrEqual(box.x + box.w + 1e-9);
      expect(y).toBeGreaterThanOrEqual(box.y - 1e-9);
      expect(y).toBeLessThanOrEqual(box.y + box.h + 1e-9);
    }
  });
});

describe("camera", () => {
  it("matches the mockup's isometric angle", () => {
    const cos = Math.cos((55 * Math.PI) / 180);
    const [x, y] = project(100, 40);
    expect(x).toBeCloseTo(140 / Math.SQRT2);
    expect(y).toBeCloseTo((cos * -60) / Math.SQRT2);
  });

  it("lies flat into a plan seen from above", () => {
    const flat = projector(1);
    expect(flat.project(120, 30, 20)).toEqual([120, 30]);
    expect(flat.matrix()).toBe("matrix(1 0 0 1 0 0)");
  });

  it("finds plan points back from the screen at any angle", () => {
    for (const amount of [0, 0.4, 1]) {
      const view = projector(amount);
      const [sx, sy] = view.project(37, 81, 5);
      const back = view.unproject(sx, sy, 5);
      expect(back.x).toBeCloseTo(37);
      expect(back.y).toBeCloseTo(81);
    }
  });

  it("can be orbited to any turn and tip, and still finds points back", () => {
    expect(projector(0, DEFAULT_ORBIT).project(140, -60)).toEqual(projector(0).project(140, -60));
    for (const orbit of [
      { spin: 30, tilt: 20 },
      { spin: 200, tilt: 70 },
      { spin: -400, tilt: 40 },
    ]) {
      const view = projector(0.3, orbit);
      const [sx, sy] = view.project(-12, 64, 8);
      const back = view.unproject(sx, sy, 8);
      expect(back.x).toBeCloseTo(-12);
      expect(back.y).toBeCloseTo(64);
    }
    // Turning a full circle changes nothing; lying flat undoes any turn.
    expect(projector(0, { spin: 315, tilt: 55 }).project(10, 20)[0]).toBeCloseTo(projector(0).project(10, 20)[0]);
    expect(projector(1, { spin: 120, tilt: 30 }).project(10, 20)).toEqual([10, 20]);
    expect(wrapAngle(-45)).toBe(-45);
    expect(wrapAngle(315)).toBe(-45);
    expect(wrapAngle(-180)).toBe(180);
  });

  it("shows the slab sides that face the camera, lit or shaded", () => {
    // A rectangle's walls go north, east, south, west.
    const floor = rectCorners({ x: 0, y: 0, w: 100, h: 60 });
    expect(facingWalls(floor, projector(0))).toEqual([
      { wall: 2, shaded: false },
      { wall: 3, shaded: true },
    ]);
    const behind = facingWalls(floor, projector(0, { spin: 135, tilt: 55 })).map((s) => s.wall);
    expect(behind).toEqual([0, 1]);
    expect(facingWalls(floor, projector(1))).toEqual([{ wall: 2, shaded: false }]);
    // A slanted wall facing the camera head on shows; the walls behind don't.
    const slanted = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
    expect(facingWalls(slanted, projector(0)).map((s) => s.wall)).toEqual([2]);
  });

  it("keeps the house the same size while it turns", () => {
    const area = { x: 0, y: 0, w: 400, h: 100 };
    const sizes = [-45, 0, 30, 90, 170].map((spin) => cameraBox(area, projector(0, { spin, tilt: 55 }), 20, 6));
    for (const box of sizes) {
      expect(box.w).toBeCloseTo(sizes[0].w);
      expect(box.h).toBeCloseTo(sizes[0].h);
    }
    // The flat plan fits the area itself.
    expect(cameraBox(area, projector(1))).toEqual({ x: 0, y: 0, w: 400, h: 100 });
  });

  it("frames a box in the stage's proportions", () => {
    const box = frame({ x: 0, y: 0, w: 200, h: 100 }, { w: 800, h: 800 }, 0);
    expect(box.w).toBeCloseTo(200);
    expect(box.h).toBeCloseTo(200);
    expect(box.y).toBeCloseTo(-50);
  });

  it("doesn't zoom in too far on a small room", () => {
    const whole = { x: 0, y: 0, w: 660, h: 440 };
    const area = focusArea({ x: 100, y: 100, w: 20, h: 20 }, whole);
    expect(area.w).toBeCloseTo(300);
    expect(area.x + area.w / 2).toBeCloseTo(110);
    const big = focusArea({ x: 0, y: 0, w: 400, h: 300 }, whole);
    expect(big.w).toBeCloseTo(600);
  });
});

describe("plan editor", () => {
  const rect = { x: 100, y: 100, w: 200, h: 120 };

  it("moves rooms on the grid", () => {
    expect(moveRect(rect, 14, -6)).toEqual({ x: 110, y: 90, w: 200, h: 120 });
  });

  it("follows the pointer exactly while dragging, without the grid", () => {
    expect(moveRect(rect, 14, -6, 0)).toEqual({ x: 114, y: 94, w: 200, h: 120 });
    expect(resizeRect(rect, "se", 33, 18, 0)).toEqual({ x: 100, y: 100, w: 233, h: 138 });
    expect(resizeRect(rect, "w", 500, 0, 0)).toEqual({ x: 260, y: 100, w: 40, h: 120 });
  });

  it("lets rooms share a wall but not overlap", () => {
    expect(overlaps(rect, { x: 300, y: 100, w: 100, h: 100 })).toBe(false);
    expect(overlaps(rect, { x: 100, y: 220, w: 100, h: 100 })).toBe(false);
    expect(overlaps(rect, { x: 290, y: 210, w: 100, h: 100 })).toBe(true);
    expect(overlaps(rect, { x: 120, y: 120, w: 10, h: 10 })).toBe(true);
    const rooms = [
      { id: "a", name: "A", rect },
      { id: "b", name: "B", rect: { x: 300, y: 100, w: 100, h: 120 } },
    ];
    expect(collides(moveRect(rect, 10, 0), rooms, "a")).toBe(true);
    expect(collides(moveRect(rect, 0, 10), rooms, "a")).toBe(false);
  });

  it("lists every room a room would overlap", () => {
    const rooms = [
      { id: "a", name: "A", rect },
      { id: "b", name: "B", rect: { x: 300, y: 100, w: 100, h: 120 } },
      { id: "c", name: "C", rect: { x: 100, y: 220, w: 300, h: 100 } },
      { id: "d", name: "D", rect: { x: 500, y: 500, w: 50, h: 50 } },
    ];
    const names = (r: typeof rect) => overlapping(r, rooms, "a").map((room) => room.name);
    expect(names(rect)).toEqual([]);
    expect(names(moveRect(rect, 50, 50))).toEqual(["B", "C"]);
  });

  it("keeps the editing view still unless a room leaves it", () => {
    const view = { x: 0, y: 0, w: 400, h: 300 };
    expect(contains(view, { x: 10, y: 10, w: 100, h: 100 })).toBe(true);
    expect(contains(view, { x: 350, y: 10, w: 100, h: 100 })).toBe(false);
    expect(union(view, { x: 350, y: -20, w: 100, h: 100 })).toEqual({ x: 0, y: -20, w: 450, h: 320 });
  });

  it("resizes rooms from any handle, but not below the smallest size", () => {
    expect(resizeRect(rect, "se", 33, 18)).toEqual({ x: 100, y: 100, w: 230, h: 140 });
    expect(resizeRect(rect, "nw", -20, 10)).toEqual({ x: 80, y: 110, w: 220, h: 110 });
    expect(resizeRect(rect, "e", -500, 0)).toEqual({ x: 100, y: 100, w: 40, h: 120 });
    expect(resizeRect(rect, "n", 0, 500)).toEqual({ x: 100, y: 180, w: 200, h: 40 });
  });

  it("keeps furniture inside its room", () => {
    expect(clampPoint({ x: 0, y: 500 }, rect)).toEqual({ x: 108, y: 212 });
    expect(clampPoint({ x: 150, y: 150 }, rect)).toEqual({ x: 150, y: 150 });
  });

  it("puts a new room beside the others", () => {
    const rooms = layoutRooms([place({ id: "a", kind: "room", name: "A", rect })]);
    expect(freeSpot(rooms)).toEqual({ x: 300, y: 100, w: 160, h: 140 });
    expect(freeSpot([])).toEqual({ x: 0, y: 0, w: 160, h: 140 });
  });
});

describe("room names in the editor", () => {
  const name = { w: 60, h: 24 };

  it("sit in the middle of a room with space around them", () => {
    expect(nameSpot({ w: 200, h: 120 }, name)).toEqual({ x: 100, y: 60, turned: false, above: false });
  });

  it("turn to run up a narrow room, clear of its side handles", () => {
    const spot = nameSpot({ w: 60, h: 200 }, name);
    expect(spot).toEqual({ x: 30, y: 100, turned: true, above: false });
  });

  it("move to one side of a long, low room, clear of the handles in the middle", () => {
    const spot = nameSpot({ w: 240, h: 40 }, name);
    expect(spot).toEqual({ x: 60, y: 20, turned: false, above: false });
  });

  it("go above a room too small to hold them", () => {
    const spot = nameSpot({ w: 45, h: 80 }, name);
    expect(spot.above).toBe(true);
    expect(spot.y + name.h / 2).toBeLessThan(-14);
  });
});

describe("levels", () => {
  const places = [
    place({ id: "up", kind: "level", name: "Upstairs", position: 1 }),
    place({ id: "down", kind: "level", name: "Ground floor", position: 0 }),
    place({ id: "a", kind: "room", name: "A", levelId: "down", rect: { x: 0, y: 0, w: 100, h: 100 } }),
    place({ id: "b", kind: "room", name: "B", levelId: "up", rect: { x: 0, y: 0, w: 100, h: 100 } }),
  ];

  it("lists levels from the bottom up", () => {
    expect(levelsOf(places).map((l) => l.id)).toEqual(["down", "up"]);
  });

  it("lays out one level at a time", () => {
    expect(layoutRooms(places, "up").map((r) => r.id)).toEqual(["b"]);
    expect(layoutRooms(places, null)).toEqual([]);
    expect(layoutRooms(places).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("finds the ground floor by name, or above the basements", () => {
    const named = (...names: string[]) => names.map((name) => ({ name }));
    expect(groundIndex(named("Basement", "Ground floor", "First floor"))).toBe(1);
    expect(groundIndex(named("Cellar", "Main floor", "Attic"))).toBe(1);
    expect(groundIndex(named("Downstairs", "Upstairs"))).toBe(0);
    expect(groundIndex(named("Basement"))).toBe(0);
    expect(groundIndex([])).toBe(0);
  });

  it("numbers levels from the ground floor", () => {
    expect([0, 1, 2, 3].map((i) => levelCode(i, 1))).toEqual(["\u221201", "00", "+01", "+02"]);
  });

  it("fits every level into the same square", () => {
    const room = (id: string, x: number, y: number, w: number, h: number) => ({ id, name: id, rect: { x, y, w, h } });
    // A floor twice as long as it is deep keeps its shape, centred on the origin.
    const square = fitLevel([room("a", 100, 100, 50, 50), room("b", 150, 100, 50, 50)], 400);
    expect(square.map((r) => r.rect)).toEqual([
      { x: -200, y: -100, w: 200, h: 200 },
      { x: 0, y: -100, w: 200, h: 200 },
    ]);
    // A floor eight rooms long is squeezed to 2.5 to 1.
    const long = fitLevel(
      Array.from({ length: 8 }, (_, i) => room(`r${i}`, i * 300, 0, 300, 160)),
      400,
    );
    const b = long.reduce(
      (acc, r) => ({ w: Math.max(acc.w, r.rect.x + r.rect.w), h: Math.max(acc.h, r.rect.y + r.rect.h) }),
      { w: -Infinity, h: -Infinity },
    );
    expect(b.w - long[0].rect.x).toBeCloseTo(400);
    expect(b.h - long[0].rect.y).toBeCloseTo(160);
    expect(fitLevel([], 400)).toEqual([]);
  });
});

describe("layout", () => {
  it("keeps placed rooms and lines up new ones below", () => {
    const rooms = layoutRooms([
      place({ id: "a", kind: "room", name: "A", rect: { x: 0, y: 0, w: 620, h: 400 } }),
      place({ id: "b", kind: "room", name: "B" }),
      place({ id: "c", kind: "room", name: "C" }),
      place({ id: "d", kind: "furniture", name: "Desk" }),
    ]);
    expect(rooms.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(rooms[1].rect).toEqual({ x: 0, y: 400, w: 160, h: 140 });
    expect(rooms[2].rect).toEqual({ x: 160, y: 400, w: 160, h: 140 });
  });

  it("gives furniture without a spot a steady one inside its room", () => {
    const room = { x: 100, y: 100, w: 200, h: 150 };
    const a = pinPoint("desk", null, room);
    expect(pinPoint("desk", null, room)).toEqual(a);
    expect(a.x).toBeGreaterThanOrEqual(124);
    expect(a.x).toBeLessThanOrEqual(276);
    expect(a.y).toBeGreaterThanOrEqual(124);
    expect(a.y).toBeLessThanOrEqual(226);
    expect(pinPoint("desk", { x: 1, y: 2 }, room)).toEqual({ x: 1, y: 2 });
  });

  it("pins furniture in laid-out rooms only", () => {
    const places = [
      place({ id: "r", kind: "room", name: "R", rect: { x: 0, y: 0, w: 100, h: 100 }, roomId: "r" }),
      place({ id: "f", kind: "furniture", name: "F", roomId: "r", pin: { x: 50, y: 50 } }),
      place({ id: "g", kind: "furniture", name: "G", roomId: "gone" }),
    ];
    expect(layoutPins(places, layoutRooms(places))).toEqual([{ id: "f", roomId: "r", zoneId: null, placed: true, x: 50, y: 50 }]);
  });

  it("finds the furniture a box is in", () => {
    const box = place({
      id: "c",
      kind: "container",
      name: "Box",
      ancestors: [
        { id: "h", name: "Home", kind: "home" },
        { id: "r", name: "Garage", kind: "room" },
        { id: "s", name: "Shelf", kind: "furniture" },
      ],
    });
    expect(furnitureOf(box)).toBe("s");
    expect(furnitureOf({ ...box, ancestors: box.ancestors.slice(0, 2) })).toBeNull();
  });
});

describe("snapping", () => {
  // Kitchen at 0..100, and a hall below it whose right wall sits off the grid.
  const kitchen = { id: "k", name: "Kitchen", rect: { x: 0, y: 0, w: 100, h: 80 } };
  const hall = { id: "h", name: "Hall", rect: { x: 0, y: 120, w: 133, h: 60 } };
  const rooms = [kitchen, hall];

  it("knows which edges a drag moves", () => {
    expect(movingEdges(null)).toEqual({ left: true, right: true, top: true, bottom: true });
    expect(movingEdges("se")).toEqual({ left: false, right: true, top: false, bottom: true });
  });

  it("tells when an edge already lines up with another room", () => {
    expect(linedUp({ x: 100, y: 10, w: 60, h: 60 }, rooms, "x", "x")).toBe(true);
    expect(linedUp({ x: 110, y: 10, w: 60, h: 60 }, rooms, "x", "x")).toBe(false);
    // A resize only counts the edges it moves.
    expect(linedUp({ x: 100, y: 10, w: 60, h: 60 }, rooms, "x", "x", movingEdges("e"))).toBe(false);
  });

  it("pulls the nearest edge within reach, and nothing beyond it", () => {
    expect(pullToEdges({ x: 103, y: 10, w: 60, h: 60 }, rooms, "x", 6)).toEqual({ dx: -3, dy: null });
    expect(pullToEdges({ x: 110, y: 10, w: 60, h: 60 }, rooms, "x", 6)).toEqual({ dx: null, dy: null });
  });

  it("leaves a room the grid already lines up", () => {
    // Let go at 103: the grid puts it at 100, right against the kitchen, so the magnet stays out of it.
    const raw = { x: 133 - 2, y: 10, w: 60, h: 60 };
    expect(magnet({ ...raw, x: 103 }, { ...raw, x: 100 }, rooms, "x", 6).dx).toBeNull();
    // Let go two short of the hall's off-grid wall: the grid would miss it, the magnet doesn't.
    expect(magnet(raw, { ...raw, x: 130 }, rooms, "x", 6).dx).toBeCloseTo(2);
    // Well clear of every edge, the grid decides.
    expect(magnet({ ...raw, x: 150 }, { ...raw, x: 150 }, rooms, "x", 6).dx).toBeNull();
  });

  it("draws shared walls and lined-up edges", () => {
    const guides = guidesFor({ x: 100, y: 0, w: 60, h: 80 }, rooms, "x");
    expect(guides).toContainEqual({ axis: "x", at: 100, from: 0, to: 80, kind: "wall", side: "mixed" });
    expect(guides).toContainEqual({ axis: "y", at: 0, from: -16, to: 176, kind: "edge", side: "low" });
    expect(guides).toContainEqual({ axis: "y", at: 80, from: -16, to: 176, kind: "edge", side: "high" });
  });

  it("only guides the edges a resize moves", () => {
    // Pulling the bottom edge: the left edge lining up with the kitchen doesn't count.
    expect(guidesFor({ x: 0, y: 100, w: 60, h: 50 }, rooms, "x", movingEdges("s"))).toEqual([]);
    expect(guidesFor({ x: 0, y: 100, w: 60, h: 50 }, rooms, "x").length).toBeGreaterThan(0);
  });

  it("runs an edge through a shared wall on the same line", () => {
    // Next to the kitchen with an office below: its bottom is a wall shared with the
    // office and also lines up with the kitchen's bottom, on the same line.
    const office = { id: "o", name: "Office", rect: { x: 100, y: 80, w: 60, h: 60 } };
    const guides = guidesFor({ x: 100, y: 0, w: 60, h: 80 }, [...rooms, office], "x").filter((g) => g.axis === "y" && g.at === 80);
    expect(guides.map((g) => [g.kind, g.side])).toEqual([
      ["edge", "mixed"],
      ["wall", "mixed"],
    ]);
  });

  it("joins guides along the same line", () => {
    const g = { axis: "y" as const, at: 0, kind: "edge" as const, side: "low" as const };
    expect(mergeGuides([{ ...g, from: 50, to: 120 }, { ...g, from: 0, to: 60 }, { ...g, from: 200, to: 220 }])).toEqual([
      { ...g, from: 0, to: 120 },
      { ...g, from: 200, to: 220 },
    ]);
  });
});

describe("zones", () => {
  const room = { x: 0, y: 0, w: 280, h: 220 };

  it("finds a spot for a new zone: half the room, then the other half", () => {
    const first = zoneSpot(room, []);
    expect(first).toEqual({ x: 0, y: 0, w: 140, h: 220 });
    const second = zoneSpot(room, [first!]);
    expect(second).toEqual({ x: 140, y: 0, w: 140, h: 220 });
    expect(zoneSpot(room, [first!, second!])).toBeNull();
  });

  it("keeps zones on their room's floor, notches included", () => {
    const L = {
      rect: room,
      outline: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 80 },
        { x: 280, y: 80 },
        { x: 280, y: 220 },
        { x: 0, y: 220 },
      ],
    };
    expect(zoneFits({ x: 0, y: 0, w: 200, h: 220 }, L)).toBe(true);
    expect(zoneFits({ x: 180, y: 0, w: 100, h: 100 }, L)).toBe(false);
    expect(zoneSpot(L, [])).toEqual({ x: 0, y: 0, w: 140, h: 220 });
  });

  it("lays zones out on their rooms and finds the one a point is in", () => {
    const places = [
      place({ id: "r", kind: "room", name: "Open plan", rect: room }),
      place({ id: "z", kind: "zone", name: "Kitchen", parentId: "r", rect: { x: 140, y: 0, w: 140, h: 220 } }),
      place({ id: "u", kind: "zone", name: "Not drawn yet", parentId: "r" }),
      place({ id: "f", kind: "furniture", name: "Fridge", parentId: "z", roomId: "r", zoneId: "z" }),
    ];
    const rooms = layoutRooms(places);
    const zones = layoutZones(places, rooms);
    expect(zones.map((z) => z.name)).toEqual(["Kitchen"]);
    expect(zoneAt({ x: 200, y: 100 }, zones)?.id).toBe("z");
    expect(zoneAt({ x: 20, y: 100 }, zones)).toBeNull();
    // Furniture without a spot of its own stands in its zone.
    const [fridge] = layoutPins(places, rooms, zones);
    expect(fridge.x).toBeGreaterThanOrEqual(140);
    expect(fridge.placed).toBe(false);
  });

  it("keeps the made-up spot of furniture outside a zone off the zone", () => {
    // An open-plan room with a kitchen in one corner, and a shelf that
    // belongs to the room, not the kitchen, and hasn't been put anywhere yet.
    const kitchen = { x: 20, y: 40, w: 160, h: 120 };
    const ids = Array.from({ length: 200 }, (_, n) => `shelf-${n}`);
    const near = (p: { x: number; y: number }) =>
      p.x >= kitchen.x - 12 && p.x <= kitchen.x + kitchen.w + 12 && p.y >= kitchen.y - 12 && p.y <= kitchen.y + kitchen.h + 12;
    // Before, plenty of them landed in the kitchen, looking as if they were in it.
    expect(ids.filter((id) => near(pinPoint(id, null, room))).length).toBeGreaterThan(20);
    for (const id of ids) {
      const spot = pinPoint(id, null, room, [kitchen]);
      expect(near(spot), id).toBe(false);
      expect(pinPoint(id, null, room, [kitchen])).toEqual(spot);
      // One that was already clear of the kitchen stays where it was.
      const before = pinPoint(id, null, room);
      if (!near(before)) expect(spot).toEqual(before);
    }
  });

  it("moves the item page's map in on furniture standing in a room, and on a zone", () => {
    const places = [
      place({ id: "r", kind: "room", name: "Open plan", rect: room }),
      place({ id: "z", kind: "zone", name: "Kitchen", parentId: "r", rect: { x: 0, y: 0, w: 120, h: 220 } }),
      place({ id: "shelf", kind: "furniture", name: "Shelf", parentId: "r", roomId: "r", pin: { x: 220, y: 160 } }),
      place({ id: "loose", kind: "furniture", name: "Cabinet", parentId: "r", roomId: "r" }),
      place({ id: "fridge", kind: "furniture", name: "Fridge", parentId: "z", roomId: "r", zoneId: "z", pin: { x: 60, y: 40 } }),
    ];
    const rooms = layoutRooms(places);
    const zones = layoutZones(places, rooms);
    const lit = (id: string) => layoutPins(places, rooms, zones).map((pin) => ({ ...pin, on: pin.id === id }));
    const whole = bounds(rooms)!;

    // On the shelf: the camera moves in on it, closer than on the whole room.
    const onShelf = itemMap({ roomId: "r", zoneId: null }, lit("shelf"), rooms, zones);
    expect(onShelf.focus).toBe("r");
    expect(onShelf.near).toEqual({ x: 220, y: 160 });
    expect(onShelf.spot).toEqual({ x: 220, y: 160, roomId: "r", placed: true });
    const close = focusNear(onShelf.near!, whole, 4);
    expect(close).toEqual(focusArea({ x: 140, y: 100, w: 160, h: 120 }, whole, 4));
    expect(close.w).toBeLessThan(focusArea(room, whole).w);
    expect(close.h).toBeLessThan(focusArea(room, whole).h);

    // Furniture not put on the plan yet: moved in on all the same, at its made-up spot.
    const onLoose = itemMap({ roomId: "r", zoneId: null }, lit("loose"), rooms, zones);
    expect(onLoose.spot?.placed).toBe(false);
    expect(onLoose.near).toEqual({ x: onLoose.spot!.x, y: onLoose.spot!.y });

    // In a zone, on its furniture or not: the zone is what's moved in on.
    expect(itemMap({ roomId: "r", zoneId: "z" }, lit("fridge"), rooms, zones)).toEqual({
      focus: "z",
      near: null,
      spot: { x: 60, y: 40, roomId: "r", placed: true },
    });
    expect(itemMap({ roomId: "r", zoneId: "z" }, lit(""), rooms, zones).spot).toEqual({ x: 60, y: 110, roomId: "r", placed: true });

    // Anywhere in the room: the room, and its middle.
    expect(itemMap({ roomId: "r", zoneId: null }, lit(""), rooms, zones)).toEqual({
      focus: "r",
      near: null,
      spot: { x: 140, y: 110, roomId: "r", placed: true },
    });
    expect(itemMap({ roomId: null, zoneId: null }, lit(""), rooms, zones)).toEqual({ focus: null, near: null, spot: null });
  });

  it("finds a free spot when zones cover nearly all of a room", () => {
    const zones = [
      { x: 0, y: 0, w: 220, h: 220 },
      { x: 220, y: 0, w: 60, h: 170 },
    ];
    const spot = pinPoint("shelf", null, room, zones);
    expect(spot.y).toBeGreaterThan(170 + 12);
    expect(spot.x).toBeGreaterThan(220 + 12);
  });

  it("stands furniture in a room clear of the room's zones, and only that room's", () => {
    const places = [
      place({ id: "r", kind: "room", name: "Open plan", rect: room }),
      place({ id: "z", kind: "zone", name: "Kitchen", parentId: "r", rect: { x: 0, y: 0, w: 200, h: 220 } }),
      place({ id: "s", kind: "room", name: "Study", rect: { x: 280, y: 0, w: 200, h: 220 } }),
      place({ id: "f", kind: "furniture", name: "Shelf", parentId: "r", roomId: "r" }),
      place({ id: "g", kind: "furniture", name: "Desk", parentId: "s", roomId: "s" }),
    ];
    const rooms = layoutRooms(places);
    const zones = layoutZones(places, rooms);
    const [shelf, desk] = layoutPins(places, rooms, zones);
    expect(shelf.placed).toBe(false);
    expect(zoneAt(shelf, zones)).toBeNull();
    expect(shelf.x).toBeGreaterThan(200);
    // The kitchen isn't in the study, so it doesn't move the desk.
    expect(desk).toMatchObject(pinPoint("g", null, rooms[1]));
  });
});

describe("declutter", () => {
  it("leaves names that don't touch where they are", () => {
    const spots = declutter([
      { id: "a", x: 100, y: 100, w: 60, h: 20, rank: 0 },
      { id: "b", x: 300, y: 100, w: 60, h: 20, rank: 1 },
    ]);
    expect(spots.get("a")).toEqual({ dx: 0, dy: 0, hidden: false });
    expect(spots.get("b")).toEqual({ dx: 0, dy: 0, hidden: false });
  });

  it("moves a less important name above or below one it would cover", () => {
    const spots = declutter([
      { id: "room", x: 100, y: 100, w: 80, h: 24, rank: 3 },
      { id: "zone", x: 110, y: 104, w: 60, h: 18, rank: 1 },
    ]);
    expect(spots.get("zone")).toEqual({ dx: 0, dy: 0, hidden: false });
    expect(spots.get("room")!.dx).toBe(0);
    expect(Math.abs(spots.get("room")!.dy)).toBeGreaterThanOrEqual(24);
  });

  it("puts a pin's name on its other side when its own side is taken", () => {
    const spots = declutter([
      { id: "zone", x: 160, y: 100, w: 80, h: 18, rank: 0 },
      { id: "pin", x: 130, y: 100, w: 40, h: 20, side: true, rank: 2 },
    ]);
    expect(spots.get("pin")).toEqual({ dx: -60, dy: 0, hidden: false });
  });

  it("keeps names off the pins", () => {
    const spots = declutter([{ id: "zone", x: 100, y: 100, w: 70, h: 18, rank: 0 }], [{ x: 94, y: 104, w: 12, h: 12 }]);
    expect(spots.get("zone")).toEqual({ dx: 0, dy: -21, hidden: false });
  });

  it("leaves out an optional name with nowhere clear, but never one that isn't", () => {
    const crowd = [0, 1, 2, 3, 4].map((n) => ({ id: `x${n}`, x: 100, y: 60 + n * 20, w: 200, h: 16, rank: 0 }));
    const spots = declutter([
      ...crowd,
      { id: "other room", x: 100, y: 100, w: 60, h: 16, rank: 4, optional: true },
      { id: "kept", x: 100, y: 100, w: 60, h: 16, rank: 5 },
    ]);
    expect(spots.get("other room")!.hidden).toBe(true);
    expect(spots.get("kept")).toEqual({ dx: 0, dy: 0, hidden: false });
  });
});
