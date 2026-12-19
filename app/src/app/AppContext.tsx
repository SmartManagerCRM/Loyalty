import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode, DependencyList } from "react";
import type { Services } from "../repositories";
import type { LicenseManager, LicenseStatus } from "../services/licensing";
import type { AccessRuntime, AccessUi } from "../services/accessRuntime";
import type { UpdateManager, UpdateUi } from "../services/updateManager";
import type { BackupManager, BackupUi } from "../services/backupManager";
import type { SettingsMap } from "../domain/settings";
import { formatInstant, formatNumber, formatYmd, TFn, translate, LANGUAGES } from "../i18n";
import { formatMoney, CurrencyConfig } from "../domain/money";
import { DomainError } from "../database/db";
import type { Reason } from "../domain/types";
import type { EntryMode } from "./entry";
import type { EmailGate } from "../services/emailGate";
import { openExternal } from "../services/files";

export interface Toast { id: number; text: string; error?: boolean }

export interface AppValue {
  svc: Services;
  license: LicenseManager;
  licenseStatus: LicenseStatus;
  /** Account / trial / paid access; null when the build has no backend configured */
  access: AccessRuntime | null;
  accessState: AccessUi | null;
  updates: UpdateManager;
  updateState: UpdateUi;
  backups: BackupManager;
  backupState: BackupUi;
  canWrite: boolean;
  entry: EntryMode;
  /** first-launch e-mail verification (welcome screen only); null otherwise */
  gate: EmailGate | null;
  /** version installed on this phone (e.g. 1.0.25) */
  appVersion: string;
  /** a real business already exists (so the demo offers "Back to my app" instead of "Start free trial") */
  hasReal: boolean;
  /** true while the fictional demo shop is open: nothing is ever sent and nothing real is touched */
  demo: boolean;
  /** Opens WhatsApp / SMS / e-mail links; in the demo it only explains that nothing is sent */
  openLink(url: string): void;
  settings: SettingsMap;
  reloadSettings(): Promise<void>;
  version: number;
  bump(): void;
  t: TFn;
  lang: string;
  money(minor: number): string;
  date(ymdOrIso: string, withTime?: boolean): string;
  num(n: number): string;
  reason(r: Reason): string;
  toast(text: string, error?: boolean): void;
  toasts: Toast[];
  fail(e: unknown): void;
  platform: "android" | "ios" | "web";
}

const Ctx = createContext<AppValue | null>(null);
export const useApp = (): AppValue => {
  const v = useContext(Ctx);
  if (!v) throw new Error("AppProvider missing");
  return v;
};

export function AppProvider({ svc, license, access, backups, updates, entry, appVersion, hasReal, gate, initialSettings, platform, children }: { svc: Services; license: LicenseManager; access: AccessRuntime | null; backups: BackupManager; updates: UpdateManager; entry: EntryMode; appVersion: string; hasReal: boolean; gate: EmailGate | null; initialSettings: SettingsMap; platform: AppValue["platform"]; children: ReactNode }) {
  const [settings, setSettings] = useState(initialSettings);
  const [licenseStatus, setLicenseStatus] = useState(license.status);
  const [updateState, setUpdateState] = useState<UpdateUi>(updates.state);
  const [backupState, setBackupState] = useState<BackupUi>(backups.state);
  const [accessState, setAccessState] = useState<AccessUi | null>(access?.state ?? null);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  useEffect(() => license.subscribe(setLicenseStatus), [license]);
  useEffect(() => { const off = updates.subscribe(setUpdateState); return () => { off(); }; }, [updates]);
  useEffect(() => { const off = backups.subscribe(setBackupState); return () => { off(); }; }, [backups]);
  useEffect(() => {
    void backups.tick();
    const id = setInterval(() => void backups.tick(), 5 * 60_000);
    return () => { clearInterval(id); backups.stop(); };
  }, [backups]);
  useEffect(() => { void updates.check(); }, [updates]);
  useEffect(() => (access ? access.subscribe(setAccessState) : undefined), [access]);
  // keep the license clock fresh while the app is open or resumed
  useEffect(() => {
    const tick = () => { void license.touch(); void access?.onResume(); void backups.tick(); void updates.check(); };
    const id = setInterval(tick, 5 * 60_000);
    const vis = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [license, access, backups, updates]);

  const lang = settings.locale.language;
  useEffect(() => {
    const l = LANGUAGES.find((x) => x.code === lang) ?? LANGUAGES[0]!;
    document.documentElement.lang = l.code;
    document.documentElement.dir = l.dir;
  }, [lang]);

  const t: TFn = useCallback((key, params) => translate(lang, key, params), [lang]);
  const toast = useCallback((text: string, error = false) => {
    const id = ++toastId.current;
    setToasts((x) => [...x, { id, text, error }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), error ? 6000 : 3200);
  }, []);
  const bump = useCallback(() => { setVersion((v) => v + 1); backups.markChanged(); }, [backups]);
  const reloadSettings = useCallback(async () => {
    svc.settings.invalidate();
    setSettings(await svc.settings.all());
    bump();
  }, [svc, bump]);

  const value = useMemo<AppValue>(() => {
    const cur: CurrencyConfig = settings.currency;
    return {
      svc, license, licenseStatus, access, accessState, updates, updateState, backups, backupState, canWrite: entry === "demo" || licenseStatus.kind === "active" || !!accessState?.decision.granted, entry, gate, appVersion, hasReal, demo: entry === "demo", openLink: (url) => (entry === "demo" ? toast(translate(lang, "demo.noSend")) : openExternal(url)), settings, reloadSettings, version, bump, t, lang,
      money: (m) => formatMoney(m, cur),
      date: (s, withTime) => (s.length === 10 ? formatYmd(s, settings.locale.dateFormat) : formatInstant(s, settings.locale.dateFormat, withTime)),
      num: formatNumber,
      reason: (r) => translate(lang, `reason.${r.key}`, r.params),
      toast, toasts,
      fail: (e) => {
        if (e instanceof DomainError) toast(translate(lang, `err.${e.code}`, e.params) === `err.${e.code}` ? e.message : translate(lang, `err.${e.code}`, e.params), true);
        else {
          console.error(e);
          toast(translate(lang, "err.unexpected"), true);
        }
      },
      platform,
    };
  }, [svc, license, licenseStatus, access, accessState, updates, updateState, backups, backupState, settings, reloadSettings, version, bump, t, lang, toast, toasts, platform, entry, appVersion, hasReal, gate]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Run an async loader whenever dependencies or the global data version change. */
export function useData<T>(loader: () => Promise<T>, deps: DependencyList = []): { data: T | undefined; loading: boolean; error: unknown; reload(): void } {
  const { version } = useApp();
  const [state, setState] = useState<{ data?: T; loading: boolean; error?: unknown }>({ loading: true });
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    loader().then(
      (data) => my === seq.current && setState({ data, loading: false }),
      (error) => my === seq.current && setState({ loading: false, error }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, tick, ...deps]);
  return { data: state.data, loading: state.loading && state.data === undefined, error: state.error, reload: () => setTick((x) => x + 1) };
}
