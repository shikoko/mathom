<script lang="ts">
  // Picks where something is, and can add a new place on the spot.
  import { api, type Place, type PlaceKind } from "../api";
  import { app } from "../app.svelte";
  import { levelName, placeLabel } from "../format";

  interface Props {
    id: string;
    places: Place[];
    value: string | null;
    /** Called after a place was added, so the list can be reloaded. */
    onadded: (place: Place) => void;
  }

  let { id, places, value = $bindable(), onadded }: Props = $props();

  const NEW = "__new__";
  let adding = $state(false);
  let parentId = $state<string | null>(null);
  let kind = $state<PlaceKind>("room");
  let name = $state("");
  let busy = $state(false);

  const home = $derived(places.find((p) => p.kind === "home") ?? null);
  const hasLevels = $derived(places.some((p) => p.kind === "level"));
  const choices = $derived(places.filter((p) => p.kind !== "home" && p.kind !== "level"));
  // Things are kept in rooms and what's in them; new places go inside one of
  // those, or in a level (or the home, when it has no levels) for a new room.
  const parents = $derived(places.filter((p) => (p.kind === "home" ? !hasLevels : true)));
  const parentKind = $derived(places.find((p) => p.id === parentId)?.kind ?? "home");
  const kinds = $derived<PlaceKind[]>(
    parentKind === "home" || parentKind === "level"
      ? ["room"]
      : parentKind === "room"
        ? ["furniture", "container"]
        : ["container"],
  );

  const manyLevels = $derived(places.filter((p) => p.kind === "level").length > 1);

  function label(place: Place) {
    const path = [...place.ancestors, { id: place.id, name: place.name, kind: place.kind }];
    const level = manyLevels && place.kind !== "level" ? levelName(path) : null;
    return placeLabel(path, place.name) + (level ? ` · ${level}` : "");
  }

  function onchange(event: Event) {
    const selected = (event.currentTarget as HTMLSelectElement).value;
    if (selected === NEW) {
      adding = true;
      parentId = value ?? (hasLevels ? parents[0]?.id : home?.id) ?? null;
      (event.currentTarget as HTMLSelectElement).value = value ?? "";
      return;
    }
    value = selected || null;
  }

  $effect(() => {
    if (!kinds.includes(kind)) kind = kinds[0];
  });

  async function add() {
    if (!name.trim() || busy) return;
    busy = true;
    try {
      const place = await api.createPlace({ parentId, kind, name });
      onadded(place);
      value = place.id;
      adding = false;
      name = "";
      app.changed();
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }
</script>

<select {id} value={value ?? ""} {onchange}>
  <option value="">No place yet</option>
  {#each choices as place (place.id)}
    <option value={place.id}>{label(place)}</option>
  {/each}
  <option value={NEW}>New place…</option>
</select>

{#if adding}
  <div class="new">
    <label>
      <span class="label">Inside</span>
      <select bind:value={parentId}>
        {#each parents as place (place.id)}
          <option value={place.id}>{place.kind === "home" ? place.name : label(place)}</option>
        {/each}
      </select>
    </label>
    <label>
      <span class="label">Kind</span>
      <select bind:value={kind} disabled={kinds.length === 1}>
        {#each kinds as k}
          <option value={k}>{k === "furniture" ? "Furniture" : k === "container" ? "Box or bag" : "Room"}</option>
        {/each}
      </select>
    </label>
    <label class="grow">
      <span class="label">Name</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:value={name}
        autofocus
        placeholder={kind === "room" ? "Garage" : kind === "furniture" ? "Shelf unit" : "Tools box"}
        onkeydown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
      />
    </label>
    <div class="actions">
      <button type="button" class="btn" onclick={() => (adding = false)}>Cancel</button>
      <button type="button" class="btn add" onclick={add} disabled={!name.trim() || busy}>Add place</button>
    </div>
  </div>
{/if}

<style>
  .new {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 8px;
    padding: 12px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .grow {
    grid-column: 1 / -1;
  }

  .actions {
    grid-column: 1 / -1;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .add {
    background: var(--surface-4);
  }
</style>
