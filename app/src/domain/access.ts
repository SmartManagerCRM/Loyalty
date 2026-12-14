/**
 * Account / trial / paid access (same model as SmartManager Installments).
 *
 * The activation backend issues a SIGNED entitlement (ES256, ECDSA P-256) bound to ONE installation and ONE product. The app verifies it
 * offline with the public key compiled in. An entitlement never contains business data. "Not granted" only makes the app read-only:
 * it never hides or deletes anything.
 */
import { base64urlDecode } from "@smloyalty/license-core";

export const ACCESS_FORMAT = "SMI-ENT2";
const DAY = 86_400_000;

export interface AccessEntitlement {
  entitlementId: string | null;
  productId: string;
  installationId: string;
  customerId: string | null;
  /** trial | lifetime | fixed | monthly | annual | manual | none */
  type: string;
  /** active | expired | suspended | revoked */
  status: string;
  startsAtMs: number;
  /** null = never expires (lifetime) */
  expiresAtMs: number | null;
  graceDays: number;
  source: string;
  /** Server clock at issue time: a floor so setting the phone clock back cannot revive an expired entitlement. */
  serverTimeMs: number;
}

export type AccessVerifyError = "malformed" | "unknown_key" | "invalid_signature" | "unsupported_version" | "wrong_product" | "wrong_installation";
export type AccessVerify = { ok: true; entitlement: AccessEntitlement } | { ok: false; error: AccessVerifyError };

export interface AccessKey {
  kid: string;
  key: CryptoKey;
}

const b64 = (s: string): Uint8Array => {
  const bin = atob(s.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const ab = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const hex = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, "0")).join("");

/** Import PEM / base64 SPKI public keys. The key id is the first 8 hex chars of SHA-256(SPKI), exactly as the backend computes it. */
export async function loadAccessKeys(pems: string[]): Promise<AccessKey[]> {
  const out: AccessKey[] = [];
  for (const pem of pems) {
    try {
      const der = b64(pem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, ""));
      const key = await crypto.subtle.importKey("spki", ab(der), { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
      const kid = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", ab(der)))).slice(0, 8);
      out.push({ kid, key });
    } catch {
      /* ignore an unusable key; verification will report unknown_key */
    }
  }
  return out;
}

/** ASN.1 DER ECDSA signature -> raw r||s (64 bytes) as WebCrypto expects. */
export function derToRaw(der: Uint8Array): Uint8Array {
  if (der[0] !== 0x30) throw new Error("bad der");
  let o = 2;
  if (der[1]! & 0x80) o = 2 + (der[1]! & 0x7f);
  const read = () => {
    if (der[o] !== 0x02) throw new Error("bad der");
    const len = der[o + 1]!;
    let v = der.slice(o + 2, o + 2 + len);
    o += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Error("bad der");
    const r = new Uint8Array(32);
    r.set(v, 32 - v.length);
    return r;
  };
  const r = read();
  const s = read();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

const str = (o: Record<string, unknown>, k: string): string | null => (typeof o[k] === "string" ? (o[k] as string) : null);
const lng = (o: Record<string, unknown>, k: string): number | null => (typeof o[k] === "number" && Number.isFinite(o[k]) ? (o[k] as number) : null);

/** Verifies `{alg:"ES256", fmt:"SMI-ENT2", kid, payload, sig, v:2}` against the compiled-in public keys. */
export async function verifyEntitlement(text: string, keys: AccessKey[], productId: string, installationId: string): Promise<AccessVerify> {
  let kid: string, payloadBytes: Uint8Array, sig: Uint8Array;
  try {
    const o = JSON.parse(text.trim()) as Record<string, unknown>;
    if (o.fmt !== ACCESS_FORMAT || o.alg !== "ES256") throw new Error("fmt");
    kid = String(o.kid);
    payloadBytes = base64urlDecode(String(o.payload));
    sig = derToRaw(base64urlDecode(String(o.sig)));
  } catch {
    return { ok: false, error: "malformed" };
  }
  const k = keys.find((x) => x.kid === kid);
  if (!k) return { ok: false, error: "unknown_key" };
  let ok = false;
  try {
    ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k.key, ab(sig), ab(payloadBytes));
  } catch {
    ok = false;
  }
  if (!ok) return { ok: false, error: "invalid_signature" };
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes)) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "malformed" };
  }
  if (lng(p, "v") !== 2) return { ok: false, error: "unsupported_version" };
  if (str(p, "productId") !== productId) return { ok: false, error: "wrong_product" };
  // Bound to ONE installation: copying a signed entitlement to another phone does nothing.
  if (str(p, "installationId") !== installationId) return { ok: false, error: "wrong_installation" };
  const type = str(p, "type");
  const status = str(p, "status");
  const serverTimeMs = lng(p, "serverTime");
  if (!type || !status || serverTimeMs === null) return { ok: false, error: "malformed" };
  return {
    ok: true,
    entitlement: {
      entitlementId: str(p, "entitlementId"), productId, installationId, customerId: str(p, "customerId"), type, status,
      startsAtMs: lng(p, "startsAt") ?? 0, expiresAtMs: lng(p, "expiresAt"), graceDays: lng(p, "graceDays") ?? 0, source: str(p, "source") ?? "", serverTimeMs,
    },
  };
}

export type AccessState = "full" | "trial" | "grace" | "expired" | "suspended" | "revoked" | "none";
export type Reminder = "none" | "three_days" | "one_day" | "expired";
export interface AccessDecision {
  granted: boolean;
  state: AccessState;
  expiresAtMs: number | null;
  daysLeft: number | null;
  reminder: Reminder;
}

/**
 * Offline decision. Lifetime = no expiry; fixed = signed expiry; subscriptions = expiry + grace (default 7 days); trial = signed expiry.
 * Time never goes backwards below the last time seen or the server clock at issue.
 */
export function decideAccess(e: AccessEntitlement | null, nowMs: number, lastSeenMs: number | null): AccessDecision {
  if (!e) return { granted: false, state: "none", expiresAtMs: null, daysLeft: null, reminder: "none" };
  const now = Math.max(nowMs, lastSeenMs ?? 0, e.serverTimeMs);
  if (e.status === "suspended") return { granted: false, state: "suspended", expiresAtMs: e.expiresAtMs, daysLeft: null, reminder: "none" };
  if (e.status === "revoked") return { granted: false, state: "revoked", expiresAtMs: e.expiresAtMs, daysLeft: null, reminder: "none" };
  if (e.status !== "active") return { granted: false, state: "expired", expiresAtMs: e.expiresAtMs, daysLeft: null, reminder: e.type === "trial" ? "expired" : "none" };
  const exp = e.expiresAtMs;
  if (exp === null) return { granted: true, state: "full", expiresAtMs: null, daysLeft: null, reminder: "none" };
  const subscription = e.type === "monthly" || e.type === "annual";
  const grace = subscription ? e.graceDays * DAY : 0;
  const left = Math.floor((exp - now + DAY - 1) / DAY);
  if (now <= exp) {
    const trial = e.type === "trial";
    return { granted: true, state: trial ? "trial" : "full", expiresAtMs: exp, daysLeft: left, reminder: !trial ? "none" : left <= 1 ? "one_day" : left <= 3 ? "three_days" : "none" };
  }
  if (now <= exp + grace) return { granted: true, state: "grace", expiresAtMs: exp, daysLeft: 0, reminder: "none" };
  return { granted: false, state: "expired", expiresAtMs: exp, daysLeft: 0, reminder: e.type === "trial" ? "expired" : "none" };
}

/** A local trial used only until the phone has reached the server once (offline-first). Server trial replaces it. */
export function provisionalEntitlement(productId: string, installationId: string, firstSeenMs: number, days = 7): AccessEntitlement {
  return { entitlementId: "provisional", productId, installationId, customerId: null, type: "trial", status: "active", startsAtMs: firstSeenMs, expiresAtMs: firstSeenMs + days * DAY, graceDays: 0, source: "provisional", serverTimeMs: firstSeenMs };
}
