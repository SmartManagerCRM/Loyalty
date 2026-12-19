import { useEffect, useState } from "react";
import { PlayCircle, Rocket, Check } from "lucide-react";
import { EmailGateScreen } from "./EmailGateScreen";
import { useApp } from "../../app/AppContext";
import { switchEntry } from "../../app/entry";
import { Banner, Button, Card } from "../../components/ui";
import { LogoFull } from "../../components/Logo";
import { LANGUAGES } from "../../i18n";
import type { Language } from "../../domain/settings";

/** First screen of a fresh install: look around a fully populated demo shop, or start for real. Arabic / French / English from the very first screen. */
export function WelcomeScreen() {
  const { svc, settings, reloadSettings, t, access, gate } = useApp();
  // New visitors verify an e-mail (one-time code) before the demo or the business; then they choose. Without a backend there is nothing to verify.
  const [step, setStep] = useState<"welcome" | "verify" | "verified">("welcome");
  const [verified, setVerified] = useState(false);
  useEffect(() => { void gate?.isVerified().then(setVerified); }, [gate]);
  const go = (m: "demo" | "real") => { if (gate && !verified) setStep("verify"); else switchEntry(m); };
  const setLang = async (language: Language) => {
    await svc.settings.setUnguarded("locale", { ...settings.locale, language });
    await reloadSettings();
  };
  if (step === "verify" && gate) return <EmailGateScreen gate={gate} onVerified={() => { setVerified(true); setStep("verified"); }} onBack={() => setStep("welcome")} />;
  return (
    <div className="app">
      <main className="content no-nav">
        <div className="stack-lg">
          {step === "verified" ? <Banner tone="ok"><strong>{t("gate.verified")}</strong><div className="small">{t("gate.verifiedText")}</div></Banner> : null}
          <div className="row wrap" style={{ justifyContent: "center" }} role="group" aria-label={t("settings.language")}>
            {LANGUAGES.map((l) => (
              <button key={l.code} type="button" className={`chip ${settings.locale.language === l.code ? "on" : ""}`} onClick={() => void setLang(l.code)}>{l.label}</button>
            ))}
          </div>
          <LogoFull />
          <div style={{ textAlign: "center" }}>
            <h1 style={{ fontSize: "1.5rem" }}>{t("welcome.title")}</h1>
            <p className="muted" style={{ marginTop: 6 }}>{t("welcome.tagline")}</p>
          </div>
          <Card>
            <div className="stack">
              <span className="badge gold" style={{ alignSelf: "flex-start" }}>{t("welcome.demoChip")}</span>
              <h2 style={{ fontSize: "1.2rem" }}>{t("welcome.demoTitle")}</h2>
              <p>{t("welcome.demoText")}</p>
              <ul className="small muted" style={{ listStyle: "none", padding: 0, display: "grid", gap: 4 }}>
                {["welcome.demoP1", "welcome.demoP2", "welcome.demoP3"].map((k) => <li key={k} className="row" style={{ gap: 6 }}><Check size={14} color="var(--brand)" />{t(k)}</li>)}
              </ul>
              <Button variant="primary" block onClick={() => go("demo")}><PlayCircle size={18} /> {t("welcome.demoBtn")}</Button>
            </div>
          </Card>
          <Card>
            <div className="stack">
              <h2 style={{ fontSize: "1.2rem" }}>{t("welcome.startTitle")}</h2>
              <p>{access || __ACCESS_CONFIG__.activationUrl ? t("welcome.startTextTrial") : t("welcome.startTextLicense")}</p>
              <Button block onClick={() => go("real")}><Rocket size={18} /> {t(__ACCESS_CONFIG__.activationUrl ? "welcome.startBtnTrial" : "welcome.startBtnLicense")}</Button>
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
