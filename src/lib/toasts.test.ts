import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The app's state reads where it runs from; tests run in no window at all.
vi.stubGlobal("location", new URL("http://localhost/"));
const { app } = await import("./app.svelte");

describe("toasts", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    for (const t of app.toasts) app.dismiss(t.id);
    vi.useRealTimers();
  });

  it("shows a message once, however often it's said, for a while after the last time", () => {
    app.toast("Room 1 has no floor left");
    vi.advanceTimersByTime(4000);
    app.toast("Room 1 has no floor left");
    app.toast("Room 1 has no floor left");
    app.toast("Something else");
    expect(app.toasts.map((t) => t.text)).toEqual(["Room 1 has no floor left", "Something else"]);
    vi.advanceTimersByTime(4000);
    expect(app.toasts).toHaveLength(2);
    vi.advanceTimersByTime(2000);
    expect(app.toasts).toHaveLength(0);
  });
});
