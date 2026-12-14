/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck -- uses the backend's JS test helpers: the real Worker route with a fake Workers-AI binding
import { describe, expect, it } from "vitest";
import { world } from "../../../backend/test/helpers.js";
import { handleRequest, LOYALTY_TOOLS } from "../../../backend/worker.js";
import { safeCalculate } from "../domain/calculator";
import { runAgent, trimHistory, MAX_STEPS } from "../domain/assistant";
import { createAssistantTools } from "../repositories/assistantTools";
import { AssistantApi } from "../services/assistantApi";
import { makeEnv, daysAgo } from "./helpers";

describe("safe calculator", () => {
  it("evaluates arithmetic exactly and rejects anything else", () => {
    expect(safeCalculate("2 + 3 * 4")).toBe(14);
    expect(safeCalculate("(1,200 + 300) / 3")).toBe(500);
    expect(safeCalculate("20% * 50")).toBe(10);
    expect(safeCalculate("-(2+3)")).toBe(-5);
    expect(() => safeCalculate("1/0")).toThrow();
    expect(() => safeCalculate("process.exit()")).toThrow();
    expect(() => safeCalculate("2**3")).toThrow();
    expect(() => safeCalculate("")).toThrow();
  });
});

describe("agent loop", () => {
  const call = (name, args = {}, id = "c1") => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
  it("runs requested tools locally and returns the final answer", async () => {
    const seen = [];
    const api = { async chat(msgs) { seen.push(msgs.length); return seen.length === 1 ? { ok: true, message: { content: "", tool_calls: [call("calculate", { expression: "1+2" })] } } : { ok: true, message: { content: "The answer is 3", tool_calls: [] } }; } };
    const r = await runAgent(api, async (n, a) => JSON.stringify({ n, a }), [], "q", "en");
    expect(r.reply).toBe("The answer is 3");
    expect(r.toolsUsed).toEqual(["calculate"]);
    expect(r.messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
  });
  it("is bounded: a model that keeps calling tools stops after MAX_STEPS", async () => {
    let n = 0;
    const api = { async chat() { n++; return { ok: true, message: { content: "", tool_calls: [call("calculate", {}, "c" + n)] } }; } };
    const r = await runAgent(api, async () => "{}", [], "q", "en");
    expect(n).toBe(MAX_STEPS);
    expect(r.error).toBe("error");
  });
  it("turns a tool failure into an error result instead of crashing, and clips huge results", async () => {
    let step = 0; let toolContent = "";
    const api = { async chat(msgs) { step++; if (step === 2) toolContent = msgs.at(-1).content; return step === 1 ? { ok: true, message: { content: "", tool_calls: [call("x")] } } : { ok: true, message: { content: "done", tool_calls: [] } }; } };
    await runAgent(api, async () => "y".repeat(50_000), [], "q", "en");
    expect(toolContent.length).toBeLessThan(7000);
    step = 0;
    const r = await runAgent(api, async () => { throw new Error("boom"); }, [], "q", "en");
    expect(r.messages.find((m) => m.role === "tool").content).toContain("boom");
  });
  it("passes transport errors through", async () => {
    const r = await runAgent({ async chat() { return { ok: false, error: "daily_limit" }; } }, async () => "{}", [], "q", "en");
    expect(r).toMatchObject({ reply: null, error: "daily_limit" });
  });
  it("trims history to a user turn and never starts with an orphan tool result", () => {
    const msgs = [];
    for (let i = 0; i < 20; i++) msgs.push({ role: "user", content: "u" + i }, { role: "assistant", content: "", tool_calls: [call("x")] }, { role: "tool", tool_call_id: "c1", content: "t" });
    const t = trimHistory(msgs);
    expect(t.length).toBeLessThanOrEqual(24);
    expect(t[0].role).toBe("user");
  });
});

describe("read-only loyalty tools on a real database", () => {
  it("answers from live data, with formatted money and capped rows, and names match the server whitelist", async () => {
    const env = await makeEnv();
    const { svc } = env;
    const a = await svc.customers.create({ name: "Amal Hassan", phone: "0501111111", consent: "granted" });
    const b = await svc.customers.create({ name: "Bilal Omar", phone: "0502222222", consent: "granted" });
    await svc.loyalty.saveReward({ name: "Free coffee", pointsCost: 5 });
    await svc.loyalty.recordPurchase({ customerId: a.id, amountMinor: 120_000, occurredAt: daysAgo(env, 1) });
    await svc.loyalty.recordPurchase({ customerId: b.id, amountMinor: 20_000, occurredAt: daysAgo(env, 100) });
    const run = createAssistantTools(svc);
    const sum = JSON.parse(await run("get_business_summary", {}));
    expect(sum.customers).toBe(2);
    expect(sum.last7Days.sales).toMatch(/1,?200\.00 SAR/);
    expect(JSON.parse(await run("search_customers", { query: "amal" }))[0].name).toBe("Amal Hassan");
    const cust = JSON.parse(await run("get_customer", { customer_id: a.id }));
    expect(cust.spent).toMatch(/SAR/);
    expect(cust.recentPurchases).toHaveLength(1);
    expect(JSON.parse(await run("get_customer", { customer_id: "nope" })).error).toBe("not_found");
    expect(JSON.parse(await run("list_rewards_ready", {})).total).toBe(2);
    expect(JSON.parse(await run("top_customers", { by: "spend" })).customers[0].name).toBe("Amal Hassan");
    expect(JSON.parse(await run("get_sales", { from: "2026-02-01", to: "2026-03-01" })).purchases).toBe(1);
    expect(JSON.parse(await run("get_sales", { from: "bad", to: "x" })).error).toBeTruthy();
    expect(JSON.parse(await run("list_customers_by_status", { status: "wat" })).error).toBeTruthy();
    expect(JSON.parse(await run("list_customers_by_status", { status: "inactive" })).total).toBeGreaterThanOrEqual(0);
    expect(JSON.parse(await run("list_rewards_and_offers", {})).rewards[0].name).toBe("Free coffee");
    expect(JSON.parse(await run("calculate", { expression: "10*5" })).result).toBe(50);
    expect(JSON.parse(await run("nope", {})).error).toBe("unknown_tool");
    // reads must not change anything
    expect((await svc.customers.list()).length).toBe(2);
  });
  it("every server tool has an implementation (no unknown_tool)", async () => {
    const { svc } = await makeEnv();
    const run = createAssistantTools(svc);
    for (const t of LOYALTY_TOOLS) {
      const out = JSON.parse(await run(t.name, { query: "a", customer_id: "x", status: "new", from: "2026-01-01", to: "2026-01-31", expression: "1+1" }));
      expect(out.error, t.name).not.toBe("unknown_tool");
    }
  });
});

describe("end to end through the real Worker (fake AI binding)", () => {
  it("a question triggers a tool call, the phone runs it, and the final answer comes back", async () => {
    const w = await world();
    let turn = 0;
    w.env.AI = { async run(_m, input) {
      turn++;
      if (turn === 1) return { choices: [{ message: { content: "", tool_calls: [{ id: "t1", type: "function", function: { name: "get_business_summary", arguments: "{}" } }] } }] };
      const toolMsg = input.messages.find((m) => m.role === "tool");
      return { choices: [{ message: { content: "You have " + JSON.parse(toolMsg.content).customers + " customers.", tool_calls: [] } }] };
    } };
    const reg = await w.req("POST", "/v1/installations/register", { body: { installationId: "loyinst-ai-0001", deviceKey: "devkey-ai-0001-abcdef", appVersion: "1.1.0", platform: "android", productId: "smartmanager.loyalty" } });
    expect(reg.status).toBe(200);
    const env = await makeEnv();
    await env.svc.customers.create({ name: "Amal", phone: "0501111111" });
    const access = { credentials: () => ({ installationId: "loyinst-ai-0001", deviceKey: "devkey-ai-0001-abcdef" }), registerNow: async () => {} };
    const fetchFn = async (url, init) => handleRequest(new Request(url, init), w.env, { now: w.now, fetch: w.fetch, store: w.store });
    const api = new AssistantApi(access, "https://act.test", fetchFn);
    const r = await runAgent(api, createAssistantTools(env.svc), [], "How many customers do I have?", "en");
    expect(r.error).toBeNull();
    expect(r.reply).toBe("You have 1 customers.");
  });
  it("maps server errors (unknown installation, daily limit) to friendly codes", async () => {
    const w = await world({ ASSISTANT_DAILY_LIMIT: "1" });
    w.env.AI = { async run() { return { choices: [{ message: { content: "hi", tool_calls: [] } }] }; } };
    const fetchFn = async (url, init) => handleRequest(new Request(url, init), w.env, { now: w.now, fetch: w.fetch, store: w.store });
    let registered = 0;
    const access = { credentials: () => ({ installationId: "nobody-0000000001", deviceKey: "x".repeat(20) }), registerNow: async () => { registered++; } };
    const api = new AssistantApi(access, "https://act.test", fetchFn);
    expect((await api.chat([{ role: "user", content: "x" }], "en")).error).toBe("unknown_installation");
    expect(registered).toBe(1); // it tried to register once, then retried
    await w.req("POST", "/v1/installations/register", { body: { installationId: "loyinst-ai-0002", deviceKey: "devkey-ai-0002-abcdef", appVersion: "1.1.0", platform: "android", productId: "smartmanager.loyalty" } });
    const ok = new AssistantApi({ credentials: () => ({ installationId: "loyinst-ai-0002", deviceKey: "devkey-ai-0002-abcdef" }), registerNow: async () => {} }, "https://act.test", fetchFn);
    expect((await ok.chat([{ role: "user", content: "x" }], "en")).ok).toBe(true);
    expect((await ok.chat([{ role: "user", content: "x" }], "en")).error).toBe("daily_limit");
  });
});
