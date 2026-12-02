// شرائح الربح لقائمة الزبائن (pure، بلا Mongo)
// الشكل المنقول بالرابط: "1000:100,2000:75,*:8" ← لحد 1000 ربح 100%، لحد 2000 ربح 75%… وفوق ذلك 8%
// الشريحة بتنختار بسعر الوحدة الخام بالليرة القديمة، والحد الأعلى شامل (1000 بالضبط ← الشريحة الأولى)

export const MAX_TIER_ROWS = 10; // مع صف «وفوق»
export const MAX_PERCENT = 500;
export const ROUND_STEP = 500; // أصغر ورقة 1000 قديمة، و2500 بتعطي 500 فكّة

// ← { tiers: [{ upTo, percent }...] (مرتّبة، آخرها upTo: null) } أو { error }
export const parseTiers = (str) => {
  if (typeof str !== "string" || !str.trim()) return { error: "الشرائح فاضية" };
  const parts = str.split(",").map((s) => s.trim());
  if (parts.length > MAX_TIER_ROWS) return { error: `الشرائح أكتر من ${MAX_TIER_ROWS}` };

  const bounded = [];
  let rest = null;
  for (const part of parts) {
    const m = /^(\*|\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(part);
    if (!m) return { error: `شريحة غلط: "${part}"` };
    const percent = Number(m[2]);
    if (percent > MAX_PERCENT) return { error: `النسبة لازم تكون بين 0 و ${MAX_PERCENT}` };
    if (m[1] === "*") {
      if (rest) return { error: "في أكتر من صف «وفوق»" };
      rest = { upTo: null, percent };
      continue;
    }
    const upTo = Number(m[1]);
    if (!(upTo > 0)) return { error: "الحد لازم يكون أكبر من صفر" };
    bounded.push({ upTo, percent });
  }
  if (!rest) return { error: "لازم يكون في صف «وفوق»" };

  bounded.sort((a, b) => a.upTo - b.upTo);
  for (let i = 1; i < bounded.length; i++) {
    if (bounded[i].upTo === bounded[i - 1].upTo) return { error: "في حدّين متساويين" };
  }
  return { tiers: [...bounded, rest] };
};

// ← نص صالح كـ validator لـ express-validator (بيرمي عند الغلط)
export const tiersValidator = (value) => {
  const { error } = parseTiers(value);
  if (error) throw new Error(error);
  return true;
};

// تقريب لفوق لأقرب 500
export const ceilTo500 = (n) => Math.ceil(n / ROUND_STEP - 1e-9) * ROUND_STEP;

// سعر المبيع لسعر وحدة خام (بالليرة القديمة)
// الحارس: ما بيقل عن أغلى سعر بالشريحة اللي تحتو (990 بنسبة 100% = 1980 ما بيصير أغلى من 1001 بنسبة 75%)
export const tierPrice = (unitSyp, tiers) => {
  let top = 0; // أعلى سعر مبيع ممكن للشرائح اللي تحت
  for (const tier of tiers) {
    const isLast = tier.upTo === null;
    if (isLast || unitSyp <= tier.upTo) {
      return ceilTo500(Math.max(unitSyp * (1 + tier.percent / 100), top));
    }
    top = Math.max(top, tier.upTo * (1 + tier.percent / 100));
  }
  return ceilTo500(unitSyp); // ما بيوصل هون (آخر شريحة دايماً upTo: null)
};
