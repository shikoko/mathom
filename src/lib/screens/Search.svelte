<script lang="ts">
  import { api, type Crumb, type Place, type SearchResults } from "../api";
  import { app } from "../app.svelte";
  import House from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { placeLabel, plural, warranty } from "../format";
  import { drawn } from "../motion";
  import { furnitureOf, layoutPins, layoutRooms, layoutZones, levelsOf } from "../plan";
  import { paths, replaceQuietly } from "../router.svelte";
  import { spotOf } from "../papers/model";
  import SearchPapers from "../papers/SearchPapers.svelte";

  let { query: initial }: { query: string } = $props();

  type Tab = "all" | "items" | "places" | "papers";

  // svelte-ignore state_referenced_locally
  let query = $state(initial);
  let tab = $state<Tab>("all");
  let results = $state<SearchResults | null>(null);
  let places = $state<Place[]>([]);
  let input: HTMLInputElement;

  $effect(() => {
    void app.version;
    api.places().then((p) => {
      places = p;
      drawn();
    }, app.fail);
  });

  $effect(() => {
    input?.focus();
  });

  // Search as you type; a short pause keeps fast typing from flooding the core.
  let latest = 0;
  $effect(() => {
    void app.version;
    const q = query;
    const ticket = ++latest;
    replaceQuietly(paths.search(q.trim()));
    if (!q.trim()) {
      results = null;
      return;
    }
    const timer = setTimeout(() => {
      api.search(q).then((found) => {
        if (ticket === latest) results = found;
      }, app.fail);
    }, 60);
    return () => clearTimeout(timer);
  });

  const items = $derived(tab === "places" || tab === "papers" ? [] : (results?.items ?? []));
  const matchedPlaces = $derived(tab === "items" || tab === "papers" ? [] : (results?.places ?? []));
  /** Where the originals of the papers found are kept. */
  let paperPlaces = $state<Crumb[][]>([]);
  const paperSpots = $derived(paperPlaces.map(spotOf));
  const total = $derived(items.length + matchedPlaces.length + paperSpots.length);

  const byId = $derived(new Map(places.map((p) => [p.id, p])));
  const levels = $derived(levelsOf(places));
  /** Results on each level. */
  const levelHits = $derived.by(() => {
    const hits = new Map<string, number>();
    for (const id of [...items, ...matchedPlaces, ...paperSpots].map((x) => x.levelId)) {
      if (id) hits.set(id, (hits.get(id) ?? 0) + 1);
    }
    return hits;
  });
  // The level picked by hand, until the search changes.
  let chosenLevel = $state<string | null>(null);
  $effect(() => {
    void results;
    chosenLevel = null;
  });
  const levelId = $derived.by(() => {
    if (levels.length === 0) return null;
    if (levels.some((l) => l.id === chosenLevel)) return chosenLevel;
    const best = levels.reduce((a, b) => ((levelHits.get(b.id) ?? 0) > (levelHits.get(a.id) ?? 0) ? b : a), levels[0]);
    if (levelHits.size) return best.id;
    return levels.reduce((a, b) => (b.totalCount > a.totalCount ? b : a), levels[0]).id;
  });
  const rooms = $derived(layoutRooms(places, levelId));
  const zones = $derived(layoutZones(places, rooms));
  const hitRooms = $derived([
    ...new Set(
      [...items, ...matchedPlaces, ...paperSpots].map((x) => x.roomId).filter((id): id is string => !!id),
    ),
  ]);
  /**
   * What lights up on the house: the zone a match is in, or else its room.
   * A room lights up whole only for matches outside its zones.
   */
  const lit = $derived([
    ...new Set(
      [...items, ...matchedPlaces, ...paperSpots].map((x) => x.zoneId ?? x.roomId).filter((id): id is string => !!id),
    ),
  ]);
  const pins = $derived.by(() => {
    const wanted = new Set<string>();
    for (const item of items) {
      const place = item.placeId ? byId.get(item.placeId) : undefined;
      const furniture = place ? furnitureOf(place) : null;
      if (furniture) wanted.add(furniture);
    }
    for (const place of matchedPlaces) {
      const furniture = furnitureOf(place);
      if (furniture) wanted.add(furniture);
    }
    for (const spot of paperSpots) if (spot.furnitureId) wanted.add(spot.furnitureId);
    return layoutPins(places, rooms, zones)
      .filter((pin) => wanted.has(pin.id))
      .map((pin) => ({ ...pin, on: true }));
  });
  const foundIn = $derived.by(() => {
    if (!query.trim()) return "Type to see where things are";
    if (hitRooms.length === 0) return results ? "Not in any room" : "";
    return `Found in ${hitRooms.map((id) => byId.get(id)?.name).filter(Boolean).join(", ")}`;
  });

  // Ideas for the empty box, from what's actually in the library.
  const suggestions = $derived.by(() => {
    const room = places.find((p) => p.kind === "room" && p.totalCount > 0);
    const box = places.find((p) => p.kind === "container" && p.totalCount > 0);
    const furniture = places.find((p) => p.kind === "furniture" && p.totalCount > 0);
    return [furniture?.name, box?.name, room?.name, places.some((p) => p.totalCount > 0) ? "warranty" : undefined]
      .filter((s): s is string => !!s)
      .map((s) => s.toLowerCase());
  });

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && query) {
      event.stopPropagation();
      query = "";
    }
  }
</script>

<div class="screen">
  <section class="results" aria-label="Search">
    <div class="box" data-morph="search-box">
      <Icon name="search" size={20} stroke={2} />
      <input
        bind:this={input}
        bind:value={query}
        type="search"
        aria-label="Search things and places"
        placeholder="Where did I put…"
        autocomplete="off"
        spellcheck="false"
        {onkeydown}
      />
      {#if query}
        <button class="clear" aria-label="Clear search" onclick={() => ((query = ""), input.focus())}>
          <Icon name="close" />
        </button>
      {/if}
    </div>

    <div class="tools">
      <div class="segmented" role="group" aria-label="Show">
        <button aria-pressed={tab === "all"} onclick={() => (tab = "all")}>All</button>
        <button aria-pressed={tab === "items"} onclick={() => (tab = "items")}>Items</button>
        <button aria-pressed={tab === "places"} onclick={() => (tab = "places")}>Places</button>
        <button aria-pressed={tab === "papers"} onclick={() => (tab = "papers")}>Papers</button>
      </div>
      {#if results}
        <span class="mono faint count">{total} {total === 1 ? "RESULT" : "RESULTS"}</span>
      {/if}
    </div>

    {#if !query.trim()}
      {#if suggestions.length}
        <div class="try">
          <span class="label">Try</span>
          <div class="chips">
            {#each suggestions as s}
              <button class="chip" onclick={() => (query = s)}>{s}</button>
            {/each}
          </div>
        </div>
      {/if}
    {:else if results && total === 0}
      <p class="empty">
        Nothing matches “{query.trim()}”. Search looks at names, tags, places, notes, serial numbers and the words in your papers.
      </p>
    {/if}

    {#if matchedPlaces.length}
      <div class="group">
        <h2 class="label">Places</h2>
        {#each matchedPlaces as place (place.id)}
          <a class="result" href={paths.items(place.id)}>
            <span class="dots"></span>
            <span class="text">
              <span class="name">{place.name}</span>
              <span class="sub">{place.kind === "room" ? "Room" : placeLabel(place.ancestors)}</span>
            </span>
            <span class="mono muted small">{plural(place.totalCount, "item")}</span>
          </a>
        {/each}
      </div>
    {/if}

    {#if items.length}
      <div class="group">
        <h2 class="label">Items</h2>
        {#each items as item (item.id)}
          {@const w = warranty(item.warrantyUntil)}
          <a class="result tall" href={paths.item(item.id)}>
            <Thumb src={item.cover} size={40} radius={6} hero />
            <span class="text">
              <span class="name" data-hero="name">{item.name}</span>
              <span class="sub">{placeLabel(item.placePath)}</span>
            </span>
            {#if w.state === "soon"}<span class="mono soon small">{w.label}</span>{/if}
          </a>
        {/each}
      </div>
    {/if}

    <SearchPapers {query} show={tab === "all" || tab === "papers"} bind:places={paperPlaces} />
  </section>

  <aside class="house" aria-label="Where the results are">
    <div class="label">In the house</div>
    <div class="mini" data-morph="house">
      <House {rooms} {zones} raised={lit} {pins} labels="all" />
    </div>
    {#if levels.length > 1}
      <div class="levels" role="group" aria-label="Levels">
        {#each [...levels].reverse() as l (l.id)}
          {@const hits = levelHits.get(l.id) ?? 0}
          <button class="chip" aria-pressed={l.id === levelId} onclick={() => (chosenLevel = l.id)}>
            {l.name}{#if hits}<span class="mono">{hits}</span>{/if}
          </button>
        {/each}
      </div>
    {/if}
    <div class="found">{foundIn}</div>
  </aside>
</div>

<style>
  /* Results on the left, the house as the stage on the right: the same house
     as on Home, which glides here when search opens (see motion.ts). */
  .screen {
    display: flex;
    gap: 28px;
    align-items: flex-start;
    padding: 20px 24px 8px;
  }

  .results {
    flex: 0 1 460px;
    min-width: 320px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .box {
    view-transition-name: search-box;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 56px;
    padding: 0 8px 0 18px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    color: var(--muted);
  }

  .box input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text-strong);
    caret-color: var(--accent);
    font-size: 18px;
  }

  .box input::placeholder {
    color: var(--faint);
  }

  .box input::-webkit-search-cancel-button {
    display: none;
  }

  .box:focus-within {
    background: var(--surface-3);
  }

  .clear {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--muted);
  }

  .clear:hover {
    background: var(--surface-3);
  }

  .tools {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }

  .count {
    font-size: 12px;
  }

  .try {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 6px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chips .chip {
    color: var(--text);
    font-size: 14px;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group h2 {
    margin: 6px 0;
    font-weight: 400;
  }

  .result {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 0 12px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  .result.tall {
    min-height: 60px;
  }

  .result:hover {
    background: var(--surface-3);
  }

  .dots {
    width: 36px;
    height: 36px;
    flex: none;
    border-radius: var(--radius);
    background-color: var(--surface-3);
    background-image: radial-gradient(circle, var(--accent) 1.2px, transparent 1.7px);
    background-size: 6px 6px;
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .name {
    display: block;
    font-size: 14px;
    font-weight: 500;
  }

  .sub {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--faint);
  }

  .small {
    font-size: 12px;
  }

  .soon {
    color: var(--accent);
  }

  .house {
    flex: 1;
    min-width: 0;
    position: sticky;
    top: 0;
  }

  .mini {
    view-transition-name: house;
    height: max(300px, calc(100vh - 300px));
  }

  @media (max-width: 880px) {
    .screen {
      flex-direction: column;
      align-items: stretch;
    }

    .results {
      flex: none;
      min-width: 0;
    }

    .house {
      position: static;
    }

    .mini {
      height: 300px;
    }
  }

  .found {
    font-size: 15px;
    font-weight: 500;
  }

  .levels {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 12px;
  }

  .levels .chip {
    gap: 6px;
  }

  .levels .chip span {
    color: var(--accent);
    font-size: 11px;
  }
</style>
