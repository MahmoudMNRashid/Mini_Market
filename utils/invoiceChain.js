// الأجزاء الصافية من قراءة الفواتير: ترتيب سلسلة النماذج، قرار الإعادة، تحليل الجواب، المهل
// (بدون أي استدعاء خارجي ← utils/__tests__/invoiceChain.test.js)

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

// مجانية وبتقبل صور (تأكدنا من openrouter.ai/api/v1/models بتاريخ 2026-12-02)
export const DEFAULT_OPENROUTER_MODELS = [
  // nemotron أول: بمقارنة 2026-12-03 على 7 فواتير حقيقية نجح بالسبعة (25–87 ثانية، متوسط ~48)
  // و gemma-4-31b و 26b فشلوا بالكل ("Provider returned error")، بس منخليهن بعده يمكن يرجعوا
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-31b-it:free", // الأفضل بخط اليد العربي بتجارب المطوّر (لما يكون شغّال)
  "google/gemma-4-26b-a4b-it:free",
  "openrouter/free", // يختار هو أي نموذج مجاني متاح
];
export const DEFAULT_GEMINI_FALLBACKS = ["gemini-3.5-flash", "gemini-3.7-flash"];
export const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";

const list = (value, fallback) => {
  if (value == null || !String(value).trim()) return fallback;
  return String(value).split(",").map((m) => m.trim()).filter(Boolean);
};

// السلسلة كاملة: OpenRouter (إذا في مفتاح) ثم Gemini (إذا في مفتاح) دايماً آخر شي
// env: { OPENROUTER_API_KEY, OPENROUTER_MODELS, GEMINI_API_KEY, GEMINI_MODEL, GEMINI_FALLBACK_MODELS }
export const buildChain = (env = {}) => {
  const chain = [];
  if (env.OPENROUTER_API_KEY) {
    for (const model of list(env.OPENROUTER_MODELS, DEFAULT_OPENROUTER_MODELS)) {
      chain.push({ provider: "openrouter", model });
    }
  }
  // إذا ما في ولا مفتاح منحط Gemini عشان الخطأ يطلع "مو مفعّلة" متل أول
  if (env.GEMINI_API_KEY || chain.length === 0) {
    const geminiModels = [env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL, ...list(env.GEMINI_FALLBACK_MODELS, DEFAULT_GEMINI_FALLBACKS)];
    for (const model of new Set(geminiModels)) chain.push({ provider: "gemini", model });
  }
  return chain;
};

// وين وقفنا؟ "next" جرّب اللي بعده | "skipProvider" المفتاح مو شغال ← تخطّى كل نماذج هالمزوّد | "abort"
// err: خطأ فيه status أو name أو code
export const nextStep = (provider, err) => {
  const status = err?.status ?? err?.statusCode;
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "next";
  if (err?.code === "BAD_JSON" || err?.code === "EMPTY_RESPONSE") return "next";
  if (provider === "openrouter") {
    if (status === 401 || status === 403) return "skipProvider"; // مفتاح غلط أو محجوب
    // 400 هون غالباً النموذج ما بيدعم صور/خاصية ← منجرّب غيره. 402 رصيد، 408 مهلة
    if ([400, 402, 404, 408, 413, 422, 429].includes(status) || status >= 500) return "next";
    if (status == null) return "next"; // انقطع النت أو خطأ شبكة عند مزوّد واحد
    return "abort";
  }
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(err?.message ?? "")) return "skipProvider";
  if ([404, 429, 500, 502, 503, 504].includes(status)) return "next";
  return "abort";
};

// مهلة المحاولة بالملّي ثانية. 0 ← ما في وقت كافي، لا تحاول
// left: الوقت الباقي من المهلة الكلية، reserve: وقت منحجزه لمحاولات Gemini بآخر السلسلة
export const MIN_ATTEMPT_MS = 8_000;
// nemotron بطيء (لحد ~87 ثانية) ← محاولة OpenRouter بتاخد كل الوقت الباقي ناقص حصة Gemini
const MAX_ATTEMPT_MS = { openrouter: 72_000, gemini: 40_000 };

export const attemptTimeout = ({ provider, left, reserve = 0 }) => {
  const usable = left - reserve;
  if (usable < MIN_ATTEMPT_MS) return 0;
  return Math.min(usable, MAX_ATTEMPT_MS[provider] ?? 30_000);
};

// ── OpenRouter: الطلب والجواب ─────────────────────────────────────────────
export const buildOpenRouterBody = ({ model, prompt, mimeType, base64 }) => ({
  model,
  temperature: 0,
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } },
      ],
    },
  ],
});

const fail = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

// جواب OpenRouter ← { text, usage, servedBy }. بيرمي خطأ فيه status إذا الجواب خطأ
export const parseOpenRouterResponse = (json) => {
  if (json?.error) {
    // أحياناً بيرجع 200 وجواب خطأ جواته
    const status = Number(json.error.code);
    throw fail(json.error.message ?? "openrouter error", undefined, { status: Number.isFinite(status) ? status : 502 });
  }
  const choice = json?.choices?.[0];
  if (choice?.error) throw fail(choice.error.message ?? "provider error", undefined, { status: Number(choice.error.code) || 502 });
  const text = choice?.message?.content;
  const flat = Array.isArray(text) ? text.map((p) => p?.text ?? "").join("") : text;
  if (typeof flat !== "string" || !flat.trim()) throw fail("empty response", "EMPTY_RESPONSE");
  return {
    text: flat,
    servedBy: json.model ?? null, // مهم مع openrouter/free: مين اللي جاوب فعلاً
    usage: json.usage
      ? { promptTokenCount: json.usage.prompt_tokens ?? 0, candidatesTokenCount: json.usage.completion_tokens ?? 0 }
      : null,
  };
};

// نص النموذج ← كائن الفاتورة. النماذج المجانية بتلفّ الـ JSON بـ ```json أو بتحط كلام قبله
export const parseModelJson = (text) => {
  if (typeof text !== "string") throw fail("not text", "BAD_JSON");
  const unfenced = text.replace(/```(?:json)?/gi, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end <= start) throw fail("no json object", "BAD_JSON", { raw: text.slice(0, 500) });
  let result;
  try {
    result = JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    throw fail("invalid json", "BAD_JSON", { raw: text.slice(0, 500) });
  }
  if (!result || typeof result !== "object" || Array.isArray(result)) throw fail("not an object", "BAD_JSON");
  // بدون مصفوفة lines الجواب مو فاتورة ← نجرّب نموذج تاني
  if (!Array.isArray(result.lines)) throw fail("no lines array", "BAD_JSON", { raw: text.slice(0, 500) });
  return result;
};
