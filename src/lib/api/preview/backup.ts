// Backup in the browser preview: nothing leaves the browser. A backup plays
// out over a few seconds so its screens can be filmed, with copies counted
// back from now as the core keeps them (crates/core/src/copies). `?backup`
// before the `#` starts with it set up; `&two` adds another computer that
// backs up the same library; `&restored` has a copy just put back.

import type { Api, BackupProgress, BackupStatus, Copy, CopyKept } from "../types";
import { previewKeyStore } from "./system";

type BackupCalls = Pick<
  Api,
  | "backupStatus"
  | "backupPlaces"
  | "pickFolder"
  | "setUpBackup"
  | "startBackup"
  | "setBackup"
  | "setBackupPassphrase"
  | "backUpHereInstead"
  | "turnOffBackup"
  | "forgetRestored"
  | "backUpNow"
  | "stopBackup"
  | "backupCopies"
  | "putBackCopy"
  | "findBackups"
  | "openBackup"
  | "restoreBackup"
  | "onBackupChanged"
  | "onRestoring"
>;

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FOLDER = "/home/you/Dropbox";
const RECOVERY = "7KQ2-M9XA-4TRP-2HVN-C6JB-8LFZ-QW3D-R5NE";

function copy(ago: number, kept: CopyKept | null, items: number, added: number): Copy {
  const made = new Date(Date.now() - ago).toISOString();
  return {
    id: `${made}-preview`,
    made,
    computer: "This computer",
    mine: true,
    counts: { items: 84, renewals: 16, files: 212 },
    changes: { items, filesAdded: added, filesRemoved: 0, first: false },
    bytes: 1_310_000_000,
    kept,
  };
}

function standInCopies(): Copy[] {
  return [
    copy(2 * HOUR, "latest", 1, 3),
    copy(5 * HOUR, "recent", 2, 0),
    copy(9 * HOUR, "recent", 0, 1),
    ...Array.from({ length: 6 }, (_, n) => copy((n + 1) * DAY + 3 * HOUR, "day", (n * 3) % 5, n % 3)),
    ...Array.from({ length: 3 }, (_, n) => copy((14 + n * 7) * DAY, "week", 4, 2)),
    ...Array.from({ length: 4 }, (_, n) => copy((45 + n * 30) * DAY, "month", 6, 5)),
  ];
}

const on = params.has("backup");
let copies: Copy[] = on ? standInCopies() : [];
const status: BackupStatus = {
  on,
  folder: on ? FOLDER : null,
  service: on ? "Dropbox" : null,
  every: "hour",
  models: true,
  keyStore: on ? "system" : null,
  lastOk: copies[0]?.made ?? null,
  error: null,
  next: on ? new Date(Date.now() + HOUR - 2 * HOUR).toISOString() : null,
  progress: null,
  otherWriter: params.has("two") ? { computer: "laptop", name: "Laptop", since: new Date(Date.now() - 6 * DAY).toISOString() } : null,
  computer: "Desk PC",
  restored: params.has("restored")
    ? { library: "lib", copy: "c", made: new Date(Date.now() - DAY).toISOString(), computer: "Laptop", from: FOLDER, newComputer: false }
    : null,
};

const listeners = new Set<(status: BackupStatus) => void>();
const restoring = new Set<(progress: BackupProgress) => void>();
let stopped = false;
const tell = () => listeners.forEach((l) => l(structuredClone(status)));

/** Plays files going into the backup, or coming back from it. */
function play(seconds: number, step: (p: BackupProgress) => void): Promise<boolean> {
  const files = ["library", "files/0193b2c4/front.jpg", "files/0193b2c4/receipt.pdf", "files/0193c4a1/label.jpg", "models/office/room.usdz"];
  const of = 1_310_000_000;
  const start = performance.now();
  stopped = false;
  return new Promise((resolve) => {
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / (seconds * 1000));
      step({ done: Math.round(t * of), of, file: files[Math.min(files.length - 1, Math.floor(t * files.length))], sent: Math.round(t * 14) });
      if (stopped) resolve(false);
      else if (t < 1) setTimeout(tick, 80);
      else resolve(true);
    };
    tick();
  });
}

async function backUp(): Promise<Copy | null> {
  if (status.progress) throw "A backup is already running.";
  const done = await play(copies.length ? 3 : 4.5, (p) => {
    status.progress = p;
    tell();
  });
  status.progress = null;
  if (!done) {
    tell();
    throw "Stopped.";
  }
  const made = copy(0, "latest", copies.length ? 1 : 84, copies.length ? 3 : 212);
  if (!copies.length) made.changes.first = true;
  copies = [made, ...copies.map((c) => (c.kept === "latest" ? { ...c, kept: "recent" as const } : c))];
  status.lastOk = made.made;
  status.next = new Date(Date.now() + (status.every === "day" ? DAY : HOUR)).toISOString();
  status.error = null;
  tell();
  return made;
}

export const backupCalls: BackupCalls = {
  backupStatus: async () => structuredClone(status),
  backupPlaces: async () => [
    { name: "Dropbox", path: FOLDER, cloud: true },
    { name: "BACKUP", path: "/media/you/BACKUP", cloud: false },
  ],
  pickFolder: async () => "/home/you/Backups",
  async setUpBackup(folder, passphrase) {
    if ([...passphrase].length < 8) throw "Use at least 8 characters. A few words work well.";
    status.folder = folder;
    status.service = folder.startsWith(FOLDER) ? "Dropbox" : null;
    status.keyStore = previewKeyStore();
    return { recoveryKey: RECOVERY, carriedOn: false, keyStore: status.keyStore };
  },
  async startBackup(every, models) {
    Object.assign(status, { on: true, every, models, otherWriter: null });
    setTimeout(() => void backUp().catch(() => {}), 300);
    return structuredClone(status);
  },
  async setBackup(changes) {
    Object.assign(status, changes);
    tell();
    return structuredClone(status);
  },
  async setBackupPassphrase(passphrase) {
    if ([...passphrase].length < 8) throw "Use at least 8 characters. A few words work well.";
  },
  async backUpHereInstead() {
    status.otherWriter = null;
    setTimeout(() => void backUp().catch(() => {}), 300);
    return structuredClone(status);
  },
  async turnOffBackup() {
    Object.assign(status, { on: false, folder: null, service: null, keyStore: null, lastOk: null, next: null, otherWriter: null });
    copies = [];
    tell();
    return structuredClone(status);
  },
  forgetRestored: async () => void (status.restored = null),
  backUpNow: backUp,
  stopBackup: async () => void (stopped = true),
  backupCopies: async () => structuredClone(copies),
  async putBackCopy() {
    await backUp().catch(() => null);
    await play(2.5, (p) => restoring.forEach((l) => l(p)));
    location.reload();
  },
  async findBackups(folder) {
    if (!folder.includes("Dropbox") && !folder.includes("Backups")) throw `There's no MATHOM backup in ${folder}.`;
    const newest = standInCopies()[0].made;
    return [{ dir: `${folder}/MATHOM/lib`, library: "lib", made: "2026-09-02T10:00:00.000Z", newest, copies: 16, computers: ["Desk PC"] }];
  },
  async openBackup(_dir, how) {
    const typed = "passphrase" in how ? how.passphrase : how.recoveryKey;
    if (typed.length < 8) throw "That passphrase doesn't open this backup.";
    return standInCopies().map((c) => ({ ...c, mine: false, computer: "Desk PC" }));
  },
  async restoreBackup() {
    await play(3.5, (p) => restoring.forEach((l) => l(p)));
    location.replace(location.href.replace(/([?&])empty&?/, "$1").replace(/[?&]$/, "").replace("?#", "#"));
  },
  onBackupChanged(callback) {
    listeners.add(callback);
    return () => listeners.delete(callback);
  },
  onRestoring(callback) {
    restoring.add(callback);
    return () => restoring.delete(callback);
  },
};
