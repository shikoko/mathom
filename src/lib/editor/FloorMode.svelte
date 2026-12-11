<script lang="ts">
  // Floor mode, said where the eye is: Grow or Trim, what dragging does, the
  // brush's colours, and the way out.
  import { cap, shortcut } from "../platform";
  import "./strip.css";

  interface Props {
    /** The room or zone whose floor changes. */
    name: string;
    /** What dragging does, in a sentence. */
    how: string;
    /** Trim takes floor away; Grow, its other side, adds it. */
    erasing: boolean;
    onerase: (erase: boolean) => void;
    onend: () => void;
    /** The strip's height, which the plan keeps clear of. */
    height?: number;
  }

  let { name, how, erasing, onerase, onend, height = $bindable(0) }: Props = $props();
</script>

<div class="plan-strip" role="region" aria-label="Floor mode for {name}" bind:offsetHeight={height}>
  <div class="switch" role="group" aria-label="Brush">
    <button class:on={!erasing} aria-pressed={!erasing} aria-keyshortcuts="F" onclick={() => onerase(false)}>Grow</button>
    <button class:on={erasing} class:trim={erasing} aria-pressed={erasing} aria-keyshortcuts="X" onclick={() => onerase(true)}>Trim</button>
  </div>
  <p class="how">{how}</p>
  <div class="end">
    <button class="btn" onclick={onend} title="End floor mode ({shortcut(['esc'])})">Done {erasing ? "trimming" : "growing"}</button>
  </div>
  <ul class="legend mono" aria-label="What the brush's colours mean">
    {#each [["add", "grows"], ["remove", "trims"], ["cant", "can't, says why"]] as [kind, words] (kind)}
      <li>
        <svg class="swatch {kind}" viewBox="0 0 12 12" aria-hidden="true">
          <rect x="1.5" y="1.5" width="9" height="9" stroke-dasharray="0 3" />
        </svg>{words}
      </li>
    {/each}
    <li><kbd>{cap("alt")}</kbd>hold to swap</li>
  </ul>
</div>

<style>
  /* Red, like the brush that takes floor away. */
  .switch button.trim {
    color: var(--danger);
  }

  .legend {
    grid-column: 2;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    font-size: 11px;
    color: var(--faint);
  }

  .legend li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  /* The same dotted squares as the brush. */
  .swatch {
    width: 12px;
    height: 12px;
  }

  .swatch rect {
    stroke-width: 1.5;
    stroke-linecap: round;
    fill-opacity: 0.2;
  }

  .swatch.add rect {
    fill: var(--accent);
    stroke: var(--accent);
  }

  .swatch.remove rect {
    fill: var(--danger);
    stroke: var(--danger);
  }

  .swatch.cant rect {
    fill: var(--muted);
    stroke: var(--muted);
  }
</style>
