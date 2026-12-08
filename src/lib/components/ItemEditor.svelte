<script lang="ts">
  // Adding and editing an item, in a sheet over the current screen.
  import { api, errorMessage, type Item, type ItemInput, type Place } from "../api";
  import { app } from "../app.svelte";
  import { moneyInput, parseMoney } from "../format";
  import { go, paths } from "../router.svelte";
  import PlaceSelect from "./PlaceSelect.svelte";

  let { item, placeId, currency }: { item: Item | null; placeId: string | null; currency: string } = $props();

  // A snapshot of the item when the sheet opened; edits stay local until saved.
  // svelte-ignore state_referenced_locally
  const start = item;
  let name = $state(start?.name ?? "");
  // svelte-ignore state_referenced_locally
  let place = $state<string | null>(start?.placeId ?? placeId);
  let price = $state(moneyInput(start?.priceCents ?? null));
  let bought = $state(start?.purchasedOn ?? "");
  let from = $state(start?.purchasedFrom ?? "");
  let serial = $state(start?.serial ?? "");
  let warranty = $state(start?.warrantyUntil ?? "");
  let tags = $state(start?.tags.join(", ") ?? "");
  let notes = $state(start?.notes ?? "");
  let places = $state<Place[]>([]);
  let error = $state("");
  let saving = $state(false);

  $effect(() => {
    api.places().then((p) => (places = p), app.fail);
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    const priceCents = parseMoney(price);
    if (Number.isNaN(priceCents)) {
      error = "Write the price as a number, like 1499 or 12.50.";
      return;
    }
    const input: ItemInput = {
      name,
      placeId: place,
      priceCents,
      currency: start?.currency ?? null,
      purchasedOn: bought || null,
      purchasedFrom: from || null,
      serial: serial || null,
      warrantyUntil: warranty || null,
      notes: notes || null,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
    };
    saving = true;
    error = "";
    try {
      const saved = start ? await api.updateItem(start.id, input) : await api.createItem(input);
      app.changed();
      app.closeEditor();
      if (!start) go(paths.item(saved.id));
    } catch (e) {
      error = errorMessage(e);
    } finally {
      saving = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") app.closeEditor();
  }
</script>

<svelte:window {onkeydown} />

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && app.closeEditor()}>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="editor-title">
    <form onsubmit={save}>
      <h2 id="editor-title">{start ? "Edit item" : "Add item"}</h2>

      <div class="fields">
        <label class="wide">
          <span class="label">Name</span>
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={name} required autofocus placeholder="Cordless drill" maxlength="200" />
        </label>

        <div class="field wide">
          <label for="item-place" class="label">Where it is</label>
          <PlaceSelect id="item-place" {places} bind:value={place} onadded={(p) => (places = [...places, p])} />
        </div>

        <label>
          <span class="label">Price</span>
          <span class="suffixed">
            <input bind:value={price} inputmode="decimal" placeholder="0" class="mono" />
            <span class="suffix mono">{start?.currency ?? currency}</span>
          </span>
        </label>
        <label>
          <span class="label">Bought</span>
          <input type="date" bind:value={bought} class="mono" />
        </label>
        <label>
          <span class="label">From</span>
          <input bind:value={from} placeholder="Shop or person" />
        </label>
        <label>
          <span class="label">Serial number</span>
          <input bind:value={serial} class="mono" spellcheck="false" />
        </label>
        <label>
          <span class="label">Warranty until</span>
          <input type="date" bind:value={warranty} class="mono" />
        </label>
        <label>
          <span class="label">Tags</span>
          <input bind:value={tags} placeholder="Electronics, Work" />
        </label>
        <label class="wide">
          <span class="label">Notes</span>
          <textarea bind:value={notes} rows="3" placeholder="Charger is in the top drawer."></textarea>
        </label>
      </div>

      {#if !start}
        <p class="hint">You can add photos, receipts and manuals once it's saved.</p>
      {/if}
      {#if error}
        <p class="error" role="alert">{error}</p>
      {/if}

      <div class="actions">
        <button type="button" class="btn" onclick={() => app.closeEditor()}>Cancel</button>
        <button type="submit" class="btn primary" disabled={saving}>{start ? "Save" : "Add item"}</button>
      </div>
    </form>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 64px 24px 24px;
    overflow-y: auto;
    background: rgba(0, 0, 0, 0.6);
  }

  .sheet {
    width: min(640px, 100%);
    padding: 24px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
  }

  h2 {
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px 12px;
    margin-top: 20px;
  }

  label,
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .wide {
    grid-column: 1 / -1;
  }

  :global(.sheet input),
  :global(.sheet select),
  :global(.sheet textarea) {
    width: 100%;
    min-height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    color: var(--text);
    font-size: 14px;
  }

  :global(.sheet textarea) {
    padding: 10px 12px;
    resize: vertical;
    line-height: 1.5;
  }

  :global(.sheet input::placeholder),
  :global(.sheet textarea::placeholder) {
    color: #6b6b6b;
  }

  :global(.sheet input:focus-visible),
  :global(.sheet select:focus-visible),
  :global(.sheet textarea:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 0;
  }

  .suffixed {
    position: relative;
    display: flex;
  }

  .suffixed input {
    padding-right: 52px;
  }

  .suffix {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--faint);
    font-size: 12px;
  }

  .hint {
    margin-top: 16px;
    font-size: 13px;
    color: var(--faint);
  }

  .error {
    margin-top: 16px;
    padding: 10px 12px;
    border-radius: var(--radius);
    background: rgba(255, 107, 94, 0.1);
    color: var(--danger);
    font-size: 14px;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
  }

  .actions .btn {
    height: 40px;
  }
</style>
