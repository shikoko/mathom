import { describe, expect, it } from "vitest";
import { RAIL_PITCH, layoutRails, railLine } from "./callouts";

const stage = { w: 1000, h: 600 };

describe("railLine", () => {
  it("runs at 45° until it's level with the name, then flat out to the column", () => {
    expect(railLine(500, 300, 1, 900, 260)).toEqual([500, 300, 540, 260, 900, 260]);
    expect(railLine(500, 300, -1, 100, 340)).toEqual([500, 300, 460, 340, 100, 340]);
  });

  it("runs straight to the column when it's too far to get level at 45°", () => {
    expect(railLine(850, 300, 1, 900, 100)).toEqual([850, 300, 900, 100, 900, 100]);
  });
});

describe("layoutRails", () => {
  it("sends rooms left of the middle to the left column and the rest to the right", () => {
    const spots = layoutRails(
      [
        { id: "a", x: 300, y: 300 },
        { id: "b", x: 700, y: 300 },
      ],
      stage,
      500,
      150,
    );
    expect(spots.get("a")?.side).toBe(-1);
    expect(spots.get("b")?.side).toBe(1);
  });

  it("keeps a column in the order its rooms sit top to bottom, spaced apart", () => {
    const spots = layoutRails(
      [
        { id: "low", x: 650, y: 400 },
        { id: "top", x: 600, y: 200 },
        { id: "mid", x: 700, y: 300 },
      ],
      stage,
      500,
      150,
    );
    const [top, mid, low] = ["top", "mid", "low"].map((id) => spots.get(id)!.y);
    expect(top).toBeLessThan(mid);
    expect(mid).toBeLessThan(low);
    expect(mid - top).toBeGreaterThanOrEqual(RAIL_PITCH);
    expect(low - mid).toBeGreaterThanOrEqual(RAIL_PITCH);
  });

  it("spreads the names over the house's height, and a little past it", () => {
    const spots = layoutRails(
      [
        { id: "a", x: 600, y: 250 },
        { id: "b", x: 620, y: 260 },
      ],
      stage,
      500,
      150,
    );
    const ys = [spots.get("a")!.y, spots.get("b")!.y];
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(60);
  });

  it("swaps names round so their lines don't cross", () => {
    // The right-hand rooms of the sample home: sorted by height alone, the
    // hallway's line runs flat across the garage's.
    const big = { w: 1060, h: 690 };
    const anchors = [
      { id: "bathroom", x: 607, y: 321 },
      { id: "office", x: 731, y: 393 },
      { id: "hallway", x: 569, y: 422 },
      { id: "garage", x: 650, y: 469 },
    ];
    const spots = layoutRails(anchors, big, 530, 170);
    const segs = anchors.map((a) => {
      const at = spots.get(a.id)!;
      const l = railLine(a.x, a.y, at.side, big.w - 170, at.y);
      return [
        [l[0], l[1], l[2], l[3]],
        [l[2], l[3], l[4], l[5]],
      ];
    });
    const cross = (p: number[], q: number[]) => {
      const turn = (a: number[], b: number[], c: number[]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      const [a, b, c, d] = [p.slice(0, 2), p.slice(2), q.slice(0, 2), q.slice(2)];
      return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
    };
    for (let i = 0; i < segs.length; i++)
      for (let j = i + 1; j < segs.length; j++) for (const s of segs[i]) for (const t of segs[j]) expect(cross(s, t)).toBe(false);
  });

  it("leaves out rooms whose markers are off the stage", () => {
    const spots = layoutRails(
      [
        { id: "in", x: 600, y: 300 },
        { id: "out", x: 1200, y: 300 },
      ],
      stage,
      500,
      150,
    );
    expect(spots.has("in")).toBe(true);
    expect(spots.has("out")).toBe(false);
  });

  it("evens the columns out when asked, moving the markers nearest the middle", () => {
    // Up close on a room right of the middle: everything's on one side.
    const anchors = [
      { id: "a", x: 540, y: 200 },
      { id: "b", x: 700, y: 250 },
      { id: "c", x: 860, y: 300 },
      { id: "d", x: 760, y: 350 },
      { id: "e", x: 720, y: 400 },
    ];
    const lopsided = layoutRails(anchors, stage, 500, 150);
    expect([...lopsided.values()].every((s) => s.side === 1)).toBe(true);
    const even = layoutRails(anchors, stage, 500, 150, true);
    const left = [...even].filter(([, s]) => s.side < 0).map(([id]) => id);
    expect(left.sort()).toEqual(["a", "b"]);
  });
});
