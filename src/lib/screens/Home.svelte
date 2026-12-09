<script lang="ts">
  import { cubicOut } from "svelte/easing";
  import { api, type ItemSummary, type Overview, type Place, type PlanInput, type Point, type Rect } from "../api";
  import { app } from "../app.svelte";
  import House, { type HousePin } from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import LevelStack from "../components/LevelStack.svelte";
  import RoomColour from "../components/RoomColour.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { addedLabel, countdown, daysUntil, money, plural, roomName, withinRoom } from "../format";
  import { drawn } from "../motion";
  import { clampPoint, collides, freeSpot, layoutPins, layoutRooms, levelsOf } from "../plan";
  import { paths } from "../router.svelte";

  const PILLS = 8;

  let overview = $state<Overview | null>(null);
  let places = $state<Place[]>([]);
  let roomItems = $state<ItemSummary[]>([]);
  let editing = $state(false);
  let selected = $state<string | null>(null);
  let addingRoom = $state(false);
  let newRoom = $state("");
  let addingLevel = $state<"above" | "below" | null>(null);
  let newLevel = $state("");
  /** Which way the last change of level went: 1 up, -1 down. */
  let climb = $state(1);

  // The top bar steps back while the plan is being edited.
  $effect(() => {
    app.editingPlan = editing;
    return () => (app.editingPlan = false);
  });

  $effect(() => {
    void app.version;
    Promise.all([api.overview(), api.places()]).then(([o, p]) => {
      overview = o;
      places = p;
      drawn();
    }, app.fail);
  });

  const home = $derived(places.find((p) => p.kind === "home") ?? null);
  const levels = $derived(levelsOf(places));
  const level = $derived.by(() => {
    if (levels.length === 0) return null;
    const chosen = levels.find((l) => l.id === app.homeLevel);
    if (chosen) return chosen;
    const focused = places.find((p) => p.id === app.homeRoom)?.levelId;
    return (
      levels.find((l) => l.id === focused) ??
      levels.reduce((best, l) => (l.totalCount > best.totalCount ? l : best), levels[0])
    );
  });
  const levelId = $derived(level?.id ?? null);
  const rooms = $derived(layoutRooms(places, levelId));
  const focus = $derived(!editing && rooms.some((r) => r.id === app.homeRoom) ? app.homeRoom : null);
  const room = $derived(places.find((p) => p.id === focus) ?? null);
  const picked = $derived(editing ? (places.find((p) => p.id === selected && p.kind === "room") ?? null) : null);

  let latest = 0;
  $effect(() => {
    void app.version;
    const id = focus;
    const ticket = ++latest;
    if (!id) {
      roomItems = [];
      return;
    }
    api.items({ placeId: id }).then((items) => {
      if (ticket === latest) roomItems = items;
    }, app.fail);
  });

  const pins = $derived<HousePin[]>(
    layoutPins(places, rooms).flatMap((pin) => {
      const place = places.find((p) => p.id === pin.id);
      if (!place || (!editing && place.totalCount === 0)) return [];
      return [{ ...pin, on: pin.roomId === focus, name: place.name, href: paths.items(place.id) }];
    }),
  );

  const summary = $derived.by(() => {
    if (roomItems.length === 0) return "Nothing stored here yet";
    const spots = new Set(roomItems.map((i) => i.placeId)).size;
    return `${plural(roomItems.length, "item")} in ${plural(spots, "place")}`;
  });

  const levelSummary = $derived.by(() => {
    const count = level ? level.totalCount : (overview?.itemCount ?? 0);
    return `${plural(count, "item")} in ${plural(rooms.length, "room")}`;
  });

  function pick(id: string) {
    app.homeRoom = focus === id ? null : id;
  }

  function showLevel(id: string) {
    const from = level?.position ?? 0;
    const to = levels.find((l) => l.id === id)?.position ?? 0;
    if (id === levelId) return;
    climb = to >= from ? 1 : -1;
    app.homeLevel = id;
    selected = null;
  }

  // Editing the plan.

  function startEditing() {
    selected = focus;
    editing = true;
    // Rooms that were only lined up get their spot written down, so moving
    // one doesn't shuffle the rest.
    for (const shape of rooms) {
      const place = places.find((p) => p.id === shape.id);
      if (place && !place.rect) {
        place.rect = shape.rect;
        save(place.id, { rect: shape.rect });
      }
    }
  }

  function stopEditing() {
    editing = false;
    selected = null;
    addingRoom = false;
    addingLevel = null;
    app.homeRoom = null;
  }

  const pending = new Map<string, { plan: PlanInput; timer: ReturnType<typeof setTimeout> }>();

  function save(id: string, plan: PlanInput) {
    clearTimeout(pending.get(id)?.timer);
    pending.set(id, { plan, timer: setTimeout(() => flush(id), 250) });
  }

  function flush(id: string) {
    const job = pending.get(id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(id);
    api.setPlan(id, job.plan).catch((error) => {
      app.fail(error);
      app.changed();
    });
  }

  // Nothing waits behind the screen once it's gone.
  $effect(() => () => [...pending.keys()].forEach(flush));

  function moveRoom(id: string, rect: Rect) {
    const place = places.find((p) => p.id === id);
    const before = rooms.find((r) => r.id === id)?.rect;
    if (!place || !before) return;
    place.rect = rect;
    save(id, { rect });
    // Furniture moves with its room, and stays inside it when it shrinks.
    const resized = rect.w !== before.w || rect.h !== before.h;
    for (const piece of places.filter((p) => p.kind === "furniture" && p.roomId === id && p.pin)) {
      const pin = resized
        ? clampPoint(piece.pin!, rect)
        : { x: piece.pin!.x + rect.x - before.x, y: piece.pin!.y + rect.y - before.y };
      if (pin.x !== piece.pin!.x || pin.y !== piece.pin!.y) {
        piece.pin = pin;
        save(piece.id, { pin });
      }
    }
  }

  function movePin(id: string, pin: Point) {
    const place = places.find((p) => p.id === id);
    if (!place) return;
    place.pin = pin;
    save(id, { pin });
  }

  async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
    try {
      return await work();
    } catch (error) {
      app.fail(error);
      return undefined;
    }
  }

  async function addRoom() {
    const name = newRoom.trim();
    const parentId = levelId ?? home?.id;
    if (!name || !parentId) return;
    const added = await attempt(async () => {
      const place = await api.createPlace({ parentId, kind: "room", name });
      return api.setPlan(place.id, { rect: freeSpot(rooms) });
    });
    if (!added) return;
    newRoom = "";
    addingRoom = false;
    selected = added.id;
    app.changed();
  }

  async function recolor(place: Place, color: string | null) {
    const before = place.color;
    place.color = color;
    if ((await attempt(() => api.setColor(place.id, color))) === undefined) place.color = before;
  }

  function cancelRoom() {
    addingRoom = false;
    newRoom = "";
  }

  async function rename(place: Place, name: string) {
    if (!name.trim() || name.trim() === place.name) return;
    if (await attempt(() => api.updatePlace(place.id, { name }))) app.changed();
  }

  async function moveToLevel(place: Place, parentId: string) {
    const moved = await attempt(async () => {
      await api.updatePlace(place.id, { parentId });
      // Its spot may be taken on the other level; then it goes beside the
      // rooms there, keeping its size, and its furniture goes with it.
      const there = layoutRooms(places, parentId).filter((r) => r.id !== place.id);
      const from = place.rect;
      if (from && collides(from, there)) {
        const rect = freeSpot(there, { w: from.w, h: from.h });
        await api.setPlan(place.id, { rect });
        for (const piece of places.filter((p) => p.kind === "furniture" && p.roomId === place.id && p.pin)) {
          await api.setPlan(piece.id, { pin: { x: piece.pin!.x + rect.x - from.x, y: piece.pin!.y + rect.y - from.y } });
        }
      }
      return true;
    });
    if (moved) {
      selected = null;
      app.changed();
    }
  }

  async function remove(place: Place) {
    if ((await attempt(() => api.deletePlace(place.id))) === undefined) return;
    if (place.kind === "level") app.homeLevel = null;
    selected = null;
    app.changed();
  }

  async function addLevel() {
    const name = newLevel.trim();
    if (!name || !home || !addingLevel) return;
    const heights = levels.map((l) => l.position);
    // Above goes last; below takes the lowest spot and lifts the rest. A home
    // without levels has its rooms on a ground floor at 0.
    const position = addingLevel === "above" ? undefined : heights.length ? Math.min(...heights) : 0;
    const added = await attempt(() => api.createPlace({ parentId: home.id, kind: "level", name, position }));
    if (!added) return;
    climb = addingLevel === "above" ? 1 : -1;
    app.homeLevel = added.id;
    selected = null;
    newLevel = "";
    addingLevel = null;
    app.changed();
  }

  function keys(event: KeyboardEvent, onEnter: () => void, onEscape: () => void) {
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onEscape();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest("input, textarea, select")) return;
    if (editing) {
      if (selected) selected = null;
      else stopEditing();
    } else if (focus) {
      app.homeRoom = null;
    }
  }

  /** Levels slide past each other: the new one comes from the way you went. */
  function slide(_node: Element, { dir, entering }: { dir: number; entering: boolean }) {
    return {
      duration: 450,
      easing: cubicOut,
      css: (t: number, u: number) =>
        `transform: translateY(${(entering ? -dir : dir) * u * 80}px); opacity: ${entering ? t : t * t}`,
    };
  }
</script>

<svelte:window {onkeydown} />

<div class="home" class:editing>
  {#if !editing}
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
  {/if}

  <section class="center" class:stacked={levels.length > 0 && !editing} aria-label="House">
    {#if overview && (rooms.length || editing || levels.length)}
      <div class="stage" class:with-levels={levels.length > 0 || editing}>
        {#key levelId}
          <div class="level-view" data-morph="house" in:slide={{ dir: climb, entering: true }} out:slide={{ dir: climb, entering: false }}>
            {#if rooms.length || editing}
              <House
                {rooms}
                raised={focus ? [focus] : []}
                {pins}
                labels="all"
                {focus}
                onpick={pick}
                {editing}
                {selected}
                onselect={(id) => (selected = id)}
                onmove={moveRoom}
                onpinmove={movePin}
              />
              {#if editing && rooms.length === 0}
                <form class="first-room" onsubmit={(e) => (e.preventDefault(), addRoom())}>
                  <div class="ghost" aria-hidden="true"></div>
                  <p class="label">{level?.name ?? "Your home"} has no rooms yet</p>
                  <p class="lead">Add the first one to start the plan. You can move and resize it after.</p>
                  <div class="group">
                    <!-- svelte-ignore a11y_autofocus -->
                    <input
                      class="field"
                      bind:value={newRoom}
                      autofocus
                      placeholder="Room name, like Bedroom"
                      aria-label="Name of the first room"
                    />
                    <button class="btn primary" disabled={!newRoom.trim()}><Icon name="plus" />Add room</button>
                  </div>
                </form>
              {/if}
            {:else}
              <div class="empty-level">
                <p>No rooms on {level?.name ?? "this level"} yet.</p>
                <button class="btn" onclick={startEditing}><Icon name="plan" />Draw rooms</button>
              </div>
            {/if}
          </div>
        {/key}

        {#if levels.length && !editing}
          <LevelStack {levels} {places} current={levelId} onpick={showLevel} />
        {:else if editing}
          <nav class="levels" aria-label="Levels">
            {#if editing}
              {@render levelAdder("above")}
            {/if}
            {#each [...levels].reverse() as l (l.id)}
              <button class="level" aria-pressed={l.id === levelId} onclick={() => showLevel(l.id)}>
                <span class="mark"></span>{l.name}
              </button>
            {:else}
              <span class="level implicit" aria-current="true"><span class="mark"></span>Ground floor</span>
            {/each}
            {#if editing}
              {@render levelAdder("below")}
            {/if}
          </nav>
        {/if}

        {#if focus}
          <button class="quiet back" onclick={() => (app.homeRoom = null)}>
            <Icon name="expand" />{level ? `All of ${level.name}` : "Whole home"}
          </button>
        {/if}
        {#if !editing}
          <div class="corner">
            <button class="quiet" onclick={startEditing}><Icon name="plan" />Edit plan</button>
            <a class="quiet" href={paths.places()}>All places</a>
          </div>
        {/if}
      </div>

      {#if editing}
        <div class="toolbar">
          {#if rooms.length === 0}
            <!-- The first room is added on the plan itself. -->
          {:else if addingRoom}
            <div class="group">
              <!-- svelte-ignore a11y_autofocus -->
              <input
                class="field"
                bind:value={newRoom}
                autofocus
                placeholder="Room name, like Pantry"
                aria-label="Name of the new room"
                onkeydown={(e) => keys(e, addRoom, cancelRoom)}
              />
              <button class="btn" onclick={cancelRoom}>Cancel</button>
              <button class="btn primary" onclick={addRoom} disabled={!newRoom.trim()}>Add</button>
            </div>
          {:else}
            <button class="btn" onclick={() => ((newRoom = ""), (addingRoom = true))}><Icon name="plus" />Add room</button>
          {/if}

          {#if picked && !addingRoom}
            {#key picked.id}
              <div class="group">
                <input
                  class="field"
                  value={picked.name}
                  aria-label="Room name"
                  onchange={(e) => rename(picked, e.currentTarget.value)}
                  onkeydown={(e) =>
                    keys(
                      e,
                      () => e.currentTarget.blur(),
                      () => {
                        e.currentTarget.value = picked.name;
                        e.currentTarget.blur();
                      },
                    )}
                />
                <RoomColour color={picked.color} onchange={(color) => recolor(picked, color)} />
                {#if levels.length > 1}
                  <select
                    class="field"
                    value={picked.levelId}
                    aria-label="Level"
                    onchange={(e) => moveToLevel(picked, e.currentTarget.value)}
                  >
                    {#each [...levels].reverse() as l (l.id)}
                      <option value={l.id}>{l.name}</option>
                    {/each}
                  </select>
                {/if}
                <button class="btn icon" title="Delete {picked.name}" aria-label="Delete {picked.name}" onclick={() => remove(picked)}>
                  <Icon name="trash" />
                </button>
              </div>
            {/key}
          {:else if level && !addingRoom}
            {#key level.id}
              <div class="group">
                <input
                  class="field"
                  value={level.name}
                  aria-label="Level name"
                  onchange={(e) => rename(level, e.currentTarget.value)}
                  onkeydown={(e) => keys(e, () => e.currentTarget.blur(), () => e.currentTarget.blur())}
                />
                <button class="btn icon" title="Delete {level.name}" aria-label="Delete {level.name}" onclick={() => remove(level)}>
                  <Icon name="trash" />
                </button>
              </div>
            {/key}
          {/if}

          <!-- The accent goes to adding a room while that's what you're doing. -->
          <button class="btn done" class:primary={!addingRoom && rooms.length > 0} onclick={stopEditing}>Done</button>
        </div>
        <p class="hint">
          Drag rooms to move them, and their edges and corners to resize. Rooms can share walls but not overlap. Arrow
          keys nudge the selected room; with Shift they resize it.
        </p>
      {:else if room}
        <div class="room-head">
          <h1>{room.name}</h1>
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
            <a class="pill more" href={paths.items(focus)}>{roomItems.length - PILLS} more</a>
          {/if}
        </div>
      {:else}
        <div class="room-head">
          <h1>{level?.name ?? "Your home"}</h1>
          <p>{levelSummary}{rooms.length ? " · Tap a room to look inside" : ""}</p>
        </div>
        <div class="pills"></div>
      {/if}
    {:else if overview}
      <div class="setup">
        <h1>Start with your home</h1>
        <p>Draw its rooms, then add the furniture and boxes in them. Everything you own gets a place.</p>
        <button class="btn primary" onclick={startEditing}>Draw rooms</button>
      </div>
    {/if}
  </section>

  {#if !editing}
    <div class="side">
      <section class="card list" aria-labelledby="ending-soon">
        <h2 id="ending-soon" class="label">Ending soon</h2>
        {#each overview?.endingSoon ?? [] as item (item.id)}
          {@const left = countdown(daysUntil(item.warrantyUntil!))}
          <a class="soon" href={paths.item(item.id)}>
            <div>
              <div class="name" data-hero="name">{item.name}</div>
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
            <span data-hero="name">{item.name}</span><span class="mono faint">{addedLabel(item.createdAt)}</span>
          </a>
        {:else}
          <p class="none">Things you add show up here.</p>
        {/each}
      </section>
    </div>
  {/if}
</div>

{#snippet levelAdder(where: "above" | "below")}
  {#if addingLevel === where}
    <!-- svelte-ignore a11y_autofocus -->
    <input
      class="field level-input"
      bind:value={newLevel}
      autofocus
      placeholder={where === "above" ? "Like First floor" : "Like Basement"}
      aria-label="Name of the new level {where}"
      onkeydown={(e) => keys(e, addLevel, () => (addingLevel = null))}
      onblur={() => {
        if (!newLevel.trim()) addingLevel = null;
      }}
    />
  {:else}
    <button
      class="level add"
      onclick={() => {
        addingLevel = where;
        newLevel = "";
      }}><Icon name="plus" size={14} />Level {where}</button
    >
  {/if}
{/snippet}

<style>
  /*
   * On wide windows everything stays gathered around the house: the row has
   * a maximum width, the house grows with the window's height, and the
   * house's column is only as wide as a house that tall needs, so its
   * corner links sit next to it.
   */
  .home {
    --stage: clamp(300px, calc(100vh - 380px), 720px);
    flex: 1;
    align-self: center;
    width: 100%;
    max-width: 1720px;
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
    align-items: center;
    justify-content: center;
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
    /* Room on the left for the levels: a list while editing, the stack otherwise. */
    --levels-width: 150px;
    position: relative;
    flex: 999 1 480px;
    min-width: 0;
    max-width: calc(var(--stage) * 1.75 + var(--levels-width));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .stage {
    position: relative;
    width: 100%;
    height: var(--stage);
  }

  .editing .stage {
    height: max(360px, calc(100vh - 300px));
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }

  .level-view {
    view-transition-name: house;
    position: absolute;
    inset: 0;
  }

  /* The level stack grows with the window, from 72px wide in a small one to
     140px in a large one, so it never outweighs the house; its names take
     the rest of the column. */
  .center.stacked {
    --stack-width: clamp(72px, min(7.5vw, calc(var(--stage) * 0.27)), 140px);
    --levels-width: calc(var(--stack-width) + 140px);
  }

  .with-levels .level-view {
    left: var(--levels-width);
  }

  .first-room {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
    pointer-events: none;
  }

  .first-room > * {
    pointer-events: auto;
  }

  /* A room that isn't there yet: a faint tile in the plan's dots. */
  .ghost {
    width: 200px;
    height: 128px;
    margin-bottom: 16px;
    border-radius: 2px;
    background: radial-gradient(circle, var(--tile-dot) 1.7px, transparent 2.2px) 0 0 / 9px 9px, var(--tile);
    opacity: 0.6;
  }

  .first-room .lead {
    max-width: 320px;
    margin-bottom: 12px;
    font-size: 13px;
    color: var(--muted);
  }

  .first-room .btn.primary,
  .toolbar .btn.primary {
    height: 36px;
  }

  .empty-level {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--muted);
  }

  .levels {
    position: absolute;
    left: 0;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    max-width: 180px;
  }

  .editing .levels {
    left: 12px;
  }

  .level {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    padding: 0 10px 0 4px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--faint);
    font-size: 13px;
    text-align: left;
  }

  button.level:hover {
    color: var(--text);
    background: var(--surface-2);
  }

  .mark {
    width: 3px;
    height: 14px;
    border-radius: 2px;
    background: var(--surface-4);
  }

  .level[aria-pressed="true"],
  .level.implicit {
    color: var(--text-strong);
  }

  .level[aria-pressed="true"] .mark,
  .level.implicit .mark {
    background: var(--accent);
  }

  .level.add {
    gap: 6px;
    padding-left: 2px;
    color: var(--faint);
    font-size: 12px;
  }

  .level-input {
    width: 160px;
  }

  .corner {
    position: absolute;
    top: 0;
    right: 0;
    display: flex;
    gap: 4px;
  }

  .back {
    position: absolute;
    top: 0;
    left: 0;
  }

  .quiet {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--faint);
    font-size: 13px;
  }

  .quiet:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 12px;
    width: 100%;
  }

  .group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .field {
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 14px;
  }

  input.field {
    width: 200px;
  }

  .btn.icon {
    width: 36px;
    padding: 0;
    justify-content: center;
  }

  .done {
    margin-left: auto;
  }

  .hint {
    align-self: flex-start;
    font-size: 12px;
    color: var(--faint);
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
    background: var(--surface-3);
  }

  .pill.more {
    padding: 0 12px;
    color: var(--muted);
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
