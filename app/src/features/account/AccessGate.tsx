import { KeyRound, Lock } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Button, Card } from "../../components/ui";
import { LogoFull } from "../../components/Logo";
import { AccountPanel } from "./AccountPanel";

/** Shown when no offline license is active AND the trial/paid access is not granted. */
export function AccessGate({ onLicense, onReadOnly, canReadOnly }: { onLicense(): void; onReadOnly(): void; canReadOnly: boolean }) {
  const { accessState: s, t } = useApp();
  const ended = s?.decision.state === "expired" || s?.decision.state === "suspended" || s?.decision.state === "revoked";
  return (
    <div className="app">
      <main className="content no-nav">
        <div className="stack-lg">
          <LogoFull />
          <div className="hero">
            <div className="row"><Lock size={18} /><h2 style={{ fontSize: "1.3rem" }}>{t(ended ? "acc.gate.endedTitle" : "acc.gate.title")}</h2></div>
            <p className="muted" style={{ marginTop: 6 }}>{t(ended ? "acc.gate.endedText" : "acc.gate.text")}</p>
          </div>
          <AccountPanel />
          <Card>
            <div className="stack">
              <Button block onClick={onLicense}><KeyRound size={16} /> {t("acc.haveLicense")}</Button>
              {canReadOnly ? <Button block variant="soft" onClick={onReadOnly}>{t("acc.continueReadOnly")}</Button> : null}
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
