import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmsPrice } from "../priceConfirm.js";

test("confirmsPrice: confirmPrice بلا تغيير سعر ← بيأكّد", () => {
  assert.equal(confirmsPrice({ confirmPrice: true }, false), true);
});

test("confirmsPrice: السعر تغيّر ← ما في داعي (التاريخ بيتجدّد لحاله)", () => {
  assert.equal(confirmsPrice({ confirmPrice: true }, true), false);
});

test("confirmsPrice: بلا confirmPrice أو false ← لا", () => {
  assert.equal(confirmsPrice({}, false), false);
  assert.equal(confirmsPrice({ confirmPrice: false }, false), false);
});
