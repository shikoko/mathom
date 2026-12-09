<script lang="ts">
  // Settings: how MATHOM looks, how it updates, and which version this is.
  import { onMount } from "svelte";
  import { api } from "../api";
  import { app } from "../app.svelte";
  import { ago } from "../format";
  import { THEMES, theme } from "../theme.svelte";
  import { isBeta, updates } from "../updates.svelte";

  const SOURCE = "https://github.com/shikoko/mathom";
  /** Opening Settings looks again when the last check is older than this. */
  const STALE = 10 * 60 * 1000;

  // Every half minute, so "checked just now" grows older while Settings is open.
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  // Once, as Settings opens.
  onMount(() => {
    if (updates.supported && !updates.checking && (updates.checkedAt === null || Date.now() - updates.checkedAt > STALE)) {
      void updates.check();
    }
  });

  type Action = { label: string; run: () => unknown; primary?: boolean };

  /** What the last check found, with the one thing to do about it. */
  const status = $derived.by((): { tone: "lit" | "quiet" | "failed"; title: string; detail: string | null; action: Action | null } => {
    const { available, checking, checkedAt, downloading, ready, restarting, error } = updates;
    const again = (label: string, run = () => updates.check()): Action => ({ label, run });
    if (app.preview) {
      return { tone: "quiet", title: "Updates come with the desktop app", detail: "This is the preview in a browser.", action: null };
    }
    if (!updates.supported) {
      return {
        tone: "quiet",
        title: "This copy doesn't update itself",
        detail: "Development builds, and Linux copies that aren't the AppImage, are updated by installing a new version.",
        action: null,
      };
    }
    if (restarting) return { tone: "lit", title: "Restarting…", detail: "Installing the new version", action: null };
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
        tone: "lit",
        title: `MATHOM ${available.version} is ready`,
        detail: "It installs when you restart, or when you quit.",
        action: { label: "Restart now", run: () => updates.restart(), primary: true },
      };
    }
    if (downloading && available) {
      return {
        tone: "lit",
        title: `Downloading MATHOM ${available.version}…`,
        detail: downloading.percent === null ? "Starting" : `${downloading.percent}%`,
        action: null,
      };
    }
    if (checking) return { tone: "quiet", title: "Checking for updates…", detail: "Asking MATHOM's GitHub releases", action: null };
    if (error) return { tone: "failed", title: "Couldn't check for updates", detail: error.message, action: again("Try again") };
    if (checkedAt) {
      return { tone: "quiet", title: "You're up to date", detail: `Checked ${ago(checkedAt, now)}`, action: again("Check again") };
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

<div class="screen">
  <div class="head">
    <h1>Settings</h1>
  </div>

  <section aria-labelledby="appearance">
    <h2 id="appearance" class="label">Theme</h2>
    <div class="themes" role="radiogroup" aria-labelledby="appearance">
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

  <section aria-labelledby="updates">
    <h2 id="updates" class="label">Updates</h2>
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

  <section aria-labelledby="about">
    <h2 id="about" class="label">About</h2>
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
</div>

<style>
  .screen {
    display: flex;
    flex-direction: column;
    gap: 28px;
    width: 100%;
    max-width: 760px;
    padding: 20px 24px 24px;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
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

  /* The status light: lit while there's something new, red when it went wrong. */
  .led {
    flex: none;
    width: 8px;
    height: 8px;
    background: var(--surface-5);
  }

  .lit .led {
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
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
