import { describe, expect, it } from "vitest";
import {
  addedLabel,
  ago,
  countdown,
  daysUntil,
  money,
  moneyInput,
  nameList,
  parseMoney,
  placeLabel,
  warranty,
  withinRoom,
} from "./format";
import type { Crumb } from "./api/types";

const today = new Date(2026, 11, 8, 15, 30);

describe("money", () => {
  it("drops cents when there are none", () => {
    expect(money(149_900, "EUR", "en-IE")).toBe("€1,499");
    expect(money(1_250, "EUR", "en-IE")).toBe("€12.50");
    expect(money(null, "EUR", "en-IE")).toBe("");
  });

  it("reads what people type", () => {
    expect(parseMoney("1499")).toBe(149_900);
    expect(parseMoney("1,499.50")).toBe(149_950);
    expect(parseMoney("1.499,50")).toBe(149_950);
    expect(parseMoney("12,5")).toBe(1_250);
    expect(parseMoney("€ 24")).toBe(2_400);
    expect(parseMoney("1.499")).toBe(149_900);
    expect(parseMoney("  ")).toBeNull();
    expect(parseMoney("about ten")).toBeNaN();
  });

  it("writes cents back for editing", () => {
    expect(moneyInput(149_900)).toBe("1499");
    expect(moneyInput(1_250)).toBe("12.50");
    expect(moneyInput(null)).toBe("");
  });
});

describe("dates", () => {
  it("counts whole days from today", () => {
    expect(daysUntil("2026-12-08", today)).toBe(0);
    expect(daysUntil("2027-02-09", today)).toBe(63);
    expect(daysUntil("2026-12-01", today)).toBe(-7);
  });

  it("labels when things were added", () => {
    expect(addedLabel(new Date(2026, 11, 8, 9).toISOString(), today, "en-GB")).toBe("Today");
    expect(addedLabel(new Date(2026, 11, 7, 23).toISOString(), today, "en-GB")).toBe("Yesterday");
    expect(addedLabel(new Date(2026, 11, 2, 12).toISOString(), today, "en-GB")).toBe("2 Dec");
    expect(addedLabel(new Date(2025, 11, 2, 12).toISOString(), today, "en-GB")).toBe("2 Dec 2025");
  });

  it("counts down in weeks, then days", () => {
    expect(countdown(63)).toEqual({ value: "9", unit: "wk" });
    expect(countdown(13)).toEqual({ value: "13", unit: "days" });
    expect(countdown(1)).toEqual({ value: "1", unit: "day" });
  });

  it("describes warranties", () => {
    expect(warranty(null, today).state).toBe("none");
    expect(warranty("2026-11-30", today)).toMatchObject({ state: "expired", label: "Expired" });
    expect(warranty("2027-02-09", today)).toMatchObject({ state: "soon", label: "9 wk left" });
    expect(warranty("2026-12-08", today)).toMatchObject({ state: "soon", label: "Ends today" });
    expect(warranty("2028-02-12", today, "en-GB")).toMatchObject({ state: "active", label: "Feb 2028" });
  });
});

describe("places", () => {
  const path: Crumb[] = [
    { id: "h", name: "Home", kind: "home" },
    { id: "o", name: "Office", kind: "room" },
    { id: "b", name: "Bookshelf", kind: "furniture" },
    { id: "c", name: "Camera bag", kind: "container" },
  ];

  it("reads from the room down", () => {
    expect(placeLabel(path)).toBe("Office › Bookshelf › Camera bag");
    expect(placeLabel([])).toBe("No place yet");
    const upstairs = { id: "l", name: "Upstairs", kind: "level" as const };
    expect(placeLabel([path[0], upstairs, ...path.slice(1)])).toBe("Office › Bookshelf › Camera bag");
    expect(placeLabel([path[0], upstairs])).toBe("Upstairs");
    expect(withinRoom(path)).toBe("Bookshelf › Camera bag");
    expect(withinRoom(path.slice(0, 2))).toBe("");
  });
});

describe("nameList", () => {
  it("reads like a sentence and stops after a few names", () => {
    expect(nameList([])).toBe("");
    expect(nameList(["Kitchen"])).toBe("Kitchen");
    expect(nameList(["Kitchen", "Hallway"])).toBe("Kitchen and Hallway");
    expect(nameList(["Kitchen", "Hallway", "Garage"])).toBe("Kitchen, Hallway and Garage");
    expect(nameList(["Kitchen", "Hallway", "Garage", "Office"])).toBe("Kitchen, Hallway and 2 more");
  });
});

describe("ago", () => {
  const now = Date.UTC(2026, 11, 9, 12, 0);
  it("says how long ago, in the biggest whole unit", () => {
    expect(ago(now - 20_000, now)).toBe("just now");
    expect(ago(now - 60_000, now)).toBe("1 minute ago");
    expect(ago(now - 59 * 60_000, now)).toBe("59 minutes ago");
    expect(ago(now - 3 * 3_600_000, now)).toBe("3 hours ago");
    expect(ago(now - 3 * 86_400_000, now)).toBe("3 days ago");
  });
});
