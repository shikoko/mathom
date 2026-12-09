import { describe, expect, it } from "vitest";
import { morphFrames, motionFor, movesAroundSearch, type Shot } from "./motion";
import type { Route } from "./router.svelte";

const home: Route = { name: "home" };
const search: Route = { name: "search", query: "" };
const items: Route = { name: "items", placeId: null };
const item: Route = { name: "item", id: "x" };

describe("movesAroundSearch", () => {
  it("moves when search opens from any screen", () => {
    expect(movesAroundSearch(home, search)).toBe(true);
    expect(movesAroundSearch(items, search)).toBe(true);
  });

  it("moves when search closes back to home", () => {
    expect(movesAroundSearch(search, home)).toBe(true);
  });

  it("cuts to anywhere else", () => {
    expect(movesAroundSearch(search, item)).toBe(false);
    expect(movesAroundSearch(home, items)).toBe(false);
    expect(movesAroundSearch(search, { name: "search", query: "camera" })).toBe(false);
  });
});

describe("motionFor", () => {
  const edit: Route = { name: "edit", id: "x" };
  const place: Route = { name: "items", placeId: "room" };

  it("keeps the house glide for opening and closing search", () => {
    expect(motionFor(home, search)).toBe("search");
    expect(motionFor(items, search)).toBe("search");
    expect(motionFor(search, home)).toBe("search");
  });

  it("gives every other screen an entrance", () => {
    expect(motionFor(home, items)).toBe("screen");
    expect(motionFor(items, item)).toBe("screen");
    expect(motionFor(item, edit)).toBe("screen");
    expect(motionFor(search, item)).toBe("screen");
    expect(motionFor(item, { name: "item", id: "y" })).toBe("screen");
  });

  it("doesn't move when only what a screen shows changes", () => {
    expect(motionFor(items, place)).toBe("none");
    expect(motionFor(search, { name: "search", query: "camera" })).toBe("none");
  });

  it("doesn't move between the pages of Settings", () => {
    const updates: Route = { name: "settings", page: "updates" };
    expect(motionFor({ name: "settings", page: null }, updates)).toBe("none");
    expect(motionFor(updates, { name: "settings", page: "about" })).toBe("none");
    expect(motionFor(home, updates)).toBe("screen");
  });

  it("doesn't move between the photos in the inbox", () => {
    const one: Route = { name: "inbox", scanId: "a" };
    expect(motionFor({ name: "inbox", scanId: null }, one)).toBe("none");
    expect(motionFor(one, { name: "inbox", scanId: "b" })).toBe("none");
    expect(motionFor(home, one)).toBe("screen");
  });
});

describe("morphFrames", () => {
  /** Parses "translate(xpx, ypx) scale(kx, ky)". */
  function parse(transform: string) {
    const [x, y, kx, ky] = transform.match(/-?[\d.]+/g)!.map(Number);
    return { x, y, kx, ky };
  }
  /** Where a picture placed by `transform` (relative to `origin`) puts a body drawn at `body` inside `box`. */
  function place(transform: string, origin: Shot["box"], box: Shot["box"], body: Shot["body"]) {
    const t = parse(transform);
    return {
      x: origin.x + t.x + t.kx * (body.x - box.x),
      y: origin.y + t.y + t.ky * (body.y - box.y),
      width: body.width * t.kx,
      height: body.height * t.ky,
    };
  }

  // Home: a wide box with the house in its middle. Search: a taller box, a bigger house.
  const home: Shot = { box: { x: 300, y: 100, width: 900, height: 400 }, body: { x: 550, y: 150, width: 400, height: 300 } };
  const search: Shot = { box: { x: 500, y: 80, width: 800, height: 600 }, body: { x: 600, y: 140, width: 600, height: 450 } };

  it("starts both pictures with the house where it was", () => {
    const frames = morphFrames(home, search);
    for (const [transform, shot] of [
      [frames.old[0], home],
      [frames.new[0], search],
    ] as const) {
      const at = place(transform, search.box, shot.box, shot.body);
      expect(at.x).toBeCloseTo(home.body.x, 1);
      expect(at.y).toBeCloseTo(home.body.y, 1);
      expect(at.width).toBeCloseTo(home.body.width, 1);
      expect(at.height).toBeCloseTo(home.body.height, 1);
    }
  });

  it("ends both pictures with the house where it goes", () => {
    const frames = morphFrames(home, search);
    for (const [transform, shot] of [
      [frames.old[1], home],
      [frames.new[1], search],
    ] as const) {
      const at = place(transform, search.box, shot.box, shot.body);
      expect(at.x).toBeCloseTo(search.body.x, 1);
      expect(at.y).toBeCloseTo(search.body.y, 1);
      expect(at.width).toBeCloseTo(search.body.width, 1);
      expect(at.height).toBeCloseTo(search.body.height, 1);
    }
  });
});
