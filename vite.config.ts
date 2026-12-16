import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

/**
 * The files pdf.js fetches by name as it reads a PDF: the standard fonts,
 * character maps, colour profiles and the image decoders scans need. They
 * are served under /pdfjs/ while developing and copied there in a build
 * (src/lib/papers/pdf.ts). Scripts inside PDFs are never run, so the
 * JavaScript engine pdf.js ships for them stays out.
 */
function pdfjsFiles(): Plugin {
  const from = fileURLToPath(new URL("node_modules/pdfjs-dist/", import.meta.url));
  const wanted = (path: string) =>
    /^(standard_fonts|cmaps|iccs|wasm)[\\/]/.test(path) && !/quickjs|nowasm/i.test(path);
  return {
    name: "pdfjs-files",
    configureServer(server) {
      server.middlewares.use("/pdfjs/", (req, res, next) => {
        const path = normalize(decodeURIComponent((req.url ?? "").split("?")[0])).replace(/^[\\/]+/, "");
        const file = join(from, path);
        if (!wanted(path) || !existsSync(file) || !statSync(file).isFile()) return next();
        if (file.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        createReadStream(file).pipe(res);
      });
    },
    writeBundle(options) {
      const to = join(options.dir ?? "dist", "pdfjs");
      for (const dir of ["standard_fonts", "cmaps", "iccs", "wasm"]) {
        cpSync(join(from, dir), join(to, dir), {
          recursive: true,
          filter: (src) => wanted(src.slice(from.length)) || src === join(from, dir),
        });
      }
    },
  };
}

// Tauri expects a fixed port and wants Vite to leave the Rust side alone.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [svelte(), pdfjsFiles()],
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
