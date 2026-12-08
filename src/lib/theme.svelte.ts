// The colour theme the window uses. The choice is kept in this window's local
// storage, so it survives restarts.

import { DEFAULT_THEME, isTheme, type ThemeId } from "./themes";

export { THEMES, type ThemeId } from "./themes";

const KEY = "mathom.theme";

function stored(): ThemeId {
  try {
    const value = localStorage.getItem(KEY);
    return isTheme(value) ? value : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

class ThemeState {
  current = $state<ThemeId>(stored());

  constructor() {
    this.apply();
  }

  set(id: ThemeId) {
    this.current = id;
    this.apply();
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // Without storage the theme still changes; it just isn't remembered.
    }
  }

  private apply() {
    document.documentElement.dataset.theme = this.current;
  }
}

export const theme = new ThemeState();
