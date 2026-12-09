// The setup window's page, built into setup/dist for the setup program to carry:
//   pnpm setup:build
// Or seen in a browser, with ui/preview.ts answering for the setup program:
//   pnpm setup:preview, then http://localhost:1430/?as=uninstall (see preview.ts)
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const preview = here("./ui/preview.ts");

export default defineConfig(({ mode }) => ({
  root: here("./ui"),
  base: "./",
  resolve: {
    alias: mode === "preview" ? { "@tauri-apps/api/core": preview, "@tauri-apps/api/window": preview } : {},
  },
  server: { port: 1430, strictPort: true },
  build: {
    outDir: here("./dist"),
    emptyOutDir: true,
    target: "es2022",
  },
}));
