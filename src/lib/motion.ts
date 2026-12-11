// How the app moves from one screen to the next. Search opens and closes
// around the house; every other change of screen fades the old one out and
// lets the new one rise in, while the thing you tapped (an item's name and
// photo) grows into its place on the next screen, and back again.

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

/**
 * How a change of screen moves: around the house for search, with an
 * entrance for any other screen, or not at all when only what a screen
 * shows changes (another room's items, another search).
 */
export function motionFor(from: Route, to: Route): "search" | "screen" | "none" {
  if (movesAroundSearch(from, to)) return "search";
  if (from.name === to.name && from.name !== "item" && from.name !== "vault-item") return "none";
  return "screen";
}

/** The longest the old screen stays frozen while the new one loads. */
const WAIT_FOR_DRAWN_MS = 300;

let release: (() => void) | null = null;

/**
 * Tells a running transition that the new screen has drawn what it loads.
 * Screens load after they mount, so without this the transition would
 * capture them empty and what they show would pop in after it.
 */
export function drawn() {
  if (release) tick().then(release);
}

/** How the house moves between screens; transitions.css gives the same to its group. */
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
function morphHouse(from: Shot, to: Shot): Animation[] {
  const root = document.documentElement;
  for (const animation of document.getAnimations()) {
    const effect = animation.effect as KeyframeEffect | null;
    if (effect?.pseudoElement === "::view-transition-group(house)") animation.cancel();
  }
  const frames = morphFrames(from, to);
  const timing = { duration: HOUSE_MS, easing: HOUSE_EASING, fill: "both" } as const;
  const size = { width: `${from.box.width}px`, height: `${from.box.height}px`, transformOrigin: "0 0" };
  return [
    root.animate(
      frames.old.map((transform) => ({ ...size, transform })),
      { ...timing, pseudoElement: "::view-transition-old(house)" },
    ),
    root.animate(
      frames.new.map((transform) => ({ transformOrigin: "0 0", transform })),
      { ...timing, pseudoElement: "::view-transition-new(house)" },
    ),
  ];
}

// The search box: the "Where did I put…" pill in the top bar (data-morph
// "pill") or the box on Search ("search-box"). The pill steps back for a
// screen's close button, like Settings', and the buttons beside it slide into
// its place.

/**
 * The search box on one screen, if it has one, and the button the pill sits
 * beside (Settings), whose edge the pill follows when it comes or goes.
 */
export interface BarShot {
  box: Box | null;
  pill: boolean;
  beside: Box | null;
}

/**
 * How the search box moves when only one of the two screens has it. The pill
 * shuts or opens from its left end, which keeps the same gap to the button
 * beside it on every frame (transitions.css moves both on one clock), so the buttons
 * sliding into its place push it shut, and pull it open again going back,
 * with nothing crossing anything: `open` is where the pill is, and `shutAt`
 * where its left end meets its right end. The box on Search, or a pill with
 * nothing beside it, fades with its screen. When both screens have it, or
 * neither, transitions.css moves it.
 */
export function searchBoxMove(from: BarShot, to: BarShot): { pill: "shut" | "open"; open: Box; shutAt: number } | "out" | "in" | null {
  if (!from.box === !to.box) return null;
  const shown = (from.box ? from : to) as BarShot & { box: Box };
  const other = from.box ? to : from;
  if (!shown.pill || !shown.beside || !other.beside) return from.box ? "out" : "in";
  const gap = shown.box.x - (shown.beside.x + shown.beside.width);
  return { pill: from.box ? "shut" : "open", open: shown.box, shutAt: other.beside.x + other.beside.width + gap };
}

function boxOf(el: Element | null): Box | null {
  if (!el) return null;
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x, y, width, height };
}

/** The search box and the pill's neighbour on screen now. */
function shootBar(): BarShot {
  const box = document.querySelector('[data-morph="pill"], [data-morph="search-box"]');
  return {
    box: boxOf(box),
    pill: box?.getAttribute("data-morph") === "pill",
    beside: boxOf(document.querySelector('[data-morph="beside-pill"]')),
  };
}

const PILL_PROPS = ["--pill-open", "--pill-width", "--pill-shut"];

/**
 * Tells transitions.css how the search box moves, when only one screen has it (see
 * searchBoxMove). Set before the transition starts, so that it moves on the
 * same clock as the buttons beside it.
 */
function moveSearchBox(from: BarShot, to: BarShot) {
  const move = searchBoxMove(from, to);
  const root = document.documentElement;
  if (!move) return;
  if (typeof move === "string") {
    root.dataset.searchBox = move;
    return;
  }
  root.dataset.searchBox = move.pill;
  const at = (x: number) => `translate(${x.toFixed(2)}px, ${move.open.y.toFixed(2)}px)`;
  root.style.setProperty("--pill-open", at(move.open.x));
  root.style.setProperty("--pill-width", `${move.open.width.toFixed(2)}px`);
  root.style.setProperty("--pill-shut", at(move.shutAt));
}

function stopSearchBox() {
  const root = document.documentElement;
  delete root.dataset.searchBox;
  for (const prop of PILL_PROPS) root.style.removeProperty(prop);
}

// What a screen is about, marked with data-hero="name" or "photo": an
// item's name and photo, in a row or tile that links to it, or on its own
// page. Going from one to the other, the one moves into the other's place.

const HERO_KINDS = ["name", "photo"] as const;
/** A tap this long before the screen changes is what changed it. */
const TAP_MS = 1000;

let tapped: { link: Element; at: number } | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "click",
    (event) => {
      const link = event.target instanceof Element ? event.target.closest("main a[href]") : null;
      tapped = link ? { link, at: performance.now() } : null;
    },
    true,
  );
}

type Heroes = Map<string, HTMLElement>;

function heroesIn(scope: Element, own: (el: HTMLElement) => boolean): Heroes {
  const found: Heroes = new Map();
  for (const el of scope.querySelectorAll<HTMLElement>("[data-hero]")) {
    const kind = el.dataset.hero!;
    if (HERO_KINDS.includes(kind as (typeof HERO_KINDS)[number]) && own(el) && !found.has(kind)) found.set(kind, el);
  }
  return found;
}

/** The screen's own: its item's name and photo, outside any link. */
function pageHeroes(): Heroes {
  const main = document.querySelector("main");
  return main ? heroesIn(main, (el) => !el.closest("main a")) : new Map();
}

/** The first link on the screen to `href` that holds an item's name or photo. */
function linkHeroes(href: string): Heroes {
  for (const link of document.querySelectorAll("main a[href]")) {
    if (link.getAttribute("href") !== href) continue;
    const found = heroesIn(link, () => true);
    if (found.size) return found;
  }
  return new Map();
}

let named: HTMLElement[] = [];

function nameHeroes(heroes: Heroes) {
  for (const [kind, el] of heroes) {
    el.style.viewTransitionName = `hero-${kind}`;
    named.push(el);
  }
}

function clearHeroes() {
  for (const el of named) el.style.viewTransitionName = "";
  named = [];
}

let runs = 0;

/**
 * Runs a change of screen as a view transition, so that elements with the
 * same `view-transition-name` on both screens glide from one place to the
 * other (styled in transitions.css). For a change of screen other than opening or
 * closing search, pass `screen` with the address of the screen being left:
 * the house then stays part of the page, and what was tapped there (or, going
 * back, the link to where you were) is lined up with the new screen's own.
 * Webviews without view transitions, and people who ask for less motion, get
 * the change at once.
 */
export function withTransition(change: () => void, screen?: { from: Route; href: string }) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !("startViewTransition" in document)) {
    change();
    return;
  }
  const root = document.documentElement;
  const run = ++runs;
  clearHeroes();
  if (screen) {
    root.dataset.motion = "screen";
    if (screen.from.name === "search") root.dataset.leaving = "search";
    else delete root.dataset.leaving;
    const tap = tapped && tapped.link.isConnected && performance.now() - tapped.at < TAP_MS ? tapped.link : null;
    const fromTap = tap ? heroesIn(tap, () => true) : new Map();
    nameHeroes(fromTap.size ? fromTap : pageHeroes());
  } else {
    delete root.dataset.motion;
    delete root.dataset.leaving;
  }
  tapped = null;
  const before = screen ? null : shoot();
  stopSearchBox();
  const bar = shootBar();
  // The house's own animations, put away with the transition.
  const added: Animation[] = [];
  const transition = document.startViewTransition(async () => {
    clearHeroes();
    await drawnSignal(change);
    if (run === runs) moveSearchBox(bar, shootBar());
    if (screen) {
      const back = linkHeroes(screen.href);
      nameHeroes(back.size ? back : pageHeroes());
    }
  });
  transition.ready.then(
    () => {
      const after = before ? shoot() : null;
      if (before && after) added.push(...morphHouse(before, after));
    },
    // A transition the webview skips still changes the screen; nothing to report.
    () => {},
  );
  const done = () => {
    // They hold their last frame, and would pile up.
    for (const animation of added) animation.cancel();
    if (run !== runs) return;
    clearHeroes();
    stopSearchBox();
    delete root.dataset.motion;
    delete root.dataset.leaving;
  };
  transition.finished.then(done, done);
}

/** Makes the change, then waits (at most WAIT_FOR_DRAWN_MS) for the new screen to draw. */
async function drawnSignal(change: () => void) {
  const ready = new Promise<void>((resolve) => {
    release = resolve;
    setTimeout(resolve, WAIT_FOR_DRAWN_MS);
  });
  change();
  await ready;
  release = null;
}

/** Changes the screen from `from` (at address `href`) to `to`, moving as it should. */
export function changeScreen(from: Route, to: Route, href: string, change: () => void) {
  const motion = motionFor(from, to);
  if (motion === "none") change();
  else if (motion === "search") withTransition(change);
  else withTransition(change, { from, href });
}
