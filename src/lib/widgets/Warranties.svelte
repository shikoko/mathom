<script lang="ts">
  // Warranties ahead: the months ahead as a line, with each warranty a light
  // on it. They glide in to where they end; the next one to end pings, and
  // the block cursor is today.
  import { monoWidth } from "../fit";
  import { countdown, daysUntil } from "../format";
  import { paths } from "../router.svelte";
  import Cursor from "./Cursor.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { stats, box }: WidgetProps = $props();

  /** A year on a wide card, half of one on a narrow card. */
  const range = $derived(box.width >= 520 ? 365 : 180);
  const plotW = $derived(Math.max(box.width - 36 - 10, 60));
  const plotH = $derived(Math.max(box.height - 60, 50));
  const axis = $derived(plotH - 22);
  /** Up to four rows of names over the line, spaced out on a tall card. */
  const ROW = 17;
  const rows = $derived(Math.max(1, Math.min(4, Math.floor((axis - 14) / ROW))));
  const step = $derived(Math.min(30, Math.max(ROW, (axis - 14) / 4)));

  const dated = $derived(
    (stats?.warranties ?? []).map((item) => ({ item, days: daysUntil(item.warrantyUntil!) })),
  );
  const ahead = $derived(dated.filter((w) => w.days >= 0 && w.days <= range));
  const ended = $derived(dated.filter((w) => w.days < 0).length);
  const x = (days: number) => 6 + (days / range) * (plotW - 12);

  /** "in the next 6 months" beside the name when it fits, "in 6 months" when it doesn't. */
  const within = $derived.by(() => {
    const long = range === 365 ? "in the next year" : "in the next 6 months";
    const ends = ended ? ` · ${ended} just ended` : "";
    const room = box.width - 36 - monoWidth("Warranties ahead", 11, 0.08) - 12;
    return monoWidth(`${ahead.length} ${long}${ends}`, 12) <= room ? long : range === 365 ? "in a year" : "in 6 months";
  });

  /** Names go on the lowest row with room; when none has room, the light shows alone. */
  const placed = $derived.by(() => {
    const ends: number[] = Array(rows).fill(-Infinity);
    const most = Math.max(3, Math.floor(plotW / 120));
    let named = 0;
    return ahead.map((w) => {
      const width = Math.min(w.item.name.length * 6.6, 150) + 34;
      const at = x(w.days);
      const flip = at + width > plotW;
      const start = flip ? at - width + 4 : at - 4;
      const row = named < most ? ends.findIndex((end) => start > end + 12) : -1;
      if (row >= 0) {
        ends[row] = start + width;
        named++;
      }
      const left = countdown(w.days);
      return { ...w, at, row, flip, left: `${left.value}${left.unit === "wk" ? "w" : "d"}` };
    });
  });
  const topOf = (row: number) => axis - 14 - (row + 1) * step;

  const ticks = $derived.by(() => {
    const now = new Date();
    const out: { at: number; name: string }[] = [];
    for (let m = 1; m <= 12; m++) {
      const d = new Date(now.getFullYear(), now.getMonth() + m, 1);
      const days = Math.round((d.getTime() - now.getTime()) / 86_400_000);
      if (days > range) break;
      out.push({ at: x(days), name: d.toLocaleDateString(undefined, { month: "short" }).slice(0, 3) });
    }
    return out;
  });
</script>

<Widget name="Warranties ahead">
  {#snippet meta()}
    {#if ahead.length}<b>{ahead.length}</b> {within}{/if}{#if ended}<span
        class="ended">{ahead.length ? " · " : ""}{ended} just ended</span
      >{/if}
  {/snippet}
  {#if dated.length}
    <div class="plot" style:height="{plotH}px">
      <div class="axis" style:top="{axis}px"></div>
      {#each ticks as t (t.at)}
        <span class="tick" style:left="{t.at}px" style:top="{axis}px"></span>
        <span class="month mono" style:left="{t.at}px" style:top="{axis + 8}px">{t.name}</span>
      {/each}
      <span class="today" style:left="{x(0) - 3}px" style:top="{axis - 6}px" title="Today"><Cursor size="12px" /></span>

      {#each placed as p, i (p.item.id)}
        <span
          class="mark"
          class:first={i === 0}
          style:left="{p.at}px"
          style:--from="{plotW - p.at + 20}px"
          style:animation-delay="{150 + i * 90}ms"
        >
          {#if p.row >= 0}
            <i class="leader" style:top="{topOf(p.row) + 12}px" style:height="{axis - topOf(p.row) - 12}px"></i>
          {/if}
          <i class="light" class:quiet={p.row < 0} style:top="{axis - 3}px"></i>
          {#if i === 0}<i class="ping" style:top="{axis - 3}px"></i>{/if}
        </span>
      {/each}
      <!-- The names go over every leader line, so lines pass behind them. -->
      {#each placed as p, i (p.item.id)}
        {#if p.row >= 0}
          <a
            class="mark"
            class:first={i === 0}
            href={paths.item(p.item.id)}
            style:left="{p.at}px"
            style:--from="{plotW - p.at + 20}px"
            style:animation-delay="{150 + i * 90}ms"
          >
            <span class="tag" class:flip={p.flip} style:top="{topOf(p.row)}px"
              ><span class="name one-line">{p.item.name}</span><span class="mono left">{p.left}</span></span
            >
          </a>
        {/if}
      {/each}
    </div>
  {:else}
    <p class="none">Add when a warranty ends to see the year ahead here.</p>
  {/if}
</Widget>

<style>
  .ended {
    color: var(--faint);
  }

  .plot {
    position: relative;
    margin: auto 5px 0;
  }

  .axis {
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--surface-5);
  }

  .tick {
    position: absolute;
    width: 1px;
    height: 5px;
    background: var(--surface-5);
  }

  .month {
    position: absolute;
    translate: -50% 0;
    font-size: 9px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    color: var(--faint);
  }

  .today {
    position: absolute;
    display: flex;
    line-height: 1;
  }

  .mark {
    position: absolute;
    top: 0;
    width: 0;
    animation: glide 900ms cubic-bezier(0.16, 0.9, 0.25, 1) both;
  }

  .light,
  .ping {
    position: absolute;
    left: -3px;
    width: 6px;
    height: 6px;
    border-radius: 1px;
  }

  .light {
    background: var(--text-2);
  }

  .light.quiet {
    background: var(--ghost);
  }

  .first .light {
    background: var(--accent);
  }

  .ping {
    outline: 2px solid var(--accent);
    opacity: 0;
    animation: ping 2.4s cubic-bezier(0, 0.6, 0.4, 1) 1.4s infinite;
  }

  .leader {
    position: absolute;
    left: 0;
    width: 1px;
    background: var(--surface-5);
  }

  .tag {
    position: absolute;
    left: -4px;
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 0 4px 0 0;
    background: var(--surface-2);
    font-size: 12px;
    line-height: 14px;
    white-space: nowrap;
    color: var(--text-2);
  }

  .tag.flip {
    left: auto;
    right: -4px;
    padding: 0 0 0 4px;
  }

  .name {
    max-width: 150px;
  }

  .left {
    font-size: 11px;
    color: var(--faint);
  }

  .first .tag {
    color: var(--text-strong);
  }

  .first .left {
    color: var(--accent);
  }

  .mark:hover .tag,
  .mark:focus-visible .tag {
    color: var(--text-strong);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }

  @keyframes glide {
    from {
      transform: translateX(var(--from));
      opacity: 0;
    }
    30% {
      opacity: 1;
    }
  }

  @keyframes ping {
    0% {
      transform: scale(1);
      opacity: 0.9;
    }
    80%,
    100% {
      transform: scale(3.2);
      opacity: 0;
    }
  }
</style>
