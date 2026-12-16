<script lang="ts">
  import { app } from "../app.svelte";
  import { longToday } from "../format";
  import { frame } from "../frame";
  import { ariaShortcut, cap, shortcut } from "../platform";
  import { paths, router } from "../router.svelte";
  import Icon from "./Icon.svelte";
  import Logo from "./Logo.svelte";
  import { updates } from "../updates.svelte";
  import { inbox } from "../assistant/inbox.svelte";
  import VaultButton from "../vault/VaultButton.svelte";
  import ActivityButton from "../activity/ActivityButton.svelte";
  import { activity } from "../activity/state.svelte";
  import WindowControls from "./WindowControls.svelte";

  let { onAdd }: { onAdd: () => void } = $props();
  const today = longToday();
</script>

<!-- Without a system title bar, the top bar is where the window is dragged
     from: anywhere on it except its buttons and links. -->
<header class:overlay={frame === "overlay"} data-tauri-drag-region={frame === "system" ? undefined : "deep"}>
  <div class="left">
    <a href={paths.home()} class="logo"><Logo /></a>
    <span class="date">{today}</span>
    {#if app.preview}
      <span class="preview mono" title="Running in a browser with sample data. Changes are lost on reload.">PREVIEW</span>
    {/if}
  </div>
  <div class="right">
    {#if updates.ready && updates.available}
      <button
        class="btn update"
        onclick={() => void updates.restart()}
        disabled={updates.restarting}
        title="MATHOM {updates.available.version} is downloaded. Restarting installs it."
      >
        <span class="led" aria-hidden="true"></span>
        {updates.restarting ? "Restarting…" : "Restart to update"}
      </button>
    {/if}
    {#if activity.list.length && !app.editingPlan}<ActivityButton />{/if}
    {#if inbox.shown && !app.editingPlan}
      <a
        href={paths.inbox()}
        class="btn inbox"
        aria-current={router.current.name === "inbox" ? "page" : undefined}
        title={inbox.scanning ? `Scanning ${inbox.scanning} photo${inbox.scanning === 1 ? "" : "s"}` : "Photos the assistant scanned"}
      >
        <span class="led" class:looking={inbox.scanning > 0} class:idle={inbox.count === 0} aria-hidden="true"></span>
        Inbox
        {#if inbox.count}<span class="mono count">{inbox.count}</span>{/if}
      </a>
    {/if}
    {#if !app.editingPlan}<VaultButton />{/if}
    <a
      href={paths.settings()}
      class="btn icon settings"
      data-morph="beside-pill"
      title="Settings"
      aria-label="Settings"
      aria-current={router.current.name === "settings" || router.current.name === "theme" ? "page" : undefined}
    >
      <Icon name="settings" />
    </a>
    <!-- A screen or mode with a close button has the top bar to itself: search
         and Add item step back for it. -->
    {#if router.current.name !== "search" && !app.closer}
      <a
        href={paths.search()}
        class="find"
        data-morph="pill"
        title="Search (/ or {shortcut(['mod', 'K'])})"
        aria-keyshortcuts="/ {ariaShortcut(['mod', 'K'])}"
      >
        <Icon name="search" size={15} stroke={2} />
        <span>Where did I put…</span>
        <kbd class="mono">/</kbd>
      </a>
    {/if}
    {#if router.current.name !== "add" && router.current.name !== "edit" && !app.closer}
      <button class="btn primary" onclick={onAdd} title="Add item ({shortcut(['mod', 'N'])})" aria-keyshortcuts={ariaShortcut(["mod", "N"])}
        >Add item</button
      >
    {/if}
    {#if app.closer}
      {@const closer = app.closer}
      <!-- Closes the screen or mode that's open, not the window, and says
           Escape does the same. -->
      <button
        class="btn close-screen"
        onclick={() => closer.close()}
        class:done={!!closer.done}
        title="{closer.label} ({shortcut(['esc'])})"
        aria-label={closer.done ?? closer.label}
        aria-keyshortcuts={ariaShortcut(["esc"])}
      >
        {#if closer.done}<Icon name="check" size={16} stroke={2} />{closer.done}{:else}<Icon name="close" size={14} stroke={2} />{/if}
        <kbd class="mono" aria-hidden="true">{cap("esc")}</kbd>
      </button>
    {/if}
    {#if frame === "drawn"}
      <WindowControls />
    {/if}
  </div>
</header>

<style>
  header {
    /* Stays put while the screen under it changes (see transitions.css). */
    view-transition-name: top-bar;
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
    align-items: center;
    min-height: 44px;
    padding: 20px 24px 0;
  }

  /* Room for the traffic lights, which sit in line with the logo. */
  header.overlay {
    padding-left: 96px;
  }

  .left,
  .right {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .right {
    gap: 8px;
  }

  .logo {
    display: flex;
    padding: 4px 0;
  }

  .date {
    font-size: 14px;
    color: var(--muted);
  }

  .preview {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    color: var(--faint);
    font-size: 11px;
    letter-spacing: var(--caps);
  }

  .find {
    view-transition-name: search-box;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 260px;
    height: 40px;
    padding: 0 10px 0 12px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--faint);
    font-size: 14px;
  }

  .find:hover {
    background: var(--surface-3);
  }

  .find :global(svg) {
    color: var(--muted);
  }

  .find span {
    flex: 1;
  }

  .inbox {
    view-transition-name: inbox-button;
    height: 40px;
    gap: 10px;
    background: transparent;
    color: var(--text-2);
  }

  .inbox:hover {
    background: var(--surface-2);
  }

  .inbox[aria-current="page"] {
    background: var(--surface-2);
    color: var(--text-strong);
  }

  .inbox .led {
    width: 6px;
    height: 6px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .inbox .led.idle {
    background: var(--surface-5);
    box-shadow: none;
  }

  .inbox .led.looking {
    animation: blink 0.6s steps(2) infinite;
  }

  @keyframes blink {
    50% {
      opacity: 0.2;
    }
  }

  .inbox .count {
    padding: 1px 6px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
  }

  .settings {
    /* Slides over when the search pill beside it comes and goes (see transitions.css). */
    view-transition-name: settings-button;
    width: 40px;
    height: 40px;
    background: transparent;
    color: var(--muted);
  }

  .settings:hover,
  .settings[aria-current="page"] {
    color: var(--text);
  }

  .settings[aria-current="page"] {
    background: var(--surface-2);
  }

  .update {
    height: 40px;
    color: var(--text-strong);
  }

  /* One lit cell: something's waiting for you. */
  .update .led {
    width: 6px;
    height: 6px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .close-screen {
    gap: 8px;
    height: 40px;
    padding: 0 8px 0 12px;
    color: var(--text);
  }

  .close-screen:hover {
    color: var(--text-strong);
  }

  /* Finishing something, like editing the plan: a tick and the word. */
  .close-screen.done {
    gap: 10px;
    padding-left: 14px;
    background: var(--surface-2);
    color: var(--text-strong);
    font-weight: 500;
  }

  .close-screen kbd {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  kbd {
    padding: 1px 6px;
    border-radius: var(--radius-s);
    background: var(--surface-4);
    color: var(--muted);
    font-size: 11px;
  }
</style>
