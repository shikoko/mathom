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
  const transition = document.startViewTransition(async () => {
    const ready = new Promise<void>((resolve) => {
      release = resolve;
      setTimeout(resolve, WAIT_FOR_DRAWN_MS);
    });
    change();
    await ready;
    release = null;
  });
  // A transition the webview skips still changes the screen; nothing to report.
  transition.ready.catch(() => {});
}
