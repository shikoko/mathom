<script lang="ts">
  // Ending soon: the warranties that run out in the next 90 days, soonest
  // first, as many as fit. Narrow, the countdown moves under the name, so
  // the name keeps the whole width.
  import type { ItemSummary } from "../api";
  import { countdown, daysUntil, roomName } from "../format";
  import { paths } from "../router.svelte";

  let { items, box }: { items: ItemSummary[] | null; box: { width: number; height: number } } = $props();

  const small = $derived(box.height <= 130);
  const narrow = $derived(box.width < 200);
  /** A row is 48px: the name, and what ends and where under it. */
  const fit = $derived(Math.max(1, Math.floor((box.height - (small ? 24 : 36) - 22) / 48)));
</script>

<div class="list" class:small>
  <h2 class="label one-line">Ending soon</h2>
  {#each items?.slice(0, fit) ?? [] as item (item.id)}
    {@const left = countdown(daysUntil(item.warrantyUntil!))}
    {@const room = roomName(item.placePath)}
    <a class="soon" href={paths.item(item.id)}>
      <div class="what">
        <div class="name one-line" data-hero="name">{item.name}</div>
        {#if narrow}
          <div class="sub one-line"><span class="mono in">{left.value} {left.unit}</span>{room ? ` · ${room}` : ""}</div>
        {:else}
          <div class="sub one-line">Warranty{room ? ` · ${room}` : ""}</div>
        {/if}
      </div>
      {#if !narrow}<div class="count mono">{left.value}<span> {left.unit}</span></div>{/if}
    </a>
  {:else}
    <p class="none">No warranties end in the next 90 days.</p>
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

  .soon {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    height: 48px;
  }

  .what {
    min-width: 0;
  }

  .name {
    font-size: 14px;
    font-weight: 500;
    line-height: 18px;
  }

  .soon:hover .name {
    color: var(--text-strong);
  }

  .sub {
    margin-top: 2px;
    font-size: 12px;
    line-height: 16px;
    color: var(--faint);
  }

  .in {
    color: var(--accent);
  }

  .count {
    flex: none;
    font-size: 22px;
    color: var(--accent);
    white-space: nowrap;
  }

  .count span {
    font-size: 12px;
    color: var(--muted);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }
</style>
