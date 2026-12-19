import { AccessDecision, AccessEntitlement, AccessKey, decideAccess, provisionalEntitlement, verifyEntitlement } from "../domain/access";
import type { AccessApi, AccessApiError, PlanInfo, PromoStatus } from "./accessApi";
import type { SecureKV } from "./licensing";

export type AccessMessage =
  | "code_sent" | "signed_in" | "signed_out" | "code_invalid" | "bad_email" | "too_soon" | "network" | "payment_confirmed" | "payment_pending"
  | "payment_failed" | "restored" | "not_signed_in" | "payments_unavailable" | "email_unavailable" | "error";

/** The customer's welcome offer. [fetchedAtMono] is performance.now() at the fetch: the countdown never trusts the phone's date. */
export interface PromoUi { status: PromoStatus | null; fetchedAtMono: number; showWelcome: boolean }

export interface AccessUi {
  ready: boolean;
  decision: AccessDecision;
  entitlement: AccessEntitlement | null;
  /** Local 7-day trial used only until this phone has reached the server once. */
  provisional: boolean;
  email: string | null;
  busy: boolean;
  codeSent: boolean;
  plans: PlanInfo[];
  message: AccessMessage | null;
  pendingPayment: string | null;
  promo: PromoUi;
}

const K = { inst: "acc.inst", key: "acc.devkey", ent: "acc.ent", token: "acc.token", email: "acc.email", seen: "acc.seen", first: "acc.first", pending: "acc.pending", promoAct: "acc.promo.act", welcome: "acc.promo.welcome.", linked: "acc.linked" };
const MIN_SYNC_GAP = 15 * 60_000;

function randomId(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Account / trial / entitlement logic. Business data never leaves the phone: the only data sent is the installation id, a random device key,
 * the app version and the e-mail used to sign in. The offline license (License Manager) is not handled here and is never touched.
 */
export class AccessRuntime {
  private ui: AccessUi = {
    ready: false, decision: decideAccess(null, 0, null), entitlement: null, provisional: true, email: null, busy: false, codeSent: false, plans: [], message: null, pendingPayment: null,
    promo: { status: null, fetchedAtMono: 0, showWelcome: false },
  };
  private businessIsReady = false;
  private listeners = new Set<(s: AccessUi) => void>();
  private installationId = "";
  private deviceKey = "";
  private lastSync = 0;
  private lastReached = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    readonly api: AccessApi,
    private readonly kv: SecureKV,
    private readonly keys: AccessKey[],
    private readonly productId: string,
    private readonly appVersion: string,
    private readonly platform: string,
    private readonly nowFn: () => number = Date.now,
    private readonly provisionalDays = 7,
    private readonly pollGapMs = 5_000,
    private readonly monoFn: () => number = () => performance.now(),
  ) {}

  get state(): AccessUi {
    return this.ui;
  }
  subscribe(fn: (s: AccessUi) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<AccessUi>) {
    this.ui = { ...this.ui, ...patch };
    this.listeners.forEach((l) => l(this.ui));
  }

  /** Loads identity, makes the first (local) decision immediately, then syncs with the server in the background. */
  async start(): Promise<void> {
    try {
      this.installationId = (await this.kv.get(K.inst)) || "";
      if (!this.installationId) { this.installationId = "inst-" + randomId(12); await this.kv.set(K.inst, this.installationId); }
      this.deviceKey = (await this.kv.get(K.key)) || "";
      if (!this.deviceKey) { this.deviceKey = "dk-" + randomId(24); await this.kv.set(K.key, this.deviceKey); }
      if (!(await this.kv.get(K.first))) await this.kv.set(K.first, String(this.nowFn()));
      await this.recompute(true);
    } catch {
      this.set({ ready: true, provisional: true });
    }
    this.timer ??= setInterval(() => void this.recompute().catch(() => undefined), 60_000);
    void this.sync(true).catch(() => undefined);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async cached(): Promise<AccessEntitlement | null> {
    const raw = await this.kv.get(K.ent);
    if (!raw) return null;
    const v = await verifyEntitlement(raw, this.keys, this.productId, this.installationId);
    return v.ok ? v.entitlement : null;
  }

  private async recompute(ready = this.ui.ready): Promise<void> {
    const now = this.nowFn();
    const last = Number((await this.kv.get(K.seen)) || 0) || null;
    const real = await this.cached();
    const first = Number((await this.kv.get(K.first)) || now) || now;
    const ent = real ?? provisionalEntitlement(this.productId, this.installationId, first, this.provisionalDays);
    await this.kv.set(K.seen, String(Math.max(now, last ?? 0)));
    const email = (await this.kv.get(K.email)) || null;
    const pending = (await this.kv.get(K.pending)) || null;
    this.set({ ready, decision: decideAccess(ent, now, last), entitlement: real, provisional: real === null, email, pendingPayment: pending });
  }

  private async accept(raw: string): Promise<void> {
    await this.kv.set(K.ent, raw);
    await this.recompute();
  }

  /** Registers (the first call starts the server-side trial) or refreshes the signed entitlement. Safe offline: failures change nothing. */
  async sync(force = false): Promise<void> {
    if (!this.api.configured) return;
    const now = this.nowFn();
    if (!force && now - this.lastSync < MIN_SYNC_GAP) return;
    this.lastSync = now;
    const r = await this.api.register(this.installationId, this.deviceKey, this.appVersion, this.platform);
    this.lastReached = r.ok;
    if (r.ok) await this.accept(r.value.raw);
    if (this.ui.plans.length === 0) {
      const p = await this.api.plans();
      if (p.ok) this.set({ plans: p.value });
    }
    if (r.ok) await this.syncPromo().catch(() => undefined); // offers are optional: never break the trial / entitlement sync
  }

  /** The business is set up and running: from now on the welcome offer may start (it never starts before this, e.g. while only the e-mail is being verified). */
  async businessReady(): Promise<void> {
    this.businessIsReady = true;
    await this.syncPromo().catch(() => undefined);
  }

  /**
   * Welcome offer: needs a signed-in account whose installation the server linked (sign-in links it). The first time after the business is ready the server is told
   * (that is when the countdown starts, on the server's clock); afterwards the status is just refreshed.
   */
  private async syncPromo(): Promise<void> {
    if (!this.api.configured || !this.businessIsReady) return;
    const t = await this.token();
    if (!t) { this.set({ promo: { status: null, fetchedAtMono: 0, showWelcome: false } }); return; }
    if ((await this.kv.get(K.linked)) !== "1") {
      // The account was verified before this installation existed (first-launch gate): attach it, exactly like "Restore purchase" does.
      const l = await this.api.restorePurchase(t, this.installationId);
      if (!l.ok) {
        if (l.error === "unauthorized") { await this.kv.set(K.token, ""); await this.kv.set(K.email, ""); await this.recompute(); }
        return;
      }
      await this.accept(l.value.raw); await this.kv.set(K.linked, "1");
    }
    const first = (await this.kv.get(K.promoAct)) !== "1";
    const r = first ? await this.api.activatePromotion(t, this.installationId) : await this.api.promotionStatus(t);
    if (!r.ok) {
      if (r.error === "unauthorized") { await this.kv.set(K.token, ""); await this.kv.set(K.email, ""); await this.recompute(); this.set({ promo: { status: null, fetchedAtMono: 0, showWelcome: false } }); }
      return;
    }
    if (first) await this.kv.set(K.promoAct, "1");
    const offer = r.value.offer;
    const seen = offer ? (await this.kv.get(K.welcome + offer.entitlementId)) === "1" : true;
    this.set({ promo: { status: r.value, fetchedAtMono: this.monoFn(), showWelcome: !!offer && !seen } });
  }

  /** The welcome pop-up is shown once per offer; dismissing it never affects eligibility. */
  async dismissWelcome(): Promise<void> {
    const offer = this.ui.promo.status?.offer;
    if (offer) await this.kv.set(K.welcome + offer.entitlementId, "1");
    this.set({ promo: { ...this.ui.promo, showWelcome: false } });
  }
  showWelcomeAgain(): void {
    if (this.ui.promo.status?.offer) this.set({ promo: { ...this.ui.promo, showWelcome: true } });
  }
  /** Remaining time of the current offer in ms (0 when none), from the monotonic clock. */
  remainingMs(): number {
    const p = this.ui.promo, o = p.status?.offer;
    return o ? Math.max(0, o.expiresAtMs - (p.status!.serverNowMs + Math.max(0, this.monoFn() - p.fetchedAtMono))) : 0;
  }

  /**
   * Pulls the latest signed entitlement now (Account and License pages: on open and from their Refresh button), so a license SmartManager
   * activated for the signed-in e-mail (admin panel or website payment) shows without waiting for the next app start. Returns false offline.
   */
  async refreshStatus(): Promise<boolean> {
    this.busy(true);
    try { await this.sync(true); return this.lastReached; } catch { return false; } finally { this.busy(false); }
  }

  async onResume(): Promise<void> {
    await this.recompute();
    if (this.ui.pendingPayment) await this.pollPayment(this.ui.pendingPayment, 1);
    else await this.sync();
  }

  dismissMessage() { this.set({ message: null }); }
  cancelCode() { this.set({ codeSent: false }); }
  private say(m: AccessMessage | null) { this.set({ message: m }); }
  private busy(b: boolean) { this.set({ busy: b }); }

  private mapError(e: AccessApiError): AccessMessage {
    switch (e) {
      case "network": return "network";
      case "invalid_code": return "code_invalid";
      case "bad_email": return "bad_email";
      case "too_soon": case "rate_limited": return "too_soon";
      case "payments_not_configured": return "payments_unavailable";
      case "email_not_configured": return "email_unavailable";
      case "unauthorized": return "not_signed_in";
      default: return "error";
    }
  }

  async requestCode(email: string): Promise<void> {
    this.busy(true);
    const r = await this.api.requestCode(email.trim());
    if (r.ok) this.set({ codeSent: true, message: "code_sent" });
    else this.say(this.mapError(r.error));
    this.busy(false);
  }

  async verifyCode(email: string, code: string, opts: { marketingOptIn?: boolean; language?: string } = {}): Promise<void> {
    this.busy(true);
    const r = await this.api.verifyCode(email.trim(), code.trim(), this.installationId, this.deviceKey, opts);
    if (r.ok) {
      await this.kv.set(K.token, r.value.token);
      await this.kv.set(K.email, r.value.email);
      await this.kv.set(K.linked, "1"); await this.kv.set(K.promoAct, ""); // the server linked this installation: tell it about the business next
      // Signing in only attaches the purchase side; local business data is never touched or replaced.
      this.set({ codeSent: false, message: "signed_in" });
      await this.sync(true);
      await this.recompute();
    } else this.say(this.mapError(r.error));
    this.busy(false);
  }

  async signOut(): Promise<void> {
    const t = await this.token();
    if (t) await this.api.signOut(t);
    await this.kv.set(K.token, "");
    await this.kv.set(K.email, "");
    await this.kv.set(K.promoAct, ""); await this.kv.set(K.linked, "");
    this.set({ promo: { status: null, fetchedAtMono: 0, showWelcome: false } });
    await this.recompute();
    this.say("signed_out");
  }

  private async token(): Promise<string | null> {
    return (await this.kv.get(K.token)) || null;
  }
  get signedIn(): boolean { return !!this.ui.email; }

  /** Hosted checkout in the EXTERNAL browser. Returning from the browser activates nothing; only a verified webhook does. */
  async upgrade(planId: string, openUrl: (url: string) => void): Promise<void> {
    const t = await this.token();
    if (!t) return this.say("not_signed_in");
    this.busy(true);
    const r = await this.api.checkout(t, planId);
    if (r.ok) {
      await this.kv.set(K.pending, r.value.paymentRef);
      this.set({ pendingPayment: r.value.paymentRef, message: "payment_pending" });
      openUrl(r.value.checkoutUrl);
    } else this.say(this.mapError(r.error));
    this.busy(false);
    if (this.ui.pendingPayment) await this.pollPayment(this.ui.pendingPayment, 24);
  }

  private async pollPayment(ref: string, attempts: number, gapMs = this.pollGapMs): Promise<void> {
    const t = await this.token();
    if (!t) return;
    for (let i = 0; i < attempts; i++) {
      const r = await this.api.paymentStatus(t, ref);
      if (r.ok && r.value === "succeeded") {
        await this.kv.set(K.pending, "");
        this.set({ pendingPayment: null });
        await this.sync(true);
        return this.say("payment_confirmed");
      }
      if (r.ok && r.value === "failed") {
        await this.kv.set(K.pending, "");
        this.set({ pendingPayment: null });
        return this.say("payment_failed");
      }
      if (i < attempts - 1) await new Promise((res) => setTimeout(res, gapMs));
    }
  }

  /** Restores the PURCHASE (entitlements of the verified account). Never business data: that is Backup & Restore. */
  async restorePurchase(): Promise<void> {
    const t = await this.token();
    if (!t) return this.say("not_signed_in");
    this.busy(true);
    const r = await this.api.restorePurchase(t, this.installationId);
    if (r.ok) { await this.accept(r.value.raw); this.say("restored"); } else this.say(this.mapError(r.error));
    this.busy(false);
  }

  /** What the AI assistant uses to identify this installation to the backend (same as for the trial). */
  credentials(): { installationId: string; deviceKey: string } {
    return { installationId: this.installationId, deviceKey: this.deviceKey };
  }
  registerNow(): Promise<void> {
    return this.sync(true);
  }
}
