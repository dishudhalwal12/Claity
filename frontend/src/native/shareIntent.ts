import { Capacitor, registerPlugin } from "@capacitor/core";

export interface ShareIntentPlugin {
  /** Cold-start payload: EXTRA_TEXT of the ACTION_SEND intent that launched the app (consumed once). */
  getInitialShare(): Promise<{ text: string | null }>;
  /** Warm-start payloads delivered via onNewIntent while the app is running. */
  addListener(
    eventName: "shareReceived",
    listener: (event: { text: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export const ShareIntent = registerPlugin<ShareIntentPlugin>("ShareIntent");

export function isNativeShareAvailable(): boolean {
  return Capacitor.isNativePlatform();
}
