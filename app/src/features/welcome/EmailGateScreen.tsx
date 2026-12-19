import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Banner, Button, Card, Check, TextField } from "../../components/ui";
import { LogoFull } from "../../components/Logo";
import type { EmailGate, GateUi } from "../../services/emailGate";

const RESEND_MS = 60_000;
const ERR_KEY: Record<string, string> = { bad_email: "acc.msg.bad_email", invalid_code: "acc.msg.code_invalid", too_soon: "acc.msg.too_soon", network: "acc.msg.network", unavailable: "acc.msg.email_unavailable", other: "acc.msg.error" };

/** First launch: confirm ownership of an e-mail address with a one-time code before the demo or the business (existing passwordless sign-in code). */
export function EmailGateScreen({ gate, onVerified, onBack }: { gate: EmailGate; onVerified(): void; onBack(): void }) {
  const { t, lang } = useApp();
  const [s, setS] = useState<GateUi>(gate.state);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [optIn, setOptIn] = useState(false); // never pre-ticked: promotional e-mails need an explicit yes
  const [resendAt, setResendAt] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => gate.subscribe(setS), [gate]);
  useEffect(() => { if (s.verified) onVerified(); }, [s.verified, onVerified]);
  useEffect(() => {
    if (!s.codeSent) return;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [s.codeSent]);
  const wait = Math.max(0, Math.ceil((resendAt - performance.now()) / 1000));
  const send = async () => { await gate.requestCode(email || s.email); setResendAt(performance.now() + RESEND_MS); };

  return (
    <div className="app">
      <main className="content no-nav">
        <div className="stack-lg">
          <LogoFull />
          <div className="hero"><h2 style={{ fontSize: "1.3rem" }}>{t("gate.title")}</h2><p className="muted" style={{ marginTop: 6 }}>{t("gate.body")}</p></div>
          {s.error ? <Banner tone="warn">{t(ERR_KEY[s.error] ?? "acc.msg.error")}</Banner> : null}
          <Card>
            <div className="stack">
              {!s.codeSent ? (
                <>
                  <TextField label={t("acc.email")} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <Check label={t("gate.optIn")} checked={optIn} onChange={setOptIn} />
                  <Button variant="primary" busy={s.busy} disabled={!email.includes("@") || email.length < 5} onClick={() => void send()}><Mail size={16} /> {t("acc.sendCode")}</Button>
                </>
              ) : (
                <>
                  <p className="small">{t("gate.sent", { email: s.email })}</p>
                  <TextField label={t("acc.code")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                  <div className="row wrap">
                    <Button variant="primary" busy={s.busy} disabled={code.length !== 6} onClick={() => void gate.verify(code, optIn)}>{t("acc.verify")}</Button>
                    <Button variant="soft" disabled={s.busy || wait > 0} onClick={() => void send()}>{wait > 0 ? t("gate.resendIn", { s: wait }) : t("gate.resend")}</Button>
                    <Button variant="soft" onClick={() => { gate.changeEmail(); setCode(""); }}>{t("acc.changeEmail")}</Button>
                  </div>
                </>
              )}
              <Button variant="soft" onClick={onBack}>{t("common.back")}</Button>
            </div>
          </Card>
          <span hidden>{lang}</span>
        </div>
      </main>
    </div>
  );
}
