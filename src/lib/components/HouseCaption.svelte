<!-- The house tile's legend, in its bottom left: the room open as a set (or the level) with how
     much is in it, and the room's things as pills. Inside a room's scan the scan fills the tile,
     so the legend keeps clear of its edges and its name sits on a backing it can be read on. -->
<script lang="ts">
  import type { ItemSummary } from "../api";
  import { withinRoom } from "../format";
  import { paths } from "../router.svelte";
  import Thumb from "./Thumb.svelte";

  interface Props {
    heading: string;
    summary: string;
    /** The room's things, or null for a level, which shows none. */
    items?: ItemSummary[] | null;
    /** Where "N more" leads, past the first `pills`. */
    moreHref?: string;
    pills?: number;
    /** The house fills the tile: the camera's inside a room's scan, or has come close. */
    inside?: boolean;
  }

  let { heading, summary, items = null, moreHref = "", pills = 8, inside = false }: Props = $props();
</script>

<div class="caption" class:inside>
  <div class="room-head">
    <h1>{heading}</h1>
    <p>{summary}</p>
  </div>
  {#if items}
    <div class="pills">
      {#each items.slice(0, pills) as item (item.id)}
        <a class="pill" href={paths.item(item.id)}>
          <Thumb src={item.cover} />
          {item.name}
          {#if withinRoom(item.placePath)}<span class="faint">{withinRoom(item.placePath)}</span>{/if}
        </a>
      {/each}
      {#if items.length > pills}
        <a class="pill more" href={moreHref}>{items.length - pills} more</a>
      {/if}
    </div>
  {/if}
</div>

<style>
  .caption {
    position: absolute;
    z-index: 2;
    left: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    max-width: min(60%, 640px);
    pointer-events: none;
    transition:
      left 0.3s ease,
      bottom 0.3s ease;
  }

  .caption > * {
    pointer-events: auto;
  }

  /* As far in from the scan's edges as the button that steps back out. */
  .caption.inside {
    left: 12px;
    bottom: 12px;
    gap: 8px;
  }

  .room-head {
    border-radius: var(--radius);
    transition:
      padding 0.3s ease,
      background 0.3s ease;
  }

  .inside .room-head {
    padding: 8px 12px;
    background: color-mix(in srgb, var(--surface-1) 82%, transparent);
    backdrop-filter: blur(12px);
  }

  .room-head p {
    margin-top: 4px;
    font-size: 13px;
    color: var(--muted);
  }

  h1 {
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .pill {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 12px 0 6px;
    border-radius: var(--radius);
    background: var(--surface-2);
    font-size: 13px;
  }

  .pill:hover {
    background: var(--surface-3);
  }

  .pill.more {
    padding: 0 12px;
    color: var(--muted);
  }
</style>
