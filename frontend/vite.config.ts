import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  // Capacitor (Android WebView) builds use relative asset paths.
  base: process.env.CAPACITOR_BUILD ? "./" : "/",
  plugins: [react()],
  server: {
    port: 5173,
    host: "0.0.0.0",
    // Match production vercel.json so the Google popup flow behaves the
    // same locally (opener communication + no COOP console warnings).
    headers: { "Cross-Origin-Opener-Policy": "same-origin-allow-popups" },
  },
  preview: {
    headers: { "Cross-Origin-Opener-Policy": "same-origin-allow-popups" },
  },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/test-setup.ts"] },
});
