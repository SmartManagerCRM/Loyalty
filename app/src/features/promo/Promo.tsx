import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Banner, Button, Sheet } from "../../components/ui";
import { openExternal } from "../../services/files";
import { formatMinor, offerLabel, remainingParts } from "../../domain/promo";
import type { PromoOffer } from "../../services/accessApi";

/** Re-renders every [ms] so the countdown moves; the value itself always comes from the monotonic clock. */
function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => { const id = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(id); }, [ms]);
}

function useOffer(): { offer: PromoOffer; remaining: number; label: string } | null {
  const { access, accessState: s, lang } = useApp();
  useTick();
  const offer = s?.promo.status?.offer;
  if (!access || !offer) return null;
  const remaining = access.remainingMs();
  if (remaining <= 0) return null;
  const p = offer.plans[0];
  return { offer, remaining, label: offerLabel(offer.percent, p ? { minor: p.discountMinor, currency: p.currency } : null, lang) };
}

/** "2 days, 14 hours" in the app language (plural forms follow the language's own rules). */
export function useRemainingText(ms: number): string {
  const { t, lang } = useApp();
  const p = remainingParts(ms);
  const unit = (u: "day" | "hour" | "minute", n: number) => {
    const cat = new Intl.PluralRules(lang).select(n);
    const key = `promo.${u}.${cat}`;
    const txt = t(key, { n });
    return txt === key ? t(`promo.${u}.other`, { n }) : txt;
  };
  if (p.days > 0) return t("promo.pair", { a: unit("day", p.days), b: unit("hour", p.hours) });
  if (p.hours > 0) return t("promo.pair", { a: unit("hour", p.hours), b: unit("minute", p.minutes) });
  return unit("minute", Math.max(1, p.minutes));
}

/** Slim, non-intrusive banner while the welcome offer runs. Tapping it re-opens the offer. */
export function PromoBanner() {
  const { access, t } = useApp();
  const o = useOffer();
  const text = useRemainingText(o?.remaining ?? 0);
  if (!o || !access) return null;
  return (
    <div style={{ padding: "8px 14px 0", maxWidth: 760, margin: "0 auto" }}>
      <Banner tone="info" action={<div style={{ marginTop: 6 }}><Button sm variant="soft" onClick={() => access.showWelcomeAgain()}><Gift size={14} /> {t("promo.claim")}</Button></div>}>
        <strong>{t("promo.bannerTitle")}</strong>
        <div className="small">{t("promo.bannerText", { off: o.label })}</div>
        <div className="small muted">{t("promo.expiresIn", { time: text })}</div>
      </Banner>
    </div>
  );
}

/** Welcome offer screen: shown once after the business starts, and again from the banner. Dismissing it never loses the offer. */
export function PromoWelcome() {
  const { access, accessState: s, t, lang, date } = useApp();
  const o = useOffer();
  const text = useRemainingText(o?.remaining ?? 0);
  const [selected, setSelected] = useState<string | null>(null);
  if (!access || !s || !o || !s.promo.showWelcome) return null;
  const plans = o.offer.plans;
  const chosen = selected ?? plans[0]?.planId ?? null;
  const close = () => void access.dismissWelcome();
  const subscribe = () => { close(); if (chosen) void access.upgrade(chosen, openExternal); };
  return (
    <Sheet
      title={t("promo.title")}
      onClose={close}
      footer={<><Button onClick={close}>{t("promo.continue")}</Button><Button variant="primary" disabled={!chosen} onClick={subscribe}>{t("promo.subscribe", { off: o.label })}</Button></>}
    >
      <div className="stack">
        <p className="muted">{t("promo.sub")}</p>
        <h3 style={{ color: "var(--brand)" }}>{t("promo.getOff", { off: o.label })}</h3>
        <p>{t("promo.within", { hours: Math.round((o.offer.expiresAtMs - o.offer.activatedAtMs) / 3_600_000), off: o.label })}</p>
        {plans.map((p) => (
          <label key={p.planId} className="row between wrap" style={{ gap: 8, cursor: plans.length > 1 ? "pointer" : "default" }}>
            <span className="row" style={{ gap: 8 }}>
              {plans.length > 1 ? <input type="radio" name="promo-plan" checked={chosen === p.planId} onChange={() => setSelected(p.planId)} /> : null}
              <span><strong>{p.name}</strong><div className="small muted">{t("promo.regular")}: <s>{formatMinor(p.listPriceMinor, p.currency, lang)}</s></div></span>
            </span>
            <span style={{ textAlign: "end" }}><strong style={{ fontSize: "1.15rem" }}>{formatMinor(p.finalPriceMinor, p.currency, lang)}</strong><div className="small">−{formatMinor(p.discountMinor, p.currency, lang)}</div></span>
          </label>
        ))}
        <Banner tone="warn">
          <strong>{t("promo.expiresIn", { time: text })}</strong>
          <div className="small">{t("promo.endsOn", { date: date(new Date(o.offer.expiresAtMs).toISOString(), true) })}</div>
        </Banner>
        <p className="small muted">{t("promo.trialNote")}</p>
      </div>
    </Sheet>
  );
}
