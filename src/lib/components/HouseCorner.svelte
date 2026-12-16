<!-- The 3D house's bottom right corner. Closer, further and back to as framed (the wheel, a pinch
     and the + - 0 keys do the same): in a set always, from afar once zoomed. From afar, back to the
     usual view once the house has been turned. In a set, for a room with scans, which shows and
     Look around. -->
<script lang="ts">
  import { app } from "../app.svelte";
  import type { HouseStage } from "../house3d/stage";
  import { ZOOM } from "../house3d/zoom";
  import type { ScanShows } from "../models/panel";
  import Icon from "./Icon.svelte";
  import SetScanBar from "./SetScanBar.svelte";

  interface Props {
    stage: HouseStage | null;
    /** The room open as a set. */
    focus: string | null;
    /** How close the camera has come to it: 1 as framed. */
    zoom: number;
    /** The room has both scans; its look has loaded and shows; the camera's inside it. */
    both: boolean;
    scan: boolean;
    inside: boolean;
    scans?: ScanShows;
    /** A panel is over the house's right side. */
    aside: boolean;
  }

  let { stage, focus, zoom, both, scan, inside, scans, aside }: Props = $props();

  const level = $derived(Math.round(zoom * 10) / 10);
  const whole = $derived(focus ? "The whole room" : "The whole home");
</script>

{#snippet zoomer()}
  <div class="zoom" role="group" aria-label="Zoom">
    <button title="Further (−)" aria-label="Zoom out" disabled={zoom <= ZOOM.least + 0.01} onclick={() => stage?.zoomBy(1 / ZOOM.step)}
      ><Icon name="minus" size={14} stroke={2} /></button
    >
    <button class="level" title="{whole} (0)" aria-label="Back to {whole.toLowerCase()}" disabled={level === 1} onclick={() => stage?.zoomReset()}
      >{level.toFixed(1)}×</button
    >
    <button title="Closer (+)" aria-label="Zoom in" disabled={zoom >= ZOOM.most - 0.01} onclick={() => stage?.zoomBy(ZOOM.step)}
      ><Icon name="plus" size={14} stroke={2} /></button
    >
  </div>
{/snippet}

{#if !focus && (app.orbited || zoom !== 1)}
  <div class="corner">
    {#if zoom !== 1}
      {@render zoomer()}
    {/if}
    {#if app.orbited}
      <button
        class="square"
        title="Back to the usual view"
        aria-label="Back to the usual view"
        onclick={() => (app.resetOrbit(), stage?.zoomReset())}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8" /></svg>
      </button>
    {/if}
  </div>
{:else if focus && !aside}
  <div class="corner">
    {#if !inside}
      {@render zoomer()}
    {/if}
    {#if scan || both}
      <SetScanBar {stage} room={focus} {both} {scan} {inside} {scans} />
    {/if}
  </div>
{/if}

<style>
  .corner {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .square,
  .zoom button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--muted);
  }

  .square:hover,
  .zoom button:enabled:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  .square svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .zoom {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius);
    background: var(--surface-2);
    box-shadow: 0 4px 14px var(--shadow);
  }

  .zoom button {
    border-radius: var(--radius-s);
  }

  .zoom button:disabled {
    color: var(--faint);
  }

  .zoom .level {
    width: 46px;
    font-family: var(--mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .zoom .level:disabled {
    color: var(--muted);
  }
</style>
