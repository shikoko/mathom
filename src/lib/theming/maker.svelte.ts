// The theme being made or changed: its picks, what they work out to, how
// readable that is, and saving it. While it's open its colours are on
// everything marked data-theme="draft", which the preview is.

import { theme } from "../theme.svelte";
import { customThemes, newId, type CustomTheme } from "./custom.svelte";
import { STARTS, checks, derive, fix, type Base, type Token, type Tokens } from "./derive";

export { STARTS } from "./derive";

class Maker {
  id = $state<string | null>(null);
  name = $state("");
  base = $state<Base>(STARTS[0].base);
  /** Tokens set by hand instead of worked out. */
  overrides = $state<Partial<Tokens>>({});
  isNew = $state(true);

  tokens = $derived(derive(this.base, this.overrides));
  checks = $derived(checks(this.tokens));
  failing = $derived(this.checks.filter((c) => c.ratio < c.need).length);

  constructor() {
    $effect.root(() => {
      $effect(() => {
        customThemes.draft(this.id ? this.tokens : null);
      });
    });
  }

  /** Opens a theme you made, or a new one starting from `from`: a built-in theme or one you made. */
  open(id: string | null, from: string | null) {
    const made = id ? customThemes.find(id) : null;
    this.isNew = !made;
    this.id = made?.id ?? newId();
    this.name = made?.name ?? "My theme";
    const start = made ?? customThemes.find(from ?? "") ?? STARTS.find((s) => s.id === from) ?? STARTS[0];
    this.base = structuredClone($state.snapshot(start.base));
    this.overrides = "overrides" in start ? structuredClone($state.snapshot(start.overrides)) : {};
  }

  /** Starts again from another theme's picks; the name stays. */
  startFrom(base: Base) {
    this.base = structuredClone(base);
    this.overrides = {};
  }

  /** Takes the colours of a theme from a file; the name too, while it's still the stand-in. */
  take(from: CustomTheme) {
    if (this.isNew && this.name === "My theme") this.name = from.name;
    this.base = structuredClone(from.base);
    this.overrides = structuredClone(from.overrides);
  }

  pick(key: keyof Base, value: string) {
    this.base[key] = value.toLowerCase();
  }

  /** Sets a worked-out token by hand, or with null works it out again. */
  set(token: Token, value: string | null) {
    if (value === null) delete this.overrides[token];
    else this.overrides[token] = value.toLowerCase();
  }

  /** Makes the checks that fail pass, changing as little as it can. */
  fix() {
    const next = fix($state.snapshot(this.base), $state.snapshot(this.overrides));
    this.base = next.base;
    this.overrides = next.overrides;
  }

  /** The theme as it stands. */
  get theme(): CustomTheme {
    return {
      id: this.id!,
      name: this.name.trim().slice(0, 40) || "My theme",
      base: $state.snapshot(this.base),
      overrides: $state.snapshot(this.overrides),
    };
  }

  /** Keeps the theme and puts it on. */
  save() {
    const made = this.theme;
    customThemes.save(made);
    this.close();
    theme.set(made.id);
  }

  close() {
    this.id = null;
  }
}

export const maker = new Maker();
