<script lang="ts" module>
  import type { Rect } from "../api";

  export interface MiniRoom {
    rect: Rect;
    dashed?: boolean;
    lit?: boolean;
  }
</script>

<script lang="ts">
  // A small drawing of a plan from the house's angle, for explaining things:
  // dotted floor tiles, a dashed outline for a room still to draw, rooms lit
  // in the accent and pins where furniture stands.
  import { facingWalls, points, projector } from "../plan";
  import { rectCorners } from "../shape";

  let {
    rooms,
    pins = [],
    pad = 20,
  }: {
    rooms: MiniRoom[];
    pins?: { x: number; y: number; lit?: boolean }[];
    /** Room around the drawing, in plan units. */
    pad?: number;
  } = $props();

  const THICK = 8;
  const INSET = 5;
  const view = projector(0);
  const uid = Math.random().toString(36).slice(2, 8);

  const viewBox = $derived.by(() => {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const { rect } of rooms) {
      for (const [x, y] of [
        [rect.x, rect.y],
        [rect.x + rect.w, rect.y],
        [rect.x, rect.y + rect.h],
        [rect.x + rect.w, rect.y + rect.h],
      ]) {
        for (const z of [-THICK, 0]) {
          const [sx, sy] = view.project(x, y, z);
          left = Math.min(left, sx);
          right = Math.max(right, sx);
          top = Math.min(top, sy);
          bottom = Math.max(bottom, sy);
        }
      }
    }
    return `${left - pad} ${top - pad} ${right - left + pad * 2} ${bottom - top + pad * 2}`;
  });

  /** Back to front, so nearer rooms are drawn over further ones. */
  const slabs = $derived(
    [...rooms]
      .sort((a, b) => view.depth(a.rect) - view.depth(b.rect))
      .map((room) => {
        const x = room.rect.x + INSET;
        const y = room.rect.y + INSET;
        const w = room.rect.w - INSET * 2;
        const h = room.rect.h - INSET * 2;
        const corners = rectCorners({ x, y, w, h });
        return {
          room,
          floor: { x, y, width: w, height: h },
          top: points([[x, y, 0], [x + w, y, 0], [x + w, y + h, 0], [x, y + h, 0]], view),
          sides: facingWalls(corners, view).map(({ wall, shaded }) => {
            const a = corners[wall];
            const b = corners[(wall + 1) % corners.length];
            return { shaded, points: points([[a.x, a.y, 0], [b.x, b.y, 0], [b.x, b.y, -THICK], [a.x, a.y, -THICK]], view) };
          }),
        };
      }),
  );
</script>

<svg {viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
  <defs>
    <pattern id="mini-dots-{uid}" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="7" cy="7" r="2.6" />
    </pattern>
    <pattern id="mini-dots-lit-{uid}" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle class="lit" cx="7" cy="7" r="2.6" />
    </pattern>
  </defs>
  {#each slabs as { room, floor, top, sides }, n (n)}
    {#if room.dashed}
      <polygon class="dashed" class:lit={room.lit} points={top} />
    {:else}
      {#each sides as side, i (i)}
        <polygon class="side" class:shaded={side.shaded} class:lit={room.lit} points={side.points} />
      {/each}
      <polygon class="top" class:lit={room.lit} points={top} />
      <rect {...floor} transform={view.matrix(0)} fill="url(#mini-dots{room.lit ? '-lit' : ''}-{uid})" />
    {/if}
  {/each}
  {#each pins as pin, n (n)}
    {@const [cx, cy] = view.project(pin.x, pin.y, 0)}
    <circle class="pin" class:lit={pin.lit} {cx} {cy} r="7" />
  {/each}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .top {
    fill: var(--tile);
  }

  .top.lit {
    fill: var(--accent-floor);
  }

  .side {
    fill: var(--tile-wall);
  }

  .side.shaded {
    fill: var(--tile-wall-dark);
  }

  .side.lit {
    fill: var(--accent-wall);
  }

  .side.shaded.lit {
    fill: var(--accent-wall-dark);
  }

  pattern circle {
    fill: var(--tile-dot);
  }

  pattern circle.lit {
    fill: color-mix(in oklab, var(--accent) 55%, var(--accent-floor));
  }

  .dashed {
    fill: none;
    stroke: var(--faint);
    stroke-width: 2.5;
    stroke-dasharray: 7 7;
  }

  .dashed.lit {
    stroke: var(--accent);
  }

  .pin {
    fill: var(--pin);
  }

  .pin.lit {
    fill: var(--accent);
  }
</style>
