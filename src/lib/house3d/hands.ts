// Hands on the house's canvas. One pointer turns the house, or walks round
// a set; in a set, the right or middle button, or the left with Shift held,
// slides it instead, and two fingers pinch it closer or further and slide it
// as they go. What a turn does is the stage's; this only tells them apart.

/** What a hand on the canvas is doing: turning (or about to tap), sliding, or pinching. */
export type Grip = "turn" | "slide" | "pinch";

interface At {
  x: number;
  y: number;
}

/** How a slide or a pinch moved: by (dx, dy) pixels, `zoom` times closer, about (x, y). */
export interface Moved {
  dx: number;
  dy: number;
  zoom: number;
  x: number;
  y: number;
}

export class Hands {
  private held = new Map<number, At>();
  grip: Grip | null = null;
  /** The middle of the hands and how far apart they were, last time. */
  private last = { x: 0, y: 0, apart: 0 };

  /**
   * A pointer went down at (x, y): what the hands are doing now, or null if
   * this one does nothing. `slides`: a set is open, so a slide or a pinch
   * can happen.
   */
  down(id: number, x: number, y: number, button: number, shift: boolean, slides: boolean): Grip | null {
    if (this.held.size >= 2 || (button !== 0 && !(slides && (button === 1 || button === 2)))) return null;
    if (this.held.size === 1 && !slides) return null;
    this.held.set(id, { x, y });
    this.grip = this.held.size === 2 ? "pinch" : slides && (button !== 0 || shift) ? "slide" : "turn";
    this.last = this.middle();
    return this.grip;
  }

  /** A pointer moved: how a slide or pinch went, or null (a turn is the stage's own). */
  move(id: number, x: number, y: number): Moved | null {
    if (!this.held.has(id)) return null;
    this.held.set(id, { x, y });
    if (this.grip !== "slide" && this.grip !== "pinch") return null;
    const now = this.middle();
    const was = this.last;
    this.last = now;
    const zoom = this.grip === "pinch" && was.apart > 0 && now.apart > 0 ? now.apart / was.apart : 1;
    return { dx: now.x - was.x, dy: now.y - was.y, zoom, x: now.x, y: now.y };
  }

  /** A pointer let go; with one hand left after a pinch, it slides on. */
  up(id: number) {
    if (!this.held.delete(id)) return;
    if (this.held.size === 0) this.grip = null;
    else if (this.grip === "pinch") {
      this.grip = "slide";
      this.last = this.middle();
    }
  }

  private middle(): At & { apart: number } {
    const pts = [...this.held.values()];
    if (pts.length === 0) return { x: 0, y: 0, apart: 0 };
    const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const apart = pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    return { x, y, apart };
  }
}
