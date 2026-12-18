import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.baitlens.app",
  appName: "BaitLens",
  webDir: "dist",
  server: {
    // http origin so the WebView can call both the https Render API and a
    // plain-http local/LAN backend (mixed content would block the latter).
    androidScheme: "http",
  },
};

export default config;
