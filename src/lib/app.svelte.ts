import { api, errorMessage } from "./api";

export interface Toast {
  id: number;
  text: string;
}

/** State the whole window shares. */
class AppState {
  /** Goes up after every change, so screens know to reload. */
  version = $state(0);
  toasts = $state<Toast[]>([]);
  /** The room the home screen is looking at, kept while moving around. */
  homeRoom = $state<string | null>(null);
  /** The level the home screen shows, for homes with more than one. */
  homeLevel = $state<string | null>(null);
  /** The floor plan is open for editing, so the top bar's search and Add item step back. */
  editingPlan = $state(false);
  readonly preview = api.preview;
  private nextToast = 1;

  changed() {
    this.version++;
  }

  toast(text: string) {
    const id = this.nextToast++;
    this.toasts.push({ id, text });
    setTimeout(() => this.dismiss(id), 6000);
  }

  dismiss(id: number) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  fail = (error: unknown) => {
    this.toast(errorMessage(error));
  };
}

export const app = new AppState();
