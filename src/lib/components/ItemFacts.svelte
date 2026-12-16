<script lang="ts">
  // What's known about an item, in a row of tiles on its page: when and
  // where it was bought, its price and serial number, its own fields, and
  // how long its warranty has left.
  import { api, type Item, type ItemField } from "../api";
  import { app } from "../app.svelte";
  import { countdown, daysUntil, money, shortDate, warranty } from "../format";

  let { item, currency }: { item: Item; currency: string } = $props();

  const status = $derived(warranty(item.warrantyUntil));
  const details = $derived(
    [
      { term: "Bought", value: item.purchasedOn ? shortDate(item.purchasedOn) : null, mono: true },
      { term: "Price", value: item.priceCents === null ? null : money(item.priceCents, item.currency ?? currency), mono: true },
      { term: "From", value: item.purchasedFrom, mono: false },
      { term: "Serial number", value: item.serial, mono: true },
    ].filter((row) => row.value),
  );

  /** A link field shown as its site and path, without the scheme. */
  function shortLink(url: string) {
    return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  }

  function fieldValue(field: ItemField) {
    return field.kind === "date" ? shortDate(field.value) : field.value;
  }

  async function openLink(url: string) {
    try {
      await api.openLink(url);
    } catch (error) {
      app.fail(error);
    }
  }
</script>

{#if details.length || item.fields.length || status.state !== "none"}
  <dl class="facts">
    {#each details as row}
      <div class="fact">
        <dt class="label">{row.term}</dt>
        <dd class:mono={row.mono}>{row.value}</dd>
      </div>
    {/each}
    {#each item.fields as field, i (i)}
      <div class="fact">
        <dt class="label">{field.label}</dt>
        {#if field.kind === "link"}
          <dd>
            <button class="field-link" onclick={() => openLink(field.value)} title={field.value}>{shortLink(field.value)}</button>
          </dd>
        {:else}
          <dd class:mono={field.kind !== "text"}>{fieldValue(field)}</dd>
        {/if}
      </div>
    {/each}
    {#if status.state !== "none"}
      <div class="fact">
        <dt class="label">Warranty</dt>
        {#if status.state === "expired"}
          <dd class="mono dim">Ended {shortDate(item.warrantyUntil!)}</dd>
        {:else}
          {@const left = countdown(daysUntil(item.warrantyUntil!))}
          <dd class="mono" class:soon={status.state === "soon"} title="Until {shortDate(item.warrantyUntil!)}">
            {left.value} {left.unit} left
          </dd>
        {/if}
      </div>
    {/if}
  </dl>
{/if}

<style>
  /* What's known about it, in a row of tiles. */
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
    margin: 0;
  }

  .fact {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding: 14px 16px;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .fact dd {
    margin: 0;
    color: var(--text-strong);
    font-size: 15px;
    overflow-wrap: anywhere;
  }

  .fact dd.dim {
    color: var(--muted);
  }

  .fact dd.soon {
    color: var(--accent);
  }

  .field-link {
    max-width: 100%;
    padding: 0;
    border: 0;
    background: none;
    overflow: hidden;
    color: inherit;
    font: inherit;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-decoration: underline;
    text-decoration-color: var(--surface-5);
    text-underline-offset: 3px;
  }

  .field-link:hover {
    text-decoration-color: var(--text);
  }
</style>
