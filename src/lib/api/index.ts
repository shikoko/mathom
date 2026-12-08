import type { Api } from "./types";

export type * from "./types";

/** Inside the desktop app Tauri injects its internals; in a plain browser it doesn't. */
const inApp = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// The browser preview is a separate chunk that the desktop app never loads.
export const api: Api = inApp
  ? (await import("./tauri")).tauriApi
  : (await import("./mock")).mockApi;

/** Turns whatever a command threw into a sentence for the user. */
export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
