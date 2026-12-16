<script lang="ts">
  // One change an AI app made: what kind, to what, each field as it was and
  // as the change left it, and the app's reason in its own words.
  import type { AiChange } from "../api";
  import { paths } from "../router.svelte";
  import { KIND, opens, shownValue } from "./model";

  let { change }: { change: AiChange } = $props();

  const href = $derived(
    opens(change) ? (change.kind === "add_renewal" ? paths.renewals(change.targetId) : paths.item(change.targetId)) : null,
  );
  const fields = $derived(
    change.fields.map((f) => ({ label: f.label, before: shownValue(f.before), after: shownValue(f.after) })),
  );
</script>

<div class="change" class:undone={change.undone}>
  <span class="kind mono k-{change.kind}">{KIND[change.kind]}</span>
  {#if href}<a class="name" {href}>{change.name}</a>{:else}<span class="name">{change.name}</span>{/if}
  {#each fields as f (f.label)}
    <span class="diff">
      <span class="label mono">{f.label.toUpperCase()}</span>
      {#if f.before !== null && change.kind !== "add_item"}
        <span class="was">{f.before}</span><span class="arrow mono" aria-label="to">→</span>
      {/if}
      {#if f.after !== null}<span class="now">{f.after}</span>{:else}<span class="gone mono">CLEARED</span>{/if}
    </span>
  {/each}
  <span class="why">“{change.why}”</span>
</div>

<style>
  .change {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: baseline;
    column-gap: 10px;
    row-gap: 3px;
    min-width: 0;
  }

  .kind {
    grid-row: span 12;
    align-self: start;
    min-width: 64px;
    margin-top: 3px;
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--muted);
    text-align: center;
  }

  .k-add_item {
    color: var(--ok);
  }

  .k-move_item {
    color: var(--accent);
  }

  .k-edit_item {
    color: var(--notice);
  }

  .k-add_renewal {
    color: var(--text-2);
  }

  .name {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-strong);
    text-decoration: none;
  }

  a.name:hover {
    text-decoration: underline;
    text-decoration-color: var(--faint);
  }

  .diff {
    grid-column: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    font-size: 12.5px;
    color: var(--text-2);
  }

  .label,
  .gone {
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .was {
    color: var(--muted);
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--muted) 60%, transparent);
  }

  .arrow {
    color: var(--faint);
  }

  .now {
    color: var(--text);
  }

  .why {
    grid-column: 2;
    font-size: 12px;
    font-style: italic;
    color: var(--muted);
  }

  .undone .name,
  .undone .now {
    color: var(--muted);
    text-decoration: line-through;
  }
</style>
