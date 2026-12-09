<script lang="ts">
  // Recently added: the last things you added, newest first, as many as fit.
  // Narrow, when each was added goes under its name.
  import type { ItemSummary } from "../api";
  import { addedLabel } from "../format";
  import { paths } from "../router.svelte";

  let { items, box }: { items: ItemSummary[] | null; box: { width: number; height: number } } = $props();

  const small = $derived(box.height <= 130);
  const narrow = $derived(box.width < 200);
  /** A row is 40px. */
  const fit = $derived(Math.max(1, Math.floor((box.height - (small ? 24 : 36) - 22) / 40)));
</script>

<div class="list" class:small class:narrow>
  <h2 class="label one-line">Recently added</h2>
  {#each items?.slice(0, fit) ?? [] as item (item.id)}
    <a class="recent" href={paths.item(item.id)}>
      <span class="one-line" data-hero="name">{item.name}</span><span class="mono faint">{addedLabel(item.createdAt)}</span>
    </a>
  {:else}
    <p class="none">Things you add show up here.</p>
  {/each}
</div>

<style>
  .list {
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 18px;
  }

  .list.small {
    padding: 12px 14px;
  }

  h2 {
    margin-bottom: 8px;
    font-weight: 400;
  }

  .recent {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    height: 40px;
  }

  .narrow .recent {
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 2px;
  }

  .narrow .recent span {
    line-height: 15px;
  }

  .recent:hover {
    color: var(--text-strong);
  }

  .recent span {
    font-size: 12px;
  }

  .recent .mono {
    flex: none;
    white-space: nowrap;
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }
</style>
