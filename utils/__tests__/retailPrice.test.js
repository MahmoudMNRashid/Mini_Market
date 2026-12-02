import { test } from "node:test";
import assert from "node:assert/strict";
import { clearsRetailPrice, directSyp } from "../retailPrice.js";

test("clearsRetailPrice: تغيير العملة بلا سعر مبيع جديد بيمسحه", () => {
  const p = { currency: "USD", retailPrice: 2 };
  assert.equal(clearsRetailPrice(p, { currency: "SYP" }), true);
});

test("clearsRetailPrice: نفس العملة أو ما انبعتت ← ما بيمسح", () => {
  const p = { currency: "USD", retailPrice: 2 };
  assert.equal(clearsRetailPrice(p, { currency: "USD" }), false);
  assert.equal(clearsRetailPrice(p, { wholesalePackagePrice: 10 }), false);
});

test("clearsRetailPrice: انبعت سعر مبيع مع العملة الجديدة ← ما بيمسح (هو بيكتب فوقه)", () => {
  const p = { currency: "USD", retailPrice: 2 };
  assert.equal(clearsRetailPrice(p, { currency: "SYP", retailPrice: 25000 }), false);
  assert.equal(clearsRetailPrice(p, { currency: "SYP", retailPrice: null }), false);
});

test("clearsRetailPrice: ما في سعر مبيع أصلاً ← ما في شي ينمسح", () => {
  assert.equal(clearsRetailPrice({ currency: "USD", retailPrice: null }, { currency: "SYP" }), false);
  assert.equal(clearsRetailPrice({ currency: "USD" }, { currency: "SYP" }), false);
});

test("directSyp: بالليرة متل ما انكتب بالزبط", () => {
  assert.equal(directSyp({ currency: "SYP", retailPrice: 1234 }, 13500), 1234);
  assert.equal(directSyp({ currency: "SYP", retailPrice: 1234 }, null), 1234);
});

test("directSyp: بالدولار بيتحوّل وبيتقرّب لفوق", () => {
  assert.equal(directSyp({ currency: "USD", retailPrice: 1 }, 13500), 13500);
  assert.equal(directSyp({ currency: "USD", retailPrice: 0.25 }, 13450), 3400); // 3362.5 ← 3400
});

test("directSyp: بلا سعر مبيع ← null", () => {
  assert.equal(directSyp({ currency: "SYP", retailPrice: null }, 13500), null);
  assert.equal(directSyp({ currency: "USD" }, 13500), null);
});
