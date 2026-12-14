import test from 'node:test';
import assert from 'node:assert/strict';
import { world, NOW0, DAY } from './helpers.js';
import { LOYALTY_TOOLS, INSTALLMENTS_TOOLS, ASSISTANT_PROFILES } from '../worker.js';

const LOY = 'smartmanager.loyalty';
const reg = (w, productId, id, key) => w.req('POST', '/v1/installations/register', { body: { installationId: id, deviceKey: key, appVersion: '1.1.0', platform: 'android', productId } });
const seedLoyaltyPlans = (w) => w.db.raw.exec(`INSERT INTO plans (id, product_id, name, type, duration_days, price_minor, currency, provider, provider_product_id) VALUES
  ('loyalty-monthly', '${LOY}', 'Monthly', 'monthly', NULL, 1900, 'USD', 'dodo', 'pdt_lm'),
  ('loyalty-lifetime', '${LOY}', 'Lifetime', 'lifetime', NULL, 29900, 'USD', 'dodo', 'pdt_ll')`);

test('the loyalty product exists in a fresh schema and starts a 7-day trial; entitlement is bound to the product', async () => {
  const w = await world();
  const res = await w.json(await reg(w, LOY, 'loyinst-0001', 'devkey-loy-0001-abc'));
  const v = await w.verifyEnvelope(res.entitlement);
  assert.equal(v.ok, true);
  assert.equal(v.payload.productId, LOY);
  assert.equal(v.payload.type, 'trial');
  assert.equal(v.payload.expiresAt, NOW0 + 7 * DAY);
});

test('products have independent trials: the same device key gets a separate trial per product', async () => {
  const w = await world();
  await reg(w, 'smartmanager.installments', 'instinst-0001', 'devkey-shared-0001-abc');
  w.now += 6 * DAY;
  const loy = await w.verifyEnvelope((await w.json(await reg(w, LOY, 'loyinst-0002', 'devkey-shared-0001-abc'))).entitlement);
  assert.equal(loy.payload.expiresAt, w.now + 7 * DAY, 'the loyalty trial starts when loyalty is first used');
});

test('an unknown product is refused (so a typo in a build cannot create trials)', async () => {
  const w = await world();
  assert.equal((await reg(w, 'smartmanager.nope', 'x-inst-0001', 'devkey-x-0001-abcdef')).status, 404);
});

test('plans are per product and the loyalty trial length can be set separately by an admin', async () => {
  const w = await world(); await w.seedPlans(); seedLoyaltyPlans(w);
  const lp = await w.json(await w.req('GET', `/v1/plans?productId=${LOY}`));
  assert.deepEqual(lp.plans.map((p) => p.id).sort(), ['loyalty-lifetime', 'loyalty-monthly']);
  const ip = await w.json(await w.req('GET', '/v1/plans?productId=smartmanager.installments'));
  assert.ok(ip.plans.every((p) => !p.id.startsWith('loyalty')));
  assert.equal((await w.req('POST', `/admin/api/products/${LOY}/trial`, { admin: true, body: { trialDays: 14, note: 'launch' } })).status, 200);
  const v = await w.verifyEnvelope((await w.json(await reg(w, LOY, 'loyinst-0003', 'devkey-loy-0003-abc'))).entitlement);
  assert.equal(v.payload.expiresAt, NOW0 + 14 * DAY);
  const i = await w.verifyEnvelope((await w.json(await reg(w, 'smartmanager.installments', 'instinst-0003', 'devkey-inst-0003-ab'))).entitlement);
  assert.equal(i.payload.expiresAt, NOW0 + 7 * DAY, 'installments unaffected');
});

test('sign-in by e-mail code, checkout and a Dodo webhook activate the LOYALTY product only', async () => {
  const w = await world(); seedLoyaltyPlans(w);
  const id = 'loyinst-0004', key = 'devkey-loy-0004-abc';
  await reg(w, LOY, id, key);
  await w.req('POST', '/v1/auth/otp/request', { body: { email: 'owner@shop.example' } });
  const code = w.mails.at(-1).code; w.now += 61_000;
  const s = await w.json(await w.req('POST', '/v1/auth/otp/verify', { body: { email: 'owner@shop.example', code, installationId: id, deviceKey: key } }));
  assert.ok(s.sessionToken);
  const co = await w.json(await w.req('POST', '/v1/checkout', { token: s.sessionToken, body: { planId: 'loyalty-lifetime' } }));
  assert.match(co.checkoutUrl, /^https:\/\/checkout\.dodopayments\.com/);
  w.dodo.payments.pay_1 = { status: 'succeeded', metadata: { payment_ref: co.paymentRef }, total_amount: 29900, currency: 'USD' };
  const hook = await w.signWebhook({ type: 'payment.succeeded', data: { payment_id: 'pay_1', metadata: { payment_ref: co.paymentRef } } });
  const wr = await w.req('POST', '/v1/webhooks/dodo', { raw: hook.raw, headers: hook.headers });
  assert.equal((await wr.json()).outcome, 'entitlement_created');
  const fresh = await w.verifyEnvelope((await w.json(await w.req('POST', '/v1/entitlement/refresh', { body: { installationId: id, deviceKey: key } }))).entitlement);
  assert.equal(fresh.payload.type, 'lifetime');
  assert.equal(fresh.payload.productId, LOY);
  assert.equal(fresh.payload.expiresAt, null);
});

test('assistant: loyalty installations get the loyalty tools and prompt; installments keep theirs', async () => {
  const w = await world();
  const seen = [];
  w.env.AI = { async run(model, input) { seen.push(input); return { choices: [{ message: { content: 'ok', tool_calls: [] } }] }; } };
  await reg(w, LOY, 'loyinst-0005', 'devkey-loy-0005-abc');
  await reg(w, 'smartmanager.installments', 'instinst-0005', 'devkey-inst-0005-ab');
  const ask = (installationId, deviceKey) => w.req('POST', '/v1/assistant/chat', { body: { installationId, deviceKey, language: 'fr', messages: [{ role: 'user', content: 'hello' }] } });
  assert.equal((await ask('loyinst-0005', 'devkey-loy-0005-abc')).status, 200);
  assert.equal((await ask('instinst-0005', 'devkey-inst-0005-ab')).status, 200);
  assert.deepEqual(seen[0].tools.map((t) => t.name), LOYALTY_TOOLS.map((t) => t.name));
  assert.match(seen[0].messages[0].content, /Loyalty business assistant/);
  assert.match(seen[0].messages[0].content, /[Nn]ever call a customer "lost"/);
  assert.deepEqual(seen[1].tools.map((t) => t.name), INSTALLMENTS_TOOLS.map((t) => t.name));
  assert.match(seen[1].messages[0].content, /installment-sales/);
});

test('assistant: a loyalty client cannot call installments-only tools (whitelist is per product)', async () => {
  const w = await world();
  w.env.AI = { async run() { return { choices: [{ message: { content: '', tool_calls: [
    { id: 'a', type: 'function', function: { name: 'list_overdue', arguments: '{}' } },
    { id: 'b', type: 'function', function: { name: 'list_rewards_ready', arguments: '{"limit":5}' } }] } }] }; } };
  await reg(w, LOY, 'loyinst-0006', 'devkey-loy-0006-abc');
  const r = await w.json(await w.req('POST', '/v1/assistant/chat', { body: { installationId: 'loyinst-0006', deviceKey: 'devkey-loy-0006-abc', messages: [{ role: 'user', content: 'x' }] } }));
  assert.deepEqual(r.message.tool_calls.map((c) => c.function.name), ['list_rewards_ready']);
});

test('every loyalty tool has a unique name and a valid JSON-schema shape; profiles are registered', () => {
  const names = LOYALTY_TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const t of LOYALTY_TOOLS) { assert.equal(t.parameters.type, 'object'); assert.ok(t.description.length > 20); for (const r of t.parameters.required) assert.ok(r in t.parameters.properties); }
  assert.ok(ASSISTANT_PROFILES['smartmanager.loyalty'] && ASSISTANT_PROFILES['smartmanager.installments']);
});

test('CORS: the app WebView origins may call /v1 (incl. preflight); other origins and /admin get nothing', async () => {
  const w = await world();
  const pre = await w.req('OPTIONS', '/v1/installations/register', { headers: { origin: 'https://localhost', 'access-control-request-method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
  const ok = await reg(w, LOY, 'loyinst-0007', 'devkey-loy-0007-abc');
  assert.equal(ok.headers.get('access-control-allow-origin'), null, 'no Origin header sent -> no CORS headers needed');
  const withOrigin = await w.req('GET', '/v1/plans', { headers: { origin: 'capacitor://localhost' } });
  assert.equal(withOrigin.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  assert.equal((await w.req('OPTIONS', '/v1/plans', { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await w.req('GET', '/v1/plans', { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
  assert.equal((await w.req('GET', '/admin/api/config', { admin: true, headers: { origin: 'https://localhost' } })).headers.get('access-control-allow-origin'), null);
});
