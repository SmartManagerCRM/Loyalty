import { useEffect } from "react";
import { useApp } from "../../app/AppContext";
import { Page } from "../../components/Page";
import { RefreshCw } from "lucide-react";
import { Badge, Banner, Button, Card } from "../../components/ui";
import { AccountPanel } from "./AccountPanel";
import { ownsLifetime } from "../../domain/ownership";

export function AccountPage() {
  const { access, accessState: s, licenseStatus, t, date, toast } = useApp();
  useEffect(() => { void access?.sync(true); }, [access]);
  if (!access || !s) {
    return <Page title={t("acc.title")} back><Card><p className="muted">{t("acc.notConfigured")}</p></Card></Page>;
  }
  const d = s.decision;
  const tone = d.granted ? (d.state === "trial" ? "info" : "brand") : "danger";
  const licensed = licenseStatus.kind === "active";
  const e = s.entitlement;
  const owned = ownsLifetime(e);
  const paid = owned && e?.source === "payment";
  return (
    <Page title={t("acc.title")} back>
      <div className="stack">
        <Card>
          <div className="stack">
            <div className="row between"><h3>{t("acc.status")}</h3><Badge tone={tone}>{t(`acc.state.${d.state}`)}</Badge></div>
            {paid ? <Banner tone="ok"><strong>{t("acc.paidTitle")}</strong><div className="small">{t("acc.paidText", { date: date(new Date(e!.startsAtMs).toISOString(), false) })}</div></Banner> : owned ? <Banner tone="ok">{t("acc.lifetimeNoPay")}</Banner> : null}
            {licensed ? <p className="small muted">{t("acc.licenseActive")}</p> : null}
            {d.expiresAtMs && d.state !== "full" ? <p className="small">{t(d.granted ? "acc.until" : "acc.endedOn", { date: date(new Date(d.expiresAtMs).toISOString(), false) })}{d.granted && d.daysLeft !== null ? ` · ${t("acc.daysLeft", { n: d.daysLeft })}` : ""}</p> : null}
            {s.provisional && d.granted ? <p className="small muted">{t("acc.provisional")}</p> : null}
            {!d.granted ? <p className="small">{t("acc.readOnlyNote")}</p> : null}
            {s.entitlement?.source === "manual" ? <p className="small muted">{t("acc.activatedBySm")}</p> : null}
            {!s.email ? <p className="small muted">{t("acc.signInToUnlock")}</p> : null}
            <Button busy={s.busy} onClick={async () => toast(t((await access.refreshStatus()) ? "acc.refreshed" : "acc.refreshFailed"))}><RefreshCw size={16} /> {t("acc.refresh")}</Button>
          </div>
        </Card>
        <AccountPanel />
      </div>
    </Page>
  );
}
