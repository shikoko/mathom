// Backup, as the screens see it: how it's set and how the last one went,
// the copies kept, and the restore screen for bringing a library back on a
// computer that doesn't have it.

import { api, errorMessage, type BackupProgress, type BackupStatus, type Copy } from "../api";
import { app } from "../app.svelte";
import { clock, when } from "./words";

class Backup {
  status = $state<BackupStatus | null>(null);
  copies = $state<Copy[] | null>(null);
  /** The restore screen is open. */
  restoreOpen = $state(false);
  /** How a copy coming back is getting on. */
  bringing = $state<BackupProgress | null>(null);
  #stop: (() => void) | null = null;

  get on() {
    return !!this.status?.on;
  }

  get running() {
    return !!this.status?.progress;
  }

  /** As MATHOM starts: says if a copy was just put back. */
  async start() {
    this.listen();
    this.status = await api.backupStatus().catch(() => null);
    const restored = this.status?.restored;
    if (restored) app.toast(`Put back the copy from ${when(restored.made).toLowerCase()}.`);
  }

  /** Loads the status, and keeps it up to date from then on. */
  async load() {
    this.listen();
    this.status = await api.backupStatus();
    if (this.status.on) await this.loadCopies();
  }

  listen() {
    if (this.#stop) return;
    const stops = [
      api.onBackupChanged((status) => {
        // A copy may have been made, even one too quick to show progress.
        const finished = (!!this.status?.progress && !status.progress) || status.lastOk !== this.status?.lastOk;
        this.status = status;
        if (finished && status.on) void this.loadCopies();
      }),
      api.onRestoring((progress) => (this.bringing = progress)),
    ];
    this.#stop = () => stops.forEach((stop) => stop());
  }

  async loadCopies() {
    try {
      this.copies = await api.backupCopies();
    } catch {
      // The folder's out of reach: the status says why.
      this.copies = null;
    }
  }

  async backUpNow() {
    try {
      await api.backUpNow();
    } catch (error) {
      if (errorMessage(error) !== "Stopped.") app.fail(error);
    }
    this.status = await api.backupStatus();
    await this.loadCopies();
  }

  async change(changes: { every?: BackupStatus["every"]; models?: boolean }) {
    try {
      this.status = await api.setBackup(changes);
    } catch (error) {
      app.fail(error);
    }
  }

  /** The word or two under Backup in Settings' list, with its light. */
  get summary(): { text: string; light: "on" | "news" | null } {
    const s = this.status;
    if (!s) return { text: "", light: null };
    if (!s.on) return { text: "Not set up", light: null };
    if (s.progress) return { text: "Backing up", light: "on" };
    if (s.otherWriter || s.error) return { text: s.otherWriter ? "Two computers" : "Didn't go", light: "news" };
    return { text: s.lastOk ? `Backed up ${clock(s.lastOk)}` : "Waiting", light: "on" };
  }
}

export const backup = new Backup();
