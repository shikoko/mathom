<script lang="ts">
  // Settings: one page per subject (how MATHOM looks, how it updates, which
  // version this is), listed down the side with how each one is set.
  import { onMount } from "svelte";
  import { fly } from "svelte/transition";
  import { api, errorMessage } from "../api";
  import { app } from "../app.svelte";
  import AssistantPage from "../assistant/AssistantPage.svelte";
  import { assistant } from "../assistant/assistant.svelte";
  import Corners from "../components/Corners.svelte";
  import Icon from "../components/Icon.svelte";
  import { ago } from "../format";
  import { drawn } from "../motion";
  import { os, words } from "../platform";
  import { go, paths, router } from "../router.svelte";
  import { THEMES, theme, themeName } from "../theme.svelte";
  import { customThemes, describe, fromFile, toFile } from "../theming/custom.svelte";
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

  // Every half minute, so "checked just now" grows older while Settings is open.
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  // Once, as Settings opens. Everything else it shows is at hand, so the
  // change of screen goes on as soon as the assistant's settings are in.
  onMount(() => {
    if (assistant.settings) drawn();
    else assistant.load().then(drawn, drawn);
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

  function outsideMenu(event: MouseEvent) {
    // The path the click took, since what was clicked may be gone by now.
    const inside = event.composedPath().some((el) => el instanceof HTMLElement && el.classList.contains("made"));
    if (menu && !inside) menu = null;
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

  async function exportTheme(id: string) {
    menu = null;
    const made = customThemes.find(id);
    if (!made) return;
    try {
      if (await api.saveThemeFile(made.name, toFile(made))) app.toast(`Saved ${made.name} as a file.`);
    } catch (error) {
      app.toast(errorMessage(error));
    }
  }

  async function importTheme() {
    try {
      const text = await api.openThemeFile();
      if (text === null) return;
      const made = fromFile(text);
      customThemes.save(made);
      theme.set(made.id);
      app.toast(`Added ${made.name} to your themes.`);
    } catch (error) {
      app.toast(errorMessage(error));
    }
  }

  type Action = { label: string; run: () => unknown; primary?: boolean };

  /** What the last check found, with the one thing to do about it. */
  const status = $derived.by((): { tone: "new" | "quiet" | "good" | "failed"; title: string; detail: string | null; action: Action | null } => {
    const { available, checking, checkedAt, downloading, ready, restarting, error } = updates;
    const again = (label: string, run = () => updates.check()): Action => ({ label, run });
    if (app.preview) {
      return { tone: "quiet", title: "Updates come with the desktop app", detail: "This is the preview in a browser.", action: null };
    }
    if (!updates.supported) {
      return {
        tone: "quiet",
        title: "This copy doesn't update itself",
        detail:
          os === "linux"
            ? "Development builds, and copies that aren't the AppImage, are updated by installing a new version."
            : "Development builds are updated by installing a new version.",
        action: null,
      };
    }
    if (restarting) return { tone: "new", title: "Restarting…", detail: "Installing the new version", action: null };
    if (error && error.step !== "check") {
      return {
        tone: "failed",
        title: error.step === "download" ? "Couldn't download the update" : "Couldn't install the update",
        detail: error.message,
        action: again("Try again", error.step === "download" ? () => updates.download() : () => updates.restart()),
      };
    }
    if (ready && available) {
      return {
        tone: "new",
        title: `MATHOM ${available.version} is ready`,
        detail: `It installs when you restart, or when you ${words.quit}.`,
        action: { label: "Restart now", run: () => updates.restart(), primary: true },
      };
    }
    if (downloading && available) {
      return {
        tone: "new",
        title: `Downloading MATHOM ${available.version}…`,
        detail: downloading.percent === null ? "Starting" : `${downloading.percent}%`,
        action: null,
      };
    }
    if (checking) return { tone: "quiet", title: "Checking for updates…", detail: "Asking MATHOM's GitHub releases", action: null };
    if (error) return { tone: "failed", title: "Couldn't check for updates", detail: error.message, action: again("Try again") };
    if (checkedAt) {
      return { tone: "good", title: "You're up to date", detail: `Checked ${ago(checkedAt, now)}`, action: again("Check again") };
    }
    return { tone: "quiet", title: "Updates come from MATHOM's GitHub releases", detail: null, action: again("Check for updates") };
  });

  const switches = $derived([
    {
      label: "Check for updates automatically",
      hint: "Shortly after MATHOM starts, and every six hours. It only asks GitHub for the newest version: nothing about your library is sent.",
      on: updates.auto,
      set: (on: boolean) => updates.setAuto(on),
    },
    {
      label: "Get beta versions",
      hint: updates.beta
        ? "A new version with each change, before it's released. Turning this off keeps the version you have until a release is newer."
        : "Try what's coming: a new version with each change, before it's released. It may have rough edges.",
      on: updates.beta,
      set: (on: boolean) => updates.setBeta(on),
    },
  ]);
</script>

<svelte:window {onkeydown} onclick={outsideMenu} />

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
            <button class="link" onclick={importTheme}>Import…</button>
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
                  <div class="menu" role="menu" aria-label={t.name}>
                    {#if deleting}
                      <p class="ask">Delete {t.name}?</p>
                      <div class="ask-buttons">
                        <button class="btn" onclick={() => (deleting = false)}>Keep it</button>
                        <button class="btn danger" onclick={() => remove(t.id)}>Delete</button>
                      </div>
                    {:else}
                      <button role="menuitem" onclick={() => go(paths.theme(t.id))}>Edit</button>
                      <button role="menuitem" onclick={() => duplicate(t.id)}>Duplicate</button>
                      <button role="menuitem" onclick={() => exportTheme(t.id)}>Export file…</button>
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
      {:else if here.id === "updates"}
        <section aria-labelledby="update-status">
          <h3 id="update-status" class="label">Status</h3>
          <div class="card rows">
            <div class="status {status.tone}" role="status">
              <span class="led" aria-hidden="true"></span>
              <span class="text">
                <strong>{status.title}</strong>
                {#if status.detail}<span>{status.detail}</span>{/if}
              </span>
              {#if status.action}
                {@const action = status.action}
                <button class="btn" class:primary={action.primary} onclick={() => void action.run()} disabled={updates.checking}>
                  {action.label}
                </button>
              {/if}
            </div>
          </div>
        </section>

        <section aria-labelledby="update-how">
          <h3 id="update-how" class="label">How it updates</h3>
          <div class="card rows">
            {#each switches as s (s.label)}
              <label class="switch-row">
                <span class="text">
                  <span>{s.label}</span>
                  <span class="hint">{s.hint}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  class="switch"
                  checked={s.on}
                  disabled={app.preview}
                  onchange={(e) => s.set(e.currentTarget.checked)}
                />
              </label>
            {/each}
          </div>
        </section>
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
    letter-spacing: 0.08em;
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

  .rows {
    display: flex;
    flex-direction: column;
    padding: 4px 0;
  }

  .rows > * + * {
    box-shadow: 0 -1px 0 var(--surface-1);
  }

  .status,
  .switch-row {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 64px;
    padding: 12px 16px;
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
    color: var(--text);
  }

  .text strong {
    font-weight: 500;
    color: var(--text-strong);
  }

  .text > span:not(:first-child),
  .hint {
    font-size: 12px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  /* The status light: yellow while there's a new version, green when you're
     up to date, red when it went wrong. */
  .led {
    flex: none;
    width: 8px;
    height: 8px;
    background: var(--surface-5);
  }

  .new .led {
    background: var(--notice);
    box-shadow: 0 0 8px var(--notice);
  }

  .good .led {
    background: var(--ok);
    box-shadow: 0 0 8px var(--ok);
  }

  .failed .led {
    background: var(--danger);
  }

  .switch-row {
    cursor: pointer;
  }

  .switch {
    appearance: none;
    flex: none;
    position: relative;
    width: 40px;
    height: 22px;
    margin: 0;
    border-radius: var(--radius-s);
    background: var(--surface-4);
    cursor: pointer;
    transition: background 160ms ease;
  }

  .switch::after {
    content: "";
    position: absolute;
    top: 4px;
    left: 4px;
    width: 14px;
    height: 14px;
    border-radius: 2px;
    background: var(--muted);
    transition:
      transform 160ms ease,
      background 160ms ease;
  }

  .switch:checked {
    background: var(--accent-floor);
  }

  .switch:checked::after {
    transform: translateX(18px);
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .switch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .switch:disabled {
    opacity: 0.5;
    cursor: default;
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
    letter-spacing: 0.06em;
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
