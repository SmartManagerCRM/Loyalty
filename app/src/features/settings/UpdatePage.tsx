import { useApp } from "../../app/AppContext";
import { Page } from "../../components/Page";
import { Banner, Button, Card } from "../../components/ui";

export function UpdatePage() {
  const { updates, updateState: s, t, appVersion } = useApp();
  return (
    <Page title={t("upd.title")} back>
      <div className="stack">
        <Card>
          <div className="stack">
            <div className="kv"><span className="muted">{t("upd.installed")}</span><strong>v{appVersion}</strong></div>
            {!updates.enabled ? <p className="muted small">{t("upd.notAvailable")}</p> : null}
            {s.available ? (
              <>
                <Banner tone="info"><strong>{t("upd.available", { version: s.available.versionName })}</strong>{s.available.notes ? <div className="small">{s.available.notes}</div> : null}</Banner>
                <UpdateActions />
              </>
            ) : updates.enabled ? (
              <>
                {s.upToDate ? <Banner tone="ok">{t("upd.upToDate")}</Banner> : null}
                {s.problem === "network" ? <Banner tone="warn">{t("upd.err.network")}</Banner> : null}
                <Button variant="primary" busy={s.checking} onClick={() => void updates.check(true)}>{t("upd.check")}</Button>
                <p className="hint">{t("upd.autoNote")}</p>
              </>
            ) : null}
          </div>
        </Card>
      </div>
    </Page>
  );
}

export function UpdateActions() {
  const { updates, updateState: s, t } = useApp();
  if (!s.available) return null;
  return (
    <div className="stack">
      {s.problem ? <Banner tone="warn">{t(`upd.err.${s.problem}`)}</Banner> : null}
      <div className="row wrap">
        <Button variant="primary" busy={s.downloading} onClick={() => void updates.update()}>{s.downloading ? t("upd.downloading", { percent: s.percent }) : t("upd.now")}</Button>
        {!s.downloading ? <Button variant="soft" onClick={() => void updates.later()}>{t("upd.later")}</Button> : null}
      </div>
    </div>
  );
}
