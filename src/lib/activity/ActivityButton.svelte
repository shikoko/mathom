<script lang="ts">
  // Activity's way in, in the top bar, once an AI app has changed something.
  // It lights up and counts the changes made since you last looked.
  import { paths, router } from "../router.svelte";
  import { activity } from "./state.svelte";
</script>

<a
  class="btn activity"
  href={paths.activity()}
  aria-current={router.current.name === "activity" ? "page" : undefined}
  title="What AI apps changed, to undo"
>
  <span class="led" class:idle={activity.unseen === 0} aria-hidden="true"></span>
  Activity
  {#if activity.unseen}<span class="mono count" aria-label="{activity.unseen} new">{activity.unseen}</span>{/if}
</a>

<style>
  .activity {
    view-transition-name: activity-button;
    height: 40px;
    gap: 10px;
    background: transparent;
    color: var(--text-2);
  }

  .activity:hover,
  .activity[aria-current="page"] {
    background: var(--surface-2);
    color: var(--text-strong);
  }

  .led {
    width: 6px;
    height: 6px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .led.idle {
    background: var(--surface-5);
    box-shadow: none;
  }

  .count {
    padding: 1px 6px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
  }
</style>
