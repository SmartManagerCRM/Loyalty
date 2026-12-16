import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { CHECK_EVERY_MS, parseFeed, shouldOffer, type UpdateInfo } from "../domain/update";
import type { SecureKV } from "./licensing";

export type UpdateProblem = "network" | "corrupt" | "permission_needed" | "install_failed";
export interface UpdateUi { available: UpdateInfo | null; checking: boolean; downloading: boolean; percent: number; problem: UpdateProblem | null; upToDate: boolean; /** pop-up shown by itself when an update is found automatically */ popup: boolean }

export interface NativeUpdater {
  canInstall(): Promise<boolean>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(o: { url: string; sha256: string; size: number }): Promise<void>;
  onProgress(fn: (percent: number) => void): Promise<() => void>;
}

const K = { last: "upd.last", laterCode: "upd.laterCode", laterAt: "upd.laterAt" };

/**
 * In-app updates for customers who installed the APK directly. The app reads a small release feed (latest.json, published by CI only for
 * versions the owner tagged), downloads the APK natively, checks its SHA-256 and opens Android's installer. Automatic checks run at most every 12 hours.
 */
export class UpdateManager {
  private ui: UpdateUi = { available: null, checking: false, downloading: false, percent: 0, problem: null, upToDate: false, popup: false };
  private popupShownFor = 0;
  private listeners = new Set<(s: UpdateUi) => void>();

  constructor(
    private readonly kv: SecureKV,
    private readonly installedCode: number,
    private readonly feedUrl: string,
    private readonly native: NativeUpdater | null,
    private readonly now: () => number = Date.now,
    private readonly fetchFn: typeof fetch = (...a) => fetch(...a),
    private readonly autoDelayMs = 2500,
  ) {}

  get state() { return this.ui; }
  get enabled() { return !!this.native && !!this.feedUrl && this.installedCode > 0; }
  subscribe(fn: (s: UpdateUi) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private set(p: Partial<UpdateUi>) { this.ui = { ...this.ui, ...p }; this.listeners.forEach((l) => l(this.ui)); }

  /** Runs every time the app is opened (a few seconds after start, at most once per 5 minutes); a manual check always runs and reports "up to date". An update found automatically also opens a pop-up. */
  async check(manual = false): Promise<void> {
    if (!this.enabled || this.ui.checking || this.ui.downloading) return;
    const last = Number((await this.kv.get(K.last)) || 0);
    if (!manual && this.now() - last < CHECK_EVERY_MS) return;
    if (!manual && this.autoDelayMs > 0) await new Promise((r) => setTimeout(r, this.autoDelayMs));
    this.set({ checking: true, problem: null, upToDate: false });
    let info: UpdateInfo | null = null;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 15_000);
      try {
        const res = await this.fetchFn(`${this.feedUrl}?t=${Math.floor(this.now() / 60_000)}`, { cache: "no-store", signal: ctl.signal });
        if (res.ok) info = parseFeed(await res.text());
        else if (res.status !== 404) throw new Error("http");
      } finally { clearTimeout(timer); }
    } catch {
      this.set({ checking: false, problem: manual ? "network" : null });
      return; // offline: try again at the next opportunity (last-check time is NOT advanced)
    }
    await this.kv.set(K.last, String(this.now()));
    const lc = Number((await this.kv.get(K.laterCode)) || 0) || null;
    const la = Number((await this.kv.get(K.laterAt)) || 0) || null;
    const offer = !!info && (shouldOffer(this.installedCode, info, lc, la, this.now()) || (manual && info.versionCode > this.installedCode));
    const popup = offer && !manual && !!info && this.popupShownFor !== info.versionCode;
    if (popup && info) this.popupShownFor = info.versionCode;
    this.set({ checking: false, available: offer ? info : null, upToDate: manual && !offer, popup: popup || (this.ui.popup && offer) });
  }

  async later() {
    const a = this.ui.available;
    if (a) { await this.kv.set(K.laterCode, String(a.versionCode)); await this.kv.set(K.laterAt, String(this.now())); }
    this.set({ available: null, problem: null, popup: false });
  }
  hidePopup() { this.set({ popup: false }); }
  clearProblem() { this.set({ problem: null }); }

  /** Download, verify, then open Android's installer. The first time, Android asks the customer to allow installs from this app. */
  async update(): Promise<void> {
    const info = this.ui.available;
    if (!info || !this.native || this.ui.downloading) return;
    if (!(await this.native.canInstall())) {
      this.set({ problem: "permission_needed" });
      await this.native.openInstallSettings().catch(() => undefined);
      return;
    }
    this.set({ downloading: true, percent: 0, problem: null, popup: false });
    const off = await this.native.onProgress((p) => this.set({ percent: p })).catch(() => () => undefined);
    try {
      await this.native.downloadAndInstall({ url: info.apkUrl, sha256: info.sha256, size: info.sizeBytes });
      this.set({ downloading: false, percent: 100 });
    } catch (e) {
      const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      this.set({ downloading: false, problem: /corrupt/.test(m) ? "corrupt" : /install_failed/.test(m) ? "install_failed" : "network" });
    } finally { off(); }
  }
}

interface Plugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(o: { url: string; sha256: string; size: number }): Promise<void>;
  addListener(ev: "progress", fn: (e: { percent: number }) => void): Promise<PluginListenerHandle>;
}

export async function createUpdateManager(kv: SecureKV, feedUrl: string): Promise<UpdateManager> {
  let native: NativeUpdater | null = null;
  let code = 0;
  if (Capacitor.getPlatform() === "android") {
    const p = registerPlugin<Plugin>("AppUpdate");
    native = {
      canInstall: async () => (await p.canInstall()).allowed,
      openInstallSettings: () => p.openInstallSettings(),
      downloadAndInstall: (o) => p.downloadAndInstall(o),
      onProgress: async (fn) => { const h = await p.addListener("progress", (e) => fn(e.percent)); return () => void h.remove(); },
    };
    try {
      const { App } = await import("@capacitor/app");
      code = Number((await App.getInfo()).build) || 0;
    } catch { code = 0; }
  }
  return new UpdateManager(kv, code, feedUrl, native);
}
