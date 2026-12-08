import { api, errorMessage, type Item } from "./api";

export interface Toast {
  id: number;
  text: string;
}

interface Editor {
  open: boolean;
  item: Item | null;
  placeId: string | null;
}

/** State the whole window shares. */
class AppState {
  /** Goes up after every change, so screens know to reload. */
  version = $state(0);
  editor = $state<Editor>({ open: false, item: null, placeId: null });
  toasts = $state<Toast[]>([]);
  /** The room the home screen is looking at, kept while moving around. */
  homeRoom = $state<string | null>(null);
  /** The level the home screen shows, for homes with more than one. */
  homeLevel = $state<string | null>(null);
  readonly preview = api.preview;
  private nextToast = 1;

  changed() {
    this.version++;
  }

  /** Opens the item editor: empty for a new item, filled to edit one. */
  edit(item: Item | null = null, placeId: string | null = null) {
    this.editor = { open: true, item, placeId: item?.placeId ?? placeId };
  }

  closeEditor() {
    this.editor = { open: false, item: null, placeId: null };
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
