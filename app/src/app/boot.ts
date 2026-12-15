import { Capacitor } from "@capacitor/core";
import type { Db } from "../database/db";
import { migrate } from "../database/migrations";
import { createServices, Services } from "../repositories";
import { LicenseManager } from "../services/licensing";
import { createAccess } from "../services/accessConfig";
import type { AccessRuntime } from "../services/accessRuntime";
import { DomainError } from "../database/db";
import { BackupManager, createLocalStore } from "../services/backupManager";
import { createCloudFile } from "../services/cloudFile";
import { createUpdateManager, UpdateManager } from "../services/updateManager";
import { createSecureKV } from "../services/secureStorage";
import type { SettingsMap } from "../domain/settings";

export interface Booted {
  svc: Services;
  license: LicenseManager;
  /** null when no backend is configured (offline license only) */
  access: AccessRuntime | null;
  backups: BackupManager;
  updates: UpdateManager;
  settings: SettingsMap;
  platform: "android" | "ios" | "web";
}

async function openDb(): Promise<Db> {
  if (Capacitor.isNativePlatform()) {
    const { openCapacitorDb } = await import("../database/capacitorSqlite");
    return openCapacitorDb();
  }
  // Browser preview (development / automated UI checks). The shipped Android and iOS apps always use native SQLite.
  const [{ openSqlJsDb, indexedDbPersistence }, wasm] = await Promise.all([import("../database/sqljs"), import("sql.js/dist/sql-wasm.wasm?url")]);
  const noPersist = new URLSearchParams(location.search).has("memory");
  return (await openSqlJsDb({ wasmUrl: wasm.default, persistence: noPersist ? undefined : indexedDbPersistence() })).db;
}

export async function boot(): Promise<Booted> {
  const db = await openDb();
  await migrate(db);
  const kv = await createSecureKV();
  const platform = Capacitor.getPlatform() as Booted["platform"];
  const license = new LicenseManager(db, kv, __TRUSTED_KEYS__, { appVersion: __APP_VERSION__, platform });
  await license.init();
  const access = await createAccess(kv, __APP_VERSION__, platform);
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
  await backups.load();
  const updates = await createUpdateManager(kv, __UPDATE_FEED_URL__);
  return { svc, license, access, backups, updates, settings, platform };
}
