import type { Services } from "./index";
import { safeCalculate } from "../domain/calculator";
import { formatMoney } from "../domain/money";
import { isValidYmd, localDate } from "../domain/dates";
import type { CustomerInsight } from "../domain/scoring";

/**
 * READ-ONLY tools for the business assistant. Names must match backend/worker.js LOYALTY_TOOLS (the server whitelists them).
 * Results are compact JSON with money already formatted, so the model never needs to compute with minor units.
 */
export function createAssistantTools(svc: Services) {
  const money = async (minor: number) => formatMoney(minor, (await svc.settings.get("currency")));
  const lim = (v: unknown, d: number, max = 25) => Math.max(1, Math.min(max, Number.isFinite(Number(v)) ? Math.floor(Number(v)) : d));

  const row = async (i: CustomerInsight) => ({
    id: i.id, name: i.name, status: i.band, vip: i.isVip || undefined, points: i.pointsBalance, lastVisit: i.lastVisitOn, daysSinceLast: i.daysSinceLast,
    visits: i.visitCount, spent: await money(i.spendMinor), rewardReady: i.rewardReady || undefined,
  });

  return async function run(name: string, a: Record<string, unknown>): Promise<string> {
    const today = localDate(svc.ctx.now());
    switch (name) {
      case "get_business_summary": {
        const d = await svc.dashboard.load();
        return JSON.stringify({
          today, customers: d.totals.customers, active: d.totals.active, atRisk: d.totals.atRisk, mayBeInactive: d.totals.winBack, newCustomers: d.totals.newCustomers,
          rewardsReady: d.rewardsReady, followUpsDue: d.followUpsDue, pointsOutstanding: d.loyalty.outstanding,
          last7Days: { purchases: d.recent.purchases, sales: await money(d.recent.revenueMinor), newCustomers: d.recent.newCustomers },
          last30Days: { pointsEarned: d.loyalty.earned30, pointsRedeemed: d.loyalty.redeemed30, redemptions: d.loyalty.redemptions30 },
        });
      }
      case "search_customers": {
        const q = String(a.query ?? "").trim();
        if (!q) return JSON.stringify({ error: "query_required" });
        const list = (await svc.customers.list({ search: q })).slice(0, 10);
        const ins = new Map((await svc.insights.loadAll()).map((i) => [i.id, i]));
        return JSON.stringify(await Promise.all(list.map(async (c) => {
          const i = ins.get(c.id);
          return { id: c.id, code: c.code, name: c.name, phone: c.phone, status: i?.band, points: i?.pointsBalance ?? 0, lastVisit: i?.lastVisitOn ?? null };
        })));
      }
      case "get_customer": {
        const id = String(a.customer_id ?? "");
        const i = await svc.insights.loadOne(id);
        const c = await svc.customers.get(id);
        if (!i || !c) return JSON.stringify({ error: "not_found" });
        const tx = (await svc.loyalty.transactions(id, 5));
        const red = (await svc.loyalty.redemptions({ customerId: id, limit: 5 }));
        const fu = (await svc.actions.followUps({ status: "open", customerId: id, limit: 5 }));
        return JSON.stringify({
          ...(await row(i)), code: c.code, phone: c.phone, birthday: c.birthday, tier: i.tierName, usualReturnDays: i.effectiveIntervalDays, returnPeriodSetByOwner: i.intervalCustom || undefined,
          frequencyDeclined: i.frequencyDeclined || undefined, daysSinceContact: i.daysSinceContact,
          recentPurchases: await Promise.all(tx.filter((t) => t.status === "active").map(async (t) => ({ on: t.occurredAt.slice(0, 10), amount: await money(t.amountMinor), points: t.pointsEarned }))),
          recentRedemptions: red.filter((r) => r.status === "redeemed").map((r) => ({ on: r.redeemedAt.slice(0, 10), reward: r.rewardName, points: r.pointsCost })),
          openFollowUps: fu.map((f) => ({ due: f.dueOn, note: f.note })),
        });
      }
      case "list_customers_by_status": {
        const st = String(a.status ?? "").toLowerCase();
        const all = await svc.insights.loadAll();
        const f: Record<string, (i: CustomerInsight) => boolean> = {
          at_risk: (i) => i.band === "at_risk", inactive: (i) => i.band === "inactive", new: (i) => i.band === "new", active: (i) => i.band === "active", vip: (i) => i.isVip,
        };
        const pick = f[st];
        if (!pick) return JSON.stringify({ error: "status_must_be_one_of", values: Object.keys(f) });
        const rows = all.filter(pick).sort((x, y) => (y.daysSinceLast ?? 0) - (x.daysSinceLast ?? 0));
        return JSON.stringify({ total: rows.length, shown: Math.min(rows.length, 15), customers: await Promise.all(rows.slice(0, 15).map(row)) });
      }
      case "list_rewards_ready": {
        const n = lim(a.limit, 15);
        const rows = (await svc.insights.loadAll()).filter((i) => i.rewardReady);
        return JSON.stringify({ total: rows.length, customers: rows.slice(0, n).map((i) => ({ id: i.id, name: i.name, points: i.pointsBalance, canRedeem: i.affordableRewards.map((r) => `${r.name} (${r.cost})`).slice(0, 3) })) });
      }
      case "list_followups_due": {
        const n = lim(a.limit, 15);
        const due = (await svc.actions.followUps({ status: "open" })).filter((f) => f.dueOn <= today);
        return JSON.stringify({ total: due.length, followUps: due.slice(0, n).map((f) => ({ customerId: f.customerId, customer: f.customerName, due: f.dueOn, overdue: f.dueOn < today || undefined, note: f.note })) });
      }
      case "list_birthdays": {
        const days = lim(a.days, 14, 90);
        const n = lim(a.limit, 15);
        const rows = (await svc.insights.loadAll()).filter((i) => i.birthdayInDays !== null && i.birthdayInDays <= days).sort((x, y) => x.birthdayInDays! - y.birthdayInDays!);
        return JSON.stringify({ total: rows.length, customers: rows.slice(0, n).map((i) => ({ id: i.id, name: i.name, birthday: i.birthday, inDays: i.birthdayInDays })) });
      }
      case "get_sales": {
        const from = String(a.from ?? ""), to = String(a.to ?? "");
        if (!isValidYmd(from) || !isValidYmd(to) || from > to) return JSON.stringify({ error: "dates_must_be_YYYY-MM-DD_with_from<=to" });
        const r = await svc.reports.build({ from, to });
        return JSON.stringify({
          from, to, purchases: r.purchases.count, sales: await money(r.purchases.revenueMinor), average: await money(r.purchases.averageMinor), newCustomers: r.customers.newInRange,
          repeatRatePct: r.repeat.repeatRatePct, pointsEarned: r.points.earned, pointsRedeemed: r.points.redeemed, redemptions: r.rewards.redemptions,
        });
      }
      case "top_customers": {
        const n = lim(a.limit, 10);
        const by = String(a.by) === "points" ? "points" : "spend";
        const rows = (await svc.insights.loadAll()).sort((x, y) => (by === "points" ? y.pointsBalance - x.pointsBalance : y.spendMinor - x.spendMinor)).slice(0, n);
        return JSON.stringify({ by, customers: await Promise.all(rows.map(row)) });
      }
      case "list_rewards_and_offers": {
        const rewards = (await svc.loyalty.rewards()).map((r) => ({ name: r.name, pointsCost: r.pointsCost, active: r.active, expires: r.expiresAt?.slice(0, 10) ?? null }));
        const counts = await svc.loyalty.offerRedemptionCounts();
        const offers = (await svc.loyalty.offers()).map((o) => ({
          name: o.name, from: o.startsOn, to: o.endsOn, active: o.active && o.startsOn <= today && (!o.endsOn || o.endsOn >= today), timesUsed: counts.get(o.id) ?? 0,
        }));
        return JSON.stringify({ rewards, offers });
      }
      case "calculate": {
        try { return JSON.stringify({ result: safeCalculate(String(a.expression ?? "")) }); } catch { return JSON.stringify({ error: "could_not_calculate" }); }
      }
      default:
        return JSON.stringify({ error: "unknown_tool" });
    }
  };
}
