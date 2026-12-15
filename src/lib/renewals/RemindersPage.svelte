<script lang="ts">
  // Settings › Reminders: whether a reminder shows as a notification, the
  // time of day reminders come, and the days before a renewal's date to
  // remind again. How early the first one comes is set on each renewal.
  // Then what happens when MATHOM is closed: whether it keeps running in the
  // tray, starts when you sign in, and a calendar file for when it isn't.
  import { onMount } from "svelte";
  import { api, errorMessage } from "../api";
  import { app } from "../app.svelte";
  import { words } from "../platform";
  import "../settings/settings.css";
  import { renewals } from "./state.svelte";

  /** The days before the date that can remind again; 0 is the day itself. */
  const AGAIN = [14, 7, 3, 1, 0];
  const againName = (days: number) => (days === 0 ? "On the day" : days === 1 ? "The day before" : `${days} days before`);

  onMount(() => {
    void renewals.loadSettings().catch(app.fail);
    void renewals.loadSignIn();
  });

  const settings = $derived(renewals.settings);
  let testing = $state(false);
  let tested = $state<"sent" | string | null>(null);
  let saving = $state(false);
  let saved = $state<{ name: string } | { error: string } | null>(null);

  function toggleAgain(days: number) {
    if (!settings) return;
    const again = settings.again.includes(days) ? settings.again.filter((d) => d !== days) : [...settings.again, days];
    void renewals.setSettings({ again });
  }

  function setTime(value: string) {
    if (/^\d{2}:\d{2}$/.test(value)) void renewals.setSettings({ at: value });
  }

  async function test() {
    if (app.preview) {
      tested = "Notifications come with the desktop app: this is the preview in a browser.";
      return;
    }
    testing = true;
    try {
      await api.testReminder();
      tested = "sent";
    } catch (error) {
      tested = errorMessage(error);
    } finally {
      testing = false;
    }
  }

  async function saveCalendar() {
    if (app.preview) {
      saved = { error: "Calendar files are saved by the desktop app: this is the preview in a browser." };
      return;
    }
    saving = true;
    try {
      const name = await api.saveCalendar();
      if (name) saved = { name };
    } catch (error) {
      saved = { error: errorMessage(error) };
    } finally {
      saving = false;
    }
  }
</script>

{#if settings}
  <section class="settings-section" aria-labelledby="reminders-how">
    <h3 id="reminders-how" class="label">How they come</h3>
    <div class="card rows">
      <label class="row switch-row">
        <span class="text">
          <span>Show a notification</span>
          <span class="hint">
            {#if settings.keepRunning}
              When a renewal's reminder comes, while MATHOM runs. Any that came while it wasn't running show when it
              next starts.
            {:else}
              When a renewal's reminder comes, while MATHOM is open. Any that came while it was closed show when it
              next opens.
            {/if}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          checked={settings.notify}
          onchange={(e) => void renewals.setSettings({ notify: e.currentTarget.checked })}
        />
      </label>
      <div class="row">
        <span class="text">
          <span>Remind me at</span>
          <span class="hint">Reminders wait until this time of day.</span>
        </span>
        <input
          class="time mono"
          type="time"
          aria-label="Remind me at"
          value={settings.at}
          disabled={!settings.notify}
          onchange={(e) => setTime(e.currentTarget.value)}
        />
      </div>
      <div class="row {tested === 'sent' ? 'good' : tested ? 'failed' : ''}">
        <span class="text">
          <span>See that they get through</span>
          <span class="hint">
            {#if tested === "sent"}
              Sent. If nothing showed up, let MATHOM show notifications in {words.notificationSettings}.
            {:else if tested}
              {tested}
            {:else}
              Sends one now. If nothing shows up, let MATHOM show notifications in {words.notificationSettings}.
            {/if}
          </span>
        </span>
        <button class="btn" disabled={testing || !settings.notify} onclick={test}>Send a test</button>
      </div>
    </div>
  </section>

  <section class="settings-section" aria-labelledby="reminders-again">
    <h3 id="reminders-again" class="label">Remind me again</h3>
    <div class="card rows">
      <div class="row column">
        <span class="text">
          <span>After the first reminder</span>
          <span class="hint">
            The first comes as early as each renewal says, like 90 days before a passport ends. These come after it, until
            it's dealt with.
          </span>
        </span>
        <div class="days" role="group" aria-label="Remind me again">
          {#each AGAIN as days (days)}
            <button class="chip" aria-pressed={settings.again.includes(days)} onclick={() => toggleAgain(days)}>
              {againName(days)}
            </button>
          {/each}
        </div>
      </div>
    </div>
  </section>

  <section class="settings-section" aria-labelledby="reminders-closed">
    <h3 id="reminders-closed" class="label">When MATHOM is closed</h3>
    <div class="card rows">
      <label class="row switch-row">
        <span class="text">
          <span>Keep running in {words.tray}</span>
          <span class="hint">
            Closing the window leaves MATHOM running, so reminders still come. Its icon in {words.tray} opens it again or
            quits it.
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          checked={settings.keepRunning}
          onchange={(e) => void renewals.setSettings({ keepRunning: e.currentTarget.checked })}
        />
      </label>
      <label class="row switch-row">
        <span class="text">
          <span>Start when you {words.signIn}</span>
          <span class="hint">
            {#if settings.keepRunning}
              MATHOM starts quietly in {words.tray}, so reminders come from the moment you {words.signIn}.
            {:else}
              MATHOM opens when you {words.signIn}.
            {/if}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          checked={renewals.signIn ?? false}
          disabled={renewals.signIn === null}
          onchange={(e) => void renewals.setSignIn(e.currentTarget.checked)}
        />
      </label>
      <div class="row {saved && 'name' in saved ? 'good' : saved ? 'failed' : ''}">
        <span class="text">
          <span>Add them to your calendar</span>
          <span class="hint">
            {#if saved && "name" in saved}
              Saved {saved.name}. Open it with your calendar app to add every renewal.
            {:else if saved}
              {saved.error}
            {:else}
              A calendar file of every renewal's date, with its reminders. It's a copy, so save it again after changes.
            {/if}
          </span>
        </span>
        <button class="btn" disabled={saving} onclick={saveCalendar}>Save calendar file…</button>
      </div>
    </div>
  </section>
{/if}

<style>
  .row.column {
    flex-direction: column;
    align-items: stretch;
  }

  .time {
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-size: 14px;
  }

  .time:disabled {
    opacity: 0.5;
  }

  .days {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .days .chip {
    background: var(--surface-3);
  }

  .days .chip[aria-pressed="true"] {
    background: var(--accent-floor);
    color: var(--accent);
  }

  .good .hint {
    color: var(--ok);
  }

  .failed .hint {
    color: var(--danger);
  }
</style>
