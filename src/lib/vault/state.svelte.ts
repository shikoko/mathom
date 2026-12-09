// The vault, as the UI sees it: whether it's set up and open, how long
// before it locks itself, and the two places an item can live.
//
// It closes when you leave it. Its screens are the vault, its item pages and
// its Settings page; going anywhere else locks it. While it's open, a clock
// runs down from the "lock after" setting and starts again whenever you use
// it, and the core locks it too if the window stops telling it it's in use.

import { api, type AttachmentKind, type Item, type ItemInput, type PickedFile, type VaultStatus } from "../api";
import { app } from "../app.svelte";
import { wordsFor } from "../platform";
import { go, paths, type Route } from "../router.svelte";

/** Where an item lives. Its page and its form work the same in either. */
export interface ItemSource {
  readonly vault: boolean;
  item(id: string): Promise<Item>;
  createItem(input: ItemInput): Promise<Item>;
  updateItem(id: string, input: ItemInput): Promise<Item>;
  deleteItem(id: string): Promise<void>;
  attach(itemId: string, kind: AttachmentKind, files: PickedFile[]): Promise<Item>;
  removeAttachment(id: string): Promise<Item>;
  openAttachment(id: string): Promise<void>;
  itemPath(id: string): string;
  editPath(id: string): string;
  /** Where an item page's back link goes, and what it says. */
  backPath: string;
  backName: string;
}

export const inLibrary: ItemSource = {
  vault: false,
  item: (id) => api.item(id),
  createItem: (input) => api.createItem(input),
  updateItem: (id, input) => api.updateItem(id, input),
  deleteItem: (id) => api.deleteItem(id),
  attach: (itemId, kind, files) => api.attach(itemId, kind, files),
  removeAttachment: (id) => api.removeAttachment(id),
  openAttachment: (id) => api.openAttachment(id),
  itemPath: paths.item,
  editPath: paths.edit,
  backPath: paths.items(),
  backName: "Items",
};

export const inVault: ItemSource = {
  vault: true,
  item: (id) => api.vaultItem(id),
  createItem: (input) => api.createVaultItem(input),
  updateItem: (id, input) => api.updateVaultItem(id, input),
  deleteItem: (id) => api.deleteVaultItem(id),
  attach: (itemId, kind, files) => api.attachToVault(itemId, kind, files),
  removeAttachment: (id) => api.removeVaultAttachment(id),
  openAttachment: (id) => api.openVaultAttachment(id),
  itemPath: paths.vaultItem,
  editPath: paths.vaultEdit,
  backPath: paths.vault(),
  backName: "Vault",
};

/** The screens that are part of the vault: leaving them locks it. */
export function insideVault(route: Route): boolean {
  return (
    route.name === "vault" ||
    route.name === "vault-item" ||
    route.name === "vault-add" ||
    route.name === "vault-edit" ||
    (route.name === "settings" && route.page === "vault")
  );
}

/** How each device way in the core reports is named, in its system's words. */
export const DEVICE_NAME: Record<NonNullable<VaultStatus["device"]>, string> = {
  windowsHello: wordsFor("windows").deviceUnlock!,
};

/** How often, at most, using the vault tells the core it's still in use. */
const TOUCH_EVERY_MS = 15_000;

class VaultState {
  status = $state<VaultStatus | null>(null);
  /** Seconds before it locks itself, while it's open. */
  left = $state(0);
  /** True while the vault is being opened, for the dial to turn. */
  opening = $state(false);
  private lastTouch = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  get open(): boolean {
    return !!this.status?.open;
  }

  get setUp(): boolean {
    return !!this.status?.setUp;
  }

  /** What this computer can open the vault with besides typing, when it's set up for it. */
  get device(): string | null {
    const status = this.status;
    if (!status?.device || !status.slots.includes("device")) return null;
    return DEVICE_NAME[status.device];
  }

  get lockAfter(): number {
    return (this.status?.settings.lockAfter ?? 5) * 60;
  }

  start() {
    void this.refresh();
    api.onVaultChanged(() => void this.refresh());
    for (const event of ["pointerdown", "keydown", "wheel"] as const) {
      window.addEventListener(event, () => this.used(), { passive: true, capture: true });
    }
  }

  async refresh() {
    try {
      const wasOpen = this.open;
      this.status = await api.vaultStatus();
      if (this.open && !wasOpen) this.began();
      if (!this.open && wasOpen) this.ended();
    } catch (error) {
      app.fail(error);
    }
  }

  /** Sets up the vault and opens it. Resolves with the recovery key. */
  async create(passphrase: string): Promise<string> {
    this.opening = true;
    try {
      const recovery = await api.createVault(passphrase);
      await this.refresh();
      return recovery;
    } finally {
      this.opening = false;
    }
  }

  async unlock(how: { passphrase: string } | { recoveryKey: string } | "device") {
    this.opening = true;
    try {
      const status = how === "device" ? await api.unlockVaultWithDevice() : await api.unlockVault(how);
      this.status = status;
      this.began();
    } finally {
      this.opening = false;
    }
  }

  async lock() {
    if (!this.open) return;
    try {
      await api.lockVault();
    } catch (error) {
      app.fail(error);
    }
    await this.refresh();
  }

  /** Takes a new status from a command that changed it. */
  set(status: VaultStatus) {
    const wasOpen = this.open;
    this.status = status;
    if (this.open && !wasOpen) this.began();
    if (!this.open && wasOpen) this.ended();
  }

  private began() {
    this.left = this.lockAfter;
    this.lastTouch = Date.now();
    this.timer ??= setInterval(() => this.tick(), 1000);
    app.changed();
  }

  private ended() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.left = 0;
    app.changed();
    // Whatever was showing from the vault goes; its door stays.
    const hash = location.hash;
    if (hash.startsWith("#/vault/")) go(paths.vault());
  }

  private tick() {
    if (!this.open) return;
    this.left = Math.max(0, this.left - 1);
    if (this.left === 0) void this.lock();
  }

  /** Someone's using the window: start the clock again. */
  private used() {
    if (!this.open) return;
    this.left = this.lockAfter;
    if (Date.now() - this.lastTouch > TOUCH_EVERY_MS) {
      this.lastTouch = Date.now();
      api.touchVault().catch(() => {});
    }
  }
}

export const vault = new VaultState();

/** Minutes and seconds, like 4:05. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
