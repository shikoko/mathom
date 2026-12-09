<script lang="ts">
  // The widgets you can put on Home, each shown as it will look at the size
  // it's added at. Click one to put it in the first free spot on the board,
  // or drag it out of the gallery to where you want it. When there's no free
  // spot, Home makes room for it.
  import type { Snippet } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { board } from "../board.svelte";
  import { GROUPS, KINDS, WIDGETS, type WidgetKind } from "../widgets";
  import Icon from "./Icon.svelte";

  let {
    onclose,
    ondrag,
    onfull,
    preview,
  }: {
    onclose: () => void;
    /** A widget is being dragged out; Home takes it from here. */
    ondrag: (kind: WidgetKind, event: PointerEvent) => void;
    /** There's no free spot for it: Home makes room. */
    onfull: (kind: WidgetKind) => void;
    /** Draws a widget's content at a size, the same way the board does. */
    preview: Snippet<[WidgetKind, { width: number; height: number }]>;
  } = $props();

  /** A preview's cells: smaller than the board's, so every widget fits its card. */
  const CELL = { w: 76, h: 60, gap: 10 };
  const sizeOf = (kind: WidgetKind) => {
    const { w, h } = WIDGETS[kind].size;
    return { width: w * CELL.w + (w - 1) * CELL.gap, height: h * CELL.h + (h - 1) * CELL.gap };
  };

  const kinds = KINDS.filter((k) => k !== "house");
  /** Each section starts with its wide widgets, so a row doesn't end in a hole. */
  const wide = (kind: WidgetKind) => WIDGETS[kind].size.w >= 4;
  const sections = GROUPS.map((group) => ({
    group,
    kinds: kinds.filter((k) => WIDGETS[k].group === group).sort((a, b) => Number(wide(b)) - Number(wide(a))),
  })).filter((s) => s.kinds.length);

  /** How far the pointer moves before a press becomes a drag. */
  const DRAG = 6;
  let press: { kind: WidgetKind; x: number; y: number } | null = null;

  function pull(event: PointerEvent) {
    if (!press || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG) return;
    const { kind } = press;
    press = null;
    ondrag(kind, event);
  }

  function add(kind: WidgetKind) {
    if (board.add(kind)) onclose();
    else onfull(kind);
  }
</script>

<div class="scrim" transition:fade={{ duration: 160 }} onclick={onclose} aria-hidden="true"></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="gallery-title" transition:fly={{ y: 24, duration: 220 }}>
  <header>
    <div>
      <h1 id="gallery-title">Add a widget</h1>
      <p>
        Drag one to where you want it on Home, or click it to put it in the first free spot. When Home is full, the others
        make room.
      </p>
    </div>
    <button class="btn icon" title="Close" aria-label="Close" onclick={onclose}><Icon name="close" /></button>
  </header>

  {#each sections as section (section.group)}
    <h2 class="label group">{section.group}</h2>
    <div class="grid">
      {#each section.kinds as kind (kind)}
        {@const spec = WIDGETS[kind]}
        {@const size = sizeOf(kind)}
        {@const on = board.has(kind)}
        <button
          class="choice"
          class:wide={wide(kind)}
          disabled={on}
          onclick={() => add(kind)}
          onpointerdown={(e) => (press = e.button === 0 ? { kind, x: e.clientX, y: e.clientY } : null)}
          onpointermove={pull}
        >
          <div class="stage">
            <div class="preview card" style:width="{size.width}px" style:height="{size.height}px" inert>
              {@render preview(kind, size)}
            </div>
          </div>
          <div class="about">
            <div class="name">{spec.name}<span class="mono size">{spec.size.w} × {spec.size.h}</span></div>
            <p>{spec.about}</p>
          </div>
          <span class="action" class:on>{#if on}On Home{:else}<Icon name="plus" size={14} />Add{/if}</span>
        </button>
      {/each}
    </div>
  {/each}
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: color-mix(in srgb, var(--bg) 70%, transparent);
    backdrop-filter: blur(6px);
  }

  .sheet {
    position: fixed;
    z-index: 41;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    width: min(1080px, calc(100vw - 64px));
    max-height: calc(100vh - 96px);
    overflow-y: auto;
    padding: 28px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    box-shadow: 0 24px 64px color-mix(in srgb, var(--shadow) 55%, transparent);
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 24px;
    margin-bottom: 24px;
  }

  h1 {
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  header p {
    margin-top: 4px;
    font-size: 13px;
    color: var(--muted);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    grid-auto-flow: dense;
    gap: 12px;
  }

  .group {
    margin: 24px 0 10px;
    font-weight: 400;
  }

  header + .group {
    margin-top: 0;
  }

  /* Wide widgets take two columns, so they show at the size they're added at. */
  .choice.wide {
    grid-column: span 2;
  }

  .choice {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
    border: 0;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    color: inherit;
    font: inherit;
    text-align: left;
  }

  .choice:hover:not(:disabled) {
    background: var(--surface-3);
  }

  .choice:not(:disabled) {
    cursor: grab;
    touch-action: none;
  }

  .choice:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .choice:disabled {
    cursor: default;
  }

  .choice:disabled .stage {
    opacity: 0.45;
  }

  /* Previews sit on the page's own colour, like widgets on Home. */
  .stage {
    display: grid;
    place-items: center;
    height: 220px;
    border-radius: var(--radius);
    background: var(--bg);
  }

  .preview {
    overflow: hidden;
    container-type: size;
    pointer-events: none;
  }

  .name {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    font-size: 14px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .size {
    font-size: 11px;
    font-weight: 400;
    color: var(--faint);
  }

  .about p {
    margin-top: 4px;
    font-size: 12px;
    color: var(--muted);
  }

  .action {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: var(--radius);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 500;
  }

  .action.on {
    background: var(--surface-3);
    color: var(--faint);
  }
</style>
