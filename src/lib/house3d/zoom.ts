// Coming closer to the house from afar or a room open as a set, or standing
// back from it, and sliding along it once close. As framed is a zoom of 1.
// The wheel, a pinch, the keys and the buttons go from there towards what's
// under the pointer, which stays where it is on the canvas as the camera
// comes in.
//
// No drawing here: camera.ts stands the camera `away` times as far as it
// frames the house or the set (1 / the zoom), looking at its middle moved by
// `slide` (in plan units, world axes).

/** As close as it comes and as far as it stands back, and how far a button or key press goes. */
export const ZOOM = { most: 6, least: 0.6, step: 1.4 };

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** The house or the set as the camera last framed it, for the sums: in world units. */
export interface SetFrame {
  /** How far the camera stands from the middle at a zoom of 1. */
  dist: number;
  /** The way across and up the canvas. */
  right: Vec;
  up: Vec;
  /** Half the lens, across and up, as tangents. */
  tanH: number;
  tanV: number;
  /** How far the middle may slide each way: to a set's walls, floor and wall tops, or the house's edges. */
  lo: Vec;
  hi: Vec;
}

/** Where the camera is or is headed: how far away (1 / the zoom) and how far the middle has slid. */
export interface Zoomed {
  away: number;
  slide: Vec;
}

const AXES = ["x", "y", "z"] as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Within reach, and as framed when only rounding says otherwise (in and back out again). */
const awayFor = (away: number) => (Math.abs(away - 1) < 1e-9 ? 1 : clamp(away, 1 / ZOOM.most, 1 / ZOOM.least));

/**
 * How far the middle may slide at a zoom of 1 / `away`: nowhere as framed
 * or further back, and nearer the room's edges the closer it comes, so the
 * room never slides off the canvas.
 */
export function clampSlide(slide: Vec, away: number, f: Pick<SetFrame, "lo" | "hi">): Vec {
  const room = Math.max(0, 1 - away);
  const out = { ...slide };
  for (const k of AXES) out[k] = clamp(slide[k], Math.min(0, f.lo[k]) * room, Math.max(0, f.hi[k]) * room);
  return out;
}

/**
 * The zoom `factor` times closer than `to`, starting from `from` (as shown
 * now), with the point at (nx, ny) on the canvas (-1 to 1 across, and up)
 * staying where it is: what's on the plane through the set's middle that
 * faces the camera exactly, and what's nearer or further nearly.
 */
export function zoomTowards(from: Zoomed, to: Zoomed, factor: number, nx: number, ny: number, f: SetFrame): Zoomed {
  const away = awayFor(to.away / factor);
  // A point that far across the canvas is this far off the middle, per unit away.
  const off = (k: (typeof AXES)[number]) => f.dist * (from.away - away) * (f.right[k] * nx * f.tanH + f.up[k] * ny * f.tanV);
  const slide = { x: from.slide.x + off("x"), y: from.slide.y + off("y"), z: from.slide.z + off("z") };
  return { away, slide: clampSlide(slide, away, f) };
}

/** The middle slid with the hand, by (dx, dy) of the canvas (-1 to 1 across, and up), at `away`. */
export function slideWith(at: Zoomed, dx: number, dy: number, f: SetFrame): Vec {
  const d = f.dist * at.away;
  const by = (k: (typeof AXES)[number]) => at.slide[k] - d * (f.right[k] * dx * f.tanH + f.up[k] * dy * f.tanV);
  return clampSlide({ x: by("x"), y: by("y"), z: by("z") }, at.away, f);
}

/**
 * How much closer a turn of the wheel comes: a notch of a mouse's about a
 * fifth, and a pinch on a trackpad (the wheel with Ctrl held, in small
 * steps) about as much as the fingers spread.
 */
export function wheelFactor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }, pageHeight: number): number {
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? pageHeight : 1);
  return Math.exp(-clamp(px, -400, 400) * (e.ctrlKey ? 0.01 : 0.002));
}

/** The zoom as shown, easing towards where it's headed. */
export class SetZoom {
  now: Zoomed = { away: 1, slide: { x: 0, y: 0, z: 0 } };
  to: Zoomed = { away: 1, slide: { x: 0, y: 0, z: 0 } };
  /** Moved by hand since the last frame. */
  private touched = false;

  /** Where it's headed, as a zoom: 1 is as framed. */
  get level(): number {
    return 1 / this.to.away;
  }

  /** `factor` times closer, towards (nx, ny) on the canvas; straight there with `now`. */
  by(factor: number, nx: number, ny: number, f: SetFrame, now: boolean) {
    this.to = zoomTowards(this.now, this.to, factor, nx, ny, f);
    if (now) this.snap();
  }

  /** Slides with the hand, straight away, by (dx, dy) of the canvas. */
  slide(dx: number, dy: number, f: SetFrame) {
    this.to = { away: this.to.away, slide: slideWith(this.to, dx, dy, f) };
    this.snap();
  }

  /** Back to as framed. */
  reset(now: boolean) {
    this.to = { away: 1, slide: { x: 0, y: 0, z: 0 } };
    if (now) this.snap();
  }

  private snap() {
    this.now = { away: this.to.away, slide: { ...this.to.slide } };
    this.touched = true;
  }

  /** Eases on for a frame `dt` seconds long; true while it moves, or was moved by hand. */
  step(dt: number, still: boolean): boolean {
    const moved = this.touched;
    this.touched = false;
    const { now, to } = this;
    const near = Math.abs(to.away - now.away) < 1e-4 && AXES.every((k) => Math.abs(to.slide[k] - now.slide[k]) < 0.02);
    if (still || near) {
      const changed = now.away !== to.away || AXES.some((k) => now.slide[k] !== to.slide[k]);
      this.now = { away: to.away, slide: { ...to.slide } };
      return moved || changed;
    }
    // The same share of the way for both, so the point under the pointer stays put.
    const k = 1 - Math.exp(-dt * 12);
    this.now = {
      away: now.away + (to.away - now.away) * k,
      slide: { x: now.slide.x + (to.slide.x - now.slide.x) * k, y: now.slide.y + (to.slide.y - now.slide.y) * k, z: now.slide.z + (to.slide.z - now.slide.z) * k },
    };
    return true;
  }
}
