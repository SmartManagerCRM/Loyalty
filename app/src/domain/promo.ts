/**
 * Welcome-offer countdown. The remaining time is the SERVER's expiry minus (server time at the last fetch + time elapsed on the phone's
 * MONOTONIC clock since then): changing the date or time on the phone cannot stretch an offer.
 */
export function remainingMs(expiresAtMs: number, serverNowMs: number, fetchedAtMono: number, nowMono: number): number {
  return Math.max(0, expiresAtMs - (serverNowMs + Math.max(0, nowMono - fetchedAtMono)));
}

export interface RemainingParts { days: number; hours: number; minutes: number }
export function remainingParts(ms: number): RemainingParts {
  const m = Math.floor(ms / 60_000);
  return { days: Math.floor(m / (60 * 24)), hours: Math.floor(m / 60) % 24, minutes: m % 60 };
}

/** "20%" for a percentage offer, otherwise the amount off the first plan. */
export function offerLabel(percent: number | null, firstPlanDiscount: { minor: number; currency: string } | null, lang: string): string {
  if (percent != null) return Number.isInteger(percent) ? `${percent}%` : `${percent}%`;
  return firstPlanDiscount ? formatMinor(firstPlanDiscount.minor, firstPlanDiscount.currency, lang) : "";
}

export function formatMinor(minor: number, currency: string, lang: string): string {
  try { return new Intl.NumberFormat(lang, { style: "currency", currency }).format(minor / 100); } catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
}
