import { ceilSyp } from "./priceRound.js";

// سعر المبيع المباشر (retailPrice): سعر الوحدة اللي بيكتبه صاحب المحل بإيدو، بنفس عملة المنتج
// null = ما في سعر مبيع (بقائمة الزبون بيطلع «—»)

// تغيير العملة بلا ما ينبعت سعر مبيع جديد ← منمسح القديم، لأنو رقم بعملة تانية بيصير غلط
// (مثلاً كان 2 دولار، صار المنتج بالليرة ← 2 ليرة)
export const clearsRetailPrice = (product, changes) =>
  changes.currency !== undefined &&
  changes.currency !== product.currency &&
  changes.retailPrice === undefined &&
  product.retailPrice != null;

// سعر المبيع بالليرة للقائمة. بالليرة متل ما انكتب بالزبط، بالدولار بيتحوّل وبيتقرّب لفوق متل باقي أسعار المبيع
export const directSyp = (p, rate) => {
  if (p.retailPrice == null) return null;
  return p.currency === "USD" ? ceilSyp(p.retailPrice * rate) : p.retailPrice;
};
