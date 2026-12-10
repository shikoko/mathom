import { describe, expect, it } from "vitest";
import { facing, pieceHeight, pieceParts, pieceSize, placePiece, setSides, spinFacing, wallsOf } from "./set";

// A room 100 wide and 60 deep. Plan y runs down the screen, so wall 0 is the
// top one, 1 the right, 2 the bottom and 3 the left.
const room = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 60 },
  { x: 0, y: 60 },
];
const walls = wallsOf(room, () => false);

describe("wallsOf", () => {
  it("points every wall out of the room", () => {
    expect(walls.map((w) => [Math.round(w.normal.x) + 0, Math.round(w.normal.y) + 0])).toEqual([
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]);
  });

  it("marks walls with another room behind them", () => {
    const beside = wallsOf(room, (p) => p.x > 100);
    expect(beside.map((w) => w.interior)).toEqual([false, true, false, false]);
  });
});

describe("spinFacing", () => {
  it("turns the camera to stand outside the wall", () => {
    expect(spinFacing({ x: 0, y: 1 })).toBeCloseTo(0);
    expect(spinFacing({ x: 1, y: 0 })).toBeCloseTo(90);
    expect(spinFacing({ x: -1, y: 0 })).toBeCloseTo(-90);
    expect(Math.abs(spinFacing({ x: 0, y: -1 }))).toBeCloseTo(180);
  });
});

describe("setSides", () => {
  it("starts from the nearest side with a long wall at the back", () => {
    // From the default turn (-45) the bottom and left sides are equally near;
    // the bottom one has the long wall.
    expect(setSides(walls, -45).map((s) => s.wall)).toEqual([2, 3, 0, 1]);
  });

  it("turns the short way round", () => {
    const [first] = setSides(walls, 170);
    expect(first.wall).toBe(0);
    expect(first.spin).toBeCloseTo(180);
    const [back] = setSides(walls, -170);
    expect(back.wall).toBe(0);
    expect(back.spin).toBeCloseTo(-180);
  });

  it("skips small jogs in a shaped room", () => {
    // An L: the 10-long step can't be a side.
    const l = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 90, y: 60 },
      { x: 90, y: 70 },
      { x: 0, y: 70 },
    ];
    const sides = setSides(wallsOf(l, () => false), 0).map((s) => s.wall);
    expect(sides).not.toContain(2);
    expect(sides).not.toContain(3);
    expect(sides[0]).toBe(4);
  });
});

describe("facing", () => {
  it("takes away only the walls between the camera and the room", () => {
    expect(walls.map((w) => facing(w.normal, 0))).toEqual([false, false, true, false]);
    expect(walls.map((w) => facing(w.normal, 45))).toEqual([false, true, true, false]);
  });
});

describe("furniture", () => {
  it("guesses a size from the name", () => {
    expect(pieceSize("Sofa")).toEqual([72, 30, 26]);
    expect(pieceSize("Bedside table")).toEqual([18, 16, 22]);
    expect(pieceSize("Bed")).toEqual([60, 80, 20]);
    expect(pieceSize("TV stand")[2]).toBe(24);
    expect(pieceSize("Something odd")).toEqual([20, 20, 24]);
    expect(pieceSize()).toEqual([20, 20, 24]);
  });

  it("builds pieces out of a few blocks inside their size", () => {
    for (const name of ["Bookcase", "Writing desk", "Dining table", "Couch", "Bed", "TV", "Kitchen counter", "Box"]) {
      const [w, d] = pieceSize(name);
      for (const [along, toward, pw, pd, from, h] of pieceParts(name)) {
        expect(Math.abs(along) + pw / 2).toBeLessThanOrEqual(w / 2 + 0.01);
        expect(Math.abs(toward) + pd / 2).toBeLessThanOrEqual(d / 2 + 0.01);
        expect(from).toBeGreaterThanOrEqual(0);
        expect(h).toBeGreaterThan(0);
      }
    }
    expect(pieceParts("Shelf").length).toBeGreaterThan(4);
    expect(pieceParts("Dining table")).toHaveLength(5);
  });

  it("knows how tall a piece stands", () => {
    expect(pieceHeight("Wardrobe")).toBe(86);
    // The screen stands on the cabinet.
    expect(pieceHeight("TV")).toBeGreaterThan(pieceSize("TV")[2]);
  });
});

describe("placePiece", () => {
  it("pulls a piece out of the wall it stands against", () => {
    const at = placePiece({ x: 50, y: 55 }, room, 20, 2);
    expect(at.x).toBeCloseTo(50);
    expect(at.y).toBeCloseTo(47);
    expect(Math.abs(Math.cos(at.angle))).toBeCloseTo(1);
  });

  it("leaves a piece in the middle of the room where it is", () => {
    const at = placePiece({ x: 50, y: 30 }, room, 20, 2);
    expect(at).toMatchObject({ x: 50, y: 30 });
  });

  it("turns its back to the wall", () => {
    // Against the right wall, the piece's back points +x.
    const at = placePiece({ x: 96, y: 30 }, room, 20, 2);
    const back = { x: -Math.sin(at.angle) * at.back, y: Math.cos(at.angle) * at.back };
    expect(back.x).toBeCloseTo(1);
    expect(at.x).toBeCloseTo(87);
  });
});
