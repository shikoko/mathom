import { describe, expect, it } from "vitest";
import type { AiChange } from "../api";
import { batches, detail, fresh, headline, opens, undidText, when } from "./model";

const change = (over: Partial<AiChange>): AiChange => ({
  id: "c1",
  app: "Claude",
  batch: "b1",
  kind: "move_item",
  targetId: "i1",
  name: "Projector",
  why: "You moved it.",
  fields: [{ label: "Place", before: "Living room › TV cabinet", after: "Bedroom › Wardrobe" }],
  placeId: "p2",
  wasPlaceId: "p1",
  undone: false,
  madeAt: "2026-12-16T14:05:00.000Z",
  undoneAt: null,
  ...over,
});

describe("batches", () => {
  it("keeps each batch's changes in the order they were made, latest batch first", () => {
    const list = [
      change({ id: "c3", batch: "b2", app: "Cursor", madeAt: "2026-12-16T15:00:00.000Z" }),
      change({ id: "c2", madeAt: "2026-12-16T14:06:00.000Z", undone: true }),
      change({ id: "c1" }),
    ];
    const [cursor, claude] = batches(list);
    expect(cursor.app).toBe("Cursor");
    expect(claude.changes.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(claude.first).toBe("2026-12-16T14:05:00.000Z");
    expect(claude.last).toBe("2026-12-16T14:06:00.000Z");
    expect(claude.left).toBe(1);
  });
});

describe("words for a change", () => {
  it("says what happened and where it went", () => {
    expect(headline(change({}))).toBe("Moved Projector");
    expect(detail(change({}))).toBe("to Bedroom › Wardrobe");
    const added = change({
      kind: "add_item",
      name: "Laser measure",
      fields: [
        { label: "Place", before: null, after: "Garage › Tools box" },
        { label: "Price", before: null, after: "89.00 EUR" },
      ],
    });
    expect(headline(added)).toBe("Added Laser measure");
    expect(detail(added)).toBe("to Garage › Tools box");
  });

  it("shows an edit's first field, dates as people read them", () => {
    const edit = change({
      kind: "edit_item",
      name: "Cordless drill",
      fields: [
        { label: "Warranty until", before: "2026-06-30", after: "2028-06-30" },
        { label: "Serial", before: null, after: "BX-2207" },
      ],
    });
    expect(detail(edit, "en-GB")).toBe("warranty until 30 Jun 2028 and 1 more");
    const cleared = change({ kind: "edit_item", fields: [{ label: "Notes", before: "Old", after: null }] });
    expect(detail(cleared)).toBe("notes cleared");
  });

  it("gives a renewal's date and how often it comes round", () => {
    const renewal = change({
      kind: "add_renewal",
      name: "Bike insurance",
      fields: [
        { label: "Renews", before: null, after: "2027-03-03" },
        { label: "Comes round", before: null, after: "Every year" },
      ],
    });
    expect(headline(renewal)).toBe("Added Bike insurance");
    expect(detail(renewal, "en-GB")).toBe("renews 3 Mar 2027, every year");
  });

  it("opens the thing while it's there", () => {
    expect(opens(change({}))).toBe(true);
    expect(opens(change({ undone: true }))).toBe(true);
    expect(opens(change({ kind: "add_item", undone: true }))).toBe(false);
    expect(opens(change({ kind: "add_renewal", undone: true }))).toBe(false);
  });

  it("says when, by day", () => {
    const today = new Date(2026, 11, 16, 18);
    expect(when(new Date(2026, 11, 16, 14, 5).toISOString(), today, "en-GB")).toBe("Today 14:05");
    expect(when(new Date(2026, 11, 15, 9, 12).toISOString(), today, "en-GB")).toBe("Yesterday 09:12");
  });

  it("sums up undoing a batch", () => {
    expect(undidText(3, [])).toBe("Undid 3 changes.");
    expect(undidText(1, ["Projector has been changed since."])).toBe("Undid 1 change. Projector has been changed since.");
  });
});

describe("fresh changes", () => {
  it("are the ones made since, that still stand, first to last", () => {
    const list = [
      change({ id: "c3", madeAt: "2026-12-16T14:07:00.000Z" }),
      change({ id: "c2", madeAt: "2026-12-16T14:06:00.000Z", undone: true }),
      change({ id: "c1" }),
    ];
    expect(fresh(list, "2026-12-16T14:05:00.000Z").map((c) => c.id)).toEqual(["c3"]);
    expect(fresh(list, null).map((c) => c.id)).toEqual(["c1", "c3"]);
  });
});
