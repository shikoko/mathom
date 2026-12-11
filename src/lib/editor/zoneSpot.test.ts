import { describe, expect, it } from "vitest";
import type { Point, Rect } from "../api";
import { footprintsOverlap, zoneFits } from "../plan";
import { MIN_ZONE, zoneSpot } from "./zoneSpot";

describe("where a new zone goes", () => {
  const room = { x: 0, y: 0, w: 280, h: 220 };

  it("takes half the room, then the other half", () => {
    const first = zoneSpot(room, []);
    expect(first).toEqual({ x: 0, y: 0, w: 140, h: 220 });
    const second = zoneSpot(room, [first!]);
    expect(second).toEqual({ x: 140, y: 0, w: 140, h: 220 });
    expect(zoneSpot(room, [first!, second!])).toBeNull();
  });

  it("stays on the floor of a room with a notch", () => {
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
    expect(zoneSpot(L, [])).toEqual({ x: 0, y: 0, w: 140, h: 220 });
  });

  // A whole flat from a phone scan: walls off the grid and a little crooked,
  // three zones drawn on it, and a hallway left between them, too narrow
  // for a quarter of the room.
  const flat: Point[] = [
    { x: 13, y: -6 }, { x: 96, y: -9 }, { x: 181, y: -4 }, { x: 183, y: 72 }, { x: 388, y: 73 },
    { x: 387, y: 141 }, { x: 278, y: 142 }, { x: 276, y: 250 }, { x: 271, y: 318 }, { x: 152, y: 317 },
    { x: 151, y: 244 }, { x: 17, y: 243 }, { x: 11, y: 120 }, { x: 14, y: 30 },
  ];
  const scanned = { rect: { x: 11, y: -9, w: 377, h: 327 }, outline: flat };
  const zones: Rect[] = [
    { x: 20, y: 10, w: 150, h: 80 },
    { x: 20, y: 100, w: 150, h: 130 },
    { x: 160, y: 150, w: 100, h: 160 },
  ];

  it("finds the hallway left between the zones of a scanned room", () => {
    const spot = zoneSpot(scanned, zones);
    expect(spot).toEqual({ x: 170, y: 80, w: 210, h: 60 });
    expect(zoneFits(spot!, scanned)).toBe(true);
    expect(zones.some((z) => footprintsOverlap(spot!, z))).toBe(false);
  });

  it("keeps going while any floor two squares across is free", () => {
    const taken = [...zones];
    for (let spot = zoneSpot(scanned, taken); spot; spot = zoneSpot(scanned, taken)) {
      expect(spot.w).toBeGreaterThanOrEqual(MIN_ZONE);
      expect(spot.h).toBeGreaterThanOrEqual(MIN_ZONE);
      expect(zoneFits(spot, scanned)).toBe(true);
      expect(taken.some((z) => footprintsOverlap(spot, z))).toBe(false);
      taken.push(spot);
      expect(taken.length).toBeLessThan(40);
    }
    expect(taken.length).toBeGreaterThan(zones.length);
  });

  it("gives an empty scanned room half its floor at most", () => {
    const spot = zoneSpot(scanned, [])!;
    expect(spot.w * spot.h).toBeLessThanOrEqual((377 * 327) / 2);
    expect(zoneFits(spot, scanned)).toBe(true);
  });
});
