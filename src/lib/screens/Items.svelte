<script lang="ts">
  import { api, type ItemSummary, type Place } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { money, monthYear, placeLabel, plural, warranty } from "../format";
  import { drawn } from "../motion";
  import { paths, replaceQuietly } from "../router.svelte";

  let { placeId: initial }: { placeId: string | null } = $props();

  type View = "gallery" | "list";
  const VIEW_KEY = "mathom.items.view";

  // svelte-ignore state_referenced_locally
  let placeId = $state<string | null>(initial);
  let view = $state<View>(localStorage.getItem(VIEW_KEY) === "list" ? "list" : "gallery");
  let places = $state<Place[]>([]);
  let items = $state<ItemSummary[] | null>(null);
  let currency = $state("EUR");

  $effect(() => {
    void app.version;
    Promise.all([api.places(), api.overview()]).then(([p, o]) => {
      places = p;
      currency = o.currency;
    }, app.fail);
  });

  let latest = 0;
  $effect(() => {
    void app.version;
    const ticket = ++latest;
    api.items({ placeId }).then((found) => {
      if (ticket === latest) {
        items = found;
        drawn();
      }
    }, app.fail);
  });

  const rooms = $derived(places.filter((p) => p.kind === "room"));
  const total = $derived(places.find((p) => p.kind === "home")?.totalCount ?? 0);
  const filter = $derived(places.find((p) => p.id === placeId) ?? null);

  const countLabel = $derived.by(() => {
    const n = plural(items?.length ?? 0, "item");
    if (!filter) return `${n} in ${plural(rooms.length, "room")}`;
    if (filter.kind === "room") return `${n} in the ${filter.name.toLowerCase()}`;
    return `${n} in ${placeLabel([...filter.ancestors, { id: filter.id, name: filter.name, kind: filter.kind }])}`;
  });

  function choose(id: string | null) {
    placeId = id;
    replaceQuietly(paths.items(id));
  }

  function setView(next: View) {
    view = next;
    localStorage.setItem(VIEW_KEY, next);
  }

  function price(item: ItemSummary) {
    return money(item.priceCents, item.currency ?? currency);
  }
</script>

<div class="screen">
  <div class="head">
    <div>
      <h1>Items</h1>
      <p class="muted">{countLabel}</p>
    </div>
    <div class="segmented" role="group" aria-label="Show as">
      <button aria-pressed={view === "gallery"} onclick={() => setView("gallery")}>Gallery</button>
      <button aria-pressed={view === "list"} onclick={() => setView("list")}>List</button>
    </div>
  </div>

  <div class="chips" role="group" aria-label="Filter by room">
    <button class="chip" aria-pressed={placeId === null} onclick={() => choose(null)}>
      All<span class="mono count">{total}</span>
    </button>
    {#each rooms as room (room.id)}
      <button class="chip" aria-pressed={placeId === room.id} onclick={() => choose(room.id)}>
        {room.name}<span class="mono count">{room.totalCount}</span>
      </button>
    {/each}
    {#if filter && filter.kind !== "room"}
      <button class="chip" aria-pressed="true" onclick={() => choose(filter.roomId)} aria-label="Stop filtering by {filter.name}">
        {filter.name}<Icon name="close" size={12} />
      </button>
    {/if}
  </div>

  {#if items && items.length === 0}
    <div class="empty">
      {#if placeId}
        Nothing stored here yet.
      {:else}
        No items yet. <a class="link" href={paths.add()}>Add the first one</a>.
      {/if}
    </div>
  {:else if items && view === "gallery"}
    <div class="grid">
      {#each items as item (item.id)}
        {@const w = warranty(item.warrantyUntil)}
        <a class="card tile" href={paths.item(item.id)}>
          <div class="photo" data-hero="photo">
            {#if item.cover}
              <img src={api.fileUrl(item.cover)} alt="" loading="lazy" />
            {:else}
              <Icon name="photo" size={26} stroke={1.4} />
            {/if}
          </div>
          <div class="body">
            <span class="name" data-hero="name">{item.name}</span>
            <span class="where">{placeLabel(item.placePath)}</span>
            <span class="meta mono">
              <span>{price(item)}</span>
              {#if w.state === "soon"}<span class="soon">{w.label}</span>{/if}
            </span>
          </div>
        </a>
      {/each}
    </div>
  {:else if items}
    <div class="table-wrap">
      <div class="table" role="table" aria-label="Items">
        <div class="row header" role="row">
          <span role="columnheader">Item</span>
          <span role="columnheader">Where</span>
          <span role="columnheader">Bought</span>
          <span role="columnheader" class="right">Price</span>
          <span role="columnheader">Warranty</span>
        </div>
        {#each items as item (item.id)}
          {@const w = warranty(item.warrantyUntil)}
          <a class="row" role="row" href={paths.item(item.id)}>
            <span role="cell" class="item"><Thumb src={item.cover} hero /><span data-hero="name">{item.name}</span></span>
            <span role="cell" class="muted small">{placeLabel(item.placePath)}</span>
            <span role="cell" class="mono muted smaller">{item.purchasedOn ? monthYear(item.purchasedOn) : ""}</span>
            <span role="cell" class="mono right">{price(item)}</span>
            <span role="cell" class="mono smaller" class:soon={w.state === "soon"} class:muted={w.state !== "soon"}
              >{w.label}</span
            >
          </a>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .screen {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding: 20px 24px 8px;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
    align-items: flex-end;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .head p {
    margin-top: 6px;
    font-size: 14px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .count {
    font-size: 11px;
    color: var(--faint);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr));
    gap: 12px;
  }

  .tile {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .photo {
    aspect-ratio: 4 / 3;
    /* Keeps the shape for tall photos, like an assistant's crop of a pen. */
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-3);
    color: var(--ghost);
    transition: background 0.15s ease;
  }

  .tile:hover .photo {
    background: var(--surface-4);
  }

  .photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 12px;
  }

  .name {
    font-size: 14px;
    font-weight: 500;
  }

  .where {
    font-size: 12px;
    color: var(--faint);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .meta {
    display: flex;
    justify-content: space-between;
    margin-top: 6px;
    font-size: 12px;
    color: var(--text-2);
  }

  .soon {
    color: var(--accent);
  }

  .table-wrap {
    overflow-x: auto;
  }

  .table {
    min-width: 720px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
    gap: 16px;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
    border-radius: var(--radius);
    font-size: 14px;
  }

  a.row:hover {
    background: var(--surface-2);
  }

  .row.header {
    min-height: 0;
    padding-bottom: 8px;
    font-size: 12px;
    color: var(--faint);
  }

  .item {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .small {
    font-size: 13px;
  }

  .smaller {
    font-size: 12px;
  }

  .right {
    text-align: right;
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
  }
</style>
