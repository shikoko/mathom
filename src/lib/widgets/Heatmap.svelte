<script lang="ts">
  // Room heatmap: the level's plan from above, each room as bright as what it
  // holds. Every few seconds it turns to the next measure, and a scan line
  // repaints the rooms as it passes. Picking a measure keeps it.
  import type { RoomStats } from "../api";
  import { monoWidth, textWidth } from "../fit";
  import { money, plural } from "../format";
  import { cornersOf, layoutRooms } from "../plan";
  import { paths } from "../router.svelte";
  import { middleOf } from "../shape";
  import { reduced, ticker } from "./motion.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let {
    stats,
    places,
    box,
    level,
    onroom,
  }: WidgetProps & { level: string | null; onroom?: (id: string | null) => void } = $props();

  // A room pointed at stops being lifted when the widget goes.
  $effect(() => () => onroom?.(null));

  const currency = $derived(stats?.currency ?? "EUR");
  const MEASURES = [
    { name: "Things", of: (r: RoomStats) => r.count, say: (n: number) => plural(n, "thing") },
    { name: "Value", of: (r: RoomStats) => r.valueCents, say: (n: number) => money(n, currency) },
    { name: "No photo", of: (r: RoomStats) => r.withoutPhoto, say: (n: number) => `${n} without a photo` },
  ];

  const tick = ticker(5200);
  let picked = $state<number | null>(null);
  const shown = $derived(picked ?? tick.n % MEASURES.length);

  // Each change of measure sweeps across from the left, over the last one.
  let before = $state(0);
  let sweep = $state(1);
  $effect(() => {
    const next = shown;
    if (reduced) {
      before = next;
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min((now - start) / 1100, 1);
      sweep = k * k * (3 - 2 * k);
      if (k < 1) frame = requestAnimationFrame(step);
      else before = next;
    };
    sweep = 0;
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  });

  const empty: RoomStats = { id: "", count: 0, valueCents: 0, withoutPhoto: 0 };
  const rooms = $derived(
    layoutRooms(places, level).map((shape) => {
      const corners = cornersOf(shape);
      return { ...shape, corners, middle: middleOf(corners), stat: stats?.rooms.find((r) => r.id === shape.id) ?? empty };
    }),
  );

  const bounds = $derived.by(() => {
    const xs = rooms.flatMap((r) => r.corners.map((p) => p.x));
    const ys = rooms.flatMap((r) => r.corners.map((p) => p.y));
    if (!xs.length) return { x: 0, y: 0, w: 1, h: 1 };
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x: x - 6, y: y - 6, w: Math.max(...xs) - x + 12, h: Math.max(...ys) - y + 12 };
  });
  /** Plan units to a screen pixel, so the plan fits the space under the header. */
  const k = $derived(Math.max(bounds.w / Math.max(box.width - 36, 40), bounds.h / Math.max(box.height - 86, 40)));

  const heat = (m: number) => {
    const max = Math.max(1, ...rooms.map((r) => MEASURES[m].of(r.stat)));
    return (r: (typeof rooms)[number]) => MEASURES[m].of(r.stat) / max;
  };
  const fill = (t: number) =>
    t <= 0 ? "var(--surface-3)" : `color-mix(in srgb, var(--accent) ${Math.round(12 + t * 78)}%, var(--surface-3))`;
  const hottest = $derived([...rooms].sort((a, b) => MEASURES[shown].of(b.stat) - MEASURES[shown].of(a.stat))[0]);
  const figure = (r: (typeof rooms)[number]) =>
    shown === 1 ? money(r.stat.valueCents, currency) : String(MEASURES[shown].of(r.stat));
  const points = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x},${p.y}`).join(" ");

  /** A room's name and figure go on it only where they fit inside it. */
  const labels = (r: (typeof rooms)[number]) => {
    const w = r.rect.w / k - 8;
    const h = r.rect.h / k;
    const name = h > 30 && textWidth(r.name, 10.5) <= w;
    const value = h > 16 && monoWidth(figure(r), 10) <= w;
    return { name, value };
  };

  /**
   * Narrow, the three measures don't fit beside the name: only the one shown
   * is there, and it turns to the next when pressed.
   */
  const measuresWidth = MEASURES.reduce((sum, m) => sum + monoWidth(m.name, 10, 0.04) + 14, 0);
  const narrow = $derived(box.width - 36 < monoWidth("Room heatmap", 11, 0.08) + 12 + measuresWidth);

  const id = `heat-${Math.random().toString(36).slice(2, 8)}`;
</script>

<Widget name="Room heatmap">
  {#snippet meta()}
    <span class="measures">
      {#if narrow}
        {@const after = MEASURES[(shown + 1) % MEASURES.length].name}
        <button aria-pressed="true" title="Show {after.toLowerCase()}" onclick={() => (picked = (shown + 1) % MEASURES.length)}
          >{MEASURES[shown].name}</button
        >
      {:else}
        {#each MEASURES as m, i (m.name)}
          <button aria-pressed={i === shown} onclick={() => (picked = i)}>{m.name}</button>
        {/each}
      {/if}
    </span>
  {/snippet}
  {#if rooms.length}
    <div class="plot">
      <svg viewBox="{bounds.x} {bounds.y} {bounds.w} {bounds.h}" width={bounds.w / k} height={bounds.h / k} role="img" aria-label="Rooms by {MEASURES[shown].name.toLowerCase()}">
        <defs>
          <clipPath id={id}>
            <rect x={bounds.x} y={bounds.y} width={bounds.w * sweep} height={bounds.h} />
          </clipPath>
          <linearGradient id="{id}-trail">
            <stop offset="0" stop-color="var(--accent)" stop-opacity="0" />
            <stop offset="1" stop-color="var(--accent)" stop-opacity="0.22" />
          </linearGradient>
        </defs>
        {#each [before, shown] as m, layer (layer)}
          {@const h = heat(m)}
          <g clip-path={layer === 1 ? `url(#${id})` : undefined}>
            {#each rooms as r (r.id)}
              <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
              <polygon
                points={points(r.corners)}
                style:fill={fill(h(r))}
                stroke-width={2.2 * k}
                onpointerenter={() => onroom?.(r.id)}
                onpointerleave={() => onroom?.(null)}
                onclick={() => (location.hash = paths.items(r.id))}
              />
            {/each}
          </g>
        {/each}
        {#if sweep > 0 && sweep < 1}
          <rect x={bounds.x + bounds.w * sweep - 40 * k} y={bounds.y} width={40 * k} height={bounds.h} fill="url(#{id}-trail)" />
          <rect class="scan" x={bounds.x + bounds.w * sweep - 1.5 * k} y={bounds.y} width={3 * k} height={bounds.h} />
        {/if}
        {#each rooms as r (r.id)}
          {@const fits = labels(r)}
          {@const bright = heat(shown)(r) > 0.55}
          {#if fits.name}
            <text class="room" class:bright x={r.middle.x} y={r.middle.y - 3 * k} style:font-size="{10.5 * k}px">{r.name}</text>
          {/if}
          {#if fits.value}
            <text class="figure" class:bright x={r.middle.x} y={r.middle.y + (fits.name ? 10 : 3.5) * k} style:font-size="{10 * k}px"
              >{figure(r)}</text
            >
          {/if}
        {/each}
      </svg>
    </div>
    {#if hottest && MEASURES[shown].of(hottest.stat) > 0}
      <p class="foot one-line"><b>{hottest.name}</b> has the most · {MEASURES[shown].say(MEASURES[shown].of(hottest.stat))}</p>
    {:else}
      <p class="foot one-line">Nothing to show for this yet.</p>
    {/if}
  {:else}
    <p class="none">Rooms you draw on the plan show up here.</p>
  {/if}
</Widget>

<style>
  .measures {
    display: inline-flex;
    gap: 2px;
  }

  .measures button {
    height: 20px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--faint);
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .measures button[aria-pressed="true"] {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  .plot {
    flex: 1;
    min-height: 0;
    display: grid;
    place-items: center;
  }

  svg {
    overflow: visible;
  }

  polygon {
    cursor: pointer;
    stroke: var(--surface-2);
    stroke-linejoin: round;
    transition: filter 160ms ease;
  }

  polygon:hover {
    filter: brightness(1.4);
  }

  .scan {
    fill: var(--accent);
  }

  text {
    text-anchor: middle;
    pointer-events: none;
  }

  .room {
    font-family: var(--font);
    fill: var(--text-2);
  }

  .figure {
    font-family: var(--mono);
    fill: var(--text-2);
    opacity: 0.8;
  }

  .bright {
    fill: var(--accent-ink);
  }

  .foot {
    font-size: 12px;
    color: var(--faint);
  }

  .foot b {
    font-weight: 500;
    color: var(--text-2);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }
</style>
