<script lang="ts" module>
  /** A light on the line: what it is, how many days from today, and where tapping it goes. */
  export interface TimelinePoint {
    id: string;
    name: string;
    days: number;
    href: string;
    /** The countdown beside its name, like "9d" or "4d late". */
    left: string;
    /** Lit: late in red, now in the accent. The first lit one pings. */
    tone: "late" | "now" | null;
  }
</script>

<script lang="ts">
  // The months ahead as a line, with each point a light on it. They glide
  // in to their day; the first one lit pings, and the block cursor is today.
  // Names go on the lowest row with room over the line; when none has room,
  // the light shows alone. Ones already past sit on today.
  import Cursor from "./Cursor.svelte";

  let { points, range, box }: { points: TimelinePoint[]; range: number; box: { width: number; height: number } } =
    $props();

  const plotW = $derived(Math.max(box.width - 36 - 10, 60));
  const plotH = $derived(Math.max(box.height - 60, 50));
  const axis = $derived(plotH - 22);
  /** Up to four rows of names over the line, spaced out on a tall card. */
  const ROW = 17;
  const rows = $derived(Math.max(1, Math.min(4, Math.floor((axis - 14) / ROW))));
  const step = $derived(Math.min(30, Math.max(ROW, (axis - 14) / 4)));
  const x = (days: number) => 6 + (Math.max(0, days) / range) * (plotW - 12);
  const pinged = $derived(points.find((p) => p.tone)?.id ?? null);
  /** About how wide a name and its countdown are on the line. */
  const widthOf = (p: TimelinePoint) => Math.min(p.name.length * 6.6, 150) + Math.max(34, p.left.length * 6.6 + 20);

  const placed = $derived.by(() => {
    const ends: number[] = Array(rows).fill(-Infinity);
    const most = Math.max(3, Math.floor(plotW / 120));
    // Lit ones get their names first.
    const order = [...points].sort((a, b) => Number(!a.tone) - Number(!b.tone));
    const rowOf = new Map<string, number>();
    for (const p of order) {
      if (rowOf.size >= most) break;
      const width = widthOf(p);
      const at = x(p.days);
      const start = at + width > plotW ? at - width + 4 : at - 4;
      const row = ends.findIndex((end) => start > end + 12);
      if (row >= 0) {
        ends[row] = start + width;
        rowOf.set(p.id, row);
      }
    }
    return points.map((p) => {
      const width = widthOf(p);
      return { ...p, at: x(p.days), row: rowOf.get(p.id) ?? -1, flip: x(p.days) + width > plotW };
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

<div class="plot" style:height="{plotH}px">
  <div class="axis" style:top="{axis}px"></div>
  {#each ticks as t (t.at)}
    <span class="tick" style:left="{t.at}px" style:top="{axis}px"></span>
    <span class="month mono" style:left="{t.at}px" style:top="{axis + 8}px">{t.name}</span>
  {/each}
  <span class="today" style:left="{x(0) - 3}px" style:top="{axis - 6}px" title="Today"><Cursor size="12px" /></span>

  {#each placed as p, i (p.id)}
    <span class="mark {p.tone ?? ''}" style:left="{p.at}px" style:--from="{plotW - p.at + 20}px" style:animation-delay="{150 + i * 90}ms">
      {#if p.row >= 0}
        <i class="leader" style:top="{topOf(p.row) + 12}px" style:height="{axis - topOf(p.row) - 12}px"></i>
      {/if}
      <i class="light" class:quiet={p.row < 0 && !p.tone} style:top="{axis - 3}px"></i>
      {#if p.id === pinged}<i class="ping" style:top="{axis - 3}px"></i>{/if}
    </span>
  {/each}
  <!-- The names go over every leader line, so lines pass behind them. -->
  {#each placed as p, i (p.id)}
    {#if p.row >= 0}
      <a
        class="mark {p.tone ?? ''}"
        href={p.href}
        style:left="{p.at}px"
        style:--from="{plotW - p.at + 20}px"
        style:animation-delay="{150 + i * 90}ms"
      >
        <span class="tag" class:flip={p.flip} style:top="{topOf(p.row)}px"
          ><span class="name one-line">{p.name}</span><span class="mono left">{p.left}</span></span
        >
      </a>
    {/if}
  {/each}
</div>

<style>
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

  .now .light {
    background: var(--accent);
  }

  .late .light {
    background: var(--danger);
  }

  .ping {
    outline: 2px solid var(--accent);
    opacity: 0;
    animation: ping 2.4s cubic-bezier(0, 0.6, 0.4, 1) 1.4s infinite;
  }

  .late .ping {
    outline-color: var(--danger);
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

  .now .tag,
  .late .tag {
    color: var(--text-strong);
  }

  .now .left {
    color: var(--accent);
  }

  .late .left {
    color: var(--danger);
  }

  .mark:hover .tag,
  .mark:focus-visible .tag {
    color: var(--text-strong);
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
