import type { Services } from "../repositories";
import type { SecureKV } from "./licensing";
import type { CloudFilePort } from "./cloudFile";

export interface LocalBackupStore {
  list(): Promise<string[]>;
  write(name: string, text: string): Promise<void>;
  read(name: string): Promise<string>;
  remove(name: string): Promise<void>;
}

export type BackupKind = "local" | "cloud";
export interface HistoryEntry { at: string; kind: BackupKind; ok: boolean; bytes?: number; error?: string; reason: string }
export interface BackupUi {
  autoEnabled: boolean;
  cloud: { name: string } | null;
  recoveryKeyAcknowledged: boolean;
  history: HistoryEntry[];
  running: boolean;
  lastOkAt: string | null;
}

const K = { recovery: "bk.recovery", ack: "bk.recovery.ack", cloud: "bk.cloud", auto: "bk.auto", history: "bk.history", lastAuto: "bk.lastAuto" };
export const KEEP_LOCAL = 7;
export const DAILY_MS = 24 * 3_600_000;
export const DEBOUNCE_MS = 10 * 60_000;
const HISTORY_MAX = 30;
const PREFIX = "SmartManagerLoyalty-auto-";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export function generateRecoveryKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(20));
  const chars = Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join("");
  return chars.match(/.{1,5}/g)!.join("-"); // 20 chars ≈ 100 bits
}

/**
 * Automatic encrypted backups. Files are encrypted with a random recovery key (shown once, kept in the phone's secure storage) so
 * the owner never has to invent a passphrase. Auto backups run while the app is open (no background service): once a day, and 10 minutes
 * after the last change. Every file is read back and verified before it is reported as successful.
 */
export class BackupManager {
  private ui: BackupUi = { autoEnabled: true, cloud: null, recoveryKeyAcknowledged: false, history: [], running: false, lastOkAt: null };
  private listeners = new Set<(s: BackupUi) => void>();
  private lastChange = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loaded = false;

  constructor(
    private readonly svc: Services,
    private readonly kv: SecureKV,
    private readonly local: LocalBackupStore | null,
    private readonly cloud: CloudFilePort,
    private readonly now: () => number = Date.now,
  ) {}

  get state() { return this.ui; }
  subscribe(fn: (s: BackupUi) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private set(p: Partial<BackupUi>) { this.ui = { ...this.ui, ...p }; this.listeners.forEach((l) => l(this.ui)); }
  get cloudSupported() { return this.cloud.supported; }
  get hasLocalStore() { return !!this.local; }

  async load(): Promise<void> {
    const cloud = await this.readJson<{ uri: string; name: string }>(K.cloud);
    const history = (await this.readJson<HistoryEntry[]>(K.history)) ?? [];
    this.loaded = true;
    this.set({
      autoEnabled: (await this.kv.get(K.auto)) !== "0",
      cloud: cloud ? { name: cloud.name } : null,
      recoveryKeyAcknowledged: (await this.kv.get(K.ack)) === "1",
      history,
      lastOkAt: history.find((h) => h.ok)?.at ?? null,
    });
  }
  private async readJson<T>(k: string): Promise<T | null> {
    try { const v = await this.kv.get(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
  }

  /** Creates the key on first use. It must be shown to the owner (see acknowledgeRecoveryKey). */
  async recoveryKey(): Promise<string> {
    let k = await this.kv.get(K.recovery);
    if (!k) { k = generateRecoveryKey(); await this.kv.set(K.recovery, k); }
    return k;
  }
  async acknowledgeRecoveryKey() { await this.kv.set(K.ack, "1"); this.set({ recoveryKeyAcknowledged: true }); }

  async setAuto(on: boolean) { await this.kv.set(K.auto, on ? "1" : "0"); this.set({ autoEnabled: on }); if (on) this.markChanged(); }

  private async record(e: HistoryEntry) {
    const history = [e, ...this.ui.history].slice(0, HISTORY_MAX);
    await this.kv.set(K.history, JSON.stringify(history));
    this.set({ history, lastOkAt: history.find((h) => h.ok)?.at ?? null });
  }

  /** Build one encrypted backup, write it to every destination and verify each copy by reading it back. */
  async runBackup(reason: "manual" | "auto" | "connect"): Promise<{ local: boolean | null; cloud: boolean | null }> {
    if (this.ui.running) return { local: null, cloud: null };
    this.set({ running: true });
    const out: { local: boolean | null; cloud: boolean | null } = { local: null, cloud: null };
    try {
      const key = await this.recoveryKey();
      const made = await this.svc.backup.export(key);
      const at = new Date(this.now()).toISOString();
      const verify = async (text: string) => { const i = await this.svc.backup.inspect(text, key); return !i.error && !!i.backup; };

      if (this.local) {
        const name = `${PREFIX}${at.slice(0, 19).replace(/[:T]/g, "-")}.json`;
        try {
          await this.local.write(name, made.text);
          if (!(await verify(await this.local.read(name)))) throw new Error("verify_failed");
          const all = (await this.local.list()).filter((n) => n.startsWith(PREFIX)).sort();
          for (const old of all.slice(0, Math.max(0, all.length - KEEP_LOCAL))) await this.local.remove(old).catch(() => undefined);
          out.local = true;
          await this.record({ at, kind: "local", ok: true, bytes: made.text.length, reason });
        } catch (e) {
          out.local = false;
          await this.record({ at, kind: "local", ok: false, error: msg(e), reason });
        }
      }
      const c = await this.readJson<{ uri: string; name: string }>(K.cloud);
      if (c && this.cloud.supported) {
        try {
          await this.cloud.write(c.uri, made.text);
          if (!(await verify(await this.cloud.read(c.uri)))) throw new Error("verify_failed");
          out.cloud = true;
          await this.record({ at, kind: "cloud", ok: true, bytes: made.text.length, reason });
        } catch (e) {
          out.cloud = false;
          await this.record({ at, kind: "cloud", ok: false, error: msg(e), reason });
        }
      }
      if (out.local !== false && out.cloud !== false) await this.kv.set(K.lastAuto, String(this.now()));
    } finally {
      this.set({ running: false });
    }
    return out;
  }

  /** Pick (once) the file that will be kept up to date in Drive / Dropbox / OneDrive, then write the first backup to it. */
  async connectCloud(): Promise<"connected" | "cancelled" | "unsupported" | "failed"> {
    if (!this.cloud.supported) return "unsupported";
    const picked = await this.cloud.pick("SmartManagerLoyalty-backup.json");
    if (!picked) return "cancelled";
    const prev = await this.readJson<{ uri: string }>(K.cloud);
    await this.kv.set(K.cloud, JSON.stringify(picked));
    if (prev && prev.uri !== picked.uri) await this.cloud.forget(prev.uri).catch(() => undefined);
    this.set({ cloud: { name: picked.name } });
    const r = await this.runBackup("connect");
    if (r.cloud) return "connected";
    // First write failed: do not pretend it is connected.
    await this.disconnectCloud();
    return "failed";
  }
  async disconnectCloud() {
    const c = await this.readJson<{ uri: string }>(K.cloud);
    if (c) await this.cloud.forget(c.uri).catch(() => undefined);
    await this.kv.set(K.cloud, "");
    this.set({ cloud: null });
  }

  /** Call after data changes: a backup follows 10 minutes later. */
  markChanged() {
    if (!this.loaded || !this.ui.autoEnabled) return;
    this.lastChange = this.now();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), DEBOUNCE_MS + 50);
  }
  /** Run on app start / resume and every few minutes: backs up if it has been a day or a change is waiting. */
  async tick(): Promise<void> {
    if (!this.loaded || !this.ui.autoEnabled || this.ui.running) return;
    const last = Number((await this.kv.get(K.lastAuto)) || 0);
    const due = this.now() - last >= DAILY_MS;
    const changedAndQuiet = this.lastChange > last && this.now() - this.lastChange >= DEBOUNCE_MS;
    if (due || changedAndQuiet) await this.runBackup("auto");
  }
  stop() { if (this.timer) clearTimeout(this.timer); }
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);

/** Native rolling copies in the app's external files folder (visible in a file manager under Android/data; no storage permission needed). */
export async function createLocalStore(): Promise<LocalBackupStore | null> {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return null;
  const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
  const dir = Capacitor.getPlatform() === "android" ? Directory.External : Directory.Documents;
  const path = (n: string) => `backups/${n}`;
  return {
    async list() { try { return (await Filesystem.readdir({ path: "backups", directory: dir })).files.map((f) => f.name); } catch { return []; } },
    async write(n, text) { await Filesystem.writeFile({ path: path(n), data: text, directory: dir, encoding: Encoding.UTF8, recursive: true }); },
    async read(n) { const r = await Filesystem.readFile({ path: path(n), directory: dir, encoding: Encoding.UTF8 }); return typeof r.data === "string" ? r.data : await r.data.text(); },
    async remove(n) { await Filesystem.deleteFile({ path: path(n), directory: dir }); },
  };
}
