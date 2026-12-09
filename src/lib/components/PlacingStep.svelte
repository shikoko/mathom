<script lang="ts">
  // On Places while getting started: which step this is, what to do, and
  // the way back to the others.
  import { STEPS } from "../firstRun.svelte";
  import { plural } from "../format";
  import { paths } from "../router.svelte";
  import Icon from "./Icon.svelte";

  let { placed }: { placed: number } = $props();
  const STEP = 1;
</script>

<div class="step">
  <span class="n mono">{STEPS[STEP].n}<span class="of">/{STEPS[STEPS.length - 1].n}</span></span>
  <div class="text">
    <p class="name">{STEPS[STEP].name}</p>
    <p class="about">Add the wardrobes, shelves and boxes to the room they're in. Drag one to move it to another room.</p>
  </div>
  {#if placed}<span class="placed mono">{plural(placed, "place")} added</span>{/if}
  <a class="btn" class:primary={placed > 0} href={paths.home()}
    >{placed ? "Next step" : "Back to first steps"}<Icon name="chevron" size={14} /></a
  >
</div>

<style>
  .step {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 10px 10px 12px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .n {
    flex: none;
    height: 36px;
    padding: 0 10px;
    display: flex;
    align-items: center;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }

  .of {
    opacity: 0.6;
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .name {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-strong);
  }

  .about {
    font-size: 13px;
    color: var(--muted);
  }

  .placed {
    font-size: 12px;
    color: var(--accent);
    white-space: nowrap;
  }

  .btn {
    flex: none;
    height: 34px;
    gap: 2px;
    font-size: 13px;
  }
</style>
