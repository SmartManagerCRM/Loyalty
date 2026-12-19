import { AccessEntitlement, AccessKey, verifyEntitlement } from "../domain/access";

export type AccessApiError =
  | "not_configured" | "network" | "unauthorized" | "invalid_code" | "bad_email" | "rate_limited" | "too_soon" | "verify_failed"
  | "payments_not_configured" | "email_not_configured" | "server" | "unknown";
export type ApiResult<T> = { ok: true; value: T } | { ok: false; error: AccessApiError; status?: number };

export interface PlanInfo { id: string; name: string; type: string; priceMinor: number; currency: string; durationDays?: number | null }
export interface CheckoutInfo { paymentRef: string; checkoutUrl: string }
export interface AccessSession { token: string; email: string; accountId: string; entitlement: { value: AccessEntitlement; raw: string } | null }
export type SignedEntitlement = { value: AccessEntitlement; raw: string };

/** One plan of the customer's welcome offer: regular price, the server-computed discount and the price the checkout will charge. */
export interface PromoPlan { planId: string; name: string; type: string; listPriceMinor: number; discountMinor: number; finalPriceMinor: number; currency: string }
export interface PromoOffer { entitlementId: string; name: string; percent: number | null; activatedAtMs: number; expiresAtMs: number; plans: PromoPlan[] }
/** Times come from the SERVER; the app turns them into a remaining time with its monotonic clock (see domain/promo.ts). */
export interface PromoStatus { serverNowMs: number; offer: PromoOffer | null; firstActivation: boolean }

export function parsePromoStatus(o: Record<string, unknown>): PromoStatus | null {
  const now = Number(o.serverNow);
  if (!Number.isFinite(now)) return null;
  const p = o.promotion as Record<string, unknown> | null | undefined;
  if (!p) return { serverNowMs: now, offer: null, firstActivation: o.firstActivation === true };
  const plans = Array.isArray(p.plans) ? (p.plans as Record<string, unknown>[]) : [];
  return {
    serverNowMs: now, firstActivation: o.firstActivation === true,
    offer: {
      entitlementId: String(p.entitlementId), name: String(p.name ?? ""), percent: typeof p.percent === "number" ? p.percent : null,
      activatedAtMs: Number(p.activatedAt), expiresAtMs: Number(p.expiresAt),
      plans: plans.map((x) => ({ planId: String(x.planId), name: String(x.name ?? ""), type: String(x.type ?? ""), listPriceMinor: Number(x.listPriceMinor), discountMinor: Number(x.discountMinor), finalPriceMinor: Number(x.finalPriceMinor), currency: String(x.currency) })),
    },
  };
}

const ERRORS: Record<string, AccessApiError> = {
  unauthorized: "unauthorized", invalid_code: "invalid_code", bad_email: "bad_email", rate_limited: "rate_limited", too_soon: "too_soon",
  payments_not_configured: "payments_not_configured", email_not_configured: "email_not_configured", checkout_failed: "payments_not_configured",
};

/** Client for the activation backend. HTTPS only (http allowed for localhost). Sends no business data, ever. */
export class AccessApi {
  readonly base: string;
  readonly configured: boolean;
  constructor(
    baseUrl: string,
    private readonly productId: string,
    private readonly keys: AccessKey[],
    private readonly fetchFn: typeof fetch = (...a) => fetch(...a),
    private readonly timeoutMs = 15_000,
  ) {
    this.base = baseUrl.trim().replace(/\/+$/, "");
    this.configured = /^https:\/\//.test(this.base) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(this.base);
  }

  private async call(method: string, path: string, body?: unknown, token?: string): Promise<ApiResult<Record<string, unknown>>> {
    if (!this.configured) return { ok: false, error: "not_configured" };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(this.base + path, {
        method, signal: ctl.signal, cache: "no-store",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok && json && typeof json === "object") return { ok: true, value: json };
      const code = typeof json?.error === "string" ? json.error : "";
      return { ok: false, error: ERRORS[code] ?? (res.status >= 500 ? "server" : "unknown"), status: res.status };
    } catch {
      return { ok: false, error: "network" };
    } finally {
      clearTimeout(timer);
    }
  }

  private async entitlementFrom(o: Record<string, unknown>, installationId: string): Promise<SignedEntitlement | null> {
    const raw = typeof o.entitlement === "string" ? o.entitlement : null;
    if (!raw) return null;
    const v = await verifyEntitlement(raw, this.keys, this.productId, installationId);
    return v.ok ? { value: v.entitlement, raw } : null;
  }

  private async entitlementCall(path: string, body: unknown, installationId: string, token?: string): Promise<ApiResult<SignedEntitlement>> {
    const r = await this.call("POST", path, body, token);
    if (!r.ok) return r;
    const e = await this.entitlementFrom(r.value, installationId);
    return e ? { ok: true, value: e } : { ok: false, error: "verify_failed" };
  }

  /** The first call starts the server-side trial. */
  register(installationId: string, deviceKey: string, appVersion: string, platform: string) {
    return this.entitlementCall("/v1/installations/register", { installationId, deviceKey, appVersion, platform, productId: this.productId }, installationId);
  }
  refresh(installationId: string, deviceKey: string) {
    return this.entitlementCall("/v1/entitlement/refresh", { installationId, deviceKey }, installationId);
  }
  restorePurchase(token: string, installationId: string) {
    return this.entitlementCall("/v1/purchases/restore", { installationId }, installationId, token);
  }

  async requestCode(email: string): Promise<ApiResult<true>> {
    const r = await this.call("POST", "/v1/auth/otp/request", { email });
    return r.ok ? { ok: true, value: true } : r;
  }

  /** [opts.marketingOptIn] is the user's explicit consent for promotional e-mails (never pre-ticked); [opts.language] picks their language. */
  async verifyCode(email: string, code: string, installationId: string, deviceKey: string, opts: { marketingOptIn?: boolean; language?: string } = {}): Promise<ApiResult<AccessSession>> {
    const r = await this.call("POST", "/v1/auth/otp/verify", { email, code, installationId, deviceKey, ...(typeof opts.marketingOptIn === "boolean" ? { marketingOptIn: opts.marketingOptIn } : {}), ...(opts.language ? { language: opts.language } : {}) });
    if (!r.ok) return r;
    const acct = r.value.account as { id?: string; email?: string } | undefined;
    if (typeof r.value.sessionToken !== "string" || !acct?.id || !acct.email) return { ok: false, error: "server" };
    return { ok: true, value: { token: r.value.sessionToken, email: acct.email, accountId: acct.id, entitlement: await this.entitlementFrom(r.value, installationId) } };
  }

  /**
   * Verifies the e-mail code WITHOUT an installation (first-launch gate): confirming an address must not start the trial or count as a business.
   * The session is stored where normal sign-in keeps it; the installation is linked later, when the owner starts the business.
   */
  async verifyEmail(email: string, code: string, opts: { marketingOptIn?: boolean; language?: string } = {}): Promise<ApiResult<{ token: string; email: string; accountId: string }>> {
    const r = await this.call("POST", "/v1/auth/otp/verify", { email, code, ...(typeof opts.marketingOptIn === "boolean" ? { marketingOptIn: opts.marketingOptIn } : {}), ...(opts.language ? { language: opts.language } : {}) });
    if (!r.ok) return r;
    const acct = r.value.account as { id?: string; email?: string } | undefined;
    if (typeof r.value.sessionToken !== "string" || !acct?.id || !acct.email) return { ok: false, error: "server" };
    return { ok: true, value: { token: r.value.sessionToken, email: acct.email, accountId: acct.id } };
  }

  /** The customer's current offer (server-side countdown), or none. */
  async promotionStatus(token: string): Promise<ApiResult<PromoStatus>> {
    const r = await this.call("GET", `/v1/promotions/status?productId=${encodeURIComponent(this.productId)}`, undefined, token);
    if (!r.ok) return r;
    const s = parsePromoStatus(r.value);
    return s ? { ok: true, value: s } : { ok: false, error: "server" };
  }

  /** Tells the server the real business is set up and its trial is running: the welcome offer countdown starts then (once per account, on the server's clock). */
  async activatePromotion(token: string, installationId: string): Promise<ApiResult<PromoStatus>> {
    const r = await this.call("POST", "/v1/promotions/activate", { productId: this.productId, installationId }, token);
    if (!r.ok) return r;
    const s = parsePromoStatus(r.value);
    return s ? { ok: true, value: s } : { ok: false, error: "server" };
  }

  async signOut(token: string): Promise<ApiResult<true>> {
    const r = await this.call("POST", "/v1/auth/signout", {}, token);
    return r.ok ? { ok: true, value: true } : r;
  }

  async plans(): Promise<ApiResult<PlanInfo[]>> {
    const r = await this.call("GET", `/v1/plans?productId=${encodeURIComponent(this.productId)}`);
    if (!r.ok) return r;
    const list = Array.isArray(r.value.plans) ? (r.value.plans as Record<string, unknown>[]) : null;
    if (!list) return { ok: false, error: "server" };
    return { ok: true, value: list.map((p) => ({ id: String(p.id), name: String(p.name), type: String(p.type), priceMinor: Number(p.priceMinor) || 0, currency: String(p.currency), durationDays: (p.durationDays as number | null) ?? null })) };
  }

  /** Creates a hosted checkout. The app opens `checkoutUrl` in the EXTERNAL browser; nothing is activated by returning from it. */
  async checkout(token: string, planId: string): Promise<ApiResult<CheckoutInfo>> {
    const r = await this.call("POST", "/v1/checkout", { planId }, token);
    if (!r.ok) return r;
    const url = r.value.checkoutUrl;
    if (typeof url !== "string" || !url.startsWith("https://") || typeof r.value.paymentRef !== "string") return { ok: false, error: "server" };
    return { ok: true, value: { paymentRef: r.value.paymentRef, checkoutUrl: url } };
  }

  async paymentStatus(token: string, ref: string): Promise<ApiResult<string>> {
    const r = await this.call("GET", `/v1/payments/${encodeURIComponent(ref)}`, undefined, token);
    return r.ok ? { ok: true, value: typeof r.value.status === "string" ? r.value.status : "unknown" } : r;
  }
}
