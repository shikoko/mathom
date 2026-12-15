<!-- At the foot of a room's set: for a room with a shape scan and a look, which one shows;
     with its look showing, Look around (in and back out). -->
<script lang="ts">
  import type { HouseStage } from "../house3d/stage";
  import type { ScanShows } from "../models/panel";
  import { KINDS, SLOTS } from "../models/slots";
  import Icon from "./Icon.svelte";

  interface Props {
    stage: HouseStage | null;
    room: string;
    /** The room has both scans. */
    both: boolean;
    /** Its look has loaded and shows; the camera's inside it. */
    scan: boolean;
    inside: boolean;
    scans?: ScanShows;
  }

  let { stage, room, both, scan, inside, scans }: Props = $props();
</script>

<div class="scan-bar">
  {#if both && scans && !inside}
    <div class="segmented" role="group" aria-label="Which scan shows">
      {#each KINDS as kind (kind)}
        <button aria-pressed={scans.shows(room) === kind} onclick={() => scans.show(room, kind)}>{SLOTS[kind].name}</button>
      {/each}
    </div>
  {/if}
  {#if scan}
    <button class="btn" class:primary={!inside} onclick={() => stage?.setInside(!inside)}
      >{#if inside}<Icon name="back" size={14} stroke={2} />Back to the set{:else}Look around{/if}</button
    >
  {/if}
</div>

<style>
  .scan-bar {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .segmented {
    box-shadow: 0 4px 14px var(--shadow);
  }
</style>
