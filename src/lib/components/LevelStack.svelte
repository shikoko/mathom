<script lang="ts">
  // Every level of the home in one drawing, stacked apart like an exploded
  // view, with the level on screen lit in the accent. Each level is fitted
  // into the same square, so a very long floor can't stretch the stack, and
  // the stack turns with the house. Beside each level is only its code
  // (+01, 00, −01); the name slides out on hover, as the level on screen is
  // named under the house already. Click a level or its code, scroll over
  // the stack, or use the arrow keys to move between levels. In the plan
  // editor the stack also has a faint spare level above and below it, for
  // adding a level there, and a level's name is changed on its tag.
  import type { Place } from "../api";
  import { app } from "../app.svelte";
  import { nameKeys } from "../controls";
  import { DEFAULT_ORBIT, bounds, fitLevel, groundIndex, layoutRooms, levelCode, points, projector, type RoomShape } from "../plan";
  import { insetPolygon } from "../shape";

  type Where = "above" | "below";

  let {
    levels,
    places,
    current,
    onpick,
    onadd,
    onrename,
    renaming = $bindable(null),
  }: {
    /** Lowest first. A home without levels is drawn as one ground floor. */
    levels: Place[];
    places: Place[];
    current: string | null;
    onpick: (levelId: string) => void;
    /**
     * Shows the spare levels, for adding a level above the top one or below
     * the bottom one: it's named on the spare level's tag.
     */
    onadd?: (where: Where, name: string) => void;
    /** Lets a level be renamed on its tag. The ground floor of a home without levels has the id "". */
    onrename?: (levelId: string, name: string) => void;
    /** The level being renamed, if any. */
    renaming?: string | null;
  } = $props();

  /** The spare level a new level is being named on, and what's typed in a name so far. */
  let naming = $state<Where | null>(null);
  let draft = $state("");

  function startNaming(where: Where) {
    naming = where;
    renaming = null;
    draft = "";
  }

  // Whoever asks for a level to be renamed, its tag starts with its name.
  let renamed: string | null = null;
  $effect(() => {
    if (renaming === renamed) return;
    renamed = renaming;
    if (renaming === null) return;
    naming = null;
    draft = shown.find((l) => l.id === renaming)?.name ?? "";
  });

  /** Saves what's typed: a new level on the spare one, or a level's new name. */
  function commit() {
    const name = draft.trim();
    if (naming && name) onadd?.(naming, name);
    if (renaming !== null) {
      const level = shown.find((l) => l.id === renaming);
      if (level && name && name !== level.name) onrename?.(renaming, name);
    }
    naming = null;
    renaming = null;
  }

  function cancel() {
    naming = null;
    renaming = null;
  }

  /** Leaving a field keeps a new name; a new level's half-typed one stays open to finish. */
  function leave() {
    if (!draft.trim()) cancel();
    else if (renaming !== null) commit();
  }

  function fieldKeys(event: KeyboardEvent) {
    // Arrow keys move the caret in a name, not between levels.
    event.stopPropagation();
    nameKeys(event, commit, cancel);
  }

  /** A name field takes the keyboard as it appears, with the name it starts with picked. */
  function focused(node: HTMLInputElement) {
    node.focus();
    requestAnimationFrame(() => node.select());
  }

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

  /** The rooms of a home without levels stand on a ground floor that isn't saved as one. */
  const shown = $derived<Pick<Place, "id" | "name">[]>(
    levels.length || !onadd ? levels : [{ id: "", name: "Ground floor" }],
  );
  /** Spare levels take a step below the lowest level and above the highest. */
  const spares = $derived(!!onadd);
  const floors = $derived(shown.length + (spares ? 2 : 0));
  /** The step a level, or a spare one, stands on. */
  const stepOf = (i: number) => i + (spares ? 1 : 0);
  const spareSteps: [Where, number][] = $derived([
    ["below", 0],
    ["above", floors - 1],
  ]);
  const isCurrent = (id: string) => id === (current ?? "");

  const ground = $derived(groundIndex(shown));
  const roomsOf = $derived(new Map(shown.map((l) => [l.id, fitLevel(layoutRooms(places, l.id || null), SIZE)])));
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
    const rise = (floors - 1) * RISE * Math.sin(tilt);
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
    if (at < 0) return;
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
        {@const [x1, y1] = view.project(x, y, stepOf(0) * RISE)}
        {@const [x2, y2] = view.project(x, y, stepOf(shown.length - 1) * RISE)}
        <line class="riser" {x1} {y1} {x2} {y2} />
      {/each}
      {#if spares}
        {#each spareSteps as [where, at] (where)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <g
            class="floor spare"
            class:hover={hovered === where || naming === where}
            onclick={() => startNaming(where)}
            onpointerenter={() => (hovered = where)}
            onpointerleave={() => (hovered = null)}
          >
            <polygon class="vacant" points={floor(outline.x, outline.y, outline.w, outline.h, at * RISE, INSET * 3)} />
          </g>
        {/each}
      {/if}
      {#each shown as level, i (level.id)}
        {@const rooms = roomsOf.get(level.id) ?? []}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <g
          class="floor"
          class:on={isCurrent(level.id)}
          class:hover={level.id === hovered}
          onclick={() => level.id && onpick(level.id)}
          onpointerenter={() => (hovered = level.id)}
          onpointerleave={() => (hovered = null)}
        >
          {#each rooms as r (r.id)}
            <polygon points={roomFloor(r, stepOf(i) * RISE)} />
          {:else}
            <polygon class="vacant" points={floor(outline.x, outline.y, outline.w, outline.h, stepOf(i) * RISE, INSET * 3)} />
          {/each}
        </g>
      {/each}
    </svg>

    {#each shown as level, i (level.id)}
      {#if renaming === level.id}
        {@render field(middle(stepOf(i)), levelCode(i, ground), `Name of ${level.name}`, level.name)}
      {:else}
        <!-- In the editor, clicking the level on screen (or double-clicking any) renames it. -->
        <button
          class="tag"
          class:hover={level.id === hovered}
          class:named={spares && isCurrent(level.id)}
          style:top="{middle(stepOf(i))}px"
          title={onrename && isCurrent(level.id) ? `Rename ${level.name}` : undefined}
          aria-pressed={isCurrent(level.id)}
          onclick={() => (onrename && isCurrent(level.id) ? (renaming = level.id) : level.id && onpick(level.id))}
          ondblclick={() => onrename && (renaming = level.id)}
          onpointerenter={() => (hovered = level.id)}
          onpointerleave={() => (hovered = null)}
        >
          <span class="mono code">{levelCode(i, ground)}</span>
          <span class="name">{level.name}</span>
        </button>
      {/if}
    {/each}

    {#if spares}
      {#each spareSteps as [where, at] (where)}
        {#if naming === where}
          {@render field(
            middle(at),
            levelCode(where === "above" ? shown.length : -1, ground),
            `Name of the new level ${where}`,
            where === "above" ? "Like First floor" : "Like Basement",
          )}
        {:else}
          <button
            class="tag add"
            class:hover={hovered === where}
            style:top="{middle(at)}px"
            onclick={() => startNaming(where)}
            onpointerenter={() => (hovered = where)}
            onpointerleave={() => (hovered = null)}
          >
            <span class="mono code">+</span>
            <span class="name">Level {where}</span>
          </button>
        {/if}
      {/each}
    {/if}
  </div>
</nav>

<!-- A name typed on a level's tag: the tag's own size and place, its code kept. -->
{#snippet field(top: number, code: string, label: string, placeholder: string)}
  <label class="tag field" style:top="{top}px">
    <span class="mono code">{code}</span>
    <input
      bind:value={draft}
      {placeholder}
      aria-label={label}
      use:focused
      onkeydown={fieldKeys}
      onblur={leave}
    />
  </label>
{/snippet}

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

  /* The spare levels: faint until pointed at, or while one is being named. */
  .floor.spare polygon.vacant {
    stroke: var(--ghost);
    stroke-dasharray: 6 12;
    transition: stroke 200ms;
  }

  .floor.spare.hover polygon.vacant {
    fill: transparent;
    stroke: var(--accent);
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
    letter-spacing: var(--caps);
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
  .tag.named .name,
  .tag:focus-visible .name {
    max-width: 140px;
    margin-left: 8px;
    opacity: 1;
  }

  .tag[aria-pressed="true"] {
    color: var(--text-strong);
  }

  /* In the editor the level on screen keeps its name out, as nothing else names it there. */
  .tag.named {
    background: var(--surface-2);
  }

  .tag.add .code {
    font-size: 12px;
  }

  .tag.add:hover,
  .tag.add.hover {
    color: var(--accent);
  }

  /* A tag being named: the same size and spot, with a field where the name goes. */
  .tag.field {
    z-index: 2;
    align-items: center;
    background: var(--surface-2);
    color: var(--text-strong);
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .tag.field .code {
    color: var(--accent);
  }

  .tag.field input {
    width: 128px;
    margin-left: 8px;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
  }

  .tag.field input::placeholder {
    color: var(--faint);
  }

  .tag[aria-pressed="true"] .code {
    color: var(--accent);
  }

  .tag:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>
