<!-- The panel a 3D model comes in through, over the side of the house: drop or choose the file,
     see it turn as it was scanned, then put it in. A room's model (a splat scan is always a
     room's) lines up with the room on the house: the panel says when its walls don't match the
     drawing (and offers the model's shape), and lists the pieces it found. For a piece or room
     that has a model, it shows that one, to turn, replace or remove. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "../components/Icon.svelte";
  import { api } from "../api";
  import { bytes, metres, parts } from "./files";
  import { MATCHES } from "./room";
  import { models } from "./models.svelte";
  import type { Turntable } from "./turntable";

  interface Props {
    /** What the panel is about: the piece's name, or the room's for a new one. */
    pieceName: string | null;
    roomName: string;
    /** For a model dropped on a room: its pieces, to say which one it is. */
    pieces: { id: string; name: string }[];
    /** A model file is being dragged over the panel. */
    dropping: boolean;
    /** How wide the panel is, so the house can keep clear of it. */
    width?: number;
  }

  let { pieceName, roomName, pieces, dropping, width = $bindable(0) }: Props = $props();

  const panel = $derived(models.panel);
  const subject = $derived(models.room ?? models.piece);
  const kept = $derived(subject ? models.byPlace[subject] : undefined);
  const incoming = $derived(panel?.incoming ?? null);
  const newRoom = $derived(panel?.target.kind === "new-room");
  const isNew = $derived(!!panel && !panel.whole && !models.piece && panel.target.kind !== "piece");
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
  // What turns: the model just read, or the one the piece or room has.
  const showing = $derived(incoming?.light ?? (kept && panel?.step === "empty" ? api.fileUrl(kept.light) : null));
  const splat = $derived(facts?.kind === "splat" ? { size: [facts.width, facts.depth, facts.height] as [number, number, number], ceiling: facts.ceiling } : null);
  $effect(() => void table?.show(showing, 0, untrack(() => splat)));
  // A room's own model lines up on the house; here it just turns.
  $effect(() => table?.setTurn(models.room ? 0 : (panel?.turn ?? 0)));

  const title = $derived(newRoom ? "A new room" : panel?.whole ? roomName : isNew ? "A new piece" : (pieceName ?? "Scan"));
  const nameOf = (id: string) => pieces.find((p) => p.id === id)?.name ?? "";

  // A room's model that doesn't match how the room is drawn: why it can't take the model's shape, if it can't.
  const why = $derived(models.room && models.modelCorners ? (models.house?.whyNot(models.room, models.modelCorners) ?? null) : null);
  const keptOff = $derived(models.room && kept && panel?.step === "empty" ? models.keptMatch(models.room) < MATCHES : false);

  function size(f: { width: number; depth: number; height: number; ceiling?: number | null }) {
    if (panel?.whole && f.ceiling) return `${metres(f.width)} × ${metres(f.depth)}, ceiling ${metres(f.ceiling)}`;
    return `${metres(f.width)} × ${metres(f.depth)}, ${metres(f.height)} tall`;
  }
</script>

{#if panel && panel.step !== "kept"}
  <aside class="model-panel" class:dropping data-model-drop aria-label="3D scan of {title}" bind:offsetWidth={width}>
    <header>
      <span class="label">{panel.whole ? "Room scan" : `3D scan · ${roomName}`}</span>
      <button class="close" title="Close" aria-label="Close" onclick={() => models.close()}><Icon name="close" size={14} /></button>
    </header>
    <h2 class="one-line">{title}</h2>

    {#if panel.target.kind === "room" && incoming && incoming.facts.kind !== "splat"}
      <div class="which" role="radiogroup" aria-label="What is it a scan of?">
        <span class="label">What is it?</span>
        <div class="choices">
          <button class="chip" role="radio" aria-checked={panel.whole} onclick={() => models.takeAs("room")}>
            <span class="one-line">The whole room</span>
          </button>
          {#each pieces as piece (piece.id)}
            <button class="chip" role="radio" aria-checked={!panel.whole && panel.piece === piece.id} onclick={() => models.takeAs(piece.id)}>
              <span class="one-line">{piece.name}</span>
            </button>
          {/each}
          <button class="chip" role="radio" aria-checked={!panel.whole && panel.piece === null} onclick={() => models.takeAs(null)}>
            <Icon name="plus" size={13} />A new piece
          </button>
        </div>
      </div>
    {:else if panel.target.kind === "room" && !panel.whole && pieces.length}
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

    {#if isNew || newRoom}
      <label class="name">
        <span class="label">Name</span>
        <input class="field" bind:value={panel.name} placeholder={newRoom ? "Like Living room" : "Like Armchair"} maxlength="120" />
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
          <button class="btn" onclick={() => models.choose()}>Choose a file…</button>
        </div>
      {/if}
    </div>

    {#if panel.error}
      <p class="error" role="alert">{panel.error}</p>
    {/if}

    {#if (incoming && models.mismatch) || keptOff}
      <div class="shape">
        <p class="note">
          <span class="key model" aria-hidden="true"></span>The scan's walls don't match how {roomName} is drawn<span
            class="key drawn"
            aria-hidden="true"
          ></span>.
        </p>
        {#if incoming}
          <div class="choices" role="radiogroup" aria-label="Its shape">
            <button class="chip" role="radio" aria-checked={!panel.reshape} onclick={() => (panel.reshape = false)}>Keep my drawing</button>
            <button class="chip" role="radio" aria-checked={panel.reshape} disabled={!!why} onclick={() => (panel.reshape = true)}
              >Use the scan's shape</button
            >
          </div>
          {#if why}<p class="hint">It can't take the scan's shape. {why}.</p>{/if}
        {:else if models.room}
          <button class="btn" onclick={() => models.room && models.useModelShape(models.room)}>Use the scan's shape</button>
        {/if}
      </div>
    {/if}

    {#if incoming && panel.whole && panel.found.length}
      <div class="found">
        <span class="label">Found in the scan</span>
        {#each panel.found as f, i (i)}
          <label class="found-row">
            <input type="checkbox" bind:checked={f.take} />
            <span class="one-line">{f.pin ? nameOf(f.pin) : f.piece.name}</span>
            <span class="tag mono">{f.pin ? "moves" : "new"}</span>
          </label>
        {/each}
        <p class="hint">
          Ticked pieces go in {newRoom ? "the room" : roomName}; yours move to where the scan has them.
        </p>
      </div>
    {/if}

    {#if facts && panel.step !== "reading"}
      <dl class="facts mono">
        <dt>Size</dt>
        <dd>{size(facts)}</dd>
        <dt>File</dt>
        <dd class="one-line" title={fileName}>{fileName}</dd>
        <dt></dt>
        <dd>{bytes(incoming?.staged.size ?? kept?.size ?? 0)} · {parts(facts.triangles, facts.kind ?? "mesh")}</dd>
        <dt>Drawn</dt>
        <dd>
          {incoming ? bytes(incoming.light.byteLength) : bytes(kept?.lightSize ?? 0)} · {parts(facts.lightTriangles, facts.kind ?? "mesh")}
        </dd>
      </dl>
    {/if}

    <div class="actions">
      {#if incoming}
        <button class="btn" onclick={() => models.turn()} title="Turn it a quarter"><Icon name="turn" size={15} />Turn</button>
        <button class="btn" onclick={() => models.standUp()} title="Lying on its side? Stand it up another way"
          ><Icon name="upright" size={15} />Stand up</button
        >
        <button class="btn primary end" disabled={panel.step === "saving"} onclick={() => models.keep()}
          >{newRoom ? "Add the room" : isNew ? "Add it" : "Put it in"}</button
        >
      {:else if kept && panel.step === "empty"}
        <button class="btn" onclick={() => models.turn()} title="Turn it a quarter"><Icon name="turn" size={15} />Turn</button>
        <button class="btn" onclick={() => models.choose()}>Replace…</button>
        <button class="btn danger end" onclick={() => models.remove(kept.placeId)}><Icon name="trash" size={15} />Remove</button>
      {/if}
    </div>

    {#if !incoming && !kept}
      <p class="hint">
        Scan {panel.whole ? "the room" : "it"} with a phone app such as Polycam, 3D Scanner App or Scaniverse, and export
        it as GLB, glTF, OBJ or USDZ{panel.whole ? ", or as a splat (SPZ or PLY)" : ""}. MATHOM keeps the file and draws a lighter copy.
      </p>
    {/if}
  </aside>
{/if}

<style>
  .model-panel {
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

  .model-panel.dropping {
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
  .name,
  .shape,
  .found {
    display: grid;
    gap: 6px;
  }

  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.5;
  }

  /* The two outlines on the house: the model's in the accent, the drawing's in the text's colour. */
  .key {
    display: inline-block;
    width: 14px;
    height: 0;
    margin: 0 6px 3px 0;
    border-top: 2px solid var(--accent);
    vertical-align: middle;
  }

  .key.drawn {
    margin: 0 0 3px 6px;
    border-top-color: var(--text-2);
  }

  .found-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: var(--text);
    font-size: 13px;
  }

  .found-row input {
    flex: none;
    margin: 0;
    accent-color: var(--accent);
  }

  .found-row .tag {
    flex: none;
    margin-left: auto;
    color: var(--faint);
    font-size: 10px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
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

  .choices .chip:disabled {
    opacity: 0.5;
  }

  .shape .btn {
    justify-self: start;
    height: 30px;
    padding: 0 10px;
    font-size: 12px;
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
    letter-spacing: var(--caps);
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
    letter-spacing: var(--caps);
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
