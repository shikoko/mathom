// An item's own 3D scan, turning on its page: the one it has, or one just
// read from a file, to stand up and keep. A mesh or a Gaussian splat, read
// by the same code as the house's scans, loaded only when a file comes in.

import { api, errorMessage, type ItemModel, type StagedModel } from "../api";
import { fileNameOf, isModelFile, UPRIGHT } from "./files";
import type { Light, Read } from "./reading";

/** A file read and drawn, waiting to be kept. */
export interface IncomingScan {
  staged: StagedModel;
  light: Light;
  /** Which way up it stands (UPRIGHT). */
  upright: number;
}

export class ItemScan {
  /** The scan the item has. */
  kept = $state.raw<ItemModel | null>(null);
  incoming = $state.raw<IncomingScan | null>(null);
  step = $state<"idle" | "reading" | "saving">("idle");
  error = $state<string | null>(null);
  private read: Read | null = null;
  private ticket = 0;

  constructor(private itemId: string) {}

  async load() {
    const id = this.itemId;
    const kept = await api.itemModel(id).catch(() => null);
    if (id === this.itemId) this.kept = kept;
  }

  async choose() {
    const path = await api.pickModelFile();
    if (path) await this.use(path);
  }

  /** Reads a model file and makes its light copy, to look at before it's kept. */
  async use(path: string) {
    this.cancel();
    if (!isModelFile(path)) {
      this.error = `${fileNameOf(path)} isn't a 3D scan. Export the scan as GLB, glTF, OBJ, USDZ, or a splat as SPZ or PLY.`;
      return;
    }
    const ticket = this.ticket;
    this.step = "reading";
    let staged: StagedModel | null = null;
    try {
      staged = await api.stageModel(path);
      const reader = await import("./reading");
      const read = await reader.readStaged(staged);
      const light = await reader.lightOf(read, read.upright, false);
      if (ticket !== this.ticket) return void api.discardStagedModel(staged.id).catch(() => {});
      this.read = read;
      this.incoming = { staged, light, upright: read.upright };
    } catch (error) {
      if (staged) void api.discardStagedModel(staged.id).catch(() => {});
      if (ticket === this.ticket) this.error = errorMessage(error);
    } finally {
      if (ticket === this.ticket) this.step = "idle";
    }
  }

  /** Lying on its side: stands it up the next way. */
  async standUp() {
    const incoming = this.incoming;
    const read = this.read;
    if (!incoming || !read || this.step !== "idle") return;
    const upright = (incoming.upright + 1) % UPRIGHT.length;
    this.step = "reading";
    try {
      const light = await (await import("./reading")).lightOf(read, upright, false);
      if (this.incoming === incoming) this.incoming = { ...incoming, light, upright };
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.step = "idle";
    }
  }

  async keep() {
    const incoming = this.incoming;
    if (!incoming || this.step !== "idle") return;
    this.step = "saving";
    try {
      this.kept = await api.keepItemModel(incoming.staged.id, this.itemId, incoming.light.light, incoming.light.facts);
      this.incoming = null;
      this.read = null;
      this.error = null;
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.step = "idle";
    }
  }

  /** Puts away a file read but not kept. */
  cancel() {
    const incoming = this.incoming;
    this.ticket++;
    this.incoming = null;
    this.read = null;
    this.error = null;
    this.step = "idle";
    if (incoming) void api.discardStagedModel(incoming.staged.id).catch(() => {});
  }

  async remove() {
    try {
      await api.removeItemModel(this.itemId);
      this.kept = null;
    } catch (error) {
      this.error = errorMessage(error);
    }
  }
}
