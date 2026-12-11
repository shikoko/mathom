<script lang="ts">
  // Picking where something goes on the house: tap a room to fly in, then a
  // piece of furniture or a box inside it, or keep the room itself.
  import type { Place } from "../api";
  import House, { type HousePin } from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import { groundIndex, layoutPins, layoutRooms, layoutZones, levelsOf } from "../plan";

  interface Props {
    places: Place[];
    /** What the question is about, like "the Wristwatch" or "these 9 things". */
    what: string;
    /** Where it is now. */
    current: string | null;
    onpick: (placeId: string | null) => void;
    oncancel: () => void;
  }

  let { places, what, current, onpick, oncancel }: Props = $props();

  const byId = $derived(new Map(places.map((p) => [p.id, p])));
  let chosen = $state<string | null>(null);
  $effect.pre(() => {
    chosen = current;
  });
  const place = $derived(chosen ? (byId.get(chosen) ?? null) : null);
  const roomId = $derived(place?.roomId ?? null);

  const levels = $derived(levelsOf(places));
  let pickedLevel = $state<string | null>(null);
  /** The level shown: the one picked, the chosen place's, or the ground floor. */
  const levelId = $derived(
    levels.length === 0 ? null : (pickedLevel ?? place?.levelId ?? levels[groundIndex(levels)]?.id ?? null),
  );
  const rooms = $derived(layoutRooms(places, levels.length ? levelId : undefined));
  const zones = $derived(layoutZones(places, rooms));
  /** Flown in on the chosen room, or looking at the whole floor. */
  let zoomed = $state(true);
  const focus = $derived(zoomed && roomId && rooms.some((r) => r.id === roomId) ? roomId : null);
  const pins = $derived<HousePin[]>(
    layoutPins(places, rooms, zones)
      .filter((pin) => pin.roomId === focus)
      .map((pin) => ({ ...pin, name: byId.get(pin.id)?.name, on: pin.id === chosen || place?.ancestors.some((a) => a.id === pin.id) })),
  );
  /** Everything inside the chosen room, for picking what isn't on the plan, like a box on a shelf. */
  const inside = $derived(
    roomId
      ? places.filter(
          (p) => p.roomId === roomId && p.id !== roomId && (p.kind === "zone" || p.kind === "furniture" || p.kind === "container"),
        )
      : [],
  );

  function within(p: Place): string {
    const below = p.ancestors.findIndex((a) => a.kind === "room");
    return [...p.ancestors.slice(below + 1).map((a) => a.name), p.name].join(" › ");
  }

  function pickRoom(id: string) {
    chosen = id;
    zoomed = true;
  }

  const label = $derived.by(() => {
    if (!place) return "No place";
    const fromRoom = place.ancestors.findIndex((a) => a.kind === "room");
    const names = fromRoom >= 0 ? [...place.ancestors.slice(fromRoom).map((a) => a.name), place.name] : [place.name];
    return names.join(" › ");
  });
</script>

<div class="picker">
  <div class="head">
    <div class="ask">
      <span class="question">Where should {what} go?</span>
      <span class="hint">Tap a room, then where in it.</span>
    </div>
    {#if levels.length > 1}
      <div class="segmented" role="group" aria-label="Level">
        {#each [...levels].reverse() as l (l.id)}
          <button aria-pressed={l.id === levelId} onclick={() => (pickedLevel = l.id)}>{l.name}</button>
        {/each}
      </div>
    {/if}
    {#if focus}
      <button class="btn quiet" onclick={() => (zoomed = false)}><Icon name="expand" size={14} /> All rooms</button>
    {/if}
  </div>

  <div class="house">
    {#if rooms.length}
      <House
        {rooms}
        {zones}
        raised={place?.zoneId ? [place.zoneId] : roomId ? [roomId] : []}
        {pins}
        labels="all"
        focus={(focus && place?.zoneId) || focus}
        onpick={pickRoom}
        onzonepick={(id) => (chosen = id)}
        onpinpick={(id) => (chosen = id)}
      />
    {:else}
      <div class="no-rooms">
        {#each places.filter((p) => p.kind === "room") as room (room.id)}
          <button class="chip" aria-pressed={room.id === roomId} onclick={() => pickRoom(room.id)}>{room.name}</button>
        {:else}
          <p>This home has no rooms yet. Add them in Places, and the assistant will suggest where things go.</p>
        {/each}
      </div>
    {/if}
  </div>

  {#if roomId && inside.length}
    <div class="inside" role="group" aria-label="Inside the room">
      <button class="chip" aria-pressed={chosen === roomId} onclick={() => (chosen = roomId)}>Just the room</button>
      {#each inside as p (p.id)}
        <button class="chip" aria-pressed={chosen === p.id} onclick={() => (chosen = p.id)}>{within(p)}</button>
      {/each}
    </div>
  {/if}

  <div class="foot">
    <span class="mono where">{label.toUpperCase()}</span>
    <button class="btn" onclick={oncancel}>Cancel</button>
    <button class="btn primary" onclick={() => onpick(chosen)} disabled={chosen === current}>Put it here</button>
  </div>
</div>

<style>
  .picker {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    animation: rise 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .ask {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .question {
    font-size: 15px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .hint {
    font-size: 12px;
    color: var(--faint);
  }

  .quiet {
    height: 32px;
    gap: 6px;
    font-size: 12.5px;
  }

  .house {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .house > :global(*) {
    flex: 1;
  }

  .no-rooms {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    align-content: center;
    justify-content: center;
    gap: 8px;
    color: var(--muted);
    font-size: 14px;
  }

  .inside {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .inside .chip {
    height: 30px;
    font-size: 12.5px;
  }

  .foot {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .where {
    flex: 1;
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--accent);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
</style>
