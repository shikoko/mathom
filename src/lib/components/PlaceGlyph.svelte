<script lang="ts">
  // What kind of place a row is, at a glance: a room in its plan colour, a
  // dashed zone, a cabinet for furniture, a lidded box for boxes and bags.
  import type { PlaceKind } from "../api";
  import { roomHue } from "../colours";

  let { kind, color = null, size = 16 }: { kind: PlaceKind; color?: string | null; size?: number } = $props();
  const hue = $derived(roomHue(color) ?? "var(--surface-5)");
</script>

<svg class="glyph" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
  {#if kind === "room"}
    <rect x="2" y="2" width="12" height="12" rx="2" style:fill={hue} />
  {:else if kind === "zone"}
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 2" />
  {:else if kind === "furniture"}
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4" />
    <path d="M2.5 8h11M8 2.5v11" stroke="currentColor" stroke-width="1.4" />
  {:else if kind === "container"}
    <rect x="3" y="6" width="10" height="7.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4" />
    <path d="M2 3.5h12v2.5H2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
  {:else if kind === "level"}
    <path
      d="M8 2 14 5 8 8 2 5zM2 8.5 8 11.5 14 8.5M2 11.5 8 14.5 14 11.5"
      fill="none"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linejoin="round"
    />
  {/if}
</svg>

<style>
  .glyph {
    flex: none;
    display: block;
  }
</style>
