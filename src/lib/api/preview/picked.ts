// Files picked in the browser preview, with the browser's own file picker.

import type { AttachmentKind } from "../types";

/** Files picked in the preview, by the URL handed out for them. */
export const picked = new Map<string, File>();

export function pickFiles(kind: AttachmentKind): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    if (kind === "photo") input.accept = "image/*";
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}
