<script lang="ts">
  // Due at home: the plan of a level small, the rooms that keep the paper
  // for something that needs you lit, with a pin on the furniture, and the
  // renewals kept at home beside it, soonest first, with where each is.
  import MiniPlan from "../components/MiniPlan.svelte";
  import { daysUntil, withinRoom, roomName } from "../format";
  import { groundIndex, layoutPins, layoutRooms, layoutZones, levelsOf } from "../plan";
  import { needsYou, stateOf, tinySpan, whereKept } from "../renewals/model";
  import { renewals } from "../renewals/state.svelte";
  import { paths } from "../router.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { places, box }: Pick<WidgetProps, "places" | "box"> = $props();

  /** Kept somewhere at home, and not just dealt with. */
  const atHome = $derived(
    renewals.sorted.filter(
      (r) => whereKept(r).roomId && !["renewed", "ended"].includes(stateOf(r, renewals.today)),
    ),
  );
  const urgent = $derived(atHome.filter((r) => needsYou(r, renewals.today)).map(whereKept));

  // The level of the first that needs you, or the ground floor.
  const levels = $derived(levelsOf(places));
  const levelId = $derived.by(() => {
    if (!levels.length) return undefined;
    const room = places.find((p) => p.id === urgent[0]?.roomId);
    return room?.levelId ?? levels[groundIndex(levels)].id;
  });
  const rooms = $derived(layoutRooms(places, levelId));
  const mini = $derived(rooms.map((r) => ({ rect: r.rect, lit: urgent.some((w) => w.roomId === r.id) })));
  const pins = $derived(
    layoutPins(places, rooms, layoutZones(places, rooms))
      .filter((p) => urgent.some((w) => w.furnitureId === p.id))
      .map((p) => ({ x: p.x, y: p.y, lit: true })),
  );

  const small = $derived(box.height <= 130);
  /** Side by side on a wide card; on a narrow one the plan goes on top when there's room. */
  const wide = $derived(box.width >= 380);
  const planShown = $derived(mini.length > 0 && (wide || box.height >= 230));
  const listH = $derived(box.height - (small ? 24 : 36) - 22 - (planShown && !wide ? 104 : 0));
  /** A row is 40px. */
  const fit = $derived(Math.max(1, Math.floor(listH / 40)));
  const list = $derived(atHome.slice(0, fit));
</script>

<Widget name="Due at home">
  {#snippet meta()}{#if urgent.length}<b>{urgent.length}</b> need you{/if}{/snippet}
  {#if !atHome.length}
    <p class="none few-lines">Say where a renewal's paper is kept to see it on the plan.</p>
  {:else}
    <div class="body" class:wide>
      {#if planShown}<div class="plan"><MiniPlan rooms={mini} {pins} pad={10} /></div>{/if}
      <div class="rows">
        {#each list as r (r.id)}
          {@const inRoom = withinRoom(r.placePath)}
          <a class="row {stateOf(r, renewals.today)}" href={paths.renewals(r.id)}>
            <span class="what">
              <span class="name one-line">{r.name}</span>
              <span class="sub one-line">{roomName(r.placePath)}{inRoom ? ` › ${inRoom}` : ""}</span>
            </span>
            <span class="mono in">{tinySpan(daysUntil(r.date, renewals.today))}</span>
          </a>
        {/each}
      </div>
    </div>
  {/if}
</Widget>

<style>
  .none {
    font-size: 13px;
    color: var(--faint);
  }

  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .body.wide {
    flex-direction: row;
    align-items: stretch;
    gap: 14px;
  }

  .plan {
    flex: none;
    height: 96px;
  }

  .wide .plan {
    flex: 1 1 45%;
    height: auto;
    min-width: 0;
  }

  .rows {
    flex: 1 1 55%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0 -8px;
  }

  .wide .rows {
    margin: 0 -8px 0 0;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 38px;
    padding: 0 8px;
    border-radius: var(--radius-s);
    color: var(--text);
  }

  .row:hover {
    background: var(--surface-3);
  }

  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .name {
    font-size: 13px;
    font-weight: 500;
  }

  .sub {
    font-size: 11px;
    color: var(--faint);
  }

  .in {
    flex: none;
    font-size: 13px;
    color: var(--text-strong);
  }

  .overdue .in {
    color: var(--danger);
  }

  .now .in {
    color: var(--accent);
  }
</style>
