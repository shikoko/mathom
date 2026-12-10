<!-- The panel a 3D scan comes in through, over the side of the house: drop
     or choose the file, see it turn as it was scanned, then put it in. For a
     piece that has a scan, it shows that one, to turn, replace or remove. -->
<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "../components/Icon.svelte";
  import { api, type Point } from "../api";
  import { bytes, metres, triangles } from "./files";
  import { scans } from "./scans.svelte";
  import type { Turntable } from "./turntable";

  interface Props {
    /** What the panel is about: the piece's name, or the room's for a new one. */
    pieceName: string | null;
    roomName: string;
    /** For a scan dropped on a room: its pieces, to say which one it is. */
    pieces: { id: string; name: string }[];
    /** A scan file is being dragged over the panel. */
    dropping: boolean;
    spotOf: (room: string) => Point;
    zoneAt: (room: string, at: Point) => string | null;
    /** How wide the panel is, so the house can keep clear of it. */
    width?: number;
  }

  let { pieceName, roomName, pieces, dropping, spotOf, zoneAt, width = $bindable(0) }: Props = $props();

  const panel = $derived(scans.panel);
  const kept = $derived(scans.piece ? scans.models[scans.piece] : undefined);
  const incoming = $derived(panel?.incoming ?? null);
  const isNew = $derived(!!panel && !scans.piece && panel.target.kind !== "piece");
  const facts = $derived(incoming?.facts ?? kept ?? null);
  const fileName = $derived(incoming?.staged.fileName ?? kept?.fileName ?? "");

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

  $effect(() => table?.resize(viewW, viewH));
  // What turns: the scan just read, or the one the piece has.
  const showing = $derived(incoming?.glb ?? (kept && panel?.step === "empty" ? api.fileUrl(kept.light) : null));
  $effect(() => void table?.show(showing));
  $effect(() => table?.setTurn(panel?.turn ?? 0));

  const title = $derived(isNew ? "A new piece" : (pieceName ?? "Scan"));

  function size(f: { width: number; depth: number; height: number }) {
    return `${metres(f.width)} × ${metres(f.depth)}, ${metres(f.height)} tall`;
  }
</script>

{#if panel && panel.step !== "kept"}
  <aside class="scan-panel" class:dropping data-scan-drop aria-label="3D scan of {title}" bind:offsetWidth={width}>
    <header>
      <span class="label">3D scan · {roomName}</span>
      <button class="close" title="Close" aria-label="Close" onclick={() => scans.close()}><Icon name="close" size={14} /></button>
    </header>
    <h2 class="one-line">{title}</h2>

    {#if panel.target.kind === "room" && pieces.length}
      <div class="which" role="radiogroup" aria-label="Which piece is it?">
        <span class="label">Which piece is it?</span>
        <div class="choices">
          {#each pieces as piece (piece.id)}
            <button class="chip" role="radio" aria-checked={panel.piece === piece.id} onclick={() => (panel.piece = piece.id)}>
              <span class="one-line">{piece.name}</span>
            </button>
          {/each}
          <button class="chip" role="radio" aria-checked={panel.piece === null} onclick={() => (panel.piece = null)}>
            <Icon name="plus" size={13} />A new piece
          </button>
        </div>
      </div>
    {/if}

    {#if isNew}
      <label class="name">
        <span class="label">Name</span>
        <input class="field" bind:value={panel.name} placeholder="Like Armchair" maxlength="120" />
      </label>
    {/if}

    <div class="view" bind:this={host} bind:clientWidth={viewW} bind:clientHeight={viewH}>
      <canvas bind:this={canvas} class:shown={!!showing && panel.step !== "reading"}></canvas>
      {#if panel.step === "reading"}
        <p class="status mono">Reading {fileName || "the scan"}<span class="dots" aria-hidden="true"></span></p>
      {:else if !showing}
        <div class="drop">
          <Icon name="scan" size={28} stroke={1.4} />
          <p>Drop the scan file here</p>
          <button class="btn" onclick={() => scans.choose()}>Choose a file…</button>
        </div>
      {/if}
    </div>

    {#if panel.error}
      <p class="error" role="alert">{panel.error}</p>
    {/if}

    {#if facts && panel.step !== "reading"}
      <dl class="facts mono">
        <dt>Size</dt>
        <dd>{size(facts)}</dd>
        <dt>File</dt>
        <dd class="one-line" title={fileName}>{fileName}</dd>
        <dt></dt>
        <dd>{bytes(incoming?.staged.size ?? kept?.size ?? 0)} · {triangles(facts.triangles)} triangles</dd>
        <dt>Drawn</dt>
        <dd>
          {incoming ? bytes(incoming.glb.byteLength) : bytes(kept?.lightSize ?? 0)} · {triangles(facts.lightTriangles)} triangles
        </dd>
      </dl>
    {/if}

    <div class="actions">
      {#if incoming}
        <button class="btn" onclick={() => scans.turn()} title="Turn it a quarter"><Icon name="turn" size={15} />Turn</button>
        <button class="btn" onclick={() => scans.standUp()} title="Lying on its side? Stand it up another way"
          ><Icon name="upright" size={15} />Stand up</button
        >
        <button class="btn primary end" disabled={panel.step === "saving"} onclick={() => scans.keep(spotOf, zoneAt)}
          >{isNew ? "Add it" : "Put it in"}</button
        >
      {:else if kept && panel.step === "empty"}
        <button class="btn" onclick={() => scans.turn()} title="Turn it a quarter"><Icon name="turn" size={15} />Turn</button>
        <button class="btn" onclick={() => scans.choose()}>Replace…</button>
        <button class="btn danger end" onclick={() => scans.remove(kept.placeId)}><Icon name="trash" size={15} />Remove</button>
      {/if}
    </div>

    {#if !incoming && !kept}
      <p class="hint">
        Scan it with a phone app such as Polycam, 3D Scanner App or Scaniverse, and export it as GLB, glTF, OBJ or USDZ.
        MATHOM keeps the file and draws a lighter copy.
      </p>
    {/if}
  </aside>
{/if}

<style>
  .scan-panel {
    position: absolute;
    z-index: 3;
    /* Below the house's own buttons, and only as tall as it needs. */
    top: 44px;
    right: 12px;
    display: flex;
    max-height: calc(100% - 56px);
    flex-direction: column;
    gap: 12px;
    width: min(300px, 44%);
    padding: 14px;
    overflow-y: auto;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    box-shadow: 0 12px 40px var(--shadow);
    transition: background 0.2s ease;
  }

  .scan-panel.dropping {
    background: var(--surface-2);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .close {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-s);
    background: none;
    color: var(--muted);
  }

  .close:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  h2 {
    margin: -6px 0 0;
    color: var(--text-strong);
    font-size: 18px;
    font-weight: 600;
  }

  .which,
  .name {
    display: grid;
    gap: 6px;
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .choices .chip {
    max-width: 100%;
    height: 30px;
    font-size: 12px;
  }

  .choices .chip[aria-checked="true"] {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  .field {
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text);
    outline: none;
  }

  .field:focus {
    background: var(--surface-3);
  }

  .view {
    position: relative;
    flex: none;
    height: 200px;
    border-radius: var(--radius);
    background: var(--surface-2);
    overflow: hidden;
  }

  .dropping .view {
    background: color-mix(in srgb, var(--accent) 14%, var(--surface-2));
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity 0.3s ease;
  }

  canvas.shown {
    opacity: 1;
  }

  .drop {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 13px;
    text-align: center;
  }

  .drop p {
    margin: 0;
  }

  .dropping .drop {
    color: var(--accent);
  }

  .status {
    position: absolute;
    inset: auto 12px 12px;
    margin: 0;
    color: var(--muted);
    font-size: 11px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .dots::after {
    content: "";
    animation: dots 1.2s steps(4, end) infinite;
  }

  @keyframes dots {
    0% {
      content: "";
    }
    25% {
      content: ".";
    }
    50% {
      content: "..";
    }
    75% {
      content: "...";
    }
  }

  .error {
    margin: 0;
    color: var(--danger);
    font-size: 12px;
  }

  .facts {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 4px 12px;
    margin: 0;
    font-size: 11px;
  }

  .facts dt {
    color: var(--faint);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .facts dd {
    margin: 0;
    color: var(--text-2);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: auto;
  }

  .actions .btn {
    height: 34px;
    padding: 0 10px;
    font-size: 12px;
  }

  .actions .end {
    margin-left: auto;
  }

  .hint {
    margin: 0;
    color: var(--faint);
    font-size: 12px;
    line-height: 1.5;
  }

  @media (prefers-reduced-motion: reduce) {
    .dots::after {
      animation: none;
      content: "...";
    }
  }
</style>
