<script lang="ts">
  // Home's board: widgets on a fixed grid that stretches with the window
  // (see widgets.ts). While arranging they're moved and resized, and added
  // from the gallery by dragging them in, the others making way. The house's
  // tile, what each widget shows and the first steps are Home's, passed in.
  import type { Snippet } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, scale } from "svelte/transition";
  import { app } from "../app.svelte";
  import { board } from "../board.svelte";
  import { type Box, Grid } from "../boardGrid";
  import {
    COLS,
    DEFAULT_BOARD,
    ROWS,
    WIDGETS,
    bestWay,
    fits,
    makeWay,
    moveCells,
    resizeCells,
    type Cells,
    type Corner,
    type Way,
    type Widget,
    type WidgetKind,
  } from "../widgets";
  import Icon from "./Icon.svelte";
  import ArrangeBar from "./ArrangeBar.svelte";
  import TileControls from "./TileControls.svelte";
  import WidgetGallery from "./WidgetGallery.svelte";

  type Size = { width: number; height: number };

  interface Props {
    /** The plan is being edited: the house fills the board and the others wait. */
    editing: boolean;
    /** Before the first thing is added: the house as it starts, and the first steps beside it. */
    onboarding: boolean;
    /** What's on the house's tile. */
    house: Snippet;
    /** What a widget shows, at its size on screen, so lists show as many rows as fit. */
    body: Snippet<[WidgetKind, Size]>;
    /** The first steps, while onboarding. */
    steps: Snippet<[Size]>;
  }

  let { editing, onboarding, house, body, steps }: Props = $props();

  let boardW = $state(0);
  let boardH = $state(0);
  let gallery = $state(false);
  /** While the window is being resized, widgets keep up instead of easing. */
  let resizing = $state(false);
  let resized: ReturnType<typeof setTimeout> | undefined;

  function onresize() {
    resizing = true;
    clearTimeout(resized);
    resized = setTimeout(() => (resizing = false), 200);
  }
  const grid = $derived(new Grid(boardW, boardH));

  /** A widget being moved (no corner) or resized (by a corner). */
  interface Grab {
    kind: WidgetKind;
    corner: Corner | null;
    from: Cells;
    start: { x: number; y: number };
    dx: number;
    dy: number;
    to: Cells;
    ok: boolean;
  }
  let grab = $state<Grab | null>(null);

  // Arranging is something you do on Home; it ends when you leave.
  $effect(() => () => {
    board.arranging = false;
  });

  // Undo for the room made for a widget lasts while arranging.
  $effect(() => {
    if (!board.arranging) board.madeRoom = null;
  });

  function startGrab(event: PointerEvent, widget: Widget, corner: Corner | null) {
    if (!board.arranging || event.button !== 0) return;
    if (!corner && (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const from = { x: widget.x, y: widget.y, w: widget.w, h: widget.h };
    grab = { kind: widget.kind, corner, from, start: { x: event.clientX, y: event.clientY }, dx: 0, dy: 0, to: from, ok: true };
  }

  function moveGrab(event: PointerEvent) {
    if (!grab) return;
    grab.dx = event.clientX - grab.start.x;
    grab.dy = event.clientY - grab.start.y;
    const [cx, cy] = grid.steps(grab.dx, grab.dy);
    grab.to = grab.corner
      ? resizeCells(grab.from, grab.corner, cx, cy, WIDGETS[grab.kind])
      : moveCells(grab.from, cx, cy);
    grab.ok = fits(grab.to, board.others(grab.kind));
  }

  function endGrab() {
    if (!grab) return;
    if (grab.ok) board.place(grab.kind, grab.to);
    grab = null;
  }

  /** Where a widget is drawn: its cells, or under the pointer while it's held. */
  function boxFor(widget: Widget): Box {
    if (editing && widget.kind === "house") return { left: 0, top: 0, width: boardW, height: boardH };
    const at = grid.box(widget);
    if (grab?.kind !== widget.kind) return at;
    if (!grab.corner) return { ...at, left: at.left + grab.dx, top: at.top + grab.dy };
    return grid.resizing(grab.kind, grab.from, grab.corner, grab.dx, grab.dy);
  }

  /** Arrow keys move the focused widget a cell; with Shift they resize it. */
  function nudge(event: KeyboardEvent, widget: Widget) {
    if (!board.arranging || event.target !== event.currentTarget) return;
    if ((event.key === "Delete" || event.key === "Backspace") && widget.kind !== "house") {
      event.preventDefault();
      board.remove(widget.kind);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const [dx, dy] = step;
    const to = event.shiftKey ? resizeCells(widget, "se", dx, dy, WIDGETS[widget.kind]) : moveCells(widget, dx, dy);
    board.place(widget.kind, to);
  }

  /** A widget dragged out of the gallery, on its way to the board. */
  interface Incoming {
    kind: WidgetKind;
    x: number;
    y: number;
    to: Cells | null;
    ok: boolean;
    /** Over other widgets: how they'd make way for it. */
    way: Way | null;
  }

  /**
   * A widget added from the gallery while Home is full: room is made for it
   * where that costs least, by shrinking what can shrink (see bestWay). The
   * gallery goes first, so the board can be seen making room.
   */
  function makeRoomFor(kind: WidgetKind) {
    const way = bestWay(kind, board.widgets);
    if (!way) return app.toast(`${WIDGETS[kind].name} won't fit on Home, even with everything else smaller.`);
    gallery = false;
    setTimeout(() => board.makeRoom(way), 240);
  }
  let incoming = $state<Incoming | null>(null);
  let boardEl = $state<HTMLElement>();

  /** Its size as it comes out of the gallery: the size it's added at. */
  const incomingBox = $derived(incoming ? grid.box({ x: 0, y: 0, ...WIDGETS[incoming.kind].size }) : null);

  function bring(kind: WidgetKind, event: PointerEvent) {
    gallery = false;
    incoming = { kind, x: event.clientX, y: event.clientY, to: null, ok: false, way: null };
    follow(event);
  }

  function follow(event: PointerEvent) {
    if (!incoming || !boardEl || !incomingBox) return;
    incoming.x = event.clientX;
    incoming.y = event.clientY;
    const at = boardEl.getBoundingClientRect();
    const over = event.clientX >= at.left && event.clientX <= at.right && event.clientY >= at.top && event.clientY <= at.bottom;
    const { w, h } = WIDGETS[incoming.kind].size;
    // Held by the middle of its top edge, as it was picked up.
    const left = event.clientX - incomingBox.width / 2 - at.left;
    const top = event.clientY - 20 - at.top;
    const to = moveCells({ x: 0, y: 0, w, h }, ...grid.steps(left, top));
    incoming.to = over ? to : null;
    incoming.ok = over && fits(to, board.widgets);
    // Over other widgets, they make way for it when it's dropped.
    incoming.way = over && !incoming.ok ? makeWay(incoming.kind, to, board.widgets) : null;
  }

  function land() {
    if (!incoming) return;
    const { kind, to, ok, way } = incoming;
    incoming = null;
    // Dropped where it can't go: back to the gallery to try again.
    if (way) board.makeRoom(way);
    else if (ok && to) board.add(kind, to);
    else gallery = true;
  }

  /** Where a held widget will land, lit in the accent, or in red where it can't. */
  const landing = $derived.by(() => {
    if (grab) return { box: grid.box(grab.to), ok: grab.ok };
    if (incoming?.to) return { box: grid.box(incoming.to), ok: incoming.ok || !!incoming.way };
    return null;
  });

  /** How the others would make way for a widget dragged over them. */
  const way = $derived(incoming?.way ?? null);
  /** Widgets that would go back to the gallery: still shown, fading, where they are. */
  const going = $derived(new Set(way?.removed ?? []));
  /** The board as drawn: as it would be with the dragged widget dropped. */
  const shown = $derived.by((): Widget[] => {
    if (onboarding) return [startingHouse];
    if (!way) return board.widgets;
    return [...way.widgets.filter((w) => w.kind !== way.kind), ...board.widgets.filter((w) => going.has(w.kind))];
  });

  const startingHouse = DEFAULT_BOARD.find((w) => w.kind === "house")!;
  const stepsCells: Cells = { x: startingHouse.w, y: 0, w: COLS - startingHouse.w, h: ROWS };

  /** Whether something on the board is under way: the gallery open, a widget held or on its way in. */
  export function busy() {
    return gallery || !!incoming || !!grab;
  }

  /**
   * Escape on Home, as far as the board goes: closes the gallery, sends a
   * widget on its way in back to it, or drops one that's held. False when
   * there was none of those to step back from.
   */
  export function stepBack(): boolean {
    if (gallery) gallery = false;
    else if (incoming) {
      incoming = null;
      gallery = true;
    } else if (grab) grab = null;
    else return false;
    return true;
  }
</script>

<svelte:window {onresize} onpointermove={(e) => incoming && follow(e)} onpointerup={land} />

<div class="board" class:arranging={board.arranging} class:resizing bind:this={boardEl} bind:clientWidth={boardW} bind:clientHeight={boardH}>
  {#if board.arranging}
    <!-- The grid's cells, so you can see where things will land. -->
    <div class="slots" aria-hidden="true" transition:fade={{ duration: 200 }}>
      {#each { length: ROWS } as _, y (y)}
        {#each { length: COLS } as _, x (x)}
          {@const box = grid.box({ x, y, w: 1, h: 1 })}
          <span
            class="slot"
            style:left="{box.left}px"
            style:top="{box.top}px"
            style:width="{box.width}px"
            style:height="{box.height}px"
          ></span>
        {/each}
      {/each}
    </div>
  {/if}

  {#if landing}
    <div
      class="landing"
      class:blocked={!landing.ok}
      style:left="{landing.box.left}px"
      style:top="{landing.box.top}px"
      style:width="{landing.box.width}px"
      style:height="{landing.box.height}px"
      aria-hidden="true"
    ></div>
  {/if}

  {#each shown as widget (widget.kind)}
    {#if !editing || widget.kind === "house"}
      {@const box = boxFor(widget)}
      <!-- While arranging, a widget is a thing you pick up: it takes focus,
           the arrow keys and the pointer. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <section
        class="tile kind-{widget.kind}"
        class:held={grab?.kind === widget.kind}
        class:going={going.has(widget.kind)}
        class:giving={!!way?.shrunk.includes(widget.kind)}
        class:card={widget.kind !== "house"}
        style:left="{box.left}px"
        style:top="{box.top}px"
        style:width="{box.width}px"
        style:height="{box.height}px"
        aria-label={WIDGETS[widget.kind].name}
        tabindex={board.arranging ? 0 : undefined}
        onpointerdown={(e) => startGrab(e, widget, null)}
        onpointermove={moveGrab}
        onpointerup={endGrab}
        onpointercancel={() => (grab = null)}
        onkeydown={(e) => nudge(e, widget)}
        in:scale={{ start: board.added === widget.kind ? 0.9 : 1, duration: 260, easing: cubicOut }}
        out:fade={{ duration: 150 }}
      >
        {#if widget.kind === "house"}
          {@render house()}
        {:else}
          <div class="content">{@render body(widget.kind, box)}</div>
        {/if}
        {#if going.has(widget.kind)}
          {@const tag = grid.tagIn(widget, incoming?.to ?? null)}
          {#if tag}
            <span
              class="going-tag label"
              style:left="{tag.left}px"
              style:top="{tag.top}px"
              transition:fade={{ duration: 120 }}><Icon name="close" size={11} stroke={2.4} />Back to the gallery</span
            >
          {/if}
        {/if}
        {#if board.arranging}
          <TileControls
            name={widget.kind === "house" ? null : WIDGETS[widget.kind].name}
            active={grab?.kind === widget.kind ? grab.corner : null}
            onremove={() => board.remove(widget.kind)}
            ongrab={(e, corner) => startGrab(e, widget, corner)}
          />
        {/if}
      </section>
    {/if}
  {/each}

  {#if onboarding && !editing}
    {@const box = grid.box(stepsCells)}
    <section
      class="tile card"
      aria-label="First steps"
      style:left="{box.left}px"
      style:top="{box.top}px"
      style:width="{box.width}px"
      style:height="{box.height}px"
      in:fade={{ duration: 200 }}
    >
      {@render steps(box)}
    </section>
  {/if}
</div>

{#if board.arranging && !editing}
  <ArrangeBar coming={incoming?.way ? incoming.kind : null} way={incoming?.way ?? null} onadd={() => (gallery = true)} />
{/if}

{#if gallery}
  <WidgetGallery onclose={() => (gallery = false)} ondrag={bring} onfull={makeRoomFor} preview={body} />
{/if}

{#if incoming && incomingBox}
  <div
    class="tile card held incoming"
    style:left="{incoming.x - incomingBox.width / 2}px"
    style:top="{incoming.y - 20}px"
    style:width="{incomingBox.width}px"
    style:height="{incomingBox.height}px"
    aria-hidden="true"
  >
    <div class="content">{@render body(incoming.kind, incomingBox)}</div>
  </div>
{/if}

<style>
  /* On very wide screens the board stops growing, so widgets keep their shape. */
  .board {
    position: relative;
    flex: 1;
    align-self: center;
    width: 100%;
    max-width: 1920px;
    min-height: 360px;
  }

  .tile {
    position: absolute;
    min-width: 0;
    transition:
      left 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      top 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      width 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      height 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      box-shadow 200ms ease;
  }

  .resizing .tile {
    transition: none;
  }

  /* A held widget follows the pointer and sits above the rest. */
  .tile.held {
    z-index: 5;
    transition: box-shadow 200ms ease;
    box-shadow: 0 18px 40px color-mix(in srgb, var(--shadow) 50%, transparent);
    cursor: grabbing;
  }

  /* The content is clipped to the card, not the card itself: the corner grips
     sit just outside it while arranging. */
  .content {
    height: 100%;
    overflow: hidden;
    border-radius: inherit;
    container-type: size;
  }

  /* Arranging: every widget can be picked up, and nothing inside it reacts. */
  .arranging .tile {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .arranging .tile.kind-house {
    border-radius: var(--radius-l);
    background: var(--bg);
  }

  .arranging .tile .content {
    pointer-events: none;
  }

  .arranging .tile:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .slots {
    position: absolute;
    inset: 0;
  }

  /* A widget dragged over others: what would go back to the gallery fades
     to red where it is, and what would get smaller lifts a shade. */
  .tile.going {
    background: color-mix(in srgb, var(--danger) 12%, var(--surface-2));
  }

  .tile.going .content {
    opacity: 0.28;
    filter: grayscale(1);
  }

  .tile.giving:not(.kind-house) {
    background: var(--surface-3);
  }

  /* In the part of the widget still showing, above the one that's coming. */
  .going-tag {
    position: absolute;
    z-index: 6;
    translate: -50% -50%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 9px;
    border-radius: var(--radius);
    background: var(--surface-4);
    color: var(--danger);
    white-space: nowrap;
  }

  .slot {
    position: absolute;
    border-radius: var(--radius);
    background: var(--surface-1);
    transition: background 120ms ease;
  }

  /* Drawn over the other widgets, so it shows even where it can't land. */
  .landing {
    position: absolute;
    z-index: 4;
    border-radius: var(--radius-l);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    pointer-events: none;
    transition:
      left 120ms ease,
      top 120ms ease,
      width 120ms ease,
      height 120ms ease;
  }

  .landing.blocked {
    background: color-mix(in srgb, var(--danger) 18%, transparent);
  }

  .tile.incoming {
    position: fixed;
    z-index: 50;
    pointer-events: none;
    transition: none;
  }

</style>
