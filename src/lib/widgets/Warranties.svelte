<script lang="ts">
  // Warranties ahead: the months ahead as a line, with each warranty a light
  // on it. They glide in to where they end; the next one to end pings, and
  // the block cursor is today.
  import { monoWidth } from "../fit";
  import { countdown, daysUntil } from "../format";
  import { paths } from "../router.svelte";
  import Timeline, { type TimelinePoint } from "./Timeline.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { stats, box }: WidgetProps = $props();

  /** A year on a wide card, half of one on a narrow card. */
  const range = $derived(box.width >= 520 ? 365 : 180);

  const dated = $derived(
    (stats?.warranties ?? []).map((item) => ({ item, days: daysUntil(item.warrantyUntil!) })),
  );
  const ahead = $derived(dated.filter((w) => w.days >= 0 && w.days <= range));
  const ended = $derived(dated.filter((w) => w.days < 0).length);

  /** "in the next 6 months" beside the name when it fits, "in 6 months" when it doesn't. */
  const within = $derived.by(() => {
    const long = range === 365 ? "in the next year" : "in the next 6 months";
    const ends = ended ? ` · ${ended} just ended` : "";
    const room = box.width - 36 - monoWidth("Warranties ahead", 11, 0.08) - 12;
    return monoWidth(`${ahead.length} ${long}${ends}`, 12) <= room ? long : range === 365 ? "in a year" : "in 6 months";
  });

  /** The next to end is lit. */
  const points = $derived(
    ahead.map((w, i): TimelinePoint => {
      const left = countdown(w.days);
      return {
        id: w.item.id,
        name: w.item.name,
        days: w.days,
        href: paths.item(w.item.id),
        left: `${left.value}${left.unit === "wk" ? "w" : "d"}`,
        tone: i === 0 ? "now" : null,
      };
    }),
  );
</script>

<Widget name="Warranties ahead">
  {#snippet meta()}
    {#if ahead.length}<b>{ahead.length}</b> {within}{/if}{#if ended}<span
        class="ended">{ahead.length ? " · " : ""}{ended} just ended</span
      >{/if}
  {/snippet}
  {#if dated.length}
    <Timeline {points} {range} {box} />
  {:else}
    <p class="none">Add when a warranty ends to see the year ahead here.</p>
  {/if}
</Widget>

<style>
  .ended {
    color: var(--faint);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }
</style>
