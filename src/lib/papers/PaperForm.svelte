<script lang="ts">
  // Adding a paper, or changing one: its files (a PDF, or a photo of each
  // page), what kind it is, its name, who it's for and who issued it, its
  // number and dates, where the original is kept, and the item and the
  // renewal it goes with. A new one's name and kind start from its file's
  // name.
  import { untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, fly } from "svelte/transition";
  import { api, errorMessage, type ItemSummary, type Paper, type PaperKind, type PickedFile, type Place, type Renewal } from "../api";
  import { assistant } from "../assistant/assistant.svelte";
  import Icon from "../components/Icon.svelte";
  import { placeLabel } from "../format";
  import { renewals } from "../renewals/state.svelte";
  import { bareName, KINDS, kindFrom, titleFrom } from "./model";
  import { papers } from "./state.svelte";

  let {
    editing,
    files: picked = [],
    itemId: forItem = null,
    onclose,
    onsaved,
  }: {
    editing: Paper | null;
    files?: PickedFile[];
    itemId?: string | null;
    onclose: () => void;
    onsaved: (p: Paper) => void;
  } = $props();

  const start = untrack(() => editing);
  const first = untrack(() => picked[0]?.name ?? "");
  let files = $state<PickedFile[]>(untrack(() => picked));
  let kind = $state<PaperKind>(start?.kind ?? kindFrom(first) ?? "other");
  let title = $state(start?.title ?? titleFrom(first));
  let forWhom = $state(start?.forWhom ?? "");
  let issuer = $state(start?.issuer ?? "");
  let number = $state(start?.number ?? "");
  let dated = $state(start?.dated ?? "");
  let ends = $state(start?.ends ?? "");
  let placeId = $state(start?.placeId ?? "");
  let keptNote = $state(start?.keptNote ?? "");
  let itemId = $state(start?.itemId ?? untrack(() => forItem) ?? "");
  let renewalId = $state(start?.renewalId ?? "");
  let remind = $state(false);
  /** A new paper is read by the assistant once it's kept, while it's on. */
  const offerReading = !start && !!untrack(() => assistant.settings?.on);
  let readIt = $state(offerReading);
  const guessed = titleFrom(first);
  let note = $state(start?.note ?? "");
  let error = $state("");
  let saving = $state(false);
  let picking = $state(false);

  let places = $state<Place[]>([]);
  let items = $state<ItemSummary[]>([]);
  $effect(() => {
    api.places().then((p) => (places = p), () => {});
    api.items().then((i) => (items = i), () => {});
    renewals.start();
  });
  /** Where an original can be kept: rooms, zones, furniture and boxes, in the order of the house. */
  const spots = $derived(
    places
      .filter((p) => p.kind !== "home" && p.kind !== "level")
      .map((p) => ({ id: p.id, label: placeLabel([...p.ancestors, { id: p.id, name: p.name, kind: p.kind }]) })),
  );
  const ownRenewals = $derived((renewals.list ?? []).filter((r: Renewal) => !r.fromItem));

  async function pickMore() {
    picking = true;
    try {
      const more = await api.pickFiles("file");
      files = [...files, ...more.filter((m) => !files.some((f) => f.path === m.path))];
      if (!title && files[0]) title = titleFrom(files[0].name);
    } catch (e) {
      error = errorMessage(e);
    } finally {
      picking = false;
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    error = "";
    if (!start && !files.length) {
      error = "Pick its PDF or a photo of each page.";
      return;
    }
    // Left unnamed for the assistant to name, it goes by its file's name till then.
    const unnamed = readIt && !title.trim();
    const name = unnamed ? bareName(files[0]?.name ?? "") || "Paper" : title;
    saving = true;
    try {
      const saved = await papers.save(
        {
          title: name,
          kind,
          forWhom: forWhom || null,
          issuer: issuer || null,
          number: number || null,
          dated: dated || null,
          ends: ends || null,
          placeId: placeId || null,
          keptNote: keptNote || null,
          itemId: itemId || null,
          renewalId: renewalId || null,
          note: note.trim() || null,
        },
        start?.id ?? null,
        files,
      );
      if (remind && !saved.renewalId && saved.ends) await papers.remind(saved);
      onsaved(saved);
      if (readIt) void papers.readWith(saved, unnamed || name === guessed);
    } catch (e) {
      error = errorMessage(e);
    } finally {
      saving = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    onclose();
  }

  const focus = (input: HTMLInputElement) => input.focus();
</script>

<svelte:window onkeydowncapture={onkeydown} />

<div class="scrim" transition:fade={{ duration: 150 }} onclick={onclose} aria-hidden="true"></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="paper-form" transition:fly={{ y: 16, duration: 220, easing: cubicOut }}>
<form onsubmit={save}>
  <header>
    <h2 id="paper-form">{start ? `Change ${start.title}` : "Add a paper"}</h2>
    <button type="button" class="btn icon" aria-label="Close" title="Close" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  {#if !start}
    <div class="picked" role="group" aria-label="Files">
      {#each files as f (f.path)}
        <span class="picked-file">
          <Icon name="file" size={14} /><span class="name">{f.name}</span>
          <button type="button" aria-label="Leave out {f.name}" onclick={() => (files = files.filter((x) => x !== f))}>
            <Icon name="close" size={12} />
          </button>
        </span>
      {/each}
      <button type="button" class="chip-btn" disabled={picking} onclick={pickMore}>
        <Icon name="plus" size={12} />{files.length ? "More pages" : "Pick its PDF or photos"}
      </button>
    </div>
  {/if}

  <div class="kinds" role="group" aria-label="Kind">
    {#each KINDS as k (k.id)}
      <button type="button" class="chip" aria-pressed={kind === k.id} onclick={() => (kind = k.id)}>{k.name}</button>
    {/each}
  </div>

  <label>
    <span class="label">Name</span>
    <input bind:value={title} placeholder={readIt ? "Left empty, the assistant names it" : "Passport"} required={!readIt} {@attach focus} />
  </label>
  <div class="two">
    <label><span class="label">For</span><input bind:value={forWhom} placeholder="Who it's for" /></label>
    <label><span class="label">From</span><input bind:value={issuer} placeholder="Who issued it" /></label>
  </div>
  <div class="three">
    <label><span class="label">Number</span><input class="mono" bind:value={number} spellcheck="false" /></label>
    <label><span class="label">Dated</span><input type="date" class="mono" bind:value={dated} /></label>
    <label><span class="label">Ends</span><input type="date" class="mono" bind:value={ends} /></label>
  </div>
  <div class="two">
    <label>
      <span class="label">The original is kept in</span>
      <select bind:value={placeId}>
        <option value="">Not said</option>
        {#each spots as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
      </select>
    </label>
    <label><span class="label">Where in it</span><input bind:value={keptNote} placeholder="Top drawer, grey folder" /></label>
  </div>
  <div class="two">
    <label>
      <span class="label">For the item</span>
      <select bind:value={itemId}>
        <option value="">None</option>
        {#each items as i (i.id)}<option value={i.id}>{i.name}</option>{/each}
      </select>
    </label>
    <label>
      <span class="label">Goes with the renewal</span>
      <select bind:value={renewalId}>
        <option value="">None</option>
        {#each ownRenewals as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
      </select>
    </label>
  </div>
  {#if ends && !renewalId}
    <label class="check"><input type="checkbox" bind:checked={remind} />Remind me before it ends, in Renewals</label>
  {/if}
  {#if offerReading}
    <label class="check"><input type="checkbox" bind:checked={readIt} />Have the assistant read it and fill in what's left empty</label>
  {/if}
  <label><span class="label">Note</span><textarea bind:value={note} rows="2"></textarea></label>

  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="foot">
    <button type="button" class="btn" onclick={onclose}>Cancel</button>
    <button class="btn primary" disabled={saving}>{start ? "Save" : "Add"}</button>
  </div>
</form>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: color-mix(in srgb, var(--bg) 70%, transparent);
  }

  .sheet {
    position: fixed;
    z-index: 41;
    top: 50%;
    left: 50%;
    translate: -50% -50%;
    width: min(640px, calc(100vw - 48px));
    max-height: calc(100vh - 48px);
    overflow-y: auto;
    padding: 22px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    box-shadow: 0 24px 64px color-mix(in srgb, var(--shadow) 60%, transparent);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }

  h2 {
    font-size: 20px;
    font-weight: 500;
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }

  .kinds,
  .picked {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .kinds .chip {
    height: 30px;
    background: var(--surface-3);
  }

  .kinds .chip[aria-pressed="true"] {
    background: var(--accent-floor);
    color: var(--accent);
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  input:not([type="checkbox"]),
  select,
  textarea {
    min-width: 0;
    height: 38px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 14px;
  }

  textarea {
    height: auto;
    padding: 9px 10px;
    resize: vertical;
  }

  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible {
    outline: none;
    background: var(--surface-4);
  }

  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .three {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1fr;
    gap: 12px;
  }

  .check {
    flex-direction: row;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
  }

  .picked-file,
  .chip-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 28px;
    padding: 0 4px 0 8px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-size: 12px;
  }

  .chip-btn {
    padding: 0 10px;
    background: var(--surface-1);
    color: var(--muted);
  }

  .picked-file .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picked-file button {
    display: flex;
    padding: 3px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--faint);
  }

  .picked-file button:hover {
    background: var(--surface-4);
    color: var(--text);
  }

  .error {
    font-size: 13px;
    color: var(--danger);
  }

  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .foot .btn:not(.primary) {
    background: var(--surface-3);
  }
</style>
