/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck -- imports the backend's JS test helpers (real Worker + real SQL on SQLite) so the app and backend are tested against each other
import { describe, expect, it } from "vitest";
import { world, DAY, NOW0 } from "../../../backend/test/helpers.js";
import { handleRequest } from "../../../backend/worker.js";
import { base64urlEncode } from "@smloyalty/license-core";
import { AccessEntitlement, decideAccess, derToRaw, loadAccessKeys, provisionalEntitlement, verifyEntitlement } from "../domain/access";
import { AccessApi } from "../services/accessApi";
import { AccessRuntime } from "../services/accessRuntime";
import { createMemoryKV } from "../services/secureStorage";

const PRODUCT = "smartmanager.loyalty";

async function pemOf(w): Promise<string> {
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", w.publicKey));
  return "-----BEGIN PUBLIC KEY-----\n" + btoa(String.fromCharCode(...spki)) + "\n-----END PUBLIC KEY-----";
}
const fetchVia = (w) => async (url, init) => handleRequest(new Request(url, init), w.env, { now: w.now, fetch: w.fetch, store: w.store });

async function setup(opts = {}) {
  const w = await world();
  await w.db.raw.exec(`INSERT INTO plans (id, product_id, name, type, duration_days, price_minor, currency, provider, provider_product_id) VALUES
    ('loyalty-monthly', '${PRODUCT}', 'Monthly', 'monthly', NULL, 1900, 'USD', 'dodo', 'pdt_lm'), ('loyalty-lifetime', '${PRODUCT}', 'Lifetime', 'lifetime', NULL, 29900, 'USD', 'dodo', 'pdt_ll')`);
  const keys = await loadAccessKeys([await pemOf(w)]);
  const online = { value: opts.offline !== true };
  const fetchFn = async (url, init) => { if (!online.value) throw new TypeError("offline"); return fetchVia(w)(url, init); };
  const api = new AccessApi("https://act.test", PRODUCT, keys, fetchFn, 5000);
  const kv = opts.kv ?? createMemoryKV();
  const rt = new AccessRuntime(api, kv, keys, PRODUCT, "1.1.0", "android", () => w.now, 7, 10);
  return { w, keys, api, kv, rt, online };
}

const ent = (over: Partial<AccessEntitlement> = {}): AccessEntitlement => ({
  entitlementId: "e1", productId: PRODUCT, installationId: "i1", customerId: null, type: "trial", status: "active", startsAtMs: NOW0, expiresAtMs: NOW0 + 7 * DAY, graceDays: 0, source: "trial", serverTimeMs: NOW0, ...over,
});

describe("offline access policy", () => {
  it("grants a trial until its signed expiry and counts down with reminders at 3 and 1 days", () => {
    expect(decideAccess(ent(), NOW0 + 2 * DAY, null)).toMatchObject({ granted: true, state: "trial", daysLeft: 5, reminder: "none" });
    expect(decideAccess(ent(), NOW0 + 4 * DAY + 1000, null)).toMatchObject({ granted: true, daysLeft: 3, reminder: "three_days" });
    expect(decideAccess(ent(), NOW0 + 6 * DAY + 1000, null)).toMatchObject({ granted: true, daysLeft: 1, reminder: "one_day" });
    expect(decideAccess(ent(), NOW0 + 7 * DAY, null).granted).toBe(true);
    expect(decideAccess(ent(), NOW0 + 7 * DAY + 1, null)).toMatchObject({ granted: false, state: "expired", reminder: "expired" });
  });
  it("lifetime never expires; fixed ends; subscriptions get a 7-day grace period", () => {
    expect(decideAccess(ent({ type: "lifetime", expiresAtMs: null }), NOW0 + 9999 * DAY, null)).toMatchObject({ granted: true, state: "full" });
    expect(decideAccess(ent({ type: "fixed", expiresAtMs: NOW0 + 30 * DAY }), NOW0 + 31 * DAY, null).granted).toBe(false);
    const sub = ent({ type: "monthly", expiresAtMs: NOW0 + 30 * DAY, graceDays: 7 });
    expect(decideAccess(sub, NOW0 + 33 * DAY, null)).toMatchObject({ granted: true, state: "grace" });
    expect(decideAccess(sub, NOW0 + 38 * DAY, null)).toMatchObject({ granted: false, state: "expired" });
  });
  it("suspended / revoked / expired status never grant", () => {
    expect(decideAccess(ent({ status: "suspended" }), NOW0, null)).toMatchObject({ granted: false, state: "suspended" });
    expect(decideAccess(ent({ status: "revoked" }), NOW0, null)).toMatchObject({ granted: false, state: "revoked" });
    expect(decideAccess(ent({ status: "expired" }), NOW0, null)).toMatchObject({ granted: false, state: "expired" });
    expect(decideAccess(null, NOW0, null)).toMatchObject({ granted: false, state: "none" });
  });
  it("setting the phone clock back cannot revive an expired entitlement", () => {
    const e = ent({ serverTimeMs: NOW0 + 8 * DAY });
    expect(decideAccess(e, NOW0, null).granted).toBe(false); // server time floor
    expect(decideAccess(ent(), NOW0, NOW0 + 9 * DAY).granted).toBe(false); // last-seen floor
  });
  it("converts DER signatures and rejects garbage", () => {
    expect(derToRaw(Uint8Array.from([0x30, 6, 2, 1, 1, 2, 1, 2])).length).toBe(64);
    expect(() => derToRaw(Uint8Array.from([1, 2, 3]))).toThrow();
  });
});

describe("signed entitlements from the real backend", () => {
  it("verifies, and rejects tampering, other products, other installations and unknown keys", async () => {
    const { w, keys, api, rt } = await setup();
    const res = await api.register("loyinst-0001", "devkey-loy-0001-abcdef", "1.1.0", "android");
    expect(res.ok).toBe(true);
    const raw = res.value.raw;
    expect(res.value.value).toMatchObject({ productId: PRODUCT, type: "trial", status: "active", expiresAtMs: NOW0 + 7 * DAY });
    const bad = async (text, id = "loyinst-0001", product = PRODUCT, k = keys) => (await verifyEntitlement(text, k, product, id)).error;
    expect(await bad(raw, "loyinst-OTHER")).toBe("wrong_installation");
    expect(await bad(raw, "loyinst-0001", "smartmanager.installments")).toBe("wrong_product");
    const o = JSON.parse(raw);
    const payload = JSON.parse(atob(o.payload.replace(/-/g, "+").replace(/_/g, "/")));
    payload.expiresAt = payload.expiresAt + 400 * DAY;
    expect(await bad(JSON.stringify({ ...o, payload: base64urlEncode(new TextEncoder().encode(JSON.stringify(payload))) }))).toBe("invalid_signature");
    expect(await bad(raw, "loyinst-0001", PRODUCT, [])).toBe("unknown_key");
    expect(await bad("garbage")).toBe("malformed");
    expect(await bad(JSON.stringify({ ...o, fmt: "x" }))).toBe("malformed");
    void w; void rt;
  });
});

describe("access runtime (trial, sign-in by e-mail code, Dodo checkout, restore)", () => {
  it("works offline from the first launch with a provisional 7-day trial, then goes read-only (never hides data)", async () => {
    const { w, rt } = await setup({ offline: true });
    await rt.start(); await rt.sync(true);
    expect(rt.state).toMatchObject({ ready: true, provisional: true });
    expect(rt.state.decision).toMatchObject({ granted: true, state: "trial", daysLeft: 7 });
    w.now += 6.5 * DAY;
    await rt.onResume();
    expect(rt.state.decision.reminder).toBe("one_day");
    w.now += 1 * DAY;
    await rt.onResume();
    expect(rt.state.decision).toMatchObject({ granted: false, state: "expired", reminder: "expired" });
    rt.stop();
  });

  it("the server trial replaces the provisional one when the phone first goes online; reinstall cannot restart it", async () => {
    const { w, rt, kv, online, keys } = await setup({ offline: true });
    await rt.start();
    w.now += 3 * DAY;
    online.value = true;
    await rt.sync(true);
    expect(rt.state.provisional).toBe(false);
    expect(rt.state.entitlement.type).toBe("trial");
    expect(rt.state.decision.daysLeft).toBe(7); // server trial started now (first contact), as in Installments
    w.now += 4 * DAY;
    // "reinstall": new storage, same device key is kept by the platform keystore in practice; here we reuse the device key but not the installation id
    const kv2 = createMemoryKV();
    await kv2.set("acc.devkey", await kv.get("acc.devkey"));
    const api2 = new AccessApi("https://act.test", PRODUCT, keys, fetchVia(w), 5000);
    const rt2 = new AccessRuntime(api2, kv2, keys, PRODUCT, "1.1.0", "android", () => w.now);
    await rt2.start(); await rt2.sync(true);
    expect(rt2.state.decision.daysLeft).toBe(3);
    rt.stop(); rt2.stop();
  });

  it("signs in with an e-mailed 6-digit code, validates it, and signs out", async () => {
    const { w, rt } = await setup();
    await rt.start(); await rt.sync(true);
    await rt.requestCode("not-an-email");
    expect(rt.state.message).toBe("bad_email");
    await rt.requestCode("owner@shop.example");
    expect(rt.state).toMatchObject({ codeSent: true, message: "code_sent" });
    w.now += 61_000;
    await rt.verifyCode("owner@shop.example", "000000");
    expect(rt.state.message).toBe("code_invalid");
    await rt.verifyCode("owner@shop.example", w.mails.at(-1).code);
    expect(rt.state).toMatchObject({ email: "owner@shop.example", codeSent: false, message: "signed_in" });
    await rt.signOut();
    expect(rt.state).toMatchObject({ email: null, message: "signed_out" });
    rt.stop();
  });

  it("upgrade: checkout opens the provider URL, access is granted ONLY after the verified webhook, and works across restore", async () => {
    const { w, rt, kv } = await setup();
    await rt.start(); await rt.sync(true);
    expect(rt.state.plans.map((p) => p.id).sort()).toEqual(["loyalty-lifetime", "loyalty-monthly"]);
    await rt.upgrade("loyalty-lifetime", () => { throw new Error("must not open without sign-in"); });
    expect(rt.state.message).toBe("not_signed_in");
    await rt.requestCode("owner@shop.example"); w.now += 61_000;
    await rt.verifyCode("owner@shop.example", w.mails.at(-1).code);

    let opened = "";
    const polling = rt.upgrade("loyalty-lifetime", (u) => { opened = u; });
    // the customer pays in the browser; the provider calls our webhook
    await new Promise((r) => setTimeout(r, 20));
    expect(opened).toMatch(/^https:\/\/checkout\.dodopayments\.com\//);
    expect(rt.state.pendingPayment).toBeTruthy();
    expect(rt.state.entitlement.type).toBe("trial"); // returning from the browser alone changes nothing
    const ref = rt.state.pendingPayment;
    w.dodo.payments.pay_77 = { status: "succeeded", metadata: { payment_ref: ref }, total_amount: 29900, currency: "USD" };
    const hook = await w.signWebhook({ type: "payment.succeeded", data: { payment_id: "pay_77", metadata: { payment_ref: ref } } });
    expect((await w.req("POST", "/v1/webhooks/dodo", { raw: hook.raw, headers: hook.headers })).status).toBe(200);
    await rt.onResume(); // polls once
    await polling.catch(() => undefined);
    expect(rt.state.entitlement.type).toBe("lifetime");
    expect(rt.state.decision).toMatchObject({ granted: true, state: "full", expiresAtMs: null });
    expect(await kv.get("acc.pending")).toBe("");
    w.now += 3650 * DAY; await rt.onResume();
    expect(rt.state.decision.granted).toBe(true);

    // new phone: trial exists there too, sign in with the same e-mail and restore the PURCHASE
    const kv2 = createMemoryKV();
    const api2 = new AccessApi("https://act.test", PRODUCT, await loadAccessKeys([await pemOf(w)]), fetchVia(w), 5000);
    const rt2 = new AccessRuntime(api2, kv2, await loadAccessKeys([await pemOf(w)]), PRODUCT, "1.1.0", "android", () => w.now);
    await rt2.start(); await rt2.sync(true);
    await rt2.requestCode("owner@shop.example"); w.now += 61_000;
    await rt2.verifyCode("owner@shop.example", w.mails.at(-1).code);
    await rt2.restorePurchase();
    expect(rt2.state.entitlement.type).toBe("lifetime");
    rt.stop(); rt2.stop();
  }, 30000);

  it("failed payments are reported and clear the pending state; an admin suspension locks access", async () => {
    const { w, rt } = await setup();
    await rt.start(); await rt.sync(true);
    await rt.requestCode("owner@shop.example"); w.now += 61_000;
    await rt.verifyCode("owner@shop.example", w.mails.at(-1).code);
    const p = rt.upgrade("loyalty-monthly", () => undefined);
    await new Promise((r) => setTimeout(r, 20));
    const ref = rt.state.pendingPayment;
    const hook = await w.signWebhook({ type: "payment.failed", data: { payment_id: "pay_f", metadata: { payment_ref: ref } } });
    await w.req("POST", "/v1/webhooks/dodo", { raw: hook.raw, headers: hook.headers });
    await rt.onResume(); await p.catch(() => undefined);
    expect(rt.state.message).toBe("payment_failed");
    // manual grant then suspend
    const g = await (await w.req("POST", "/admin/api/grant", { admin: true, body: { email: "owner@shop.example", productId: PRODUCT, mode: "lifetime", note: "gift" } })).json();
    await rt.restorePurchase();
    expect(rt.state.decision.state).toBe("full");
    await w.req("POST", `/admin/api/entitlements/${g.entitlementId}/suspend`, { admin: true, body: { note: "chargeback" } });
    await rt.restorePurchase();
    expect(rt.state.decision).toMatchObject({ granted: false, state: "suspended" });
    rt.stop();
  }, 30000);

  it("a provisional/expired local state never touches the offline license or business data (policy only)", () => {
    const p = provisionalEntitlement(PRODUCT, "i1", NOW0);
    expect(decideAccess(p, NOW0 + 8 * DAY, null).granted).toBe(false);
  });
  it("a license granted by SmartManager's admin (manual, by e-mail) reaches the phone on refresh and is withdrawn when revoked", async () => {
    const { w, rt, online } = await setup();
    await rt.start(); await rt.sync(true);
    await rt.requestCode("owner@shop.example"); w.now += 61_000;
    await rt.verifyCode("owner@shop.example", w.mails.at(-1).code);
    expect(rt.state.decision.state).toBe("trial");
    // the website admin grants a lifetime license for that e-mail (what Admin → Licenses does through the activation service)
    const g = await w.req("POST", "/admin/api/grant", { admin: true, body: { email: "owner@shop.example", productId: PRODUCT, mode: "lifetime", note: "Website license test" } });
    expect(g.status).toBe(200);
    const granted = await w.json(g);
    expect(await rt.refreshStatus()).toBe(true);
    expect(rt.state.decision).toMatchObject({ granted: true, state: "full" });
    expect(rt.state.entitlement.source).toBe("manual");
    // revoke -> the next refresh withdraws it
    expect((await w.req("POST", `/admin/api/entitlements/${granted.entitlementId}/revoke`, { admin: true, body: { note: "revoked" } })).status).toBe(200);
    expect(await rt.refreshStatus()).toBe(true);
    expect(rt.state.decision.granted).toBe(false);
    // offline: refreshStatus reports failure and keeps what it has
    online.value = false;
    expect(await rt.refreshStatus()).toBe(false);
    expect(rt.state.busy).toBe(false);
    rt.stop();
  });
});
