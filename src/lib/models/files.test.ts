import { describe, expect, it } from "vitest";
import { bytes, hull, isModelFile, lieOf, matchPiece, metres, metresPerUnit, nameFromFile, triangles } from "./files";

describe("model files", () => {
  it("knows a model file by its name", () => {
    expect(isModelFile("C:\\Users\\me\\Downloads\\couch.GLB")).toBe(true);
    expect(isModelFile("/home/me/chair.usdz")).toBe(true);
    expect(isModelFile("/home/me/IMG_2041.jpg")).toBe(false);
    expect(isModelFile("notes")).toBe(false);
  });

  it("names a piece from its file", () => {
    expect(nameFromFile("couch.glb")).toBe("Couch");
    expect(nameFromFile("TV-cabinet_02.glb")).toBe("TV cabinet");
    expect(nameFromFile("/scans/ReadingChair textured.obj")).toBe("Reading chair");
    expect(nameFromFile("Scan_2026-12-10_18-22-01.glb")).toBeNull();
    expect(nameFromFile("Polycam export 3.glb")).toBeNull();
  });

  it("finds the piece a file is of", () => {
    const pieces = [
      { id: "a", name: "TV cabinet" },
      { id: "b", name: "Sofa" },
      { id: "c", name: "Dining table" },
    ];
    expect(matchPiece("tv-cabinet.glb", pieces)).toBe("a");
    expect(matchPiece("couch.glb", pieces)).toBe("b");
    expect(matchPiece("desk.usdz", pieces)).toBe("c");
    expect(matchPiece("lamp.glb", pieces)).toBeNull();
  });

  it("brings centimetres and millimetres to metres", () => {
    expect(metresPerUnit(2.1)).toBe(1);
    expect(metresPerUnit(212)).toBe(0.01);
    expect(metresPerUnit(2120)).toBe(0.001);
    expect(metresPerUnit(NaN)).toBe(1);
  });

  it("goes round the outside of a footprint", () => {
    const ring = hull([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 1, y: 0.5 },
      { x: 2, y: 1 },
      { x: 0, y: 1 },
    ]);
    expect(ring).toHaveLength(4);
  });

  it("finds which way a model lies", () => {
    // A 2 x 0.8 footprint turned 30°.
    const t = Math.PI / 6;
    const corners = [
      [-1, -0.4],
      [1, -0.4],
      [1, 0.4],
      [-1, 0.4],
    ].map(([x, y]) => ({ x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) }));
    const lie = lieOf([...corners, { x: 0, y: 0 }]);
    expect(lie.angle).toBeCloseTo(t);
    expect(lie.width).toBeCloseTo(2);
    expect(lie.depth).toBeCloseTo(0.8);
    // Long side front to back: turned a quarter, the other way round.
    const deep = lieOf(corners.map((p) => ({ x: -p.y, y: p.x })));
    expect(deep.angle).toBeCloseTo(t + Math.PI / 2 - Math.PI);
    expect(deep.width).toBeCloseTo(2);
  });

  it("says sizes plainly", () => {
    expect(bytes(21_400_000)).toBe("21 MB");
    expect(bytes(1_300_000)).toBe("1.3 MB");
    expect(bytes(820)).toBe("820 B");
    expect(triangles(184_000)).toBe("184k");
    expect(triangles(1_210_000)).toBe("1.2 M");
    expect(metres(2.123)).toBe("2.12 m");
    expect(metres(0.84)).toBe("84 cm");
  });
});
