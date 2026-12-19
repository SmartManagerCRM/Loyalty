import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Banner, Button, Card, Check, TextField } from "../../components/ui";
import { LogoFull } from "../../components/Logo";

const RESEND_MS = 60_000;

/**
 * First launch: confirm ownership of an e-mail address with a one-time code before the business is set up.
 * Uses the existing passwordless sign-in (nothing new on the server side); existing, already configured installs never see this screen.
 */
export function EmailGate() {
  const { access, accessState: s, t, lang } = useApp();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [optIn, setOptIn] = useState(false); // never pre-ticked: promotional e-mails need an explicit yes
  const [resendAt, setResendAt] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!s?.codeSent) return;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [s?.codeSent]);
  if (!access || !s) return null;
  const wait = Math.max(0, Math.ceil((resendAt - performance.now()) / 1000));
  const send = async () => { await access.requestCode(email); setResendAt(performance.now() + RESEND_MS); };
  const errorMsg = s.message && ["code_invalid", "bad_email", "too_soon", "network", "email_unavailable", "error"].includes(s.message) ? s.message : null;

  return (
    <div className="app">
      <main className="content no-nav">
        <div className="stack-lg">
          <LogoFull />
          <div className="hero"><h2 style={{ fontSize: "1.3rem" }}>{t("gate.title")}</h2><p className="muted" style={{ marginTop: 6 }}>{t("gate.body")}</p></div>
          {errorMsg ? <Banner tone="warn">{t(`acc.msg.${errorMsg}`)}</Banner> : null}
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
                  <p className="small">{t("gate.sent", { email })}</p>
                  <TextField label={t("acc.code")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                  <div className="row wrap">
                    <Button variant="primary" busy={s.busy} disabled={code.length !== 6} onClick={() => void access.verifyCode(email, code, { marketingOptIn: optIn, language: lang })}>{t("acc.verify")}</Button>
                    <Button variant="soft" disabled={s.busy || wait > 0} onClick={() => void send()}>{wait > 0 ? t("gate.resendIn", { s: wait }) : t("gate.resend")}</Button>
                    <Button variant="soft" onClick={() => { access.cancelCode(); setCode(""); }}>{t("acc.changeEmail")}</Button>
                  </div>
                </>
              )}
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
