import { tick } from "svelte";
import type { Route } from "./router.svelte";

/**
 * Search opens from any screen, and closes back to home, around the house:
 * those changes of screen move instead of cutting.
 */
export function movesAroundSearch(from: Route, to: Route): boolean {
  if (to.name === "search") return from.name !== "search";
  return from.name === "search" && to.name === "home";
}

/** The longest the old screen stays frozen while the new one loads its house. */
const WAIT_FOR_DRAWN_MS = 300;

let release: (() => void) | null = null;

/**
 * Tells a running transition that the new screen has drawn its house. Home
 * and Search load the plan after they mount, so without this the transition
 * would capture them empty and the house would blink out and back in.
 */
export function drawn() {
  if (release) tick().then(release);
}

/** How the house moves between screens; app.css gives the same to its group. */
const HOUSE_MS = 560;
const HOUSE_EASING = "cubic-bezier(0.65, 0, 0.35, 1)";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The house as it sits on one screen: `box` is the element named `house`,
 * whose picture the transition takes, and `body` the floor of the house
 * drawn inside it.
 */
export interface Shot {
  box: Box;
  body: Box;
}

/**
 * Where the pictures of the house on the old and the new screen start and
 * end, relative to where the new one sits, so that the floor drawn in both
 * covers the same spot on every frame: the picture of the house on Home is
 * wider than the one on Search, so letting each stretch with the box would
 * show two houses of different sizes crossing over.
 */
export function morphFrames(from: Shot, to: Shot): { old: [string, string]; new: [string, string] } {
  const sx = to.body.width / from.body.width;
  const sy = to.body.height / from.body.height;
  const at = (x: number, y: number, kx: number, ky: number) =>
    `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${kx.toFixed(4)}, ${ky.toFixed(4)})`;
  return {
    old: [
      at(from.box.x - to.box.x, from.box.y - to.box.y, 1, 1),
      at(
        to.body.x - to.box.x - sx * (from.body.x - from.box.x),
        to.body.y - to.box.y - sy * (from.body.y - from.box.y),
        sx,
        sy,
      ),
    ],
    new: [
      at(
        from.body.x - to.box.x - (to.body.x - to.box.x) / sx,
        from.body.y - to.box.y - (to.body.y - to.box.y) / sy,
        1 / sx,
        1 / sy,
      ),
      at(0, 0, 1, 1),
    ],
  };
}

/** The house on screen now, if there is one with a floor drawn. */
function shoot(): Shot | null {
  const box = document.querySelector<HTMLElement>('[data-morph="house"]');
  const parts = box ? [...box.querySelectorAll("[data-morph-body]")].map((p) => p.getBoundingClientRect()) : [];
  if (!box || parts.length === 0) return null;
  const left = Math.min(...parts.map((r) => r.left));
  const top = Math.min(...parts.map((r) => r.top));
  const right = Math.max(...parts.map((r) => r.right));
  const bottom = Math.max(...parts.map((r) => r.bottom));
  if (right - left < 1 || bottom - top < 1) return null;
  return { box: box.getBoundingClientRect(), body: { x: left, y: top, width: right - left, height: bottom - top } };
}

/**
 * Moves the house as one drawing: its group stays where the new screen has
 * it, and the two pictures inside it are moved and scaled so that their
 * floors line up all the way.
 */
function morphHouse(from: Shot, to: Shot) {
  const root = document.documentElement;
  for (const animation of document.getAnimations()) {
    const effect = animation.effect as KeyframeEffect | null;
    if (effect?.pseudoElement === "::view-transition-group(house)") animation.cancel();
  }
  const frames = morphFrames(from, to);
  const timing = { duration: HOUSE_MS, easing: HOUSE_EASING, fill: "both" } as const;
  const size = { width: `${from.box.width}px`, height: `${from.box.height}px`, transformOrigin: "0 0" };
  root.animate(
    frames.old.map((transform) => ({ ...size, transform })),
    { ...timing, pseudoElement: "::view-transition-old(house)" },
  );
  root.animate(
    frames.new.map((transform) => ({ transformOrigin: "0 0", transform })),
    { ...timing, pseudoElement: "::view-transition-new(house)" },
  );
}

/**
 * Runs a change of screen as a view transition, so that elements with the
 * same `view-transition-name` on both screens glide from one place to the
 * other (styled in app.css). Webviews without view transitions, and people
 * who ask for less motion, get the change at once.
 */
export function withTransition(change: () => void) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !("startViewTransition" in document)) {
    change();
    return;
  }
  const before = shoot();
  const transition = document.startViewTransition(async () => {
    const ready = new Promise<void>((resolve) => {
      release = resolve;
      setTimeout(resolve, WAIT_FOR_DRAWN_MS);
    });
    change();
    await ready;
    release = null;
  });
  transition.ready.then(
    () => {
      const after = shoot();
      if (before && after) morphHouse(before, after);
    },
    // A transition the webview skips still changes the screen; nothing to report.
    () => {},
  );
}
