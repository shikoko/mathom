import { describe, expect, it } from "vitest";
import { clampSlide, SetZoom, slideWith, wheelFactor, ZOOM, zoomTowards, type SetFrame, type Vec, type Zoomed } from "./zoom";

// Looking straight down -z: across is +x, up is +y.
const frame = (room = 1000): SetFrame => ({
  dist: 800,
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
  tanH: 0.4,
  tanV: 0.27,
  lo: { x: -room, y: -room, z: -room },
  hi: { x: room, y: room, z: room },
});
const framed = (): Zoomed => ({ away: 1, slide: { x: 0, y: 0, z: 0 } });

/** The point on the set's middle plane under (nx, ny) on the canvas. */
function under(z: Zoomed, nx: number, ny: number, f: SetFrame): Vec {
  const d = f.dist * z.away;
  return { x: z.slide.x + d * nx * f.tanH, y: z.slide.y + d * ny * f.tanV, z: z.slide.z };
}

describe("wheelFactor", () => {
  it("comes about a fifth closer for a notch of a mouse wheel towards you", () => {
    expect(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false }, 800)).toBeCloseTo(1.22, 2);
    expect(wheelFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false }, 800)).toBeCloseTo(1 / 1.22, 2);
  });

  it("reads wheels that count in lines and pages", () => {
    expect(wheelFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false }, 800)).toBeCloseTo(Math.exp(0.096), 3);
    expect(wheelFactor({ deltaY: 1, deltaMode: 2, ctrlKey: false }, 800)).toBeCloseTo(Math.exp(-0.8), 3);
  });

  it("follows a trackpad's pinch more closely", () => {
    expect(wheelFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true }, 800)).toBeCloseTo(Math.exp(0.1), 3);
  });
});

describe("zoomTowards", () => {
  it("keeps the point under the pointer where it is", () => {
    const f = frame();
    const from = framed();
    const to = zoomTowards(from, from, 2, 0.5, -0.3, f);
    expect(to.away).toBeCloseTo(0.5);
    const before = under(from, 0.5, -0.3, f);
    const after = under(to, 0.5, -0.3, f);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("comes straight in at the middle of the canvas", () => {
    const to = zoomTowards(framed(), framed(), 3, 0, 0, frame());
    expect(to.slide).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("goes on from where it's headed, not from where it is", () => {
    const f = frame();
    const to = zoomTowards(framed(), { away: 0.5, slide: { x: 0, y: 0, z: 0 } }, 2, 0, 0, f);
    expect(to.away).toBeCloseTo(0.25);
  });

  it("stops at the nearest and the furthest", () => {
    const f = frame();
    expect(1 / zoomTowards(framed(), framed(), 100, 0, 0, f).away).toBeCloseTo(ZOOM.most);
    expect(1 / zoomTowards(framed(), framed(), 0.01, 0, 0, f).away).toBeCloseTo(ZOOM.least);
  });

  it("lands on as framed going in and back out by the same turns of the wheel", () => {
    const f = frame();
    let z = framed();
    // Without rounding to 1, these come to 1.0000000000000002.
    for (const by of [1.1, 1.3, 1 / 1.1, 1 / 1.3]) z = zoomTowards(z, z, by, 0.3, -0.2, f);
    expect(z.away).toBe(1);
  });

  it("comes back to the set's middle as it goes back to as framed", () => {
    const f = frame();
    const near = zoomTowards(framed(), framed(), 3, 0.9, 0.9, f);
    expect(near.slide.x).toBeGreaterThan(0);
    const back = zoomTowards(near, near, 1 / 3, -0.9, 0.2, f);
    expect(back.away).toBeCloseTo(1);
    expect(back.slide).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe("clampSlide", () => {
  const f = { lo: { x: -100, y: -10, z: -50 }, hi: { x: 200, y: 40, z: 50 } };

  it("doesn't slide as framed, or further back", () => {
    expect(clampSlide({ x: 50, y: 5, z: 5 }, 1, f)).toEqual({ x: 0, y: 0, z: 0 });
    expect(clampSlide({ x: 50, y: 5, z: 5 }, 1.5, f)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("goes nearer the room's edges the closer it comes", () => {
    expect(clampSlide({ x: 500, y: -500, z: 500 }, 0.5, f)).toEqual({ x: 100, y: -5, z: 25 });
    expect(clampSlide({ x: 500, y: -500, z: 500 }, 0.25, f)).toEqual({ x: 150, y: -7.5, z: 37.5 });
  });
});

describe("slideWith", () => {
  it("moves the set with the hand", () => {
    const f = frame();
    const close = { away: 0.5, slide: { x: 0, y: 0, z: 0 } };
    // The hand goes right and up the canvas: the middle the camera looks at goes left and down.
    const slide = slideWith(close, 0.1, 0.1, f);
    expect(slide.x).toBeCloseTo(-800 * 0.5 * 0.1 * 0.4);
    expect(slide.y).toBeCloseTo(-800 * 0.5 * 0.1 * 0.27);
  });
});

describe("SetZoom", () => {
  it("eases in and keeps the point under the pointer put on the way", () => {
    const f = frame();
    const zoom = new SetZoom();
    zoom.by(2.5, -0.6, 0.4, f, false);
    const start = under(zoom.now, -0.6, 0.4, f);
    let frames = 0;
    while (zoom.step(1 / 60, false)) {
      const p = under(zoom.now, -0.6, 0.4, f);
      expect(p.x).toBeCloseTo(start.x, 6);
      expect(p.y).toBeCloseTo(start.y, 6);
      frames++;
    }
    expect(frames).toBeGreaterThan(5);
    expect(frames).toBeLessThan(120);
    expect(zoom.level).toBeCloseTo(2.5);
    expect(zoom.now.away).toBe(zoom.to.away);
  });

  it("goes straight there by hand, and says so on the next frame", () => {
    const zoom = new SetZoom();
    zoom.by(2, 0, 0, frame(), true);
    expect(zoom.now.away).toBeCloseTo(0.5);
    expect(zoom.step(1 / 60, false)).toBe(true);
    expect(zoom.step(1 / 60, false)).toBe(false);
  });

  it("goes back to as framed", () => {
    const zoom = new SetZoom();
    zoom.by(3, 0.5, 0.5, frame(), true);
    zoom.reset(true);
    expect(zoom.level).toBe(1);
    expect(zoom.now).toEqual(framed());
  });
});
