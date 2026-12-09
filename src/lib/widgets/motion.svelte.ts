// Small helpers for widgets that move.

/** Whether the system asks for less motion; widgets then hold still. */
export const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A count that goes up every `ms` while the widget is on screen, for widgets
 * that turn to the next thing now and then. It never moves with less motion.
 * Call it while a component starts.
 */
export function ticker(ms: number): { readonly n: number } {
  let n = $state(0);
  $effect(() => {
    if (reduced) return;
    const id = setInterval(() => n++, ms);
    return () => clearInterval(id);
  });
  return {
    get n() {
      return n;
    },
  };
}
