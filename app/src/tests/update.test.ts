import { describe, expect, it } from "vitest";
import { parseFeed, shouldOffer, REMIND_AFTER_MS } from "../domain/update";
import { UpdateManager, type NativeUpdater } from "../services/updateManager";
import { createMemoryKV } from "../services/secureStorage";

const SHA = "a".repeat(64);
const feed = (over: Record<string, unknown> = {}) => JSON.stringify({ versionCode: 20, versionName: "1.2.0", sha256: SHA, sizeBytes: 1000, notes: "n", apkUrl: "https://raw.githubusercontent.com/SmartManagerCRM/Loyalty/ci-release/SmartManagerLoyalty.apk", ...over });

describe("update feed", () => {
  it("accepts a valid feed and rejects wrong hosts, http, bad hashes and bad codes", () => {
    expect(parseFeed(feed())?.versionCode).toBe(20);
    expect(parseFeed(feed({ apkUrl: "https://evil.example.com/a.apk" }))).toBeNull();
    expect(parseFeed(feed({ apkUrl: "http://raw.githubusercontent.com/a.apk" }))).toBeNull();
    expect(parseFeed(feed({ sha256: "xyz" }))).toBeNull();
    expect(parseFeed(feed({ versionCode: 0 }))).toBeNull();
    expect(parseFeed("not json")).toBeNull();
  });
  it("offers only newer versions and respects the 3-day 'Later'", () => {
    const i = parseFeed(feed())!;
    expect(shouldOffer(20, i, null, null, 0)).toBe(false);
    expect(shouldOffer(19, i, null, null, 0)).toBe(true);
    expect(shouldOffer(19, i, 20, 1000, 1000 + REMIND_AFTER_MS - 1)).toBe(false);
    expect(shouldOffer(19, i, 20, 1000, 1000 + REMIND_AFTER_MS)).toBe(true);
    expect(shouldOffer(19, i, 18, 1000, 2000)).toBe(true); // dismissed an older version
  });
});

function setup(body: string | (() => Response), installed = 19) {
  const t = { now: 1_000_000_000_000 };
  const calls: string[] = [];
  const fetchFn = (async (url: string) => { calls.push(String(url)); const r = typeof body === "function" ? body() : new Response(body); return r; }) as unknown as typeof fetch;
  const log: string[] = [];
  const native: NativeUpdater = {
    canInstall: async () => true, openInstallSettings: async () => void log.push("settings"),
    downloadAndInstall: async (o) => void log.push("dl:" + o.sha256.slice(0, 4)),
    onProgress: async () => () => undefined,
  };
  const kv = createMemoryKV();
  const m = new UpdateManager(kv, installed, "https://raw.githubusercontent.com/x/y/ci-release/latest.json", native, () => t.now, fetchFn, 0);
  return { m, t, calls, log, native, kv };
}

describe("update manager", () => {
  it("checks automatically every time the app opens (at most every 5 minutes), and offers the new version", async () => {
    const { m, t, calls } = setup(feed());
    await m.check();
    expect(m.state.available?.versionName).toBe("1.2.0");
    await m.check(); await m.check();
    expect(calls.length).toBe(1);
    t.now += 5 * 60_000 - 1000; await m.check();
    expect(calls.length).toBe(1);
    t.now += 2000; await m.check();
    expect(calls.length).toBe(2);
  });
  it("an offline check does not use up the check window", async () => {
    let fail = true;
    const { m, calls } = setup(() => { if (fail) throw new TypeError("offline"); return new Response(feed()); });
    await m.check();
    expect(m.state.available).toBeNull();
    fail = false; await m.check();
    expect(calls.length).toBe(2);
    expect(m.state.available).not.toBeNull();
  });
  it("manual check reports 'up to date', and ignores the check window", async () => {
    const { m } = setup(feed({ versionCode: 19 }));
    await m.check(); await m.check(true);
    expect(m.state.upToDate).toBe(true);
    expect(m.state.available).toBeNull();
  });
  it("no feed yet (404) is silently 'nothing new'", async () => {
    const { m } = setup(() => new Response("", { status: 404 }));
    await m.check(true);
    expect(m.state.problem).toBeNull();
    expect(m.state.available).toBeNull();
  });
  it("an update found automatically opens the pop-up once per version; Later and Update hide it", async () => {
    const { m, t } = setup(feed());
    await m.check();
    expect(m.state.popup).toBe(true);
    m.hidePopup(); expect(m.state.popup).toBe(false); expect(m.state.available).not.toBeNull(); // banner stays
    t.now += 10 * 60_000; await m.check();
    expect(m.state.popup).toBe(false); // not shown again for the same version in this session
    const s2 = setup(feed()); await s2.m.check(true);
    expect(s2.m.state.popup).toBe(false); // a manual check shows the page, not a pop-up
    const s3 = setup(feed()); await s3.m.check(); await s3.m.later();
    expect(s3.m.state.popup).toBe(false); expect(s3.m.state.available).toBeNull();
    const s4 = setup(feed()); await s4.m.check(); await s4.m.update();
    expect(s4.m.state.popup).toBe(false);
  });
  it("'Later' hides the banner for 3 days", async () => {
    const { m, t } = setup(feed());
    await m.check(); await m.later();
    expect(m.state.available).toBeNull();
    t.now += 13 * 3_600_000; await m.check();
    expect(m.state.available).toBeNull();
    t.now += 3 * 86_400_000; await m.check();
    expect(m.state.available).not.toBeNull();
  });
  it("update downloads with the verified hash; permission and failures are reported", async () => {
    const s = setup(feed());
    await s.m.check(); await s.m.update();
    expect(s.log).toEqual(["dl:aaaa"]);
    const s2 = setup(feed());
    s2.native.canInstall = async () => false;
    await s2.m.check(); await s2.m.update();
    expect(s2.m.state.problem).toBe("permission_needed");
    expect(s2.log).toEqual(["settings"]);
    const s3 = setup(feed());
    s3.native.downloadAndInstall = async () => { throw new Error("corrupt"); };
    await s3.m.check(); await s3.m.update();
    expect(s3.m.state.problem).toBe("corrupt");
    expect(s3.m.state.downloading).toBe(false);
  });
  it("is disabled without a native updater (browser/iOS)", async () => {
    const m = new UpdateManager(createMemoryKV(), 0, "https://x", null);
    expect(m.enabled).toBe(false);
    await m.check(true);
    expect(m.state.available).toBeNull();
  });
});
