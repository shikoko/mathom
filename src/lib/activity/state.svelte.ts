// What AI apps changed, for the whole window: the list Activity shows, the
// toasts that tell you about a change as it lands, and undo. It loads again
// whenever another program changes the library.

import { api, type AiChange } from "../api";
import { app } from "../app.svelte";
import { fresh, undidText } from "./model";

/** Where the time Activity was last looked at is kept. */
const SEEN = "mathom.activity.seen";
/** How long a change's toast stays, unless the pointer is on it. */
const TOAST_FOR = 12_000;

class Activity {
  /** Changes in the last 30 days, newest first. */
  list = $state<AiChange[]>([]);
  /** Changes that just landed, first to last. */
  toasts = $state<AiChange[]>([]);
  /** Changes being undone, by id, and batches by theirs. */
  busy = $state<string[]>([]);
  private seen = $state<string | null>(null);
  /** The newest change already told about. */
  private known: string | null = null;
  private loaded = false;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Changes made since Activity was last opened, that still stand. */
  get unseen(): number {
    return this.list.filter((c) => !c.undone && (this.seen === null || c.madeAt > this.seen)).length;
  }

  start(): () => void {
    this.seen = localStorage.getItem(SEEN);
    void this.load();
    return api.onLibraryChanged(() => void this.load());
  }

  async load() {
    let list: AiChange[];
    try {
      list = await api.aiChanges();
    } catch {
      return;
    }
    // Ones made since the last look get a toast; at start, none do.
    if (this.loaded) for (const change of fresh(list, this.known)) this.toast(change);
    this.known = list[0]?.madeAt ?? this.known;
    this.loaded = true;
    this.list = list;
  }

  /** Activity is on screen: everything in it counts as seen. */
  look() {
    const newest = this.list[0]?.madeAt;
    if (!newest || (this.seen && this.seen >= newest)) return;
    this.seen = newest;
    localStorage.setItem(SEEN, newest);
  }

  private toast(change: AiChange) {
    this.toasts.push(change);
    this.hold(change.id, false);
  }

  /** Keeps a toast while the pointer is on it, and lets it go a while after. */
  hold(id: string, held: boolean) {
    clearTimeout(this.timers.get(id));
    if (!held) this.timers.set(id, setTimeout(() => this.dismiss(id), TOAST_FOR));
  }

  dismiss(id: string) {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  dismissAll() {
    for (const t of this.toasts) this.dismiss(t.id);
  }

  async undo(change: AiChange) {
    if (this.busy.includes(change.id)) return;
    this.busy.push(change.id);
    try {
      const undone = await api.undoAiChange(change.id);
      this.list = this.list.map((c) => (c.id === undone.id ? undone : c));
      this.dismiss(change.id);
      app.changed();
    } catch (error) {
      app.fail(error);
    } finally {
      this.busy = this.busy.filter((id) => id !== change.id);
    }
  }

  async undoBatch(batch: string) {
    if (this.busy.includes(batch)) return;
    this.busy.push(batch);
    try {
      const { undone, refused } = await api.undoAiBatch(batch);
      for (const t of this.toasts.filter((t) => t.batch === batch)) this.dismiss(t.id);
      app.toast(undidText(undone, refused));
      app.changed();
      await this.load();
    } catch (error) {
      app.fail(error);
    } finally {
      this.busy = this.busy.filter((id) => id !== batch);
    }
  }
}

export const activity = new Activity();
