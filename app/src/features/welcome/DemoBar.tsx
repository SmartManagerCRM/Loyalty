import { useState } from "react";
import { MoreVertical, RotateCcw, LogOut, Rocket, ArrowLeft } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { switchEntry } from "../../app/entry";
import { Button, ConfirmSheet } from "../../components/ui";
import { seedDemo } from "../../repositories/demoData";

/** Always-visible marker that this is the fictional demo shop (never the owner's records), with Start / Reset / Exit. */
export function DemoBar() {
  const { demo, svc, settings, t, fail, hasReal } = useApp();
  const [menu, setMenu] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!demo) return null;
  const reset = async () => {
    setBusy(true);
    try {
      await svc.backup.wipeAll();
      await seedDemo(svc, settings.locale.language);
      location.reload();
    } catch (e) { fail(e); setBusy(false); setConfirmReset(false); }
  };
  return (
    <div className="demobar" role="region" aria-label={t("demo.mode")}>
      <span className="badge gold">{t("demo.mode")}</span>
      <span className="small grow" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t("demo.hint")}</span>
      <Button sm variant="primary" onClick={() => switchEntry("real")}>{hasReal ? <ArrowLeft size={14} /> : <Rocket size={14} />} {t(hasReal ? "demo.back" : "demo.start")}</Button>
      <div style={{ position: "relative" }}>
        <button type="button" className="iconbtn" aria-label={t("demo.menu")} onClick={() => setMenu((m) => !m)}><MoreVertical size={18} /></button>
        {menu ? (
          <div className="menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setConfirmReset(true); }}><RotateCcw size={14} /> {t("demo.reset")}</button>
            <button type="button" role="menuitem" onClick={() => switchEntry(hasReal ? "real" : "welcome")}><LogOut size={14} /> {t(hasReal ? "demo.back" : "demo.exit")}</button>
          </div>
        ) : null}
      </div>
      {confirmReset ? <ConfirmSheet title={t("demo.reset")} text={t("demo.resetText")} confirmLabel={t("demo.reset")} disabled={busy} onConfirm={() => void reset()} onClose={() => setConfirmReset(false)} /> : null}
    </div>
  );
}
