import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const tauriPlatform = process.env.TAURI_ENV_PLATFORM ?? process.env.TAURI_PLATFORM;
const tauriDebug = Boolean(process.env.TAURI_ENV_DEBUG || process.env.TAURI_DEBUG);

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  // Overridable so sandboxes with restrictive node_modules ACLs can move the
  // dep-optimizer cache elsewhere without editing the repo.
  cacheDir: process.env.VITE_CACHE_DIR || "node_modules/.vite",
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: tauriPlatform === "windows" ? "chrome105" : "safari13",
    minify: !tauriDebug ? "esbuild" : false,
    sourcemap: tauriDebug,
  },
});
