import { loadAccessKeys } from "../domain/access";
import { AccessApi } from "./accessApi";
import { AccessRuntime } from "./accessRuntime";
import type { SecureKV } from "./licensing";

declare const __ACCESS_CONFIG__: { activationUrl: string; productId: string; publicKeyPems: string[] };

/** Returns null (feature fully off: offline license only) unless a backend URL AND a valid entitlement public key are compiled in. */
export async function createAccess(kv: SecureKV, appVersion: string, platform: string): Promise<AccessRuntime | null> {
  try {
    const cfg = __ACCESS_CONFIG__;
    if (!cfg.activationUrl) return null;
    const keys = await loadAccessKeys(cfg.publicKeyPems);
    if (keys.length === 0) return null;
    const api = new AccessApi(cfg.activationUrl, cfg.productId, keys);
    if (!api.configured) return null;
    return new AccessRuntime(api, kv, keys, cfg.productId, appVersion, platform);
  } catch {
    return null; // never let the optional account/trial feature stop the app from starting
  }
}
