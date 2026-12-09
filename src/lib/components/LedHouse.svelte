<script lang="ts">
  // A house drawn on an LED panel: the same square cells as the wordmark,
  // lit where the drawing is and unlit everywhere else. It switches on in a
  // sweep from the back corner, then lights one room at a time and tags
  // where something is kept in it, the way finding things works. It's a
  // picture of a home, not the user's own.
  import { onMount } from "svelte";
  import type { Rect } from "../api";
  import { facingWalls, projector } from "../plan";
  import { rectCorners } from "../shape";

  interface Room {
    name: string;
    rect: Rect;
  }

  const r = (name: string, x: number, y: number, w: number, h: number): Room => ({ name, rect: { x, y, w, h } });
  const ROOMS = [
    r("Living room", 0, 0, 280, 220),
    r("Kitchen", 280, 0, 180, 140),
    r("Bathroom", 460, 0, 160, 140),
    r("Hallway", 280, 140, 180, 80),
    r("Office", 460, 140, 160, 260),
    r("Bedroom", 0, 220, 280, 180),
    r("Garage", 280, 220, 180, 180),
  ];
  /** What's found where, one room at a time. */
  const SCENES = [
    { room: "Kitchen", thing: "Espresso machine", at: { x: 330, y: 50 } },
    { room: "Office", thing: "Passport", at: { x: 560, y: 210 } },
    { room: "Bedroom", thing: "Winter jacket", at: { x: 230, y: 340 } },
    { room: "Garage", thing: "Cordless drill", at: { x: 320, y: 260 } },
    { room: "Living room", thing: "Projector", at: { x: 150, y: 60 } },
  ];

  /** Cell pitch in pixels: a cell and the gap after it. */
  const PITCH = 7;
  const LIFT = 34;
  const THICK = 10;
  const INSET = 5;
  /** Seconds for the switch-on sweep, then for each room. */
  const BOOT = 1.5;
  const SCENE = 2.8;

  let width = $state(0);
  let height = $state(0);
  let canvas = $state<HTMLCanvasElement>();
  let tag = $state<{ left: number; top: number; room: string; thing: string; shown: number } | null>(null);

  const view = projector(0);
  const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));

  function colours() {
    const css = getComputedStyle(document.documentElement);
    const get = (name: string) => css.getPropertyValue(name).trim();
    return { off: get("--logo-off"), on: get("--text-strong"), dim: get("--text-2"), accent: get("--accent") };
  }

  onMount(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const lo = document.createElement("canvas");
    const pen = lo.getContext("2d", { willReadFrequently: true })!;
    let c = colours();
    // A new theme repaints the panel in its colours.
    const watch = new MutationObserver(() => (c = colours()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const start = performance.now();
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Every frame while it moves; standing still, now and then in case the
    // window was resized.
    function next() {
      if (still.matches) timer = setTimeout(() => (frame = requestAnimationFrame(draw)), 400);
      else frame = requestAnimationFrame(draw);
    }

    function draw(now: number) {
      next();
      if (!canvas || width === 0 || height === 0) return;
      // Without motion it rests on the first room, lit.
      const t = still.matches ? BOOT + SCENE * 0.45 : (now - start) / 1000;
      const cols = Math.floor(width / PITCH);
      const rows = Math.floor(height / PITCH);
      const dpr = devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      if (lo.width !== cols || lo.height !== rows) {
        lo.width = cols;
        lo.height = rows;
      }

      // Which room is lit, and how far it has risen.
      const into = Math.max(t - BOOT, 0);
      const local = into % SCENE;
      const scene = t >= BOOT ? SCENES[Math.floor(into / SCENE) % SCENES.length] : null;
      const up = scene ? ease(local / 0.45) * (1 - ease((local - (SCENE - 0.4)) / 0.4)) : 0;
      const lift = (room: Room) => (scene?.room === room.name ? up * LIFT : 0);

      // The house fitted into the panel, in cells.
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const { rect } of ROOMS) {
        for (const [x, y] of [
          [rect.x, rect.y],
          [rect.x + rect.w, rect.y],
          [rect.x, rect.y + rect.h],
          [rect.x + rect.w, rect.y + rect.h],
        ]) {
          for (const z of [-THICK, LIFT + 14]) {
            const [sx, sy] = view.project(x, y, z);
            minX = Math.min(minX, sx);
            maxX = Math.max(maxX, sx);
            minY = Math.min(minY, sy);
            maxY = Math.max(maxY, sy);
          }
        }
      }
      const pad = 4;
      const scale = Math.min((cols - pad * 2) / (maxX - minX), (rows - pad * 2) / (maxY - minY));
      const ox = (cols - (maxX - minX) * scale) / 2;
      const oy = (rows - (maxY - minY) * scale) / 2;
      const at = (x: number, y: number, z: number): [number, number] => {
        const [sx, sy] = view.project(x, y, z);
        return [(sx - minX) * scale + ox, (sy - minY) * scale + oy];
      };
      const shape = (corners: [number, number][]) => {
        pen.beginPath();
        corners.forEach(([x, y], n) => (n ? pen.lineTo(x, y) : pen.moveTo(x, y)));
        pen.closePath();
      };

      // The drawing, small: one pixel for each cell.
      pen.clearRect(0, 0, cols, rows);
      const ordered = [...ROOMS].sort(
        (a, b) => Number(lift(a) > 0) - Number(lift(b) > 0) || view.depth(a.rect) - view.depth(b.rect),
      );
      for (const room of ordered) {
        const z = lift(room);
        const lit = z > 0;
        const x = room.rect.x + INSET;
        const y = room.rect.y + INSET;
        const w = room.rect.w - INSET * 2;
        const h = room.rect.h - INSET * 2;
        const corners = rectCorners({ x, y, w, h });
        for (const { wall, shaded } of facingWalls(corners, view)) {
          const a = corners[wall];
          const b = corners[(wall + 1) % corners.length];
          shape([at(a.x, a.y, z), at(b.x, b.y, z), at(b.x, b.y, z - THICK), at(a.x, a.y, z - THICK)]);
          pen.fillStyle = lit ? c.accent : c.dim;
          pen.globalAlpha = lit ? (shaded ? 0.45 : 0.7) : shaded ? 0.14 : 0.22;
          pen.fill();
        }
        shape([at(x, y, z), at(x + w, y, z), at(x + w, y + h, z), at(x, y + h, z)]);
        // A room in front hides what's behind it.
        pen.globalAlpha = 1;
        pen.globalCompositeOperation = "destination-out";
        pen.fill();
        pen.globalCompositeOperation = "source-over";
        pen.fillStyle = lit ? c.accent : c.dim;
        pen.globalAlpha = lit ? 0.6 : 0.3;
        pen.fill();
        pen.globalAlpha = lit ? 1 : 0.75;
        pen.strokeStyle = lit ? c.accent : c.on;
        pen.lineWidth = 1;
        pen.stroke();
      }
      pen.globalAlpha = 1;

      // Rings going out from where the thing is kept.
      if (scene && up > 0.5) {
        const room = ROOMS.find((r) => r.name === scene.room)!;
        const [px, py] = at(scene.at.x, scene.at.y, lift(room));
        const p = (local - 0.45) / 1.1;
        for (const k of [0, 0.5]) {
          if (p < k) continue;
          const q = (p - k) % 1;
          pen.beginPath();
          pen.ellipse(px, py, 1 + q * 7, (1 + q * 7) * 0.58, 0, 0, Math.PI * 2);
          pen.strokeStyle = c.on;
          pen.globalAlpha = (1 - q) * 0.9;
          pen.stroke();
        }
        pen.globalAlpha = 1;
        pen.fillStyle = c.on;
        pen.fillRect(Math.round(px) - 1, Math.round(py) - 1, 2, 2);

        // The tag sits off the room's far corner, clear of the rings.
        const z = lift(room);
        const { x, y, w, h } = room.rect;
        const corners = [at(x, y, z), at(x + w, y, z), at(x, y + h, z), at(x + w, y + h, z)];
        const shown = still.matches ? 1 : ease((local - 0.5) / 0.3) * (1 - ease((local - (SCENE - 0.45)) / 0.3));
        tag = {
          left: (Math.max(...corners.map(([cx]) => cx)) + 1) * PITCH,
          top: (Math.min(...corners.map(([, cy]) => cy)) + 1) * PITCH,
          room: scene.room,
          thing: scene.thing,
          shown,
        };
      } else {
        tag = null;
      }

      // Each pixel becomes a cell: lit in three steps of brightness, faint
      // areas every other cell like a half-tone, unlit where there's nothing.
      const data = pen.getImageData(0, 0, cols, rows).data;
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const size = PITCH - 2;
      const sweep = still.matches ? 2 : (t / BOOT) * 1.15 - 0.1;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const i = (row * cols + col) * 4;
          const a = data[i + 3] / 255;
          const reach = (col / cols) * 0.55 + (row / rows) * 0.45;
          let fill: string | null = null;
          let alpha = 1;
          if (reach < sweep && a > 0.12 && !(a <= 0.4 && (row + col) % 2 === 1)) {
            fill = `rgb(${data[i]} ${data[i + 1]} ${data[i + 2]})`;
            alpha = a > 0.7 ? 1 : a > 0.4 ? 0.7 : 0.32;
          }
          // The edge of the sweep, as it passes.
          if (!still.matches && sweep < 1.2 && Math.abs(reach - sweep) < 0.008) {
            fill = c.accent;
            alpha = a > 0.12 ? 0.9 : 0.35;
          }
          ctx.globalAlpha = 1;
          ctx.fillStyle = c.off;
          ctx.fillRect(col * PITCH, row * PITCH, size, size);
          if (fill) {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = fill;
            ctx.fillRect(col * PITCH, row * PITCH, size, size);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      watch.disconnect();
    };
  });
</script>

<div class="panel" bind:clientWidth={width} bind:clientHeight={height} role="img" aria-label="A house, its rooms lighting up one at a time">
  <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
  {#if tag}
    <div class="tag" style:left="{tag.left}px" style:top="{tag.top}px" style:opacity={tag.shown} aria-hidden="true">
      <span class="label">{tag.room}</span>
      <span class="thing">{tag.thing}</span>
    </div>
  {/if}
</div>

<style>
  .panel {
    position: relative;
    width: 100%;
    height: 100%;
  }

  canvas {
    display: block;
    /* The unlit cells fade out towards the edges, so the panel has no frame. */
    mask-image: radial-gradient(ellipse 50% 50% at 50% 50%, #000 62%, transparent 100%);
  }

  .tag {
    position: absolute;
    transform: translateY(-60%);
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 10px;
    border-radius: var(--radius);
    background: var(--surface-3);
    white-space: nowrap;
    pointer-events: none;
  }

  .tag .label {
    font-size: 10px;
    line-height: 12px;
  }

  .thing {
    font-size: 13px;
    color: var(--text-strong);
  }
</style>
