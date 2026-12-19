import { useState } from "react";
import { Mail, LogOut, RefreshCw, CreditCard, Check } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Banner, Button, Card, TextField } from "../../components/ui";
import { openExternal } from "../../services/files";
import type { PlanInfo } from "../../services/accessApi";
import { formatMinor } from "../../domain/promo";
import { ownsLifetime, purchasablePlans } from "../../domain/ownership";

export function formatPrice(p: PlanInfo, lang: string): string {
  try {
    return new Intl.NumberFormat(lang, { style: "currency", currency: p.currency }).format(p.priceMinor / 100);
  } catch {
    return `${(p.priceMinor / 100).toFixed(2)} ${p.currency}`;
  }
}

/** Sign-in by e-mail code, plans + hosted checkout, restore purchase. Shared by the Account page and the locked/upgrade screen. */
export function AccountPanel({ showPlans = true }: { showPlans?: boolean }) {
  const { access, accessState: s, t, settings } = useApp();
  const [email, setEmail] = useState(s?.email ?? "");
  const [code, setCode] = useState("");
  if (!access || !s) return null;
  const lang = settings.locale.language;
  const owned = ownsLifetime(s.entitlement);
  const plans = purchasablePlans(s.plans, s.entitlement);
  const msgTone = s.message === "signed_in" || s.message === "payment_confirmed" || s.message === "restored" || s.message === "code_sent" || s.message === "signed_out" ? "ok" : s.message === "payment_pending" ? "info" : "warn";

  return (
    <div className="stack">
      {s.message ? <Banner tone={msgTone}>{t(`acc.msg.${s.message}`)}</Banner> : null}

      {showPlans ? (
        <Card>
          <div className="stack">
            <h3>{t("acc.plansTitle")}</h3>
            {!owned ? <p className="muted small">{t("acc.plansText")}</p> : null}
            {owned && plans.length === 0 ? (
              <>
                <Button variant="primary" disabled><Check size={16} /> {t("acc.nothingToUpgrade")}</Button>
                <p className="small muted">{t("acc.nothingNote")}</p>
              </>
            ) : null}
            {!owned && plans.length === 0 ? <p className="muted small">{t("acc.noPlans")}</p> : null}
            {plans.map((p) => (
              <div key={p.id} className="row between wrap" style={{ gap: 8 }}>
                <div>
                  <strong>{p.name}</strong>
                  <div className="small muted">{p.type === "lifetime" ? t("acc.oneTime") : p.durationDays ? t("acc.forDays", { n: p.durationDays }) : ""}</div>
                </div>
                {(() => {
                  // The server decides the price (a running welcome offer is applied there); this only shows it.
                  const deal = s.promo.status?.offer?.plans.find((x) => x.planId === p.id);
                  return (
                    <Button variant="primary" busy={s.busy} disabled={!s.email} onClick={() => void access.upgrade(p.id, openExternal)}>
                      <CreditCard size={16} /> {deal ? <><s style={{ opacity: 0.7 }}>{formatMinor(deal.listPriceMinor, deal.currency, lang)}</s>&nbsp;{formatMinor(deal.finalPriceMinor, deal.currency, lang)}</> : formatPrice(p, lang)}
                    </Button>
                  );
                })()}
              </div>
            ))}
            {!s.email && plans.length > 0 ? <p className="small muted">{t("acc.signInToBuy")}</p> : null}
            {s.pendingPayment ? <Banner tone="info">{t("acc.msg.payment_pending")}</Banner> : null}
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="stack">
          <h3>{t("acc.signInTitle")}</h3>
          {s.email ? (
            <>
              <div className="row"><Check size={16} color="var(--brand)" /><span>{t("acc.signedInAs", { email: s.email })}</span></div>
              <div className="row wrap">
                <Button busy={s.busy} onClick={() => void access.restorePurchase()}><RefreshCw size={16} /> {t("acc.restore")}</Button>
                <Button variant="soft" onClick={() => void access.signOut()}><LogOut size={16} /> {t("acc.signOut")}</Button>
              </div>
            </>
          ) : (
            <>
              <p className="muted small">{t("acc.signInText")}</p>
              <TextField label={t("acc.email")} type="email" inputMode="email" autoComplete="email" value={email} disabled={s.codeSent} onChange={(e) => setEmail(e.target.value)} />
              {s.codeSent ? (
                <>
                  <TextField label={t("acc.code")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                  <div className="row wrap">
                    <Button variant="primary" busy={s.busy} disabled={code.length !== 6} onClick={() => void access.verifyCode(email, code)}>{t("acc.verify")}</Button>
                    <Button variant="soft" onClick={() => { access.cancelCode(); setCode(""); }}>{t("acc.changeEmail")}</Button>
                  </div>
                </>
              ) : (
                <Button variant="primary" busy={s.busy} disabled={!email.includes("@")} onClick={() => void access.requestCode(email)}><Mail size={16} /> {t("acc.sendCode")}</Button>
              )}
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
