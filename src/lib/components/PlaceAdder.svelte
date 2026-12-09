<script lang="ts">
  // Adds places inside another, and says which. It stays open for the next
  // one until it's closed.
  import { api, type Place, type PlaceKind } from "../api";
  import { app } from "../app.svelte";
  import { KIND_LABEL } from "../placeKinds";
  import Icon from "./Icon.svelte";

  let {
    parent,
    kinds,
    onadded,
    onclose,
  }: {
    parent: Place;
    kinds: PlaceKind[];
    onadded: (place: Place) => void;
    onclose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let kind = $state<PlaceKind>(kinds[0]);
  let name = $state("");
  let field: HTMLInputElement | undefined = $state();

  $effect(() => field?.focus());

  const HINT: Record<PlaceKind, string> = {
    home: "",
    level: "Like First floor",
    room: "Like Garage",
    zone: "",
    furniture: "Like Wardrobe or Shelf unit",
    container: "Like Tools box or Cable bag",
  };

  async function add() {
    if (!name.trim()) return;
    try {
      const added = await api.createPlace({ parentId: parent.id, kind, name: name.trim() });
      name = "";
      onadded(added);
      app.changed();
      field?.focus();
    } catch (error) {
      app.fail(error);
    }
  }
</script>

<div class="adder">
  {#if kinds.length > 1}
    <div class="segmented" role="group" aria-label="Kind of place">
      {#each kinds as k (k)}
        <button aria-pressed={kind === k} onclick={() => (kind = k)}>{KIND_LABEL[k]}</button>
      {/each}
    </div>
  {/if}
  <div class="line">
    <input
      bind:this={field}
      bind:value={name}
      placeholder={HINT[kind]}
      aria-label="Name of the new {KIND_LABEL[kind].toLowerCase()} in {parent.name}"
      onkeydown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void add();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          onclose();
        }
      }}
    />
    <button class="btn primary go" onclick={add} disabled={!name.trim()}>Add to {parent.name}</button>
    <button class="btn icon shut" title="Stop adding" aria-label="Stop adding" onclick={onclose}
      ><Icon name="close" size={14} /></button
    >
  </div>
</div>

<style>
  .adder {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    border-radius: var(--radius);
    background: var(--surface-3);
  }

  .line {
    align-self: stretch;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  input {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-1);
    font-size: 14px;
  }

  .go {
    height: 34px;
    max-width: 55%;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
    white-space: nowrap;
  }

  .shut {
    flex: none;
    width: 30px;
    height: 30px;
    background: transparent;
  }
</style>
