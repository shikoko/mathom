// What the browser preview does in place of the system: theme files go
// through the browser's own download and file picker, and the window, its
// buttons and updates are the browser's, so those do nothing here.

import type { Api, KeyStore } from "../types";

/** Where the preview "keeps" keys: the system's store, or with `?keys=file` before the `#`, a file. */
export function previewKeyStore(): KeyStore {
  return new URLSearchParams(location.search).get("keys") === "file" ? "file" : "system";
}

type System = Pick<
  Api,
  | "setWindowLook"
  | "saveThemeFile"
  | "openThemeFile"
  | "appVersion"
  | "checkForUpdate"
  | "downloadUpdate"
  | "restartToUpdate"
  | "minimiseWindow"
  | "toggleMaximised"
  | "closeWindow"
  | "watchMaximised"
  | "placeMaximise"
  | "onMaximise"
  | "keyStore"
>;

const nothing = async () => {};

export const system: System = {
  // The browser has no window of its own to colour.
  setWindowLook: nothing,
  async saveThemeFile(name, text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = `${name}.mathom-theme.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return true;
  },
  openThemeFile() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.onchange = () => {
        const file = input.files?.[0];
        if (file) void file.text().then(resolve);
        else resolve(null);
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  },

  // A newer preview is a reload away.
  appVersion: async () => ({ version: "preview", canUpdate: false }),
  checkForUpdate: async () => null,
  downloadUpdate: nothing,
  restartToUpdate: nothing,

  minimiseWindow: nothing,
  toggleMaximised: nothing,
  closeWindow: nothing,
  watchMaximised: () => () => {},
  placeMaximise: nothing,
  onMaximise: () => () => {},

  async keyStore() {
    return previewKeyStore();
  },
};
