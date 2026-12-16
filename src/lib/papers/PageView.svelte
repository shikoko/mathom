<script lang="ts">
  // One page of a paper as it is: a PDF's page drawn by pdf.js, or the photo
  // of a page, fitted to the width it's given. Words looked for are lit
  // where they sit on a PDF's page.
  import { api } from "../api";
  import { words } from "../search-words";
  import { isPdf, type PageRef } from "./model";
  import { openPdf, drawPage, type Box } from "./pdf";

  let {
    at,
    width,
    find = "",
    onlit,
  }: {
    at: PageRef;
    width: number;
    find?: string;
    /** Called once a page is drawn with words lit: how far down the first one is, in pixels. */
    onlit?: (top: number) => void;
  } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let boxes = $state<Box[]>([]);
  let status = $state<"drawing" | "drawn" | "failed">("drawing");

  const url = $derived(api.fileUrl(at.file.path));
  const terms = $derived(words(find));
  const pdf = $derived(isPdf(at.file));

  /** Draws come one at a time on the canvas; a newer one makes the older one's result stale. */
  let drawing: Promise<unknown> = Promise.resolve();
  let asked = 0;

  $effect(() => {
    if (!pdf || !canvas || width <= 0) return;
    const target = canvas;
    const ask = ++asked;
    const [u, n, w, t] = [url, at.page, width, terms];
    drawing = drawing.then(async () => {
      if (ask !== asked) return;
      try {
        const doc = await openPdf(u);
        const page = await doc.getPage(Math.min(n, doc.numPages));
        const drawn = await drawPage(page, target, w, t);
        if (ask !== asked) return;
        boxes = drawn.boxes;
        status = "drawn";
        if (boxes.length) onlit?.(Math.min(...boxes.map((b) => b.y)));
      } catch {
        if (ask !== asked) return;
        status = "failed";
      }
    });
  });
</script>

<div class="page" class:drawing={status === "drawing"} style:width="{width}px" style:min-height={pdf && status !== "drawn" ? `${width * 1.414}px` : null}>
  {#if !pdf}
    <img src={url} alt="" draggable="false" onerror={() => (status = "failed")} />
  {:else}
    <canvas bind:this={canvas} aria-hidden="true" class:hidden={status === "failed"}></canvas>
    {#if status === "drawn"}
      {#each boxes as box, i (i)}
        <mark style:left="{box.x}px" style:top="{box.y}px" style:width="{box.w}px" style:height="{box.h}px"></mark>
      {/each}
    {/if}
  {/if}
  {#if status === "failed"}
    <p class="failed">This page can't be shown here. Open the file to see it.</p>
  {/if}
</div>

<style>
  .page {
    position: relative;
    overflow: hidden;
    border-radius: var(--radius-s);
    background: var(--surface-3);
  }

  .page.drawing {
    animation: wait 1.2s ease-in-out infinite alternate;
  }

  @keyframes wait {
    to {
      background: var(--surface-4);
    }
  }

  canvas,
  img {
    display: block;
    width: 100%;
  }

  canvas.hidden {
    display: none;
  }

  img {
    height: auto;
  }

  mark {
    position: absolute;
    border-radius: 2px;
    background: color-mix(in srgb, var(--notice) 40%, transparent);
    mix-blend-mode: multiply;
    pointer-events: none;
    animation: lit 600ms ease-out;
  }

  @keyframes lit {
    from {
      opacity: 0;
      transform: scale(1.4);
    }
  }

  .failed {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 24px;
    text-align: center;
    font-size: 13px;
    color: var(--muted);
  }
</style>
