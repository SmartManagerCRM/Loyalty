import { Capacitor } from "@capacitor/core";

export interface AppInfo { /** versionName of the installed app (e.g. 1.0.25) */ version: string; /** versionCode of the installed app (0 outside Android/iOS) */ build: number }

/** The version actually installed on the phone (set by the release build), not a number baked into the web code. Falls back to the build-time value in the browser preview. */
export async function loadAppInfo(fallbackVersion: string): Promise<AppInfo> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { App } = await import("@capacitor/app");
      const i = await App.getInfo();
      return { version: i.version || fallbackVersion, build: Number(i.build) || 0 };
    } catch { /* fall through */ }
  }
  return { version: fallbackVersion, build: 0 };
}
