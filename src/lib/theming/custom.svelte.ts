// Themes people make. They're kept in this window's local storage, like the
// choice of theme, and written into one <style> element as
// [data-theme="custom-…"] blocks, so they work like the built-in themes,
// swatches included. While one is being made, its colours go into a second
// block, [data-theme="draft"], which the preview wears.

import { api } from "../api";
import { app } from "../app.svelte";
import { css, derive, type Tokens } from "./derive";
import { fromFile, isCustomId, newId, parse, toFile, type CustomTheme } from "./file";

export { describe, fromFile, isCustomId, newId, parse, toFile, type CustomTheme } from "./file";

const KEY = "mathom.custom-themes";

function load(): CustomTheme[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.flatMap((t) => {
      const theme = typeof t?.id === "string" && isCustomId(t.id) ? parse(t, t.id) : null;
      return theme ? [theme] : [];
    });
  } catch {
    return [];
  }
}

function sheet(id: string): HTMLStyleElement {
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = id;
    document.head.append(el);
  }
  return el;
}

class CustomThemes {
  list = $state<CustomTheme[]>(load());

  constructor() {
    this.write();
  }

  find(id: string): CustomTheme | null {
    return this.list.find((t) => t.id === id) ?? null;
  }

  save(theme: CustomTheme) {
    const at = this.list.findIndex((t) => t.id === theme.id);
    if (at >= 0) this.list[at] = theme;
    else this.list.push(theme);
    this.write();
  }

  remove(id: string) {
    this.list = this.list.filter((t) => t.id !== id);
    this.write();
  }

  duplicate(id: string): CustomTheme | null {
    const from = this.find(id);
    if (!from) return null;
    const copy = { ...$state.snapshot(from), id: newId(), name: `${from.name} copy` };
    this.save(copy);
    return copy;
  }

  /** Puts a theme being made on everything marked data-theme="draft", or takes it off. */
  draft(tokens: Tokens | null) {
    sheet("mathom-draft-theme").textContent = tokens ? css('[data-theme="draft"]', tokens) : "";
  }

  private write() {
    sheet("mathom-custom-themes").textContent = this.list
      .map((t) => css(`[data-theme="${t.id}"]`, derive(t.base, t.overrides)))
      .join("\n\n");
    try {
      localStorage.setItem(KEY, JSON.stringify($state.snapshot(this.list)));
    } catch {
      // Without storage the themes still work until MATHOM closes.
    }
  }
}

export const customThemes = new CustomThemes();

/** Saves a theme as a file, where the person picks; says so once it's saved. */
export async function exportTheme(t: CustomTheme) {
  try {
    if (await api.saveThemeFile(t.name, toFile(t))) app.toast(`Saved ${t.name} as a file.`);
  } catch (error) {
    app.fail(error);
  }
}

/** A theme from a file the person picks: null if they pick none, or it isn't one (they're told why). */
export async function importTheme(): Promise<CustomTheme | null> {
  try {
    const text = await api.openThemeFile();
    return text === null ? null : fromFile(text);
  } catch (error) {
    app.fail(error);
    return null;
  }
}
