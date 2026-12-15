import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Tauri expects a fixed port and wants Vite to leave the Rust side alone.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2022",
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    // Spark (splat scans) is one ~2.8 MB chunk, its WebAssembly inside,
    // loaded only when a splat scan first shows; three.js (the 3D house) is
    // ~550 kB, loaded when Home first draws the house. Everything else
    // stays well under 600 kB.
    chunkSizeWarningLimit: 2900,
  },
  test: {
    include: ["src/**/*.test.ts", "src-tauri/setup/ui/**/*.test.ts", ".github/scripts/*.test.mjs"],
    // Let tests read the interface's own stylesheets (the theme tokens, and
    // the colour checks in themes.test.ts); others stay out of tests.
    css: { include: [/\/src\/.*\.css/] },
  },
});
