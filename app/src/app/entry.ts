/**
 * First-launch choice: look around a fully populated, isolated DEMO shop, or start for real (free trial / license).
 * The choice is remembered; "welcome" is shown only to a brand-new install that has neither set up a business nor an active license.
 */
export type EntryMode = "welcome" | "demo" | "real";
const KEY = "sm.entry.v1";

export function readEntry(): EntryMode | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "demo" || v === "real" || v === "welcome" ? v : null;
  } catch {
    return null;
  }
}
export function writeEntry(m: EntryMode): void {
  try { localStorage.setItem(KEY, m); } catch { /* the choice just falls back to the default next time */ }
}

/** Existing customers (business already set up, or an active license) never see the welcome screen after an update. */
export function resolveEntry(stored: EntryMode | null, setupComplete: boolean, licenseActive: boolean): EntryMode {
  if (stored === "demo") return "demo";
  if (setupComplete || licenseActive) return "real";
  return stored ?? "welcome";
}

/** Switch mode and restart the app so every service is rebuilt on the right database (the demo never shares anything with the real business). */
export function switchEntry(m: EntryMode, hash = "#/today"): void {
  writeEntry(m);
  location.hash = hash;
  location.reload();
}
