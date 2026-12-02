import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseTiers, tierPrice, ceilTo500 } from "../marginTiers.js";

const DEFAULT = "1000:100,2000:75,4000:50,7000:35,12000:20,25000:12.5,100000:10,*:8";
const { tiers } = parseTiers(DEFAULT);
const price = (n) => tierPrice(n, tiers);

describe("tierPrice: أمثلة صاحب المحل", () => {
  for (const [wholesale, retail] of [
    [500, 1000],
    [700, 1500],
    [3000, 4500],
    [5000, 7000],
    [8000, 10000],
    [17500, 20000],
    [20000, 22500],
    [50000, 55000],
  ]) {
    it(`${wholesale} ← ${retail}`, () => assert.equal(price(wholesale), retail));
  }

  it("الحد الأعلى شامل: 1000 بالضبط بالشريحة الأولى", () => assert.equal(price(1000), 2000));
  it("فوق آخر حد بنسبة وفوق", () => assert.equal(price(200000), 216000));
});

describe("tierPrice: الحارس", () => {
  it("1001 ما بيقل عن أغلى سعر بالشريحة اللي تحتو (2000)", () => assert.equal(price(1001), 2000));
  it("2001 ← ما بيقل عن 3500", () => assert.equal(price(2001), 3500));
  it("منتج أغلى ما بيطلع أرخص أبداً", () => {
    let prev = 0;
    for (let n = 100; n <= 150000; n += 37) {
      const p = price(n);
      assert.ok(p >= prev, `${n} ← ${p} < ${prev}`);
      prev = p;
    }
  });
  it("السعر مضاعف 500 ومش أقل من الجملة", () => {
    for (const n of [1, 333, 999, 12345, 99999]) {
      assert.equal(price(n) % 500, 0);
      assert.ok(price(n) >= n);
    }
  });
});

describe("ceilTo500", () => {
  it("بيقرّب لفوق", () => {
    assert.equal(ceilTo500(1), 500);
    assert.equal(ceilTo500(500), 500);
    assert.equal(ceilTo500(501), 1000);
  });
});

describe("parseTiers", () => {
  it("بيرتّب الحدود", () => {
    const r = parseTiers("2000:75,1000:100,*:8");
    assert.deepEqual(r.tiers.map((t) => t.upTo), [1000, 2000, null]);
  });
  it("بيقبل صف وفوق لحاله", () => assert.equal(parseTiers("*:10").tiers.length, 1));
  it("نسبة صفر مقبولة", () => assert.ok(parseTiers("1000:0,*:0").tiers));
  for (const bad of [
    "",
    undefined,
    "1000:100",
    "abc",
    "1000:100,*",
    "1000:100,1000:50,*:8",
    "0:100,*:8",
    "-5:100,*:8",
    "1000:501,*:8",
    "1000:-1,*:8",
    "1000:100,*:8,*:9",
    "1000:100,,*:8",
    "1e3:100,*:8",
    Array.from({ length: 10 }, (_, i) => `${(i + 1) * 1000}:10`).join(",") + ",*:8",
  ]) {
    it(`بيرفض ${JSON.stringify(bad)}`, () => assert.ok(parseTiers(bad).error));
  }
});
