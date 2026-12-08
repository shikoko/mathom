import { cubicInOut } from "svelte/easing";
import { Tween } from "svelte/motion";
import { api, errorMessage } from "./api";
import { DEFAULT_ORBIT, type Orbit, wrapAngle } from "./plan";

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
  /** How the house is turned. Every view of the house shares it, for as long as the app is open. */
  readonly orbit = new Tween<Orbit>({ ...DEFAULT_ORBIT }, { duration: 0 });
  readonly preview = api.preview;
  private nextToast = 1;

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
