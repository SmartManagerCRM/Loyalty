import { useMemo, useRef, useState, useEffect } from "react";
import { Sparkles, Send, Trash2, ShieldCheck, Mic } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { Button, Sheet, Spinner } from "../../components/ui";
import { AssistantApi } from "../../services/assistantApi";
import { runAgent, type AssistantError, type ChatMessage } from "../../domain/assistant";
import { listen, voiceSupported } from "../../services/speech";
import { createAssistantTools } from "../../repositories/assistantTools";

const CONSENT_KEY = "sm.assistant.consent.v1";
const readConsent = () => { try { return localStorage.getItem(CONSENT_KEY) === "1"; } catch { return false; } };
const writeConsent = () => { try { localStorage.setItem(CONSENT_KEY, "1"); } catch { /* per-session only */ } };

// Kept at module level so the conversation survives navigating between pages (it is never stored on disk).
let history: ChatMessage[] = [];
type Line = { who: "me" | "bot" | "err"; text: string };
let lines: Line[] = [];

export function AssistantButton() {
  const { access, t } = useApp();
  const [open, setOpen] = useState(false);
  if (!access) return null;
  return (
    <>
      <button type="button" className="fab-assistant" aria-label={t("ai.open")} onClick={() => setOpen(true)}><Sparkles size={22} /></button>
      {open ? <AssistantSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AssistantSheet({ onClose }: { onClose(): void }) {
  const { access, svc, settings, t } = useApp();
  const [consent, setConsent] = useState(readConsent());
  const [tick, force] = useState(0);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const run = useMemo(() => createAssistantTools(svc), [svc]);
  const api = useMemo(() => (access ? new AssistantApi(access, access.api.base) : null), [access]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end" }); }, [busy, tick]);
  const lang = settings.locale.language;

  const errText = (e: AssistantError) => t(`ai.err.${e === "too_large" ? "error" : e === "unauthorized" ? "unknown_installation" : e}`);
  const send = async (q: string) => {
    const question = q.trim();
    if (!question || busy || !api) return;
    setText("");
    lines = [...lines, { who: "me", text: question }];
    setBusy(true);
    force((n) => n + 1);
    const r = await runAgent(api, run, history, question, lang);
    if (r.error) {
      lines = [...lines, { who: "err", text: errText(r.error) }];
      // The failed turn is not kept in the model history (asking again retries it cleanly).
    } else {
      history = r.messages;
      lines = [...lines, { who: "bot", text: r.reply ?? "" }];
    }
    setBusy(false);
    force((n) => n + 1);
  };
  const [voiceMissing, setVoiceMissing] = useState(false);
  const speak = async () => {
    setVoiceMissing(false);
    const r = await listen(lang, t("ai.voicePrompt"));
    if (!r.ok) { setVoiceMissing(true); return; }
    if (r.text) void send(r.text); // spoken questions are sent straight away, like the Installments app
  };
  const clear = () => { history = []; lines = []; force((n) => n + 1); };

  const suggestions = [t("ai.s1"), t("ai.s2"), t("ai.s3"), t("ai.s4")];
  return (
    <Sheet title={t("ai.title")} onClose={onClose}>
      {!consent ? (
        <div className="stack">
          <div className="row"><ShieldCheck color="var(--brand)" /><strong>{t("ai.consentTitle")}</strong></div>
          <p className="small">{t("ai.consentText")}</p>
          <ul className="small" style={{ paddingInlineStart: 18 }}>
            <li>{t("ai.consent1")}</li><li>{t("ai.consent2")}</li><li>{t("ai.consent3")}</li>
          </ul>
          <Button variant="primary" block onClick={() => { writeConsent(); setConsent(true); }}>{t("ai.agree")}</Button>
          <Button variant="soft" block onClick={onClose}>{t("ai.notNow")}</Button>
        </div>
      ) : (
        <div className="stack">
          {lines.length === 0 ? (
            <>
              <p className="muted small">{t("ai.intro")}</p>
              <div className="row wrap">{suggestions.map((s) => <button key={s} type="button" className="chip" onClick={() => void send(s)}>{s}</button>)}</div>
            </>
          ) : null}
          <div className="stack" role="log" aria-live="polite" style={{ maxHeight: "45vh", overflow: "auto" }}>
            {lines.map((l, i) => (
              <div key={i} className={`bubble ${l.who}`} style={{ whiteSpace: "pre-wrap", alignSelf: l.who === "me" ? "flex-end" : "flex-start", padding: "8px 12px", borderRadius: 14, background: l.who === "me" ? "var(--brand)" : l.who === "err" ? "var(--danger-bg, #fde8e8)" : "var(--card-alt, #f1ece1)", color: l.who === "me" ? "#fff" : "inherit", maxWidth: "90%" }}>{l.text}</div>
            ))}
            {busy ? <div className="row"><Spinner /><span className="small muted">{t("ai.thinking")}</span></div> : null}
            <div ref={end} />
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            <input className="input" style={{ flex: 1 }} value={text} maxLength={500} placeholder={t("ai.placeholder")} onChange={(e) => setText(e.target.value)} aria-label={t("ai.placeholder")} />
            {voiceSupported() ? <Button variant="soft" type="button" disabled={busy} onClick={() => void speak()} aria-label={t("ai.voice")}><Mic size={16} /></Button> : null}
            <Button variant="primary" type="submit" disabled={busy || !text.trim()} aria-label={t("ai.send")}><Send size={16} /></Button>
          </form>
          {voiceMissing ? <p className="small err">{t("ai.voiceMissing")}</p> : null}
          <div className="row between">
            <span className="small muted">{t("ai.disclaimer")}</span>
            {lines.length ? <Button variant="soft" sm onClick={clear}><Trash2 size={14} /> {t("ai.clear")}</Button> : null}
          </div>
        </div>
      )}
    </Sheet>
  );
}
