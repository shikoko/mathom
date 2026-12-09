<script lang="ts">
  // The tree of places: rooms in the home, furniture in rooms, boxes anywhere.
  import { api, type Place, type PlaceKind } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { plural } from "../format";
  import { drawn } from "../motion";
  import { paths } from "../router.svelte";

  let { addTo = null }: { addTo?: string | null } = $props();

  let places = $state<Place[]>([]);
  let renaming = $state<string | null>(null);
  let draft = $state("");
  let addingTo = $state<string | null>(null);
  let newKind = $state<PlaceKind>("room");
  let newName = $state("");

  // Asked to add inside a place, the form opens there as soon as it loads.
  let opened = false;

  $effect(() => {
    void app.version;
    api.places().then((p) => {
      places = p;
      const parent = !opened && addTo ? p.find((place) => place.id === addTo) : undefined;
      opened = true;
      if (parent) startAdd(parent);
      drawn();
    }, app.fail);
  });

  const home = $derived(places.find((p) => p.kind === "home") ?? null);
  const hasLevels = $derived(places.some((p) => p.kind === "level"));

  function kindsInside(kind: PlaceKind): PlaceKind[] {
    if (kind === "home") return hasLevels ? ["level"] : ["room", "level"];
    if (kind === "level") return ["room"];
    // Zones are drawn on the plan, so they're added there.
    if (kind === "room" || kind === "zone") return ["furniture", "container"];
    return ["container"];
  }

  const KIND_LABEL: Record<PlaceKind, string> = {
    home: "Home",
    level: "Level",
    room: "Room",
    zone: "Zone",
    furniture: "Furniture",
    container: "Box or bag",
  };

  function startAdd(parent: Place) {
    addingTo = parent.id;
    newKind = kindsInside(parent.kind)[0];
    newName = "";
  }

  async function add(parent: Place) {
    if (!newName.trim()) return;
    try {
      await api.createPlace({ parentId: parent.id, kind: newKind, name: newName });
      newName = "";
      app.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  async function rename(place: Place) {
    // Escape cancels first, so a blur that follows it saves nothing.
    if (renaming !== place.id) return;
    const name = draft.trim();
    renaming = null;
    if (!name || name === place.name) return;
    try {
      await api.updatePlace(place.id, { name });
      app.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  async function remove(place: Place) {
    try {
      await api.deletePlace(place.id);
      app.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  function keys(event: KeyboardEvent, onEnter: () => void, onEscape: () => void) {
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      onEscape();
    }
  }
</script>

<div class="screen">
  <div class="head">
    <div>
      <a class="back" href={paths.home()}><Icon name="back" />Home</a>
      <h1>Places</h1>
      <p class="muted">Levels and rooms, the furniture in them, and the boxes and bags that hold things.</p>
    </div>
    {#if home}
      <button class="btn" onclick={() => startAdd(home)}><Icon name="plus" />{hasLevels ? "Add level" : "Add room"}</button>
    {/if}
  </div>

  <div class="tree" role="list">
    {#each places.filter((p) => p.kind !== "home") as place (place.id)}
      {@const depth = place.ancestors.length - 1}
      <div
        class="row"
        role="listitem"
        style:--depth={depth}
        class:room={place.kind === "room"}
        class:level={place.kind === "level"}
      >
        {#if renaming === place.id}
          <!-- svelte-ignore a11y_autofocus -->
          <input
            class="rename"
            bind:value={draft}
            autofocus
            aria-label="New name for {place.name}"
            onblur={() => rename(place)}
            onkeydown={(e) => keys(e, () => rename(place), () => (renaming = null))}
          />
        {:else}
          <a class="name" href={paths.items(place.id)}>{place.name}</a>
        {/if}
        <span class="kind mono">{KIND_LABEL[place.kind].toUpperCase()}</span>
        <span class="count mono">{place.totalCount ? plural(place.totalCount, "item") : ""}</span>
        <div class="tools">
          <button
            class="btn icon"
            title="Add a place inside {place.name}"
            aria-label="Add a place inside {place.name}"
            onclick={() => startAdd(place)}><Icon name="plus" /></button
          >
          <button
            class="btn"
            onclick={() => {
              renaming = place.id;
              draft = place.name;
            }}>Rename</button
          >
          <button class="btn icon" title="Delete {place.name}" aria-label="Delete {place.name}" onclick={() => remove(place)}
            ><Icon name="trash" /></button
          >
        </div>
      </div>
      {#if addingTo === place.id}
        {@render adder(place, depth + 1)}
      {/if}
    {/each}
    {#if home && addingTo === home.id}
      {@render adder(home, 0)}
    {/if}
    {#if places.length === 1}
      <p class="empty">No rooms yet. Add the rooms of your home to start.</p>
    {/if}
  </div>
</div>

{#snippet adder(parent: Place, depth: number)}
  <div class="row adding" style:--depth={depth}>
    {#if kindsInside(parent.kind).length > 1}
      <div class="segmented" role="group" aria-label="Kind of place">
        {#each kindsInside(parent.kind) as kind}
          <button aria-pressed={newKind === kind} onclick={() => (newKind = kind)}>{KIND_LABEL[kind]}</button>
        {/each}
      </div>
    {/if}
    <!-- svelte-ignore a11y_autofocus -->
    <input
      bind:value={newName}
      autofocus
      aria-label="Name of the new {KIND_LABEL[newKind].toLowerCase()}"
      placeholder={newKind === "room"
        ? "Room name, like Garage"
        : newKind === "level"
          ? "Level name, like First floor"
          : newKind === "furniture"
            ? "Like Shelf unit"
            : "Like Tools box"}
      onkeydown={(e) => keys(e, () => add(parent), () => (addingTo = null))}
    />
    <button class="btn" onclick={() => (addingTo = null)}>Done</button>
    <button class="btn add" onclick={() => add(parent)} disabled={!newName.trim()}>Add</button>
  </div>
{/snippet}

<style>
  .screen {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 920px;
    width: 100%;
    padding: 16px 24px 8px;
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    margin-bottom: 4px;
    color: var(--muted);
    font-size: 14px;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .head p {
    margin-top: 6px;
  }

  .tree {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 0 8px 0 calc(12px + var(--depth) * 24px);
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  .row.room {
    margin-top: 8px;
    background: var(--surface-2);
  }

  .row.level {
    margin-top: 20px;
    background: transparent;
  }

  .row.level .name {
    font-size: 15px;
    font-weight: 600;
  }

  .row:first-child {
    margin-top: 0;
  }

  .name {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    font-weight: 500;
  }

  .name:hover {
    color: var(--accent);
  }

  .kind {
    width: 96px;
    font-size: 11px;
    color: var(--faint);
  }

  .count {
    width: 72px;
    font-size: 12px;
    color: var(--muted);
    text-align: right;
  }

  .tools {
    display: flex;
    gap: 4px;
    opacity: 0;
  }

  .row:hover .tools,
  .tools:focus-within {
    opacity: 1;
  }

  .tools .btn {
    height: 32px;
    background: transparent;
  }

  .tools .btn:hover {
    background: var(--surface-4);
  }

  .tools .btn.icon {
    width: 32px;
  }

  input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 14px;
  }

  .adding {
    background: transparent;
  }

  .adding .add {
    background: var(--surface-4);
  }
</style>
