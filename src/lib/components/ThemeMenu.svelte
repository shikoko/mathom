<script lang="ts">
  import { router } from "../router.svelte";
  import { THEMES, theme, type ThemeId } from "../theme.svelte";
  import Icon from "./Icon.svelte";

  let open = $state(false);
  let root: HTMLElement;
  let button: HTMLButtonElement;
  let items: HTMLButtonElement[] = [];

  // Going to another screen, by shortcut or link, closes the menu.
  $effect(() => {
    void router.current;
    open = false;
  });

  function show() {
    open = true;
    // Focus the theme in use, so arrow keys start from there.
    queueMicrotask(() => items[THEMES.findIndex((t) => t.id === theme.current)]?.focus());
  }

  function hide(refocus = false) {
    open = false;
    if (refocus) button.focus();
  }

  function choose(id: ThemeId) {
    theme.set(id);
    hide(true);
  }

  function onkeydown(event: KeyboardEvent) {
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      hide(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      hide();
    }
  }

  function outside(event: PointerEvent) {
    if (open && !root.contains(event.target as Node)) hide();
  }
</script>

<svelte:window onpointerdown={outside} />

<div class="theme-menu" bind:this={root}>
  <button
    bind:this={button}
    class="btn icon"
    title="Theme"
    aria-label="Theme"
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={() => (open ? hide() : show())}
  >
    <Icon name="theme" />
  </button>

  {#if open}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="menu" role="menu" aria-label="Theme" tabindex="-1" data-tauri-drag-region="false" {onkeydown}>
      <div class="label">Theme</div>
      {#each THEMES as t, n (t.id)}
        <button
          bind:this={items[n]}
          role="menuitemradio"
          aria-checked={theme.current === t.id}
          tabindex={theme.current === t.id ? 0 : -1}
          onclick={() => choose(t.id)}
        >
          <!-- The swatch carries its own theme, so it shows that theme's colours. -->
          <span class="swatch" data-theme={t.id} aria-hidden="true"><span></span></span>
          <span class="text">
            <span class="name">{t.name}</span>
            <span class="note">{t.note}</span>
          </span>
          {#if theme.current === t.id}<span class="mark" aria-hidden="true"></span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .theme-menu {
    /* Slides over when the search pill beside it comes and goes (see app.css). */
    view-transition-name: theme-menu;
    position: relative;
  }

  .btn.icon {
    width: 40px;
    height: 40px;
    color: var(--muted);
  }

  .btn.icon:hover,
  .btn.icon[aria-expanded="true"] {
    color: var(--text);
  }

  .menu {
    position: absolute;
    z-index: 20;
    top: calc(100% + 6px);
    right: 0;
    width: 260px;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: var(--radius-l);
    background: var(--surface-3);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
  }

  .label {
    padding: 8px 10px 6px;
  }

  [role="menuitemradio"] {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    text-align: left;
  }

  [role="menuitemradio"]:hover,
  [role="menuitemradio"]:focus-visible {
    background: var(--surface-4);
    outline: none;
  }

  .swatch {
    flex: none;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border-radius: var(--radius-s);
    background: var(--bg);
    box-shadow: inset 0 0 0 1px var(--surface-4);
  }

  .swatch span {
    width: 10px;
    height: 10px;
    background: var(--accent);
  }

  .text {
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .name {
    font-size: 14px;
    font-weight: 500;
    color: var(--text);
  }

  .note {
    font-size: 12px;
    color: var(--muted);
  }

  [aria-checked="true"] .name {
    color: var(--text-strong);
  }

  /* One lit cell marks the theme in use. */
  .mark {
    flex: none;
    width: 6px;
    height: 6px;
    margin-right: 4px;
    background: var(--accent);
  }
</style>
