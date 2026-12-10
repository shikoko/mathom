import { defineConfig } from "@playwright/test";

// Checks that draw the interface in a real browser, from the browser preview
// (src/lib/api/mock.ts) as `pnpm build` leaves it in dist/. Build first.
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  timeout: 5 * 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    // Widgets hold still, and typed text is all there at once.
    reducedMotion: "reduce",
    trace: "off",
  },
  webServer: {
    command: "pnpm exec vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
  },
});
