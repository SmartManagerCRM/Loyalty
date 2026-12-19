import { describe, expect, it } from "vitest";
import { openSqlJsDb } from "../database/sqljs";
import { createServices } from "../repositories";
import { seedDemo } from "../repositories/demoData";
import { resolveEntry } from "../app/entry";
import type { Language } from "../domain/settings";

async function fresh() {
  const { db } = await openSqlJsDb();
  return createServices(db, { assertWritable: () => undefined });
}

describe("first-launch entry", () => {
  it("new installs see the welcome screen; existing customers never do; a demo choice is remembered", () => {
    expect(resolveEntry(null, false, false)).toBe("welcome");
    expect(resolveEntry(null, true, false)).toBe("real"); // business already set up (updated from 1.0.x)
    expect(resolveEntry(null, false, true)).toBe("real"); // active offline license
    expect(resolveEntry("demo", true, true)).toBe("demo");
    expect(resolveEntry("real", false, false)).toBe("real");
    expect(resolveEntry("welcome", false, false)).toBe("welcome");
  });
});

describe("demo shop", () => {
  it("is fully populated: every customer status, rewards, offer, follow-ups, birthdays and a live dashboard", async () => {
    const svc = await fresh();
    const r = await seedDemo(svc, "en");
    expect(r.customers).toBe(24);
    expect(r.purchases).toBeGreaterThan(100);
    const d = await svc.dashboard.load();
    expect(d.totals.customers).toBe(24);
    expect(d.totals.active).toBeGreaterThan(5);
    expect(d.totals.atRisk).toBeGreaterThan(0);
    expect(d.totals.winBack).toBeGreaterThan(0);
    expect(d.rewardsReady).toBeGreaterThan(0);
    expect(d.followUpsDue).toBeGreaterThan(0);
    expect(d.recent.purchases).toBeGreaterThan(0);
    expect((await svc.loyalty.rewards()).length).toBe(3);
    expect((await svc.loyalty.offers()).length).toBe(1);
    expect((await svc.loyalty.redemptions()).length).toBe(3);
    const ins = await svc.insights.loadAll();
    expect(ins.some((i) => i.birthdayInDays !== null && i.birthdayInDays <= 14)).toBe(true);
    expect((await svc.settings.get("business")).name).toBe("Demo Café");
    expect(await svc.loyalty.reconcile()).toEqual([]); // points ledger is consistent
  });
  it("is deterministic and can be reset (wipe + seed again gives the same shop)", async () => {
    const svc = await fresh();
    await seedDemo(svc, "fr");
    const before = (await svc.reports.build({ from: "2026-01-01", to: "2027-12-31" })).purchases;
    await svc.backup.wipeAll();
    expect(await svc.customers.count()).toBe(0);
    await seedDemo(svc, "fr");
    expect(await svc.customers.count()).toBe(24);
    const after = (await svc.reports.build({ from: "2026-01-01", to: "2027-12-31" })).purchases;
    expect(after.count).toBe(before.count);
  });
  it.each<Language>(["en", "fr", "ar"])("seeds in %s with that language's names, business name and currency", async (lang) => {
    const svc = await fresh();
    await seedDemo(svc, lang);
    const s = await svc.settings.all();
    expect(s.locale.language).toBe(lang);
    expect(s.currency.code).toBe({ en: "USD", fr: "EUR", ar: "SAR" }[lang]);
    const names = (await svc.customers.list()).map((c) => c.name).join(" ");
    expect(names).toMatch(lang === "ar" ? /[\u0600-\u06FF]/ : /[A-Za-z]/);
  });
  it("is a separate database from the real business", async () => {
    const real = await fresh();
    const demo = await fresh();
    await seedDemo(demo, "en");
    expect(await real.customers.count()).toBe(0);
    expect(await real.isSetupComplete()).toBe(false);
  });
});
