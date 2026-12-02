import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildChain,
  nextStep,
  attemptTimeout,
  buildOpenRouterBody,
  parseOpenRouterResponse,
  parseModelJson,
  DEFAULT_OPENROUTER_MODELS,
} from "../invoiceChain.js";

const ids = (chain) => chain.map((s) => `${s.provider}:${s.model}`);

test("السلسلة: OpenRouter بالترتيب ثم Gemini آخر شي", () => {
  const chain = buildChain({ OPENROUTER_API_KEY: "k", GEMINI_API_KEY: "g" });
  assert.deepEqual(ids(chain), [
    "openrouter:nvidia/nemotron-3.5-super-vl:free",
    "openrouter:google/gemma-4-31b-it:free",
    "openrouter:google/gemma-4-26b-a4b-it:free",
    "openrouter:openrouter/free",
    "gemini:gemini-3.6-flash",
    "gemini:gemini-3.5-flash",
    "gemini:gemini-3.7-flash",
  ]);
  assert.equal(DEFAULT_OPENROUTER_MODELS.length, 4);
});

test("السلسلة: بدون مفتاح OpenRouter بس Gemini متل أول", () => {
  assert.deepEqual(ids(buildChain({ GEMINI_API_KEY: "g" })).map((s) => s.split(":")[0]), ["gemini", "gemini", "gemini"]);
});

test("السلسلة: OPENROUTER_MODELS بتبدّل القائمة", () => {
  const chain = buildChain({ OPENROUTER_API_KEY: "k", OPENROUTER_MODELS: " a/b:free , c/d ", GEMINI_API_KEY: "g", GEMINI_MODEL: "m1", GEMINI_FALLBACK_MODELS: "m1,m2" });
  assert.deepEqual(ids(chain), ["openrouter:a/b:free", "openrouter:c/d", "gemini:m1", "gemini:m2"]);
});

test("السلسلة: مفتاح OpenRouter بس (بلا Gemini) ما بيحط Gemini", () => {
  assert.ok(buildChain({ OPENROUTER_API_KEY: "k" }).every((s) => s.provider === "openrouter"));
});

test("السلسلة: بلا أي مفتاح ← Gemini (عشان خطأ 'مو مفعّلة')", () => {
  assert.equal(buildChain({})[0].provider, "gemini");
});

test("قرار الإعادة: OpenRouter", () => {
  for (const status of [429, 500, 502, 503, 408, 402, 400]) assert.equal(nextStep("openrouter", { status }), "next", String(status));
  assert.equal(nextStep("openrouter", { name: "TimeoutError" }), "next");
  assert.equal(nextStep("openrouter", { code: "BAD_JSON" }), "next");
  assert.equal(nextStep("openrouter", { code: "EMPTY_RESPONSE" }), "next");
  assert.equal(nextStep("openrouter", new TypeError("fetch failed")), "next");
  assert.equal(nextStep("openrouter", { status: 401 }), "skipProvider");
  assert.equal(nextStep("openrouter", { status: 418 }), "abort");
});

test("قرار الإعادة: Gemini", () => {
  for (const status of [404, 429, 500, 503]) assert.equal(nextStep("gemini", { status }), "next");
  assert.equal(nextStep("gemini", { name: "AbortError" }), "next");
  assert.equal(nextStep("gemini", { code: "BAD_JSON" }), "next");
  assert.equal(nextStep("gemini", { status: 400, message: "API key not valid" }), "skipProvider");
  assert.equal(nextStep("gemini", { status: 400, message: "bad request" }), "abort");
});

test("المهلة: بتحترم الحد الأقصى والحجز", () => {
  assert.equal(attemptTimeout({ provider: "openrouter", left: 85_000, reserve: 20_000 }), 65_000);
  assert.equal(attemptTimeout({ provider: "openrouter", left: 35_000, reserve: 20_000 }), 15_000);
  assert.equal(attemptTimeout({ provider: "openrouter", left: 27_000, reserve: 20_000 }), 0);
  assert.equal(attemptTimeout({ provider: "gemini", left: 60_000 }), 40_000);
  assert.equal(attemptTimeout({ provider: "gemini", left: 5_000 }), 0);
});

test("المهل: الأسوأ حالة بتبقى تحت 92 ثانية", () => {
  // 4 نماذج OpenRouter كل واحد ياخد كامل مهلته، وبعدين Gemini لازم يضل إلو مجال
  let left = 92_000;
  for (let i = 0; i < 4; i++) left -= attemptTimeout({ provider: "openrouter", left, reserve: 20_000 });
  assert.ok(left >= 8_000, `left=${left}`);
});

test("طلب OpenRouter: الصورة data URL", () => {
  const body = buildOpenRouterBody({ model: "m", prompt: "p", mimeType: "image/jpeg", base64: "AAA" });
  assert.equal(body.model, "m");
  assert.deepEqual(body.messages[0].content[1], { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAA" } });
});

test("جواب OpenRouter: نص واستهلاك", () => {
  const out = parseOpenRouterResponse({
    model: "google/gemma-4-31b-it:free",
    choices: [{ message: { content: '{"lines":[]}' } }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  });
  assert.equal(out.text, '{"lines":[]}');
  assert.equal(out.servedBy, "google/gemma-4-31b-it:free");
  assert.deepEqual(out.usage, { promptTokenCount: 10, candidatesTokenCount: 5 });
});

test("جواب OpenRouter: خطأ جوّا 200 وجواب فاضي", () => {
  assert.throws(() => parseOpenRouterResponse({ error: { code: 429, message: "rate" } }), (e) => e.status === 429);
  assert.throws(() => parseOpenRouterResponse({ choices: [{ message: { content: "  " } }] }), (e) => e.code === "EMPTY_RESPONSE");
  assert.throws(() => parseOpenRouterResponse({ choices: [] }), (e) => e.code === "EMPTY_RESPONSE");
});

test("تحليل JSON: عادي وملفوف بـ ``` وبكلام قبله", () => {
  assert.deepEqual(parseModelJson('{"lines":[{"name":"x"}]}').lines, [{ name: "x" }]);
  assert.equal(parseModelJson('```json\n{"currency":"USD","lines":[]}\n```').currency, "USD");
  assert.equal(parseModelJson('Here you go: {"supplier":"s","lines":[]} hope it helps').supplier, "s");
});

test("تحليل JSON: غير صالح ← BAD_JSON", () => {
  for (const bad of ["", "no json", "{broken", '{"supplier":"s"}', "[1,2]", null]) {
    assert.throws(() => parseModelJson(bad), (e) => e.code === "BAD_JSON", String(bad));
  }
});
