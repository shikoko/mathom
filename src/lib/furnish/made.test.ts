import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ReadModel } from "../models/read";
import { fitMade } from "./made";

/** A model of one box, `x` by `y` by `z`, with a bump on its +X side (its front, as Tripo makes them). */
function made(x: number, y: number, z: number): ReadModel {
  const body = new THREE.BoxGeometry(x, y, z);
  const bump = new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(x / 2 + 0.05, 0, 0);
  const part = (geometry: THREE.BufferGeometry) => ({ geometry, map: null, color: new THREE.Color(1, 1, 1), names: [] });
  return { parts: [part(body), part(bump)], triangles: 24 };
}

describe("fitMade", () => {
  it("turns a model that faces +X to face +Z", () => {
    const model = made(0.5, 0.85, 0.6);
    fitMade(model, "x", {});
    model.parts[1].geometry.computeBoundingBox();
    const bump = model.parts[1].geometry.boundingBox!.getCenter(new THREE.Vector3());
    expect(bump.z).toBeCloseTo(0.3, 5);
    expect(Math.abs(bump.x)).toBeLessThan(1e-6);
  });

  it("sizes it by the height the shop gives", () => {
    const got = fitMade(made(0.5, 0.85, 0.6), "x", { width: 0.7, depth: 0.82, height: 0.99 });
    expect(got.height).toBeCloseTo(0.99, 5);
    // The same every way: its width (once along Z, now across) grows as its height did.
    expect(got.width).toBeCloseTo(0.6 * (0.99 / 0.85), 5);
  });

  it("sizes it by its width and depth when there's no height", () => {
    const got = fitMade(made(1, 1, 1), "z", { width: 2, depth: 1 });
    // It has a bump on its front, so it is 1.1 wide.
    expect(got.height).toBeCloseTo((2 / 1.1 + 1) / 2, 5);
  });

  it("leaves it be with nothing to go by", () => {
    expect(fitMade(made(1, 2, 3), "z", {}).height).toBeCloseTo(2, 5);
  });
});
