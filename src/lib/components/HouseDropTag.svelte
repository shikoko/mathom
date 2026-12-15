<!-- Model files dragged over the 3D house: what they'd land on (a piece, a
     spot on a set's floor, a room, a new room, or the scan panel), told by a
     tag beside the pointer, and handed on when they're dropped. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../api";
  import type { HouseStage, Level3D } from "../house3d/stage";
  import { isModelFile } from "../models/files";
  import type { ModelTarget } from "../models/models.svelte";

  type Target = ModelTarget | { kind: "panel" };

  interface Props {
    stage: HouseStage | null;
    canvas: HTMLCanvasElement | undefined;
    /** The level in view, and the room open as a set. */
    level: Level3D | undefined;
    current: string;
    focus: string | null;
    /** Files are being dragged over the house, and what they'd land on. */
    dragging?: boolean;
    target?: Target | null;
    ondropmodel?: (paths: string[], target: Target | null) => void;
    ondragpanel?: (over: boolean) => void;
  }

  let { stage, canvas, level, current, focus, dragging = $bindable(false), target = $bindable(null), ondropmodel, ondragpanel }: Props = $props();

  let dropAt = $state<{ x: number; y: number } | null>(null);

  function targetAt(p: { x: number; y: number }): Target | null {
    if (!stage || !canvas) return null;
    if (document.elementFromPoint(p.x, p.y)?.closest("[data-model-drop]")) return { kind: "panel" };
    const r = canvas.getBoundingClientRect();
    const [x, y] = [p.x - r.left, p.y - r.top];
    if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
    const piece = focus ? stage.pickPiece(x, y) : null;
    if (piece) return { kind: "piece", id: piece };
    const floor = stage.floorAt(x, y);
    // Off the rooms, from afar: a new room.
    if (!floor) return focus ? null : { kind: "new-room", level: current };
    return focus ? { kind: "floor", room: floor.room, at: floor.at } : { kind: "room", room: floor.room };
  }

  function dragTo(p: { x: number; y: number }) {
    target = targetAt(p);
    const r = canvas?.getBoundingClientRect();
    dropAt = r ? { x: p.x - r.left, y: p.y - r.top } : null;
    ondragpanel?.(target?.kind === "panel");
  }

  onMount(() =>
    api.onFileDrop({
      over: (paths, p) => {
        // In the app the files are known as they come; in a browser only once dropped.
        if (paths.length && !paths.some(isModelFile)) return;
        dragging = true;
        dragTo(p);
      },
      move: (p) => dragging && dragTo(p),
      leave: () => {
        dragging = false;
        target = null;
        ondragpanel?.(false);
      },
      drop: (paths, p) => {
        if (!dragging) return;
        dragging = false;
        ondragpanel?.(false);
        const files = paths.filter(isModelFile);
        const on = targetAt(p);
        target = null;
        if (files.length) ondropmodel?.(files, on);
      },
    }),
  );

  const nameOf = (id: string) => level?.pins.find((p) => p.id === id)?.name ?? "";
  const roomName = (id: string) => level?.rooms.find((r) => r.id === id)?.name ?? "";
  const label = $derived(
    !target
      ? "Drop it on a room"
      : target.kind === "piece"
        ? `Scan of ${nameOf(target.id)}`
        : target.kind === "floor"
          ? "A new piece here"
          : target.kind === "room"
            ? `Into ${roomName(target.room)}`
            : target.kind === "new-room"
              ? "A new room"
              : "",
  );
</script>

{#if dragging && dropAt && target?.kind !== "panel"}
  <span class="drop-tag mono" class:none={!target} style:left="{dropAt.x}px" style:top="{dropAt.y}px">{label}</span>
{/if}

<style>
  .drop-tag {
    position: absolute;
    z-index: 2;
    padding: 3px 8px;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    white-space: nowrap;
    pointer-events: none;
    transform: translate(14px, 14px);
  }

  .drop-tag.none {
    background: var(--surface-3);
    color: var(--muted);
  }
</style>
