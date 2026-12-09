<script lang="ts">
  // Every level of the home in one drawing, stacked apart like an exploded
  // view, with the level on screen lit in the accent. Each level is fitted
  // into the same square, so a very long floor can't stretch the stack, and
  // the stack turns with the house. Beside each level is only its code
  // (+01, 00, −01); the name slides out on hover, as the level on screen is
  // named under the house already. Click a level or its code, scroll over
  // the stack, or use the arrow keys to move between levels.
  import type { Place } from "../api";
  import { app } from "../app.svelte";
  import { DEFAULT_ORBIT, bounds, fitLevel, groundIndex, layoutRooms, levelCode, points, projector, type RoomShape } from "../plan";
  import { insetPolygon } from "../shape";

  let {
    levels,
    places,
    current,
    onpick,
  }: {
    /** Lowest first. */
    levels: Place[];
    places: Place[];
    current: string | null;
    onpick: (levelId: string) => void;
  } = $props();

  /** Plan units every level is fitted into, and between one level and the next. */
  const SIZE = 400;
  const RISE = 380;
  /** Gap left around each room, in plan units. */
  const INSET = 5;
  const PAD = 16;
  /** One level per scroll gesture: a trackpad sends many wheel events. */
  const WHEEL_PAUSE = 260;

  let nav = $state<HTMLElement>();
  // The space the drawing may fill: as wide as Home allows for the window
  // (--stack-width), and as tall as the stage.
  let wide = $state(0);
  let room = $state(0);
  let hovered = $state<string | null>(null);

  // The stack follows the house's spin but keeps its own tilt: tipped
  // overhead, the levels would lie on top of each other.
  const view = $derived(projector(0, { spin: app.orbit.current.spin, tilt: DEFAULT_ORBIT.tilt }));
  const tilt = (DEFAULT_ORBIT.tilt * Math.PI) / 180;

  const ground = $derived(groundIndex(levels));
  const roomsOf = $derived(new Map(levels.map((l) => [l.id, fitLevel(layoutRooms(places, l.id), SIZE)])));
  /** The outline every level shares, for the risers and for levels without rooms. */
  const outline = $derived(
    bounds([...roomsOf.values()].flat()) ?? { x: -SIZE / 2, y: -SIZE / 2, w: SIZE, h: SIZE },
  );
  const corners = $derived<[number, number][]>([
    [outline.x, outline.y],
    [outline.x + outline.w, outline.y],
    [outline.x + outline.w, outline.y + outline.h],
    [outline.x, outline.y + outline.h],
  ]);

  // The area the stack can cover at any spin, so it holds still as it turns.
  const box = $derived.by(() => {
    const reach = SIZE / Math.SQRT2;
    const half = reach * Math.cos(tilt);
    const rise = (levels.length - 1) * RISE * Math.sin(tilt);
    return { x: -reach - PAD, y: -rise - half - PAD, w: 2 * (reach + PAD), h: rise + 2 * half + 2 * PAD };
  });
  const scale = $derived(Math.min(Math.max(wide, 1) / box.w, Math.max(room, 1) / box.h));
  /** Where the middle of a level sits, in pixels from the top of the drawing. */
  const middle = (i: number) => (view.project(0, 0, i * RISE)[1] - box.y) * scale;

  function floor(x: number, y: number, w: number, h: number, z: number, inset = INSET) {
    return points(
      [
        [x + inset, y + inset, z],
        [x + w - inset, y + inset, z],
        [x + w - inset, y + h - inset, z],
        [x + inset, y + h - inset, z],
      ],
      view,
    );
  }

  /** A room's floor at height z: its rectangle, or its outline when it has other corners. */
  function roomFloor(r: RoomShape, z: number) {
    if (!r.outline) return floor(r.rect.x, r.rect.y, r.rect.w, r.rect.h, z);
    return points(
      insetPolygon(r.outline, INSET).map((p) => [p.x, p.y, z]),
      view,
    );
  }

  function step(by: number) {
    const at = levels.findIndex((l) => l.id === current);
    const next = levels[at + by];
    if (next) onpick(next.id);
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "ArrowUp" || event.key === "PageUp") step(1);
    else if (event.key === "ArrowDown" || event.key === "PageDown") step(-1);
    else return;
    event.preventDefault();
  }

  // Scrolling over the stack climbs it. The listener can't be passive, as it
  // keeps the page from scrolling too.
  $effect(() => {
    if (!nav) return;
    let last = 0;
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < 1) return;
      event.preventDefault();
      const now = performance.now();
      if (now - last < WHEEL_PAUSE) return;
      last = now;
      step(event.deltaY < 0 ? 1 : -1);
    };
    nav.addEventListener("wheel", wheel, { passive: false });
    return () => nav?.removeEventListener("wheel", wheel);
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav class="stack" aria-label="Levels" bind:this={nav} bind:clientWidth={wide} bind:clientHeight={room} {onkeydown}>
  <div class="drawing" style:width="{box.w * scale}px" style:height="{box.h * scale}px">
    <!-- The level names below are the keyboard-reachable controls; clicking a floor is a shortcut. -->
    <svg viewBox="{box.x} {box.y} {box.w} {box.h}" aria-hidden="true">
      {#each corners as [x, y], n (n)}
        {@const [x1, y1] = view.project(x, y, 0)}
        {@const [x2, y2] = view.project(x, y, (levels.length - 1) * RISE)}
        <line class="riser" {x1} {y1} {x2} {y2} />
      {/each}
      {#each levels as level, i (level.id)}
        {@const rooms = roomsOf.get(level.id) ?? []}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <g
          class="floor"
          class:on={level.id === current}
          class:hover={level.id === hovered}
          onclick={() => onpick(level.id)}
          onpointerenter={() => (hovered = level.id)}
          onpointerleave={() => (hovered = null)}
        >
          {#each rooms as r (r.id)}
            <polygon points={roomFloor(r, i * RISE)} />
          {:else}
            <polygon class="vacant" points={floor(outline.x, outline.y, outline.w, outline.h, i * RISE, INSET * 3)} />
          {/each}
        </g>
      {/each}
    </svg>

    {#each levels as level, i (level.id)}
      <button
        class="tag"
        class:hover={level.id === hovered}
        style:top="{middle(i)}px"
        aria-pressed={level.id === current}
        onclick={() => onpick(level.id)}
        onpointerenter={() => (hovered = level.id)}
        onpointerleave={() => (hovered = null)}
      >
        <span class="mono code">{levelCode(i, ground)}</span>
        <span class="name">{level.name}</span>
      </button>
    {/each}
  </div>
</nav>

<style>
  .stack {
    position: absolute;
    left: 0;
    top: 44px;
    bottom: 44px;
    width: var(--stack-width, 140px);
    display: flex;
    align-items: center;
  }

  .drawing {
    position: relative;
  }

  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .riser {
    stroke: var(--surface-4);
    stroke-width: 4;
    stroke-dasharray: 10 14;
  }

  .floor {
    cursor: pointer;
  }

  .floor polygon {
    fill: var(--surface-4);
    transition: fill 200ms;
  }

  .floor polygon.vacant {
    fill: transparent;
    stroke: var(--surface-4);
    stroke-width: 4;
    stroke-dasharray: 10 10;
  }

  .floor.hover polygon {
    fill: var(--tile-hover);
  }

  .floor.on polygon {
    fill: var(--accent);
  }

  .floor.on polygon.vacant {
    fill: transparent;
    stroke: var(--accent);
  }

  .floor.on {
    filter: drop-shadow(0 0 10px color-mix(in srgb, var(--accent) 55%, transparent));
  }

  .tag {
    position: absolute;
    left: calc(100% + 2px);
    transform: translateY(-50%);
    display: flex;
    align-items: baseline;
    padding: 3px 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--faint);
    font: inherit;
    font-size: 12px;
    white-space: nowrap;
    transition: color 200ms;
  }

  .tag .code {
    font-size: 10px;
    letter-spacing: 0.06em;
  }

  .tag .name {
    max-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    transition:
      max-width 200ms ease,
      margin 200ms ease,
      opacity 200ms ease;
  }

  /* The name slides out over the house, on the tag's own surface. */
  .tag:hover,
  .tag.hover,
  .tag:focus-visible {
    z-index: 1;
    background: var(--surface-2);
    color: var(--text);
  }

  .tag:hover .name,
  .tag.hover .name,
  .tag:focus-visible .name {
    max-width: 140px;
    margin-left: 8px;
    opacity: 1;
  }

  .tag[aria-pressed="true"] {
    color: var(--text-strong);
  }

  .tag[aria-pressed="true"] .code {
    color: var(--accent);
  }

  .tag:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
