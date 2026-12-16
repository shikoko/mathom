// Renewals as the screens share them: the list from the core, which one is
// open beside the board, and the things you do to one. The list loads as
// the app starts, again after every change anywhere (a warranty edited on
// its item counts), and again when the day changes, so every countdown and
// the Dock's count stay true.

import { api, type PickedFile, type ReminderSettings, type Renewal, type RenewalFile, type RenewalInput } from "../api";
import { app } from "../app.svelte";
import { isoDate } from "../format";
import { go, paths } from "../router.svelte";
import { byDate, dayFrom, needsYou } from "./model";

/** How long "Remind me later" puts reminders off. */
export const SNOOZE_DAYS = 7;

class Renewals {
  /** Null until the first load. */
  list = $state.raw<Renewal[] | null>(null);
  /** Today, as the countdowns count from it; it moves on at midnight. */
  today = $state(new Date());
  /** A renewal that was just dealt with, lit on the board for a moment. */
  lit = $state<string | null>(null);
  /** The add form is open, or the edit form for one. */
  form = $state<{ editing: Renewal | null } | null>(null);
  settings = $state<ReminderSettings | null>(null);
  /** The renewal files are being picked for or copied into. */
  adding = $state<string | null>(null);
  /** Whether MATHOM starts when you sign in; null until asked. */
  signIn = $state<boolean | null>(null);
  private started = false;

  /** Soonest first, with ones just dealt with after the rest. */
  get sorted(): Renewal[] {
    return byDate(this.list ?? [], this.today);
  }

  /** Overdue, or inside their reminder window: what the Dock counts. */
  get needing(): Renewal[] {
    return this.sorted.filter((r) => needsYou(r, this.today));
  }

  byId(id: string | null): Renewal | null {
    return this.list?.find((r) => r.id === id) ?? null;
  }

  start() {
    if (this.started) return;
    this.started = true;
    $effect.root(() => {
      $effect(() => {
        void app.version;
        void this.load();
      });
    });
    // Once a minute is plenty to notice midnight.
    setInterval(() => {
      const now = new Date();
      if (isoDate(now) === isoDate(this.today)) return;
      this.today = now;
      void this.load();
    }, 60_000);
    api.onOpenRenewals(() => go(paths.renewals()));
  }

  async load() {
    try {
      this.list = await api.renewals();
    } catch (error) {
      app.fail(error);
    }
  }

  /** After a change: every screen that shows renewals or warranties loads again. */
  private changed(id: string | null = null) {
    this.lit = id;
    app.changed();
  }

  /** Saves it, with `files` picked in the form copied in alongside. It's saved even if they can't be. */
  async save(input: RenewalInput, id: string | null, files: PickedFile[] = []): Promise<Renewal> {
    let saved = id ? await api.updateRenewal(id, input) : await api.createRenewal(input);
    if (files.length) {
      try {
        saved = await api.addRenewalFiles(saved.id, files);
      } catch (error) {
        app.fail(error);
      }
    }
    this.changed(saved.id);
    return saved;
  }

  /** Asks for files and copies them in with it (onto the item, for a warranty). */
  async addFiles(r: Renewal) {
    if (this.adding) return;
    this.adding = r.id;
    try {
      const picked = await api.pickFiles("file");
      if (picked.length) {
        await api.addRenewalFiles(r.id, picked);
        this.changed();
      }
    } catch (error) {
      app.fail(error);
    } finally {
      this.adding = null;
    }
  }

  async removeFile(r: Renewal, file: RenewalFile) {
    try {
      await api.removeRenewalFile(r.id, file.id);
      this.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  async openFile(r: Renewal, file: RenewalFile) {
    try {
      await api.openRenewalFile(r.id, file.id);
    } catch (error) {
      app.fail(error);
    }
  }

  async remove(r: Renewal) {
    await api.deleteRenewal(r.id);
    this.changed();
    app.toast(`Deleted ${r.name}.`);
  }

  /** Says it's dealt with. A repeating one moves on by itself; a one-off or a warranty takes `date`. */
  async renew(r: Renewal, date: string | null = null) {
    try {
      await api.renew(r.id, date);
      this.changed(r.id);
    } catch (error) {
      app.fail(error);
    }
  }

  /** Puts its reminders off for a week. */
  async snooze(r: Renewal) {
    try {
      await api.snoozeRenewal(r.id, dayFrom(SNOOZE_DAYS, this.today));
      this.changed(r.id);
    } catch (error) {
      app.fail(error);
    }
  }

  async loadSettings() {
    this.settings ??= await api.reminderSettings();
    return this.settings;
  }

  async setSettings(change: Partial<ReminderSettings>) {
    const current = await this.loadSettings();
    try {
      this.settings = await api.setReminderSettings({ ...current, ...change });
    } catch (error) {
      app.fail(error);
    }
  }

  async loadSignIn() {
    try {
      this.signIn ??= await api.startAtSignIn();
    } catch (error) {
      app.fail(error);
    }
  }

  async setSignIn(on: boolean) {
    try {
      this.signIn = await api.setStartAtSignIn(on);
    } catch (error) {
      app.fail(error);
    }
  }
}

export const renewals = new Renewals();
