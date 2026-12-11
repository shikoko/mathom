import { afterEach, describe, expect, it, vi } from "vitest";
import { clickOutside, nameKeys } from "./controls";

type Listener = (event: MouseEvent) => void;

/** A window that only keeps its click listeners, and clicks along a path. */
function fakeWindow() {
  const listeners = new Set<Listener>();
  vi.stubGlobal("window", {
    addEventListener: (_: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
  });
  return {
    listeners,
    click: (...path: object[]) => {
      for (const fn of listeners) fn({ composedPath: () => path } as unknown as MouseEvent);
    },
  };
}

/** An element that matches one selector. */
const el = (selector = "") => ({ matches: (s: string) => s === selector }) as unknown as HTMLElement;

afterEach(() => vi.unstubAllGlobals());

describe("clickOutside", () => {
  it("closes on a click outside, and not on one inside", () => {
    const win = fakeWindow();
    const close = vi.fn();
    const menu = el();
    clickOutside(close)(menu);
    win.click(el(), menu, window);
    expect(close).not.toHaveBeenCalled();
    win.click(el(), window);
    expect(close).toHaveBeenCalledOnce();
  });

  it("leaves clicks on what it keeps to them", () => {
    const win = fakeWindow();
    const close = vi.fn();
    clickOutside(close, ".move")(el());
    win.click(el(".move"), window);
    expect(close).not.toHaveBeenCalled();
    win.click(el(".rename"), window);
    expect(close).toHaveBeenCalledOnce();
  });

  it("stops listening once the menu is gone", () => {
    const win = fakeWindow();
    const stop = clickOutside(() => {})(el());
    expect(win.listeners.size).toBe(1);
    if (stop) stop();
    expect(win.listeners.size).toBe(0);
  });
});

describe("nameKeys", () => {
  const press = (key: string) => {
    const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    const keep = vi.fn();
    const leave = vi.fn();
    nameKeys(event as unknown as KeyboardEvent, keep, leave);
    return { event, keep, leave };
  };

  it("keeps the name on Enter and leaves it on Escape, and the key goes no further", () => {
    const enter = press("Enter");
    expect(enter.keep).toHaveBeenCalledOnce();
    expect(enter.leave).not.toHaveBeenCalled();
    expect(enter.event.preventDefault).toHaveBeenCalled();
    expect(enter.event.stopPropagation).toHaveBeenCalled();

    const escape = press("Escape");
    expect(escape.leave).toHaveBeenCalledOnce();
    expect(escape.keep).not.toHaveBeenCalled();
    expect(escape.event.stopPropagation).toHaveBeenCalled();
  });

  it("lets other keys type", () => {
    const { event, keep, leave } = press("a");
    expect(keep).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });
});
