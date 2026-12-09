<script lang="ts">
  // A recovery key, shown once: big enough to copy down by hand, with a
  // button to copy it, and a box to tick once it's somewhere safe.
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";

  let {
    value,
    saved = $bindable(false),
  }: { value: string; saved?: boolean } = $props();

  const groups = $derived(value.split("-"));
  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      app.toast("Couldn't copy it. Write it down instead.");
    }
  }
</script>

<div class="key">
  <div class="groups mono" aria-label="Recovery key {value}">
    {#each groups as group, i (i)}<span>{group}</span>{/each}
  </div>
  <div class="foot">
    <button class="btn" onclick={copy}>
      <Icon name={copied ? "check" : "file"} size={15} stroke={2} />{copied ? "Copied" : "Copy"}
    </button>
    <label class="saved">
      <input type="checkbox" bind:checked={saved} />
      <span>I've saved it somewhere safe</span>
    </label>
  </div>
</div>

<style>
  .key {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .groups {
    display: grid;
    grid-template-columns: repeat(4, auto);
    justify-content: start;
    gap: 8px 14px;
    font-size: 20px;
    letter-spacing: 0.12em;
    color: var(--text-strong);
    user-select: all;
  }

  .groups span {
    padding: 6px 10px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
  }

  .foot {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .foot .btn {
    background: var(--surface-3);
  }

  .foot .btn:hover {
    background: var(--surface-4);
  }

  .saved {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
    cursor: pointer;
  }

  .saved input {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--accent);
  }
</style>
