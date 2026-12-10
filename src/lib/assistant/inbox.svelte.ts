// The inbox as every screen sees it: the scans waiting to be checked, kept
// up to date as the assistant finishes them, and the photos being dragged
// over the window.

import { api, errorMessage, type Scan } from "../api";
import { app } from "../app.svelte";
import { go, paths as to } from "../router.svelte";
import { isModelFile } from "../scan/files";
import { assistant } from "./assistant.svelte";

/** What can be scanned, by file name. */
export const SCANNABLE = /\.(jpe?g|png|webp)$/i;

class Inbox {
  scans = $state<Scan[]>([]);
  loaded = $state(false);
  /** How many files are being dragged over the window, while they are. */
  dragging = $state<number | null>(null);
  private started = false;

  /** Scans still being looked at. */
  get scanning(): number {
    return this.scans.filter((s) => s.state === "scanning").length;
  }

  get count(): number {
    return this.scans.length;
  }

  /** Whether the top bar shows the inbox: when there's something in it, or the assistant is on. */
  get shown(): boolean {
    return this.count > 0 || !!assistant.settings?.on;
  }

  /** Loads the inbox and listens for scans finishing and for photos dropped on the window. */
  start() {
    if (this.started) return;
    this.started = true;
    void this.load();
    void assistant.load().catch(() => {});
    api.onScansChanged(() => void this.load());
    api.onFileDrop({
      // 3D scans are the house's to take (scan/drops.svelte.ts). In a
      // browser the names come only with the drop.
      over: (paths) => {
        if (assistant.settings?.on && (paths.length === 0 || !paths.every(isModelFile))) this.dragging = paths.length || 1;
      },
      leave: () => (this.dragging = null),
      drop: (paths) => {
        const was = this.dragging;
        this.dragging = null;
        if (was === null || paths.every(isModelFile)) return;
        void this.scan(paths.filter((p) => !isModelFile(p))).then((id) => id && go(to.inbox(id)));
      },
    });
  }

  async load() {
    try {
      this.scans = await api.scans();
    } catch (error) {
      app.fail(error);
    } finally {
      this.loaded = true;
    }
  }

  /** Scans photos; resolves with the first new scan's id, if any started. */
  async scan(paths: string[]): Promise<string | null> {
    const photos = paths.filter((p) => SCANNABLE.test(p));
    const others = paths.length - photos.length;
    if (photos.length === 0) {
      if (others) app.toast("The assistant can scan JPEG, PNG and WebP photos.");
      return null;
    }
    try {
      const started = await api.scanPhotos(photos);
      for (const problem of started.problems) app.toast(problem);
      if (others) app.toast(`Left out ${others === 1 ? "a file that isn't" : `${others} files that aren't`} a photo.`);
      await this.load();
      return started.scans[0]?.id ?? null;
    } catch (error) {
      app.toast(errorMessage(error));
      return null;
    }
  }

  /** Puts a changed scan in place. */
  put(scan: Scan) {
    this.scans = this.scans.map((s) => (s.id === scan.id ? scan : s));
  }

  drop(id: string) {
    this.scans = this.scans.filter((s) => s.id !== id);
  }
}

export const inbox = new Inbox();
