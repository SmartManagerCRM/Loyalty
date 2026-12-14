import { describe, expect, it } from "vitest";
import { BackupManager, DAILY_MS, DEBOUNCE_MS, KEEP_LOCAL, generateRecoveryKey, type LocalBackupStore } from "../services/backupManager";
import type { CloudFilePort } from "../services/cloudFile";
import { createMemoryKV } from "../services/secureStorage";
import { makeEnv } from "./helpers";

function memLocal(): LocalBackupStore & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return { files, list: async () => [...files.keys()], write: async (n, t) => void files.set(n, t), read: async (n) => files.get(n)!, remove: async (n) => void files.delete(n) };
}
function memCloud(opts: { fail?: () => boolean; corrupt?: () => boolean } = {}): CloudFilePort & { store: Map<string, string>; picks: number } {
  const store = new Map<string, string>();
  const c = {
    store, picks: 0, supported: true,
    async pick(name: string) { c.picks++; const uri = "content://drive/" + c.picks; store.set(uri, ""); return { uri, name }; },
    async write(uri: string, t: string) { if (opts.fail?.()) throw new Error("write_failed"); store.set(uri, opts.corrupt?.() ? t.slice(0, 40) : t); },
    async read(uri: string) { return store.get(uri)!; },
    async forget(uri: string) { store.delete(uri); },
  };
  return c;
}

async function setup(over: { cloud?: ReturnType<typeof memCloud>; local?: ReturnType<typeof memLocal> | null } = {}) {
  const env = await makeEnv();
  await env.svc.customers.create({ name: "Amal", phone: "0501111111" });
  const t = { now: Date.parse("2026-03-01T10:00:00Z") };
  const local = over.local === undefined ? memLocal() : over.local;
  const cloud = over.cloud ?? memCloud();
  const kv = createMemoryKV();
  const m = new BackupManager(env.svc, kv, local, cloud, () => t.now);
  await m.load();
  return { env, m, t, local, cloud, kv };
}

describe("backup manager", () => {
  it("recovery keys are random, unambiguous and stable once created", async () => {
    const a = generateRecoveryKey(), b = generateRecoveryKey();
    expect(a).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    expect(a).not.toBe(b);
    const { m } = await setup();
    expect(await m.recoveryKey()).toBe(await m.recoveryKey());
  });

  it("connect cloud file writes an encrypted, verified backup restorable with the recovery key only", async () => {
    const { m, cloud, env } = await setup();
    expect(await m.connectCloud()).toBe("connected");
    const text = [...cloud.store.values()][0]!;
    expect(text).not.toContain("Amal"); // encrypted
    const key = await m.recoveryKey();
    expect((await env.svc.backup.inspect(text, "wrong-key-guess")).error).toBeTruthy();
    const ok = await env.svc.backup.inspect(text, key);
    expect(ok.error).toBeFalsy();
    expect(ok.backup?.counts.customers).toBe(1);
    expect(m.state.cloud?.name).toBe("SmartManagerLoyalty-backup.json");
    expect(m.state.history[0]).toMatchObject({ kind: "cloud", ok: true });
  });

  it("keeps only the last 7 local copies", async () => {
    const { m, t, local } = await setup({ cloud: memCloud() });
    for (let i = 0; i < 10; i++) { t.now += 60_000; await m.runBackup("manual"); }
    expect(local!.files.size).toBe(KEEP_LOCAL);
  });

  it("auto: first tick backs up, then waits a day; a change triggers a backup after 10 quiet minutes", async () => {
    const { m, t, local } = await setup();
    await m.tick();
    expect(local!.files.size).toBe(1);
    t.now += 60 * 60_000; await m.tick();
    expect(local!.files.size).toBe(1); // nothing due
    m.markChanged(); m.stop();
    t.now += DEBOUNCE_MS - 1000; await m.tick();
    expect(local!.files.size).toBe(1); // still within the debounce window
    t.now += 2000; await m.tick();
    expect(local!.files.size).toBe(2);
    t.now += DAILY_MS; await m.tick();
    expect(local!.files.size).toBe(3); // daily
  });

  it("does nothing automatically when switched off", async () => {
    const { m, local } = await setup();
    await m.setAuto(false); m.stop();
    await m.tick();
    expect(local!.files.size).toBe(0);
  });

  it("never reports success for a failed or corrupted cloud write, and does not stay 'connected' after a failed first write", async () => {
    const bad = memCloud({ fail: () => true });
    const { m } = await setup({ cloud: bad });
    expect(await m.connectCloud()).toBe("failed");
    expect(m.state.cloud).toBeNull();
    const corrupt = memCloud({ corrupt: () => true });
    const s2 = await setup({ cloud: corrupt });
    expect(await s2.m.connectCloud()).toBe("failed");
    expect(s2.m.state.history.find((h) => h.kind === "cloud")?.ok).toBe(false);
  });

  it("a cloud failure on a later backup is recorded and does not mark the day as done", async () => {
    let failing = false;
    const cloud = memCloud({ fail: () => failing });
    const { m, t, kv } = await setup({ cloud });
    await m.connectCloud();
    failing = true; t.now += DAILY_MS + 1000;
    const r = await m.runBackup("auto");
    expect(r.cloud).toBe(false);
    expect(m.state.history[0]).toMatchObject({ kind: "cloud", ok: false });
    expect(Number(await kv.get("bk.lastAuto"))).toBeLessThan(t.now - DAILY_MS + 5000);
  });

  it("works with no local store (web) and no cloud support (iOS)", async () => {
    const unsupported: CloudFilePort = { supported: false, pick: async () => null, write: async () => { throw new Error("x"); }, read: async () => "", forget: async () => undefined };
    const { m } = await setup({ local: null, cloud: unsupported as never });
    expect(await m.connectCloud()).toBe("unsupported");
    expect(await m.runBackup("manual")).toEqual({ local: null, cloud: null });
  });

  it("disconnect forgets the file and stops writing to it", async () => {
    const { m, cloud } = await setup();
    await m.connectCloud();
    await m.disconnectCloud();
    expect(cloud.store.size).toBe(0);
    expect((await m.runBackup("manual")).cloud).toBeNull();
  });

  it("reloads state (history, cloud, key acknowledgement) after an app restart", async () => {
    const { m, kv, env, local, cloud, t } = await setup();
    await m.connectCloud(); await m.acknowledgeRecoveryKey();
    const m2 = new BackupManager(env.svc, kv, local, cloud, () => t.now);
    await m2.load();
    expect(m2.state.cloud).not.toBeNull();
    expect(m2.state.recoveryKeyAcknowledged).toBe(true);
    expect(m2.state.history.length).toBeGreaterThan(0);
  });
});
