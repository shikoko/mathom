<script lang="ts">
  // Adding a renewal, or changing one: what kind it is, with a few names to
  // start from, the date and what happens on it, how often it comes round,
  // how early to remind you, where its paper or card is kept, and files to
  // keep with it, copied in as it's saved.
  import { untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, fly } from "svelte/transition";
  import {
    api,
    errorMessage,
    type Every,
    type PickedFile,
    type Place,
    type Renewal,
    type RenewalKind,
    type RenewalVerb,
  } from "../api";
  import Icon from "../components/Icon.svelte";
  import { placeLabel } from "../format";
  import { everyText, KINDS, VERBS } from "./model";
  import { renewals } from "./state.svelte";

  let { editing, onclose, onsaved }: { editing: Renewal | null; onclose: () => void; onsaved: (r: Renewal) => void } =
    $props();

  type Idea = { name: string; verb: RenewalVerb; every: Every | null; remind: number };
  const year = (n: number): Every => ({ n, unit: "year" });
  const month = (n: number): Every => ({ n, unit: "month" });

  /** Names to start from, with what usually goes with them. */
  const IDEAS: Record<RenewalKind, Idea[]> = {
    documents: [
      { name: "Passport", verb: "ends", every: year(10), remind: 90 },
      { name: "ID card", verb: "ends", every: year(10), remind: 60 },
      { name: "Driving licence", verb: "ends", every: year(10), remind: 60 },
    ],
    insurance: [
      { name: "Home insurance", verb: "renews", every: year(1), remind: 30 },
      { name: "Car insurance", verb: "renews", every: year(1), remind: 30 },
      { name: "Travel insurance", verb: "renews", every: year(1), remind: 30 },
    ],
    subscriptions: [
      { name: "Phone plan", verb: "renews", every: month(1), remind: 3 },
      { name: "Domain name", verb: "renews", every: year(1), remind: 30 },
    ],
    car: [
      { name: "Car inspection", verb: "due", every: year(2), remind: 30 },
      { name: "Road tax", verb: "due", every: year(1), remind: 14 },
      { name: "Car service", verb: "due", every: year(1), remind: 14 },
    ],
    home: [
      { name: "Boiler service", verb: "due", every: year(1), remind: 30 },
      { name: "Smoke alarm batteries", verb: "due", every: year(1), remind: 14 },
      { name: "Chimney sweep", verb: "due", every: year(1), remind: 30 },
    ],
    warranties: [{ name: "Extended warranty", verb: "ends", every: null, remind: 30 }],
  };

  const EVERY: (Every | null)[] = [null, month(1), month(3), month(6), year(1), year(2), year(5), year(10)];
  const REMIND = [1, 3, 7, 14, 30, 60, 90];
  const everyKey = (e: Every | null) => (e ? `${e.n}${e.unit}` : "once");

  /** The renewal being changed, as the form opened on it. */
  const start = untrack(() => editing);
  let kind = $state<RenewalKind>(start?.kind ?? "documents");
  let name = $state(start?.name ?? "");
  let date = $state(start?.date ?? "");
  let verb = $state<RenewalVerb>(start?.verb ?? "ends");
  let every = $state(everyKey(start ? start.every : year(1)));
  let remind = $state(start?.remindDays ?? 30);
  let placeId = $state(start?.placeId ?? "");
  let note = $state(start?.note ?? "");
  let files = $state<PickedFile[]>([]);
  let picking = $state(false);
  let error = $state("");
  let saving = $state(false);

  // Its own repeat and reminder stay offered when they aren't the usual ones.
  const everyOptions = $derived(
    start?.every && !EVERY.some((e) => everyKey(e) === everyKey(start.every)) ? [...EVERY, start.every] : EVERY,
  );
  const remindOptions = $derived(start && !REMIND.includes(start.remindDays) ? [...REMIND, start.remindDays].sort((a, b) => a - b) : REMIND);

  let places = $state<Place[]>([]);
  $effect(() => {
    api.places().then((p) => (places = p), () => {});
  });
  /** Where a paper can be kept: rooms, zones, furniture and boxes, in the order of the house. */
  const spots = $derived(
    places
      .filter((p) => p.kind !== "home" && p.kind !== "level")
      .map((p) => ({ id: p.id, label: placeLabel([...p.ancestors, { id: p.id, name: p.name, kind: p.kind }]) })),
  );

  function pick(idea: Idea) {
    name = idea.name;
    verb = idea.verb;
    every = everyKey(idea.every);
    remind = idea.remind;
  }

  function pickKind(next: RenewalKind) {
    kind = next;
    // A name of the last kind's ideas gives way to this kind's first.
    const fromIdeas = !name || Object.values(IDEAS).some((list) => list.some((i) => i.name === name));
    if (fromIdeas) pick(IDEAS[next][0]);
  }

  async function pickFiles() {
    picking = true;
    try {
      const picked = await api.pickFiles("file");
      files = [...files, ...picked.filter((p) => !files.some((f) => f.path === p.path))];
    } catch (e) {
      error = errorMessage(e);
    } finally {
      picking = false;
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    error = "";
    saving = true;
    try {
      const saved = await renewals.save(
        {
          name,
          kind,
          date,
          verb,
          every: everyOptions.find((e) => everyKey(e) === every) ?? null,
          remindDays: remind,
          placeId: placeId || null,
          itemId: start?.itemId ?? null,
          note: note.trim() || null,
        },
        start?.id ?? null,
        files,
      );
      onsaved(saved);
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

  const focus = (input: HTMLInputElement) => {
    if (start) input.focus();
  };
</script>

<svelte:window onkeydowncapture={onkeydown} />

<div class="scrim" transition:fade={{ duration: 150 }} onclick={onclose} aria-hidden="true"></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="renewal-form" transition:fly={{ y: 16, duration: 220, easing: cubicOut }}>
<form onsubmit={save}>
  <header>
    <h2 id="renewal-form">{start ? `Change ${start.name}` : "Add a renewal"}</h2>
    <button type="button" class="btn icon" aria-label="Close" title="Close" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <div class="kinds" role="group" aria-label="Kind">
    {#each KINDS as k (k.id)}
      <button type="button" class="chip" aria-pressed={kind === k.id} onclick={() => pickKind(k.id)}>{k.name}</button>
    {/each}
  </div>
  {#if !start}
    <div class="ideas" role="group" aria-label="Ideas">
      {#each IDEAS[kind] as idea (idea.name)}
        <button type="button" class="idea" class:on={name === idea.name} onclick={() => pick(idea)}>{idea.name}</button>
      {/each}
    </div>
  {/if}

  <label><span class="label">Name</span><input bind:value={name} placeholder="Passport" required {@attach focus} /></label>
  <div class="two">
    <label><span class="label">Date</span><input type="date" class="mono" bind:value={date} required /></label>
    <label>
      <span class="label">On the day it</span>
      <select bind:value={verb}>
        {#each VERBS as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
      </select>
    </label>
  </div>
  <div class="two">
    <label>
      <span class="label">Repeats</span>
      <select bind:value={every}>
        {#each everyOptions as e (everyKey(e))}<option value={everyKey(e)}>{everyText(e)}</option>{/each}
      </select>
    </label>
    <label>
      <span class="label">Remind me</span>
      <select bind:value={remind}>
        {#each remindOptions as d (d)}<option value={d}>{d === 1 ? "The day before" : `${d} days before`}</option>{/each}
      </select>
    </label>
  </div>
  <label>
    <span class="label">Its paper or card is kept in</span>
    <select bind:value={placeId}>
      <option value="">Not said</option>
      {#each spots as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
    </select>
  </label>
  <label>
    <span class="label">Note</span>
    <textarea bind:value={note} rows="2" placeholder="Renews by itself unless you tell them by the day before."></textarea>
  </label>
  <div class="files" role="group" aria-labelledby="renewal-files">
    <span class="label" id="renewal-files">{start ? "Add files" : "Files"}</span>
    <div class="picked">
      {#each files as f (f.path)}
        <span class="picked-file">
          <Icon name="file" size={14} /><span class="name">{f.name}</span>
          <button type="button" aria-label="Leave out {f.name}" onclick={() => (files = files.filter((x) => x !== f))}>
            <Icon name="close" size={12} />
          </button>
        </span>
      {/each}
      <button type="button" class="idea add" disabled={picking} onclick={pickFiles}>
        <Icon name="plus" size={12} />{files.length ? "More" : "Pick files"}
      </button>
    </div>
  </div>

  <p class="hint">{VERBS.find((v) => v.id === verb)?.hint}</p>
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
    width: min(620px, calc(100vw - 48px));
    max-height: calc(100vh - 48px);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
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
  .ideas {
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

  .idea {
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-1);
    color: var(--muted);
    font-size: 12px;
  }

  .idea.on {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  input,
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

  .files {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .picked {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .picked-file {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 26px;
    padding: 0 4px 0 8px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-size: 12px;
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

  .idea.add {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .hint {
    font-size: 12px;
    color: var(--faint);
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
