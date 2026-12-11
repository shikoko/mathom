// How menus and name fields behave, the same on every screen.

import type { Attachment } from "svelte/attachments";

/**
 * Closes a menu when a click lands outside the element it's attached to:
 * `{@attach clickOutside(() => (open = false))}`. Clicks on anything that
 * matches `keep`, like the buttons that open it, leave it to them.
 */
export function clickOutside(close: () => void, keep?: string): Attachment<HTMLElement> {
  return (node) => {
    function onclick(event: MouseEvent) {
      // The path the click took, since what was clicked may be gone by now.
      const path = event.composedPath();
      if (path.includes(node)) return;
      if (keep && path.some((el) => (el as Partial<Element>).matches?.(keep))) return;
      close();
    }
    window.addEventListener("click", onclick);
    return () => window.removeEventListener("click", onclick);
  };
}

/**
 * A name being typed: Enter keeps it and Escape leaves it. Either key stops
 * there, so it doesn't also close what the field is in.
 */
export function nameKeys(event: KeyboardEvent, keep: () => void, leave: () => void) {
  if (event.key === "Enter") keep();
  else if (event.key === "Escape") leave();
  else return;
  event.preventDefault();
  event.stopPropagation();
}
