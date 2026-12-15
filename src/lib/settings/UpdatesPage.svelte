<script lang="ts">
  // Settings › Updates: what the last check for a new version found, with
  // the one thing to do about it, and how MATHOM looks for new versions.
  import { app } from "../app.svelte";
  import { ago } from "../format";
  import { os, words } from "../platform";
  import { renewals } from "../renewals/state.svelte";
  import { updates } from "../updates.svelte";
  import "./settings.css";

  // Every half minute, so "checked just now" grows older while it's open.
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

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
        // Closing the window doesn't quit MATHOM while it keeps running for reminders.
        detail: renewals.settings?.keepRunning
          ? `It installs when you restart, or when you quit MATHOM from its icon in ${words.tray}.`
          : `It installs when you restart, or when you ${words.quit}.`,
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

<section class="settings-section" aria-labelledby="update-status">
  <h3 id="update-status" class="label">Status</h3>
  <div class="card rows">
    <div class="row {status.tone}" role="status">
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

<section class="settings-section" aria-labelledby="update-how">
  <h3 id="update-how" class="label">How it updates</h3>
  <div class="card rows">
    {#each switches as s (s.label)}
      <label class="row switch-row">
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
