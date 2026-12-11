// New versions of MATHOM, from its GitHub releases (src-tauri/src/updates.rs).
//
// A little after starting, and every six hours (unless that's turned off), MATHOM asks
// GitHub for the newest version, and downloads one as soon as it's found. It's installed
// when the person restarts for it, or when they quit. People who get beta versions are
// offered a new one with each change merged into develop.

import { api, errorMessage, type UpdateInfo } from "./api";

/** The first check after starting, and how often to check after that. */
const FIRST_CHECK = 5_000;
const CHECK_EVERY = 6 * 60 * 60 * 1000;

const AUTO_KEY = "mathom.updates.auto";
const BETA_KEY = "mathom.updates.beta";

/** What went wrong, and at which step. */
export interface UpdateError {
  step: "check" | "download" | "install";
  message: string;
}

/** A beta, like 0.2.0-beta.4. */
export const isBeta = (version: string | null | undefined) => Boolean(version && /-beta\./.test(version));

function read(key: string): boolean | null {
  try {
    const value = localStorage.getItem(key);
    return value === null ? null : value === "true";
  } catch {
    return null;
  }
}

function write(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Without storage the setting still applies; it just isn't remembered.
  }
}

class Updates {
  /** The version running, once known. */
  version = $state<string | null>(null);
  /** Whether this copy can update itself: not the browser preview, a development build, or
   *  a Linux copy that isn't an AppImage. */
  supported = $state(false);
  /** Look for new versions on their own. */
  auto = $state(read(AUTO_KEY) ?? true);
  /** Get betas too. Until it's chosen, a beta gets betas and a release doesn't. */
  beta = $state(read(BETA_KEY) ?? false);

  available = $state<UpdateInfo | null>(null);
  checking = $state(false);
  /** When the last check that worked finished (ms since the epoch). */
  checkedAt = $state<number | null>(null);
  /** Downloading it: how far, when the size is known. */
  downloading = $state<{ percent: number | null } | null>(null);
  ready = $state(false);
  restarting = $state(false);
  error = $state<UpdateError | null>(null);

  private timers: ReturnType<typeof setTimeout>[] = [];

  /** Learns the version and whether updates work here, then starts the automatic checks. */
  async start() {
    if (api.preview) return;
    try {
      const { version, canUpdate } = await api.appVersion();
      this.version = version;
      this.supported = canUpdate;
    } catch {
      return;
    }
    if (read(BETA_KEY) === null) this.beta = isBeta(this.version);
    this.schedule();
  }

  setAuto(on: boolean) {
    this.auto = on;
    write(AUTO_KEY, on);
    this.schedule();
  }

  /** Turning betas on or off looks again straight away. */
  setBeta(on: boolean) {
    this.beta = on;
    write(BETA_KEY, on);
    if (this.supported) void this.check();
  }

  private schedule() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    if (!this.auto || !this.supported) return;
    // Quietly: a failed background check just tries again later.
    this.timers.push(setTimeout(() => void this.check(), FIRST_CHECK));
    this.timers.push(setInterval(() => void this.check(), CHECK_EVERY));
  }

  async check() {
    if (!this.supported || this.checking) return;
    this.checking = true;
    try {
      const found = await api.checkForUpdate(this.beta);
      this.available = found;
      this.ready = Boolean(found?.ready);
      this.error = null;
      this.checkedAt = Date.now();
      // Downloading changes nothing yet, so it starts straight away.
      if (found && !found.ready) void this.download();
    } catch (error) {
      this.error = { step: "check", message: errorMessage(error) };
    } finally {
      this.checking = false;
    }
  }

  async download() {
    if (this.downloading) return;
    this.downloading = { percent: null };
    this.error = null;
    try {
      await api.downloadUpdate(({ downloaded, total }) => {
        this.downloading = { percent: total ? Math.min(100, Math.round((downloaded / total) * 100)) : null };
      });
      this.ready = true;
    } catch (error) {
      this.error = { step: "download", message: errorMessage(error) };
    } finally {
      this.downloading = null;
    }
  }

  /** Installs the downloaded update and starts the new version. */
  async restart() {
    this.restarting = true;
    this.error = null;
    try {
      // Only comes back if it failed: otherwise MATHOM restarts.
      await api.restartToUpdate();
    } catch (error) {
      this.error = { step: "install", message: errorMessage(error) };
    } finally {
      this.restarting = false;
    }
  }
}

export const updates = new Updates();
