<script lang="ts">
  // An item's papers on its page, like its manual or the receipt, each
  // opening on Papers. A paper says which item it's for in its own form.
  import Icon from "../components/Icon.svelte";
  import { paths } from "../router.svelte";
  import { kindOne, pagesOf } from "./model";
  import { papers } from "./state.svelte";

  let { itemId }: { itemId: string } = $props();

  $effect(() => papers.start());
  const list = $derived(papers.forItem(itemId));
</script>

{#if list.length}
  <div class="papers">
    <span class="label">Papers</span>
    <div class="row">
      {#each list as p (p.id)}
        {@const n = pagesOf(p).length}
        <a class="paper" href={paths.papers(p.id)}>
          <Icon name="papers" size={16} />
          <span class="one-line">{p.title}</span>
          <span class="mono kind">{kindOne(p.kind).toUpperCase()}{n > 1 ? ` · ${n} PAGES` : ""}</span>
        </a>
      {/each}
    </div>
  </div>
{/if}

<style>
  .papers {
    display: flex;
    align-items: baseline;
    gap: 16px;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .paper {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 320px;
    height: 36px;
    padding: 0 12px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text);
    font-size: 13px;
  }

  .paper:hover {
    background: var(--surface-3);
  }

  .kind {
    flex: none;
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }
</style>
