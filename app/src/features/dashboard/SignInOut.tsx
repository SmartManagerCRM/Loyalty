import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LogIn, LogOut } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { switchEntry } from "../../app/entry";
import { Button, ConfirmSheet } from "../../components/ui";

/**
 * Sign in / Sign out on the dashboard. Signed in: shows Sign out (asks first; signing out never touches business data).
 * Signed out: Sign in opens the account page. In the demo, Sign in leaves the demo for the real app. Hidden in builds without accounts.
 */
export function SignInOut() {
  const { access, accessState, demo, t, toast } = useApp();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState(false);
  if (!demo && !access) return null;
  const email = accessState?.email ?? null;
  if (email) {
    return (
      <>
        <Button sm variant="soft" className="signbtn" onClick={() => setConfirm(true)} aria-label={t("acc.signOut")}><LogOut size={14} /> {t("acc.signOut")}</Button>
        {confirm ? (
          <ConfirmSheet title={t("acc.signOut")} text={t("acc.signOutText", { email })} confirmLabel={t("acc.signOut")}
            onConfirm={async () => { await access?.signOut(); setConfirm(false); toast(t("acc.msg.signed_out")); }} onClose={() => setConfirm(false)} />
        ) : null}
      </>
    );
  }
  return <Button sm variant="soft" className="signbtn" onClick={() => (demo ? switchEntry("real", "#/settings/account") : nav("/settings/account"))}><LogIn size={14} /> {t("acc.signIn")}</Button>;
}
