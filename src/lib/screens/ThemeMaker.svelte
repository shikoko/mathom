<script lang="ts">
  // Making or changing a theme, on a page of its own: every colour the theme
  // sets down the left, and the theme worn by a small copy of Home on the
  // right. Six colours are picked and the rest follow from them, until one
  // is set by hand. Cancel (or Escape) leaves without keeping anything.
  import { onMount } from "svelte";
  import { api, errorMessage } from "../api";
  import { app } from "../app.svelte";
  import { drawn } from "../motion";
  import { paths, swap } from "../router.svelte";
  import { fromFile, toFile } from "../theming/custom.svelte";
  import { STARTS, maker } from "../theming/maker.svelte";
  import Readout from "../theming/Readout.svelte";
  import Sheet from "../theming/Sheet.svelte";
  import Specimen from "../theming/Specimen.svelte";

  let { id = null, from = null }: { id?: string | null; from?: string | null } = $props();

  // Opened before anything draws, so the page starts with the theme's colours.
  // svelte-ignore state_referenced_locally
  maker.open(id, from);

  onMount(() => {
    const release = app.offerClose("Cancel", leave);
    // Nothing to load, so the change of screen can go on.
    drawn();
    return () => {
      release();
      maker.close();
    };
  });

  function leave() {
    swap(paths.settings("appearance"));
  }

  function save() {
    maker.save();
    leave();
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest("input:not([type=color]), textarea, select")) return;
    event.preventDefault();
    leave();
  }

  /** The start whose picks these are, if they still are. */
  const start = $derived(
    Object.keys(maker.overrides).length ? null : (STARTS.find((s) => JSON.stringify(s.base) === JSON.stringify(maker.base))?.id ?? null),
  );

  async function exportTheme() {
    try {
      if (await api.saveThemeFile(maker.theme.name, toFile(maker.theme))) app.toast(`Saved ${maker.theme.name} as a file.`);
    } catch (error) {
      app.toast(errorMessage(error));
    }
  }

  async function importTheme() {
    try {
      const text = await api.openThemeFile();
      if (text === null) return;
      maker.take(fromFile(text));
    } catch (error) {
      app.toast(errorMessage(error));
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="maker">
  <div class="column">
    <div class="controls">
      <span class="label">{maker.isNew ? "New theme" : "Edit theme"}</span>
      <input class="name" bind:value={maker.name} aria-label="Theme name" maxlength="40" spellcheck="false" />

      <section aria-labelledby="start">
        <h3 id="start" class="label">Start from</h3>
        <div class="starts">
          {#each STARTS as s (s.id)}
            <button class="start" aria-pressed={start === s.id} onclick={() => maker.startFrom(s.base)}>
              <span class="dot" style:--dot-bg={s.base.bg} style:--dot-accent={s.base.accent}></span>
              {s.name}
            </button>
          {/each}
        </div>
      </section>

      <Sheet />

      <section aria-labelledby="share">
        <h3 id="share" class="label">Share</h3>
        <div class="share">
          <button class="btn" onclick={exportTheme}>Export file…</button>
          <button class="btn" onclick={importTheme}>Import…</button>
          <span class="hint">A theme is a small file: give it to someone, or keep it for another computer.</span>
        </div>
      </section>
    </div>

    <div class="actions">
      <button class="btn primary" onclick={save}>{maker.isNew ? "Save theme" : "Save changes"}</button>
      <button class="btn" onclick={leave}>Cancel</button>
      <span class="readout"><Readout /></span>
    </div>
  </div>

  <div class="preview">
    <span class="label">Preview</span>
    <div class="frame"><Specimen /></div>
  </div>
</div>

<style>
  .maker {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: clamp(400px, 40vw, 480px) 1fr;
    gap: 24px;
    padding: 12px 24px 24px;
  }

  .column {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .controls {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 22px;
    min-height: 0;
    overflow-y: auto;
    padding: 0 6px 16px 0;
  }

  .name {
    margin-top: -14px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-strong);
    font-size: 30px;
    font-weight: 500;
    outline: none;
  }

  .name:hover,
  .name:focus {
    box-shadow: 0 1px 0 var(--surface-4);
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .starts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .start {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    padding: 0 10px 0 6px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--muted);
    font-size: 12px;
  }

  .start:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  .start[aria-pressed="true"] {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  /* A start's own two colours: its background with its accent lit inside. */
  .dot {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 3px;
    background: var(--dot-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 14%, transparent);
  }

  .dot::after {
    content: "";
    width: 6px;
    height: 6px;
    background: var(--dot-accent);
  }

  .share {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .hint {
    flex-basis: 100%;
    font-size: 12px;
    color: var(--faint);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-top: 14px;
    box-shadow: 0 -1px 0 var(--surface-2);
  }

  .readout {
    margin-left: auto;
  }

  .preview {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
  }

  .frame {
    flex: 1;
    min-height: 0;
    padding: 6px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }
</style>
