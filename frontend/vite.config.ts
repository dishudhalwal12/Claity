import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  // Capacitor (Android WebView) builds use relative asset paths.
  base: process.env.CAPACITOR_BUILD ? "./" : "/",
  plugins: [react()],
  server: { port: 5173, host: "0.0.0.0" },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/test-setup.ts"] },
});
