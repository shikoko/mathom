<script lang="ts">
  // One place words looked for were found in a paper: a few words either
  // side with the found ones lit, and the page they're on.
  import type { PaperHit } from "../api";

  let { hit, page = null }: { hit: PaperHit; page?: number | null } = $props();
</script>

<span class="hit">
  <span class="where mono">{page != null ? `P${page}` : "INFO"}</span>
  <span class="few-lines">
    {#each hit.words as run, i (i)}{#if run.lit}<mark>{run.text}</mark>{:else}{run.text}{/if}{/each}
  </span>
</span>

<style>
  .hit {
    display: flex;
    gap: 8px;
    align-items: baseline;
    min-width: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--muted);
  }

  .where {
    flex: none;
    min-width: 28px;
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  mark {
    padding: 0 2px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--notice) 28%, transparent);
    color: var(--text-strong);
  }
</style>
