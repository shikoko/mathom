<script lang="ts">
  // Every place, on the plan and in a list. The level's plan from above
  // shows its rooms; tap one and the list beside it shows what's in it, with
  // boxes and bags under what holds them. Drag a row onto any room on the
  // plan to move it there: every room it can go in lights up as soon as the
  // drag starts, and furniture stands where it's let go.
  import { tick } from "svelte";
  import { api, type Place } from "../api";
  import { app } from "../app.svelte";
  import { roomHue } from "../colours";
  import Icon from "../components/Icon.svelte";
  import PlaceAdder from "../components/PlaceAdder.svelte";
  import PlaceGhost from "../components/PlaceGhost.svelte";
  import PlaceGlyph from "../components/PlaceGlyph.svelte";
  import PlacingStep from "../components/PlacingStep.svelte";
  import { firstRun } from "../firstRun.svelte";
  import { plural } from "../format";
  import { drawn } from "../motion";
  import { kindsInside } from "../placeKinds";
  import { PlaceMover } from "../placeMover.svelte";
  import { layoutPins, layoutRooms, layoutZones, type RoomShape } from "../plan";
  import { paths } from "../router.svelte";
  import { rectCorners } from "../shape";

  let { addTo = null }: { addTo?: string | null } = $props();

  const TIP = "mathom.places-drag-tip";

  let places = $state<Place[]>([]);
  let itemCount = $state<number | null>(null);
  let levelId = $state<string | null>(null);
  let picked = $state<string | null>(null);
  /** The place whose adder is open. */
  let adding = $state<string | null>(null);
  let renaming = $state<string | null>(null);
  let draft = $state("");
  /** The place whose "Move to" list is open. */
  let moving = $state<string | null>(null);
  /** A row being pointed at, to show where it stands on the plan. */
  let pointed = $state<string | null>(null);
  /** The pointer is on a grip: the plan shows where it could go. */
  let gripping = $state<Place | null>(null);
  let tip = $state(localStorage.getItem(TIP) !== "done");

  // Asked to add inside a place, its room opens with the adder ready.
  let opened = false;

  $effect(() => {
    void app.version;
    Promise.all([api.places(), api.overview()]).then(([p, overview]) => {
      places = p;
      itemCount = overview.itemCount;
      if (!opened) {
        const start = (addTo && p.find((place) => place.id === addTo)) || null;
        const room = start ? p.find((place) => place.id === start.roomId) : null;
        levelId = room?.levelId ?? app.homeLevel;
        picked = room?.id ?? app.homeRoom;
        if (start) {
          adding = start.id;
          void reveal(start.id);
        }
      }
      opened = true;
      drawn();
    }, app.fail);
  });

  const byId = $derived(new Map(places.map((p) => [p.id, p])));
  const kids = $derived.by(() => {
    const map = new Map<string, Place[]>();
    for (const place of places) {
      if (!place.parentId) continue;
      const list = map.get(place.parentId) ?? [];
      list.push(place);
      map.set(place.parentId, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.position - b.position);
    return map;
  });
  const children = (id: string) => kids.get(id) ?? [];
  const subtree = (id: string): string[] => [id, ...children(id).flatMap((c) => subtree(c.id))];

  const home = $derived(places.find((p) => p.kind === "home") ?? null);
  /** Top floor first, like the level stack. */
  const levels = $derived(home ? [...children(home.id)].filter((p) => p.kind === "level").reverse() : []);
  const level = $derived(levels.find((l) => l.id === levelId) ?? levels.find((l) => l.position === 0) ?? levels[0] ?? null);
  const shapes = $derived(layoutRooms(places, level ? level.id : undefined));
  const zones = $derived(layoutZones(places, shapes));
  const pins = $derived(layoutPins(places, shapes, zones));
  const room = $derived(byId.get(shapes.find((s) => s.id === picked)?.id ?? shapes[0]?.id ?? "") ?? null);

  const roomCount = $derived(places.filter((p) => p.kind === "room").length);
  const placed = $derived(places.filter((p) => p.kind === "furniture" || p.kind === "container").length);
  /** Getting started: the first steps are on Home and nothing's been added yet. */
  const onboarding = $derived(itemCount === 0 && roomCount > 0 && !firstRun.stepsHidden);

  const mover = new PlaceMover(() => byId, subtree);
  mover.onmoved = () => {
    tip = false;
    localStorage.setItem(TIP, "done");
  };
  const dragging = $derived(mover.drag?.started ? mover.drag : null);
  /** What's being moved, or about to be: the rooms it can go in light up. */
  const carrying = $derived(dragging?.place ?? gripping);
  const canTake = (id: string) => {
    const target = byId.get(id);
    return !!carrying && !!target && mover.canGo(carrying, target);
  };
  const over = (id: string) => !!dragging?.ok && dragging.over?.id === id;
  const draggable = (place: Place) => place.kind === "furniture" || place.kind === "container";

  const PAD = 30;
  const viewBox = $derived.by(() => {
    if (!shapes.length) return "0 0 100 100";
    const x0 = Math.min(...shapes.map((r) => r.rect.x));
    const y0 = Math.min(...shapes.map((r) => r.rect.y));
    const x1 = Math.max(...shapes.map((r) => r.rect.x + r.rect.w));
    const y1 = Math.max(...shapes.map((r) => r.rect.y + r.rect.h));
    return `${x0 - PAD} ${y0 - PAD} ${x1 - x0 + PAD * 2} ${y1 - y0 + PAD * 2}`;
  });
  const corners = (shape: RoomShape) =>
    (shape.outline ?? rectCorners(shape.rect)).map((p) => `${p.x},${p.y}`).join(" ");
  /** Rooms that have only a stand-in spot until they're drawn on the plan. */
  const undrawn = (id: string) => !byId.get(id)?.rect;
  const uid = Math.random().toString(36).slice(2, 8);
  const tinted = $derived(shapes.flatMap((s) => (roomHue(s.color) ? [{ id: s.id, hue: roomHue(s.color)! }] : [])));

  function pick(id: string) {
    if (picked === id) return;
    picked = id;
    adding = null;
    moving = null;
    renaming = null;
  }

  function showLevel(id: string) {
    levelId = id;
    picked = null;
  }

  // Held over a level's tab while dragging, the plan turns to that level.
  let springing: ReturnType<typeof setTimeout> | undefined;
  function spring(id: string) {
    clearTimeout(springing);
    if (dragging && id !== level?.id) springing = setTimeout(() => (levelId = id), 450);
  }

  /** Scrolls a place into view once it's drawn. */
  async function reveal(id: string) {
    await tick();
    document.querySelector(`[data-place="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function added(place: Place) {
    if (place.kind === "room") picked = place.id;
    if (place.kind === "level") showLevel(place.id);
    mover.light(place.id);
    void reveal(place.id);
  }

  function startAdd(id: string) {
    adding = id;
    moving = null;
  }

  function startRename(place: Place) {
    renaming = place.id;
    draft = place.name;
    moving = null;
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
      if (place.id === picked) picked = null;
      if (place.id === levelId) levelId = null;
      app.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  /** Where a place can be moved to, in the list's order, with where each is. */
  function destinations(place: Place) {
    return places
      .filter((p) => p.id !== place.parentId && mover.canGo(place, p))
      .map((p) => ({
        place: p,
        within: p.ancestors
          .filter((c) => c.kind !== "home")
          .map((c) => c.name)
          .join(" › "),
      }));
  }

  function hideTip() {
    tip = false;
    localStorage.setItem(TIP, "done");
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

  function closeMenu(event: MouseEvent) {
    if (moving && !(event.target as Element).closest(".menu, .move")) moving = null;
  }
</script>

<svelte:window
  onpointermove={mover.move}
  onpointerup={() => {
    clearTimeout(springing);
    mover.end();
  }}
  onpointercancel={mover.cancel}
  onclick={closeMenu}
  onkeydown={(e) => {
    if (e.key !== "Escape") return;
    if (mover.drag) mover.cancel();
    else if (moving) moving = null;
  }}
/>

<div class="screen" class:dragging={!!dragging}>
  <div class="head">
    <div>
      <a class="back" href={paths.home()}><Icon name="back" />Home</a>
      <h1>Places</h1>
      <p class="muted">Rooms and what's in them: the furniture, and the boxes and bags that hold things.</p>
    </div>
    {#if home}
      <div class="actions">
        {#if level}
          <button class="btn" onclick={() => startAdd(level.id)}><Icon name="plus" />Add room to {level.name}</button>
        {/if}
        <button class="btn" onclick={() => startAdd(home.id)}><Icon name="plus" />{levels.length ? "Add level" : "Add room"}</button>
      </div>
    {/if}
  </div>

  {#if onboarding}
    <PlacingStep {placed} />
  {/if}

  {#if home && adding === home.id}
    <PlaceAdder parent={home} kinds={kindsInside("home", levels.length > 0)} onadded={added} onclose={() => (adding = null)} />
  {:else if level && adding === level.id}
    <PlaceAdder parent={level} kinds={kindsInside("level", true)} onadded={added} onclose={() => (adding = null)} />
  {/if}

  {#if levels.length > 1}
    <div class="segmented levels" role="group" aria-label="Level">
      {#each levels as l (l.id)}
        <button
          aria-pressed={l.id === level?.id}
          onclick={() => showLevel(l.id)}
          onpointerenter={() => spring(l.id)}
          onpointerleave={() => clearTimeout(springing)}>{l.name}</button
        >
      {/each}
    </div>
  {/if}

  {#if shapes.length}
    <div class="split">
      <div class="plan-side">
        <svg class="plan" class:carrying={!!carrying} {viewBox} role="group" aria-label="Rooms on the plan">
          <defs>
            <pattern id="dots-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
              <circle cx="4.5" cy="4.5" r="1.5" class="dot" />
            </pattern>
            <pattern id="dots-on-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
              <circle cx="4.5" cy="4.5" r="1.5" class="dot on" />
            </pattern>
            {#each tinted as t (t.id)}
              <pattern id="dots-{t.id}-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
                <circle cx="4.5" cy="4.5" r="1.5" style:fill="color-mix(in oklab, {t.hue} 45%, var(--tile))" />
              </pattern>
            {/each}
          </defs>
          {#each shapes as shape (shape.id)}
            {@const lit = shape.id === room?.id}
            {@const hue = roomHue(shape.color)}
            <g
              class="room"
              class:lit={lit && !carrying}
              class:ready={canTake(shape.id)}
              class:over={over(shape.id)}
              class:undrawn={undrawn(shape.id)}
              style:--room={hue ?? "var(--tile)"}
              role="button"
              tabindex="0"
              aria-label="{shape.name}{undrawn(shape.id) ? ', not drawn yet' : ''}"
              aria-pressed={lit}
              onclick={() => pick(shape.id)}
              onkeydown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                pick(shape.id);
              }}
            >
              <polygon
                class="floor"
                points={corners(shape)}
                data-drop={shape.id}
                data-pinnable={undrawn(shape.id) ? undefined : ""}
              />
              <polygon
                class="dots"
                points={corners(shape)}
                fill={canTake(shape.id) || (lit && !carrying)
                  ? `url(#dots-on-${uid})`
                  : hue
                    ? `url(#dots-${shape.id}-${uid})`
                    : `url(#dots-${uid})`}
              />
              <polygon class="edge" points={corners(shape)} />
              <text class="label" x={shape.rect.x + 12} y={shape.rect.y + 22}>{shape.name.toUpperCase()}</text>
              {#if undrawn(shape.id)}
                <text class="label sub" x={shape.rect.x + 12} y={shape.rect.y + 38}>NOT DRAWN YET</text>
              {/if}
            </g>
          {/each}
          {#each zones as zone (zone.id)}
            <g class="zone" class:over={over(zone.id)}>
              <polygon points={corners(zone)} data-drop={zone.id} data-pinnable="" />
              <text class="label" x={zone.rect.x + 8} y={zone.rect.y + zone.rect.h - 8}>{zone.name.toUpperCase()}</text>
            </g>
          {/each}
          {#each pins as pin (pin.id)}
            {@const piece = byId.get(pin.id)}
            {@const mine = pin.roomId === room?.id}
            {@const holder = shapes.find((s) => s.id === pin.roomId)}
            {#if piece && holder}
              {@const left = pin.x > holder.rect.x + holder.rect.w / 2}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <g
                class="pin"
                class:mine
                class:pointed={pointed === pin.id || mover.lit === pin.id}
                class:lifted={dragging?.place.id === pin.id}
                class:ready={canTake(pin.id)}
                class:over={over(pin.id)}
                data-drop={pin.id}
                onclick={() => {
                  pick(pin.roomId);
                  mover.light(pin.id);
                  void reveal(pin.id);
                }}
              >
                <rect x={pin.x - 6} y={pin.y - 6} width="12" height="12" rx="2" data-drop={pin.id} />
                {#if (mine && !carrying) || pointed === pin.id || mover.lit === pin.id}
                  <text x={pin.x + (left ? -12 : 12)} y={pin.y + 4} text-anchor={left ? "end" : "start"}>{piece.name}</text>
                {/if}
              </g>
            {/if}
          {/each}
        </svg>
        <p class="caption" class:live={!!carrying}>
          {#if dragging?.ok && dragging.over}
            Let go to put {dragging.place.name} in {dragging.over.name}{dragging.pin ? ", right here" : ""}
          {:else if carrying}
            Drag {carrying.name} onto any lit room
          {:else}
            Tap a room to see what's in it
          {/if}
        </p>
      </div>

      {#if room}
        <aside class="panel" data-drop={room.id} aria-label={room.name}>
          <header>
            <PlaceGlyph kind="room" color={room.color} size={18} />
            {#if renaming === room.id}
              {@render renamer(room)}
            {:else}
              <h2><a href={paths.items(room.id)}>{room.name}</a></h2>
            {/if}
            <span class="count mono">{room.totalCount ? plural(room.totalCount, "item") : ""}</span>
            <div class="tools">
              <button class="btn" onclick={() => startRename(room)}>Rename</button>
              <button class="btn icon" title="Delete {room.name}" aria-label="Delete {room.name}" onclick={() => remove(room)}
                ><Icon name="trash" size={14} /></button
              >
            </div>
          </header>

          {#if adding === room.id}
            <PlaceAdder parent={room} kinds={kindsInside("room", false)} onadded={added} onclose={() => (adding = null)} />
          {:else}
            <button class="btn add" onclick={() => startAdd(room.id)}
              ><Icon name="plus" size={14} />Add furniture or a box to {room.name}</button
            >
          {/if}

          {#if children(room.id).length}
            {#if tip && children(room.id).some(draggable)}
              <div class="tip">
                <span class="grip demo" aria-hidden="true"><i></i></span>
                <p>To move something to another room, drag it by its dots onto that room on the plan. Or use Move.</p>
                <button class="btn icon" title="Got it" aria-label="Hide this tip" onclick={hideTip}
                  ><Icon name="close" size={12} /></button
                >
              </div>
            {/if}
            <div class="rows">
              {#each children(room.id) as child (child.id)}{@render node(child)}{/each}
            </div>
          {:else if adding !== room.id}
            <p class="empty">Nothing in {room.name} yet. Add the wardrobe, the shelves, the box under the bed.</p>
          {/if}
        </aside>
      {/if}
    </div>
  {:else if home}
    <p class="none">No rooms yet. Draw them on Home's plan, or add one here.</p>
  {/if}
</div>

{#if dragging}<PlaceGhost drag={dragging} />{/if}

{#snippet renamer(place: Place)}
  <!-- svelte-ignore a11y_autofocus -->
  <input
    class="rename"
    bind:value={draft}
    autofocus
    aria-label="New name for {place.name}"
    onblur={() => rename(place)}
    onkeydown={(e) => keys(e, () => rename(place), () => (renaming = null))}
  />
{/snippet}

{#snippet node(place: Place)}
  {@const inside = children(place.id)}
  <div class="node" class:zone={place.kind === "zone"}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="row {place.kind}"
      data-drop={place.id}
      data-place={place.id}
      class:over={over(place.id)}
      class:lifted={dragging?.place.id === place.id}
      class:lit={mover.lit === place.id}
      onpointerenter={() => (pointed = place.id)}
      onpointerleave={() => {
        if (pointed === place.id) pointed = null;
      }}
    >
      {#if draggable(place)}
        <!-- The mouse's way to move it; Move in the tools is everyone's. -->
        <span
          class="grip"
          title="Drag onto a room on the plan to move it"
          aria-hidden="true"
          onpointerenter={() => (gripping = place)}
          onpointerleave={() => {
            if (gripping?.id === place.id) gripping = null;
          }}
          onpointerdown={(e) => mover.begin(e, place, e.currentTarget.parentElement!)}><i></i></span
        >
      {:else}
        <span class="grip none"></span>
      {/if}
      <PlaceGlyph kind={place.kind} />
      {#if renaming === place.id}
        {@render renamer(place)}
      {:else}
        <a class="name" href={paths.items(place.id)}>{place.name}</a>
      {/if}
      {#if place.kind === "zone"}<span class="tag mono">Zone</span>{/if}
      <span class="count mono">{place.totalCount ? plural(place.totalCount, "item") : ""}</span>
      <div class="tools">
        <button
          class="btn icon"
          title="Add a box or bag inside {place.name}"
          aria-label="Add a box or bag inside {place.name}"
          onclick={() => startAdd(place.id)}><Icon name="plus" size={14} /></button
        >
        {#if draggable(place)}
          <button class="btn move" aria-expanded={moving === place.id} onclick={() => (moving = moving === place.id ? null : place.id)}
            >Move</button
          >
        {/if}
        <button class="btn" onclick={() => startRename(place)}>Rename</button>
        <button class="btn icon" title="Delete {place.name}" aria-label="Delete {place.name}" onclick={() => remove(place)}
          ><Icon name="trash" size={14} /></button
        >
      </div>
      {#if moving === place.id}
        <div class="menu" role="menu" aria-label="Move {place.name} to">
          <p class="label">Move {place.name} to</p>
          {#each destinations(place) as { place: to, within } (to.id)}
            <button
              role="menuitem"
              onclick={() => {
                moving = null;
                void mover.moveInto(place, to);
              }}
            >
              <PlaceGlyph kind={to.kind} color={to.color} size={14} />
              <span class="to">{to.name}</span>
              {#if within}<span class="within">{within}</span>{/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
    {#if inside.length || adding === place.id}
      <div class="kids">
        {#each inside as child (child.id)}{@render node(child)}{/each}
        {#if adding === place.id}
          <PlaceAdder parent={place} kinds={kindsInside(place.kind, false)} onadded={added} onclose={() => (adding = null)} />
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<style>
  .screen {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    padding: 16px 24px 96px;
  }

  .dragging {
    cursor: grabbing;
    user-select: none;
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
  }

  .actions {
    display: flex;
    gap: 8px;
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

  .levels {
    align-self: flex-start;
  }

  .split {
    flex: 1;
    min-height: 440px;
    display: flex;
    gap: 12px;
  }

  .plan-side {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }

  .plan {
    flex: 1;
    min-height: 0;
    width: 100%;
  }

  .room {
    cursor: pointer;
    outline: none;
  }

  .floor {
    fill: color-mix(in oklab, var(--room) 12%, var(--tile));
    stroke: var(--surface-1);
    stroke-width: 4;
    transition: fill 150ms;
  }

  .room:hover .floor,
  .room:focus-visible .floor {
    fill: color-mix(in oklab, var(--room) 18%, var(--tile-hover));
  }

  .room.lit .floor {
    fill: var(--accent-floor);
  }

  .room.ready .floor {
    fill: color-mix(in oklab, var(--accent-floor) 70%, var(--tile));
  }

  .room.over .floor {
    fill: var(--accent-wall);
  }

  .dot {
    fill: var(--tile-dot);
  }

  .dot.on {
    fill: color-mix(in oklab, var(--accent) 45%, var(--tile));
  }

  .dots,
  .edge,
  .label {
    pointer-events: none;
  }

  /* A room that's only a stand-in until it's drawn. */
  .edge {
    fill: none;
    stroke: transparent;
  }

  .undrawn .edge {
    stroke: var(--ghost);
    stroke-width: 1.5;
    stroke-dasharray: 4 5;
  }

  /* Every room it can go in, with LED dots marching round it. */
  .room.ready .edge {
    stroke: var(--accent);
    stroke-width: 2;
    stroke-dasharray: 2.5 5;
    stroke-linecap: round;
    animation: march 0.8s linear infinite;
  }

  @keyframes march {
    to {
      stroke-dashoffset: -15;
    }
  }

  .label {
    font-family: var(--mono);
    font-size: 11px;
    fill: var(--muted);
  }

  .label.sub {
    font-size: 9px;
    fill: var(--faint);
  }

  .room.lit .label,
  .room.ready .label {
    fill: var(--accent);
  }

  .zone polygon {
    fill: transparent;
    stroke: var(--ghost);
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
  }

  .zone.over polygon {
    fill: color-mix(in oklab, var(--accent) 22%, transparent);
  }

  .zone .label {
    font-size: 9px;
    fill: var(--faint);
  }

  .pin {
    cursor: pointer;
  }

  .pin rect {
    fill: var(--pin);
    stroke: var(--surface-1);
    stroke-width: 2;
  }

  .pin.mine rect {
    fill: var(--text-2);
  }

  .pin.pointed rect,
  .pin.over rect {
    fill: var(--accent);
  }

  .pin.lifted {
    opacity: 0.3;
  }

  .pin text {
    font-size: 12px;
    fill: var(--text-2);
    pointer-events: none;
  }

  .pin.pointed text {
    fill: var(--accent);
  }

  .caption {
    min-height: 18px;
    text-align: center;
    font-size: 13px;
    color: var(--faint);
  }

  .caption.live {
    color: var(--accent);
  }

  .panel {
    width: clamp(320px, 34%, 440px);
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    overflow-y: auto;
  }

  header {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 34px;
  }

  h2 {
    flex: 1;
    min-width: 0;
    font-size: 20px;
    font-weight: 600;
    color: var(--text-strong);
  }

  h2 a:hover,
  .name:hover {
    color: var(--accent);
  }

  .count {
    font-size: 11.5px;
    color: var(--faint);
    white-space: nowrap;
  }

  .add {
    justify-content: flex-start;
    height: 38px;
    gap: 8px;
    font-size: 13px;
  }

  .tip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 6px 8px 10px;
    border-radius: var(--radius);
    background: var(--accent-floor);
    color: var(--text-2);
    font-size: 13px;
    line-height: 18px;
  }

  .tip p {
    flex: 1;
  }

  .tip .btn {
    width: 26px;
    height: 26px;
    flex: none;
    background: transparent;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 0 6px 0 2px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--muted);
    transition: background-color 120ms;
  }

  .row.container {
    min-height: 36px;
  }

  .row.zone {
    background: transparent;
  }

  .row.over {
    background: var(--accent-floor);
    color: var(--accent);
  }

  .row.lifted {
    opacity: 0.35;
  }

  .row.lit {
    animation: lit 1.6s ease-out;
  }

  @keyframes lit {
    0%,
    30% {
      background: var(--accent-floor);
      color: var(--accent);
    }
  }

  .name {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    color: var(--text);
  }

  .container .name {
    font-size: 13.5px;
    color: var(--text-2);
  }

  .zone .name {
    flex: none;
  }

  .zone .count {
    margin-left: auto;
  }

  .tag {
    font-size: 10px;
    color: var(--faint);
    text-transform: uppercase;
  }

  .kids {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 2px 0 0 30px;
    padding-left: 12px;
  }

  /* An LED-dot line down from what holds them. */
  .kids::before {
    content: "";
    position: absolute;
    left: 0;
    top: 2px;
    bottom: 14px;
    width: 2px;
    background: repeating-linear-gradient(180deg, var(--ghost) 0 2px, transparent 2px 5px);
  }

  .grip {
    width: 22px;
    height: 30px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: var(--radius-s);
    cursor: grab;
    touch-action: none;
  }

  .grip.none {
    cursor: default;
  }

  .grip:not(.none):hover {
    background: var(--surface-4);
  }

  /* Six dots to hold it by, always there. */
  .grip i {
    width: 7px;
    height: 12px;
    background: radial-gradient(circle, var(--muted) 1.2px, transparent 1.6px) 0 0 / 4px 4.5px;
  }

  .grip:hover i,
  .grip.demo i {
    background-image: radial-gradient(circle, var(--accent) 1.2px, transparent 1.6px);
  }

  .grip.demo {
    width: 18px;
    cursor: default;
  }

  /* Over the end of the row while it's pointed at, so names keep the room. */
  .tools {
    position: absolute;
    right: 6px;
    top: 50%;
    display: flex;
    gap: 2px;
    padding-left: 12px;
    transform: translateY(-50%);
    background: inherit;
    opacity: 0;
    pointer-events: none;
  }

  header .tools {
    right: 0;
    background: var(--surface-1);
  }

  .row:hover .tools,
  header:hover .tools,
  .tools:focus-within,
  .tools:has([aria-expanded="true"]) {
    opacity: 1;
    pointer-events: auto;
  }

  .dragging .row .tools,
  .dragging header .tools {
    opacity: 0;
    pointer-events: none;
  }

  .tools .btn {
    height: 28px;
    padding: 0 8px;
    background: transparent;
    font-size: 13px;
  }

  .tools .btn.icon {
    width: 28px;
    padding: 0;
  }

  .tools .btn:hover,
  .tools .btn[aria-expanded="true"] {
    background: var(--surface-4);
  }

  .menu {
    position: absolute;
    z-index: 20;
    top: calc(100% + 4px);
    right: 0;
    width: 280px;
    max-height: 300px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-radius: var(--radius-l);
    background: var(--surface-4);
    box-shadow: 0 16px 40px -12px var(--shadow);
  }

  .menu .label {
    padding: 4px 8px 6px;
  }

  .menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    font: inherit;
    font-size: 13px;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }

  .menu button:hover,
  .menu button:focus-visible {
    background: var(--surface-5);
  }

  .to {
    flex: none;
  }

  .within {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--faint);
  }

  .rename {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 14px;
  }

  .empty {
    font-size: 13px;
    line-height: 18px;
    color: var(--faint);
  }

  .none {
    color: var(--muted);
  }

  @media (max-width: 900px) {
    .split {
      flex-direction: column;
    }

    .plan-side {
      min-height: 320px;
    }

    .panel {
      width: auto;
    }
  }
</style>
