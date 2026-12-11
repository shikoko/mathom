import { cubicInOut } from "svelte/easing";
import { Tween } from "svelte/motion";
import { api, errorMessage } from "./api";
import { DEFAULT_ORBIT, type Orbit, wrapAngle } from "./plan";

/** Closes the screen or mode that's open, like Settings or the plan editor. */
export interface Closer {
  /** What closing does, like "Close settings". */
  label: string;
  close: () => void;
  /** A word for the button when closing finishes something, like "Done", shown with a tick. */
  done?: string;
}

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
  /** The floor plan is open for editing, so the shortcuts for search and Add item are off. */
  editingPlan = $state(false);
  /** What the top bar's close button closes, while a screen or mode offers one. */
  closer = $state.raw<Closer | null>(null);
  /** How the house is turned. Every view of the house shares it, for as long as the app is open. */
  readonly orbit = new Tween<Orbit>({ ...DEFAULT_ORBIT }, { duration: 0 });
  readonly preview = api.preview;
  private nextToast = 1;
  private toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

  /** Whether the house has been turned away from the usual view. */
  get orbited(): boolean {
    const { spin, tilt } = this.orbit.target;
    return Math.abs(wrapAngle(spin - DEFAULT_ORBIT.spin)) > 0.5 || Math.abs(tilt - DEFAULT_ORBIT.tilt) > 0.5;
  }

  /** Turns the house back to the usual view, the short way round. */
  resetOrbit() {
    const { spin } = this.orbit.current;
    const back = { spin: spin + wrapAngle(DEFAULT_ORBIT.spin - spin), tilt: DEFAULT_ORBIT.tilt };
    void this.orbit.set(back, { duration: 600, easing: cubicInOut });
  }

  /**
   * Puts a close button in the top bar that runs `close`, for a screen or
   * mode you leave when you're done with it. The returned function takes it
   * away again, unless something else has offered one since.
   */
  offerClose(label: string, close: () => void, done?: string): () => void {
    const closer = { label, close, done };
    this.closer = closer;
    return () => {
      if (this.closer === closer) this.closer = null;
    };
  }

  changed() {
    this.version++;
  }

  /** Shows a message for a while. One that's showing already stays once, for a while longer. */
  toast(text: string) {
    const shown = this.toasts.find((t) => t.text === text);
    const id = shown?.id ?? this.nextToast++;
    if (!shown) this.toasts.push({ id, text });
    clearTimeout(this.toastTimers.get(id));
    this.toastTimers.set(id, setTimeout(() => this.dismiss(id), 6000));
  }

  dismiss(id: number) {
    clearTimeout(this.toastTimers.get(id));
    this.toastTimers.delete(id);
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  fail = (error: unknown) => {
    this.toast(errorMessage(error));
  };
}

export const app = new AppState();
