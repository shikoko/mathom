import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Copy } from "../api";
import { at, backedUp, changes, clock, madeOn, size, when } from "./words";

function copy(changed: Partial<Copy["changes"]>): Copy {
  return {
    id: "c",
    made: new Date().toISOString(),
    computer: "Desk PC",
    mine: true,
    counts: { items: 84, renewals: 3, files: 212 },
    changes: { items: 0, filesAdded: 0, filesRemoved: 0, first: false, ...changed },
    bytes: 0,
    kept: "day",
  };
}

describe("backup's words", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 16, 20));
  });
  afterEach(() => vi.useRealTimers());

  it("says when a copy was made, today with its time", () => {
    expect(clock(new Date(2026, 11, 16, 14, 2).toISOString())).toBe("14:02");
    expect(when(new Date(2026, 11, 16, 9, 5).toISOString())).toBe("Today, 09:05");
    expect(when(new Date(2026, 11, 15, 22, 40).toISOString())).toBe("Yesterday, 22:40");
    expect(when(new Date(2026, 11, 7, 10).toISOString())).not.toMatch(/2026/);
    expect(when(new Date(2025, 11, 7, 10).toISOString())).toMatch(/2025/);
    expect(at(new Date(2026, 11, 16, 9, 5).toISOString())).toBe("today at 09:05");
    expect(at(new Date(2026, 11, 15, 22, 40).toISOString())).toBe("yesterday at 22:40");
    expect(at(new Date(2026, 11, 7, 10).toISOString())).toBe(when(new Date(2026, 11, 7, 10).toISOString()));
    expect(backedUp(new Date(2026, 11, 16, 14, 2).toISOString())).toBe("Backed up at 14:02");
    expect(backedUp(new Date(2026, 11, 15, 23, 48).toISOString())).toBe("Backed up yesterday at 23:48");
  });

  it("names each computer that made copies once", () => {
    expect(madeOn(["Studio", "Studio"])).toBe("Studio");
    expect(madeOn(["Studio", "Laptop"])).toBe("Studio and Laptop");
    expect(madeOn(["A", "B", "C"])).toBe("A, B and C");
  });

  it("says what changed in a copy", () => {
    expect(changes(copy({ first: true }))).toBe("The first copy: 84 items, 212 photos and files");
    expect(changes(copy({ items: 1, filesAdded: 3 }))).toBe("1 item added or changed, 3 new files");
    expect(changes(copy({ filesRemoved: 2 }))).toBe("2 files gone");
    expect(changes({ ...copy({ first: true }), counts: { items: 12, renewals: 0, files: 0 } })).toBe("The first copy: 12 items");
    expect(changes(copy({}))).toBe("Places, renewals or settings changed");
  });

  it("writes sizes the way drives do", () => {
    expect(size(1_310_000_000)).toBe("1.3 GB");
    expect(size(18_400_000)).toBe("18.4 MB");
    expect(size(12_000)).toBe("12 KB");
    expect(size(10)).toBe("1 KB");
  });
});
