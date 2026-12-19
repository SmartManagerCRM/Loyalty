import { Capacitor } from "@capacitor/core";
import type { Db } from "../database/db";
import { migrate } from "../database/migrations";
import { createServices, Services } from "../repositories";
import { LicenseManager } from "../services/licensing";
import { createAccess, createEmailGate } from "../services/accessConfig";
import type { EmailGate } from "../services/emailGate";
import type { AccessRuntime } from "../services/accessRuntime";
import { DomainError } from "../database/db";
import { BackupManager, createLocalStore } from "../services/backupManager";
import { createCloudFile } from "../services/cloudFile";
import { createUpdateManager, UpdateManager } from "../services/updateManager";
import { createSecureKV } from "../services/secureStorage";
import type { SettingsMap } from "../domain/settings";
import { EntryMode, readEntry, resolveEntry } from "./entry";
import { loadAppInfo } from "../services/appInfo";
import { seedDemo } from "../repositories/demoData";

export interface Booted {
  svc: Services;
  license: LicenseManager;
  /** null when no backend is configured (offline license only) */
  access: AccessRuntime | null;
  backups: BackupManager;
  updates: UpdateManager;
  settings: SettingsMap;
  platform: "android" | "ios" | "web";
  /** welcome (first launch), demo (isolated fictional shop) or real */
  entry: EntryMode;
  /** version actually installed (versionName), e.g. 1.0.25 */
  appVersion: string;
  /** a real (non-demo) business or license already exists on this phone */
  hasReal: boolean;
  /** first-launch e-mail verification; null where no backend is configured */
  gate: EmailGate | null;
}

async function openDb(demo = false): Promise<Db> {
  if (Capacitor.isNativePlatform()) {
    const { openCapacitorDb, DEMO_DB_NAME } = await import("../database/capacitorSqlite");
    return openCapacitorDb(demo ? DEMO_DB_NAME : undefined);
  }
  // Browser preview (development / automated UI checks). The shipped Android and iOS apps always use native SQLite.
  const [{ openSqlJsDb, indexedDbPersistence }, wasm] = await Promise.all([import("../database/sqljs"), import("sql.js/dist/sql-wasm.wasm?url")]);
  const noPersist = new URLSearchParams(location.search).has("memory");
  return (await openSqlJsDb({ wasmUrl: wasm.default, persistence: noPersist ? undefined : indexedDbPersistence(demo ? "smloyalty-preview-demo" : "smloyalty-preview") })).db;
}

export async function boot(): Promise<Booted> {
  const db = await openDb();
  await migrate(db);
  const kv = await createSecureKV();
  const platform = Capacitor.getPlatform() as Booted["platform"];
  const info = await loadAppInfo(__APP_VERSION__);
  const license = new LicenseManager(db, kv, __TRUSTED_KEYS__, { appVersion: info.version, platform });
  await license.init();
  const realSetup = await (await createServices(db, { assertWritable: () => undefined })).settings.all();
  const hasReal = realSetup.setupComplete || license.canWrite();
  const entry = resolveEntry(readEntry(), realSetup.setupComplete, license.canWrite());
  const updates = await createUpdateManager(kv, __UPDATE_FEED_URL__, info.build);
  // Only brand-new visitors on the welcome screen verify an e-mail first: existing customers (business set up / license) never see it.
  const gate = entry === "welcome" ? await createEmailGate(kv, () => realSetup.locale.language) : null;

  if (entry === "demo") {
    // The demo is its OWN database with its own services: no license, account, trial, backups or assistant, and nothing ever shared with the real business.
    const demoDb = await openDb(true);
    await migrate(demoDb);
    const demoSvc = await createServices(demoDb, { assertWritable: () => undefined });
    if (!(await demoSvc.isSetupComplete())) await seedDemo(demoSvc, realSetup.locale.language);
    const inert = new BackupManager(demoSvc, kv, null, createCloudFile()); // never loaded: no automatic or cloud backups of demo data
    return { svc: demoSvc, license, access: null, backups: inert, updates, settings: await demoSvc.settings.all(), platform, entry, appVersion: info.version, hasReal, gate: null };
  }

  // The account / trial clock starts only when the owner chooses "real": just looking at the welcome screen or the demo never starts it.
  const access = entry === "real" ? await createAccess(kv, info.version, platform) : null;
  await access?.start();
  // Writes are allowed by EITHER the offline license OR a granted trial/paid entitlement. Reading, exporting and backing up never need either.
  const svc = await createServices(db, {
    assertWritable: () => {
      if (license.canWrite() || access?.state.decision.granted) return;
      throw new DomainError("license_restricted", `License is ${license.status.kind}`);
    },
  });
  const settings = await svc.settings.all();
  const backups = new BackupManager(svc, kv, await createLocalStore().catch(() => null), createCloudFile());
  if (entry === "real") await backups.load(); // not loaded on the welcome screen: nothing to back up yet
  return { svc, license, access, backups, updates, settings, platform, entry, appVersion: info.version, hasReal, gate };
}
