<script lang="ts">
  // What each widget on Home shows. `box` is its size on screen, so lists
  // show as many rows as fit.
  import type { HomeStats, Overview, Place } from "../api";
  import { money } from "../format";
  import { WIDGETS, type WidgetKind } from "../widgets";
  import ByRoom from "./ByRoom.svelte";
  import Ending from "./Ending.svelte";
  import Figure from "./Figure.svelte";
  import Gaps from "./Gaps.svelte";
  import Heatmap from "./Heatmap.svelte";
  import Insurance from "./Insurance.svelte";
  import Recent from "./Recent.svelte";
  import Rediscover from "./Rediscover.svelte";
  import Totals from "./Totals.svelte";
  import Warranties from "./Warranties.svelte";
  import DueAtHome from "./DueAtHome.svelte";
  import NextUp from "./NextUp.svelte";
  import RenewalsBoard from "./RenewalsBoard.svelte";
  import YearAhead from "./YearAhead.svelte";

  let {
    kind,
    box,
    overview,
    stats,
    places,
    level,
    onroom,
  }: {
    kind: WidgetKind;
    box: { width: number; height: number };
    overview: Overview | null;
    stats: HomeStats | null;
    places: Place[];
    /** The level the house shows. */
    level: string | null;
    /** Lifts a room on the house while a widget points at it. */
    onroom: (id: string | null) => void;
  } = $props();
</script>

{#if kind === "totals"}
  <Totals {overview} {box} />
{:else if kind === "items" || kind === "rooms"}
  <Figure name={WIDGETS[kind].name} value={overview ? String(kind === "items" ? overview.itemCount : overview.roomCount) : "–"} {box} />
{:else if kind === "value"}
  <Figure name={WIDGETS[kind].name} value={overview ? money(overview.totalValueCents, overview.currency) : "–"} {box} />
{:else if kind === "ending"}
  <Ending items={overview?.endingSoon ?? null} {box} />
{:else if kind === "recent"}
  <Recent items={overview?.recent ?? null} {box} />
{:else if kind === "warranties"}
  <Warranties {stats} {places} {box} />
{:else if kind === "rediscover"}
  <Rediscover {stats} {places} {box} />
{:else if kind === "byroom"}
  <ByRoom {stats} {places} {box} {onroom} />
{:else if kind === "heatmap"}
  <Heatmap {stats} {places} {box} {level} {onroom} />
{:else if kind === "gaps"}
  <Gaps {stats} {places} {box} />
{:else if kind === "insurance"}
  <Insurance {stats} {places} {box} />
{:else if kind === "renewals"}
  <RenewalsBoard {box} />
{:else if kind === "yearahead"}
  <YearAhead {box} />
{:else if kind === "dueathome"}
  <DueAtHome {places} {box} />
{:else if kind === "nextup"}
  <NextUp {box} />
{/if}
