import { describe, expect, it } from "vitest";
import { ownsLifetime, purchasablePlans } from "../domain/ownership";
import type { AccessEntitlement } from "../domain/access";
import type { PlanInfo } from "../services/accessApi";

const ent = (o: Partial<AccessEntitlement> = {}): AccessEntitlement => ({ entitlementId: "e", productId: "smartmanager.loyalty", installationId: "i", customerId: "c", type: "lifetime", status: "active", startsAtMs: 1, expiresAtMs: null, graceDays: 0, source: "payment", serverTimeMs: 1, ...o });
const life: PlanInfo = { id: "loyalty-lifetime", name: "Lifetime access", type: "lifetime", priceMinor: 9900, currency: "USD" };
const addon: PlanInfo = { id: "ai-pack", name: "AI pack", type: "addon", priceMinor: 900, currency: "USD" };

describe("what can still be bought", () => {
  it("lifetime owners have nothing left to buy: the Upgrade button turns off", () => {
    expect(ownsLifetime(ent())).toBe(true);
    expect(purchasablePlans([life], ent())).toEqual([]);
  });
  it("a future extra-feature plan stays purchasable for lifetime owners", () => {
    expect(purchasablePlans([life, addon], ent())).toEqual([addon]);
  });
  it("trial, expired, suspended or no entitlement can buy everything", () => {
    for (const e of [ent({ type: "trial", expiresAtMs: 5 }), ent({ status: "expired" }), ent({ status: "suspended" }), null]) {
      expect(ownsLifetime(e)).toBe(false);
      expect(purchasablePlans([life, addon], e)).toEqual([life, addon]);
    }
  });
});
