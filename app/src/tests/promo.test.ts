import { describe, expect, it } from "vitest";
import { formatMinor, offerLabel, remainingMs, remainingParts } from "../domain/promo";
import { parsePromoStatus } from "../services/accessApi";
import { en } from "../i18n/en";

describe("welcome offer countdown", () => {
  const expires = 1_000_000 + 72 * 3_600_000;
  it("follows the monotonic clock, never the phone date", () => {
    expect(remainingMs(expires, 1_000_000, 500, 500 + 3_600_000)).toBe(71 * 3_600_000);
    expect(remainingMs(expires, 1_000_000, 0, 80 * 3_600_000)).toBe(0);
    expect(remainingMs(expires, 1_000_000, 900, 100)).toBe(72 * 3_600_000); // a clock that went backwards never extends the offer
  });
  it("splits for display and formats the offer", () => {
    expect(remainingParts((2 * 24 + 14) * 3_600_000 + 5 * 60_000)).toEqual({ days: 2, hours: 14, minutes: 5 });
    expect(offerLabel(20, null, "en")).toBe("20%");
    expect(offerLabel(null, { minor: 1000, currency: "USD" }, "en")).toBe(formatMinor(1000, "USD", "en"));
  });
  it("parses the server status", () => {
    const s = parsePromoStatus({ serverNow: 5, firstActivation: true, promotion: { entitlementId: "pen_1", name: "W", percent: 20, activatedAt: 1, expiresAt: 9, plans: [{ planId: "p", name: "P", type: "lifetime", listPriceMinor: 100, discountMinor: 20, finalPriceMinor: 80, currency: "USD" }] } })!;
    expect(s.offer!.plans[0]!.finalPriceMinor).toBe(80); expect(s.firstActivation).toBe(true);
    expect(parsePromoStatus({ serverNow: 5, promotion: null })!.offer).toBeNull();
    expect(parsePromoStatus({})).toBeNull();
  });
  it("has every plural form for every unit, so Arabic never shows a raw key", () => {
    for (const u of ["day", "hour", "minute"]) for (const c of ["zero", "one", "two", "few", "many", "other"]) expect(en[`promo.${u}.${c}`]).toContain("{n}");
  });
});
