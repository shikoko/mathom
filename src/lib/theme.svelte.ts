// The colour theme the window uses: a built-in one or one you made. The
// choice is kept in this window's local storage, so it survives restarts.

import { customThemes, isCustomId } from "./theming/custom.svelte";
import { DEFAULT_THEME, THEMES, isTheme } from "./themes";

export { THEMES } from "./themes";

const KEY = "mathom.theme";

/** A built-in theme that's there, or a made one that still is. */
const usable = (id: unknown): id is string =>
  isTheme(id) || (typeof id === "string" && isCustomId(id) && !!customThemes.find(id));

function stored(): string {
  try {
    const value = localStorage.getItem(KEY);
    return usable(value) ? value : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** What a theme is called, built in or made. */
export function themeName(id: string): string {
  return THEMES.find((t) => t.id === id)?.name ?? customThemes.find(id)?.name ?? "";
}

class ThemeState {
  current = $state<string>(stored());

  constructor() {
    this.apply();
  }

  set(id: string) {
    this.current = usable(id) ? id : DEFAULT_THEME;
    this.apply();
    try {
      localStorage.setItem(KEY, this.current);
    } catch {
      // Without storage the theme still changes; it just isn't remembered.
    }
  }

  /** A made theme changed or went away: show the change, or go back to the default. */
  refresh() {
    if (!usable(this.current)) this.set(DEFAULT_THEME);
    else this.apply();
  }

  private apply() {
    document.documentElement.dataset.theme = this.current;
    // The desktop app paints the last theme's background before the page
    // loads; from here the theme itself does.
    document.getElementById("mathom-start-look")?.remove();
    // The window behind the page takes the theme's background too, so a
    // light theme doesn't start or resize with a dark edge.
    const style = getComputedStyle(document.documentElement);
    const background = style.getPropertyValue("--bg").trim();
    const light = style.colorScheme === "light";
    void import("./api").then(({ api }) => api.setWindowLook(background, light)).catch(() => {});
  }
}

export const theme = new ThemeState();
