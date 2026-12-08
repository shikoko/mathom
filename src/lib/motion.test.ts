import { describe, expect, it } from "vitest";
import { movesAroundSearch } from "./motion";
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
