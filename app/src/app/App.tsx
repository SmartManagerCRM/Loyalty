import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Home, Users, Zap, Gift, Menu } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useApp } from "./AppContext";
import { Banner, LinkButton, Sheet, Toasts } from "../components/ui";
import { TodayPage } from "../features/dashboard/TodayPage";
import { CustomersPage } from "../features/customers/CustomersPage";
import { CustomerFormPage } from "../features/customers/CustomerForm";
import { CustomerProfilePage } from "../features/customers/CustomerProfile";
import { ImportPage } from "../features/customers/ImportPage";
import { ActionsHome } from "../features/smart-actions/ActionsHome";
import { WorkflowPage } from "../features/smart-actions/WorkflowPage";
import { RunPage } from "../features/smart-actions/RunPage";
import { FollowUpsPage } from "../features/smart-actions/FollowUpsPage";
import { SegmentEditorPage } from "../features/smart-actions/SegmentEditor";
import { LoyaltyPage } from "../features/loyalty/LoyaltyPage";
import { ReportsPage } from "../features/reports/ReportsPage";
import { MorePage } from "../features/settings/MorePage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { RulesPage } from "../features/settings/RulesPage";
import { TemplatesPage } from "../features/settings/TemplatesPage";
import { BackupPage } from "../features/settings/BackupPage";
import { LicensePage } from "../features/settings/LicensePage";
import { PrivacyPage } from "../features/settings/PrivacyPage";
import { ActivationScreen } from "../features/licensing/ActivationScreen";
import { DemoPage } from "../features/settings/DemoPage";
import { UpdatePage } from "../features/settings/UpdatePage";
import { UpdateActions } from "../features/settings/UpdatePage";
import { AccountPage } from "../features/account/AccountPage";
import { AccessGate } from "../features/account/AccessGate";
import { AssistantButton } from "../features/assistant/AssistantSheet";
import { WelcomeScreen } from "../features/welcome/WelcomeScreen";
import { DemoBar } from "../features/welcome/DemoBar";
import { SetupWizard } from "../features/setup/SetupWizard";
import { PromoBanner, PromoWelcome } from "../features/promo/Promo";

function LicenseBanner() {
  const { licenseStatus: s, accessState, t, date, demo } = useApp();
  if (s.kind === "active" || demo) return null;
  // A running trial / paid access is shown by TrialBanner instead; the offline-license prompt would be confusing next to it.
  if (accessState?.decision.granted) return null;
  const exp = s.payload?.expiresAt;
  const tone = s.kind === "expired" ? "danger" : "warn";
  return (
    <div style={{ padding: "8px 14px 0", maxWidth: 760, margin: "0 auto" }}>
      <Banner tone={tone} action={<LinkButton to="/settings/license" sm variant="soft">{t("license.manage")}</LinkButton>}>
        <strong>{t(`licenseBanner.${s.kind}.title`)}</strong>
        <div className="small">{t(`licenseBanner.${s.kind}.text`, { date: exp ? date(exp, false) : "" })}</div>
      </Banner>
    </div>
  );
}

function UpdateBanner() {
  const { updateState: s, t } = useApp();
  const loc = useLocation();
  if (!s.available || loc.pathname === "/settings/updates") return null;
  return (
    <div style={{ padding: "8px 14px 0", maxWidth: 760, margin: "0 auto" }}>
      <Banner tone="info">
        <strong>{t("upd.available", { version: s.available.versionName })}</strong>
        <div style={{ marginTop: 6 }}><UpdateActions /></div>
      </Banner>
    </div>
  );
}

/** Pop-up that appears by itself a few seconds after the app opens when a newer version is available. */
function UpdateDialog() {
  const { updates, updateState: s, t } = useApp();
  if (!s.popup || !s.available) return null;
  return (
    <Sheet title={t("upd.available", { version: s.available.versionName })} onClose={() => updates.hidePopup()}>
      <div className="stack">
        {s.available.notes ? <p>{s.available.notes}</p> : <p className="muted">{t("upd.autoNote")}</p>}
        <UpdateActions />
      </div>
    </Sheet>
  );
}

function TrialBanner() {
  const { accessState: s, licenseStatus, t, date, demo } = useApp();
  if (demo || !s || licenseStatus.kind === "active") return null;
  const d = s.decision;
  if (d.reminder === "none" && d.granted) return null;
  if (!d.granted && d.state === "none") return null;
  const key = d.granted ? (d.reminder === "one_day" ? "oneDay" : d.reminder === "three_days" ? "threeDays" : d.state) : d.state === "expired" ? "expired" : d.state;
  const tone = d.granted ? "warn" : "danger";
  return (
    <div style={{ padding: "8px 14px 0", maxWidth: 760, margin: "0 auto" }}>
      <Banner tone={tone} action={<LinkButton to="/settings/account" sm variant="soft">{t("acc.upgrade")}</LinkButton>}>
        <strong>{t(`acc.banner.${key}.title`)}</strong>
        <div className="small">{t(`acc.banner.${key}.text`, { date: d.expiresAtMs ? date(new Date(d.expiresAtMs).toISOString(), false) : "", n: d.daysLeft ?? 0 })}</div>
      </Banner>
    </div>
  );
}

function Shell() {
  const { t, lang, access } = useApp();
  const nav = useNavigate();
  // The business is set up: from now on the welcome offer may start (never earlier).
  useEffect(() => { void access?.businessReady(); }, [access]);
  const loc = useLocation();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void import("@capacitor/app").then(({ App: CapApp }) =>
      CapApp.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack && !["/today"].includes(window.location.hash.replace("#", ""))) nav(-1);
        else void CapApp.exitApp();
      }).then((h) => { remove = () => void h.remove(); }),
    );
    return () => remove?.();
  }, [nav]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const items = [
    { to: "/today", icon: Home, label: t("nav.today") },
    { to: "/customers", icon: Users, label: t("nav.customers") },
    { to: "/actions", icon: Zap, label: t("nav.actionsShort") },
    { to: "/loyalty", icon: Gift, label: t("nav.loyaltyShort") },
    { to: "/more", icon: Menu, label: t("nav.more") },
  ];
  return (
    <div className="app" key={lang}>
      <DemoBar />
      <LicenseBanner />
      <TrialBanner />
      <PromoBanner />
      <PromoWelcome />
      <UpdateBanner />
      <Routes>
        <Route path="/today" element={<TodayPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/customers/new" element={<CustomerFormPage />} />
        <Route path="/customers/import" element={<ImportPage />} />
        <Route path="/customers/:id" element={<CustomerProfilePage />} />
        <Route path="/customers/:id/edit" element={<CustomerFormPage />} />
        <Route path="/actions" element={<ActionsHome />} />
        <Route path="/actions/followups" element={<FollowUpsPage />} />
        <Route path="/actions/segment/:id" element={<SegmentEditorPage />} />
        <Route path="/actions/run/:id" element={<RunPage />} />
        <Route path="/actions/:type" element={<WorkflowPage />} />
        <Route path="/loyalty" element={<LoyaltyPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/more" element={<MorePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/rules" element={<RulesPage />} />
        <Route path="/settings/templates" element={<TemplatesPage />} />
        <Route path="/settings/backup" element={<BackupPage />} />
        <Route path="/settings/demo" element={<DemoPage />} />
        <Route path="/settings/updates" element={<UpdatePage />} />
        <Route path="/settings/account" element={<AccountPage />} />
        <Route path="/settings/license" element={<LicensePage />} />
        <Route path="/settings/privacy" element={<PrivacyPage />} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
      <nav className="nav" aria-label={t("nav.primary")}>
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} className={({ isActive }) => (isActive ? "active" : "")}>
            <i.icon aria-hidden /> <span>{i.label}</span>
          </NavLink>
        ))}
      </nav>
      <AssistantButton />
      <Toasts />
    </div>
  );
}

function AppInner() {
  const { licenseStatus, settings, access, accessState, entry } = useApp();
  const [view, setView] = useState<"gate" | "license" | "readonly">("gate");
  const licenseBlocked = licenseStatus.kind === "unlicensed" || licenseStatus.kind === "invalid";
  const granted = !!accessState?.decision.granted;
  const canWrite = licenseStatus.kind === "active" || granted;

  if (entry === "welcome") return <><WelcomeScreen /><Toasts /></>;
  if (entry === "demo") return <Shell />; // the demo is its own isolated shop: no license / account gate
  // Offline license is always the first priority; the account/trial gate only exists when a backend is configured.
  if (licenseBlocked && !granted) {
    if (!access || !accessState || view === "license") return <><ActivationScreen onBack={access ? () => setView("gate") : undefined} /><Toasts /></>;
    if (view === "readonly" && settings.setupComplete) return <Shell />;
    return <><AccessGate onLicense={() => setView("license")} onReadOnly={() => setView("readonly")} canReadOnly={settings.setupComplete} /><Toasts /></>;
  }
  if (!settings.setupComplete) {
    return canWrite ? <><SetupWizard /><Toasts /></> : <><ActivationScreen /><Toasts /></>;
  }
  return <Shell />;
}

/** The update pop-up lives above every screen (welcome, demo, activation gate, main app) so it always appears a few seconds after opening. */
export function App() {
  return <><AppInner /><UpdateDialog /></>;
}
