<!-- A room's two scans, side by side in its panel: its shape (a mesh: walls, size and the
     furniture it finds) and its look (a splat, to look around in). Picking one shows it in
     the panel and in the set; a scan coming in says which of the two it fills. -->
<script lang="ts">
  import type { ModelKind } from "../api";
  import { models } from "./models.svelte";
  import { fillsNote, KINDS, SLOTS } from "./slots";

  interface Props {
    room: string;
    /** The kind of scan coming in, if one is. */
    incoming: ModelKind | null;
  }

  let { room, incoming }: Props = $props();

  const shows = $derived(models.shows(room));
  const names = $derived({ mesh: models.keptOf(room, "mesh")?.fileName, splat: models.keptOf(room, "splat")?.fileName });
</script>

{#if incoming}
  <p class="fills"><span class="label">{SLOTS[incoming].name}</span>{fillsNote(incoming, names)}</p>
{:else}
  <div class="slots" role="radiogroup" aria-label="The room's scans">
    {#each KINDS as kind (kind)}
      {@const kept = models.keptOf(room, kind)}
      <button class="slot" role="radio" aria-checked={shows === kind} onclick={() => models.show(room, kind)}>
        <span class="label">{SLOTS[kind].name}</span>
        <span class="one-line" class:none={!kept} title={kept?.fileName}>{kept?.fileName ?? "None yet"}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .slots {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }

  .slot {
    display: grid;
    gap: 3px;
    min-width: 0;
    padding: 8px 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text-2);
    font-size: 12px;
    text-align: left;
  }

  .slot:hover {
    background: var(--surface-3);
  }

  .slot[aria-checked="true"] {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  .slot[aria-checked="true"] .label {
    color: var(--accent);
  }

  .none {
    color: var(--faint);
  }

  .fills {
    display: grid;
    gap: 4px;
    margin: 0;
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.5;
  }

  .fills .label {
    color: var(--accent);
  }
</style>
