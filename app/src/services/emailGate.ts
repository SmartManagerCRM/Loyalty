import type { AccessApi, AccessApiError } from "./accessApi";
import type { SecureKV } from "./licensing";

export type GateError = "bad_email" | "invalid_code" | "too_soon" | "network" | "unavailable" | "other";
export interface GateUi { codeSent: boolean; email: string; busy: boolean; error: GateError | null; verified: boolean }

/** Same storage keys as the normal sign-in, so the account runtime finds the verified session when the business starts. */
export const GATE_KEYS = { token: "acc.token", email: "acc.email", linked: "acc.linked", promoAct: "acc.promo.act" };

function failure(e: AccessApiError): GateError {
  switch (e) {
    case "bad_email": return "bad_email";
    case "invalid_code": return "invalid_code";
    case "too_soon": case "rate_limited": return "too_soon";
    case "network": return "network";
    case "email_not_configured": case "not_configured": return "unavailable";
    default: return "other";
  }
}

/**
 * First-launch e-mail verification (the existing passwordless one-time code). It verifies ownership of the address and keeps the session, but it
 * never registers an installation, so it cannot start the free trial or the welcome-offer countdown: those start only when the owner starts the business.
 */
export class EmailGate {
  private ui: GateUi = { codeSent: false, email: "", busy: false, error: null, verified: false };
  private listeners = new Set<(s: GateUi) => void>();
  constructor(private readonly api: AccessApi, private readonly kv: SecureKV, private readonly language: () => string) {}

  get state(): GateUi { return this.ui; }
  subscribe(fn: (s: GateUi) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private set(p: Partial<GateUi>) { this.ui = { ...this.ui, ...p }; this.listeners.forEach((l) => l(this.ui)); }

  async isVerified(): Promise<boolean> {
    const v = !!(await this.kv.get(GATE_KEYS.token));
    if (v !== this.ui.verified) this.set({ verified: v });
    return v;
  }

  async requestCode(email: string): Promise<void> {
    if (this.ui.busy) return;
    const e = email.trim();
    this.set({ busy: true, error: null });
    const r = await this.api.requestCode(e);
    if (r.ok) this.set({ busy: false, codeSent: true, email: e });
    else this.set({ busy: false, error: failure(r.error) });
  }

  async verify(code: string, marketingOptIn: boolean): Promise<void> {
    if (this.ui.busy || !this.ui.codeSent) return;
    this.set({ busy: true, error: null });
    const r = await this.api.verifyEmail(this.ui.email, code.trim(), { marketingOptIn, language: this.language() });
    if (!r.ok) return this.set({ busy: false, error: failure(r.error) });
    await this.kv.set(GATE_KEYS.token, r.value.token);
    await this.kv.set(GATE_KEYS.email, r.value.email);
    await this.kv.set(GATE_KEYS.linked, "");
    await this.kv.set(GATE_KEYS.promoAct, "");
    this.set({ busy: false, verified: true, error: null });
  }

  changeEmail(): void { this.set({ codeSent: false, error: null }); }
}
