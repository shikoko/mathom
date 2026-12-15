<!-- An item's 3D scan on its page: turning slowly on a disc of floor, and
     turned by hand with a drag. A file just read waits to be stood up and
     kept; a kept one can be replaced or taken away. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "../components/Icon.svelte";
  import { api } from "../api";
  import { metres, parts } from "./files";
  import type { ItemScan } from "./itemModel.svelte";
  import type { SplatLook, Turntable } from "./turntable";

  let { scan, name }: { scan: ItemScan; name: string } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let host = $state<HTMLDivElement>();
  let viewW = $state(0);
  let viewH = $state(0);
  let table = $state.raw<Turntable | null>(null);

  onMount(() => {
    let gone = false;
    let made: Turntable | null = null;
    import("./turntable").then(({ Turntable }) => {
      if (gone || !canvas || !host) return;
      made = new Turntable(canvas, host, matchMedia("(prefers-reduced-motion: reduce)").matches);
      table = made;
    }, () => {});
    return () => {
      gone = true;
      made?.dispose();
    };
  });

  // A drag turns it.
  let turn = 0;
  let from: number | null = null;

  const facts = $derived(scan.incoming?.light.facts ?? scan.kept ?? null);
  const showing = $derived(scan.incoming?.light.light ?? (scan.kept ? api.fileUrl(scan.kept.light) : null));
  $effect(() => table?.resize(viewW, viewH));
  $effect(() => {
    const [t, light] = [table, showing];
    untrack(() => {
      const f = facts;
      const look: SplatLook | null = f?.kind === "splat" ? { size: [f.width, f.depth, f.height] } : null;
      turn = 0;
      void t?.show(light, 0, look);
    });
  });

  function down(e: PointerEvent) {
    from = e.clientX;
    canvas?.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (from == null) return;
    turn -= (e.clientX - from) * 0.012;
    from = e.clientX;
    table?.setTurn(turn);
  }
</script>

<div class="scan" bind:this={host} bind:clientWidth={viewW} bind:clientHeight={viewH}>
  <canvas
    bind:this={canvas}
    class:shown={!!showing && scan.step !== "reading"}
    aria-label="3D scan of {name}. Drag to turn it."
    onpointerdown={down}
    onpointermove={move}
    onpointerup={() => (from = null)}
    onpointercancel={() => (from = null)}
  ></canvas>

  {#if scan.step === "reading"}
    <p class="status mono">Reading the scan<span class="dots" aria-hidden="true"></span></p>
  {:else if !showing}
    <div class="empty">
      <Icon name="scan" size={28} stroke={1.4} />
      <p>Scan {name} with a phone app such as Polycam, 3D Scanner App or Scaniverse, and export it as GLB, glTF, OBJ or USDZ, or as a splat (SPZ or PLY).</p>
      <button class="btn" onclick={() => scan.choose()}>Choose a file…</button>
    </div>
  {/if}

  {#if scan.error}
    <p class="error" role="alert">{scan.error}</p>
  {/if}

  {#if facts && scan.step !== "reading"}
    <p class="facts mono">
      {metres(facts.width)} × {metres(facts.depth)}, {metres(facts.height)} tall · {parts(facts.lightTriangles, facts.kind ?? "mesh")}
    </p>
  {/if}

  <div class="actions">
    {#if scan.incoming}
      <button class="btn" disabled={scan.step !== "idle"} onclick={() => scan.standUp()} title="Lying on its side? Stand it up another way"
        ><Icon name="upright" size={15} />Stand up</button
      >
      <button class="btn" onclick={() => scan.cancel()}>Cancel</button>
      <button class="btn primary" disabled={scan.step !== "idle"} onclick={() => scan.keep()}>Keep it</button>
    {:else if scan.kept && scan.step === "idle"}
      <button class="btn" onclick={() => scan.choose()}>Replace…</button>
      <button class="btn danger" onclick={() => scan.remove()}><Icon name="trash" size={15} />Remove</button>
    {/if}
  </div>
</div>

<style>
  .scan {
    position: absolute;
    inset: 0;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: grab;
    touch-action: none;
    transition: opacity 0.3s ease;
  }

  canvas.shown {
    opacity: 1;
  }

  canvas:active {
    cursor: grabbing;
  }

  .status,
  .empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin: 0;
    padding: 48px 56px;
    color: var(--muted);
    text-align: center;
  }

  .status {
    font-size: 12px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .empty p {
    max-width: 420px;
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
  }

  .dots::after {
    content: "…";
  }

  .error {
    position: absolute;
    left: 34px;
    right: 34px;
    top: 52px;
    margin: 0;
    color: var(--danger);
    font-size: 13px;
  }

  .facts {
    position: absolute;
    left: 34px;
    bottom: 26px;
    margin: 0;
    color: var(--faint);
    font-size: 11px;
  }

  .actions {
    position: absolute;
    right: 32px;
    bottom: 18px;
    display: flex;
    gap: 6px;
  }
</style>
