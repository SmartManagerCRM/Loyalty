export interface UpdateInfo { versionCode: number; versionName: string; apkUrl: string; sha256: string; sizeBytes: number; notes: string }

/** Only these hosts may serve an update (HTTPS only). Android additionally refuses the APK unless it is signed with the SAME key as the installed app. */
export const UPDATE_HOSTS = ["github.com", "raw.githubusercontent.com", "objects.githubusercontent.com"];
/** The app looks for an update every time it is opened (at most once per 5 minutes), a few seconds after it starts. */
export const CHECK_EVERY_MS = 5 * 60_000;
export const REMIND_AFTER_MS = 3 * 86_400_000;

export function parseFeed(text: string): UpdateInfo | null {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const url = new URL(String(o.apkUrl));
    if (url.protocol !== "https:" || !UPDATE_HOSTS.includes(url.hostname)) return null;
    const sha = String(o.sha256 ?? "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha)) return null;
    const code = Number(o.versionCode);
    if (!Number.isInteger(code) || code <= 0) return null;
    return { versionCode: code, versionName: String(o.versionName ?? "").slice(0, 30), apkUrl: url.toString(), sha256: sha, sizeBytes: Number(o.sizeBytes) > 0 ? Number(o.sizeBytes) : 0, notes: String(o.notes ?? "").slice(0, 600) };
  } catch {
    return null;
  }
}

/** Offer only a strictly newer version; after "Later" ask again for the same version only after 3 days. */
export function shouldOffer(installedCode: number, info: UpdateInfo, dismissedCode: number | null, dismissedAt: number | null, now: number): boolean {
  if (info.versionCode <= installedCode) return false;
  if (dismissedCode === info.versionCode && dismissedAt !== null && now - dismissedAt < REMIND_AFTER_MS) return false;
  return true;
}
