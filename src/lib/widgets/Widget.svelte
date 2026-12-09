<script lang="ts">
  // A widget's frame on Home: its name in small capitals, an optional figure
  // across from it, and what it shows below. `bleed` leaves the whole card to
  // what it shows, like a photo.
  import type { Snippet } from "svelte";

  let {
    name,
    meta,
    bleed = false,
    children,
  }: { name: string; meta?: Snippet; bleed?: boolean; children: Snippet } = $props();
</script>

<div class="widget" class:bleed>
  {#if !bleed}
    <header>
      <h2 class="label">{name}</h2>
      {#if meta}<span class="meta mono">{@render meta()}</span>{/if}
    </header>
  {/if}
  {@render children()}
</div>

<style>
  .widget {
    position: relative;
    height: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 18px;
  }

  .widget.bleed {
    padding: 0;
  }

  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }

  h2 {
    font-weight: 400;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .meta {
    font-size: 12px;
    color: var(--text-2);
    white-space: nowrap;
  }

  .meta :global(b) {
    font-weight: 400;
    color: var(--text-strong);
  }

  /* Widgets hold still when the system asks for less motion. */
  @media (prefers-reduced-motion: reduce) {
    .widget :global(*),
    .widget :global(*::before),
    .widget :global(*::after) {
      animation-duration: 1ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 1ms !important;
    }
  }
</style>
