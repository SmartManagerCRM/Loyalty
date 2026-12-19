import type { AccessEntitlement } from "./access";
import type { PlanInfo } from "../services/accessApi";

/** The account already owns lifetime access (paid, or granted by SmartManager): there is nothing left to buy on the base product. */
export function ownsLifetime(e: AccessEntitlement | null): boolean {
  return !!e && e.type === "lifetime" && e.status === "active";
}

/**
 * Plans that can still be bought. Base-access plans (lifetime / monthly / annual / fixed) disappear once lifetime access is owned; anything else
 * (a future extra feature / add-on plan) stays purchasable. With no such plan the Upgrade button is switched off.
 */
export function purchasablePlans(plans: PlanInfo[], e: AccessEntitlement | null): PlanInfo[] {
  if (!ownsLifetime(e)) return plans;
  return plans.filter((p) => !["lifetime", "monthly", "annual", "fixed", "custom"].includes(p.type));
}
