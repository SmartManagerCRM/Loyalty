import type { Services } from "./index";
import type { Language } from "../domain/settings";
import { addDays, localDate } from "../domain/dates";

const NAMES: Record<Language, string[]> = {
  en: ["Emma Carter", "Liam Walker", "Olivia Hughes", "Noah Bennett", "Ava Mitchell", "Lucas Foster", "Mia Brooks", "Ethan Reed", "Sophia Gray", "Mason Cole", "Isla Parker", "Leo Hayes", "Grace Ellis", "Jack Turner", "Chloe Ward", "Henry Price", "Zoe Fisher", "Owen Bell", "Ruby Stone", "Caleb Dean", "Lily Ford", "Ryan Webb", "Nora Hale", "Adam Cross"],
  fr: ["Camille Martin", "Lucas Bernard", "Chloé Dubois", "Hugo Thomas", "Léa Robert", "Louis Petit", "Manon Durand", "Jules Leroy", "Inès Moreau", "Nathan Simon", "Jade Laurent", "Ethan Michel", "Sarah Lefèvre", "Tom Garcia", "Emma Roux", "Noah Fournier", "Lola Girard", "Théo Bonnet", "Zoé Dupont", "Adam Lambert", "Eva Fontaine", "Paul Rousseau", "Clara Vincent", "Rayan Muller"],
  ar: ["أمل حسن", "بلال عمر", "سارة الخطيب", "يوسف منصور", "ليلى الصالح", "كريم فؤاد", "مريم الشامي", "طارق نصر", "هدى القاسم", "عمر الحداد", "نور الدين", "رنا العلي", "خالد سليم", "دانة الرشيد", "سامي حمدان", "ريم الأمين", "ماهر عيسى", "لينا خوري", "فارس عادل", "جنى مراد", "زياد كمال", "آية سعيد", "وليد ناصر", "سلمى بدر"],
};
const BUSINESS: Record<Language, string> = { en: "Demo Café", fr: "Café Démo", ar: "مقهى تجريبي" };
const REWARDS: Record<Language, string[]> = {
  en: ["Free coffee", "Free dessert", "20% off your next visit"], fr: ["Café offert", "Dessert offert", "20 % sur votre prochaine visite"], ar: ["قهوة مجانية", "حلوى مجانية", "خصم 20٪ على زيارتك القادمة"],
};
const OFFER: Record<Language, string> = { en: "Weekend double points", fr: "Double points le week-end", ar: "نقاط مضاعفة في عطلة الأسبوع" };
const CURRENCY: Record<Language, { code: string; decimals: number }> = { en: { code: "USD", decimals: 2 }, fr: { code: "EUR", decimals: 2 }, ar: { code: "SAR", decimals: 2 } };

/** Small deterministic generator so the demo looks the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * Fills an EMPTY, separate database with a fictional shop: customers in every status, purchases over ~5 months, rewards, an offer,
 * a few redemptions and follow-ups, and birthdays coming up - so every screen has something to show. Fully fictional, never mixed with real data.
 */
export async function seedDemo(svc: Services, language: Language): Promise<{ customers: number; purchases: number }> {
  const cur = CURRENCY[language];
  await svc.completeSetup({
    business: { name: BUSINESS[language], type: "cafe", phone: "", logoDataUrl: null, countryCallingCode: "1" },
    locale: { language, dateFormat: language === "en" ? "MDY" : "DMY" },
    currency: cur,
    earnRule: { perAmountMinor: 100 * 10 ** (cur.decimals - 2), points: 1, perVisitBonus: 0, minPurchaseMinor: 0 },
  });
  const now = svc.ctx.now();
  const today = localDate(now);
  const rnd = rng(7);
  const unit = 10 ** cur.decimals;
  const ids: string[] = [];
  const names = NAMES[language];
  for (let i = 0; i < names.length; i++) {
    const bd = i === 3 ? addDays(today, 4) : i === 9 ? addDays(today, 11) : null;
    const birthday = bd ? `1990-${bd.slice(5)}` : null;
    const c = await svc.customers.create({ name: names[i]!, phone: `+1555010${String(100 + i).slice(1)}`, birthday, consent: "granted" });
    ids.push(c.id);
  }
  // visit pattern per customer: [days since last visit, number of visits, typical spend]
  const pattern = (i: number): [number, number, number] => {
    if (i < 6) return [1 + Math.floor(rnd() * 6), 9 + Math.floor(rnd() * 5), 18 + Math.floor(rnd() * 20)]; // loyal regulars (some become VIP)
    if (i < 13) return [3 + Math.floor(rnd() * 14), 4 + Math.floor(rnd() * 4), 9 + Math.floor(rnd() * 12)]; // active
    if (i < 18) return [28 + Math.floor(rnd() * 20), 4 + Math.floor(rnd() * 3), 10 + Math.floor(rnd() * 10)]; // at risk
    if (i < 21) return [95 + Math.floor(rnd() * 30), 3 + Math.floor(rnd() * 3), 8 + Math.floor(rnd() * 8)]; // may be inactive
    return [1 + Math.floor(rnd() * 8), 1, 8 + Math.floor(rnd() * 10)]; // new
  };
  let purchases = 0;
  for (let i = 0; i < ids.length; i++) {
    const [lastAgo, visits, spend] = pattern(i);
    const span = i >= 21 ? 0 : Math.min(150, lastAgo + visits * (i < 6 ? 12 : 16));
    for (let v = 0; v < visits; v++) {
      const ago = visits === 1 ? lastAgo : Math.round(lastAgo + (span - lastAgo) * (v / (visits - 1)));
      const at = new Date(now.getTime() - ago * 86_400_000 - Math.floor(rnd() * 5) * 3_600_000).toISOString();
      const amount = Math.round((spend * (0.7 + rnd() * 0.7)) * unit);
      await svc.loyalty.recordPurchase({ customerId: ids[i]!, amountMinor: amount, occurredAt: at, source: "manual" });
      purchases++;
    }
  }
  const rewardIds: string[] = [];
  const costs = [60, 120, 220];
  for (let r = 0; r < 3; r++) rewardIds.push(await svc.loyalty.saveReward({ name: REWARDS[language][r]!, pointsCost: costs[r]! }));
  await svc.loyalty.saveOffer({ name: OFFER[language], startsOn: addDays(today, -3), endsOn: addDays(today, 25), audience: "all" });
  // a few past redemptions by the best customers
  for (const i of [0, 1, 2]) await svc.loyalty.redeemReward({ customerId: ids[i]!, rewardId: rewardIds[0]! });
  await svc.actions.addFollowUp({ customerId: ids[14]!, dueOn: addDays(today, -1), note: language === "ar" ? "الاتصال لدعوتها للعودة" : language === "fr" ? "L'appeler pour l'inviter à revenir" : "Call to invite them back" });
  await svc.actions.addFollowUp({ customerId: ids[15]!, dueOn: addDays(today, 2), note: language === "ar" ? "إرسال عرض الأسبوع" : language === "fr" ? "Envoyer l'offre de la semaine" : "Send this week's offer" });
  return { customers: ids.length, purchases };
}
