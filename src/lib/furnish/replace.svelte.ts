// Replacing a piece in a scanned room with a 3D model of the one that's
// there now: the shop's page gives a photo and its size (or the person
// gives a photo), the 3D maker makes the model, and it's faced and sized
// like the piece and kept as the piece's own. The room's scan still has the
// old one: putting it back takes the model away.

import { api, errorMessage, type MakeProgress, type ShopPage, type StagedModel } from "../api";
import { app } from "../app.svelte";
import { makeLight } from "../models/read";
import { readStaged } from "../models/reading";
import type { PieceBox3D } from "../house3d/types";
import { fitMade, type Front, type Want } from "./made";
import { toKept } from "./pieces.svelte";

/** Tripo's pages: where keys are made, and what models cost. */
export const TRIPO = {
  keys: "https://developers.tripo3d.ai/en/keys",
  prices: "https://developers.tripo3d.ai/en/pricing",
};

export type Step = "ask" | "reading" | "found" | "making" | "made";

/** What a piece's model should be like where it stands: its size, and the turn that puts its back to the wall. */
export interface Fit {
  box: Want;
  turn: number;
  /** Its box, found in its room's scan here and not kept yet: kept with the model, so it stands in for it from now on. */
  unkept: PieceBox3D | null;
}

export interface Replacing {
  pin: string;
  name: string;
  step: Step;
  /** The shop's page, once read. */
  page: ShopPage | null;
  /** The photo it's made from: one of the page's, or the person's own. */
  photo: { path: string; url: string | null } | null;
  progress: MakeProgress | null;
  error: string | null;
  /** What making it cost, in Tripo's credits. */
  credits: number | null;
}

class Replacer {
  now = $state<Replacing | null>(null);
  /** The pieces being made, so a card closed while it's made doesn't lose it. */
  private making = new Set<string>();

  /** Opens the card on a piece: at the start, or at the end if it already has a model. */
  open(pin: string, name: string, hasModel: boolean) {
    this.now = { pin, name, step: hasModel ? "made" : "ask", page: null, photo: null, progress: null, error: null, credits: null };
  }

  close() {
    this.now = null;
  }

  /** Reads the shop's page for the piece's photos and size. */
  async read(url: string) {
    const r = this.now;
    if (!r || !url.trim()) return;
    Object.assign(r, { step: "reading", error: null });
    try {
      const page = await api.readShop(url.trim());
      if (this.now !== r) return;
      Object.assign(r, { page, photo: { path: page.photos[0].path, url: page.photos[0].url }, step: "found" });
    } catch (error) {
      if (this.now === r) Object.assign(r, { step: "ask", error: errorMessage(error) });
    }
  }

  /** Uses a photo of the person's own. */
  async choosePhoto() {
    const r = this.now;
    const path = await api.pickPiecePhoto().catch(app.fail);
    if (!path || this.now !== r || !r) return;
    Object.assign(r, { photo: { path, url: null }, page: null, step: "found", error: null });
  }

  /** Makes the model with the 3D maker and keeps it on the piece. */
  async make(fit: () => Fit | null) {
    const r = this.now;
    if (!r?.photo || this.making.has(r.pin)) return;
    const { pin, photo } = r;
    Object.assign(r, { step: "making", error: null, progress: { step: "sending", progress: 0 } });
    this.making.add(pin);
    try {
      const made = await api.makeModel({ path: photo.path, url: photo.url, name: r.page?.name ?? r.name }, (p) => {
        if (this.now === r) r.progress = p;
      });
      await this.keep(made.staged, "x", r, fit);
      if (this.now === r) Object.assign(r, { step: "made", credits: made.credits ?? null });
    } catch (error) {
      if (this.now === r) Object.assign(r, { step: "found", error: errorMessage(error) });
      else app.fail(error);
    } finally {
      this.making.delete(pin);
    }
  }

  /** Uses the shop's own 3D model of it, as it is. */
  async useShopModel(fit: () => Fit | null) {
    const r = this.now;
    if (!r?.page?.model) return;
    Object.assign(r, { step: "making", error: null, progress: { step: "fetching", progress: 100 } });
    try {
      const staged = await api.stageShopModel(r.page.model, r.page.name ?? r.name);
      await this.keep(staged, "z", r, fit);
      if (this.now === r) r.step = "made";
    } catch (error) {
      if (this.now === r) Object.assign(r, { step: "found", error: errorMessage(error) });
    }
  }

  /** The old piece back, as the room's scan has it: its model goes. */
  async putBack() {
    const r = this.now;
    if (!r) return;
    try {
      await api.removeModel(r.pin, "mesh");
      app.changed();
      this.close();
    } catch (error) {
      app.fail(error);
    }
  }

  /** Faces and sizes a staged model like the piece, and keeps it as the piece's. */
  private async keep(staged: StagedModel, front: Front, r: Replacing, fit: () => Fit | null) {
    const where = fit();
    const read = await readStaged(staged);
    if (read.kind !== "mesh") throw "That isn't a model of a piece.";
    const size = r.page?.size;
    const want: Want = size?.height || size?.width ? size : (where?.box ?? {});
    fitMade(read.model, front, want);
    const light = await makeLight(read.model, 0, false, false);
    if (where?.unkept) await api.keepPieceBoxes([toKept(where.unkept)]);
    await api.keepModel(staged.id, r.pin, light.glb, light.facts);
    if (where?.turn) await api.turnModel(r.pin, where.turn);
    app.changed();
  }
}

export const replacer = new Replacer();
