// The 3D maker in the browser preview. A key that starts "tsk_" works, with
// 80 credits. Any shop's page reads as an armchair, with a photo drawn here;
// making it takes a few seconds (?make=N before the #) and 30 credits, and
// gives a stand-in model built here that faces +X, as Tripo's do. Nothing
// leaves the browser.

import type { Api, KeyInfo, MakerSettings, StagedModel } from "../types";
import { armchairPhoto, standInArmchair } from "./makerModel";

type MakerCalls = Pick<
  Api,
  "maker" | "saveMakerKey" | "makerCredits" | "forgetMakerKey" | "readShop" | "pickPiecePhoto" | "makeModel" | "stageShopModel"
>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const seconds = Number(new URLSearchParams(location.search).get("make") ?? 6);
/** What one model costs here: the real one cost this for a chair. */
const COST = 30;

export function makerIn(stage: (file: File) => Promise<StagedModel>): MakerCalls {
  let settings: MakerSettings = {};
  let credits = 80;
  const key = (): KeyInfo => {
    if (!settings.key) throw "There's no key for Tripo yet. Add one in Settings › AI assistant.";
    return settings.key;
  };

  return {
    async maker() {
      return settings;
    },

    async saveMakerKey(typed) {
      await wait(500);
      const k = typed.trim();
      if (!k.startsWith("tsk_")) throw "Tripo didn't take the key. Check it in Settings › AI assistant.";
      settings = { key: { hint: `${k.slice(0, 8)}…${k.slice(-4)}`, kept: "system" } };
      return { settings, credits };
    },

    async makerCredits() {
      key();
      return credits;
    },

    async forgetMakerKey() {
      settings = {};
      return settings;
    },

    async readShop(url) {
      await wait(1200);
      if (!/^https?:\/\/[^/]+\.[^/]+/.test(url.trim())) throw "Paste the whole address of the shop's page, starting https://.";
      const host = url.trim().split("/")[2];
      const slug = url.split(/[?#]/)[0].split("/").filter(Boolean).pop() ?? "";
      const words = slug.replace(/[-_]+/g, " ").replace(/\.html?$/, "").trim();
      const name = words ? words[0].toUpperCase() + words.slice(1) : "Lounge chair";
      const photo = await armchairPhoto();
      return { url, host, name, photos: [{ url: `${url}#photo`, path: photo }], size: { width: 0.7, depth: 0.82, height: 0.99 }, model: null };
    },

    async pickPiecePhoto() {
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".jpg,.jpeg,.png";
        input.addEventListener("change", () => {
          const file = input.files?.[0];
          resolve(file ? URL.createObjectURL(file) : null);
        });
        input.addEventListener("cancel", () => resolve(null));
        input.click();
      });
    },

    async makeModel(from, onProgress) {
      key();
      if (credits < COST) throw "Your Tripo account is out of credits. Top it up at Tripo, then try again.";
      onProgress({ step: "sending", progress: 0 });
      await wait(700);
      onProgress({ step: "waiting", progress: 0 });
      await wait(600);
      const steps = Math.max(4, Math.round(seconds * 4));
      for (let i = 1; i <= steps; i++) {
        await wait((seconds * 1000) / steps);
        onProgress({ step: "making", progress: Math.round((i / steps) * 99) });
      }
      onProgress({ step: "fetching", progress: 100 });
      credits -= COST;
      const glb = await standInArmchair();
      const staged = await stage(new File([glb], `${from.name || "Made model"}.glb`));
      return { staged, credits: COST };
    },

    async stageShopModel(_url, name) {
      const glb = await standInArmchair();
      return stage(new File([glb], `${name}.glb`));
    },
  };
}
