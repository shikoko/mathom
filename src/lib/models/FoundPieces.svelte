<!-- The pieces a room's scan found, in its panel: each ticked one goes in the room, a new one
     made or one of the room's moved to where the scan has it. -->
<script lang="ts">
  import type { Found } from "./panel";

  interface Props {
    /** Changed in place: ticking one takes it. */
    found: Found[];
    /** The room they go in, as said: its name, or "the room" for a new one. */
    into: string;
    nameOf: (id: string) => string;
  }

  let { found, into, nameOf }: Props = $props();
</script>

<div class="found">
  <span class="label">Found in the scan</span>
  {#each found as f, i (i)}
    <label class="found-row">
      <input type="checkbox" bind:checked={f.take} />
      <span class="one-line">{f.pin ? nameOf(f.pin) : f.piece.name}</span>
      <span class="tag mono">{f.pin ? "moves" : "new"}</span>
    </label>
  {/each}
  <p class="hint">Ticked pieces go in {into}; yours move to where the scan has them.</p>
</div>

<style>
  .found {
    display: grid;
    gap: 6px;
  }

  .found-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: var(--text);
    font-size: 13px;
  }

  .found-row input {
    flex: none;
    margin: 0;
    accent-color: var(--accent);
  }

  .found-row .tag {
    flex: none;
    margin-left: auto;
    color: var(--faint);
    font-size: 10px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .hint {
    margin: 0;
    color: var(--faint);
    font-size: 12px;
    line-height: 1.5;
  }
</style>
