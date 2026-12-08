<script lang="ts">
  // The isometric house: rooms as dotted floor tiles, raised and orange when
  // selected or matched, with pins where furniture stands.
  import { depth, floorMatrix, points, project, viewBox, type Pin, type RoomShape } from "../plan";

  interface Props {
    rooms: RoomShape[];
    /** Rooms to raise and colour. */
    raised?: string[];
    pins?: (Pin & { on: boolean })[];
    /** Which room names to show; with `onpick` they become buttons. */
    labels?: "all" | "raised" | "none";
    onpick?: (roomId: string) => void;
  }

  let { rooms, raised = [], pins = [], labels = "none", onpick }: Props = $props();

  const LIFT = 20;
  const THICK = 6;
  const INSET = 4;
  const SIN = Math.sin((55 * Math.PI) / 180);
  const uid = Math.random().toString(36).slice(2, 8);

  const box = $derived(viewBox(rooms, LIFT + THICK));
  const ordered = $derived(
    [...rooms].sort(
      (a, b) => Number(raised.includes(a.id)) - Number(raised.includes(b.id)) || depth(a.rect) - depth(b.rect),
    ),
  );

  function tile(room: RoomShape) {
    const x = room.rect.x + INSET;
    const y = room.rect.y + INSET;
    const w = Math.max(room.rect.w - 2 * INSET, 1);
    const h = Math.max(room.rect.h - 2 * INSET, 1);
    return {
      x,
      y,
      w,
      h,
      shadow: points([
        [x, y, 0],
        [x + w, y, 0],
        [x + w, y + h, 0],
        [x, y + h, 0],
      ]),
      south: points([
        [x, y + h, 0],
        [x + w, y + h, 0],
        [x + w, y + h, -THICK],
        [x, y + h, -THICK],
      ]),
      west: points([
        [x, y, 0],
        [x, y + h, 0],
        [x, y + h, -THICK],
        [x, y, -THICK],
      ]),
    };
  }

  function percent(room: RoomShape) {
    const lifted = raised.includes(room.id) ? LIFT : 0;
    const [sx, sy] = project(room.rect.x + room.rect.w / 2, room.rect.y + room.rect.h / 2, lifted + 10);
    return { left: ((sx - box.x) / box.w) * 100, top: ((sy - box.y) / box.h) * 100 };
  }

  function pick(event: MouseEvent) {
    const id = (event.target as Element).closest("[data-room]")?.getAttribute("data-room");
    if (id && onpick) onpick(id);
  }
</script>

<div class="stage">
  <div class="house" style:aspect-ratio="{box.w} / {box.h}" style:--ratio={box.w / box.h}>
    <!-- Room names below are the keyboard-reachable controls; clicking a tile is a shortcut. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <svg
      viewBox="{box.x} {box.y} {box.w} {box.h}"
      aria-hidden="true"
      class:interactive={!!onpick}
      onclick={pick}
    >
      <defs>
        <pattern id="dots-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="4.5" cy="4.5" r="1.7" fill="#353535" />
        </pattern>
        <pattern id="dots-on-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="4.5" cy="4.5" r="1.7" fill="#ff7a1a" />
        </pattern>
      </defs>

      {#each ordered as room (room.id)}
        {@const t = tile(room)}
        {@const up = raised.includes(room.id)}
        <g class="room" class:up data-room={room.id}>
          <polygon class="shadow" points={t.shadow} />
          <g class="slab" style:transform="translateY({up ? -SIN * LIFT : 0}px)">
            <polygon class="south" points={t.south} />
            <polygon class="west" points={t.west} />
            <g transform={floorMatrix(0)}>
              <rect class="top" x={t.x} y={t.y} width={t.w} height={t.h} rx="2" />
              <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="2" fill="url(#{up ? 'dots-on' : 'dots'}-{uid})" />
            </g>
            {#each pins.filter((p) => p.roomId === room.id) as pin (pin.id)}
              {@const [px, py] = project(pin.x, pin.y, 1)}
              <circle class="halo" class:on={pin.on} cx={px} cy={py} r="11" />
              <circle class="pin" class:on={pin.on} cx={px} cy={py} r="5.5" />
            {/each}
          </g>
        </g>
      {/each}
    </svg>

    {#if labels !== "none"}
      {#each labels === "all" ? rooms : rooms.filter((r) => raised.includes(r.id)) as room (room.id)}
        {@const at = percent(room)}
        {@const up = raised.includes(room.id)}
        {#if onpick}
          <button
            class="name"
            class:up
            style:left="{at.left}%"
            style:top="{at.top}%"
            aria-pressed={up}
            onclick={() => onpick(room.id)}>{room.name}</button
          >
        {:else}
          <span class="name" class:up style:left="{at.left}%" style:top="{at.top}%">{room.name}</span>
        {/if}
      {/each}
    {/if}
  </div>
</div>

<style>
  .stage {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    container-type: size;
  }

  .house {
    position: relative;
    width: min(100cqw, calc(100cqh * var(--ratio)));
  }

  svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }

  svg.interactive .room {
    cursor: pointer;
  }

  .top {
    fill: #222222;
    transition: fill 0.2s ease;
  }

  svg.interactive .room:not(.up):hover .top {
    fill: #292929;
  }

  .south {
    fill: #1b1b1b;
  }

  .west {
    fill: #171717;
  }

  .up .top {
    fill: var(--accent-floor);
  }

  .up .south {
    fill: #45280f;
  }

  .up .west {
    fill: #36200c;
  }

  .shadow {
    fill: transparent;
    transition: fill 0.3s ease;
  }

  .up .shadow {
    fill: rgba(0, 0, 0, 0.55);
  }

  .slab {
    transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .pin {
    fill: #575757;
  }

  .halo {
    fill: rgba(87, 87, 87, 0.15);
  }

  .pin.on {
    fill: #ffffff;
  }

  .halo.on {
    fill: rgba(255, 255, 255, 0.16);
  }

  .name {
    position: absolute;
    transform: translate(-50%, -50%);
    height: 24px;
    display: flex;
    align-items: center;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-s);
    background: rgba(26, 26, 26, 0.92);
    color: var(--text-2);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    transition:
      top 0.3s cubic-bezier(0.2, 0.8, 0.2, 1),
      background 0.2s ease;
  }

  button.name:hover {
    background: var(--surface-4);
  }

  .name.up,
  button.name.up:hover {
    background: var(--accent);
    color: var(--accent-ink);
  }
</style>
