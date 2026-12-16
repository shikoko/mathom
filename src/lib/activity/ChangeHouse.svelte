<script lang="ts">
  // The house with where a change happened raised: the room a thing went to
  // or a renewal is kept in, and for a move the room it left, with the
  // furniture it's on lit.
  import type { AiChange, Place } from "../api";
  import House, { type HousePin } from "../components/House.svelte";
  import { groundIndex, layoutPins, layoutRooms, layoutZones, levelsOf } from "../plan";

  let { places, change }: { places: Place[]; change: AiChange | null } = $props();

  const byId = $derived(new Map(places.map((p) => [p.id, p])));
  const at = $derived(change?.placeId ? byId.get(change.placeId) : undefined);
  const was = $derived(change?.kind === "move_item" && change.wasPlaceId ? byId.get(change.wasPlaceId) : undefined);
  const levels = $derived(levelsOf(places));
  const ground = $derived(levels.length ? (levels[groundIndex(levels)]?.id ?? null) : null);
  const levelId = $derived(at?.levelId ?? was?.levelId ?? ground);
  const rooms = $derived(layoutRooms(places, levels.length ? levelId : undefined));
  const zones = $derived(layoutZones(places, rooms));
  const raised = $derived(
    [...new Set([at?.roomId, was?.roomId])].filter((id): id is string => !!id && rooms.some((r) => r.id === id)),
  );

  /** The furniture a place is, or is in. */
  function furniture(place: Place | undefined): string | undefined {
    if (!place) return undefined;
    return place.kind === "furniture" ? place.id : place.ancestors.filter((c) => c.kind === "furniture").at(-1)?.id;
  }

  const lit = $derived(furniture(at));
  const left = $derived(furniture(was));
  const pins = $derived<HousePin[]>(
    layoutPins(places, rooms, zones)
      .filter((pin) => raised.includes(pin.roomId))
      .map((pin) => ({
        ...pin,
        on: pin.id === lit,
        name: pin.id === lit || pin.id === left ? byId.get(pin.id)?.name : undefined,
      })),
  );
</script>

<House {rooms} {zones} {raised} {pins} labels="raised" />
