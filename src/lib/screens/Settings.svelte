<script lang="ts">
  // Settings: one page per subject (how MATHOM looks, how it updates, which
  // version this is), listed down the side with how each one is set.
  import { onMount } from "svelte";
  import { fly } from "svelte/transition";
  import { api } from "../api";
  import { app } from "../app.svelte";
  import AssistantPage from "../assistant/AssistantPage.svelte";
  import { assistant } from "../assistant/assistant.svelte";
  import Corners from "../components/Corners.svelte";
  import Icon from "../components/Icon.svelte";
  import { clickOutside } from "../controls";
  import { drawn } from "../motion";
  import { go, paths, router } from "../router.svelte";
  import RemindersPage from "../renewals/RemindersPage.svelte";
  import { renewals } from "../renewals/state.svelte";
  import UpdatesPage from "../settings/UpdatesPage.svelte";
  import { THEMES, theme, themeName } from "../theme.svelte";
  import { customThemes, describe, exportTheme, importTheme } from "../theming/custom.svelte";
  import { isBeta, updates } from "../updates.svelte";
  import VaultPage from "../vault/VaultPage.svelte";
  import { vault } from "../vault/state.svelte";

  /** The page to show, from the address: #/settings/<page>. */
  let { page = null }: { page?: string | null } = $props();

  /**
   * The pages, each with the word or two that says how it's set. Its light is
   * the accent when something's on (the assistant), or yellow when there's
   * news (a new version), as on its page.
   */
  const pages: { id: string; name: string; note: string; status: string; light: "on" | "news" | null }[] = $derived([
    {
      id: "appearance",
      name: "Appearance",
      note: "Theme and colours",
      status: themeName(theme.current),
      light: null,
    },
    {
      id: "assistant",
      name: "AI assistant",
      note: "Scans photos and receipts, and lets your AI apps look things up",
      status: assistant.settings ? assistant.summary : "",
      light: assistant.settings?.on ? "on" : null,
    },
    {
      id: "vault",
      name: "Vault",
      note: "Encrypted things, kept out of lists and search",
      status: !vault.status ? "" : !vault.setUp ? "Not set up" : vault.open ? "Open" : "Locked",
      light: vault.open ? "on" : null,
    },
    {
      id: "reminders",
      name: "Reminders",
      note: "When renewals remind you, and how",
      status: !renewals.settings ? "" : renewals.settings.notify ? `At ${renewals.settings.at}` : "Off",
      light: null,
    },
    {
      id: "updates",
      name: "Updates",
      note: "New versions, and whether to get betas",
      status: updates.ready && updates.available ? "Update ready" : updates.downloading ? "Downloading" : updates.beta ? "Beta" : "Stable",
      light: (updates.ready && updates.available) || updates.downloading ? "news" : null,
    },
    {
      id: "about",
      name: "About",
      note: "Version, licence and source",
      status: updates.version ?? (app.preview ? "Preview" : ""),
      light: null,
    },
  ]);

  /** An address that names no page opens the first one. */
  const here = $derived(pages.find((p) => p.id === page) ?? pages[0]);

  const SOURCE = "https://github.com/shikoko/mathom";
  /** Opening Settings looks again when the last check is older than this. */
  const STALE = 10 * 60 * 1000;

  // Once, as Settings opens. Everything else it shows is at hand, so the
  // change of screen goes on as soon as the assistant's settings are in.
  onMount(() => {
    if (assistant.settings) drawn();
    else assistant.load().then(drawn, drawn);
    void renewals.loadSettings().catch(() => {});
    if (updates.supported && !updates.checking && (updates.checkedAt === null || Date.now() - updates.checkedAt > STALE)) {
      void updates.check();
    }
  });

  /** Back to the screen Settings was opened from. */
  function close() {
    go(router.beforeSettings);
  }

  // The top bar's close button, and Escape, leave Settings.
  onMount(() => app.offerClose("Close settings", close));

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest("input:not([type=checkbox]), textarea, select")) return;
    event.preventDefault();
    // An open theme menu closes first.
    if (menu) menu = null;
    else close();
  }

  // Themes you made: the one whose menu is open, and whether it's asking
  // before deleting.
  let menu = $state<string | null>(null);
  let deleting = $state(false);

  function openMenu(id: string) {
    deleting = false;
    menu = menu === id ? null : id;
  }

  function duplicate(id: string) {
    menu = null;
    customThemes.duplicate(id);
  }

  function remove(id: string) {
    menu = null;
    customThemes.remove(id);
    theme.refresh();
  }

  async function exportMade(id: string) {
    menu = null;
    const made = customThemes.find(id);
    if (made) await exportTheme(made);
  }

  async function importMade() {
    const made = await importTheme();
    if (!made) return;
    customThemes.save(made);
    theme.set(made.id);
    app.toast(`Added ${made.name} to your themes.`);
  }
</script>

<svelte:window {onkeydown} />

<div class="screen">
  <aside class="side">
    <h1>Settings</h1>
    <nav class="list" aria-label="Settings">
      {#each pages as p (p.id)}
        <a href={paths.settings(p.id)} class="item" aria-current={here.id === p.id ? "page" : undefined}>
          {#if here.id === p.id}<Corners arm={9} />{/if}
          <span class="item-name">{p.name}</span>
          <span class="item-status mono {p.light ?? ''}">
            {#if p.light}<span class="dot" aria-hidden="true"></span>{/if}
            {p.status}
          </span>
        </a>
      {/each}
    </nav>
  </aside>

  {#key here.id}
    <div class="page" in:fly={{ y: 6, duration: 200 }}>
      <div class="head">
        <h2 class="title">{here.name}</h2>
        <p class="note">{here.note}</p>
      </div>

      {#if here.id === "appearance"}
        <section aria-labelledby="theme">
          <h3 id="theme" class="label">Theme</h3>
          <div class="themes" role="radiogroup" aria-labelledby="theme">
            {#each THEMES as t (t.id)}
              <button
                class="theme"
                role="radio"
                aria-checked={theme.current === t.id}
                onclick={() => theme.set(t.id)}
              >
                <!-- The swatch carries its own theme, so it shows that theme's colours. -->
                <span class="swatch" data-theme={t.id} aria-hidden="true">
                  <span class="cell"></span>
                  <span class="bars"><i></i><i></i></span>
                </span>
                <span class="name">
                  {t.name}
                  {#if theme.current === t.id}<span class="mark" aria-hidden="true"></span>{/if}
                </span>
                <span class="note">{t.note}</span>
              </button>
            {/each}
          </div>
        </section>

        <section aria-labelledby="yours">
          <div class="section-head">
            <h3 id="yours" class="label">Your themes</h3>
            <button class="link" onclick={importMade}>Import…</button>
          </div>
          <div class="themes" role="radiogroup" aria-labelledby="yours">
            {#each customThemes.list as t (t.id)}
              <div class="made">
                <button class="theme" role="radio" aria-checked={theme.current === t.id} onclick={() => theme.set(t.id)}>
                  <span class="swatch" data-theme={t.id} aria-hidden="true">
                    <span class="cell"></span>
                    <span class="bars"><i></i><i></i></span>
                  </span>
                  <span class="name">
                    <span class="text">{t.name}</span>
                    {#if theme.current === t.id}<span class="mark" aria-hidden="true"></span>{/if}
                  </span>
                  <span class="note">{describe(t)}</span>
                </button>
                <button
                  class="more"
                  title="More"
                  aria-label="More for {t.name}"
                  aria-haspopup="menu"
                  aria-expanded={menu === t.id}
                  onclick={() => openMenu(t.id)}
                >
                  <Icon name="more" size={16} />
                </button>
                {#if menu === t.id}
                  <div class="menu" role="menu" aria-label={t.name} {@attach clickOutside(() => (menu = null), ".made")}>
                    {#if deleting}
                      <p class="ask">Delete {t.name}?</p>
                      <div class="ask-buttons">
                        <button class="btn" onclick={() => (deleting = false)}>Keep it</button>
                        <button class="btn danger" onclick={() => remove(t.id)}>Delete</button>
                      </div>
                    {:else}
                      <button role="menuitem" onclick={() => go(paths.theme(t.id))}>Edit</button>
                      <button role="menuitem" onclick={() => duplicate(t.id)}>Duplicate</button>
                      <button role="menuitem" onclick={() => exportMade(t.id)}>Export file…</button>
                      <button role="menuitem" class="danger" onclick={() => (deleting = true)}>Delete…</button>
                    {/if}
                  </div>
                {/if}
              </div>
            {/each}
            <a class="theme new" href={paths.theme(null, theme.current)}>
              <span class="swatch plus" aria-hidden="true"><Icon name="plus" size={18} /></span>
              <span class="name">New theme</span>
              <span class="note">Starts from the one you're using</span>
            </a>
          </div>
        </section>
      {:else if here.id === "assistant"}
        <AssistantPage />
      {:else if here.id === "vault"}
        <VaultPage />
      {:else if here.id === "reminders"}
        <RemindersPage />
      {:else if here.id === "updates"}
        <UpdatesPage />
      {:else}
        <section aria-labelledby="version">
          <h3 id="version" class="label">Version</h3>
          <div class="card about">
            <p class="version">
              <span class="mono">{updates.version ? `Version ${updates.version}` : app.preview ? "Preview" : "Version unknown"}</span>
              {#if isBeta(updates.version)}<span class="beta mono">BETA</span>{/if}
            </p>
            <p class="muted">Free and open source, under the MIT licence. Copyright © 2026 Bogdan Roatis.</p>
            <div class="links">
              <button class="btn" onclick={() => api.openLink(SOURCE).catch(app.fail)}>Source code</button>
              <button class="btn" onclick={() => api.openLink(`${SOURCE}/releases`).catch(app.fail)}>Release notes</button>
            </div>
          </div>
        </section>
      {/if}
    </div>
  {/key}
</div>

<style>
  .screen {
    display: flex;
    align-items: flex-start;
    width: 100%;
  }

  h1 {
    padding: 0 12px;
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  /* The pages, down the side: the open one sits on a lighter surface with
     the dock's dotted corners, and each says how it's set in mono capitals. */
  .side {
    position: sticky;
    top: 0;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 22px;
    width: 236px;
    padding: 20px 0 24px 12px;
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .item {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border-radius: var(--radius);
    color: var(--muted);
  }

  .item:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  .item[aria-current="page"] {
    background: var(--surface-3);
    color: var(--text-strong);
  }

  .item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .item-name {
    font-size: 14px;
  }

  .item-status {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 14px;
    font-size: 10.5px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    color: var(--faint);
  }

  .item-status.on {
    --light: var(--accent);
  }

  .item-status.news {
    --light: var(--notice);
  }

  .item-status.on,
  .item-status.news {
    color: var(--light);
  }

  .dot {
    width: 6px;
    height: 6px;
    background: var(--light);
    box-shadow: 0 0 6px var(--light);
  }

  .page {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 28px;
    max-width: 760px;
    padding: 22px 24px 24px;
  }

  .title {
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-strong);
  }

  .head .note {
    margin-top: 4px;
    padding: 0;
    font-size: 13px;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 8px;
  }

  .theme {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 8px 12px;
    border: 0;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    text-align: left;
  }

  .theme:hover {
    background: var(--surface-3);
  }

  .theme[aria-checked="true"] {
    background: var(--surface-4);
  }

  /* A small picture of the theme: its background, a lit cell and two surfaces. */
  .swatch {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    height: 64px;
    margin-bottom: 8px;
    padding: 10px;
    border-radius: var(--radius);
    background: var(--bg);
  }

  .cell {
    width: 10px;
    height: 10px;
    background: var(--accent);
    box-shadow: 0 0 10px var(--accent);
  }

  .bars {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
  }

  .bars i {
    display: block;
    width: 56px;
    height: 8px;
    border-radius: 2px;
    background: var(--surface-3);
  }

  .bars i + i {
    width: 36px;
    background: var(--surface-4);
  }

  .name {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 4px;
    font-size: 14px;
    font-weight: 500;
    color: var(--text);
  }

  .theme[aria-checked="true"] .name {
    color: var(--text-strong);
  }

  .note {
    padding: 0 4px;
    font-size: 12px;
    color: var(--muted);
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 12px;
  }

  .link:hover {
    color: var(--text-strong);
  }

  .made {
    position: relative;
    display: flex;
  }

  .made .theme {
    flex: 1;
    min-width: 0;
  }

  .made .name {
    padding-right: 28px;
  }

  .made .text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .more {
    position: absolute;
    top: 78px;
    right: 6px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--muted);
  }

  .more:hover,
  .more[aria-expanded="true"] {
    background: var(--surface-5);
    color: var(--text-strong);
  }

  /* Opens under the theme, so it never sits on a tile of its own colour. */
  .menu {
    position: absolute;
    z-index: 5;
    top: calc(100% + 6px);
    right: 0;
    display: flex;
    flex-direction: column;
    min-width: 160px;
    padding: 4px;
    border-radius: var(--radius);
    background: var(--surface-4);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--shadow) 50%, transparent);
  }

  .menu [role="menuitem"] {
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--text);
    font-size: 13px;
    text-align: left;
  }

  .menu [role="menuitem"]:hover {
    background: var(--surface-5);
  }

  .menu .danger {
    color: var(--danger);
  }

  .ask {
    max-width: 200px;
    padding: 6px 8px 8px;
    font-size: 13px;
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }

  .ask-buttons {
    display: flex;
    gap: 4px;
  }

  .ask-buttons .btn {
    flex: 1;
    height: 30px;
    padding: 0 10px;
    font-size: 12px;
  }

  .theme.new {
    background: var(--surface-1);
    text-decoration: none;
  }

  .theme.new:hover {
    background: var(--surface-2);
  }

  .swatch.plus {
    justify-content: center;
    align-items: center;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--surface-3);
    color: var(--muted);
  }

  /* One lit cell marks the theme in use. */
  .mark {
    width: 6px;
    height: 6px;
    background: var(--accent);
  }

  .about {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;
    font-size: 13px;
  }

  .version {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    color: var(--text-strong);
  }

  .beta {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
    letter-spacing: var(--caps);
  }

  .links {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }

  .links .btn {
    background: var(--surface-3);
  }

  .links .btn:hover {
    background: var(--surface-4);
  }
</style>
