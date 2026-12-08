<script lang="ts">
  import { api, type ItemSummary, type Overview, type Place } from "../api";
  import { app } from "../app.svelte";
  import House from "../components/House.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { addedLabel, countdown, daysUntil, money, plural, roomName, withinRoom } from "../format";
  import { layoutPins, layoutRooms } from "../plan";
  import { paths } from "../router.svelte";

  const PILLS = 8;

  let overview = $state<Overview | null>(null);
  let places = $state<Place[]>([]);
  let roomItems = $state<ItemSummary[]>([]);

  $effect(() => {
    void app.version;
    Promise.all([api.overview(), api.places()]).then(([o, p]) => {
      overview = o;
      places = p;
    }, app.fail);
  });

  const rooms = $derived(layoutRooms(places));
  const busiest = $derived(
    places
      .filter((p) => p.kind === "room")
      .reduce<Place | null>((best, p) => (!best || p.totalCount > best.totalCount ? p : best), null),
  );
  const selected = $derived(rooms.find((r) => r.id === app.homeRoom)?.id ?? busiest?.id ?? null);
  const room = $derived(places.find((p) => p.id === selected) ?? null);

  // Remember the room on show, so "Add item" can suggest it.
  $effect(() => {
    if (selected && app.homeRoom !== selected) app.homeRoom = selected;
  });

  let latest = 0;
  $effect(() => {
    void app.version;
    const id = selected;
    const ticket = ++latest;
    if (!id) {
      roomItems = [];
      return;
    }
    api.items({ placeId: id }).then((items) => {
      if (ticket === latest) roomItems = items;
    }, app.fail);
  });

  const pins = $derived(
    layoutPins(places, rooms)
      .filter((pin) => (places.find((p) => p.id === pin.id)?.totalCount ?? 0) > 0)
      .map((pin) => ({ ...pin, on: pin.roomId === selected })),
  );

  const summary = $derived.by(() => {
    if (roomItems.length === 0) return "Nothing stored here yet";
    const spots = new Set(roomItems.map((i) => i.placeId)).size;
    return `${plural(roomItems.length, "item")} in ${plural(spots, "place")}`;
  });
</script>

<div class="home">
  <div class="stats">
    <div class="card stat">
      <div class="label">Items</div>
      <div class="value mono">{overview?.itemCount ?? "–"}</div>
    </div>
    <div class="card stat">
      <div class="label">Total value</div>
      <div class="value mono">{overview ? money(overview.totalValueCents, overview.currency) : "–"}</div>
    </div>
    <div class="card stat">
      <div class="label">Rooms</div>
      <div class="value mono">{overview?.roomCount ?? "–"}</div>
    </div>
  </div>

  <section class="center" aria-label="House">
    {#if rooms.length}
      <div class="stage">
        <House {rooms} raised={selected ? [selected] : []} {pins} labels="all" onpick={(id) => (app.homeRoom = id)} />
      </div>
      <div class="room-head">
        <h1>{room?.name}</h1>
        <p>{summary}</p>
      </div>
      <div class="pills">
        {#each roomItems.slice(0, PILLS) as item (item.id)}
          <a class="pill" href={paths.item(item.id)}>
            <Thumb src={item.cover} />
            {item.name}
            {#if withinRoom(item.placePath)}<span class="faint">{withinRoom(item.placePath)}</span>{/if}
          </a>
        {/each}
        {#if roomItems.length > PILLS}
          <a class="pill more" href={paths.items(selected)}>{roomItems.length - PILLS} more</a>
        {/if}
      </div>
      <a class="edit-places" href={paths.places()}>Edit places</a>
    {:else if overview}
      <div class="setup">
        <h1>Start with your home</h1>
        <p>Add its rooms, then the furniture and boxes in them. Everything you own gets a place.</p>
        <a class="btn primary" href={paths.places()}>Add rooms</a>
      </div>
    {/if}
  </section>

  <div class="side">
    <section class="card list" aria-labelledby="ending-soon">
      <h2 id="ending-soon" class="label">Ending soon</h2>
      {#each overview?.endingSoon ?? [] as item (item.id)}
        {@const left = countdown(daysUntil(item.warrantyUntil!))}
        <a class="soon" href={paths.item(item.id)}>
          <div>
            <div class="name">{item.name}</div>
            <div class="sub">Warranty{roomName(item.placePath) ? ` · ${roomName(item.placePath)}` : ""}</div>
          </div>
          <div class="count mono">{left.value}<span> {left.unit}</span></div>
        </a>
      {:else}
        <p class="none">No warranties end in the next 90 days.</p>
      {/each}
    </section>

    <section class="card list" aria-labelledby="recent">
      <h2 id="recent" class="label">Recently added</h2>
      {#each overview?.recent.slice(0, 3) ?? [] as item (item.id)}
        <a class="recent" href={paths.item(item.id)}>
          {item.name}<span class="mono faint">{addedLabel(item.createdAt)}</span>
        </a>
      {:else}
        <p class="none">Things you add show up here.</p>
      {/each}
    </section>
  </div>
</div>

<style>
  .home {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
    align-items: center;
    padding: 16px 24px 0;
  }

  .stats {
    flex: 1 1 200px;
    max-width: 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .stat {
    padding: 18px;
  }

  .value {
    margin-top: 8px;
    font-size: 30px;
    letter-spacing: -0.03em;
  }

  .center {
    position: relative;
    flex: 999 1 480px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .stage {
    width: 100%;
    height: clamp(260px, calc(100vh - 420px), 440px);
  }

  .room-head {
    text-align: center;
  }

  h1 {
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .room-head p {
    margin-top: 4px;
    font-size: 13px;
    color: var(--muted);
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    align-content: flex-start;
    max-width: 640px;
    /* Room for two rows, so the house doesn't jump between rooms. */
    min-height: 88px;
  }

  .pill {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 12px 0 6px;
    border-radius: var(--radius);
    background: var(--surface-2);
    font-size: 13px;
  }

  .pill:hover {
    background: #262626;
  }

  .pill.more {
    padding: 0 12px;
    color: var(--muted);
  }

  .edit-places {
    position: absolute;
    top: 0;
    right: 0;
    padding: 6px 8px;
    border-radius: var(--radius);
    color: var(--faint);
    font-size: 13px;
  }

  .edit-places:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  .setup {
    max-width: 380px;
    padding: 80px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }

  .setup p {
    color: var(--muted);
    margin-bottom: 8px;
  }

  .side {
    flex: 1 1 260px;
    max-width: 320px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .list {
    padding: 18px;
    display: flex;
    flex-direction: column;
  }

  .list h2 {
    margin-bottom: 8px;
    font-weight: 400;
  }

  .soon {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 8px 0;
  }

  .name {
    font-size: 14px;
    font-weight: 500;
  }

  .soon:hover .name,
  .recent:hover {
    color: var(--text-strong);
  }

  .sub {
    margin-top: 2px;
    font-size: 12px;
    color: var(--faint);
  }

  .count {
    font-size: 22px;
    color: var(--accent);
  }

  .count span {
    font-size: 12px;
    color: var(--muted);
  }

  .recent {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 40px;
    font-size: 14px;
  }

  .recent span {
    font-size: 12px;
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }
</style>
