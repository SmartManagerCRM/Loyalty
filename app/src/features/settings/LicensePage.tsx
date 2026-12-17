import { useEffect, useState } from "react";
import { Copy, FileUp, KeyRound, RefreshCw, Share2 } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Page } from "../../components/Page";
import { Badge, Banner, Button, Card, TextArea, TextField } from "../../components/ui";
import { copyText, pickTextFile, saveAndShare } from "../../services/files";
import { DomainError } from "../../database/db";
import { MAX_CLOCK_REVIEWS } from "../../services/licensing";

export function LicensePage() {
  const { license, licenseStatus: s, t, date, toast, fail, num, access, accessState: a } = useApp();
  // The account plan (trial / paid / activated by SmartManager) also licenses the app: it is shown here too and refreshed when the page opens.
  useEffect(() => { void access?.sync(true).catch(() => undefined); }, [access]);
  const planGranted = !!a?.decision.granted;
  const [ref, setRef] = useState("");
  const [paste, setPaste] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const req = license.buildActivationRequest(ref.trim() || s.payload?.customerReference || undefined);
  const p = s.payload;

  const activate = async (text: string) => {
    setBusy(true); setError(null);
    try { await license.importLicense(text); toast(t("activation.success")); setPaste(""); }
    catch (e) { if (e instanceof DomainError) setError(t(`err.${e.code}`)); else fail(e); }
    finally { setBusy(false); }
  };

  return (
    <Page title={t("more.license")} back>
      <div className="stack-lg">
        {access && a ? (
          <Card>
            <div className="stack">
              <div className="row between"><h3>{t("license.planTitle")}</h3><Badge tone={a.decision.granted ? (a.decision.state === "trial" ? "info" : "brand") : "danger"}>{t(`acc.state.${a.decision.state}`)}</Badge></div>
              {a.decision.expiresAtMs && a.decision.state !== "full" ? <p className="small">{t(a.decision.granted ? "acc.until" : "acc.endedOn", { date: date(new Date(a.decision.expiresAtMs).toISOString(), false) })}</p> : null}
              {a.email ? <p className="small muted">{t("acc.signedInAs", { email: a.email })}</p> : <p className="small muted">{t("acc.signInToUnlock")}</p>}
              {a.entitlement?.source === "manual" ? <p className="small muted">{t("acc.activatedBySm")}</p> : null}
              <Button busy={a.busy} onClick={async () => toast(t((await access.refreshStatus()) ? "acc.refreshed" : "acc.refreshFailed"))}><RefreshCw size={16} /> {t("acc.refresh")}</Button>
            </div>
          </Card>
        ) : null}
        {s.kind !== "active" && planGranted ? (
          // The account plan already licenses the app: never show the offline-license "Not activated / Import a license" prompt next to it.
          <Banner tone="ok">
            <strong>{t("license.viaAccount.title")}</strong>
            <div className="small">{t("license.viaAccount.text")}</div>
          </Banner>
        ) : (
          <Banner tone={s.kind === "active" ? "ok" : s.kind === "expired" ? "danger" : "warn"}>
            <strong>{t(`license.status.${s.kind}`)}</strong>
            <div className="small">{t(`license.explain.${s.kind}`)}</div>
          </Banner>
        )}
        {p ? (
          <Card>
            <div className="kv"><span className="muted">{t("license.type")}</span><strong>{t(`license.type.${p.licenseType}`)}</strong></div>
            <div className="kv"><span className="muted">{t("license.reference")}</span><strong>{p.customerReference || "—"}</strong></div>
            <div className="kv"><span className="muted">{t("license.validFrom")}</span><strong>{date(p.validFrom.slice(0, 10))}</strong></div>
            <div className="kv"><span className="muted">{t("license.validUntil")}</span><strong>{p.expiresAt ? date(p.expiresAt, true) : t("license.noExpiry")}</strong></div>
            {s.validity?.daysRemaining != null && s.kind === "active" ? <div className="kv"><span className="muted">{t("license.daysLeft")}</span><strong className="num">{num(Math.max(0, s.validity.daysRemaining))}</strong></div> : null}
            <div className="kv"><span className="muted">{t("license.id")}</span><span className="mono small ltr">{p.licenseId}</span></div>
            <div className="kv"><span className="muted">{t("license.features")}</span><strong>{p.features.join(", ")}</strong></div>
          </Card>
        ) : null}
        {s.kind === "clock_anomaly" ? (
          <Banner tone="warn" action={<Button sm onClick={async () => { try { await license.reviewClock(); toast(t("common.done")); } catch (e) { fail(e); } }} disabled={s.clockReviewsLeft <= 0}>{t("license.confirmClock")}</Button>}>
            {t("license.clockHelp", { left: s.clockReviewsLeft, max: MAX_CLOCK_REVIEWS })}
          </Banner>
        ) : null}
        <Banner>{t("license.dataSafe")}</Banner>

        <Card><div className="stack">
          <h3><KeyRound size={18} style={{ verticalAlign: "-3px" }} /> {t(s.kind !== "active" && planGranted ? "license.offlineOptional" : "license.renew")}</h3>
          <p className="muted small">{t("license.renewText")}</p>
          <div><div className="small muted">{t("activation.deviceCode")}</div><div className="mono strong ltr" data-testid="device-code">{license.fingerprint}</div></div>
          <TextField label={t("activation.reference")} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} />
          <div className="row wrap">
            <Button onClick={() => void saveAndShare(req.filename, req.fileText, "application/json").catch(fail)}><Share2 />{t("activation.shareRequest")}</Button>
            <Button onClick={async () => toast((await copyText(req.compactText)) ? t("common.copied") : t("common.copyFailed"))}><Copy />{t("activation.copyRequest")}</Button>
          </div>
          <Button variant="primary" busy={busy} onClick={async () => { try { const f = await pickTextFile("*/*"); if (f) await activate(f.text); } catch (e) { fail(e); } }}><FileUp />{t("activation.chooseFile")}</Button>
          <TextArea label={t("activation.pasteLabel")} value={paste} onChange={(e) => setPaste(e.target.value)} dir="ltr" placeholder="SMLYLIC1:…" />
          <Button busy={busy} disabled={!paste.trim()} onClick={() => void activate(paste)}>{t("activation.activate")}</Button>
          {error ? <p className="err" role="alert">{error}</p> : null}
        </div></Card>
        <p className="small muted">{t("license.deviceNote")}</p>
      </div>
    </Page>
  );
}
