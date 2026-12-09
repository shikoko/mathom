<script lang="ts">
  // Value by room: what each room holds, as bars that fill in, biggest first.
  // Pointing at a room lifts it on the house.
  import { roomHue } from "../colours";
  import { money } from "../format";
  import { paths } from "../router.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { stats, places, box, onroom }: WidgetProps & { onroom?: (id: string | null) => void } = $props();

  // A room pointed at stops being lifted when the widget goes.
  $effect(() => () => onroom?.(null));

  const ROW = 30;
  const rooms = $derived(
    (stats?.rooms ?? [])
      .filter((r) => r.valueCents > 0)
      .sort((a, b) => b.valueCents - a.valueCents)
      .map((r) => ({ ...r, place: places.find((p) => p.id === r.id) })),
  );
  const fit = $derived(Math.max(1, Math.floor((box.height - 62) / ROW)));
  const max = $derived(Math.max(1, ...rooms.map((r) => r.valueCents)));
  const currency = $derived(stats?.currency ?? "EUR");
</script>

<Widget name="Value by room">
  {#snippet meta()}{#if stats?.value.totalCents}<b>{money(stats.value.totalCents, currency)}</b>{/if}{/snippet}
  {#if rooms.length}
    <div class="rows">
      {#each rooms.slice(0, fit) as room, i (room.id)}
        <a
          class="row"
          class:top={i === 0}
          href={paths.items(room.id)}
          onpointerenter={() => onroom?.(room.id)}
          onpointerleave={() => onroom?.(null)}
          onfocus={() => onroom?.(room.id)}
          onblur={() => onroom?.(null)}
        >
          <span class="name"><i class="swatch" style:background={roomHue(room.place?.color) ?? "var(--ghost)"}></i>{room.place?.name ?? "Room"}</span>
          <span class="bar"><i style:width="{(room.valueCents / max) * 100}%" style:animation-delay="{120 + i * 70}ms"></i></span>
          <span class="mono amount">{money(room.valueCents, currency)}</span>
        </a>
      {/each}
    </div>
    {#if rooms.length > fit}<p class="more">{rooms.length - fit} more rooms</p>{/if}
  {:else}
    <p class="none">Add what things cost to see what each room holds.</p>
  {/if}
</Widget>

<style>
  .rows {
    display: flex;
    flex-direction: column;
  }

  .row {
    display: grid;
    grid-template-columns: minmax(64px, 40%) 1fr auto;
    align-items: center;
    gap: 12px;
    height: 30px;
    font-size: 13px;
    color: var(--text-2);
  }

  .name {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .swatch {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 1px;
  }

  .bar {
    height: 6px;
    border-radius: 1px;
    background: var(--surface-3);
    overflow: hidden;
  }

  .bar i {
    display: block;
    height: 100%;
    background: var(--faint);
    transform-origin: left;
    animation: grow 700ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
    transition: background 160ms ease;
  }

  .top .bar i {
    background: var(--accent);
  }

  .amount {
    min-width: 52px;
    font-size: 12px;
    text-align: right;
  }

  .row:hover,
  .row:focus-visible {
    color: var(--text-strong);
  }

  .row:hover .bar i,
  .row:focus-visible .bar i {
    background: var(--text-strong);
  }

  .more,
  .none {
    margin-top: auto;
    font-size: 12px;
    color: var(--faint);
  }

  .none {
    margin-top: 0;
    font-size: 13px;
  }

  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
</style>
